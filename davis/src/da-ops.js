// @ts-check
import {
  allocCol,
  batchToRows,
  ensureValidityMask,
  FRAME_TAG,
  gatherRows,
  isDaBatch,
  isValidAt,
  Q_DA_CHUNKS_INFLIGHT,
  Q_DA_POINTS_INFLIGHT,
  Q_GOV_STALLS,
  Q_MAX_DA_INFLIGHT,
  Q_MAX_TOTAL_POINTS,
  Q_VIS_POINTS_RETAINED,
  readAsNumber,
  rowsToBatch,
  toFixedBigInt,
  UNSAFE_KEYS,
} from "./da-col.js";
import { evalExpr } from "./da-expr.js";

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
    const target = !resolved.bodyUsed && !resolved.body?.locked ? resolved.clone() : resolved;
    if (target.body) yield* ingestSource(target.body, schema, ctx);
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
    for (let start = 0; start < total; start += ctx.batchRows) {
      if (ctx.signal.aborted) return;
      const end = Math.min(total, start + ctx.batchRows);
      const sliceLen = end - start;
      /** @type {Array<Record<string, unknown>>} */
      const rows = new Array(sliceLen);
      for (let i = 0; i < sliceLen; i += 1) {
        /** @type {Record<string, unknown>} */
        const r = {};
        for (const k of keys) r[k] = resolved[k][start + i];
        rows[i] = r;
      }
      yield rowsToBatch(rows, schema);
      if (start > 0) await new Promise((r) => setTimeout(r, 0));
    }
    return;
  }

  if (Array.isArray(resolved)) {
    for (let start = 0; start < resolved.length; start += ctx.batchRows) {
      if (ctx.signal.aborted) return;
      yield rowsToBatch(resolved.slice(start, start + ctx.batchRows), schema);
      if (start > 0) await new Promise((r) => setTimeout(r, 0));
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
        if (active.length === 0) {
          done = true;
          await upstream.return?.();
          break;
        }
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
 * Acquire atomic quota headroom before allocating/emitting a `VisFrame` slab.
 * @param {number} pointsNeeded
 * @param {AbortSignal} signal
 * @param {Int32Array} atomics
 */
async function acquireFrameQuota(pointsNeeded, signal, atomics) {
  while (!signal.aborted) {
    const inflight = Atomics.load(atomics, Q_DA_POINTS_INFLIGHT);
    const retained = Atomics.load(atomics, Q_VIS_POINTS_RETAINED);
    const maxInflight = Atomics.load(atomics, Q_MAX_DA_INFLIGHT);
    const maxTotal = Atomics.load(atomics, Q_MAX_TOTAL_POINTS);

    if (
      (inflight === 0 || inflight + pointsNeeded <= maxInflight) &&
      (inflight + retained === 0 || inflight + retained + pointsNeeded <= maxTotal)
    ) {
      Atomics.add(atomics, Q_DA_CHUNKS_INFLIGHT, 1);
      Atomics.add(atomics, Q_DA_POINTS_INFLIGHT, pointsNeeded);
      return;
    }
    Atomics.add(atomics, Q_GOV_STALLS, 1);
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        signal.removeEventListener("abort", onAbort);
        resolve(undefined);
      }, 4);
      const onAbort = () => {
        clearTimeout(timer);
        resolve(undefined);
      };
      signal.addEventListener("abort", onAbort, { once: true });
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
    const ups = n.op === "source" ? [] : n.op === "mux" || n.op === "concat" ? n.from : [n.from];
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
          for await (const batch of /** @type {AsyncIterable<import("./da-col.js").DaBatch>} */ (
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
          for await (const batch of /** @type {AsyncIterable<import("./da-col.js").DaBatch>} */ (
            upstream
          )) {
            /** @type {Record<string, import("./da-col.js").DaCol>} */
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
      return {
        async *[Symbol.asyncIterator]() {
          for await (const batch of /** @type {AsyncIterable<import("./da-col.js").DaBatch>} */ (
            upstream
          )) {
            /** @type {Record<string, import("./da-col.js").DaCol>} */
            const nextCols = Object.assign(Object.create(null), batch.cols);
            const working = { rows: batch.rows, cols: nextCols };
            for (const [colName, exprSpec] of Object.entries(node.cols)) {
              if (!UNSAFE_KEYS.has(colName)) {
                nextCols[colName] = evalExpr(exprSpec, working, mergedParams);
              }
            }
            yield working;
          }
        },
      };
    }

    if (node.op === "dropNulls") {
      const upstream = resolveStream(node.from);
      return {
        async *[Symbol.asyncIterator]() {
          for await (const batch of /** @type {AsyncIterable<import("./da-col.js").DaBatch>} */ (
            upstream
          )) {
            const checkCols = node.cols ?? Object.keys(batch.cols);
            /** @type {number[]} */
            const keep = [];
            for (let r = 0; r < batch.rows; r += 1) {
              let ok = true;
              for (const c of checkCols) {
                if (batch.cols[c] && !isValidAt(batch.cols[c], r)) {
                  ok = false;
                  break;
                }
              }
              if (ok) keep.push(r);
            }
            if (keep.length === batch.rows) yield batch;
            else if (keep.length > 0) yield gatherRows(batch, keep);
          }
        },
      };
    }

    if (node.op === "fillNull") {
      const upstream = resolveStream(node.from);
      return {
        async *[Symbol.asyncIterator]() {
          /** @type {Record<string, any>} */
          const lastSeen = Object.create(null);
          /** @type {Record<string, { n: number, sum: number }>} */
          const running = Object.create(null);

          for await (const batch of /** @type {AsyncIterable<import("./da-col.js").DaBatch>} */ (
            upstream
          )) {
            /** @type {Record<string, import("./da-col.js").DaCol>} */
            const cols = Object.create(null);
            for (const [k, src] of Object.entries(batch.cols)) {
              if (!src.valid) {
                if (batch.rows > 0) lastSeen[k] = src.data[batch.rows - 1];
                cols[k] = src;
                continue;
              }
              const dst = allocCol(src.dtype, batch.rows);
              for (let i = 0; i < batch.rows; i += 1) {
                if (isValidAt(src, i)) {
                  const val = src.data[i];
                  dst.data[i] = val;
                  lastSeen[k] = val;
                  if (typeof val === "number") {
                    if (!running[k]) running[k] = { n: 0, sum: 0 };
                    running[k].n += 1;
                    running[k].sum += val;
                  }
                } else if (node.strategy === "forward" && k in lastSeen) {
                  dst.data[i] = lastSeen[k];
                } else if (node.strategy === "mean" && running[k]?.n > 0) {
                  /** @type {Float64Array} */ (dst.data)[i] = running[k].sum / running[k].n;
                } else if (
                  typeof node.strategy === "object" &&
                  node.strategy !== null &&
                  k in node.strategy
                ) {
                  dst.data[i] = dst.dtype.startsWith("fixed:")
                    ? (toFixedBigInt(node.strategy[k], dst.scale) ?? 0n)
                    : node.strategy[k];
                } else {
                  dst.data[i] = dst.dtype.startsWith("fixed:") ? 0n : dst.dtype === "utf8" ? "" : 0;
                }
              }
              cols[k] = dst;
            }
            yield { rows: batch.rows, cols };
          }
        },
      };
    }

    if (node.op === "window") {
      const upstream = resolveStream(node.from);
      const winSize = Math.max(2, Math.trunc(node.size));
      const step = Math.max(1, Math.trunc(node.step ?? 1));
      const specs = Object.entries(/** @type {Record<string, [string, string]>} */ (node.cols));

      return {
        async *[Symbol.asyncIterator]() {
          /** @type {Record<string, Float64Array>} */
          const rings = Object.create(null);
          let seen = 0;

          for await (const batch of /** @type {AsyncIterable<import("./da-col.js").DaBatch>} */ (
            upstream
          )) {
            /** @type {number[]} */
            const emitIndices = [];
            /** @type {Record<string, number[]>} */
            const computed = Object.create(null);
            for (const [outCol] of specs) computed[outCol] = [];
            for (const [, [, ref]] of specs) {
              const cName = ref.slice(1);
              if (!rings[cName]) rings[cName] = new Float64Array(winSize);
            }

            for (let r = 0; r < batch.rows; r += 1) {
              const slot = seen % winSize;
              for (const [, [, ref]] of specs) {
                const cName = ref.slice(1);
                rings[cName][slot] = batch.cols[cName]
                  ? readAsNumber(batch.cols[cName], r)
                  : Number.NaN;
              }
              seen += 1;

              if ((seen - 1) % step === 0) {
                const len = Math.min(seen, winSize);
                emitIndices.push(r);
                for (const [outCol, [agg, ref]] of specs) {
                  const buf = rings[ref.slice(1)];
                  let sum = 0;
                  let comp = 0;
                  let count = 0;
                  let lo = Number.POSITIVE_INFINITY;
                  let hi = Number.NEGATIVE_INFINITY;

                  for (let j = 0; j < len; j += 1) {
                    const v = buf[j];
                    if (!Number.isFinite(v)) continue;
                    count += 1;
                    if (v < lo) lo = v;
                    if (v > hi) hi = v;
                    const t = sum + v;
                    comp += Math.abs(sum) >= Math.abs(v) ? sum - t + v : v - t + sum;
                    sum = t;
                  }
                  const exactSum = sum + comp;
                  const mean = count > 0 ? exactSum / count : Number.NaN;
                  let val =
                    agg === "min" ? lo : agg === "max" ? hi : agg === "sum" ? exactSum : mean;
                  if (agg === "std" && count > 1) {
                    let s2 = 0;
                    for (let j = 0; j < len; j += 1) {
                      if (Number.isFinite(buf[j])) s2 += (buf[j] - mean) ** 2;
                    }
                    val = Math.sqrt(s2 / (count - 1));
                  }
                  computed[outCol].push(count > 0 ? val : Number.NaN);
                }
              }
            }

            if (emitIndices.length > 0) {
              const sub = gatherRows(batch, emitIndices);
              for (const [outCol] of specs) {
                const col = allocCol("f64", emitIndices.length);
                const arr = computed[outCol];
                for (let i = 0; i < arr.length; i += 1) {
                  if (!Number.isFinite(arr[i])) ensureValidityMask(col, arr.length)[i] = 0;
                  /** @type {Float64Array} */ else col.data[i] = arr[i];
                }
                sub.cols[outCol] = col;
              }
              yield sub;
            }
          }
        },
      };
    }

    if (node.op === "groupBy") {
      const upstream = resolveStream(node.from);
      const keys = /** @type {string[]} */ (node.keys ?? []);
      const aggs = Object.entries(
        /** @type {Record<string, [string, string, number?]>} */ (node.aggs),
      );
      const maxGroups = node.maxGroups ?? 100_000;

      /** @param {unknown[]} keyVals */
      const makeEntry = (keyVals) => {
        /** @type {Record<string, any>} */
        const states = Object.create(null);
        for (const [outName, [agg, , qArg]] of aggs) {
          states[outName] = {
            agg,
            fixedScale: null,
            count: 0,
            sumBig: 0n,
            minBig: null,
            maxBig: null,
            sum: 0,
            comp: 0,
            m2: 0,
            mean: 0,
            min: Number.POSITIVE_INFINITY,
            max: Number.NEGATIVE_INFINITY,
            sample: [],
            q: qArg ?? 0.5,
          };
        }
        return { keyVals, states };
      };

      /** @param {{ keyVals: unknown[], states: Record<string, any> }} entry @param {import("./da-col.js").DaBatch} batch @param {number} r */
      const stepEntry = (entry, batch, r) => {
        for (const [outName, [, ref]] of aggs) {
          const st = entry.states[outName];
          const col = batch.cols[ref.slice(1)];
          if (!col || !isValidAt(col, r)) continue;
          st.count += 1;

          if (
            col.dtype.startsWith("fixed:") &&
            (st.agg === "sum" || st.agg === "min" || st.agg === "max" || st.agg === "mean")
          ) {
            st.fixedScale = col.scale;
            const bv = /** @type {BigInt64Array} */ (col.data)[r];
            st.sumBig += bv;
            if (st.minBig === null || bv < st.minBig) st.minBig = bv;
            if (st.maxBig === null || bv > st.maxBig) st.maxBig = bv;
            continue;
          }

          const v = readAsNumber(col, r);
          if (!Number.isFinite(v)) continue;
          if (v < st.min) st.min = v;
          if (v > st.max) st.max = v;
          const t = st.sum + v;
          st.comp += Math.abs(st.sum) >= Math.abs(v) ? st.sum - t + v : v - t + st.sum;
          st.sum = t;
          const dx = v - st.mean;
          st.mean += dx / st.count;
          st.m2 += dx * (v - st.mean);
          if (st.agg === "quantile" && st.sample.length < 2048) st.sample.push(v);
        }
      };

      /** @param {Array<{ keyVals: unknown[], states: Record<string, any> }>} entries */
      const flushEntries = (entries) => {
        const rows = entries.map((e) => {
          /** @type {Record<string, unknown>} */
          const row = {};
          for (let i = 0; i < keys.length; i += 1) row[keys[i]] = e.keyVals[i];
          for (const [outName] of aggs) {
            const st = e.states[outName];
            if (st.agg === "count") row[outName] = st.count;
            else if (st.count === 0) row[outName] = null;
            else if (st.fixedScale !== null) {
              row[outName] =
                st.agg === "sum"
                  ? st.sumBig
                  : st.agg === "min"
                    ? (st.minBig ?? 0n)
                    : st.agg === "max"
                      ? (st.maxBig ?? 0n)
                      : st.sumBig / BigInt(st.count);
            } else if (st.agg === "sum") row[outName] = st.sum + st.comp;
            else if (st.agg === "mean") row[outName] = (st.sum + st.comp) / st.count;
            else if (st.agg === "min") row[outName] = st.min;
            else if (st.agg === "max") row[outName] = st.max;
            else if (st.agg === "std") {
              row[outName] = st.count > 1 ? Math.sqrt(st.m2 / (st.count - 1)) : 0;
            } else {
              const sorted = [...st.sample].sort((a, b) => a - b);
              const idx = Math.min(sorted.length - 1, Math.floor(st.q * (sorted.length - 1)));
              row[outName] = sorted[idx] ?? null;
            }
          }
          return row;
        });

        /** @type {Record<string, string>} */
        const outSchema = {};
        for (const [outName] of aggs) {
          const scale = entries[0]?.states[outName]?.fixedScale;
          if (scale !== null && scale !== undefined) outSchema[outName] = `fixed:${scale}`;
          else if (entries[0]?.states[outName]?.agg === "count") outSchema[outName] = "i32";
        }
        return rowsToBatch(rows, outSchema);
      };

      return {
        async *[Symbol.asyncIterator]() {
          if (node.ordered) {
            let curKeyStr = "";
            /** @type {{ keyVals: unknown[], states: Record<string, any> } | null} */
            let active = null;
            /** @type {Array<{ keyVals: unknown[], states: Record<string, any> }>} */
            let ready = [];

            for await (const batch of /** @type {AsyncIterable<import("./da-col.js").DaBatch>} */ (
              upstream
            )) {
              for (let r = 0; r < batch.rows; r += 1) {
                const kv = keys.map((k) => batch.cols[k]?.data[r] ?? null);
                const ks = kv.join("\u001f");
                if (!active) {
                  curKeyStr = ks;
                  active = makeEntry(kv);
                } else if (ks !== curKeyStr) {
                  ready.push(active);
                  if (ready.length >= ctx.batchRows) {
                    yield flushEntries(ready);
                    ready = [];
                  }
                  curKeyStr = ks;
                  active = makeEntry(kv);
                }
                stepEntry(active, batch, r);
              }
            }
            if (active) ready.push(active);
            if (ready.length > 0) yield flushEntries(ready);
            return;
          }

          /** @type {Map<string, { keyVals: unknown[], states: Record<string, any> }>} */
          const groups = new Map();
          for await (const batch of /** @type {AsyncIterable<import("./da-col.js").DaBatch>} */ (
            upstream
          )) {
            for (let r = 0; r < batch.rows; r += 1) {
              const kv = keys.map((k) => batch.cols[k]?.data[r] ?? null);
              const ks = kv.join("\u001f");
              let entry = groups.get(ks);
              if (!entry) {
                if (groups.size >= maxGroups) {
                  yield flushEntries([...groups.values()]);
                  groups.clear();
                }
                entry = makeEntry(kv);
                groups.set(ks, entry);
              }
              stepEntry(entry, batch, r);
            }
          }
          const all = [...groups.values()];
          for (let i = 0; i < all.length; i += ctx.batchRows) {
            yield flushEntries(all.slice(i, i + ctx.batchRows));
          }
        },
      };
    }

    if (node.op === "sortBy") {
      const upstream = resolveStream(node.from);
      const desc = node.dir === "desc";
      return {
        async *[Symbol.asyncIterator]() {
          /** @type {Array<Record<string, unknown>>} */
          const all = [];
          /** @type {Record<string, string>} */
          const schema = {};
          const maxRows = Math.max(16, Math.floor(ctx.maxRamBytes / 128));
          for await (const batch of /** @type {AsyncIterable<import("./da-col.js").DaBatch>} */ (
            upstream
          )) {
            for (const [k, c] of Object.entries(batch.cols)) schema[k] = c.dtype;
            for (const r of batchToRows(batch)) {
              if (all.length >= maxRows) {
                throw new RangeError(`da.sortBy: exceeded maxRamBytes row cap (${maxRows})`);
              }
              all.push(r);
            }
          }
          all.sort((a, b) => {
            const va = a[node.col];
            const vb = b[node.col];
            if (va === vb) return 0;
            if (va === null || va === undefined) return 1;
            if (vb === null || vb === undefined) return -1;
            const na = Number(va);
            const nb = Number(vb);
            const cmp =
              Number.isFinite(na) && Number.isFinite(nb)
                ? na - nb
                : String(va).localeCompare(String(vb));
            return desc ? -cmp : cmp;
          });
          for (let i = 0; i < all.length; i += ctx.batchRows) {
            yield rowsToBatch(all.slice(i, i + ctx.batchRows), schema);
          }
        },
      };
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
      return {
        async *[Symbol.asyncIterator]() {
          const iters = branches.map((b) => b[Symbol.asyncIterator]());
          const pending = new Map(
            iters.map((it, idx) => [idx, it.next().then((res) => ({ idx, res }))]),
          );
          try {
            while (pending.size > 0 && !ctx.signal.aborted) {
              const { idx, res } = await Promise.race(pending.values());
              if (res.done) {
                pending.delete(idx);
              } else {
                pending.set(
                  idx,
                  iters[idx].next().then((nextRes) => ({ idx, res: nextRes })),
                );
                yield res.value;
              }
            }
          } finally {
            await Promise.all(iters.map((it) => it.return?.()));
          }
        },
      };
    }

    // `node.op === "pack"` (validated by `validate()` against `VALID_OPS`)
    const upstream = resolveStream(node.from);
    const colNames = /** @type {string[]} */ (node.cols);
    const D = colNames.length;
    const useF32 = (node.precision ?? "f32") === "f32";
    const kind = node.kind === "grid" ? "grid" : "cols";

    return {
      async *[Symbol.asyncIterator]() {
        /** @type {ArrayBuffer[]} */
        const freeBuffers = [];
        /** @type {Float64Array | null} */
        let origins = null;
        /** @type {Set<() => void>} */
        const inflightReleases = new Set();

        try {
          for await (const batch of /** @type {AsyncIterable<import("./da-col.js").DaBatch>} */ (
            upstream
          )) {
            if (ctx.signal.aborted) break;
            const N = batch.rows;
            if (N === 0) continue;

            if (!origins) {
              origins = new Float64Array(D);
              if (useF32) {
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
            }

            const points = D * N;
            await acquireFrameQuota(points, ctx.signal, ctx.atomics);
            if (ctx.signal.aborted) break;

            const bytesNeeded = points * (useF32 ? 4 : 8);
            const recycled =
              freeBuffers.length > 0 &&
              freeBuffers[freeBuffers.length - 1].byteLength === bytesNeeded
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
              Atomics.sub(ctx.atomics, Q_DA_CHUNKS_INFLIGHT, 1);
              Atomics.sub(ctx.atomics, Q_DA_POINTS_INFLIGHT, points);
              if (data.buffer.byteLength === bytesNeeded && freeBuffers.length < 8) {
                freeBuffers.push(data.buffer);
              }
            };
            inflightReleases.add(release);

            yield/** @type {import("./da-col.js").VisFrame} */ ({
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
      },
    };
  };

  return { resolveStream };
}
