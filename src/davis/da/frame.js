// @ts-check

export const FRAME_TAG = Symbol.for("davis.frame");

/**
 * @typedef {{
 *   readonly [FRAME_TAG]: true,
 *   readonly kind: "cols" | "grid" | "geo",
 *   readonly shape: readonly [number, number],
 *   readonly data: Float32Array | Float64Array,
 *   readonly origins: Float64Array,
 *   readonly cols: readonly string[],
 *   readonly labels?: readonly string[],
 *   readonly release: () => void,
 * }} VisFrame
 */

/**
 * Build a standalone `Frame` directly from planar columns (`kind: "cols"`) or 2D rows (`kind: "grid"`).
 * @param {ReadonlyArray<ArrayLike<number>>} colsOrRows
 * @param {{ kind?: "cols" | "grid", cols?: readonly string[], precision?: "f32" | "f64" }} [opts]
 * @returns {VisFrame}
 */
export function frameFromArrays(colsOrRows, opts = {}) {
  if (!Array.isArray(colsOrRows)) {
    throw new TypeError("da.frame(colsOrRows): expected an Array of columns or rows");
  }
  const kind = opts.kind ?? "cols";
  if (kind !== "cols" && kind !== "grid") {
    throw new TypeError(`da.frame({ kind }): invalid kind "${String(kind)}"`);
  }
  if (opts.precision !== undefined && opts.precision !== "f32" && opts.precision !== "f64") {
    throw new TypeError(`da.frame({ precision }): invalid precision "${String(opts.precision)}"`);
  }
  const A = colsOrRows.length;
  const first = A > 0 ? colsOrRows[0] : null;
  if (A > 0 && (!first || typeof first.length !== "number")) {
    throw new TypeError("da.frame: expected ArrayLike columns or rows");
  }
  const B = first ? first.length : 0;
  const useF32 = opts.precision === "f32";
  const origins = new Float64Array(kind === "cols" ? A : B);
  const data = useF32 ? new Float32Array(A * B) : new Float64Array(A * B);

  for (let i = 0; i < A; i += 1) {
    const row = colsOrRows[i];
    if (!row || typeof row.length !== "number" || row.length !== B) {
      throw new RangeError("da.frame: all columns/rows must have identical length");
    }
    if (useF32 && kind === "cols" && B > 0 && Number.isFinite(row[0])) origins[i] = row[0];
    for (let j = 0; j < B; j += 1) {
      const base = kind === "cols" ? origins[i] : 0;
      data[i * B + j] = row[j] - base;
    }
  }
  return {
    [FRAME_TAG]: true,
    kind,
    shape: [A, B],
    data,
    origins,
    cols: opts.cols ?? [],
    release() {},
  };
}

/**
 * Unpack GeoJSON (`FeatureCollection`, `Feature`, `GeometryCollection`, `Point`, `LineString`, `Polygon`, etc.)
 * into a planar origin-anchored `Frame` (`kind: "geo"`, shape `[5, N]` = `[lon, lat, value, geomKind, featId]`).
 * `geomKind`: `1` = Point, `2` = LineString, `3` = Polygon; `NaN` rows delimit rings and multi-geometries.
 * @param {any} geojson
 * @param {import("../davis.d.ts").GeoOptions} [opts]
 * @returns {VisFrame}
 */
export function frameFromGeoJson(geojson, opts = {}) {
  if (!geojson || typeof geojson !== "object") {
    throw new TypeError("da.geo(geojson): expected a GeoJSON object");
  }
  if (opts.precision !== undefined && opts.precision !== "f32" && opts.precision !== "f64") {
    throw new TypeError(`da.geo({ precision }): invalid precision "${String(opts.precision)}"`);
  }
  const prop = opts.prop;
  const labelProp = opts.labelProp;
  const useF32 = (opts.precision ?? "f32") === "f32";

  /** @type {number[]} */
  const lons = [];
  /** @type {number[]} */
  const lats = [];
  /** @type {number[]} */
  const vals = [];
  /** @type {number[]} */
  const kinds = [];
  /** @type {number[]} */
  const fids = [];
  /** @type {string[]} */
  const labels = [];

  /** @param {number} lon @param {number} lat @param {number} val @param {number} k @param {number} fid */
  const pushRow = (lon, lat, val, k, fid) => {
    lons.push(lon);
    lats.push(lat);
    vals.push(val);
    kinds.push(k);
    fids.push(fid);
  };

  /** @param {number} k @param {number} fid */
  const pushBreak = (k, fid) => {
    if (lons.length > 0 && !Number.isNaN(lons[lons.length - 1])) {
      pushRow(Number.NaN, Number.NaN, Number.NaN, k, fid);
    }
  };

  /** @param {any} geom @param {number} val @param {number} fid */
  const walkGeom = (geom, val, fid) => {
    if (!geom || typeof geom !== "object") return;
    const t = geom.type;
    const c = geom.coordinates;
    if (t === "GeometryCollection" && Array.isArray(geom.geometries)) {
      for (let i = 0; i < geom.geometries.length; i += 1) walkGeom(geom.geometries[i], val, fid);
    } else if (t === "Point" && Array.isArray(c)) {
      pushRow(Number(c[0]), Number(c[1]), val, 1, fid);
    } else if (t === "MultiPoint" && Array.isArray(c)) {
      for (let i = 0; i < c.length; i += 1) pushRow(Number(c[i][0]), Number(c[i][1]), val, 1, fid);
    } else if (t === "LineString" && Array.isArray(c)) {
      for (let i = 0; i < c.length; i += 1) pushRow(Number(c[i][0]), Number(c[i][1]), val, 2, fid);
      pushBreak(2, fid);
    } else if (t === "MultiLineString" && Array.isArray(c)) {
      for (let i = 0; i < c.length; i += 1) {
        for (let j = 0; j < c[i].length; j += 1) {
          pushRow(Number(c[i][j][0]), Number(c[i][j][1]), val, 2, fid);
        }
        pushBreak(2, fid);
      }
    } else if (t === "Polygon" && Array.isArray(c)) {
      for (let r = 0; r < c.length; r += 1) {
        for (let j = 0; j < c[r].length; j += 1) {
          pushRow(Number(c[r][j][0]), Number(c[r][j][1]), val, 3, fid);
        }
        pushBreak(3, fid);
      }
    } else if (t === "MultiPolygon" && Array.isArray(c)) {
      for (let p = 0; p < c.length; p += 1) {
        for (let r = 0; r < c[p].length; r += 1) {
          for (let j = 0; j < c[p][r].length; j += 1) {
            pushRow(Number(c[p][r][j][0]), Number(c[p][r][j][1]), val, 3, fid);
          }
          pushBreak(3, fid);
        }
      }
    }
  };

  let nextFid = 0;
  const features =
    geojson.type === "FeatureCollection" && Array.isArray(geojson.features)
      ? geojson.features
      : geojson.type === "Feature"
        ? [geojson]
        : [{ type: "Feature", geometry: geojson, properties: null }];

  for (let i = 0; i < features.length; i += 1) {
    const f = features[i];
    const props = f?.properties;
    const rawVal = prop && props && prop in props ? Number(props[prop]) : Number.NaN;
    const val = Number.isFinite(rawVal) ? rawVal : 0;
    const lbl = labelProp && props && props[labelProp] != null ? String(props[labelProp]) : "";
    labels.push(lbl);
    walkGeom(f?.geometry, val, nextFid);
    nextFid += 1;
  }

  const N = lons.length;
  const D = 5;
  const origins = new Float64Array(D);
  if (useF32) {
    for (let i = 0; i < N; i += 1) {
      if (Number.isFinite(lons[i]) && Number.isFinite(lats[i])) {
        origins[0] = lons[i];
        origins[1] = lats[i];
        break;
      }
    }
  }
  const data = useF32 ? new Float32Array(D * N) : new Float64Array(D * N);
  for (let i = 0; i < N; i += 1) {
    data[i] = Number.isFinite(lons[i]) ? lons[i] - origins[0] : Number.NaN;
    data[N + i] = Number.isFinite(lats[i]) ? lats[i] - origins[1] : Number.NaN;
    data[2 * N + i] = vals[i];
    data[3 * N + i] = kinds[i];
    data[4 * N + i] = fids[i];
  }

  return {
    [FRAME_TAG]: true,
    kind: "geo",
    shape: [D, N],
    data,
    origins,
    cols: ["lon", "lat", "val", "kind", "featId"],
    labels,
    release() {},
  };
}

export const frame = frameFromArrays;
export const geo = frameFromGeoJson;
