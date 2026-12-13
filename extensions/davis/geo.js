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

export default { normalizeGeoStream, formatTileUrl, syncMapCamera };
