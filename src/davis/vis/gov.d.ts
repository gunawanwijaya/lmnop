export declare const FRAME_TAG: unique symbol;
export declare const QUOTA_TAG: unique symbol;
export declare const OPEN_TAG: unique symbol;
export declare const SELF_TAG: unique symbol;
export declare const Q_DA_PLANS_ACTIVE = 0;
export declare const Q_DA_CHUNKS_INFLIGHT = 1;
export declare const Q_DA_POINTS_INFLIGHT = 2;
export declare const Q_VIS_CHARTS_MOUNTED = 3;
export declare const Q_VIS_CHARTS_INTERACTIVE = 4;
export declare const Q_VIS_POINTS_RETAINED = 5;
export declare const Q_GOV_COMPACTIONS = 6;
export declare const Q_GOV_STALLS = 7;
export declare const Q_MAX_TOTAL_POINTS = 8;
export declare const Q_MAX_INTERACTIVE_CHARTS = 9;
export declare const Q_MAX_INTERACTIVE_POINTS = 10;
export declare const Q_MAX_DA_INFLIGHT = 11;
export declare const INIT_CAP = 2048;
export declare const SELF_MAX_POINTS = 4096;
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
export type VisTier = "interactive" | "passive";
export type VisFrame = {
  readonly [FRAME_TAG]: true;
  readonly kind: "cols" | "grid" | "geo";
  readonly shape: readonly [number, number];
  readonly data: Float32Array | Float64Array;
  readonly origins?: Float64Array;
  readonly cols?: readonly string[];
  readonly labels?: readonly string[];
  readonly release?: () => void;
};
export type VisBudget = {
  maxTotalPoints: number;
  maxInteractiveCharts: number;
  maxInteractivePoints: number;
  maxDaInflightPoints: number;
  passivePoints: number;
  frameBudgetMs: number;
  svgCeiling: number;
};
export type VisOptions = {
  sync?: EventTarget & {
    x: number | null;
  };
  label?: string;
  labels?: readonly string[];
  windowX?: number;
  domainX?: readonly [number, number];
  domainY?: readonly [number, number];
  projection?: import("../davis.d.ts").GeoProjection;
  underlay?: (ctx: CanvasRenderingContext2D, view: import("../davis.d.ts").GeoUnderlayView) => void;
  chrome?: boolean;
  interactive?: boolean;
  stopPropagation?: boolean;
  formatX?: (value: number, step: number) => string;
  host?: HTMLElement;
};
export type ManagedChart = {
  id: number;
  isSelf: () => boolean;
  tier: VisTier;
  lastTouch: number;
  hovered: boolean;
  visible?: boolean;
  points: () => number;
  bytes: () => number;
  setTier: (next: VisTier) => void;
  compact: (targetMax?: number) => number;
  measure: () => void;
  estMs: () => number;
  paint: () => void;
};
/**
 * @typedef {"auto" | "bins" | "pie" | "line" | "scatter" | "area" | "spans" | "candle" | "grid" | "geo"} VisMode
 * @typedef {"interactive" | "passive"} VisTier
 * @typedef {{
 *   readonly [FRAME_TAG]: true,
 *   readonly kind: "cols" | "grid" | "geo",
 *   readonly shape: readonly [number, number],
 *   readonly data: Float32Array | Float64Array,
 *   readonly origins?: Float64Array,
 *   readonly cols?: readonly string[],
 *   readonly labels?: readonly string[],
 *   readonly release?: () => void,
 * }} VisFrame
 * @typedef {{
 *   maxTotalPoints: number,
 *   maxInteractiveCharts: number,
 *   maxInteractivePoints: number,
 *   maxDaInflightPoints: number,
 *   passivePoints: number,
 *   frameBudgetMs: number,
 *   svgCeiling: number,
 * }} VisBudget
 * @typedef {{
 *   sync?: EventTarget & { x: number | null },
 *   label?: string,
 *   labels?: readonly string[],
 *   windowX?: number,
 *   domainX?: readonly [number, number],
 *   domainY?: readonly [number, number],
 *   projection?: import("../davis.d.ts").GeoProjection,
 *   underlay?: (ctx: CanvasRenderingContext2D, view: import("../davis.d.ts").GeoUnderlayView) => void,
 *   chrome?: boolean,
 *   interactive?: boolean,
 *   stopPropagation?: boolean,
 *   formatX?: (value: number, step: number) => string,
 *   host?: HTMLElement,
 * }} VisOptions
 * @typedef {{
 *   id: number,
 *   isSelf: () => boolean,
 *   tier: VisTier,
 *   lastTouch: number,
 *   hovered: boolean,
 *   visible?: boolean,
 *   points: () => number,
 *   bytes: () => number,
 *   setTier: (next: VisTier) => void,
 *   compact: (targetMax?: number) => number,
 *   measure: () => void,
 *   estMs: () => number,
 *   paint: () => void,
 * }} ManagedChart
 */
/** @returns {{ atomics: Int32Array, sharedMemory: boolean }} */
export declare function ensureQuotaLedger(): {
  atomics: Int32Array;
  sharedMemory: boolean;
};
export declare const localCfg: {
  passivePoints: number;
  frameBudgetMs: number;
  svgCeiling: number;
};
/** @type {Map<number, ManagedChart>} */
export declare const registry: Map<number, ManagedChart>;
export declare function allocChartId(): number;
export declare function bumpTouchClock(): number;
/** @returns {Readonly<VisBudget>} */
export declare function readBudget(): Readonly<VisBudget>;
export declare function readTelemetrySnapshot(): Readonly<{
  ts: number;
  da_plans_active: number;
  da_chunks_inflight: number;
  da_points_inflight: number;
  vis_charts_mounted: number;
  vis_charts_interactive: number;
  vis_charts_passive: number;
  vis_points_retained: number;
  total_points_live: number;
  vis_memory_bytes: number;
  gov_compactions_total: number;
  gov_backpressure_stalls_total: number;
  vis_governor_promotions_total: number;
  vis_governor_demotions_total: number;
  vis_frame_last_ms: number;
  vis_frame_p95_ms: number;
  vis_frame_deferred_total: number;
  sharedMemory: boolean;
  budget: Readonly<VisBudget>;
}>;
export declare function notifyTelemetry(): void;
/** @param {ManagedChart} inst */
export declare function schedulePaint(inst: ManagedChart): void;
/** @param {ManagedChart} inst */
export declare function unschedulePaint(inst: ManagedChart): void;
/**
 * @param {number} incomingPoints
 * @param {number} [requesterId]
 */
export declare function reclaimGlobalHeadroom(incomingPoints: number, requesterId?: number): void;
export declare function backfillInteractiveSlots(): void;
/** @param {ManagedChart} target */
export declare function promoteToInteractive(target: ManagedChart): void;
/** @param {Partial<VisBudget>} [patch] */
export declare function budget(patch?: Partial<VisBudget>): Readonly<VisBudget>;
export declare const telemetry: EventTarget & {
  snapshot: typeof readTelemetrySnapshot;
  /**
   * Stream `[ts, metric]` `VisFrame` samples tagged with `SELF_TAG` + a `lmn` status badge helper.
   * @param {{ metric?: "points" | "inflight" | "frameMs", sampleMs?: number, heartbeatMs?: number, signal?: AbortSignal }} [opts]
   */
  stream(opts?: {
    metric?: "points" | "inflight" | "frameMs";
    sampleMs?: number;
    heartbeatMs?: number;
    signal?: AbortSignal;
  }): AsyncGenerator<any, void, unknown>;
  badge(text?: string): HTMLSpanElement;
};
/** Return a JSON-safe camelCase snapshot of global visual governor and frame telemetry. */
export declare function inspect(): Readonly<{
  ts: number;
  mounted: number;
  interactive: number;
  passive: number;
  hibernated: number;
  retainedPoints: number;
  inflightPoints: number;
  livePoints: number;
  memoryBytes: number;
  compactions: number;
  stalls: number;
  promotions: number;
  demotions: number;
  frameLastMs: number;
  frameP95Ms: number;
  frameDeferred: number;
  pressure: import("../../op/loop.js").PressureLevel;
  sharedMemory: boolean;
  budget: Readonly<VisBudget>;
}>;
/**
 * Stream live governor telemetry frames for self-hosted HUD visualization.
 * @param {Parameters<typeof telemetry.stream>[0]} [opts]
 */
export declare function stream(
  opts?: Parameters<typeof telemetry.stream>[0],
): AsyncGenerator<any, void, unknown>;
