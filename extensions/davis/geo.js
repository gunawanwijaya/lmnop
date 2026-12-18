// @ts-check

/**
 * @typedef {{
 *   id?: string,
 *   key?: string,
 *   lon: number,
 *   lat: number,
 *   value?: number,
 *   label?: string,
 *   command?: string,
 *   ts?: number,
 * }} GeoPointEvent
 */

/**
 * Normalize a Tile38 or geofence JSON/SSE payload into point events.
 * @param {unknown} raw
 * @returns {GeoPointEvent[]}
 */
export function normalizeGeoStream(raw) {
  if (!raw || typeof raw !== "object") return [];
  const obj = /** @type {Record<string, unknown>} */ (raw);
  const ts = typeof obj.ts === "number" && Number.isFinite(obj.ts) ? obj.ts : Date.now();
  const command = typeof obj.command === "string" ? obj.command : "";

  if (Array.isArray(obj.objects)) {
    /** @type {GeoPointEvent[]} */
    const out = [];
    for (const item of obj.objects) {
      if (!item || typeof item !== "object") continue;
      const rec = /** @type {Record<string, unknown>} */ (item);
      const id = typeof rec.id === "string" ? rec.id : "";
      const key = typeof rec.key === "string" ? rec.key : "";
      const pt =
        rec.object &&
        typeof rec.object === "object" &&
        /** @type {Record<string, unknown>} */ (rec.object).type === "Point"
          ? /** @type {{ coordinates?: unknown[] }} */ (rec.object).coordinates
          : Array.isArray(rec.point)
            ? rec.point
            : null;
      if (!Array.isArray(pt) || pt.length < 2) continue;
      const lon = Number(pt[0]);
      const lat = Number(pt[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
      const fields =
        rec.fields && typeof rec.fields === "object"
          ? /** @type {Record<string, unknown>} */ (rec.fields)
          : null;
      const valRaw = fields?.value ?? fields?.speed ?? rec.value ?? 1;
      const value = Number(valRaw);
      out.push({
        id,
        key,
        lon,
        lat,
        value: Number.isFinite(value) ? value : 0,
        label: id || key || "",
        command,
        ts,
      });
    }
    return out;
  }

  const coords =
    obj.object &&
    typeof obj.object === "object" &&
    Array.isArray(/** @type {{ coordinates?: unknown[] }} */ (obj.object).coordinates)
      ? /** @type {{ coordinates: unknown[] }} */ (obj.object).coordinates
      : Array.isArray(obj.point)
        ? obj.point
        : null;
  if (!coords || coords.length < 2) return [];
  const lon = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return [];
  const id = typeof obj.id === "string" ? obj.id : "";
  const key = typeof obj.key === "string" ? obj.key : "";
  const value = Number(obj.value ?? 1);
  return [
    {
      id,
      key,
      lon,
      lat,
      value: Number.isFinite(value) ? value : 0,
      label: id || key || "",
      command,
      ts,
    },
  ];
}

/**
 * Format an XYZ raster tile URL from a template such as "https://tile.openstreetmap.org/{z}/{x}/{y}.png".
 * @param {string} template
 * @param {{ z: number, x: number, y: number, s?: string }} coords
 * @returns {string}
 */
export function formatTileUrl(template, { z, x, y, s = "a" }) {
  return template
    .replace("{z}", String(Math.trunc(z)))
    .replace("{x}", String(Math.trunc(x)))
    .replace("{y}", String(Math.trunc(y)))
    .replace("{s}", s);
}

/**
 * Synchronize viewport bounds between a visual/stage handle and a map instance (Leaflet / MapLibre / custom).
 * @param {{
 *   viewport?: (patch: { domainX: [number, number], domainY: [number, number] }) => void,
 * }} visual
 * @param {{
 *   getBounds?: () => { getWest?: () => number, getEast?: () => number, getSouth?: () => number, getNorth?: () => number } | null,
 *   on?: (ev: string, cb: () => void) => void,
 *   off?: (ev: string, cb: () => void) => void,
 * }} map
 * @param {{ signal?: AbortSignal }} [opts]
 */
export function syncMapCamera(visual, map, opts = {}) {
  const pushBounds = () => {
    const b = map.getBounds?.();
    if (!b) return;
    const w = Number(b.getWest?.());
    const e = Number(b.getEast?.());
    const s = Number(b.getSouth?.());
    const n = Number(b.getNorth?.());
    if ([w, e, s, n].every(Number.isFinite)) {
      visual.viewport?.({ domainX: [w, e], domainY: [s, n] });
    }
  };

  pushBounds();
  map.on?.("moveend", pushBounds);
  map.on?.("zoomend", pushBounds);

  const stop = () => {
    map.off?.("moveend", pushBounds);
    map.off?.("zoomend", pushBounds);
    opts.signal?.removeEventListener("abort", stop);
  };
  opts.signal?.addEventListener("abort", stop, { once: true });
  return stop;
}

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const EARTH_KM = 6371.0088;

/**
 * Compute great-circle surface distance in kilometers between two [lon, lat] points.
 * @param {readonly [number, number]} from
 * @param {readonly [number, number]} to
 * @returns {number}
 */
export function greatCircleDistanceKm(from, to) {
  const lat1 = from[1] * DEG;
  const lat2 = to[1] * DEG;
  const dLat = (to[1] - from[1]) * DEG;
  const dLon = (to[0] - from[0]) * DEG;
  const a = Math.sin(dLat * 0.5) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon * 0.5) ** 2;
  return EARTH_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

/**
 * Interpolate a great-circle geodesic arc between two [lon, lat] waypoints via spherical slerp.
 * @param {readonly [number, number]} from
 * @param {readonly [number, number]} to
 * @param {number} [steps]
 * @returns {Array<[number, number]>}
 */
export function greatCircleArc(from, to, steps = 48) {
  const n = Math.max(2, Math.trunc(steps));
  const [lon1, lat1] = [from[0] * DEG, from[1] * DEG];
  const [lon2, lat2] = [to[0] * DEG, to[1] * DEG];
  const [c1, c2] = [Math.cos(lat1), Math.cos(lat2)];
  const [x1, y1, z1] = [c1 * Math.cos(lon1), c1 * Math.sin(lon1), Math.sin(lat1)];
  const [x2, y2, z2] = [c2 * Math.cos(lon2), c2 * Math.sin(lon2), Math.sin(lat2)];
  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);
  const sinO = Math.sin(omega);

  if (omega < 1e-7) {
    return [
      [from[0], from[1]],
      [to[0], to[1]],
    ];
  }

  /** @type {Array<[number, number]>} */
  const pts = [];
  for (let i = 0; i <= n; i += 1) {
    const f = i / n;
    let x;
    let y;
    let z;
    if (sinO < 1e-7) {
      x = x1 + (x2 - x1) * f;
      y = y1 + (y2 - y1) * f;
      z = z1 + (z2 - z1) * f;
    } else {
      const a = Math.sin((1 - f) * omega) / sinO;
      const b = Math.sin(f * omega) / sinO;
      x = a * x1 + b * x2;
      y = a * y1 + b * y2;
      z = a * z1 + b * z2;
    }
    const lat = Math.atan2(z, Math.hypot(x, y)) * RAD;
    const lon = Math.atan2(y, x) * RAD;
    pts.push([lon, lat]);
  }
  return pts;
}

/**
 * Stitch multi-leg great-circle geodesic arcs across an ordered list of [lon, lat] waypoints.
 * @param {ReadonlyArray<readonly [number, number]>} waypoints
 * @param {number} [stepsPerLeg]
 * @returns {Array<[number, number]>}
 */
export function greatCircleRoute(waypoints, stepsPerLeg = 48) {
  if (waypoints.length === 0) return [];
  if (waypoints.length === 1) return [[waypoints[0][0], waypoints[0][1]]];
  /** @type {Array<[number, number]>} */
  const out = [];
  for (let i = 0; i < waypoints.length - 1; i += 1) {
    const leg = greatCircleArc(waypoints[i], waypoints[i + 1], stepsPerLeg);
    for (let j = i === 0 ? 0 : 1; j < leg.length; j += 1) out.push(leg[j]);
  }
  return out;
}

export default {
  normalizeGeoStream,
  formatTileUrl,
  syncMapCamera,
  createTileUnderlay,
  greatCircleArc,
  greatCircleRoute,
  greatCircleDistanceKm,
};

/**
 * Create a zero-dependency Web Mercator slippy-tile basemap underlay for `vis.geo(..., { underlay })`.
 * Caches tiles in an LRU map, wraps longitude across the antimeridian, and schedules repaints as tiles load.
 * @param {{
 *   url?: string | ((coords: { z: number, x: number, y: number }) => string),
 *   tileSize?: number,
 *   minZoom?: number,
 *   maxZoom?: number,
 *   maxCache?: number,
 *   opacity?: number,
 *   filter?: string | (() => string),
 *   attribution?: string,
 *   signal?: AbortSignal,
 * }} [options]
 * @returns {(ctx: CanvasRenderingContext2D, view: import("../../src/davis/davis.d.ts").GeoUnderlayView) => void}
 */
export function createTileUnderlay(options = {}) {
  const urlSpec = options.url ?? "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
  const tileSize = Math.max(64, Math.trunc(options.tileSize ?? 256));
  const minZoom = Math.max(0, Math.trunc(options.minZoom ?? 0));
  const maxZoom = Math.max(minZoom, Math.min(20, Math.trunc(options.maxZoom ?? 18)));
  const maxCache = Math.max(16, Math.trunc(options.maxCache ?? 96));
  const opacity =
    typeof options.opacity === "number" ? Math.max(0, Math.min(1, options.opacity)) : 0.85;
  const filterSpec = options.filter ?? "auto";
  const resolveAutoFilter = () => {
    if (typeof document !== "undefined" && typeof getComputedStyle === "function") {
      const target = document.body ?? document.documentElement;
      const cssVal = getComputedStyle(target).getPropertyValue("--vis-geo-filter").trim();
      if (cssVal) return cssVal;
      const mode = document.body?.dataset?.theme ?? document.documentElement?.dataset?.theme;
      const dark =
        mode === "dark" ||
        (mode !== "light" &&
          typeof matchMedia === "function" &&
          matchMedia("(prefers-color-scheme: dark)").matches);
      return dark
        ? "invert(1) hue-rotate(180deg) brightness(0.88) contrast(0.92) saturate(0.7)"
        : "none";
    }
    return "none";
  };
  const attribution = options.attribution ?? "© OpenStreetMap";
  const signal = options.signal;

  /** @type {Map<string, { img: HTMLImageElement, status: "loading" | "ready" | "error" }>} */
  const cache = new Map();
  let aborted = Boolean(signal?.aborted);
  signal?.addEventListener(
    "abort",
    () => {
      aborted = true;
      cache.clear();
    },
    { once: true },
  );

  /** @param {{ z: number, x: number, y: number }} coords */
  const resolveUrl = (coords) =>
    typeof urlSpec === "function" ? urlSpec(coords) : formatTileUrl(urlSpec, coords);

  return (ctx, view) => {
    if (aborted || view.projection !== "mercator" || !(view.scale > 0)) return;
    if (typeof Image !== "function") return;

    const z = Math.max(
      minZoom,
      Math.min(maxZoom, Math.round(Math.log2((360 * view.scale) / tileSize))),
    );
    const n = 2 ** z;
    const tileDeg = 360 / n;
    const tilePx = tileDeg * view.scale;

    const [dx0] = view.domainX;
    const [, dy1] = view.domainY;
    const visMinX = dx0 + (view.pad - view.offX) / view.scale;
    const visMaxX = dx0 + (view.width - view.pad - view.offX) / view.scale;
    const visMaxY = dy1 - (view.pad - view.offY) / view.scale;
    const visMinY = dy1 - (view.height - view.pad - view.offY) / view.scale;

    const txMin = Math.floor((visMinX + 180) / tileDeg);
    const txMax = Math.floor((visMaxX + 180) / tileDeg);
    const tyMin = Math.max(0, Math.floor((180 - visMaxY) / tileDeg));
    const tyMax = Math.min(n - 1, Math.floor((180 - visMinY) / tileDeg));

    if ((txMax - txMin + 1) * (tyMax - tyMin + 1) > 64) return;

    const prevAlpha = ctx.globalAlpha;
    const prevFilter = "filter" in ctx ? ctx.filter : "none";
    const activeFilter =
      typeof filterSpec === "function"
        ? filterSpec()
        : filterSpec === "auto"
          ? resolveAutoFilter()
          : filterSpec;
    ctx.globalAlpha = opacity;
    if ("filter" in ctx && activeFilter) ctx.filter = activeFilter;

    for (let ty = tyMin; ty <= tyMax; ty += 1) {
      const py1 = 180 - ty * tileDeg;
      const sy0 = view.offY + (dy1 - py1) * view.scale;
      for (let tx = txMin; tx <= txMax; tx += 1) {
        const wrapX = ((tx % n) + n) % n;
        const src = resolveUrl({ z, x: wrapX, y: ty });
        let entry = cache.get(src);
        if (!entry) {
          const img = new Image();
          img.crossOrigin = "anonymous";
          entry = { img, status: "loading" };
          cache.set(src, entry);
          if (cache.size > maxCache) {
            const oldest = cache.keys().next().value;
            if (oldest !== undefined) cache.delete(oldest);
          }
          const rec = entry;
          img.onload = () => {
            rec.status = "ready";
            if (!aborted) view.requestPaint?.();
          };
          img.onerror = () => {
            rec.status = "error";
          };
          img.src = src;
        } else {
          // Refresh LRU recency
          cache.delete(src);
          cache.set(src, entry);
        }

        if (entry.status === "ready") {
          const px0 = -180 + tx * tileDeg;
          const sx0 = view.offX + (px0 - dx0) * view.scale;
          ctx.drawImage(entry.img, sx0, sy0, tilePx + 0.5, tilePx + 0.5);
        }
      }
    }

    if ("filter" in ctx) ctx.filter = prevFilter;
    ctx.globalAlpha = prevAlpha;

    if (attribution) {
      ctx.save();
      ctx.font = "9px ui-monospace, system-ui, sans-serif";
      ctx.textAlign = "right";
      ctx.fillStyle = "rgba(148, 163, 184, 0.72)";
      ctx.fillText(attribution, view.width - view.pad - 4, view.height - view.pad - 4);
      ctx.restore();
    }
  };
}
