// @ts-check

/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Snap `pos` to the nearest candidate within `snapPx` unless `altKey` is held or `snapPx <= 0`.
 * @param {number} pos
 * @param {readonly number[]} candidates
 * @param {{ readonly snapPx?: number, readonly altKey?: boolean }} [opts]
 */
export function snap(pos, candidates, opts = {}) {
  const snapPx = typeof opts.snapPx === "number" ? opts.snapPx : 6;
  if (opts.altKey || snapPx <= 0 || candidates.length === 0) {
    return { pos, snappedTo: null };
  }
  let bestDist = snapPx + 1e-9;
  /** @type {number | null} */
  let snappedTo = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    if (!Number.isFinite(c)) continue;
    const d = Math.abs(pos - c);
    if (d <= bestDist) {
      bestDist = d;
      snappedTo = c;
    }
  }
  return snappedTo !== null ? { pos: snappedTo, snappedTo } : { pos, snappedTo: null };
}

/**
 * Solve a 1D sash drag with min/max clamping, magnetic neighbor snapping, and optional collapse.
 * @param {import("./solver.d.ts").SashDescriptor} sash
 * @param {number} deltaPx
 * @param {{ readonly snapTargets?: readonly number[], readonly snapPx?: number, readonly altKey?: boolean }} [opts]
 * @returns {import("./solver.d.ts").Solve1dResult}
 */
export function solve1d(sash, deltaPx, opts = {}) {
  const raw = sash.pos + deltaPx;
  const threshold = sash.collapseThreshold;
  if (typeof threshold === "number" && threshold > 0 && raw < sash.minPos - threshold) {
    return { pos: sash.minPos, snappedTo: null, collapsed: true };
  }
  const clamped = clamp(raw, sash.minPos, sash.maxPos);
  const snapped = snap(clamped, opts.snapTargets ?? [], opts);
  const finalPos = clamp(snapped.pos, sash.minPos, sash.maxPos);
  return {
    pos: finalPos,
    snappedTo: finalPos === snapped.snappedTo ? snapped.snappedTo : null,
    collapsed: false,
  };
}

/**
 * Detect 3-pane T-junctions and 4-pane collinear X-junctions where orthogonal sashes meet within `collinearEps` (default 1px).
 * @param {readonly import("./solver.d.ts").SashDescriptor[]} sashes
 * @param {number} [collinearEps]
 * @returns {import("./solver.d.ts").JunctionCluster[]}
 */
export function findJunctions(sashes, collinearEps = 1) {
  const eps = Math.max(0, collinearEps);
  const xs = sashes.filter((s) => s.axis === "x");
  const ys = sashes.filter((s) => s.axis === "y");

  /** @type {Array<{ x: number, y: number, xSet: Set<import("./solver.d.ts").SashDescriptor>, ySet: Set<import("./solver.d.ts").SashDescriptor> }>} */
  const clusters = [];

  for (let i = 0; i < xs.length; i += 1) {
    const sx = xs[i];
    for (let j = 0; j < ys.length; j += 1) {
      const sy = ys[j];
      const xInY = sx.pos >= sy.start - eps && sx.pos <= sy.end + eps;
      const yInX = sy.pos >= sx.start - eps && sy.pos <= sx.end + eps;
      if (!xInY || !yInX) continue;

      let hit = clusters.find(
        (c) => Math.abs(c.x - sx.pos) <= eps && Math.abs(c.y - sy.pos) <= eps,
      );
      if (!hit) {
        hit = { x: sx.pos, y: sy.pos, xSet: new Set(), ySet: new Set() };
        clusters.push(hit);
      }
      hit.xSet.add(sx);
      hit.ySet.add(sy);
    }
  }

  return clusters.map((c, idx) => {
    const xSashes = [...c.xSet];
    const ySashes = [...c.ySet];
    const kind = xSashes.length + ySashes.length >= 3 ? "X" : "T";
    return {
      id: `j:${idx}:${Math.round(c.x)},${Math.round(c.y)}`,
      kind,
      x: c.x,
      y: c.y,
      xSashes,
      ySashes,
    };
  });
}

/**
 * Solve a coupled 2D T-junction or X-junction drag by intersecting permitted delta intervals
 * across all coupled sashes so X-crosses never shear when one quadrant hits `minPos` / `maxPos`.
 * @param {import("./solver.d.ts").JunctionCluster} cluster
 * @param {number} dx
 * @param {number} dy
 * @returns {import("./solver.d.ts").SolveJunctionResult}
 */
export function solveJunction(cluster, dx, dy) {
  let minDx = Number.NEGATIVE_INFINITY;
  let maxDx = Number.POSITIVE_INFINITY;
  for (let i = 0; i < cluster.xSashes.length; i += 1) {
    const s = cluster.xSashes[i];
    minDx = Math.max(minDx, s.minPos - s.pos);
    maxDx = Math.min(maxDx, s.maxPos - s.pos);
  }
  const appliedDx = minDx <= maxDx ? clamp(dx, minDx, maxDx) : 0;

  let minDy = Number.NEGATIVE_INFINITY;
  let maxDy = Number.POSITIVE_INFINITY;
  for (let i = 0; i < cluster.ySashes.length; i += 1) {
    const s = cluster.ySashes[i];
    minDy = Math.max(minDy, s.minPos - s.pos);
    maxDy = Math.min(maxDy, s.maxPos - s.pos);
  }
  const appliedDy = minDy <= maxDy ? clamp(dy, minDy, maxDy) : 0;

  /** @type {Record<string, number>} */
  const positions = Object.create(null);
  for (let i = 0; i < cluster.xSashes.length; i += 1) {
    const s = cluster.xSashes[i];
    positions[s.id] = s.pos + appliedDx;
  }
  for (let i = 0; i < cluster.ySashes.length; i += 1) {
    const s = cluster.ySashes[i];
    positions[s.id] = s.pos + appliedDy;
  }

  return { dx: appliedDx, dy: appliedDy, positions };
}
