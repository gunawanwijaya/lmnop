// @ts-check
import { adoptCss, setToken } from "../../lmn/_shared.js";

export { setToken };

export const VIS_EVT = /* @__PURE__ */ Object.freeze({
  SELECT: "vis:select",
  HOVER: "vis:hover",
  FOLLOW: "vis:follow",
  DOMAIN: "vis:domain",
});

const DAVIS_CORE_CSS = `
@layer lmnop.core {
  @scope ([data-davis~="chart"]) to ([data-davis~="node"] > *, [data-davis~="chart"]) {
    :scope {
      display: block;
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
      contain: strict;
      touch-action: pan-y;
    }
    :scope[data-davis~="graph"] {
      touch-action: none;
      overscroll-behavior: contain;
      background: var(--vis-bg, light-dark(#ffffff, #0b0f19));
      color: var(--vis-fg, light-dark(#111827, #f3f4f6));
    }
    :scope[data-davis~="graph"][data-selectable="false"] {
      user-select: none;
    }
    :scope[data-davis~="graph"][data-selectable="false"] :is(input, textarea, select) {
      user-select: text;
    }
    [data-davis="layer labels"] {
      pointer-events: none;
    }
    [data-davis~="layer"] {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      transform-origin: 0 0;
    }
    [data-davis~="node"] {
      position: absolute;
      inset: 0 auto auto 0;
      will-change: transform;
      background: var(--vis-surface, light-dark(#f1f5f9, #1e293b));
      color: var(--vis-fg, light-dark(#111827, #f3f4f6));
    }
    [data-davis~="crosshair"] {
      position: absolute;
      inset: 0 auto 0 0;
      width: 1px;
      pointer-events: none;
      background: var(--vis-scrub, light-dark(#d97706, #fbbf24));
      will-change: transform;
    }
    [data-davis~="tooltip"] {
      position: absolute;
      inset: 0 auto auto 0;
      pointer-events: none;
      will-change: transform;
    }
    canvas, svg {
      display: block;
      width: 100%;
      height: 100%;
    }
    :scope[data-lod="canvas"] :is([data-davis="layer edges"], [data-davis="layer nodes"], [data-davis="layer labels"]),
    :scope[data-lod="dom"] [data-davis="layer lod"] {
      display: none;
    }
    [data-davis~="node"][data-selected="true"] {
      outline: 1.5px solid var(--vis-accent, light-dark(#2563eb, #60a5fa));
    }
    [data-davis~="node"][data-active="true"] {
      outline: 2px solid var(--vis-accent, light-dark(#2563eb, #60a5fa));
      outline-offset: 2px;
    }
    [data-davis="sr-only"] {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
      pointer-events: none;
    }
    [data-davis="edge"] {
      color: var(--vis-axis, light-dark(#9ca3af, #6b7280));
    }
    [data-davis="edge-arrow"] {
      fill: currentColor;
    }
    [data-davis="edge-halo"] {
      fill: none;
      stroke: var(--vis-bg, light-dark(#ffffff, #0b0f19));
      stroke-width: 4.5;
      stroke-linecap: round;
    }
    [data-davis="edge-line"] {
      fill: none;
      stroke: currentColor;
      stroke-width: 1.5;
    }
    [data-davis="edge-line"][data-back="true"] {
      stroke-dasharray: 4 3;
    }
    [data-davis="edge-label"] {
      text-anchor: middle;
      font-size: 11px;
      fill: var(--vis-fg, light-dark(#111827, #f3f4f6));
      stroke: var(--vis-bg, light-dark(#ffffff, #0b0f19));
      stroke-width: 6px;
      stroke-linejoin: round;
      paint-order: stroke;
    }
    [data-davis="edge-label"][data-dim="true"] {
      opacity: 0.18;
    }
    [data-davis="edge"][data-dim="true"] {
      opacity: 0.18;
    }
  }
}
`;

/** @param {Document | ShadowRoot} [root] */
export function ensureDavisCss(root) {
  adoptCss(DAVIS_CORE_CSS, root);
}

/** @type {((mode: any, input: any, opts?: any) => any) | null} */
let mountVisImpl = null;

/** @param {(mode: any, input: any, opts?: any) => any} fn */
export function bindMountVis(fn) {
  mountVisImpl = fn;
}

/**
 * Mount a `<da-vis>` chart in `mode` via the registered visual governor.
 * @param {import("./gov.d.ts").VisMode} mode
 * @param {unknown} input
 * @param {import("./gov.d.ts").VisOptions} [opts]
 */
export function mountVisMode(mode, input, opts) {
  return /** @type {(m: any, i: any, o?: any) => any} */ (mountVisImpl)(mode, input, opts);
}

export const SELF_TAG = Symbol("davis.self");
export const INIT_CAP = 2048;
export const SELF_MAX_POINTS = 4096;
export const SERIES_PALETTE = ["#38bdf8", "#34d399", "#f472b6", "#c084fc", "#fb923c", "#22d3ee"];

export const TAU = Math.PI * 2;

/** @param {number} r0 @param {number} r1 @param {number} a0 @param {number} a1 */
export function arcPath(r0, r1, a0, a1) {
  const f = (/** @type {number} */ v) => Number(v.toFixed(2));
  const delta = Math.min(TAU, Math.max(0, a1 - a0));
  if (delta <= 1e-5 || r1 <= 0) return "";
  if (delta >= TAU - 1e-4) {
    const out = `M0,${f(-r1)}A${f(r1)},${f(r1)} 0 1,1 0,${f(r1)}A${f(r1)},${f(r1)} 0 1,1 0,${f(-r1)}Z`;
    const hole =
      r0 > 0
        ? `M0,${f(-r0)}A${f(r0)},${f(r0)} 0 1,0 0,${f(r0)}A${f(r0)},${f(r0)} 0 1,0 0,${f(-r0)}Z`
        : "";
    return `${out}${hole}`;
  }
  const large = delta > Math.PI ? 1 : 0;
  const x01 = f(r1 * Math.sin(a0));
  const y01 = f(-r1 * Math.cos(a0));
  const x11 = f(r1 * Math.sin(a1));
  const y11 = f(-r1 * Math.cos(a1));
  if (r0 <= 0) return `M${x01},${y01}A${f(r1)},${f(r1)} 0 ${large},1 ${x11},${y11}L0,0Z`;
  const x10 = f(r0 * Math.sin(a1));
  const y10 = f(-r0 * Math.cos(a1));
  const x00 = f(r0 * Math.sin(a0));
  const y00 = f(-r0 * Math.cos(a0));
  return `M${x01},${y01}A${f(r1)},${f(r1)} 0 ${large},1 ${x11},${y11}L${x10},${y10}A${f(r0)},${f(r0)} 0 ${large},0 ${x00},${y00}Z`;
}

export const MAX_MERC_LAT = 85.051129;

export const DEG2RAD = Math.PI / 180;

/**
 * Project `(lon, lat)` into degree-scaled 2D plane coordinates.
 * @param {number} lon
 * @param {number} lat
 * @param {import("../davis.d.ts").GeoProjection} projection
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
 * @param {import("./gov.js").VisFrame} frame
 * @param {import("../davis.d.ts").GeoProjection} projection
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
