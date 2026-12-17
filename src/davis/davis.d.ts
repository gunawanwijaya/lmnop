/** Supported columnar data types for `da` schemas and casts. */
export type ColType = "f64" | "f32" | `fixed:${number}` | "i32" | "bool" | "utf8" | "dict";

/** Prefix operator call tuple inside an `Expr` AST. */
export interface ExprCall extends ReadonlyArray<string | Expr> {
  readonly 0: string;
}

/** Declarative expression AST for `filter` predicates and `assign` column formulas. */
export type Expr =
  | `$${string}`
  | { readonly $param: string }
  | { readonly $lit: string | number | boolean | null; readonly dtype?: ColType }
  | number
  | boolean
  | null
  | ExprCall;

/** Union of all supported streaming DAG node definitions inside a `PlanSpec`. */
export type PlanNode =
  | {
      readonly op: "source";
      readonly bind: string;
      readonly schema?: Readonly<Record<string, ColType>>;
    }
  | {
      readonly op: "via";
      readonly from: string;
      readonly ext: string;
      readonly params?: Readonly<Record<string, unknown>>;
      readonly schema?: Readonly<Record<string, ColType>>;
    }
  | { readonly op: "filter"; readonly from: string; readonly where: Expr }
  | { readonly op: "select"; readonly from: string; readonly cols: ReadonlyArray<string> }
  | {
      readonly op: "assign";
      readonly from: string;
      readonly cols: Readonly<Record<string, Expr>>;
    }
  | { readonly op: "dropNulls"; readonly from: string; readonly cols?: ReadonlyArray<string> }
  | {
      readonly op: "fillNull";
      readonly from: string;
      readonly strategy: "zero" | "forward" | "mean" | Readonly<Record<string, unknown>>;
    }
  | {
      readonly op: "window";
      readonly from: string;
      readonly size: number;
      readonly step?: number;
      readonly cols: Readonly<
        Record<string, readonly [agg: "mean" | "min" | "max" | "sum" | "std", col: `$${string}`]>
      >;
    }
  | {
      readonly op: "groupBy";
      readonly from: string;
      readonly keys: ReadonlyArray<string>;
      readonly ordered?: boolean;
      readonly maxGroups?: number;
      readonly aggs: Readonly<
        Record<
          string,
          readonly [
            agg: "sum" | "mean" | "min" | "max" | "std" | "count" | "quantile",
            col: `$${string}`,
            arg?: number,
          ]
        >
      >;
    }
  | {
      readonly op: "sortBy";
      readonly from: string;
      readonly col: string;
      readonly dir?: "asc" | "desc";
    }
  | {
      readonly op: "join";
      readonly from: string;
      readonly right: string;
      readonly on: string | readonly [string, string];
      readonly how?: "inner" | "left";
      readonly select?: ReadonlyArray<string>;
    }
  | {
      readonly op: "mux" | "concat";
      readonly from: ReadonlyArray<string>;
    }
  | {
      readonly op: "pack";
      readonly from: string;
      readonly kind?: "cols" | "grid";
      readonly cols: ReadonlyArray<string>;
      readonly precision?: "f32" | "f64";
    };

/** Declarative JSON-serializable `da` streaming pipeline manifest. */
export interface PlanSpec {
  readonly $schema?: string;
  readonly version: 1;
  readonly params?: Readonly<Record<string, number | string | boolean | null>>;
  readonly nodes: Readonly<Record<string, PlanNode>>;
  readonly outputs: Readonly<Record<string, string>>;
}

/** Runtime source streams, parameter overrides, and custom `via` adapters for `da()`. */
export interface PlanBindings {
  readonly sources: Readonly<Record<string, unknown>>;
  readonly params?: Readonly<Record<string, number | string | boolean | null>>;
  readonly exts?: Readonly<Record<string, (...args: never[]) => unknown>>;
}

/** Single structured validation diagnostic emitted by `da.validate()`. */
export interface Diagnostic {
  readonly severity: "error" | "warning" | "hint";
  readonly stage: "syntax" | "schema" | "dag" | "typecheck" | "binding";
  readonly pointer: string;
  readonly nodeId?: string;
  readonly message: string;
  readonly span?: {
    readonly offset: number;
    readonly length: number;
    readonly line: number;
    readonly column: number;
  };
}

/** Result of `da.validate()` containing topological execution order, fan-out counts, and diagnostics. */
export interface PlanReport {
  readonly ok: boolean;
  readonly order: ReadonlyArray<string>;
  readonly fanOut: Readonly<Record<string, number>>;
  readonly spec: PlanSpec | null;
  readonly diagnostics: ReadonlyArray<Diagnostic>;
}

/** Chainable awaitable query returned by `peek()`, `collect()`, and `all()`. */
export interface PlanQuery<R> extends PromiseLike<R> {
  with(options: Record<string, unknown>): PlanQuery<R>;
}

/** JSON-safe telemetry snapshot returned by `da.inspect()`. */
export interface DaSnapshot {
  readonly activePlans: number;
  readonly inflightChunks: number;
  readonly inflightPoints: number;
  readonly retainedPoints: number;
  readonly livePoints: number;
  readonly compactions: number;
  readonly stalls: number;
  readonly maxTotalPoints: number;
  readonly maxInflightPoints: number;
  readonly sharedMemory: boolean;
}

/** Per-plan execution counters returned by `plan.inspect()`. */
export interface PlanSnapshot {
  readonly activeRuns: number;
  readonly emittedBatches: number;
  readonly emittedRows: number;
  readonly emittedFrames: number;
}

/** Options for unpacking GeoJSON into a planar `Frame` via `da.geo()`. */
export interface GeoOptions {
  readonly prop?: string;
  readonly labelProp?: string;
  readonly precision?: "f32" | "f64";
}

/** Compiled streaming plan handle returned by `da()` for consuming outputs. */
export interface Plan {
  readonly spec: PlanSpec;
  readonly report: PlanReport;
  stream(
    outputName: string,
    streamOpts?: { signal?: AbortSignal; batchRows?: number },
  ): AsyncIterable<Frame> & {
    [OPEN_TAG](signal: AbortSignal): AsyncIterable<Frame>;
  };
  peek(outputName: string, rows?: number): PlanQuery<ReadonlyArray<Record<string, unknown>>>;
  collect(
    outputName: string,
    collectOpts?: { maxRows?: number },
  ): PlanQuery<ReadonlyArray<Record<string, unknown>>>;
  all(
    outputNames?: ReadonlyArray<string>,
    allOpts?: { maxRows?: number },
  ): PlanQuery<Readonly<Record<string, ReadonlyArray<Record<string, unknown>>>>>;
  inspect(): PlanSnapshot;
}

/** Brand symbol tagging typed columnar/grid/geo `Frame` slabs shared between `da` and `vis`. */
export declare const FRAME_TAG: unique symbol;
/** Global symbol storing shared `da` / `vis` point-quota telemetry state. */
export declare const QUOTA_TAG: unique symbol;
/** Protocol symbol for opening an abort-scoped `AsyncIterable<Frame>` stream. */
export declare const OPEN_TAG: unique symbol;

/** Streaming columnar DAG engine namespace (`lmnop/da`). */
export interface DaNamespace {
  (
    planInput: string | PlanSpec,
    bindings: PlanBindings,
    options?: {
      key?: string;
      abort?: boolean;
      signal?: AbortSignal;
      timeout?: number;
      batchRows?: number;
      maxRamBytes?: number;
      maxRecordBytes?: number;
    },
  ): Plan;
  /** Parse and validate a `PlanSpec` JSON string or object without executing it. */
  validate(planTextOrObj: unknown): PlanReport;
  /** Read or update global in-flight and total point quota limits. */
  quota(limits?: {
    maxTotalPoints?: number;
    maxDaInflightPoints?: number;
  }): Readonly<Record<string, number | boolean>>;
  /** Return a JSON-safe camelCase snapshot of global `da` + `vis` quota telemetry. */
  inspect(): DaSnapshot;
  /** Construct a standalone typed `Frame` slab from column or grid arrays. */
  frame(
    colsOrRows: ReadonlyArray<ArrayLike<number>>,
    opts?: { kind?: "cols" | "grid"; cols?: readonly string[]; precision?: "f32" | "f64" },
  ): Frame;
  /** Unpack GeoJSON geometries or FeatureCollections into a planar origin-anchored `Frame`. */
  geo(geojson: unknown, opts?: GeoOptions): Frame;
  readonly FRAME_TAG: typeof FRAME_TAG;
  readonly QUOTA_TAG: typeof QUOTA_TAG;
  readonly OPEN_TAG: typeof OPEN_TAG;
}

/** Supported `<da-vis>` visual rendering modes (`"auto"` infers from frame shape). */
export type VisMode =
  | "auto"
  | "bins"
  | "pie"
  | "line"
  | "scatter"
  | "area"
  | "spans"
  | "candle"
  | "grid"
  | "geo";

/** Supported map coordinate projections for `vis.geo()`. */
export type GeoProjection = "mercator" | "equirect" | "planar";

/** Viewport transform snapshot passed to `vis.geo()` canvas underlay callbacks. */
export interface GeoUnderlayView {
  readonly projection: GeoProjection;
  readonly width: number;
  readonly height: number;
  readonly pad: number;
  readonly domainX: readonly [number, number];
  readonly domainY: readonly [number, number];
  readonly scale: number;
  readonly offX: number;
  readonly offY: number;
  readonly requestPaint?: () => void;
}

/** Zero-copy typed-array data slab consumed by `<da-vis>` renderers. */
export interface Frame {
  readonly [FRAME_TAG]: true;
  readonly kind: "cols" | "grid" | "geo";
  readonly shape: readonly [number, number];
  readonly data: Float32Array | Float64Array;
  readonly origins?: Float64Array;
  readonly cols?: readonly string[];
  readonly labels?: readonly string[];
  release(): void;
}

/** Global point, interactive-tier, SVG ceiling, and frame-time governor budgets. */
export interface VisBudget {
  maxTotalPoints: number;
  maxInteractiveCharts: number;
  maxInteractivePoints: number;
  maxDaInflightPoints: number;
  passivePoints: number;
  frameBudget: number;
  svgCeiling: number;
}

/** Per-visual configuration options for `vis()` and its mode helpers. */
export interface VisOptions {
  sync?: EventTarget & { x: number | null };
  label?: string;
  labels?: readonly string[];
  windowX?: number;
  domainX?: readonly [number, number];
  domainY?: readonly [number, number];
  projection?: GeoProjection;
  underlay?: (ctx: CanvasRenderingContext2D, view: GeoUnderlayView) => void;
  chrome?: boolean;
  interactive?: boolean;
  stopPropagation?: boolean;
  formatX?: (value: number, step: number) => string;
  host?: HTMLElement;
}

/** 2D axis domain patch accepted by `visual.viewport()`. */
export interface ViewportPatch {
  readonly domainX?: readonly [number, number];
  readonly domainY?: readonly [number, number];
}

/** JSON-safe per-visual telemetry snapshot returned by `visual.inspect()`. */
export interface VisualSnapshot {
  readonly id: number;
  readonly mode: Exclude<VisMode, "auto">;
  readonly renderer: "svg" | "canvas";
  readonly tier: "interactive" | "passive";
  readonly visible: boolean;
  readonly points: number;
  readonly ingested: number;
  readonly bytes: number;
  readonly estPaintMs: number;
  readonly domainX: readonly [number, number];
  readonly domainY: readonly [number, number];
}

/** JSON-safe global visual governor telemetry snapshot returned by `vis.inspect()`. */
export interface VisSnapshot {
  readonly ts: number;
  readonly mounted: number;
  readonly interactive: number;
  readonly passive: number;
  readonly hibernated: number;
  readonly retainedPoints: number;
  readonly inflightPoints: number;
  readonly livePoints: number;
  readonly memoryBytes: number;
  readonly compactions: number;
  readonly stalls: number;
  readonly promotions: number;
  readonly demotions: number;
  readonly frameLastMs: number;
  readonly frameP95Ms: number;
  readonly frameDeferred: number;
  readonly pressure: 0 | 1 | 2 | 3;
  readonly sharedMemory: boolean;
  readonly budget: Readonly<VisBudget>;
}

/** Custom `<da-vis>` visual element with streaming `push()`, `set()`, `reset()`, `viewport()`, `activate()`, `inspect()`, and `destroy()`. */
export interface Visual extends HTMLElement {
  readonly mode: Promise<Exclude<VisMode, "auto">>;
  readonly tier: "interactive" | "passive";
  readonly done: Promise<void>;
  push(frame: Frame): void;
  set(frame: Frame): void;
  reset(source?: unknown): void;
  viewport(patch?: ViewportPatch): {
    readonly domainX: readonly [number, number];
    readonly domainY: readonly [number, number];
  };
  activate(): void;
  inspect(): VisualSnapshot;
  dispose(): void;
  [Symbol.dispose](): void;
}

/** Multi-tier SVG/Canvas visual governor namespace (`lmnop/vis`). */
export interface VisNamespace {
  (input: unknown, opts?: VisOptions): Visual;
  /** Infer the best concrete `VisMode` from a `Frame`'s kind, shape, and labels. */
  infer(frame: Frame, optLabels?: readonly string[]): Exclude<VisMode, "auto">;
  /** Read or patch global `VisBudget` caps for all mounted `<da-vis>` visuals. */
  budget(patch?: Partial<VisBudget>): Readonly<VisBudget>;
  /** Return a JSON-safe camelCase snapshot of global visual governor and frame telemetry. */
  inspect(): VisSnapshot;
  /** Stream live governor telemetry frames for self-hosted HUD visualization. */
  stream(opts?: {
    metric?: "points" | "inflight" | "frameMs";
    sampleMs?: number;
    heartbeatMs?: number;
    signal?: AbortSignal;
  }): AsyncGenerator<Frame, void, undefined>;
  telemetry: EventTarget & {
    snapshot(): Readonly<Record<string, unknown>>;
    stream(opts?: {
      metric?: "points" | "inflight" | "frameMs";
      sampleMs?: number;
      heartbeatMs?: number;
      signal?: AbortSignal;
    }): AsyncGenerator<Frame, void, undefined>;
    badge(text?: string): HTMLElement;
  };
  /** Create a shared cursor bus for synchronized cross-visual hover and scrub. */
  cursor(
    name?: string,
    opts?: import("./vis/cursor.d.ts").CursorOptions,
  ): import("./vis/cursor.d.ts").VisCursor;
  readonly FRAME_TAG: typeof FRAME_TAG;
  readonly QUOTA_TAG: typeof QUOTA_TAG;
  readonly OPEN_TAG: typeof OPEN_TAG;
  /** Create a `<da-vis>` histogram / binned bar visual. */
  bins(source: unknown, opts?: VisOptions): Visual;
  /** Create a `<da-vis>` proportional pie / donut visual. */
  pie(source: unknown, opts?: VisOptions): Visual;
  /** Create a `<da-vis>` XY line visual. */
  line(source: unknown, opts?: VisOptions): Visual;
  /** Create a `<da-vis>` XY scatter visual. */
  scatter(source: unknown, opts?: VisOptions): Visual;
  /** Create a `<da-vis>` shaded area / band visual. */
  area(source: unknown, opts?: VisOptions): Visual;
  /** Create a `<da-vis>` span / timeline waterfall visual. */
  spans(source: unknown, opts?: VisOptions): Visual;
  /** Create a `<da-vis>` OHLC candlestick visual. */
  candle(source: unknown, opts?: VisOptions): Visual;
  /** Create a `<da-vis>` 2D heatmap / matrix grid visual. */
  grid(source: unknown, opts?: VisOptions): Visual;
  /** Create a Canvas-only `<da-vis>` geospatial visual (requires explicit `projection`). */
  geo(source: unknown, opts: VisOptions & { projection: GeoProjection }): Visual;
}

/** Streaming columnar DAG data engine (`lmnop/da`). */
export declare const da: DaNamespace;
/** Multi-tier SVG/Canvas visual governor (`lmnop/vis`). */
export declare const vis: VisNamespace;
