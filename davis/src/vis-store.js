// @ts-check
import {
  ensureQuotaLedger,
  FRAME_TAG,
  INIT_CAP,
  localCfg,
  Q_GOV_COMPACTIONS,
  Q_MAX_INTERACTIVE_POINTS,
  Q_MAX_TOTAL_POINTS,
  Q_VIS_POINTS_RETAINED,
  reclaimGlobalHeadroom,
  SELF_MAX_POINTS,
  SELF_TAG,
} from "./vis-gov.js";

/** @param {unknown} v @returns {v is import("./vis-gov.js").VisFrame} */
export function isVisFrame(v) {
  if (!v || typeof v !== "object") return false;
  const f = /** @type {any} */ (v);
  return Boolean(
    f[FRAME_TAG] === true &&
      (f.data instanceof Float32Array || f.data instanceof Float64Array) &&
      Array.isArray(f.shape) &&
      f.data.length >= f.shape[0] * f.shape[1],
  );
}

/**
 * Infer visual encoding strictly from a `VisFrame`'s rank and X-monotonicity.
 * @param {import("./vis-gov.js").VisFrame} frame
 * @param {readonly string[] | undefined} [optLabels]
 * @returns {Exclude<import("./vis-gov.js").VisMode, "auto">}
 */
export function infer(frame, optLabels) {
  if (frame.kind === "grid") return "grid";
  const [D, N] = frame.shape;
  if (D === 1) {
    return (frame.labels && frame.labels.length > 0) || (optLabels && optLabels.length > 0)
      ? "pie"
      : "bins";
  }
  if (D === 3) return "area";
  if (D === 4) return "spans";
  if (D >= 5) return "candle";

  const base = frame.origins?.[0] ?? 0;
  let nonDec = 0;
  const steps = Math.max(0, N - 1);
  for (let i = 1; i < N; i += 1) {
    if (base + frame.data[i] >= base + frame.data[i - 1]) nonDec += 1;
  }
  return steps === 0 || nonDec / steps >= 0.95 ? "line" : "scatter";
}

/** @param {number} min @param {number} max */
export function niceAxis(min, max) {
  let lo = Number.isFinite(min) ? min : 0;
  let hi = Number.isFinite(max) ? max : 1;
  if (lo === hi) {
    const d = Math.max(1, Math.abs(lo) * 0.05);
    lo -= d;
    hi += d;
  } else if (lo > hi) {
    [lo, hi] = [hi, lo];
  }
  const raw = (hi - lo) / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= 7.5 ? 10 : norm >= 3.5 ? 5 : norm >= 1.5 ? 2 : 1) * mag;
  const nLo = Math.floor(lo / step) * step;
  const nHi = Math.ceil(hi / step) * step;
  /** @type {number[]} */
  const ticks = [];
  for (let v = nLo; v <= nHi + step * 0.5; v += step) ticks.push(Number(v.toPrecision(10)));
  return { lo: ticks[0] ?? nLo, hi: ticks[ticks.length - 1] ?? nHi, step, ticks };
}

/** @param {number} n */
export function fmtNum(n) {
  if (!Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(1)}k`;
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/**
 * Step-aware tick formatter so narrow zoomed bands never repeat identical labels.
 * @param {number} v @param {number} step
 */
export function fmtTick(v, step) {
  if (!Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  const s = Math.abs(step) || 1;
  if (a >= 1e9) {
    const d = Math.max(0, Math.min(3, Math.ceil(-Math.log10(s / 1e9))));
    return `${(v / 1e9).toFixed(d)}B`;
  }
  if (a >= 1e6) {
    const d = Math.max(0, Math.min(3, Math.ceil(-Math.log10(s / 1e6))));
    return `${(v / 1e6).toFixed(d)}M`;
  }
  if (a >= 1e4) {
    if (s < 10) return Number.isInteger(v) ? String(v) : v.toFixed(1);
    const d = Math.max(0, Math.min(3, Math.ceil(-Math.log10(s / 1e3))));
    return `${(v / 1e3).toFixed(d)}k`;
  }
  if (s >= 1 && Number.isInteger(v)) return String(v);
  const d = Math.max(1, Math.min(3, Math.ceil(-Math.log10(s))));
  return v.toFixed(d);
}

/**
 * @param {Float32Array} xs
 * @param {number} originX
 * @param {number} len
 * @param {number} targetX
 */
export function bisectNearest(xs, originX, len, targetX) {
  const rel = targetX - originX;
  let lo = 0;
  let hi = len - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (xs[mid] < rel) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(xs[lo - 1] - rel) < Math.abs(xs[lo] - rel)) return lo - 1;
  return lo;
}

/**
 * Create a pure planar Float32Array store + hierarchical `bucketSpan` compactor for a chart.
 * @param {{
 *   id: number,
 *   getTier: () => import("./vis-gov.js").VisTier,
 *   getMode: () => Exclude<import("./vis-gov.js").VisMode, "auto">,
 *   setMode: (next: Exclude<import("./vis-gov.js").VisMode, "auto">) => void,
 *   getLabels: () => readonly string[],
 *   setLabels: (next: readonly string[]) => void,
 *   isDead: () => boolean,
 *   onScrubClamp: () => void,
 * }} hooks
 */
export function createChartStore(hooks) {
  const { atomics } = ensureQuotaLedger();

  let dims = 0;
  let len = 0;
  let cap = 0;
  let retainedInQuota = 0;
  let bucketSpan = 1;
  let stageCount = 0;
  let stageMinVal = Number.POSITIVE_INFINITY;
  let stageMaxVal = Number.NEGATIVE_INFINITY;
  let stageMinSeq = 0;
  let stageMaxSeq = 0;
  let stageMinRow = new Float32Array(6);
  let stageMaxRow = new Float32Array(6);
  let stageLastRow = new Float32Array(6);
  let scratchRow = new Float32Array(6);

  let originsAnchored = false;
  let chartOrigins = new Float64Array(6);

  /** @param {number} d */
  const ensureScratch = (d) => {
    if (d <= scratchRow.length) return;
    const nextCap = Math.max(d, scratchRow.length * 2);
    const copyRow = (/** @type {Float32Array} */ old) => {
      const n = new Float32Array(nextCap);
      n.set(old);
      return n;
    };
    stageMinRow = copyRow(stageMinRow);
    stageMaxRow = copyRow(stageMaxRow);
    stageLastRow = copyRow(stageLastRow);
    scratchRow = copyRow(scratchRow);
    const nextOrig = new Float64Array(nextCap);
    nextOrig.set(chartOrigins);
    chartOrigins = nextOrig;
  };
  /** @type {Float32Array[]} */
  let cols = [];

  let ingestedTotal = 0;
  let selfObserver = false;

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  let wCount = 0;
  let meanX = 0;
  let meanY = 0;
  let m2x = 0;
  let m2y = 0;
  let cxy = 0;

  let gridRows = 0;
  let gridCols = 0;
  let gridData = new Float32Array(0);
  let gridOrigin = 0;

  const tierCap = () => {
    if (selfObserver) return SELF_MAX_POINTS;
    return hooks.getTier() === "interactive"
      ? Atomics.load(atomics, Q_MAX_INTERACTIVE_POINTS)
      : localCfg.passivePoints;
  };

  /** @param {number} d @param {number} wanted */
  const ensureCapacity = (d, wanted) => {
    if (hooks.isDead()) return;
    const limit = Math.max(64, tierCap());
    if (dims === 0) {
      dims = d;
      cap = Math.min(limit, Math.max(INIT_CAP, wanted));
      cols = Array.from({ length: dims }, () => new Float32Array(cap));
      return;
    }
    if (wanted <= cap) return;
    const nextCap = Math.min(limit, Math.max(wanted, cap * 2));
    if (nextCap <= cap) return;
    for (let c = 0; c < dims; c += 1) {
      const grown = new Float32Array(nextCap);
      grown.set(cols[c].subarray(0, len));
      cols[c] = grown;
    }
    cap = nextCap;
  };

  /** @param {number} [targetMax] */
  const compact = (targetMax) => {
    const mode = hooks.getMode();
    if (hooks.isDead() || mode === "grid" || mode === "pie" || len <= 8 || cols.length < dims) {
      return 0;
    }
    const goal = Math.max(8, targetMax ?? len >> 1);
    const startLen = len;
    const valCol = dims >= 3 ? 2 : dims === 2 ? 1 : 0;

    while (len > goal && len >= 8) {
      let out = 0;
      for (let i = 0; i < len; i += 4) {
        const end = Math.min(len - 1, i + 3);
        if (end === i) {
          for (let c = 0; c < dims; c += 1) cols[c][out] = cols[c][i];
          out += 1;
          continue;
        }
        let lo = i;
        let hi = i;
        for (let j = i + 1; j <= end; j += 1) {
          if (cols[valCol][j] < cols[valCol][lo]) lo = j;
          if (cols[valCol][j] > cols[valCol][hi]) hi = j;
        }
        if (lo === hi) hi = end;
        const first = Math.min(lo, hi);
        const second = Math.max(lo, hi);
        for (let c = 0; c < dims; c += 1) cols[c][out] = cols[c][first];
        out += 1;
        for (let c = 0; c < dims; c += 1) cols[c][out] = cols[c][second];
        out += 1;
      }
      len = out;
      bucketSpan *= 2;
      stageCount = 0;
      stageMinVal = Number.POSITIVE_INFINITY;
      stageMaxVal = Number.NEGATIVE_INFINITY;
      if (!selfObserver) Atomics.add(atomics, Q_GOV_COMPACTIONS, 1);
    }

    const freed = startLen - len;
    if (freed > 0 && retainedInQuota > 0) {
      const sub = Math.min(retainedInQuota, freed);
      retainedInQuota -= sub;
      Atomics.sub(atomics, Q_VIS_POINTS_RETAINED, sub);
    }
    hooks.onScrubClamp();
    return freed;
  };

  /** @param {Float32Array} rowVals @param {number} K */
  const commitSlot = (rowVals, K) => {
    if (hooks.isDead() || K === 0 || cols.length < K) return;
    const maxTotal = Atomics.load(atomics, Q_MAX_TOTAL_POINTS);
    const cCap = tierCap();
    if (len >= cCap) compact(cCap >> 1);
    if (!selfObserver && Atomics.load(atomics, Q_VIS_POINTS_RETAINED) + 1 > maxTotal) {
      reclaimGlobalHeadroom(INIT_CAP, hooks.id);
      if (Atomics.load(atomics, Q_VIS_POINTS_RETAINED) + 1 > maxTotal) {
        compact(Math.max(128, len >> 1));
      }
    }
    if (len >= cap) {
      ensureCapacity(K, len + 1);
      if (len >= cap) compact(cap >> 1);
    }
    if (hooks.isDead() || cols.length < K || len >= cap) return;
    for (let c = 0; c < K; c += 1) cols[c][len] = rowVals[c];
    len += 1;
    if (!selfObserver) {
      Atomics.add(atomics, Q_VIS_POINTS_RETAINED, 1);
      retainedInQuota += 1;
    }
  };

  const flushStage = () => {
    if (hooks.isDead() || stageCount === 0 || dims === 0 || cols.length < dims) {
      stageCount = 0;
      return;
    }
    if (stageCount === 1) {
      commitSlot(stageMinRow, dims);
    } else if (stageMinSeq === stageMaxSeq) {
      commitSlot(stageMinRow, dims);
      commitSlot(stageLastRow, dims);
    } else if (stageMinSeq < stageMaxSeq) {
      commitSlot(stageMinRow, dims);
      commitSlot(stageMaxRow, dims);
    } else {
      commitSlot(stageMaxRow, dims);
      commitSlot(stageMinRow, dims);
    }
    stageCount = 0;
    stageMinVal = Number.POSITIVE_INFINITY;
    stageMaxVal = Number.NEGATIVE_INFINITY;
  };

  /** @param {import("./vis-gov.js").VisFrame} frame */
  const ingest = (frame) => {
    if (hooks.isDead()) {
      frame?.release?.();
      return;
    }
    if (!isVisFrame(frame)) {
      throw new TypeError(
        "vis: expected a normalized VisFrame. Transform raw inputs via da(plan, bindings).stream(out) or da.frame(...).",
      );
    }
    try {
      if (hooks.isDead()) return;
      if (/** @type {any} */ (frame)[SELF_TAG] && !selfObserver) {
        selfObserver = true;
        if (retainedInQuota > 0) {
          Atomics.sub(atomics, Q_VIS_POINTS_RETAINED, retainedInQuota);
          retainedInQuota = 0;
        }
      }
      if (frame.labels && frame.labels.length > 0) hooks.setLabels(frame.labels);
      hooks.setMode(infer(frame, hooks.getLabels()));
      const mode = hooks.getMode();

      if (frame.kind === "grid") {
        if (retainedInQuota > 0) {
          Atomics.sub(atomics, Q_VIS_POINTS_RETAINED, retainedInQuota);
          retainedInQuota = 0;
        }
        [gridRows, gridCols] = frame.shape;
        const cells = gridRows * gridCols;
        if (!selfObserver) reclaimGlobalHeadroom(cells, hooks.id);
        gridOrigin = frame.origins?.[0] ?? 0;
        gridData = new Float32Array(cells);
        minY = Number.POSITIVE_INFINITY;
        maxY = Number.NEGATIVE_INFINITY;
        for (let i = 0; i < cells; i += 1) {
          const v = gridOrigin + frame.data[i];
          gridData[i] = frame.data[i];
          if (Number.isFinite(v)) {
            if (v < minY) minY = v;
            if (v > maxY) maxY = v;
          }
        }
        if (!selfObserver) {
          Atomics.add(atomics, Q_VIS_POINTS_RETAINED, cells);
          retainedInQuota += cells;
        }
        ingestedTotal += cells;
        return;
      }

      const [D, N] = frame.shape;
      const K = Math.max(1, D);
      if (N === 0) return;
      ensureScratch(K);

      if (!originsAnchored) {
        for (let c = 0; c < K; c += 1) chartOrigins[c] = frame.origins?.[c] ?? 0;
        originsAnchored = true;
      }

      const incomingSlots = Math.ceil(N / Math.max(1, bucketSpan));
      if (!selfObserver) reclaimGlobalHeadroom(Math.min(incomingSlots, tierCap()), hooks.id);
      ensureCapacity(K, Math.min(tierCap(), len + incomingSlots));
      if (hooks.isDead() || cols.length < K) return;
      const valCol = K >= 3 ? 2 : K === 2 ? 1 : 0;

      for (let r = 0; r < N; r += 1) {
        if (hooks.isDead() || !Number.isFinite(frame.data[r])) continue;
        const true0 = (frame.origins?.[0] ?? 0) + frame.data[r];
        if (K === 1) {
          if (true0 < minX) minX = true0;
          if (true0 > maxX) maxX = true0;
        } else if (K === 2) {
          const true1 = (frame.origins?.[1] ?? 0) + frame.data[N + r];
          if (!Number.isFinite(true1)) continue;
          if (true0 < minX) minX = true0;
          if (true0 > maxX) maxX = true0;
          if (true1 < minY) minY = true1;
          if (true1 > maxY) maxY = true1;
          wCount += 1;
          const dx = true0 - meanX;
          meanX += dx / wCount;
          const dy = true1 - meanY;
          meanY += dy / wCount;
          m2x += dx * (true0 - meanX);
          m2y += dy * (true1 - meanY);
          cxy += dx * (true1 - meanY);
        } else if (K === 3) {
          const a = (frame.origins?.[1] ?? 0) + frame.data[N + r];
          const b = (frame.origins?.[2] ?? 0) + frame.data[2 * N + r];
          if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
          if (true0 < minX) minX = true0;
          if (true0 > maxX) maxX = true0;
          if (Math.min(a, b) < minY) minY = Math.min(a, b);
          if (Math.max(a, b) > maxY) maxY = Math.max(a, b);
        } else if (K === 4) {
          const dur = Math.max(0, (frame.origins?.[1] ?? 0) + frame.data[N + r]);
          const lane = (frame.origins?.[2] ?? 0) + frame.data[2 * N + r];
          if (true0 < minX) minX = true0;
          if (true0 + dur > maxX) maxX = true0 + dur;
          if (lane < minY) minY = lane;
          if (lane > maxY) maxY = lane;
        } else if (hooks.getMode() === "line" && K > 2) {
          if (true0 < minX) minX = true0;
          if (true0 > maxX) maxX = true0;
          for (let c = 1; c < K; c += 1) {
            const yv = (frame.origins?.[c] ?? 0) + frame.data[c * N + r];
            if (!Number.isFinite(yv)) continue;
            if (yv < minY) minY = yv;
            if (yv > maxY) maxY = yv;
          }
        } else {
          const qLo = (frame.origins?.[1] ?? 0) + frame.data[N + r];
          const lastC = K - 1;
          const qHi = (frame.origins?.[lastC] ?? 0) + frame.data[lastC * N + r];
          if (true0 < minX) minX = true0;
          if (true0 > maxX) maxX = true0;
          if (qLo < minY) minY = qLo;
          if (qHi > maxY) maxY = qHi;
        }

        for (let c = 0; c < K; c += 1) {
          scratchRow[c] = (frame.origins?.[c] ?? 0) - chartOrigins[c] + frame.data[c * N + r];
        }
        ingestedTotal += 1;

        if (bucketSpan <= 1 || mode === "pie") {
          commitSlot(scratchRow, K);
        } else {
          const v = scratchRow[valCol];
          for (let c = 0; c < K; c += 1) stageLastRow[c] = scratchRow[c];
          if (stageCount === 0 || v < stageMinVal) {
            stageMinVal = v;
            stageMinSeq = stageCount;
            for (let c = 0; c < K; c += 1) stageMinRow[c] = scratchRow[c];
          }
          if (stageCount === 0 || v > stageMaxVal) {
            stageMaxVal = v;
            stageMaxSeq = stageCount;
            for (let c = 0; c < K; c += 1) stageMaxRow[c] = scratchRow[c];
          }
          stageCount += 1;
          if (stageCount >= bucketSpan * 2) flushStage();
        }
      }
    } finally {
      frame.release?.();
    }
  };

  const releaseQuota = () => {
    if (retainedInQuota > 0) {
      Atomics.sub(atomics, Q_VIS_POINTS_RETAINED, retainedInQuota);
      retainedInQuota = 0;
    }
    stageCount = 0;
    dims = 0;
    cap = 0;
    len = 0;
    cols = [];
    gridData = new Float32Array(0);
  };
  const clear = () => {
    releaseQuota();
    ingestedTotal = 0;
    minX = Number.POSITIVE_INFINITY;
    maxX = Number.NEGATIVE_INFINITY;
    minY = Number.POSITIVE_INFINITY;
    maxY = Number.NEGATIVE_INFINITY;
    wCount = 0;
    meanX = 0;
    meanY = 0;
    m2x = 0;
    m2y = 0;
    cxy = 0;
    gridRows = 0;
    gridCols = 0;
  };

  return {
    ingest,
    clear,
    flushStage,
    compact,
    releaseQuota,
    isSelf: () => selfObserver,
    valAt: (/** @type {number} */ c, /** @type {number} */ i) => chartOrigins[c] + cols[c][i],
    xs: () => cols[0],
    originX: () => chartOrigins[0],
    dims: () => dims,
    len: () => len,
    ingested: () => ingestedTotal,
    bounds: () => ({ minX, maxX, minY, maxY }),
    ols: () => ({ wCount, meanX, meanY, m2x, m2y, cxy }),
    grid: () => ({ rows: gridRows, cols: gridCols, data: gridData, origin: gridOrigin }),
    points: () => (hooks.getMode() === "grid" ? gridData.length : len),
    bytes: () =>
      hooks.getMode() === "grid"
        ? gridData.byteLength
        : cols.reduce((acc, arr) => acc + arr.byteLength, 0),
  };
}
