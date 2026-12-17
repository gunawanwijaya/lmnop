// @ts-check

import { UNSAFE_KEYS } from "../../_shared.js";
import { releaseDaInflight, tryAcquireDaInflight } from "../_quota.js";
import {
  runAssignStream,
  runDropNullsStream,
  runGroupByStream,
  runJoinStream,
  runMuxStream,
  runSortByStream,
  runWindowStream,
} from "./_streams.js";
import {
  allocCol,
  ensureQuotaLedger,
  FRAME_TAG,
  gatherRows,
  inferDTypeFromSample,
  isDaBatch,
  isValidAt,
  notifyQuotaWake,
  parseDType,
  readAsNumber,
  rowsToBatch,
  toFixedBigInt,
  writeColumnCell,
} from "./col.js";
import { evalExpr } from "./expr.js";

const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/**
 * @param {Float64Array} origins
 * @param {import("./col.js").DaBatch} batch
 * @param {string[]} colNames
 * @param {number} D
 * @param {number} N
 */
function fillF32Origins(origins, batch, colNames, D, N) {
  for (let c = 0; c < D; c += 1) {
    const col = batch.cols[colNames[c]];
    if (!col) continue;
    for (let r = 0; r < N; r += 1) {
      const v = readAsNumber(col, r);
      if (Number.isFinite(v)) {
        origins[c] = v;
        break;
      }
    }
  }
}

/**
 * @param {AsyncIterable<import("./col.js").DaBatch>} upstream
 * @param {any} node
 * @param {any} ctx
 */
async function* runPackStream(upstream, node, ctx) {
  const colNames = /** @type {string[]} */ (node.cols);
  const D = colNames.length;
  const useF32 = (node.precision ?? "f32") === "f32";
  const kind = node.kind === "grid" ? "grid" : "cols";
  /** @type {ArrayBuffer[]} */
  const freeBuffers = [];
  /** @type {Float64Array | null} */
  let origins = null;
  /** @type {Set<() => void>} */
  const inflightReleases = new Set();

  try {
    for await (const batch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (upstream)) {
      if (ctx.signal.aborted) break;
      const N = batch.rows;
      if (N === 0) continue;

      if (!origins) {
        origins = new Float64Array(D);
        if (useF32) fillF32Origins(origins, batch, colNames, D, N);
      }

      const points = D * N;
      await acquireFrameQuota(points, ctx.signal, ctx.atomics);
      if (ctx.signal.aborted) break;

      const bytesNeeded = points * (useF32 ? 4 : 8);
      const recycled =
        freeBuffers.length > 0 && freeBuffers[freeBuffers.length - 1].byteLength === bytesNeeded
          ? freeBuffers.pop()
          : new ArrayBuffer(bytesNeeded);
      const data = useF32
        ? new Float32Array(/** @type {ArrayBuffer} */ (recycled))
        : new Float64Array(/** @type {ArrayBuffer} */ (recycled));

      if (kind === "cols") {
        for (let c = 0; c < D; c += 1) {
          const col = batch.cols[colNames[c]];
          const base = origins[c];
          const offset = c * N;
          for (let r = 0; r < N; r += 1) {
            const v = col ? readAsNumber(col, r) : Number.NaN;
            data[offset + r] = Number.isFinite(v) ? v - base : Number.NaN;
          }
        }
      } else {
        for (let r = 0; r < N; r += 1) {
          for (let c = 0; c < D; c += 1) {
            const col = batch.cols[colNames[c]];
            const v = col ? readAsNumber(col, r) : Number.NaN;
            data[r * D + c] = Number.isFinite(v) ? v - origins[c] : Number.NaN;
          }
        }
      }

      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        inflightReleases.delete(release);
        releaseDaInflight(points, ctx.atomics);
        if (data.buffer.byteLength === bytesNeeded && freeBuffers.length < 8) {
          freeBuffers.push(data.buffer);
        }
        notifyQuotaWake();
      };
      inflightReleases.add(release);

      yield/** @type {import("./col.js").VisFrame} */ ({
        [FRAME_TAG]: true,
        kind,
        shape: kind === "cols" ? [D, N] : [N, D],
        data,
        origins: origins.slice(),
        cols: colNames,
        release,
      });
    }
  } finally {
    for (const rel of [...inflightReleases]) rel();
  }
}

/**
 * @param {import("./col.js").DaCol} src
 * @param {string} k
 * @param {number} rows
 * @param {any} strategy
 * @param {Record<string, any>} lastSeen
 * @param {Record<string, { n: number, sum: number }>} running
 */
function fillNullColumn(src, k, rows, strategy, lastSeen, running) {
  const isFloat = src.data instanceof Float64Array || src.data instanceof Float32Array;
  if (!src.valid && !isFloat) {
    if (rows > 0) lastSeen[k] = src.data[rows - 1];
    return src;
  }
  const dst = allocCol(src.dtype, rows);
  const isFixed = dst.dtype.startsWith("fixed:");
  const hasMapDefault = typeof strategy === "object" && strategy !== null && k in strategy;
  for (let i = 0; i < rows; i += 1) {
    if (isValidAt(src, i)) {
      const val = src.data[i];
      dst.data[i] = val;
      lastSeen[k] = val;
      if (typeof val === "number") {
        if (!running[k]) running[k] = { n: 0, sum: 0 };
        const stat = running[k];
        stat.n += 1;
        stat.sum += val;
      }
      continue;
    }
    if (strategy === "forward" && k in lastSeen) {
      dst.data[i] = lastSeen[k];
    } else if (strategy === "mean" && running[k]?.n > 0) {
      /** @type {Float64Array} */ (dst.data)[i] = running[k].sum / running[k].n;
    } else if (hasMapDefault) {
      dst.data[i] = isFixed ? (toFixedBigInt(strategy[k], dst.scale) ?? 0n) : strategy[k];
    } else {
      dst.data[i] = isFixed ? 0n : dst.dtype === "utf8" ? "" : 0;
    }
  }
  return dst;
}

/**
 * Slice a columnar `{ col: TypedArray | Array }` object directly into a `DaBatch` with zero row objects.
 * @param {Record<string, any>} table
 * @param {string[]} keys
 * @param {number} start
 * @param {number} end
 * @param {Record<string, string> | undefined} schema
 * @returns {import("./col.js").DaBatch}
 */
function sliceColumnarBatch(table, keys, start, end, schema) {
  const n = end - start;
  /** @type {Record<string, import("./col.js").DaCol>} */
  const cols = Object.create(null);

  for (let kIdx = 0; kIdx < keys.length; kIdx += 1) {
    const key = keys[kIdx];
    const src = table[key];
    let spec = schema?.[key];
    if (!spec) {
      if (src instanceof Float32Array) spec = "f32";
      else if (src instanceof Int32Array) spec = "i32";
      else if (src instanceof BigInt64Array) spec = "fixed:0";
      else if (src instanceof Float64Array) spec = "f64";
      else {
        let sample = null;
        for (let i = start; i < end; i += 1) {
          const v = src[i];
          if (v !== null && v !== undefined && v !== "") {
            sample = v;
            break;
          }
        }
        spec = inferDTypeFromSample(sample);
      }
    }

    const { dtype, kind, scale } = parseDType(spec);
    if (
      (kind === "f64" && src instanceof Float64Array) ||
      (kind === "f32" && src instanceof Float32Array) ||
      (kind === "i32" && src instanceof Int32Array) ||
      (kind === "fixed" && src instanceof BigInt64Array)
    ) {
      cols[key] = { dtype, scale, data: src.subarray(start, end), valid: null };
      continue;
    }

    const col = allocCol(spec, n);
    for (let i = 0; i < n; i += 1) {
      writeColumnCell(col, kind, scale, n, i, src[start + i]);
    }
    cols[key] = col;
  }
  return { rows: n, cols };
}

/**
 * Normalize an in-memory table, row array, ReadableStream, Response, Iterable, AsyncIterable,
 * or dangling source `ext` into bounded `DaBatch` or raw byte-chunk streams.
 * @param {any} rawSource
 * @param {Record<string, string> | undefined} schema
 * @param {{ signal: AbortSignal, batchRows: number, maxRecordBytes: number, atomics: Int32Array }} ctx
 * @returns {AsyncGenerator<any, void, undefined>}
 */
export async function* ingestSource(rawSource, schema, ctx) {
  const resolved =
    typeof rawSource === "function" ? await rawSource(ctx) : await Promise.resolve(rawSource);
  if (resolved === null || resolved === undefined) return;

  if (typeof Response !== "undefined" && resolved instanceof Response) {
    if (resolved.body) yield* ingestSource(resolved.body, schema, ctx);
    return;
  }

  if (typeof ReadableStream !== "undefined" && resolved instanceof ReadableStream) {
    const reader = resolved.getReader();
    const onAb = () => {
      void reader.cancel().catch(() => {});
    };
    ctx.signal.addEventListener("abort", onAb, { once: true });
    try {
      while (!ctx.signal.aborted) {
        const { value, done } = await reader.read();
        if (done) break;
        const bytes =
          value instanceof Uint8Array
            ? value.byteLength
            : typeof value === "string"
              ? value.length
              : 0;
        if (bytes > ctx.maxRecordBytes) {
          throw new RangeError(
            `da: stream chunk (${bytes} B) exceeded maxRecordBytes (${ctx.maxRecordBytes} B)`,
          );
        }
        yield value;
      }
    } finally {
      ctx.signal.removeEventListener("abort", onAb);
      reader.releaseLock();
    }
    return;
  }

  if (
    typeof resolved === "object" &&
    !Array.isArray(resolved) &&
    !ArrayBuffer.isView(resolved) &&
    !(Symbol.asyncIterator in resolved) &&
    !(Symbol.iterator in resolved)
  ) {
    const keys = Object.keys(resolved).filter(
      (k) => !UNSAFE_KEYS.has(k) && (Array.isArray(resolved[k]) || ArrayBuffer.isView(resolved[k])),
    );
    const total = keys.length > 0 ? resolved[keys[0]].length : 0;
    let sliceT0 = nowMs();
    for (let start = 0; start < total; start += ctx.batchRows) {
      if (ctx.signal.aborted) return;
      const end = Math.min(total, start + ctx.batchRows);
      yield sliceColumnarBatch(resolved, keys, start, end, schema);
      if (nowMs() - sliceT0 > 4) {
        await new Promise((r) => setTimeout(r, 0));
        sliceT0 = nowMs();
      }
    }
    return;
  }

  if (Array.isArray(resolved)) {
    let sliceT0 = nowMs();
    for (let start = 0; start < resolved.length; start += ctx.batchRows) {
      if (ctx.signal.aborted) return;
      yield rowsToBatch(resolved.slice(start, start + ctx.batchRows), schema);
      if (nowMs() - sliceT0 > 4) {
        await new Promise((r) => setTimeout(r, 0));
        sliceT0 = nowMs();
      }
    }
    return;
  }

  /** @type {Array<Record<string, unknown>>} */
  let rowBuf = [];
  const iter =
    Symbol.asyncIterator in Object(resolved)
      ? resolved[Symbol.asyncIterator]()
      : resolved[Symbol.iterator]();

  try {
    while (!ctx.signal.aborted) {
      const step = await iter.next();
      if (step.done) break;
      const item = step.value;
      if (isDaBatch(item) || item instanceof Uint8Array || typeof item === "string") {
        if (rowBuf.length > 0) {
          yield rowsToBatch(rowBuf, schema);
          rowBuf = [];
        }
        yield item;
      } else if (Array.isArray(item)) {
        for (let i = 0; i < item.length; i += 1) {
          rowBuf.push(item[i]);
          if (rowBuf.length >= ctx.batchRows) {
            yield rowsToBatch(rowBuf, schema);
            rowBuf = [];
          }
        }
      } else if (item && typeof item === "object") {
        rowBuf.push(item);
        if (rowBuf.length >= ctx.batchRows) {
          yield rowsToBatch(rowBuf, schema);
          rowBuf = [];
        }
      }
    }
    if (rowBuf.length > 0 && !ctx.signal.aborted) {
      yield rowsToBatch(rowBuf, schema);
    }
  } finally {
    await iter.return?.();
  }
}

/**
 * Credit-bounded multicast hub for diamond/multi-branch DAGs.
 * @template T
 * @param {() => AsyncIterable<T>} factory
 * @param {number} branchCount
 * @param {number} [highWaterMark]
 */
export function createMulticast(factory, branchCount, highWaterMark = 4) {
  /** @type {Array<{ queue: T[], closed: boolean, wake: (() => void) | null }>} */
  const subs = Array.from({ length: branchCount }, () => ({
    queue: [],
    closed: false,
    wake: null,
  }));
  /** @type {AsyncIterator<T> | null} */
  let upstream = null;
  let done = false;
  /** @type {unknown} */
  let fatal = null;
  let pumping = false;
  /** @type {(() => void) | null} */
  let resumePump = null;

  const pump = async () => {
    if (pumping || done) return;
    pumping = true;
    if (!upstream) upstream = factory()[Symbol.asyncIterator]();
    try {
      while (!done) {
        const active = subs.filter((s) => !s.closed);
        if (active.some((s) => s.queue.length >= highWaterMark)) {
          await new Promise((r) => {
            resumePump = () => r(undefined);
          });
          continue;
        }
        const step = await upstream.next();
        if (step.done) {
          done = true;
        } else {
          for (const s of subs) {
            if (!s.closed) s.queue.push(step.value);
          }
        }
        for (const s of subs) {
          const w = s.wake;
          s.wake = null;
          w?.();
        }
      }
    } catch (err) {
      fatal = err;
      done = true;
      for (const s of subs) {
        const w = s.wake;
        s.wake = null;
        w?.();
      }
    } finally {
      pumping = false;
    }
  };

  return subs.map((sub) => ({
    async *[Symbol.asyncIterator]() {
      void pump();
      try {
        while (true) {
          if (sub.queue.length > 0) {
            const val = /** @type {T} */ (sub.queue.shift());
            const r = resumePump;
            resumePump = null;
            r?.();
            yield val;
            continue;
          }
          if (fatal) throw fatal;
          if (done) break;
          void pump();
          await new Promise((r) => {
            sub.wake = () => r(undefined);
          });
        }
      } finally {
        sub.closed = true;
        sub.queue.length = 0;
        const r = resumePump;
        resumePump = null;
        r?.();
        if (subs.every((s) => s.closed) && upstream && !done) {
          done = true;
          await upstream.return?.();
        }
      }
    },
  }));
}

/**
 * Acquire atomic quota headroom before allocating/emitting a `Frame` slab.
 * Uses 0ms same-realm wake callbacks with a 4ms fallback for cross-Worker SAB contention.
 * @param {number} pointsNeeded
 * @param {AbortSignal} signal
 * @param {Int32Array} atomics
 */
async function acquireFrameQuota(pointsNeeded, signal, atomics) {
  const { wake } = ensureQuotaLedger();
  while (!signal.aborted) {
    if (tryAcquireDaInflight(pointsNeeded, atomics)) return;
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        wake?.delete(done);
        signal.removeEventListener("abort", done);
        resolve(undefined);
      };
      const timer = setTimeout(done, 4);
      wake?.add(done);
      signal.addEventListener("abort", done, { once: true });
    });
  }
}

/**
 * Compile and execute a subgraph rooted at `targetIds` for a single cold pull.
 * @param {Record<string, any>} spec
 * @param {Record<string, any>} bindings
 * @param {string[]} targetIds
 * @param {{ signal: AbortSignal, batchRows: number, maxRamBytes: number, maxRecordBytes: number, atomics: Int32Array }} ctx
 */
export function buildExecutionGraph(spec, bindings, targetIds, ctx) {
  const nodes = spec.nodes;
  const mergedParams = { ...spec.params, ...bindings.params };

  /** @type {Record<string, number>} */
  const degree = Object.create(null);
  /** @type {Set<string>} */
  const seen = new Set();

  /** @param {string} id */
  const countEdges = (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    const n = nodes[id];
    const ups =
      n.op === "source"
        ? []
        : n.op === "mux" || n.op === "concat"
          ? n.from
          : n.op === "join"
            ? [n.from, n.right]
            : [n.from];
    for (const u of ups) {
      degree[u] = (degree[u] ?? 0) + 1;
      countEdges(u);
    }
  };
  for (const t of targetIds) {
    degree[t] = (degree[t] ?? 0) + 1;
    countEdges(t);
  }

  /** @type {Map<string, Array<AsyncIterable<any>>>} */
  const forks = new Map();

  /** @param {string} id @returns {AsyncIterable<any>} */
  const resolveStream = (id) => {
    const consumers = degree[id] ?? 1;
    if (consumers > 1) {
      let pool = forks.get(id);
      if (!pool) {
        pool = createMulticast(() => createNodeStream(id), consumers, 4);
        forks.set(id, pool);
      }
      const branch = pool.shift();
      if (branch) return branch;
    }
    return createNodeStream(id);
  };

  /** @param {string} id @returns {AsyncIterable<any>} */
  const createNodeStream = (id) => {
    const node = nodes[id];

    if (node.op === "source") {
      if (!bindings?.sources || !(node.bind in bindings.sources)) {
        throw new Error(`da: missing source binding "${node.bind}" for node "${id}"`);
      }
      return ingestSource(bindings.sources[node.bind], node.schema, ctx);
    }

    if (node.op === "via") {
      const ext = bindings?.exts?.[node.ext];
      if (typeof ext !== "function") {
        throw new Error(`da: missing ext "${node.ext}" for node "${id}"`);
      }
      const upstream = resolveStream(node.from);
      return ingestSource(
        () => ext(upstream, { ...ctx, params: node.params ?? {} }),
        node.schema,
        ctx,
      );
    }

    if (node.op === "filter") {
      const upstream = resolveStream(node.from);
      return {
        async *[Symbol.asyncIterator]() {
          for await (const batch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (
            upstream
          )) {
            if (ctx.signal.aborted) break;
            const mask = evalExpr(node.where, batch, mergedParams);
            /** @type {number[]} */
            const keep = [];
            for (let i = 0; i < batch.rows; i += 1) {
              if (isValidAt(mask, i) && mask.data[i]) keep.push(i);
            }
            if (keep.length === batch.rows) yield batch;
            else if (keep.length > 0) yield gatherRows(batch, keep);
          }
        },
      };
    }

    if (node.op === "select") {
      const upstream = resolveStream(node.from);
      return {
        async *[Symbol.asyncIterator]() {
          for await (const batch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (
            upstream
          )) {
            /** @type {Record<string, import("./col.js").DaCol>} */
            const cols = Object.create(null);
            for (const c of node.cols) {
              if (!UNSAFE_KEYS.has(c) && batch.cols[c]) cols[c] = batch.cols[c];
            }
            yield { rows: batch.rows, cols };
          }
        },
      };
    }

    if (node.op === "assign") {
      const upstream = resolveStream(node.from);
      return { [Symbol.asyncIterator]: () => runAssignStream(upstream, node, mergedParams) };
    }

    if (node.op === "dropNulls") {
      const upstream = resolveStream(node.from);
      return { [Symbol.asyncIterator]: () => runDropNullsStream(upstream, node) };
    }

    if (node.op === "fillNull") {
      const upstream = resolveStream(node.from);
      return {
        async *[Symbol.asyncIterator]() {
          /** @type {Record<string, any>} */
          const lastSeen = Object.create(null);
          /** @type {Record<string, { n: number, sum: number }>} */
          const running = Object.create(null);

          for await (const batch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (
            upstream
          )) {
            /** @type {Record<string, import("./col.js").DaCol>} */
            const cols = Object.create(null);
            for (const [k, src] of Object.entries(batch.cols)) {
              cols[k] = fillNullColumn(src, k, batch.rows, node.strategy, lastSeen, running);
            }
            yield { rows: batch.rows, cols };
          }
        },
      };
    }

    if (node.op === "window") {
      const upstream = resolveStream(node.from);
      return { [Symbol.asyncIterator]: () => runWindowStream(upstream, node) };
    }

    if (node.op === "groupBy") {
      const upstream = resolveStream(node.from);
      return { [Symbol.asyncIterator]: () => runGroupByStream(upstream, node, ctx) };
    }

    if (node.op === "sortBy") {
      const upstream = resolveStream(node.from);
      return { [Symbol.asyncIterator]: () => runSortByStream(upstream, node, ctx) };
    }

    if (node.op === "join") {
      const leftStream = resolveStream(node.from);
      const rightStream = resolveStream(node.right);
      return { [Symbol.asyncIterator]: () => runJoinStream(leftStream, rightStream, node, ctx) };
    }

    if (node.op === "concat") {
      const branches = /** @type {string[]} */ (node.from).map((u) => resolveStream(u));
      return {
        async *[Symbol.asyncIterator]() {
          for (const b of branches) {
            for await (const batch of b) {
              if (ctx.signal.aborted) return;
              yield batch;
            }
          }
        },
      };
    }

    if (node.op === "mux") {
      const branches = /** @type {string[]} */ (node.from).map((u) => resolveStream(u));
      return { [Symbol.asyncIterator]: () => runMuxStream(branches, ctx) };
    }

    // `node.op === "pack"` (validated by `validate()` against `VALID_OPS`)
    const upstream = resolveStream(node.from);
    return { [Symbol.asyncIterator]: () => runPackStream(upstream, node, ctx) };
  };

  return { resolveStream };
}
