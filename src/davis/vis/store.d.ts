/** @param {unknown} v @returns {v is import("./gov.js").VisFrame} */
export declare function isVisFrame(v: unknown): v is import("./gov.js").VisFrame;
/**
 * Infer visual encoding strictly from a `VisFrame`'s rank and X-monotonicity.
 * @param {import("./gov.js").VisFrame} frame
 * @param {readonly string[] | undefined} [optLabels]
 * @returns {Exclude<import("./gov.js").VisMode, "auto">}
 */
export declare function infer(
  frame: import("./gov.js").VisFrame,
  optLabels?: readonly string[] | undefined,
): Exclude<import("./gov.js").VisMode, "auto">;
/** @param {number} min @param {number} max */
export declare function niceAxis(
  min: number,
  max: number,
): {
  lo: number;
  hi: number;
  step: number;
  ticks: number[];
};
/** @param {number} n */
export declare function fmtNum(n: number): string;
/**
 * Step-aware tick formatter so narrow zoomed bands never repeat identical labels.
 * @param {number} v @param {number} step
 */
export declare function fmtTick(v: number, step: number): string;
/**
 * @param {Float32Array} xs
 * @param {number} originX
 * @param {number} len
 * @param {number} targetX
 */
export declare function bisectNearest(
  xs: Float32Array,
  originX: number,
  len: number,
  targetX: number,
): number;
/**
 * Create a pure planar Float32Array store + hierarchical `bucketSpan` compactor for a chart.
 * @param {{
 *   id: number,
 *   getTier: () => import("./gov.js").VisTier,
 *   getMode: () => Exclude<import("./gov.js").VisMode, "auto">,
 *   setMode: (next: Exclude<import("./gov.js").VisMode, "auto">) => void,
 *   getLabels: () => readonly string[],
 *   setLabels: (next: readonly string[]) => void,
 *   isDead: () => boolean,
 *   onScrubClamp: () => void,
 * }} hooks
 */
export declare function createChartStore(hooks: {
  id: number;
  getTier: () => import("./gov.js").VisTier;
  getMode: () => Exclude<import("./gov.js").VisMode, "auto">;
  setMode: (next: Exclude<import("./gov.js").VisMode, "auto">) => void;
  getLabels: () => readonly string[];
  setLabels: (next: readonly string[]) => void;
  isDead: () => boolean;
  onScrubClamp: () => void;
}): {
  ingest: (frame: import("./gov.js").VisFrame) => void;
  clear: () => void;
  flushStage: () => void;
  compact: (targetMax?: number) => number;
  releaseQuota: () => void;
  isSelf: () => boolean;
  valAt: (/** @type {number} */ c: number, /** @type {number} */ i: number) => number;
  xs: () => Float32Array<ArrayBufferLike>;
  originX: () => number;
  dims: () => number;
  len: () => number;
  ingested: () => number;
  bounds: () => {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  };
  ols: () => {
    wCount: number;
    meanX: number;
    meanY: number;
    m2x: number;
    m2y: number;
    cxy: number;
  };
  grid: () => {
    rows: number;
    cols: number;
    data: Float32Array<ArrayBuffer>;
    origin: number;
  };
  points: () => number;
  bytes: () => number;
};
