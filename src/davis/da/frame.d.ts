import type { GeoOptions } from "../davis.d.ts";

import { FRAME_TAG } from "../davis.d.ts";

export { FRAME_TAG };

export type TimeUnit = "auto" | "ms" | "s" | "us" | "ns" | "iso";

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

export declare function createTimeNormalizer(unit?: TimeUnit): {
  toMs(raw: unknown): number;
  reset(): void;
};

export declare function frameFromArrays(
  colsOrRows: ReadonlyArray<ArrayLike<number>>,
  opts?: {
    kind?: "cols" | "grid";
    cols?: readonly string[];
    precision?: "f32" | "f64";
  },
): VisFrame;

export declare function frameFromGeoJson(geojson: any, opts?: GeoOptions): VisFrame;

export declare const frame: typeof frameFromArrays;
export declare const geo: typeof frameFromGeoJson;
