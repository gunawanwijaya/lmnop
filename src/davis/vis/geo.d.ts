/**
 * Validate `opts.projection` strictly for `vis.geo()`.
 * @param {unknown} projection
 * @returns {import("../davis.d.ts").GeoProjection}
 */
export declare function assertGeoProjection(
  projection: unknown,
): import("../davis.d.ts").GeoProjection;
/**
 * Project `(lon, lat)` into degree-scaled 2D plane coordinates.
 * @param {number} lon
 * @param {number} lat
 * @param {import("../davis.d.ts").GeoProjection} projection
 * @returns {readonly [number, number]}
 */
export declare function projectGeo(
  lon: number,
  lat: number,
  projection: import("../davis.d.ts").GeoProjection,
): readonly [number, number];
/**
 * Compute projected 2D bounding box + value range from a `geo` or `cols` (`D >= 2`) `Frame`.
 * Pads degenerate single-point bounds so aspect-locked transforms never divide by zero.
 * @param {import("./gov.js").VisFrame} frame
 * @param {import("../davis.d.ts").GeoProjection} projection
 */
export declare function computeGeoBounds(
  frame: import("./gov.js").VisFrame,
  projection: import("../davis.d.ts").GeoProjection,
): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minV: number;
  maxV: number;
};
export type GeoHitTarget = {
  kind: number;
  featId: number;
  val: number;
  label: string;
  path?: Path2D;
  shiftX?: number;
  px?: number;
  py?: number;
  lon?: number;
  lat?: number;
};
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
 * @param {import("./gov.js").VisFrame} frame
 * @param {{
 *   projection: import("../davis.d.ts").GeoProjection,
 *   width: number,
 *   height: number,
 *   pad?: number,
 *   domainX?: readonly [number, number] | null,
 *   domainY?: readonly [number, number] | null,
 *   hoverFeatId?: number,
 *   underlay?: (ctx: CanvasRenderingContext2D, view: import("../davis.d.ts").GeoUnderlayView) => void,
 *   requestPaint?: () => void,
 * }} opts
 * @returns {{ targets: GeoHitTarget[], domainX: readonly [number, number], domainY: readonly [number, number], scale: number, offX: number, offY: number }}
 */
export declare function renderGeoCanvas(
  ctx: CanvasRenderingContext2D,
  frame: import("./gov.js").VisFrame,
  opts: {
    projection: import("../davis.d.ts").GeoProjection;
    width: number;
    height: number;
    pad?: number;
    domainX?: readonly [number, number] | null;
    domainY?: readonly [number, number] | null;
    hoverFeatId?: number;
    underlay?: (
      ctx: CanvasRenderingContext2D,
      view: import("../davis.d.ts").GeoUnderlayView,
    ) => void;
    requestPaint?: () => void;
  },
): {
  targets: GeoHitTarget[];
  domainX: readonly [number, number];
  domainY: readonly [number, number];
  scale: number;
  offX: number;
  offY: number;
};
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
export declare function hitTestGeo(
  ctx: CanvasRenderingContext2D,
  targets: readonly GeoHitTarget[],
  localX: number,
  localY: number,
  hitRadius?: number,
): GeoHitTarget | null;
