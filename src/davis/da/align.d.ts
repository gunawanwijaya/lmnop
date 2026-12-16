import type { Frame } from "../davis.d.ts";
import type { TimeUnit } from "./ring.d.ts";

/** Single unaligned series input for `align()`. */
export interface AlignSeries {
  readonly name: string;
  readonly t: ArrayLike<number | bigint | string>;
  readonly y: ArrayLike<number | string | null | undefined>;
}

/** Options for `align()`. */
export interface AlignOptions {
  /** Missing-timestamp fill policy: `"nan"` (default) or `"prev"` (last-observation-carried-forward). */
  readonly fill?: "nan" | "prev";
  readonly timeUnit?: TimeUnit;
}

/** O(N) k-way multi-series timestamp join returning a planar `Frame` (`lmnop/davis/da/align`). */
export declare function align(series: readonly AlignSeries[], opts?: AlignOptions): Frame;
