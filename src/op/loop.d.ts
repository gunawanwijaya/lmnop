/** Global adaptive load-shedding pressure tier (`0` nominal -> `3` critical). */
export type PressureLevel = 0 | 1 | 2 | 3;

/** Execution priority lane for `loop.frame()` callbacks. */
export type FramePriority = "high" | "normal" | "low";

/** Scheduling options for `loop.frame()`. */
export interface FrameOptions {
  readonly priority?: FramePriority;
  readonly signal?: AbortSignal;
}

/** Reactive viewport and tab visibility snapshot passed to `loop.watch()` listeners. */
export interface WatchState {
  readonly visible: boolean;
  readonly tabVisible: boolean;
  readonly active: boolean;
}

/** Lifecycle options for `loop.watch()`. */
export interface WatchOptions {
  readonly signal?: AbortSignal;
}

/** Point-in-time frame budget, visibility, and pressure telemetry returned by `loop.inspect()`. */
export interface LoopSnapshot {
  readonly pressure: PressureLevel;
  readonly tabVisible: boolean;
  readonly frameLastMs: number;
  readonly frameP95Ms: number;
  readonly frameDeferred: number;
  readonly watchedElements: number;
}

/** Shared frame-budget scheduler, load-shedding pressure, and visibility coordinator (`lmnop/loop`). */
export interface LoopNamespace {
  /** Schedule an on-demand, frame-budgeted `requestAnimationFrame` callback with priority and abort support. */
  frame(task: (budgetLeftMs: number) => void, opts?: FrameOptions): () => void;
  /** Get or set the global adaptive load-shedding pressure tier (`0..3`). */
  pressure(level?: PressureLevel): PressureLevel;
  /** Observe element intersection and document visibility. */
  watch(el: Element, onChange: (state: WatchState) => void, opts?: WatchOptions): () => void;
  /** Return a JSON-safe snapshot of frame timing, pressure, and watched-element telemetry. */
  inspect(): LoopSnapshot;
}

/** Frame-budget scheduler, pressure coordinator, and visibility watcher (`lmnop/loop`). */
export declare const loop: LoopNamespace;

/** Schedule an on-demand, frame-budgeted `requestAnimationFrame` callback with priority and abort support. */
export declare function frame(
  task: (budgetLeftMs: number) => void,
  opts?: FrameOptions,
): () => void;
/** Get or set the global adaptive load-shedding pressure tier (`0..3`). */
export declare function pressure(level?: PressureLevel): PressureLevel;
/** Observe element intersection and document visibility. */
export declare function watch(
  el: Element,
  onChange: (state: WatchState) => void,
  opts?: WatchOptions,
): () => void;
/** Return a JSON-safe snapshot of frame timing, pressure, and watched-element telemetry. */
export declare function inspect(): LoopSnapshot;
