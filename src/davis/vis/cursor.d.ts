import type { FloatPosition } from "../../lmn/hints.d.ts";

/** Options for `cursor()`. */
export interface CursorOptions {
  /** Offset in px for mouse/pen readouts (default `12`). */
  readonly offsetPx?: number;
  /** Vertical clearance in px above touch contact pad (default `52`). */
  readonly touchOffsetPx?: number;
  /** Minimum top headroom in px before touch suppresses downward flip (default `64`). */
  readonly touchHeadroomPx?: number;
}

/** Active cursor broadcast payload shared across linked charts. */
export interface CursorSample {
  readonly x: number | null;
  readonly clientX?: number;
  readonly clientY?: number;
  readonly pointerType?: string;
  readonly sourceId?: string;
}

/** Synchronized crosshair & mobile thumb-scrub clearance coordinator (`lmnop/davis/vis/cursor`). */
export interface VisCursor extends EventTarget {
  readonly name: string;
  x: number | null;
  readonly current: CursorSample;
  /** Broadcast a time-domain `x` position (or `null` on leave) to all subscribed charts. */
  move(sample: CursorSample): void;
  /** Clear the cursor across all subscribed charts. */
  clear(sourceId?: string): void;
  /** Subscribe to cursor updates; returns an unsubscribe function. */
  subscribe(
    fn: (sample: CursorSample) => void,
    opts?: { readonly signal?: AbortSignal },
  ): () => void;
  /** Compute touch-safe tooltip placement using this cursor's clearance settings. */
  place(input: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly bounds: { readonly width: number; readonly height: number };
    readonly pointerType?: string;
  }): FloatPosition;
  /** Apply `translate3d` positioning to a crosshair and optional tooltip element without layout reflow. */
  render(
    crosshairEl: HTMLElement | null,
    tooltipEl: HTMLElement | null,
    pos: {
      readonly xPx: number | null;
      readonly yPx?: number;
      readonly tooltipWidth?: number;
      readonly tooltipHeight?: number;
      readonly bounds?: { readonly width: number; readonly height: number };
      readonly pointerType?: string;
    },
  ): FloatPosition | null;
}

/** Create a synchronized crosshair bus with mobile thumb-scrub clearance (`lmnop/davis/vis/cursor`). */
export declare function cursor(name?: string, opts?: CursorOptions): VisCursor;
