// @ts-check

const VALID_PROJECTIONS = new Set(["mercator", "equirect", "planar"]);
const MAX_MERC_LAT = 85.051129;
const DEG2RAD = Math.PI / 180;

/**
 * Validate `opts.projection` strictly for `vis.geo()`.
 * @param {unknown} projection
 * @returns {import("./davis.d.ts").GeoProjection}
 */
export function assertGeoProjection(projection) {
  if (typeof projection !== "string" || !VALID_PROJECTIONS.has(projection)) {
    throw new TypeError(
      'vis.geo(): explicit projection ("mercator" | "equirect" | "planar") is required',
    );
  }
  return /** @type {import("./davis.d.ts").GeoProjection} */ (projection);
}

/**
 * Project `(lon, lat)` into degree-scaled 2D plane coordinates.
 * @param {number} lon
 * @param {number} lat
 * @param {import("./davis.d.ts").GeoProjection} projection
 * @returns {readonly [number, number]}
 */
export function projectGeo(lon, lat, projection) {
  if (projection === "mercator") {
    const clamped = Math.max(-MAX_MERC_LAT, Math.min(MAX_MERC_LAT, lat));
    const rad = clamped * DEG2RAD;
    return [lon, Math.log(Math.tan(Math.PI * 0.25 + rad * 0.5)) / DEG2RAD];
  }
  return [lon, lat];
}

/**
 * Compute projected 2D bounding box + value range from a `geo` or `cols` (`D >= 2`) `Frame`.
 * Pads degenerate single-point bounds so aspect-locked transforms never divide by zero.
 * @param {import("./vis-gov.js").VisFrame} frame
 * @param {import("./davis.d.ts").GeoProjection} projection
 */
export function computeGeoBounds(frame, projection) {
  const [D, N] = frame.shape;
  const data = frame.data;
  const ox = frame.origins?.[0] ?? 0;
  const oy = frame.origins?.[1] ?? 0;
  const hasVal = D >= 3;

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minV = Number.POSITIVE_INFINITY;
  let maxV = Number.NEGATIVE_INFINITY;

  for (let i = 0; i < N; i += 1) {
    const lon = data[i] + ox;
    const lat = data[N + i] + oy;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const [px, py] = projectGeo(lon, lat, projection);
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
    if (hasVal) {
      const v = data[2 * N + i];
      if (Number.isFinite(v)) {
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
      }
    }
  }

  if (!Number.isFinite(minX)) {
    minX = -1;
    maxX = 1;
    minY = -1;
    maxY = 1;
  } else {
    const pad = projection === "planar" ? 1 : 0.005;
    if (maxX - minX < 1e-9) {
      minX -= pad;
      maxX += pad;
    }
    if (maxY - minY < 1e-9) {
      minY -= pad;
      maxY += pad;
    }
  }

  if (!Number.isFinite(minV)) {
    minV = 0;
    maxV = 1;
  } else if (maxV === minV) {
    maxV = minV + 1;
  }

  return { minX, maxX, minY, maxY, minV, maxV };
}

/**
 * @typedef {{
 *   kind: number,
 *   featId: number,
 *   val: number,
 *   label: string,
 *   path?: Path2D,
 *   shiftX?: number,
 *   px?: number,
 *   py?: number,
 *   lon?: number,
 *   lat?: number,
 * }} GeoHitTarget
 */

/**
 * Render a geospatial `Frame` onto a 2D Canvas using native `Path2D` + `evenodd` holes.
 * Returns hit-test targets for `hitTestGeo()`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {import("./vis-gov.js").VisFrame} frame
 * @param {{
 *   projection: import("./davis.d.ts").GeoProjection,
 *   width: number,
 *   height: number,
 *   pad?: number,
 *   domainX?: readonly [number, number] | null,
 *   domainY?: readonly [number, number] | null,
 *   hoverFeatId?: number,
 *   underlay?: (ctx: CanvasRenderingContext2D, view: import("./davis.d.ts").GeoUnderlayView) => void,
 *   requestPaint?: () => void,
 * }} opts
 * @returns {{ targets: GeoHitTarget[], domainX: readonly [number, number], domainY: readonly [number, number], scale: number, offX: number, offY: number }}
 */
export function renderGeoCanvas(ctx, frame, opts) {
  const projection = assertGeoProjection(opts.projection);
  const pad = opts.pad ?? 8;
  const plotW = Math.max(1, opts.width - pad * 2);
  const plotH = Math.max(1, opts.height - pad * 2);
  const bounds = computeGeoBounds(frame, projection);

  const dx0 = opts.domainX ? opts.domainX[0] : bounds.minX;
  const dx1 = opts.domainX ? opts.domainX[1] : bounds.maxX;
  const dy0 = opts.domainY ? opts.domainY[0] : bounds.minY;
  const dy1 = opts.domainY ? opts.domainY[1] : bounds.maxY;

  const spanX = Math.max(1e-9, dx1 - dx0);
  const spanY = Math.max(1e-9, dy1 - dy0);
  const scale = Math.min(plotW / spanX, plotH / spanY);
  const offX = pad + (plotW - spanX * scale) * 0.5;
  const offY = pad + (plotH - spanY * scale) * 0.5;

  if (opts.underlay) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(pad, pad, plotW, plotH);
    ctx.clip();
    opts.underlay(ctx, {
      projection,
      width: opts.width,
      height: opts.height,
      pad,
      domainX: [dx0, dx1],
      domainY: [dy0, dy1],
      scale,
      offX,
      offY,
      requestPaint: opts.requestPaint,
    });
    ctx.restore();
  }

  /** @param {number} px */
  const toSx = (px) => offX + (px - dx0) * scale;
  /** @param {number} py */
  const toSy = (py) => offY + (dy1 - py) * scale;

  const [D, N] = frame.shape;
  const data = frame.data;
  const ox = frame.origins?.[0] ?? 0;
  const oy = frame.origins?.[1] ?? 0;
  const isGeoFrame = /** @type {string} */ (frame.kind) === "geo" && D >= 5;
  const labels = frame.labels ?? [];

  /** @type {GeoHitTarget[]} */
  const targets = [];

  /** @param {number} val */
  const fillForValue = (val) => {
    const t = Math.max(0, Math.min(1, (val - bounds.minV) / (bounds.maxV - bounds.minV)));
    const lightness = (0.78 - t * 0.36).toFixed(3);
    const chroma = (0.08 + t * 0.1).toFixed(3);
    return `oklch(${lightness} ${chroma} 245 / 0.72)`;
  };

  // Build geometry once at k=0, then stamp across every visible 360° world copy for non-planar projections
  /** @type {Map<number, { path: Path2D, val: number, label: string }>} */
  const polyMap = new Map();
  /** @type {Array<{ featId: number, val: number, label: string, path: Path2D }>} */
  const lineList = [];
  /** @type {Array<{ featId: number, val: number, label: string, sx: number, sy: number, lon: number, lat: number }>} */
  const pointList = [];

  let i = 0;
  while (i < N) {
    const lon = data[i] + ox;
    const lat = data[N + i] + oy;
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
      i += 1;
      continue;
    }
    const val = D >= 3 ? data[2 * N + i] : 0;
    const kind = isGeoFrame ? data[3 * N + i] : 1;
    const featId = isGeoFrame ? data[4 * N + i] : i;
    const label = labels[featId] ?? "";

    if (kind === 1) {
      const [px, py] = projectGeo(lon, lat, projection);
      pointList.push({ featId, val, label, sx: toSx(px), sy: toSy(py), lon, lat });
      i += 1;
      continue;
    }

    const runPath = kind === 3 ? (polyMap.get(featId)?.path ?? new Path2D()) : new Path2D();
    if (kind === 3 && !polyMap.has(featId)) {
      polyMap.set(featId, { path: runPath, val, label });
    }

    let prevLon = Number.NaN;
    let ringOpen = false;
    while (i < N) {
      const curLon = data[i] + ox;
      const curLat = data[N + i] + oy;
      const curKind = isGeoFrame ? data[3 * N + i] : 1;
      const curFid = isGeoFrame ? data[4 * N + i] : i;
      if (
        !Number.isFinite(curLon) ||
        !Number.isFinite(curLat) ||
        curKind !== kind ||
        curFid !== featId
      ) {
        if (!Number.isFinite(curLon) || !Number.isFinite(curLat)) i += 1;
        break;
      }
      const [px, py] = projectGeo(curLon, curLat, projection);
      const sx = toSx(px);
      const sy = toSy(py);
      const antimeridianJump =
        projection !== "planar" && Number.isFinite(prevLon) && Math.abs(curLon - prevLon) > 180;
      if (!ringOpen || antimeridianJump) {
        runPath.moveTo(sx, sy);
        ringOpen = true;
      } else {
        runPath.lineTo(sx, sy);
      }
      prevLon = curLon;
      i += 1;
    }

    if (kind === 3 && ringOpen) {
      runPath.closePath();
    } else if (kind === 2 && ringOpen) {
      lineList.push({ featId, val, label, path: runPath });
    }
  }

  let kMin = 0;
  let kMax = 0;
  if (projection !== "planar") {
    const visMinX = dx0 + (pad - offX) / scale;
    const visMaxX = dx0 + (opts.width - pad - offX) / scale;
    const kCenter = Math.round(
      ((visMinX + visMaxX) * 0.5 - (bounds.minX + bounds.maxX) * 0.5) / 360,
    );
    kMin = Math.max(kCenter - 2, Math.ceil((visMinX - bounds.maxX) / 360));
    kMax = Math.min(kCenter + 2, Math.floor((visMaxX - bounds.minX) / 360));
  }

  const worldPx = 360 * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, plotW, plotH);
  ctx.clip();

  for (let k = kMin; k <= kMax; k += 1) {
    const shiftX = k * worldPx;
    ctx.save();
    if (shiftX !== 0) ctx.translate(shiftX, 0);

    for (const [featId, entry] of polyMap) {
      const isHover = opts.hoverFeatId === featId;
      ctx.fillStyle = isHover ? "oklch(0.68 0.2 35 / 0.85)" : fillForValue(entry.val);
      ctx.fill(entry.path, "evenodd");
      ctx.strokeStyle = isHover ? "oklch(0.45 0.18 35)" : "oklch(0.35 0.04 250 / 0.55)";
      ctx.lineWidth = isHover ? 1.8 : 0.9;
      ctx.stroke(entry.path);
      targets.push({
        kind: 3,
        featId,
        val: entry.val,
        label: entry.label,
        path: entry.path,
        shiftX,
      });
    }

    for (let j = 0; j < lineList.length; j += 1) {
      const ln = lineList[j];
      const isHover = opts.hoverFeatId === ln.featId;
      ctx.strokeStyle = isHover ? "oklch(0.68 0.22 30)" : "oklch(0.58 0.16 200)";
      ctx.lineWidth = isHover ? 2.5 : 1.5;
      ctx.stroke(ln.path);
      targets.push({
        kind: 2,
        featId: ln.featId,
        val: ln.val,
        label: ln.label,
        path: ln.path,
        shiftX,
      });
    }

    for (let j = 0; j < pointList.length; j += 1) {
      const pt = pointList[j];
      const isHover = opts.hoverFeatId === pt.featId;
      ctx.beginPath();
      ctx.arc(pt.sx, pt.sy, isHover ? 5.5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = isHover ? "oklch(0.68 0.22 30)" : "oklch(0.62 0.18 250)";
      ctx.fill();
      targets.push({
        kind: 1,
        featId: pt.featId,
        val: pt.val,
        label: pt.label,
        px: pt.sx + shiftX,
        py: pt.sy,
        lon: pt.lon,
        lat: pt.lat,
      });
    }

    ctx.restore();
  }

  ctx.restore();

  return { targets, domainX: [dx0, dx1], domainY: [dy0, dy1], scale, offX, offY };
}

/**
 * Hit-test pointer coordinates `(localX, localY)` against rendered geospatial targets.
 * Checks nearest points first, then `evenodd` polygon containment.
 * @param {CanvasRenderingContext2D} ctx
 * @param {readonly GeoHitTarget[]} targets
 * @param {number} localX
 * @param {number} localY
 * @param {number} [hitRadius]
 * @returns {GeoHitTarget | null}
 */
export function hitTestGeo(ctx, targets, localX, localY, hitRadius = 12) {
  /** @type {GeoHitTarget | null} */
  let bestPt = null;
  let bestDist2 = hitRadius * hitRadius;

  for (let i = 0; i < targets.length; i += 1) {
    const t = targets[i];
    if (t.kind === 1 && t.px !== undefined && t.py !== undefined) {
      const d2 = (t.px - localX) ** 2 + (t.py - localY) ** 2;
      if (d2 <= bestDist2) {
        bestDist2 = d2;
        bestPt = t;
      }
    }
  }
  if (bestPt) return bestPt;

  for (let i = targets.length - 1; i >= 0; i -= 1) {
    const t = targets[i];
    if (
      t.kind === 3 &&
      t.path &&
      ctx.isPointInPath(t.path, localX - (t.shiftX ?? 0), localY, "evenodd")
    ) {
      return t;
    }
  }
  return null;
}
