import type { Frame } from "../davis.d.ts";

/** Supported TSDB timestamp unit hints for `ring()` and `align()`. */
export type TimeUnit = "auto" | "ms" | "s" | "us" | "ns" | "iso";

/** Options for `ring()`. */
export interface RingOptions {
  readonly timeUnit?: TimeUnit;
}

/** Monotonic zero-GC circular streaming buffer (`lmnop/davis/da/ring`). */
export interface DaRing {
  readonly capacity: number;
  readonly length: number;
  readonly cols: readonly string[];
  readonly health: "live" | "stale" | "gap";
  /** Append a timestamped sample row (coerces stringified numbers; ignores non-finite timestamps). */
  push(
    t: number | bigint | string,
    ...values: ReadonlyArray<number | string | null | undefined>
  ): void;
  /** Record an explicit `NaN` gap marker at timestamp `t`. */
  gap(t: number | bigint | string): void;
  /** Record a stale marker at timestamp `t` (inserts `NaN` break and sets `health = "stale"`). */
  stale(t: number | bigint | string): void;
  /** Materialize a zero-copy-style planar `Frame` (`Float64` origins + `Float32` deltas). */
  toFrame(): Frame;
  /** Reset all stored samples and re-anchor origins. */
  clear(): void;
}

/** Create a zero-DOM monotonic circular streaming buffer (`lmnop/davis/da/ring`). */
export declare function ring(
  capacity: number,
  cols?: readonly string[],
  opts?: RingOptions,
): DaRing;
