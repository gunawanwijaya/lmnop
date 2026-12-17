import type { GestureHandlers, GestureOptions } from "../lmn/gesture.d.ts";
import type { BindFn, ComputedSignal, OpSignalOptions, Stateful } from "../lmnop.d.ts";

/** Lifecycle phase for a pane and its scheduled jobs. */
export type ArPhase = "idle" | "loading" | "ready" | "error" | "killed";

/** Cardinal split direction relative to an anchor pane inside a tiled view. */
export type SplitDir = "left" | "right" | "up" | "down";

/** Magnetic drag-to-dock drop zone (`SplitDir` edge or `"center"` to swap). */
export type DropZone = SplitDir | "center";

/** Compact JSON-safe split tree node (`paneId` leaf or `[axis, ratio, a, b]` split). */
export type SerializedSplitNode =
  | string
  | ["x" | "y", number | string, SerializedSplitNode, SerializedSplitNode];

/** Versioned, JSON-serializable stage layout snapshot for persistence and history. */
export interface LayoutSnapshot {
  v: 1;
  view: string;
  trees: Record<string, SerializedSplitNode>;
  free?: Record<string, { x?: string; y?: string; w?: string; h?: string }>;
  minimized?: string[];
  zoomed?: string | null;
}

/** Result of mapping viewport coordinates to a tiled pane and magnetic drop zone. */
export interface HitTestResult {
  paneId: string;
  zone: DropZone;
  rect: { x: number; y: number; w: number; h: number };
}

/** Live viewport offset of `<lay-ar>` passed to custom `fit` modifier callbacks. */
export interface FitOrigin {
  readonly top: number;
  readonly left: number;
}

/** Pixel width/height delta returned by a custom `fit` modifier callback (e.g. `{ h: -24 }`). */
export interface FitDelta {
  readonly w?: number;
  readonly h?: number;
}

/** Container sizing strategy: parent-bounded `"contain"` (default) or dynamic `100dvh` `"viewport"` / modifier fn. */
export type FitMode = "contain" | "viewport" | ((origin: FitOrigin) => FitDelta | undefined);

/** Lean reactive job telemetry attached to a pane (`ctx.status`). */
export interface JobStatus {
  phase: ArPhase;
  busy: boolean;
  tick: number;
  retries: number;
  error: unknown;
}

/** View-relative placement, optional split docking, and per-view flags for a single pane. */
export interface PanePlacement {
  index?: number;
  /** Dock this pane by splitting an existing pane (`of`, or the previous tiled pane) in `SplitDir`. */
  split?: SplitDir;
  /** Target anchor pane ID to split when `split` is set (defaults to the root/previous tiled branch). */
  of?: string;
  /** Share `[0.1..0.9]` allocated to the **first** (`left`/`up`) branch of this split (defaults to `0.5`). */
  ratio?: number;
  /** Fixed CSS length (e.g. `"220px"` or `"16rem"`) locking this pane on resize. */
  size?: string;
  /** Minimum pixel size along the split axis before sash clamping stops (defaults to `120`). */
  min?: number;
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

/** Built-in icon names available via `lay.icon(name)`. */
export type LayIconName =
  | "dock"
  | "pin"
  | "zoom"
  | "unzoom"
  | "minimize"
  | "expand"
  | "swap"
  | "equalize"
  | "undo"
  | "redo"
  | "reset"
  | "copy";

/** Context passed to a pane `mount(ctx)` function. */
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
  readonly bind: BindFn;
  computed<TVal>(getter: () => TVal, options?: OpSignalOptions): ComputedSignal<TVal>;
  gesture(handlers: GestureHandlers, options?: GestureOptions): () => void;
  /** Dock `paneId` beside this pane (`left` | `right` | `up` | `down`) without remounting survivors. */
  split(dir: SplitDir, paneId: string, ratio?: number | string): void;
  /** Promote this pane into adjacent space in `dir` by rotating the nearest perpendicular split. */
  expand(dir: SplitDir): boolean;
  /** Swap this pane's position in the split tree with `otherId` without remounting. */
  swap(otherId: string): boolean;
  /** Toggle maximize/zoom for this pane. */
  zoom(): string | null;
  /** Pin this pane to a fixed CSS length (`"220px"` / `"16rem"`), toggle current size, or unpin with `null`. */
  pin(size?: string | null): boolean;
  /** Start a magnetic drag-to-dock session for this pane from a `pointerdown` event. */
  dock(startEv: PointerEvent): void;
  /** Move focus to the nearest adjacent tiled pane in `dir`. */
  focus(dir: SplitDir): string | null;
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
  /** Split `targetId` in `dir` (`left` | `right` | `up` | `down`) to dock `paneId` with draggable sash. */
  split(targetId: string, paneId: string, dir: SplitDir, ratio?: number | string): void;
  /** Promote `paneId` into adjacent space in `dir` by rotating the nearest perpendicular split. */
  expand(paneId: string, dir: SplitDir): boolean;
  /** Swap two panes' positions in the active split tree without remounting. */
  swap(a: string, b: string): boolean;
  /** Reset custom sash ratios, expansions, and swaps for the active view back to its declarative spec. */
  reset(): void;
  /** Equalize all split ratios in the active view to 0.5 without changing topology. */
  equalize(): void;
  /** Pin `paneId` to a fixed CSS length (`"220px"` / `"16rem"`), toggle current size, or unpin with `null`. */
  pin(paneId: string, size?: string | null): boolean;
  /** Start a magnetic drag-to-dock session for `paneId` from a `pointerdown` event. */
  dock(paneId: string, startEv: PointerEvent): void;
  /** Toggle zoom/maximize on `paneId` (or unzoom when omitted/matching). */
  zoom(paneId?: string | null): string | null;
  /** Focus the nearest adjacent tiled pane in `dir` from `fromId` or active element. */
  focus(dir: SplitDir, fromId?: string): string | null;
  /** Map viewport coordinates to a tiled pane and magnetic drop zone. */
  hitTest(clientX: number, clientY: number): HitTestResult | null;
  /** Export a versioned, JSON-safe layout snapshot. */
  serialize(): LayoutSnapshot;
  /** Validate, reconcile, and apply a serialized layout snapshot without remounting. */
  restore(snapshot: LayoutSnapshot): boolean;
  /** Undo the last structural layout mutation. */
  undo(): boolean;
  /** Redo the last undone structural layout mutation. */
  redo(): boolean;
  /** Re-solve flat-DOM tiled pane percentages & sash geometry (e.g. after minimize/free/tab toggle). */
  layout(): void;
  /** Attach a theme, keymap, or behavior plugin receiving `stage` and returning an optional teardown fn. */
  use(plugin: StagePlugin<TScope>): () => void;
  refresh(paneId: string, ...morePaneIds: string[]): Promise<void>;
  kill(paneId: string, reason: string | Error): void;
  inspect(): StageSnapshot;
  inspect(options: InspectOptions): Stateful<StageSnapshot>;
  dispose(): void;
  [Symbol.dispose](): void;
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

/** Sash interaction behavior configuration for tiled views. */
export interface SashOptions {
  /** Magnetic collinear snap distance in pixels (default `6`; `0` disables snapping). */
  readonly snap?: number;
  /** Reveal 3-dot sash grips on pointer motion: `false` disables, `number` sets idle hide ms (default `1400`). */
  readonly grips?: boolean | number;
  /** Mount coupled 2D T-junction and 4-way X-junction drag zones (default `true`). */
  readonly junctions?: boolean;
  /** Reset sash or coupled junction ratios on double-click (default `true`). */
  readonly resetOnDblClick?: boolean;
}

/** Composable stage extension/plugin (e.g. tiling keybindings, visual theme presets). */
export type StagePlugin<TScope extends Record<string, any> = any> = (
  stage: Stage<TScope>,
  // biome-ignore lint/suspicious/noConfusingVoidType: ergonomic plugin teardown optional return
) => void | (() => void);

/** Boot options passed as the 3rd argument to `lay(...)`. */
export interface StageOptions<TScope extends Record<string, any> = Record<string, any>> {
  /** Optional serialized layout snapshot to hydrate on boot. */
  layout?: LayoutSnapshot | null;
  view?: string;
  scope?: TScope;
  signal?: AbortSignal;
  lanes?: boolean;
  /** Sizing mode: `"contain"` (default 100% of parent) or `"viewport"` / `({ top, left }) => ({ w, h })` calc modifier. */
  fit?: FitMode;
  /** Wrap post-boot view switches in `document.startViewTransition()` when supported and motion is not reduced. */
  transitions?: boolean;
  /** Announce post-boot view switches and `stage.kill()` events via `lmn.announce()`. */
  announce?: boolean;
  /** Sash interaction behavior overrides (snap distance, motion grips, 2D junctions, dblclick reset). */
  sash?: SashOptions;
  /** Initial CSS custom properties (`--lay-*` tokens) applied onto the root `<lay-ar>` element. */
  tokens?: Readonly<Record<string, string>>;
  /** Stage plugins (themes, keybindings, telemetry bridges) installed on boot. */
  use?: ReadonlyArray<StagePlugin<TScope>>;
}

/** Synchronous spatial stage and viewport governor (`lmnop/lay`). */
export declare function lay<TScope extends Record<string, any> = Record<string, any>>(
  sources: StageSpec | ReadonlyArray<StageSpec>,
  wiring?: StageWiring<TScope>,
  options?: StageOptions<TScope>,
): Stage<TScope>;

/** Zero-DOM attention-aware job scheduler (`lmnop/ar`). */
export declare const ar: ArNamespace;

/** Built-in 16x16 stroke SVG icon strings for pane chrome and stage toolbars. */
export declare const LAY_ICONS: Readonly<
  Record<
    | "dock"
    | "pin"
    | "zoom"
    | "unzoom"
    | "minimize"
    | "expand"
    | "swap"
    | "equalize"
    | "undo"
    | "redo"
    | "reset"
    | "copy",
    string
  >
>;

export declare namespace lay {
  /** Return a cloned 16x16 stroke `<svg class="lay-icon">` built once via `lmn`. Pass `paths` to register or override an icon. */
  function icon(name: LayIconName | (string & {}), paths?: readonly string[]): SVGSVGElement;
}
