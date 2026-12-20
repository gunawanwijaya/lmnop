// @ts-check
import { createTimeNormalizer } from "./_shared.js";
import { FRAME_TAG } from "./frame.js";

/**
 * O(N) k-way multi-series timestamp join merging unaligned streams into a single planar Frame.
 * @param {readonly import("./align.d.ts").AlignSeries[]} series
 * @param {import("./align.d.ts").AlignOptions} [opts]
 * @returns {import("../davis.d.ts").Frame}
 */
export function align(series, opts = {}) {
  const k = series.length;
  const fillPrev = opts.fill === "prev";
  const norm = createTimeNormalizer(opts.timeUnit ?? "auto");

  if (k === 0) {
    return {
      [FRAME_TAG]: true,
      kind: "cols",
      shape: [1, 0],
      data: new Float32Array(0),
      origins: new Float64Array(1),
      cols: ["t"],
      release() {},
    };
  }

  /** @type {Float64Array[]} */
  const tsCols = new Array(k);
  /** @type {Float64Array[]} */
  const yCols = new Array(k);

  for (let s = 0; s < k; s += 1) {
    const src = series[s];
    const len = Math.min(src.t.length, src.y.length);
    const ts = new Float64Array(len);
    const ys = new Float64Array(len);
    for (let i = 0; i < len; i += 1) {
      ts[i] = norm.toMs(src.t[i]);
      const rawY = src.y[i];
      const n = rawY === null || rawY === undefined || rawY === "" ? Number.NaN : Number(rawY);
      ys[i] = Number.isFinite(n) ? n : Number.NaN;
    }
    tsCols[s] = ts;
    yCols[s] = ys;
  }

  const idx = new Int32Array(k);
  const lastY = new Float64Array(k);
  lastY.fill(Number.NaN);

  /** @type {number[]} */
  const outT = [];
  /** @type {number[][]} */
  const outY = Array.from({ length: k }, () => []);

  while (true) {
    let minT = Number.POSITIVE_INFINITY;
    for (let s = 0; s < k; s += 1) {
      while (idx[s] < tsCols[s].length && !Number.isFinite(tsCols[s][idx[s]])) {
        idx[s] += 1;
      }
      if (idx[s] < tsCols[s].length && tsCols[s][idx[s]] < minT) {
        minT = tsCols[s][idx[s]];
      }
    }
    if (!Number.isFinite(minT)) break;

    outT.push(minT);
    for (let s = 0; s < k; s += 1) {
      let matched = false;
      let val = Number.NaN;
      while (idx[s] < tsCols[s].length && tsCols[s][idx[s]] === minT) {
        val = yCols[s][idx[s]];
        idx[s] += 1;
        matched = true;
      }
      if (matched) {
        if (Number.isFinite(val)) lastY[s] = val;
        outY[s].push(val);
      } else {
        outY[s].push(fillPrev ? lastY[s] : Number.NaN);
      }
    }
  }

  const D = k + 1;
  const N = outT.length;
  const origins = new Float64Array(D);
  if (N > 0) origins[0] = outT[0];
  const spanX = N > 1 ? outT[N - 1] - outT[0] : 0;
  const useF64 = spanX > 16_777_216; // > 2^24 ms span promotes to Float64Array
  const data = useF64 ? new Float64Array(D * N) : new Float32Array(D * N);

  for (let i = 0; i < N; i += 1) {
    data[i] = outT[i] - origins[0];
  }
  for (let s = 0; s < k; s += 1) {
    const colArr = outY[s];
    const off = (s + 1) * N;
    for (let i = 0; i < N; i += 1) {
      if (Number.isFinite(colArr[i])) {
        origins[s + 1] = colArr[i];
        break;
      }
    }
    for (let i = 0; i < N; i += 1) {
      const v = colArr[i];
      data[off + i] = Number.isFinite(v) ? v - origins[s + 1] : Number.NaN;
    }
  }

  return {
    [FRAME_TAG]: true,
    kind: "cols",
    shape: [D, N],
    data,
    origins,
    cols: ["t", ...series.map((s) => s.name)],
    release() {},
  };
}
