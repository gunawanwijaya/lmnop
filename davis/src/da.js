// @ts-check
import { op } from "../../src/op.js";
import {
  batchToRows,
  FRAME_TAG,
  frameFromArrays,
  isDaBatch,
  OPEN_TAG,
  Q_DA_CHUNKS_INFLIGHT,
  Q_DA_PLANS_ACTIVE,
  Q_DA_POINTS_INFLIGHT,
  Q_GOV_COMPACTIONS,
  Q_GOV_STALLS,
  Q_MAX_DA_INFLIGHT,
  Q_MAX_INTERACTIVE_CHARTS,
  Q_MAX_INTERACTIVE_POINTS,
  Q_MAX_TOTAL_POINTS,
  Q_VIS_CHARTS_INTERACTIVE,
  Q_VIS_CHARTS_MOUNTED,
  Q_VIS_POINTS_RETAINED,
  QUOTA_TAG,
} from "./da-col.js";
import { validate } from "./da-expr.js";
import { buildExecutionGraph } from "./da-ops.js";

export { FRAME_TAG, OPEN_TAG, QUOTA_TAG, validate };

/** @returns {{ atomics: Int32Array, sharedMemory: boolean }} */
function ensureQuotaLedger() {
  const host = /** @type {Record<symbol, { atomics: Int32Array, sharedMemory: boolean }>} */ (
    /** @type {unknown} */ (globalThis)
  );
  if (host[QUOTA_TAG]?.atomics instanceof Int32Array) {
    return host[QUOTA_TAG];
  }
  const canShare =
    globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer === "function";
  const buf = canShare ? new SharedArrayBuffer(64) : new ArrayBuffer(64);
  const atomics = new Int32Array(buf);
  Atomics.store(atomics, Q_MAX_TOTAL_POINTS, 10_000_000);
  Atomics.store(atomics, Q_MAX_INTERACTIVE_CHARTS, 12);
  Atomics.store(atomics, Q_MAX_INTERACTIVE_POINTS, 1_000_000);
  Atomics.store(atomics, Q_MAX_DA_INFLIGHT, 524_288);
  const entry = { atomics, sharedMemory: canShare };
  host[QUOTA_TAG] = entry;
  return entry;
}

/**
 * Read or update the shared `da` + `vis` atomic resource governor.
 * @param {{ maxTotalPoints?: number, maxDaInflightPoints?: number }} [limits]
 */
function quota(limits) {
  const { atomics, sharedMemory } = ensureQuotaLedger();
  if (limits) {
    if (typeof limits.maxTotalPoints === "number" && limits.maxTotalPoints > 0) {
      Atomics.store(atomics, Q_MAX_TOTAL_POINTS, Math.trunc(limits.maxTotalPoints));
    }
    if (typeof limits.maxDaInflightPoints === "number" && limits.maxDaInflightPoints > 0) {
      Atomics.store(atomics, Q_MAX_DA_INFLIGHT, Math.trunc(limits.maxDaInflightPoints));
    }
  }
  const daInflight = Atomics.load(atomics, Q_DA_POINTS_INFLIGHT);
  const visRetained = Atomics.load(atomics, Q_VIS_POINTS_RETAINED);
  return Object.freeze({
    da_plans_active: Atomics.load(atomics, Q_DA_PLANS_ACTIVE),
    da_chunks_inflight: Atomics.load(atomics, Q_DA_CHUNKS_INFLIGHT),
    da_points_inflight: daInflight,
    vis_charts_mounted: Atomics.load(atomics, Q_VIS_CHARTS_MOUNTED),
    vis_charts_interactive: Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE),
    vis_points_retained: visRetained,
    total_points_live: daInflight + visRetained,
    gov_compactions_total: Atomics.load(atomics, Q_GOV_COMPACTIONS),
    gov_backpressure_stalls_total: Atomics.load(atomics, Q_GOV_STALLS),
    max_total_points: Atomics.load(atomics, Q_MAX_TOTAL_POINTS),
    max_da_inflight_points: Atomics.load(atomics, Q_MAX_DA_INFLIGHT),
    sharedMemory,
  });
}

/**
 * Wrap an async factory in a cold, stateless `PromiseLike` query that runs inside `op()` only on `await`.
 * @template R
 * @param {(runOpts: Record<string, any>) => Promise<R>} execFn
 * @param {Record<string, any>} baseOpts
 */
function makeDeferredQuery(execFn, baseOpts) {
  const query = {
    /** @param {Record<string, any>} nextOpts */
    with(nextOpts) {
      return makeDeferredQuery(execFn, { ...baseOpts, ...nextOpts });
    },
    /**
     * @param {((v: R | undefined) => any) | null} [onFulfilled]
     * @param {((e: unknown) => any) | null} [onRejected]
     */
    // biome-ignore lint/suspicious/noThenProperty: intentional cold PromiseLike query descriptor
    then(onFulfilled, onRejected) {
      return execFn(baseOpts).then(onFulfilled, onRejected);
    },
  };
  return Object.freeze(query);
}

/**
 * Compile and bind a declarative `plan.json` DAG (`DaPlanSpec`) without starting I/O until pulled or `await`ed.
 * @param {string | Record<string, any>} planInput
 * @param {{ sources: Record<string, any>, params?: Record<string, any>, exts?: Record<string, Function> }} bindings
 * @param {{ key?: string, abort?: boolean, signal?: AbortSignal, timeout?: number, batchRows?: number, maxRamBytes?: number, maxRecordBytes?: number }} [options]
 */
function createPlanHandle(planInput, bindings, options = {}) {
  const report = validate(planInput);
  if (!report.ok || !report.spec) {
    const summary = report.diagnostics
      .filter((d) => d.severity === "error")
      .map((d) => `${d.pointer || "/"}: ${d.message}`)
      .join("; ");
    throw new TypeError(`da: invalid plan.json — ${summary}`);
  }

  const spec = report.spec;
  const { atomics } = ensureQuotaLedger();

  /** @param {string} outputName */
  const resolveTargetId = (outputName) => {
    const id = spec.outputs[outputName];
    if (!id) throw new Error(`da: unknown output "${outputName}"`);
    return id;
  };

  /** @param {Record<string, any>} runOpts @param {AbortSignal} signal */
  const makeRunCtx = (runOpts, signal) => ({
    signal,
    batchRows: Math.max(16, Math.trunc(runOpts.batchRows ?? options.batchRows ?? 2048)),
    maxRamBytes: runOpts.maxRamBytes ?? options.maxRamBytes ?? 128 * 1024 * 1024,
    maxRecordBytes: runOpts.maxRecordBytes ?? options.maxRecordBytes ?? 4 * 1024 * 1024,
    atomics,
  });

  /**
   * @param {string} outputName
   * @param {number} limit
   * @param {boolean} shortCircuit
   */
  const runBoundedQuery = (outputName, limit, shortCircuit) => {
    const targetId = resolveTargetId(outputName);
    return makeDeferredQuery(
      (runOpts) =>
        op(
          {
            key: runOpts.key,
            abort: runOpts.abort,
            signal: runOpts.signal,
            timeout: runOpts.timeout,
          },
          async ({ signal, abort }) => {
            Atomics.add(atomics, Q_DA_PLANS_ACTIVE, 1);
            /** @type {Array<Record<string, unknown>>} */
            const rows = [];
            try {
              const graph = buildExecutionGraph(
                spec,
                bindings,
                [targetId],
                makeRunCtx(runOpts, signal),
              );
              for await (const chunk of graph.resolveStream(targetId)) {
                if (isDaBatch(chunk)) {
                  if (!shortCircuit && rows.length + chunk.rows > limit) {
                    throw new RangeError(
                      `da.collect("${outputName}"): exceeded maxRows safeguard (${limit})`,
                    );
                  }
                  const take = shortCircuit ? limit - rows.length : chunk.rows;
                  rows.push(...batchToRows(chunk, take));
                } else if (chunk?.[FRAME_TAG]) {
                  chunk.release?.();
                }
                if (shortCircuit && rows.length >= limit) {
                  abort();
                  break;
                }
              }
              return Object.freeze(rows);
            } finally {
              Atomics.sub(atomics, Q_DA_PLANS_ACTIVE, 1);
            }
          },
        ),
      options,
    );
  };

  return Object.freeze({
    spec,
    report,

    /**
     * Cold `AsyncIterable` stream for a named output (yields `VisFrame` slabs from `pack` nodes, or `DaBatch` slabs).
     * @param {string} outputName
     * @param {{ signal?: AbortSignal, batchRows?: number }} [streamOpts]
     */
    stream(outputName, streamOpts = {}) {
      const targetId = resolveTargetId(outputName);
      /** @param {AbortSignal} [consumerSig] */
      const openIter = async function* (consumerSig) {
        const ctrl = new AbortController();
        const signals = [ctrl.signal, streamOpts.signal, options.signal, consumerSig].filter(
          /** @returns {s is AbortSignal} */ (s) => Boolean(s),
        );
        const sig = signals.length > 1 ? AbortSignal.any(signals) : ctrl.signal;
        Atomics.add(atomics, Q_DA_PLANS_ACTIVE, 1);
        try {
          const graph = buildExecutionGraph(
            spec,
            bindings,
            [targetId],
            makeRunCtx(streamOpts, sig),
          );
          for await (const chunk of graph.resolveStream(targetId)) {
            if (sig.aborted) break;
            yield chunk;
          }
        } finally {
          ctrl.abort();
          Atomics.sub(atomics, Q_DA_PLANS_ACTIVE, 1);
        }
      };
      return {
        [OPEN_TAG]: (/** @type {AbortSignal} */ sig) => openIter(sig),
        [Symbol.asyncIterator]: () => openIter(),
      };
    },

    /** @param {string} outputName @param {number} [rows] */
    peek(outputName, rows = 10) {
      return runBoundedQuery(outputName, Math.max(1, Math.trunc(rows)), true);
    },

    /** @param {string} outputName @param {{ maxRows?: number }} [collectOpts] */
    collect(outputName, collectOpts = {}) {
      return runBoundedQuery(
        outputName,
        Math.max(1, Math.trunc(collectOpts.maxRows ?? 50_000)),
        false,
      );
    },

    /**
     * Execute multiple named outputs in a SINGLE shared DAG pass (fan-out via multicast ring).
     * @param {readonly string[]} [outputNames]
     * @param {{ maxRows?: number }} [allOpts]
     */
    all(outputNames = Object.keys(spec.outputs), allOpts = {}) {
      const names = [...outputNames];
      const targets = names.map(resolveTargetId);
      const maxRows = Math.max(1, Math.trunc(allOpts.maxRows ?? 50_000));
      return makeDeferredQuery(
        (runOpts) =>
          op(
            {
              key: runOpts.key,
              abort: runOpts.abort,
              signal: runOpts.signal,
              timeout: runOpts.timeout,
            },
            async ({ signal }) => {
              Atomics.add(atomics, Q_DA_PLANS_ACTIVE, 1);
              try {
                const graph = buildExecutionGraph(
                  spec,
                  bindings,
                  targets,
                  makeRunCtx(runOpts, signal),
                );
                const entries = await Promise.all(
                  names.map(async (name, i) => {
                    /** @type {Array<Record<string, unknown>>} */
                    const rows = [];
                    for await (const chunk of graph.resolveStream(targets[i])) {
                      if (isDaBatch(chunk)) {
                        if (rows.length + chunk.rows > maxRows) {
                          throw new RangeError(
                            `da.all("${name}"): exceeded maxRows safeguard (${maxRows})`,
                          );
                        }
                        rows.push(...batchToRows(chunk));
                      } else if (chunk?.[FRAME_TAG]) {
                        chunk.release?.();
                      }
                    }
                    return /** @type {const} */ ([name, Object.freeze(rows)]);
                  }),
                );
                return Object.freeze(Object.fromEntries(entries));
              } finally {
                Atomics.sub(atomics, Q_DA_PLANS_ACTIVE, 1);
              }
            },
          ),
        options,
      );
    },
  });
}

export const da = Object.assign(createPlanHandle, {
  validate,
  quota,
  frame: frameFromArrays,
  FRAME_TAG,
  QUOTA_TAG,
  OPEN_TAG,
});
