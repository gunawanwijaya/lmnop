/** Output of `decimate()`: M4-reduced coordinates with preserved spikes and `NaN` gap breaks. */
export interface DecimatedSeries {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly length: number;
}

/** O(N) M4 pixel bucketer bounding output to `<= 4 * width` vertices while preserving min/max spikes and `NaN` gaps (`lmnop/davis/da/decimate`). */
export declare function decimate(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  pixelWidth: number,
): DecimatedSeries;
