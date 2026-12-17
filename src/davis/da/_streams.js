// @ts-check

import { UNSAFE_KEYS } from "../../_shared.js";
import {
  allocCol,
  ensureValidityMask,
  gatherRows,
  isValidAt,
  readAsNumber,
  rowsToBatch,
} from "./col.js";
import { evalExpr } from "./expr.js";

/**
 * @param {AsyncIterable<import("./col.js").DaBatch>} upstream
 * @param {any} node
 * @param {Record<string, unknown>} mergedParams
 */
export async function* runAssignStream(upstream, node, mergedParams) {
  for await (const batch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (upstream)) {
    /** @type {Record<string, import("./col.js").DaCol>} */
    const nextCols = Object.assign(Object.create(null), batch.cols);
    const working = { rows: batch.rows, cols: nextCols };
    for (const [colName, exprSpec] of Object.entries(node.cols)) {
      if (!UNSAFE_KEYS.has(colName)) {
        nextCols[colName] = evalExpr(exprSpec, working, mergedParams);
      }
    }
    yield working;
  }
}

/**
 * @param {AsyncIterable<import("./col.js").DaBatch>} upstream
 * @param {any} node
 */
export async function* runDropNullsStream(upstream, node) {
  for await (const batch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (upstream)) {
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
}

/**
 * @param {AsyncIterable<import("./col.js").DaBatch>} upstream
 * @param {any} node
 */
export async function* runWindowStream(upstream, node) {
  const winSize = Math.max(2, Math.trunc(node.size));
  const step = Math.max(1, Math.trunc(node.step ?? 1));
  const specs = Object.entries(/** @type {Record<string, [string, string]>} */ (node.cols));
  /** @type {Record<string, Float64Array>} */
  const rings = Object.create(null);
  let seen = 0;

  for await (const batch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (upstream)) {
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
        rings[cName][slot] = batch.cols[cName] ? readAsNumber(batch.cols[cName], r) : Number.NaN;
      }
      seen += 1;

      if ((seen - 1) % step === 0) {
        const len = Math.min(seen, winSize);
        emitIndices.push(r);
        for (const [outCol, [agg, ref]] of specs) {
          computed[outCol].push(computeWindowAgg(rings[ref.slice(1)], len, agg));
        }
      }
    }

    if (emitIndices.length > 0) {
      const sub = gatherRows(batch, emitIndices);
      for (const [outCol] of specs) {
        const col = allocCol("f64", emitIndices.length);
        const arr = computed[outCol];
        for (let i = 0; i < arr.length; i += 1) {
          /** @type {Float64Array} */ (col.data)[i] = Number.isFinite(arr[i]) ? arr[i] : Number.NaN;
        }
        sub.cols[outCol] = col;
      }
      yield sub;
    }
  }
}

/**
 * @param {AsyncIterable<import("./col.js").DaBatch>} upstream
 * @param {any} node
 * @param {any} ctx
 */
export async function* runGroupByStream(upstream, node, ctx) {
  const keys = /** @type {string[]} */ (node.keys ?? []);
  const aggs = Object.entries(/** @type {Record<string, [string, string, number?]>} */ (node.aggs));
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

  /** @param {{ keyVals: unknown[], states: Record<string, any> }} entry @param {import("./col.js").DaBatch} batch @param {number} r */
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
      const row = Object.create(null);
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
  if (node.ordered) {
    let curKeyStr = "";
    /** @type {{ keyVals: unknown[], states: Record<string, any> } | null} */
    let active = null;
    /** @type {Array<{ keyVals: unknown[], states: Record<string, any> }>} */
    let ready = [];

    for await (const batch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (upstream)) {
      for (let r = 0; r < batch.rows; r += 1) {
        const kv = keys.map((k) => {
          const col = batch.cols[k];
          return col && isValidAt(col, r) ? col.data[r] : null;
        });
        const ks = encodeGroupKey(kv);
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
  for await (const batch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (upstream)) {
    for (let r = 0; r < batch.rows; r += 1) {
      const kv = keys.map((k) => {
        const col = batch.cols[k];
        return col && isValidAt(col, r) ? col.data[r] : null;
      });
      const ks = encodeGroupKey(kv);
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
}

/**
 * @param {AsyncIterable<import("./col.js").DaBatch>} upstream
 * @param {any} node
 * @param {any} ctx
 */
export async function* runSortByStream(upstream, node, ctx) {
  const desc = node.dir === "desc";
  /** @type {import("./col.js").DaBatch[]} */
  const batches = [];
  let totalRows = 0;
  const maxRows = Math.max(16, Math.floor(ctx.maxRamBytes / 128));
  for await (const batch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (upstream)) {
    if (totalRows + batch.rows > maxRows) {
      throw new RangeError(`da.sortBy: exceeded maxRamBytes row cap (${maxRows})`);
    }
    if (batch.rows > 0) {
      batches.push(batch);
      totalRows += batch.rows;
    }
  }
  if (totalRows === 0) return;

  // Merge batches column-wise (zero row objects)
  /** @type {Record<string, import("./col.js").DaCol>} */
  const mergedCols = Object.create(null);
  const colNames = Object.keys(batches[0].cols);
  for (let c = 0; c < colNames.length; c += 1) {
    const name = colNames[c];
    const firstCol = batches[0].cols[name];
    const dst = allocCol(firstCol.dtype, totalRows);
    const isFloat = dst.data instanceof Float64Array || dst.data instanceof Float32Array;
    let off = 0;
    for (let b = 0; b < batches.length; b += 1) {
      const src = batches[b].cols[name];
      const len = batches[b].rows;
      for (let r = 0; r < len; r += 1) {
        if (!src || !isValidAt(src, r)) {
          if (isFloat) /** @type {Float64Array | Float32Array} */ (dst.data)[off + r] = Number.NaN;
          else ensureValidityMask(dst, totalRows)[off + r] = 0;
        } else {
          dst.data[off + r] = src.data[r];
        }
      }
      off += len;
    }
    mergedCols[name] = dst;
  }

  const merged = { rows: totalRows, cols: mergedCols };
  const perm = new Int32Array(totalRows);
  for (let i = 0; i < totalRows; i += 1) perm[i] = i;

  const sortCol = mergedCols[node.col];
  if (sortCol) {
    const isBig = sortCol.data instanceof BigInt64Array;
    const isStr = sortCol.dtype === "utf8" || sortCol.dtype === "dict";
    perm.sort((ia, ib) => {
      const vaOk = isValidAt(sortCol, ia);
      const vbOk = isValidAt(sortCol, ib);
      if (!vaOk && !vbOk) return 0;
      if (!vaOk) return 1;
      if (!vbOk) return -1;
      let cmp = 0;
      if (isBig) {
        const ba = /** @type {BigInt64Array} */ (sortCol.data)[ia];
        const bb = /** @type {BigInt64Array} */ (sortCol.data)[ib];
        cmp = ba < bb ? -1 : ba > bb ? 1 : 0;
      } else if (isStr) {
        cmp = String(sortCol.data[ia]).localeCompare(String(sortCol.data[ib]));
      } else {
        cmp = Number(sortCol.data[ia]) - Number(sortCol.data[ib]);
      }
      return desc ? -cmp : cmp;
    });
  }

  for (let i = 0; i < totalRows; i += ctx.batchRows) {
    yield gatherRows(merged, perm.subarray(i, Math.min(totalRows, i + ctx.batchRows)));
  }
}

/**
 * @param {AsyncIterable<import("./col.js").DaBatch>} leftStream
 * @param {AsyncIterable<import("./col.js").DaBatch>} rightStream
 * @param {any} node
 * @param {any} ctx
 */
export async function* runJoinStream(leftStream, rightStream, node, ctx) {
  const how = node.how === "left" ? "left" : "inner";
  const leftKey = Array.isArray(node.on) ? node.on[0] : node.on;
  const rightKey = Array.isArray(node.on) ? node.on[1] : node.on;
  const selectCols = Array.isArray(node.select) ? node.select : null;
  const maxRightRows = Math.max(16, Math.floor(ctx.maxRamBytes / 128));
  /** @type {Array<Record<string, unknown>>} */
  const rightRows = [];
  /** @type {Record<string, string>} */
  const rightSchema = Object.create(null);
  for await (const rBatch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (
    rightStream
  )) {
    if (ctx.signal.aborted) return;
    for (const [k, col] of Object.entries(rBatch.cols)) {
      if (!UNSAFE_KEYS.has(k) && !(k in rightSchema)) rightSchema[k] = col.dtype;
    }
    for (let r = 0; r < rBatch.rows; r += 1) {
      if (rightRows.length + 1 > maxRightRows) {
        throw new RangeError(`da.join: right side exceeded maxRamBytes row cap (${maxRightRows})`);
      }
      /** @type {Record<string, unknown>} */
      const row = Object.create(null);
      for (const [k, col] of Object.entries(rBatch.cols)) {
        if (!UNSAFE_KEYS.has(k)) {
          row[k] = isValidAt(col, r) ? col.data[r] : null;
        }
      }
      rightRows.push(row);
    }
  }

  /** @type {Map<string, Array<Record<string, unknown>>>} */
  const index = new Map();
  for (const rr of rightRows) {
    const kv = rr[rightKey];
    if (kv === null || kv === undefined) continue;
    const ks = encodeGroupKey([kv]);
    let bucket = index.get(ks);
    if (!bucket) {
      bucket = [];
      index.set(ks, bucket);
    }
    bucket.push(rr);
  }

  for await (const lBatch of /** @type {AsyncIterable<import("./col.js").DaBatch>} */ (
    leftStream
  )) {
    if (ctx.signal.aborted) return;
    /** @type {Array<Record<string, unknown>>} */
    const joinedRows = [];
    for (let r = 0; r < lBatch.rows; r += 1) {
      /** @type {Record<string, unknown>} */
      const lRow = Object.create(null);
      for (const [k, col] of Object.entries(lBatch.cols)) {
        if (!UNSAFE_KEYS.has(k)) {
          lRow[k] = isValidAt(col, r) ? col.data[r] : null;
        }
      }
      const lv = lRow[leftKey];
      const matches = lv !== null && lv !== undefined ? index.get(encodeGroupKey([lv])) : undefined;

      if (matches && matches.length > 0) {
        for (const rRow of matches) {
          /** @type {Record<string, unknown>} */
          const merged = Object.assign(Object.create(null), rRow, lRow);
          joinedRows.push(merged);
        }
      } else if (how === "left") {
        joinedRows.push(lRow);
      }
    }

    if (joinedRows.length > 0) {
      /** @type {Record<string, string>} */
      const joinedSchema = Object.assign(Object.create(null), rightSchema);
      for (const [k, col] of Object.entries(lBatch.cols)) {
        if (!UNSAFE_KEYS.has(k)) joinedSchema[k] = col.dtype;
      }
      if (!selectCols) {
        yield rowsToBatch(joinedRows, joinedSchema);
      } else {
        /** @type {Record<string, string>} */
        const projectedSchema = Object.create(null);
        for (const c of selectCols) {
          if (!UNSAFE_KEYS.has(c) && c in joinedSchema) projectedSchema[c] = joinedSchema[c];
        }
        const projected = joinedRows.map((jr) => {
          /** @type {Record<string, unknown>} */
          const out = Object.create(null);
          for (const c of selectCols) {
            if (!UNSAFE_KEYS.has(c)) out[c] = jr[c] ?? null;
          }
          return out;
        });
        yield rowsToBatch(projected, projectedSchema);
      }
    }
  }
}

/**
 * @param {AsyncIterable<any>[]} branches
 * @param {any} ctx
 */
export async function* runMuxStream(branches, ctx) {
  const iters = branches.map((b) => b[Symbol.asyncIterator]());
  const pending = new Map(iters.map((it, idx) => [idx, it.next().then((res) => ({ idx, res }))]));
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
}

/**
 * @param {Float64Array} buf
 * @param {number} len
 * @param {string} agg
 * @returns {number}
 */
function computeWindowAgg(buf, len, agg) {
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
  if (count === 0) return Number.NaN;
  const exactSum = sum + comp;
  const mean = exactSum / count;
  if (agg === "std" && count > 1) {
    let s2 = 0;
    for (let j = 0; j < len; j += 1) {
      if (Number.isFinite(buf[j])) s2 += (buf[j] - mean) ** 2;
    }
    return Math.sqrt(s2 / (count - 1));
  }
  return agg === "min" ? lo : agg === "max" ? hi : agg === "sum" ? exactSum : mean;
}

/**
 * Encode group-by key tuple with length prefixes to prevent separator collisions.
 * @param {unknown[]} kv
 */
function encodeGroupKey(kv) {
  let out = "";
  for (let i = 0; i < kv.length; i += 1) {
    const v = kv[i];
    if (v === null || v === undefined) out += "\0|";
    else {
      const s = String(v);
      out += `${s.length}:${s}|`;
    }
  }
  return out;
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
