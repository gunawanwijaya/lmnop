// @ts-check

/**
 * O(N) M4 pixel-column decimator emitting at most `4 * pixelWidth` vertices (first, min, max, last per bucket)
 * while preserving exact extrema and `NaN` gap separators.
 * @param {ArrayLike<number>} xs
 * @param {ArrayLike<number>} ys
 * @param {number} pixelWidth
 * @returns {import("./decimate.d.ts").DecimatedSeries}
 */
export function decimate(xs, ys, pixelWidth) {
  const n = Math.min(xs.length, ys.length);
  const buckets = Math.max(1, Math.trunc(pixelWidth || 1));

  if (n === 0) {
    return { x: new Float64Array(0), y: new Float64Array(0), length: 0 };
  }

  if (n <= buckets * 4) {
    const x = new Float64Array(n);
    const y = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      x[i] = xs[i];
      y[i] = ys[i];
    }
    return { x, y, length: n };
  }

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i += 1) {
    const xv = xs[i];
    if (!Number.isFinite(xv)) continue;
    if (xv < minX) minX = xv;
    if (xv > maxX) maxX = xv;
  }
  const span = maxX - minX;
  const maxOut = buckets * 4;
  const outX = new Float64Array(maxOut);
  const outY = new Float64Array(maxOut);
  let outLen = 0;

  /** @param {number} idx */
  const pushIdx = (idx) => {
    if (outLen >= maxOut) return;
    outX[outLen] = xs[idx];
    outY[outLen] = ys[idx];
    outLen += 1;
  };

  /** @param {number} bIdx */
  const bucketOf = (bIdx) => {
    if (!(span > 0)) return Math.min(buckets - 1, Math.floor((bIdx / n) * buckets));
    const xv = xs[bIdx];
    if (!Number.isFinite(xv)) return -1;
    return Math.min(buckets - 1, Math.max(0, Math.floor(((xv - minX) / span) * buckets)));
  };

  let curBucket = -2;
  let firstIdx = -1;
  let minIdx = -1;
  let maxIdx = -1;
  let lastIdx = -1;
  let minVal = Number.POSITIVE_INFINITY;
  let maxVal = Number.NEGATIVE_INFINITY;
  let sawNan = false;

  const flushBucket = () => {
    if (firstIdx === -1) {
      if (sawNan && outLen < maxOut) {
        outX[outLen] = Number.NaN;
        outY[outLen] = Number.NaN;
        outLen += 1;
      }
      sawNan = false;
      return;
    }
    /** @type {number[]} */
    const picked = [firstIdx];
    if (minIdx !== -1 && !picked.includes(minIdx)) picked.push(minIdx);
    if (maxIdx !== -1 && !picked.includes(maxIdx)) picked.push(maxIdx);
    if (lastIdx !== -1 && !picked.includes(lastIdx)) picked.push(lastIdx);
    picked.sort((a, b) => a - b);
    for (let i = 0; i < picked.length; i += 1) pushIdx(picked[i]);
    if (sawNan && outLen < maxOut && picked.length < 4) {
      outX[outLen] = Number.NaN;
      outY[outLen] = Number.NaN;
      outLen += 1;
    }
    firstIdx = -1;
    minIdx = -1;
    maxIdx = -1;
    lastIdx = -1;
    minVal = Number.POSITIVE_INFINITY;
    maxVal = Number.NEGATIVE_INFINITY;
    sawNan = false;
  };

  for (let i = 0; i < n; i += 1) {
    const b = bucketOf(i);
    if (b !== curBucket) {
      flushBucket();
      curBucket = b;
    }
    const yv = ys[i];
    if (!Number.isFinite(yv) || !Number.isFinite(xs[i])) {
      sawNan = true;
      continue;
    }
    if (firstIdx === -1) firstIdx = i;
    if (yv < minVal) {
      minVal = yv;
      minIdx = i;
    }
    if (yv > maxVal) {
      maxVal = yv;
      maxIdx = i;
    }
    lastIdx = i;
  }
  flushBucket();

  return {
    x: outX.subarray(0, outLen),
    y: outY.subarray(0, outLen),
    length: outLen,
  };
}
