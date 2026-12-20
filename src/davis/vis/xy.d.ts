/**
 * Resolve CSS custom property or fallback for theme-aware chart strokes/text.
 * @param {Element | null | undefined} target
 * @param {string} prop
 * @param {string} fallback
 */
export declare function resolveVisThemeColor(
  target: Element | null | undefined,
  prop: string,
  fallback: string,
): string;
/**
 * Compute active viewport window, visible slice, and Y axis scale for XY & candle modes.
 * @param {{
 *   mode: string,
 *   len: number,
 *   dims?: number,
 *   minX: number,
 *   maxX: number,
 *   minY: number,
 *   maxY: number,
 *   baseWindowX: number | null,
 *   zoomSpanX: number | null,
 *   followLive: boolean,
 *   pinnedLoX: number,
 *   customDomainX?: readonly [number, number] | null,
 *   customDomainY?: readonly [number, number] | null,
 *   valAt: (c: number, i: number) => number,
 *   xs: () => Float32Array,
 *   originX: () => number,
 * }} p
 */
export declare function computeXyViewport(p: {
  mode: string;
  len: number;
  dims?: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  baseWindowX: number | null;
  zoomSpanX: number | null;
  followLive: boolean;
  pinnedLoX: number;
  customDomainX?: readonly [number, number] | null;
  customDomainY?: readonly [number, number] | null;
  valAt: (c: number, i: number) => number;
  xs: () => Float32Array;
  originX: () => number;
}): {
  loX: number;
  hiX: number;
  yb: {
    lo: number;
    hi: number;
    step: number;
    ticks: number[];
  };
  visStart: number;
  visEnd: number;
  windowed: boolean;
  nextPinnedLoX: number;
};
/** @param {any} g @returns {Element[]} */
export declare function buildXySvg(g: any): Element[];
/** @param {CanvasRenderingContext2D} c @param {any} g */
export declare function paintXyCanvas(c: CanvasRenderingContext2D, g: any): void;
export declare function buildLineSvg(g: any, accent: string): Element[];
export declare function paintLineCanvas(
  c: CanvasRenderingContext2D,
  g: any,
  accent: string,
  stride: number,
): void;
export declare function buildAreaSvg(g: any, accent: string): Element[];
export declare function paintAreaCanvas(
  c: CanvasRenderingContext2D,
  g: any,
  accent: string,
  stride: number,
): void;
