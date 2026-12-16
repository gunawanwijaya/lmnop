/** Global adaptive load-shedding pressure tier (`0` nominal -> `3` critical). */
export type PressureLevel = 0 | 1 | 2 | 3;

/** Execution priority lane for `frame()` / `mutate()` callbacks. */
export type FramePriority = "high" | "normal" | "low";

/** Scheduling options for `frame()`, `measure()`, and `mutate()`. */
export interface FrameOptions {
  readonly priority?: FramePriority;
  readonly signal?: AbortSignal;
}

/** Reactive viewport and tab visibility snapshot passed to `watch()` listeners. */
export interface WatchState {
  readonly visible: boolean;
  readonly tabVisible: boolean;
  readonly active: boolean;
}

/** Lifecycle options for `watch()`. */
export interface WatchOptions {
  readonly signal?: AbortSignal;
}

/** Point-in-time frame budget, visibility, and pressure telemetry returned by `inspect()`. */
export interface LoopSnapshot {
  readonly pressure: PressureLevel;
  readonly tabVisible: boolean;
  readonly frameLastMs: number;
  readonly frameP95Ms: number;
  readonly frameDeferred: number;
  readonly watchedElements: number;
}

/** Shared frame-budget scheduler, load-shedding pressure, and visibility coordinator (`lmnop/op/scheduler`). */
export interface SchedulerNamespace {
  measure(task: () => void, opts?: FrameOptions): () => void;
  mutate(task: (budgetLeftMs: number) => void, opts?: FrameOptions): () => void;
  frame(task: (budgetLeftMs: number) => void, opts?: FrameOptions): () => void;
  pressure(level?: PressureLevel): PressureLevel;
  watch(el: Element, onChange: (state: WatchState) => void, opts?: WatchOptions): () => void;
  flush(clockFn?: () => number): void;
  inspect(): LoopSnapshot;
}

export declare const scheduler: SchedulerNamespace;
export declare function measure(task: () => void, opts?: FrameOptions): () => void;
export declare function mutate(
  task: (budgetLeftMs: number) => void,
  opts?: FrameOptions,
): () => void;
export declare function frame(
  task: (budgetLeftMs: number) => void,
  opts?: FrameOptions,
): () => void;
export declare function pressure(level?: PressureLevel): PressureLevel;
export declare function watch(
  el: Element,
  onChange: (state: WatchState) => void,
  opts?: WatchOptions,
): () => void;
export declare function flush(clockFn?: () => number): void;
export declare function inspect(): LoopSnapshot;
