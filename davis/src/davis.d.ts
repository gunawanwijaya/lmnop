/** Supported columnar data types for `da` schemas and casts. */
export type DaDTypeSpec =
  | "f64"
  | "f32"
  | "df64"
  | `fixed:${number}`
  | "i32"
  | "bool"
  | "utf8"
  | "dict";

interface DaExprCall extends ReadonlyArray<string | DaExprSpec> {
  readonly 0: string;
}

/** Declarative expression AST for `filter` predicates and `assign` column formulas. */
export type DaExprSpec =
  | `$${string}`
  | { readonly $param: string }
  | { readonly $lit: string | number | boolean | null; readonly dtype?: DaDTypeSpec }
  | number
  | boolean
  | null
  | DaExprCall;

/** Union of all supported streaming DAG node definitions inside a `DaPlanSpec`. */
export type DaNodeSpec =
  | {
      readonly op: "source";
      readonly bind: string;
      readonly schema?: Readonly<Record<string, DaDTypeSpec>>;
    }
  | {
      readonly op: "via";
      readonly from: string;
      readonly ext: string;
      readonly params?: Readonly<Record<string, unknown>>;
      readonly schema?: Readonly<Record<string, DaDTypeSpec>>;
    }
  | { readonly op: "filter"; readonly from: string; readonly where: DaExprSpec }
  | { readonly op: "select"; readonly from: string; readonly cols: ReadonlyArray<string> }
  | {
      readonly op: "assign";
      readonly from: string;
      readonly cols: Readonly<Record<string, DaExprSpec>>;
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
      readonly op: "mux" | "concat";
      readonly from: ReadonlyArray<string>;
      readonly orderBy?: string;
    }
  | {
      readonly op: "pack";
      readonly from: string;
      readonly kind?: "cols" | "grid";
      readonly cols: ReadonlyArray<string>;
      readonly precision?: "f32" | "f64";
    };

/** Declarative JSON-serializable `da` streaming pipeline manifest. */
export interface DaPlanSpec {
  readonly $schema?: string;
  readonly version: 1;
  readonly params?: Readonly<Record<string, number | string | boolean | null>>;
  readonly nodes: Readonly<Record<string, DaNodeSpec>>;
  readonly outputs: Readonly<Record<string, string>>;
}

/** Runtime source streams, parameter overrides, and custom `via` adapters for `da()`. */
export interface DaBindings {
  readonly sources: Readonly<Record<string, unknown>>;
  readonly params?: Readonly<Record<string, number | string | boolean | null>>;
  readonly exts?: Readonly<Record<string, (...args: never[]) => unknown>>;
}

/** Single structured validation diagnostic emitted by `da.validate()`. */
export interface DaDiagnostic {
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
export interface DaValidationReport {
  readonly ok: boolean;
  readonly order: ReadonlyArray<string>;
  readonly fanOut: Readonly<Record<string, number>>;
  readonly spec: DaPlanSpec | null;
  readonly diagnostics: ReadonlyArray<DaDiagnostic>;
}

/** Chainable awaitable query returned by `peek()`, `collect()`, and `all()`. */
export interface DaQuery<R> extends PromiseLike<R> {
  with(options: Record<string, unknown>): DaQuery<R>;
}

/** Compiled streaming plan handle returned by `da()` for consuming outputs. */
export interface DaPlanHandle {
  readonly spec: DaPlanSpec;
  readonly report: DaValidationReport;
  stream(
    outputName: string,
    streamOpts?: { signal?: AbortSignal; batchRows?: number },
  ): AsyncIterable<VisFrame> & {
    [OPEN_TAG](signal: AbortSignal): AsyncIterable<VisFrame>;
  };
  peek(outputName: string, rows?: number): DaQuery<ReadonlyArray<Record<string, unknown>>>;
  collect(
    outputName: string,
    collectOpts?: { maxRows?: number },
  ): DaQuery<ReadonlyArray<Record<string, unknown>>>;
  all(
    outputNames?: ReadonlyArray<string>,
    allOpts?: { maxRows?: number },
  ): DaQuery<Readonly<Record<string, ReadonlyArray<Record<string, unknown>>>>>;
}

/** Brand symbol tagging typed columnar/grid `VisFrame` slabs shared between `da` and `vis`. */
export declare const FRAME_TAG: unique symbol;
/** Global symbol storing shared `da` / `vis` point-quota telemetry state. */
export declare const QUOTA_TAG: unique symbol;
/** Protocol symbol for opening an abort-scoped `AsyncIterable<VisFrame>` stream. */
export declare const OPEN_TAG: unique symbol;

/** Streaming columnar DAG engine namespace (`lmnop/da`). */
export interface DaNamespace {
  (
    planInput: string | DaPlanSpec,
    bindings: DaBindings,
    options?: {
      key?: string;
      abort?: boolean;
      signal?: AbortSignal;
      timeout?: number;
      batchRows?: number;
      maxRamBytes?: number;
      maxRecordBytes?: number;
    },
  ): DaPlanHandle;
  /** Parse and validate a `DaPlanSpec` JSON string or object without executing it. */
  validate(planTextOrObj: unknown): DaValidationReport;
  /** Read or update global in-flight and total point quota limits. */
  quota(limits?: {
    maxTotalPoints?: number;
    maxDaInflightPoints?: number;
  }): Readonly<Record<string, number | boolean>>;
  /** Construct a standalone typed `VisFrame` slab from column or grid arrays. */
  frame(
    colsOrRows: ReadonlyArray<ArrayLike<number>>,
    opts?: { kind?: "cols" | "grid"; cols?: readonly string[]; precision?: "f32" | "f64" },
  ): VisFrame;
  readonly FRAME_TAG: typeof FRAME_TAG;
  readonly QUOTA_TAG: typeof QUOTA_TAG;
  readonly OPEN_TAG: typeof OPEN_TAG;
}

/** Supported `<da-vis>` chart rendering modes (`"auto"` infers from frame shape). */
export type VisMode =
  | "auto"
  | "bins"
  | "pie"
  | "line"
  | "scatter"
  | "area"
  | "spans"
  | "candle"
  | "grid";

/** Zero-copy typed-array data slab consumed by `<da-vis>` renderers. */
export interface VisFrame {
  readonly [FRAME_TAG]: true;
  readonly kind: "cols" | "grid";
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
  frameBudgetMs: number;
  svgCeiling: number;
}

/** Per-chart configuration options for `vis()` and its mode helpers. */
export interface VisOptions {
  sync?: EventTarget & { x: number | null };
  label?: string;
  labels?: readonly string[];
  windowX?: number;
}

/** Custom `<da-vis>` chart element with streaming `push()`, tier `activate()`, and `destroy()`. */
export interface VisElement extends HTMLElement {
  readonly mode: Promise<Exclude<VisMode, "auto">>;
  readonly tier: "interactive" | "passive";
  readonly done: Promise<void>;
  push(frame: VisFrame): void;
  activate(): void;
  destroy(): void;
}

/** Multi-tier SVG/Canvas visual governor namespace (`lmnop/vis`). */
export interface VisNamespace {
  (input: unknown, opts?: VisOptions): VisElement;
  /** Infer the best concrete `VisMode` from a `VisFrame`'s kind, shape, and labels. */
  infer(frame: VisFrame, optLabels?: readonly string[]): Exclude<VisMode, "auto">;
  /** Read or patch global `VisBudget` caps for all mounted `<da-vis>` charts. */
  budget(patch?: Partial<VisBudget>): Readonly<VisBudget>;
  telemetry: EventTarget & {
    snapshot(): Readonly<Record<string, unknown>>;
    stream(opts?: {
      metric?: "points" | "inflight" | "frameMs";
      sampleMs?: number;
      heartbeatMs?: number;
      signal?: AbortSignal;
    }): AsyncGenerator<VisFrame, void, undefined>;
    badge(text?: string): HTMLElement;
  };
  /** Create a shared cursor bus for synchronized cross-chart hover and scrub. */
  syncCursor(): EventTarget & { x: number | null };
  readonly FRAME_TAG: typeof FRAME_TAG;
  readonly QUOTA_TAG: typeof QUOTA_TAG;
  readonly OPEN_TAG: typeof OPEN_TAG;
  /** Create a `<da-vis>` histogram / binned bar chart. */
  bins(source: unknown, opts?: VisOptions): VisElement;
  /** Create a `<da-vis>` proportional pie / donut chart. */
  pie(source: unknown, opts?: VisOptions): VisElement;
  /** Create a `<da-vis>` XY line chart. */
  line(source: unknown, opts?: VisOptions): VisElement;
  /** Create a `<da-vis>` XY scatter plot. */
  scatter(source: unknown, opts?: VisOptions): VisElement;
  /** Create a `<da-vis>` shaded area / band chart. */
  area(source: unknown, opts?: VisOptions): VisElement;
  /** Create a `<da-vis>` span / timeline waterfall chart. */
  spans(source: unknown, opts?: VisOptions): VisElement;
  /** Create a `<da-vis>` OHLC candlestick chart. */
  candle(source: unknown, opts?: VisOptions): VisElement;
  /** Create a `<da-vis>` 2D heatmap / matrix grid chart. */
  grid(source: unknown, opts?: VisOptions): VisElement;
}

/** Streaming columnar DAG data engine (`lmnop/da`). */
export declare const da: DaNamespace;
/** Multi-tier SVG/Canvas visual governor (`lmnop/vis`). */
export declare const vis: VisNamespace;
