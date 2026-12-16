// @ts-check
import { fail } from "../../_shared.js";
import { createTimeNormalizer } from "./_shared.js";
import { FRAME_TAG } from "./col.js";

/**
 * Create a monotonic circular streaming buffer with Float64 origin anchoring + Float32 deltas.
 * Automatically rebases column 0 origin on wrap-around to prevent Float32 precision loss.
 * @param {number} capacity
 * @param {readonly string[]} [cols]
 * @param {import("./ring.d.ts").RingOptions} [opts]
 * @returns {import("./ring.d.ts").DaRing}
 */
export function ring(capacity, cols = ["t", "y"], opts = {}) {
  if (typeof capacity !== "number" || !Number.isFinite(capacity) || capacity < 2) {
    throw fail("E_BOUNDS", "da.ring(capacity): capacity must be an integer >= 2");
  }
  const cap = Math.trunc(capacity);
  const colNames = cols.length >= 2 ? [...cols] : ["t", "y"];
  const D = colNames.length;
  const norm = createTimeNormalizer(opts.timeUnit ?? "auto");

  const buffers = Array.from({ length: D }, () => new Float32Array(cap));
  const origins = new Float64Array(D);
  let anchored = false;
  let head = 0;
  let count = 0;
  let lastT = Number.NEGATIVE_INFINITY;
  /** @type {"live" | "stale" | "gap"} */
  let health = "live";

  /** Rebase X origin to the oldest retained sample so Float32 deltas stay tight across wraps. */
  const rebaseOriginX = () => {
    if (count === 0) return;
    const oldestIdx = count < cap ? 0 : head;
    const shift = buffers[0][oldestIdx];
    if (shift === 0 || !Number.isFinite(shift)) return;
    origins[0] += shift;
    const xBuf = buffers[0];
    for (let i = 0; i < count; i += 1) {
      const idx = (oldestIdx + i) % cap;
      xBuf[idx] -= shift;
    }
  };

  /** @param {number} ms @param {readonly number[]} vals */
  const writeSlot = (ms, vals) => {
    if (!anchored) {
      origins[0] = ms;
      for (let c = 1; c < D; c += 1) {
        origins[c] = Number.isFinite(vals[c - 1]) ? vals[c - 1] : 0;
      }
      anchored = true;
    } else if (count === cap && head === 0) {
      rebaseOriginX();
    }

    buffers[0][head] = ms - origins[0];
    for (let c = 1; c < D; c += 1) {
      const v = vals[c - 1];
      buffers[c][head] = Number.isFinite(v) ? v - origins[c] : Number.NaN;
    }
    head = (head + 1) % cap;
    if (count < cap) count += 1;
    lastT = ms;
  };

  /** @param {unknown} raw */
  const toNum = (raw) => {
    if (raw === null || raw === undefined || raw === "") return Number.NaN;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) ? n : Number.NaN;
  };

  return {
    get capacity() {
      return cap;
    },
    get length() {
      return count;
    },
    get cols() {
      return colNames;
    },
    get health() {
      return health;
    },
    push(t, ...values) {
      const ms = norm.toMs(t);
      if (!Number.isFinite(ms)) return;
      // Drop backward clock skew / duplicate replay timestamps silently
      if (count > 0 && ms < lastT) return;
      const vals = new Array(D - 1);
      for (let i = 0; i < D - 1; i += 1) vals[i] = toNum(values[i]);
      health = "live";
      writeSlot(ms, vals);
    },
    gap(t) {
      const ms = norm.toMs(t);
      if (!Number.isFinite(ms)) return;
      const nans = new Array(D - 1).fill(Number.NaN);
      health = "gap";
      writeSlot(Math.max(ms, lastT), nans);
    },
    stale(t) {
      const ms = norm.toMs(t);
      if (!Number.isFinite(ms)) return;
      const nans = new Array(D - 1).fill(Number.NaN);
      health = "stale";
      writeSlot(Math.max(ms, lastT), nans);
    },
    toFrame() {
      const N = count;
      const data = new Float32Array(D * N);
      const start = count < cap ? 0 : head;
      for (let c = 0; c < D; c += 1) {
        const src = buffers[c];
        const off = c * N;
        if (start === 0) {
          data.set(src.subarray(0, N), off);
        } else {
          const tailLen = cap - start;
          data.set(src.subarray(start, cap), off);
          data.set(src.subarray(0, head), off + tailLen);
        }
      }
      return {
        [FRAME_TAG]: true,
        kind: "cols",
        shape: [D, N],
        data,
        origins: origins.slice(),
        cols: colNames,
        release() {},
      };
    },
    clear() {
      head = 0;
      count = 0;
      anchored = false;
      lastT = Number.NEGATIVE_INFINITY;
      health = "live";
      origins.fill(0);
      norm.reset();
    },
  };
}
