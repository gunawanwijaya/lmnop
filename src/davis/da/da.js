// @ts-check

import { op } from "../../op/op.js";
import { beginDaPlan, endDaPlan, readQuota, setQuotaLimits } from "../_quota.js";
import {
  batchToRows,
  ensureQuotaLedger,
  FRAME_TAG,
  frameFromArrays,
  frameFromGeoJson,
  isDaBatch,
  notifyQuotaWake,
  OPEN_TAG,
  QUOTA_TAG,
} from "./col.js";
import { validate } from "./expr.js";
import { buildExecutionGraph } from "./ops.js";

/**
 * @param {AsyncIterable<any>} stream
 * @param {string} name
 * @param {number} maxRows
 * @param {() => void} onBatch
 * @param {(n: number) => void} onRows
 * @param {() => void} onFrame
 */
async function collectTargetRows(stream, name, maxRows, onBatch, onRows, onFrame) {
  /** @type {Array<Record<string, unknown>>} */
  const rows = [];
  for await (const chunk of stream) {
    if (isDaBatch(chunk)) {
      onBatch();
      if (rows.length + chunk.rows > maxRows) {
        throw new RangeError(`da.all("${name}"): exceeded maxRows safeguard (${maxRows})`);
      }
      onRows(chunk.rows);
      rows.push(...batchToRows(chunk));
    } else if (chunk?.[FRAME_TAG]) {
      onFrame();
      chunk.release?.();
    }
  }
  return /** @type {const} */ ([name, Object.freeze(rows)]);
}

export { FRAME_TAG, OPEN_TAG, QUOTA_TAG, validate };

/**
 * Read or update the shared `da` + `vis` atomic resource governor.
 * @param {{ maxTotalPoints?: number, maxDaInflightPoints?: number }} [limits]
 */
function quota(limits) {
  if (limits) {
    setQuotaLimits(limits);
    notifyQuotaWake();
  }
  const q = readQuota();
  return Object.freeze({
    da_plans_active: q.daPlansActive,
    da_chunks_inflight: q.daChunksInflight,
    da_points_inflight: q.daPointsInflight,
    vis_charts_mounted: q.visChartsMounted,
    vis_charts_interactive: q.visChartsInteractive,
    vis_points_retained: q.visPointsRetained,
    total_points_live: q.daPointsInflight + q.visPointsRetained,
    gov_compactions_total: q.compactions,
    gov_backpressure_stalls_total: q.stalls,
    max_total_points: q.maxTotalPoints,
    max_da_inflight_points: q.maxDaInflightPoints,
    sharedMemory: q.sharedMemory,
  });
}

/**
 * Return a JSON-safe camelCase snapshot of global `da` + `vis` quota telemetry.
 * @returns {import("../davis.d.ts").DaSnapshot}
 */
function inspect() {
  const q = readQuota();
  return Object.freeze({
    activePlans: q.daPlansActive,
    inflightChunks: q.daChunksInflight,
    inflightPoints: q.daPointsInflight,
    retainedPoints: q.visPointsRetained,
    livePoints: q.daPointsInflight + q.visPointsRetained,
    compactions: q.compactions,
    stalls: q.stalls,
    maxTotalPoints: q.maxTotalPoints,
    maxInflightPoints: q.maxDaInflightPoints,
    sharedMemory: q.sharedMemory,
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

/** @param {unknown} n @param {string} label */
function assertRowLimit(n, label) {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 1) {
    throw new RangeError(`da.${label}: row limit must be >= 1`);
  }
  return Math.trunc(n);
}

/**
 * Compile and bind a declarative `plan.json` DAG (`PlanSpec`) without starting I/O until pulled or `await`ed.
 * @param {string | Record<string, any>} planInput
 * @param {{ sources: Record<string, any>, params?: Record<string, any>, exts?: Record<string, Function> }} bindings
 * @param {{ key?: string, abort?: boolean, signal?: AbortSignal, timeout?: number, batchRows?: number, maxRamBytes?: number, maxRecordBytes?: number }} [options]
 */
function createPlanHandle(planInput, bindings, options = {}) {
  if (!bindings?.sources || typeof bindings.sources !== "object") {
    throw new TypeError("da(plan, bindings): bindings.sources object is required");
  }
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
  let activeRuns = 0;
  let emittedBatches = 0;
  let emittedRows = 0;
  let emittedFrames = 0;

  /** @param {string} outputName */
  const resolveTargetId = (outputName) => {
    const id = spec.outputs[outputName];
    if (!id) throw new Error(`da: unknown output "${outputName}"`);
    return id;
  };

  /** @param {Record<string, any>} runOpts @param {AbortSignal} signal */
  const makeRunCtx = (runOpts, signal) => {
    const rawBatch = runOpts.batchRows ?? options.batchRows ?? 2048;
    const maxRamBytes = runOpts.maxRamBytes ?? options.maxRamBytes ?? 128 * 1024 * 1024;
    const maxRecordBytes = runOpts.maxRecordBytes ?? options.maxRecordBytes ?? 4 * 1024 * 1024;
    if (
      !(rawBatch >= 1 && maxRamBytes > 0 && maxRecordBytes > 0) ||
      !Number.isFinite(rawBatch + maxRamBytes + maxRecordBytes)
    ) {
      throw new RangeError("da: batchRows, maxRamBytes, and maxRecordBytes must be finite and > 0");
    }
    return {
      signal,
      batchRows: Math.max(16, Math.trunc(rawBatch)),
      maxRamBytes,
      maxRecordBytes,
      atomics,
    };
  };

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
            activeRuns += 1;
            beginDaPlan();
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
                  emittedBatches += 1;
                  if (!shortCircuit && rows.length + chunk.rows > limit) {
                    throw new RangeError(
                      `da.collect("${outputName}"): exceeded maxRows safeguard (${limit})`,
                    );
                  }
                  const take = shortCircuit ? limit - rows.length : chunk.rows;
                  emittedRows += take;
                  rows.push(...batchToRows(chunk, take));
                } else if (chunk?.[FRAME_TAG]) {
                  emittedFrames += 1;
                  chunk.release?.();
                }
                if (shortCircuit && rows.length >= limit) {
                  abort();
                  break;
                }
              }
              return Object.freeze(rows);
            } finally {
              activeRuns -= 1;
              endDaPlan();
            }
          },
        ),
      options,
    );
  };

  return Object.freeze({
    spec,
    report,

    /** @returns {import("../davis.d.ts").PlanSnapshot} */
    inspect() {
      return Object.freeze({ activeRuns, emittedBatches, emittedRows, emittedFrames });
    },

    /**
     * Cold `AsyncIterable` stream for a named output (yields `Frame` slabs from `pack` nodes, or `DaBatch` slabs).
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
        activeRuns += 1;
        beginDaPlan();
        try {
          const graph = buildExecutionGraph(
            spec,
            bindings,
            [targetId],
            makeRunCtx(streamOpts, sig),
          );
          for await (const chunk of graph.resolveStream(targetId)) {
            if (sig.aborted) break;
            if (isDaBatch(chunk)) {
              emittedBatches += 1;
              emittedRows += chunk.rows;
            } else if (chunk?.[FRAME_TAG]) {
              emittedFrames += 1;
            }
            yield chunk;
          }
        } finally {
          ctrl.abort();
          activeRuns -= 1;
          endDaPlan();
        }
      };
      return {
        [OPEN_TAG]: (/** @type {AbortSignal} */ sig) => openIter(sig),
        [Symbol.asyncIterator]: () => openIter(),
      };
    },

    /** @param {string} outputName @param {number} [rows] */
    peek(outputName, rows = 10) {
      return runBoundedQuery(outputName, assertRowLimit(rows, "peek"), true);
    },

    /** @param {string} outputName @param {{ maxRows?: number }} [collectOpts] */
    collect(outputName, collectOpts = {}) {
      return runBoundedQuery(
        outputName,
        assertRowLimit(collectOpts.maxRows ?? 50_000, "collect"),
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
      const maxRows = assertRowLimit(allOpts.maxRows ?? 50_000, "all");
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
              activeRuns += 1;
              beginDaPlan();
              try {
                const graph = buildExecutionGraph(
                  spec,
                  bindings,
                  targets,
                  makeRunCtx(runOpts, signal),
                );
                const entries = await Promise.all(
                  names.map((name, i) =>
                    collectTargetRows(
                      graph.resolveStream(targets[i]),
                      name,
                      maxRows,
                      () => {
                        emittedBatches += 1;
                      },
                      (n) => {
                        emittedRows += n;
                      },
                      () => {
                        emittedFrames += 1;
                      },
                    ),
                  ),
                );
                return Object.freeze(Object.fromEntries(entries));
              } finally {
                activeRuns -= 1;
                endDaPlan();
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
  inspect,
  frame: frameFromArrays,
  geo: frameFromGeoJson,
  FRAME_TAG,
  QUOTA_TAG,
  OPEN_TAG,
});
