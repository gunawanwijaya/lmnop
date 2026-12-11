import type { BindFn, LmnFn, Stateful } from "../../src/lmnop.d.ts";

type WidenScalar<V> = V extends boolean
  ? boolean
  : V extends number
    ? number
    : V extends string
      ? string
      : V;

/** Lifecycle phase for a pane's async state relay (`ar`). */
export type ArPhase = "idle" | "loading" | "ready" | "error";

/** Reactive telemetry & health state attached to every pane (`ctx.status`). */
export interface PaneStatus {
  phase: ArPhase;
  inflight: boolean;
  tick: number;
  errors: number;
  latencyMs: number;
  updatedAt: number;
  error: unknown;
}

/** View-relative placement and custom per-view flags for a single pane. */
export interface ViewPaneOptions {
  index?: number;
  [key: string]: unknown;
}

/** Map of active panes in a view plus optional `$`-prefixed display token. */
export interface LayViewSpec {
  $display?: "grid" | "flex" | "block";
  [paneId: string]: ViewPaneOptions | "grid" | "flex" | "block" | undefined;
}

/** Pane definition inside `layar.{json,js}` mapping a widget source and seed state. */
export interface LayPaneSpec<TState extends Record<string, any> = Record<string, any>> {
  use?: string | LayarWidget<TState, any, any> | LaySpec;
  state?: TState;
}

/** Pure declarative `layar.{json,js}` manifest. */
export interface LaySpec {
  $schema?: string;
  views: Record<string, LayViewSpec>;
  panes: Record<string, LayPaneSpec>;
}

/** Screen-level shared scope context passed to `$scope` handlers and `ar.url()`. */
export interface ScopeContext<TScope extends Record<string, any> = Record<string, any>> {
  readonly scope: Stateful<TScope>;
  readonly bind: BindFn;
  readonly signal: AbortSignal;
}

/** Screen-level `$scope` initializer or synchronizer function. */
export type ScopeHandler<TScope extends Record<string, any> = Record<string, any>> = (
  ctx: ScopeContext<TScope>,
) => void;

/** Self-contained context injected into every widget and pane handler. */
export interface PaneContext<
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends ViewPaneOptions = ViewPaneOptions,
> {
  readonly id: string;
  readonly host: HTMLElement;
  readonly state: Stateful<TState>;
  readonly scope: Stateful<TScope>;
  readonly view: Stateful<TView>;
  readonly status: Stateful<PaneStatus>;
  readonly lmn: LmnFn;
  readonly bind: BindFn;
  readonly signal: AbortSignal;
  refresh(): Promise<void>;
  emit<T = unknown>(type: string, detail?: T): void;
  on<T = unknown>(type: string, handler: (detail: T) => void): void;
}

/** Universal contract for remote CDN widgets, inline micro-UI, or legacy wrappers. */
export type LayarWidget<
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends ViewPaneOptions = ViewPaneOptions,
> = (ctx: PaneContext<TState, TScope, TView>) => Element | undefined | (() => void);

/** Per-beat context passed to `ar(loader)` and `onError` with composite signal and attempt count. */
export interface ArRunContext<
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends ViewPaneOptions = ViewPaneOptions,
> extends PaneContext<TState, TScope, TView> {
  readonly attempt: number;
}

/** Async loader or streaming generator consumed by `ar(loader, options)`. */
export type ArLoader<
  TRaw,
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends ViewPaneOptions = ViewPaneOptions,
> = (ctx: ArRunContext<TState, TScope, TView>) => TRaw | Promise<TRaw> | AsyncIterable<TRaw>;

/**
 * Return value from `onError`:
 * - `false`: halt automatic retries (circuit-breaker) until `refresh()` or a dependency changes.
 * - `number` (> 0): override the next retry delay in ms (e.g. HTTP `Retry-After`).
 * - `void` / `undefined`: use standard `every` * exponential `backoff`.
 */
export type ArErrorDirective = undefined | false | number;

/** Heartbeat, timeout, debounce, backoff, jitter, reducer, and error recovery options for `ar`. */
export interface ArOptions<
  TRaw,
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends ViewPaneOptions = ViewPaneOptions,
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
  onError?: (error: unknown, ctx: ArRunContext<TState, TScope, TView>) => void | ArErrorDirective;
}

/** Handler function attached to a pane slot inside `lay(sources, wiring)`. */
export type PaneHandler<
  TState extends Record<string, any> = Record<string, any>,
  TScope extends Record<string, any> = Record<string, any>,
  TView extends ViewPaneOptions = ViewPaneOptions,
> = (ctx: PaneContext<TState, TScope, TView>) => void;

/** Options for `ar.url` two-way URLPattern and query synchronization. */
export interface ArUrlOptions {
  history?: "replace" | "push";
  url?: string | URL;
  passthrough?: boolean;
}

/** Inferred scope constraint produced by `ar.url(pattern, defaults)` for two-way sync. */
export type ArUrlScope<TDefaults extends Record<string, string | number | boolean>> = {
  [K in keyof TDefaults]?: WidenScalar<TDefaults[K]>;
} & Record<string, any>;

/** Zero-DOM async state relay, concurrency limiter, and URL synchronizer (`lmnop/ar`). */
export interface ArNamespace {
  <
    TRaw,
    TState extends Record<string, any> = Record<string, any>,
    TScope extends Record<string, any> = Record<string, any>,
    TView extends ViewPaneOptions = ViewPaneOptions,
  >(
    loader: ArLoader<TRaw, TState, TScope, TView>,
    options?: ArOptions<TRaw, TState, TScope, TView>,
  ): PaneHandler<TState, TScope, TView>;

  /** Two-way URLPattern + URLSearchParams synchronizer for shared `scope`. */
  url<TDefaults extends Record<string, string | number | boolean> = Record<string, never>>(
    pattern?: string,
    defaults?: TDefaults,
    options?: ArUrlOptions,
  ): ScopeHandler<ArUrlScope<TDefaults>>;

  /** Get or set the max concurrent in-flight `ar` beats across all panes (defaults to `Infinity`). */
  limit(max?: number): number;
}

/** Root `<lay-ar>` custom element returned synchronously by `lay(...)`. */
export interface LayElement<TScope extends Record<string, any> = Record<string, any>>
  extends HTMLElement {
  readonly scope: Stateful<TScope>;
  view: string;
  readonly ready: Promise<void>;
  refresh(paneId?: string): Promise<void>;
  swap(paneId: string, nextUse: string | LayarWidget<any, TScope, any> | LaySpec): Promise<void>;
  destroy(): void;
}

/** Screen-level wiring map passed as the 2nd argument to `lay(...)`. */
export interface LayWiring<TScope extends Record<string, any> = Record<string, any>> {
  $scope?: ScopeHandler<TScope> | ReadonlyArray<ScopeHandler<TScope>>;
  [paneId: string]:
    | PaneHandler<any, TScope, any>
    | ReadonlyArray<PaneHandler<any, TScope, any>>
    | ScopeHandler<TScope>
    | ReadonlyArray<ScopeHandler<TScope>>
    | undefined;
}

/** Boot options passed as the 3rd argument to `lay(...)`. */
export interface LayOptions<TScope extends Record<string, any> = Record<string, any>> {
  view?: string;
  scope?: TScope;
  signal?: AbortSignal;
  /** Optional URL normalizer / origin allowlist hook for remote specs and widgets. */
  resolve?: (url: string, kind: "spec" | "widget") => string;
}

/** Spatial stage builder (`lmnop/lay`). */
export declare function lay<TScope extends Record<string, any> = Record<string, any>>(
  sources: string | LaySpec | ReadonlyArray<string | LaySpec>,
  wiring?: LayWiring<TScope>,
  options?: LayOptions<TScope>,
): LayElement<TScope>;

/** Zero-DOM async state relay (`lmnop/ar`). */
export declare const ar: ArNamespace;
