import type { GestureHandlers, GestureOptions } from "../../src/a11y.d.ts";
import type {
  BindFn,
  ComputedSignal,
  LmnFn,
  OpSignalOptions,
  Stateful,
} from "../../src/lmnop.d.ts";

/** Lifecycle phase for a pane and its scheduled jobs. */
export type ArPhase = "idle" | "loading" | "ready" | "error" | "killed";

/** Lean reactive job telemetry attached to a pane (`ctx.status`). */
export interface JobStatus {
  phase: ArPhase;
  busy: boolean;
  tick: number;
  retries: number;
  error: unknown;
}

/** View-relative placement and per-view flags for a single pane. */
export interface PanePlacement {
  index?: number;
  [key: string]: unknown;
}

/** Map of active panes and their placements inside a single view. */
export interface ViewSpec {
  [paneId: string]: PanePlacement | undefined;
}

/** Pane definition inside a `StageSpec` mapping an inline mount/nested stage and seed state. */
export interface PaneSpec<TState extends Record<string, any> = any> {
  mount?: PaneMount<TState, any, any> | StageSpec;
  state?: TState;
}

/** Pure synchronous declarative topology (`views` x `panes`). */
export interface StageSpec {
  $schema?: string;
  views: Record<string, ViewSpec>;
  panes: Record<string, PaneSpec<any>>;
}

/** Screen-level shared scope context passed to `$scope` tasks. */
export interface ScopeContext<TScope extends Record<string, any> = Record<string, any>> {
  readonly scope: Stateful<TScope>;
  readonly bind: BindFn;
  computed<TVal>(getter: () => TVal, options?: OpSignalOptions): ComputedSignal<TVal>;
  readonly signal: AbortSignal;
}

/** Screen-level `$scope` initializer or synchronizer task. */
export type ScopeTask<TScope extends Record<string, any> = Record<string, any>> = (
  ctx: ScopeContext<TScope>,
) => void;

/** Self-contained context injected into every pane mount and task. */
export interface PaneContext<
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends PanePlacement = PanePlacement,
> {
  readonly id: string;
  readonly host: HTMLElement;
  readonly state: Stateful<TState>;
  readonly scope: Stateful<TScope>;
  readonly view: Stateful<TView>;
  readonly status: Stateful<JobStatus>;
  readonly visible: boolean;
  readonly lmn: LmnFn;
  readonly bind: BindFn;
  computed<TVal>(getter: () => TVal, options?: OpSignalOptions): ComputedSignal<TVal>;
  gesture(handlers: GestureHandlers, options?: GestureOptions): () => void;
  readonly signal: AbortSignal;
  refresh(): Promise<void>;
}

/** Synchronous UI mount contract returning an Element, cleanup callback, or void. */
export type PaneMount<
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends PanePlacement = PanePlacement,
> = (ctx: PaneContext<TState, TScope, TView>) => Element | undefined | (() => void);

/** Task function attached to a pane slot inside `lay(sources, wiring)`. */
export type PaneTask<
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends PanePlacement = PanePlacement,
> = (ctx: PaneContext<TState, TScope, TView>) => void;

/** Per-beat context passed to `ar(job)` and `onError` with composite signal and attempt count. */
export interface JobContext<
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends PanePlacement = PanePlacement,
> extends PaneContext<TState, TScope, TView> {
  readonly attempt: number;
}

/** Sync/async task or streaming AsyncIterable consumed by `ar(job, options)`. */
export type JobFn<
  TRaw,
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends PanePlacement = PanePlacement,
> = (ctx: JobContext<TState, TScope, TView>) => TRaw | Promise<TRaw> | AsyncIterable<TRaw>;

/** Error recovery directive: `false` halts retries, `number > 0` sets retry delay ms, `undefined` uses backoff. */
export type JobErrorDirective = undefined | false | number;

/** Cadence, timeout, debounce, backoff, jitter, reducer, and error options for `ar`. */
export interface JobOptions<
  TRaw,
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends PanePlacement = PanePlacement,
> {
  every?: number | false | ((ctx: PaneContext<TState, TScope, TView>) => number | false);
  timeout?: number;
  debounce?: number;
  backoff?: number;
  jitter?: number;
  immediate?: boolean;
  background?: boolean;
  reduce?: (state: Stateful<TState>, raw: TRaw, ctx: PaneContext<TState, TScope, TView>) => void;
  // biome-ignore lint/suspicious/noConfusingVoidType: ergonomic callback return without explicit return
  onError?: (error: unknown, ctx: JobContext<TState, TScope, TView>) => void | JobErrorDirective;
}

/** Point-in-time concurrency pool telemetry returned by `ar.inspect()`. */
export interface ArPoolSnapshot {
  readonly limit: number;
  readonly active: number;
  readonly queued: number;
}

/** Zero-DOM attention-aware job scheduler and concurrency pool (`lmnop/ar`). */
export interface ArNamespace {
  <
    TRaw,
    TState extends Record<string, any> = Record<string, any>,
    TScope extends Record<string, any> = Record<string, any>,
    TView extends PanePlacement = PanePlacement,
  >(
    job: JobFn<TRaw, TState, TScope, TView>,
    options?: JobOptions<TRaw, TState, TScope, TView>,
  ): PaneTask<TState, TScope, TView>;

  /** Get or set the max concurrent in-flight `ar` beats across all panes (defaults to `Infinity`). */
  limit(max?: number): number;

  /** Return a lightweight point-in-time snapshot of the `ar` concurrency pool. */
  inspect(): ArPoolSnapshot;
}

/** Sampling options for reactive `stage.inspect(options)` telemetry. */
export interface InspectOptions {
  every?: number;
  maxTicks?: number;
  signal?: AbortSignal;
}

/** Point-in-time per-pane process row inside `StageSnapshot`. */
export interface PaneSnapshot {
  readonly id: string;
  readonly phase: ArPhase;
  readonly visible: boolean;
  readonly killed: boolean;
  readonly killReason: string | null;
  readonly animations: { readonly total: number; readonly paused: number };
  readonly engines: Readonly<Record<string, unknown>>;
}

/** Point-in-time task-manager snapshot returned by `stage.inspect()`. */
export interface StageSnapshot {
  readonly view: string;
  readonly views: readonly string[];
  readonly counts: {
    readonly total: number;
    readonly mounted: number;
    readonly visible: number;
    readonly hibernated: number;
    readonly killed: number;
  };
  readonly observers: {
    readonly resize: boolean;
    readonly intersection: boolean;
  };
  readonly pressure: 0 | 1 | 2 | 3;
  readonly panes: readonly PaneSnapshot[];
}

/** Root `<lay-ar>` custom element returned synchronously by `lay(...)`. */
export interface Stage<TScope extends Record<string, any> = Record<string, any>>
  extends HTMLElement {
  readonly scope: Stateful<TScope>;
  view: string;
  morph(nextSources: StageSpec | ReadonlyArray<StageSpec>): void;
  refresh(paneId: string, ...morePaneIds: string[]): Promise<void>;
  kill(paneId: string, reason: string | Error): void;
  inspect(): StageSnapshot;
  inspect(options: InspectOptions): Stateful<StageSnapshot>;
  destroy(): void;
}

/** Screen-level wiring map passed as the 2nd argument to `lay(...)`. */
export interface StageWiring<TScope extends Record<string, any> = Record<string, any>> {
  $scope?: ScopeTask<TScope> | ReadonlyArray<ScopeTask<TScope>>;
  [paneId: string]:
    | PaneTask<any, TScope, any>
    | ReadonlyArray<PaneTask<any, TScope, any>>
    | ScopeTask<TScope>
    | ReadonlyArray<ScopeTask<TScope>>
    | undefined;
}

/** Boot options passed as the 3rd argument to `lay(...)`. */
export interface StageOptions<TScope extends Record<string, any> = Record<string, any>> {
  view?: string;
  scope?: TScope;
  signal?: AbortSignal;
  lanes?: boolean;
  /** Wrap post-boot view switches in `document.startViewTransition()` when supported and motion is not reduced. */
  transitions?: boolean;
  /** Announce post-boot view switches and `stage.kill()` events via `a11y.announce()`. */
  announce?: boolean;
}

/** Synchronous spatial stage and viewport governor (`lmnop/lay`). */
export declare function lay<TScope extends Record<string, any> = Record<string, any>>(
  sources: StageSpec | ReadonlyArray<StageSpec>,
  wiring?: StageWiring<TScope>,
  options?: StageOptions<TScope>,
): Stage<TScope>;

/** Zero-DOM attention-aware job scheduler (`lmnop/ar`). */
export declare const ar: ArNamespace;
