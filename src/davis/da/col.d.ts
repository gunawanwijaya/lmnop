export declare const FRAME_TAG: unique symbol;
export declare const QUOTA_TAG: unique symbol;
export declare const OPEN_TAG: unique symbol;
export declare const UNSAFE_KEYS: Set<string>;
export declare const MAX_I32 = 2147483647;
export declare const Q_DA_PLANS_ACTIVE = 0;
export declare const Q_DA_CHUNKS_INFLIGHT = 1;
export declare const Q_DA_POINTS_INFLIGHT = 2;
export declare const Q_VIS_CHARTS_MOUNTED = 3;
export declare const Q_VIS_CHARTS_INTERACTIVE = 4;
export declare const Q_VIS_POINTS_RETAINED = 5;
export declare const Q_GOV_COMPACTIONS = 6;
export declare const Q_GOV_STALLS = 7;
export declare const Q_MAX_TOTAL_POINTS = 8;
export declare const Q_MAX_INTERACTIVE_CHARTS = 9;
export declare const Q_MAX_INTERACTIVE_POINTS = 10;
export declare const Q_MAX_DA_INFLIGHT = 11;
export declare const POW10_BIG: bigint[];
export declare const POW10_NUM: number[];
export type DaCol = {
  dtype: string;
  scale: number;
  data: Float64Array | Float32Array | BigInt64Array | Int32Array | Uint8Array | Array<any>;
  valid: Uint8Array | null;
};
export type DaBatch = {
  rows: number;
  cols: Record<string, DaCol>;
};
export type VisFrame = {
  readonly [FRAME_TAG]: true;
  readonly kind: "cols" | "grid" | "geo";
  readonly shape: readonly [number, number];
  readonly data: Float32Array | Float64Array;
  readonly origins: Float64Array;
  readonly cols: readonly string[];
  readonly labels?: readonly string[];
  readonly release: () => void;
};
export type QuotaLedger = {
  atomics: Int32Array;
  sharedMemory: boolean;
  wake?: Set<() => void>;
};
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
export declare function clampI32(n: number): number;
/** @returns {QuotaLedger} */
export declare function ensureQuotaLedger(): QuotaLedger;
/** Wake any same-realm producers stalled on quota headroom. */
export declare function notifyQuotaWake(): void;
/** @param {string | undefined} raw */
export declare function parseDType(raw?: string | undefined): {
  dtype: string;
  kind: string;
  scale: number;
};
/**
 * Parse a decimal string, number, or bigint into an exact scaled `BigInt` (`v * 10^scale`).
 * @param {unknown} raw
 * @param {number} scale
 * @returns {bigint | null}
 */
export declare function toFixedBigInt(raw: unknown, scale: number): bigint | null;
/**
 * Format a scaled `BigInt` as an exact fixed-decimal string (zero IEEE-754 drift).
 * @param {bigint} val
 * @param {number} scale
 */
export declare function formatFixed(val: bigint, scale: number): string;
/**
 * @param {string} dtypeSpec
 * @param {number} rows
 * @returns {DaCol}
 */
export declare function allocCol(dtypeSpec: string, rows: number): DaCol;
/**
 * First-class `NaN` validity check: `false` on validity-mask `0` or float `NaN`.
 * @param {DaCol} col
 * @param {number} idx
 */
export declare function isValidAt(col: DaCol, idx: number): boolean;
/** @param {DaCol} col @param {number} rows */
export declare function ensureValidityMask(col: DaCol, rows: number): Uint8Array<ArrayBufferLike>;
/** @param {DaCol} col @param {number} idx @returns {number} */
export declare function readAsNumber(col: DaCol, idx: number): number;
/** @param {unknown} v @returns {v is DaBatch} */
export declare function isDaBatch(v: unknown): v is DaBatch;
/**
 * Build a typed `DaBatch` from an array of plain row objects.
 * @param {ReadonlyArray<Record<string, unknown>>} rows
 * @param {Record<string, string> | undefined} [schemaHint]
 * @returns {DaBatch}
 */
export declare function rowsToBatch(
  rows: ReadonlyArray<Record<string, unknown>>,
  schemaHint?: Record<string, string> | undefined,
): DaBatch;
/**
 * Convert up to `limit` rows of a `DaBatch` into plain JSON-safe inspection objects.
 * @param {DaBatch} batch
 * @param {number} [limit]
 */
export declare function batchToRows(batch: DaBatch, limit?: number): Record<string, unknown>[];
/**
 * Filter rows of a `DaBatch` by index list into a compact `DaBatch`.
 * @param {DaBatch} batch
 * @param {ArrayLike<number>} keep
 * @returns {DaBatch}
 */
export declare function gatherRows(batch: DaBatch, keep: ArrayLike<number>): DaBatch;
/**
 * Build a standalone `Frame` directly from planar columns (`kind: "cols"`) or 2D rows (`kind: "grid"`).
 * @param {ReadonlyArray<ArrayLike<number>>} colsOrRows
 * @param {{ kind?: "cols" | "grid", cols?: readonly string[], precision?: "f32" | "f64" }} [opts]
 * @returns {VisFrame}
 */
export declare function frameFromArrays(
  colsOrRows: ReadonlyArray<ArrayLike<number>>,
  opts?: {
    kind?: "cols" | "grid";
    cols?: readonly string[];
    precision?: "f32" | "f64";
  },
): VisFrame;
/**
 * Unpack GeoJSON (`FeatureCollection`, `Feature`, `GeometryCollection`, `Point`, `LineString`, `Polygon`, etc.)
 * into a planar origin-anchored `Frame` (`kind: "geo"`, shape `[5, N]` = `[lon, lat, value, geomKind, featId]`).
 * `geomKind`: `1` = Point, `2` = LineString, `3` = Polygon; `NaN` rows delimit rings and multi-geometries.
 * @param {any} geojson
 * @param {import("../davis.d.ts").GeoOptions} [opts]
 * @returns {VisFrame}
 */
export declare function frameFromGeoJson(
  geojson: any,
  opts?: import("../davis.d.ts").GeoOptions,
): VisFrame;
