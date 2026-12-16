// @ts-check

export const FRAME_TAG = Symbol.for("davis.frame");
export const QUOTA_TAG = Symbol.for("davis.quota");
export const OPEN_TAG = Symbol.for("davis.open");

export const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const MAX_I32 = 0x7fff_ffff;

// Shared 16-slot Int32Array atomic ledger indices (`da` + `vis`)
export const Q_DA_PLANS_ACTIVE = 0;
export const Q_DA_CHUNKS_INFLIGHT = 1;
export const Q_DA_POINTS_INFLIGHT = 2;
export const Q_VIS_CHARTS_MOUNTED = 3;
export const Q_VIS_CHARTS_INTERACTIVE = 4;
export const Q_VIS_POINTS_RETAINED = 5;
export const Q_GOV_COMPACTIONS = 6;
export const Q_GOV_STALLS = 7;
export const Q_MAX_TOTAL_POINTS = 8;
export const Q_MAX_INTERACTIVE_CHARTS = 9;
export const Q_MAX_INTERACTIVE_POINTS = 10;
export const Q_MAX_DA_INFLIGHT = 11;

export const POW10_BIG = Array.from({ length: 19 }, (_, i) => 10n ** BigInt(i));
export const POW10_NUM = Array.from({ length: 19 }, (_, i) => 10 ** i);

/**
 * @typedef {{
 *   dtype: string,
 *   scale: number,
 *   data: Float64Array | Float32Array | BigInt64Array | Int32Array | Uint8Array | Array<any>,
 *   valid: Uint8Array | null,
 * }} DaCol
 * @typedef {{ rows: number, cols: Record<string, DaCol> }} DaBatch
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
 * @typedef {{
 *   atomics: Int32Array,
 *   sharedMemory: boolean,
 *   wake?: Set<() => void>,
 * }} QuotaLedger
 */

/** @param {number} n */
export function clampI32(n) {
  const v = Math.trunc(n);
  if (v < 1) return 1;
  return Math.min(v, MAX_I32);
}

/** @returns {QuotaLedger} */
export function ensureQuotaLedger() {
  const host = /** @type {Record<symbol, QuotaLedger>} */ (/** @type {unknown} */ (globalThis));
  const cur = host[QUOTA_TAG];
  if (cur?.atomics instanceof Int32Array) {
    if (!cur.wake) cur.wake = new Set();
    return cur;
  }
  const canShare =
    globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer === "function";
  const buf = canShare ? new SharedArrayBuffer(64) : new ArrayBuffer(64);
  const atomics = new Int32Array(buf);
  Atomics.store(atomics, Q_MAX_TOTAL_POINTS, 10_000_000);
  Atomics.store(atomics, Q_MAX_INTERACTIVE_CHARTS, 12);
  Atomics.store(atomics, Q_MAX_INTERACTIVE_POINTS, 1_000_000);
  Atomics.store(atomics, Q_MAX_DA_INFLIGHT, 524_288);
  const entry = { atomics, sharedMemory: canShare, wake: new Set() };
  host[QUOTA_TAG] = entry;
  return entry;
}

/** Wake any same-realm producers stalled on quota headroom. */
export function notifyQuotaWake() {
  const host = /** @type {Record<symbol, QuotaLedger>} */ (/** @type {unknown} */ (globalThis));
  const wake = host[QUOTA_TAG]?.wake;
  if (!wake || wake.size === 0) return;
  const list = [...wake];
  wake.clear();
  for (let i = 0; i < list.length; i += 1) list[i]();
}

/** @param {string | undefined} raw */
export function parseDType(raw = "f64") {
  if (raw.startsWith("fixed:")) {
    const s = Math.max(0, Math.min(18, Number.parseInt(raw.slice(6), 10) || 0));
    return { dtype: `fixed:${s}`, kind: "fixed", scale: s };
  }
  return { dtype: raw, kind: raw, scale: 0 };
}

/**
 * Parse a decimal string, number, or bigint into an exact scaled `BigInt` (`v * 10^scale`).
 * @param {unknown} raw
 * @param {number} scale
 * @returns {bigint | null}
 */
export function toFixedBigInt(raw, scale) {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "bigint") return raw;
  const str =
    typeof raw === "number"
      ? Number.isFinite(raw)
        ? raw.toFixed(Math.min(12, scale + 4))
        : ""
      : String(raw).trim();
  const m = str.match(/^([+-])?(\d+)(?:\.(\d+))?$/);
  if (!m) {
    const asNum = Number(str);
    return Number.isFinite(asNum) ? BigInt(Math.round(asNum * POW10_NUM[scale])) : null;
  }
  const neg = m[1] === "-";
  const intPart = BigInt(m[2]);
  const padded = (m[3] ?? "").padEnd(scale + 1, "0");
  let frac = scale > 0 ? BigInt(padded.slice(0, scale)) : 0n;
  if (padded.charCodeAt(scale) >= 53) frac += 1n;
  const mag = intPart * POW10_BIG[scale] + frac;
  return neg ? -mag : mag;
}

/**
 * Format a scaled `BigInt` as an exact fixed-decimal string (zero IEEE-754 drift).
 * @param {bigint} val
 * @param {number} scale
 */
export function formatFixed(val, scale) {
  if (scale <= 0) return val.toString();
  const neg = val < 0n;
  const abs = neg ? -val : val;
  const base = POW10_BIG[scale];
  const hi = (abs / base).toString();
  const lo = (abs % base).toString().padStart(scale, "0");
  return `${neg ? "-" : ""}${hi}.${lo}`;
}

/**
 * @param {string} dtypeSpec
 * @param {number} rows
 * @returns {DaCol}
 */
export function allocCol(dtypeSpec, rows) {
  const { dtype, kind, scale } = parseDType(dtypeSpec);
  const data =
    kind === "f32"
      ? new Float32Array(rows)
      : kind === "fixed"
        ? new BigInt64Array(rows)
        : kind === "i32"
          ? new Int32Array(rows)
          : kind === "bool"
            ? new Uint8Array(rows)
            : kind === "utf8" || kind === "dict"
              ? new Array(rows)
              : new Float64Array(rows);
  return { dtype, scale, data, valid: null };
}

/**
 * First-class `NaN` validity check: `false` on validity-mask `0` or float `NaN`.
 * @param {DaCol} col
 * @param {number} idx
 */
export function isValidAt(col, idx) {
  if (col.valid !== null && col.valid[idx] === 0) return false;
  if (col.data instanceof Float64Array || col.data instanceof Float32Array) {
    return !Number.isNaN(col.data[idx]);
  }
  return true;
}

/** @param {DaCol} col @param {number} rows */
export function ensureValidityMask(col, rows) {
  if (!col.valid) {
    col.valid = new Uint8Array(rows);
    col.valid.fill(1);
  }
  return col.valid;
}

/** @param {DaCol} col @param {number} idx @returns {number} */
export function readAsNumber(col, idx) {
  if (!isValidAt(col, idx)) return Number.NaN;
  const v = col.data[idx];
  return typeof v === "bigint" ? Number(v) / POW10_NUM[col.scale] : Number(v);
}

/** @param {unknown} v @returns {v is DaBatch} */
export function isDaBatch(v) {
  if (!v || typeof v !== "object") return false;
  const b = /** @type {any} */ (v);
  return typeof b.rows === "number" && typeof b.cols === "object" && b.cols !== null;
}

/**
 * Build a typed `DaBatch` from an array of plain row objects.
 * @param {ReadonlyArray<Record<string, unknown>>} rows
 * @param {Record<string, string> | undefined} [schemaHint]
 * @returns {DaBatch}
 */
export function rowsToBatch(rows, schemaHint) {
  const n = rows.length;
  /** @type {Record<string, DaCol>} */
  const cols = Object.create(null);
  if (n === 0) return { rows: 0, cols };

  const keySet = new Set(schemaHint ? Object.keys(schemaHint) : []);
  for (let i = 0; i < Math.min(n, 16); i += 1) {
    for (const k of Object.keys(rows[i] ?? {})) {
      if (!UNSAFE_KEYS.has(k)) keySet.add(k);
    }
  }

  for (const key of keySet) {
    if (UNSAFE_KEYS.has(key)) continue;
    let spec = schemaHint?.[key];
    if (!spec) {
      let sampleVal = null;
      for (let i = 0; i < n; i += 1) {
        const cand = rows[i]?.[key];
        if (cand !== null && cand !== undefined && cand !== "") {
          sampleVal = cand;
          break;
        }
      }
      spec =
        typeof sampleVal === "boolean"
          ? "bool"
          : typeof sampleVal === "number" ||
              (typeof sampleVal === "string" && /^-?\d+(?:\.\d+)?$/.test(sampleVal.trim()))
            ? "f64"
            : "utf8";
    }

    const col = allocCol(spec, n);
    const { kind, scale } = parseDType(spec);

    for (let r = 0; r < n; r += 1) {
      const raw = rows[r]?.[key];
      if (raw === null || raw === undefined || raw === "") {
        if (kind === "f64" || kind === "f32") {
          /** @type {Float64Array | Float32Array} */ (col.data)[r] = Number.NaN;
        } else {
          ensureValidityMask(col, n)[r] = 0;
        }
        continue;
      }
      if (kind === "fixed") {
        const bi = toFixedBigInt(raw, scale);
        if (bi === null) ensureValidityMask(col, n)[r] = 0;
        /** @type {BigInt64Array} */ else col.data[r] = bi;
      } else if (kind === "i32") {
        const num = Number(raw);
        if (!Number.isFinite(num)) ensureValidityMask(col, n)[r] = 0;
        /** @type {Int32Array} */ else col.data[r] = Math.trunc(num);
      } else if (kind === "bool") {
        /** @type {Uint8Array} */ (col.data)[r] =
          raw === true || raw === 1 || raw === "true" || raw === "1" ? 1 : 0;
      } else if (kind === "utf8" || kind === "dict") {
        /** @type {Array<any>} */ (col.data)[r] = String(raw);
      } else {
        const num = typeof raw === "number" ? raw : Number(raw);
        /** @type {Float64Array | Float32Array} */ (col.data)[r] = Number.isFinite(num)
          ? num
          : Number.NaN;
      }
    }
    cols[key] = col;
  }

  return { rows: n, cols };
}

/**
 * Convert up to `limit` rows of a `DaBatch` into plain JSON-safe inspection objects.
 * @param {DaBatch} batch
 * @param {number} [limit]
 */
export function batchToRows(batch, limit = batch.rows) {
  const take = Math.min(batch.rows, limit);
  const keys = Object.keys(batch.cols).filter((k) => !UNSAFE_KEYS.has(k));
  /** @type {Array<Record<string, unknown>>} */
  const out = new Array(take);
  for (let r = 0; r < take; r += 1) {
    /** @type {Record<string, unknown>} */
    const obj = {};
    for (const k of keys) {
      const c = batch.cols[k];
      if (!isValidAt(c, r)) obj[k] = null;
      else if (c.dtype.startsWith("fixed:")) {
        obj[k] = formatFixed(/** @type {BigInt64Array} */ (c.data)[r], c.scale);
      } else if (c.dtype === "bool") {
        obj[k] = /** @type {Uint8Array} */ (c.data)[r] === 1;
      } else {
        obj[k] = c.data[r];
      }
    }
    out[r] = obj;
  }
  return out;
}

/**
 * Filter rows of a `DaBatch` by index list into a compact `DaBatch`.
 * @param {DaBatch} batch
 * @param {ArrayLike<number>} keep
 * @returns {DaBatch}
 */
export function gatherRows(batch, keep) {
  const m = keep.length;
  /** @type {Record<string, DaCol>} */
  const cols = Object.create(null);
  for (const [k, src] of Object.entries(batch.cols)) {
    const dst = allocCol(src.dtype, m);
    const isFloat = dst.data instanceof Float64Array || dst.data instanceof Float32Array;
    for (let i = 0; i < m; i += 1) {
      const idx = keep[i];
      if (!isValidAt(src, idx)) {
        if (isFloat) /** @type {Float64Array | Float32Array} */ (dst.data)[i] = Number.NaN;
        else ensureValidityMask(dst, m)[i] = 0;
      } else {
        dst.data[i] = src.data[idx];
      }
    }
    cols[k] = dst;
  }
  return { rows: m, cols };
}

/**
 * Build a standalone `Frame` directly from planar columns (`kind: "cols"`) or 2D rows (`kind: "grid"`).
 * @param {ReadonlyArray<ArrayLike<number>>} colsOrRows
 * @param {{ kind?: "cols" | "grid", cols?: readonly string[], precision?: "f32" | "f64" }} [opts]
 * @returns {VisFrame}
 */
export function frameFromArrays(colsOrRows, opts = {}) {
  const kind = opts.kind ?? "cols";
  const A = colsOrRows.length;
  const B = A > 0 ? colsOrRows[0].length : 0;
  const useF32 = opts.precision === "f32";
  const origins = new Float64Array(kind === "cols" ? A : B);
  const data = useF32 ? new Float32Array(A * B) : new Float64Array(A * B);

  for (let i = 0; i < A; i += 1) {
    const row = colsOrRows[i];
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
