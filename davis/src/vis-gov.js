// @ts-check

import { lmn } from "../../src/dom.js";
import { features as hintsFeatures } from "../../src/hints.js";
import {
  frame as loopFrame,
  inspect as loopInspect,
  pressure as loopPressure,
} from "../../src/loop.js";

export const FRAME_TAG = Symbol.for("davis.frame");
export const QUOTA_TAG = Symbol.for("davis.quota");
export const OPEN_TAG = Symbol.for("davis.open");
export const SELF_TAG = Symbol("davis.self");

export const Q_DA_PLANS_ACTIVE = 0;
export const Q_DA_CHUNKS_INFLIGHT = 1;
export const Q_DA_POINTS_INFLIGHT = 2;
export const Q_VIS_CHARTS_MOUNTED = 3;
export const Q_VIS_CHARTS_INTERACTIVE = 4;
export const Q_VIS_POINTS_RETAINED = 5;
export const Q_GOV_COMPACTIONS = 6;
export const Q_GOV_STALLS = 7;
export const Q_MAX_TOTAL_POINTS = 8;
export const Q_MAX_INTERACTIVE_CHARTS = 9;
export const Q_MAX_INTERACTIVE_POINTS = 10;
export const Q_MAX_DA_INFLIGHT = 11;

export const INIT_CAP = 2048;
export const SELF_MAX_POINTS = 4096;
const FRAME_RING = 64;

/**
 * @typedef {"auto" | "bins" | "pie" | "line" | "scatter" | "area" | "spans" | "candle" | "grid"} VisMode
 * @typedef {"interactive" | "passive"} VisTier
 * @typedef {{
 *   readonly [FRAME_TAG]: true,
 *   readonly kind: "cols" | "grid",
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
 *   projection?: import("./davis.d.ts").GeoProjection,
 *   underlay?: (ctx: CanvasRenderingContext2D, view: import("./davis.d.ts").GeoUnderlayView) => void,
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
export function ensureQuotaLedger() {
  const host = /** @type {Record<symbol, { atomics: Int32Array, sharedMemory: boolean }>} */ (
    /** @type {unknown} */ (globalThis)
  );
  if (host[QUOTA_TAG]?.atomics instanceof Int32Array) {
    return host[QUOTA_TAG];
  }
  const canShare = globalThis.crossOriginIsolated === true && hintsFeatures().sharedMemory;
  const buf = canShare ? new SharedArrayBuffer(64) : new ArrayBuffer(64);
  const atomics = new Int32Array(buf);
  Atomics.store(atomics, Q_MAX_TOTAL_POINTS, 10_000_000);
  Atomics.store(atomics, Q_MAX_INTERACTIVE_CHARTS, 12);
  Atomics.store(atomics, Q_MAX_INTERACTIVE_POINTS, 1_000_000);
  Atomics.store(atomics, Q_MAX_DA_INFLIGHT, 524_288);
  const entry = { atomics, sharedMemory: canShare };
  host[QUOTA_TAG] = entry;
  return entry;
}

export const localCfg = {
  passivePoints: 2048,
  frameBudgetMs: 8,
  svgCeiling: 512,
};

/** @type {Map<number, ManagedChart>} */
export const registry = new Map();
/** @type {Set<ManagedChart>} */
const dirtyQueue = new Set();

let nextId = 1;
let touchClock = 1;
let promotionsTotal = 0;
let demotionsTotal = 0;
let deferredFramesTotal = 0;
let lastFrameMs = 0;
let globalRaf = 0;

const frameTimes = new Float64Array(FRAME_RING);
let frameIdx = 0;
let frameCount = 0;

const telemetryBus = new EventTarget();

export function allocChartId() {
  return nextId++;
}

export function bumpTouchClock() {
  return ++touchClock;
}

/** @returns {Readonly<VisBudget>} */
export function readBudget() {
  const { atomics } = ensureQuotaLedger();
  return Object.freeze({
    maxTotalPoints: Atomics.load(atomics, Q_MAX_TOTAL_POINTS),
    maxInteractiveCharts: Atomics.load(atomics, Q_MAX_INTERACTIVE_CHARTS),
    maxInteractivePoints: Atomics.load(atomics, Q_MAX_INTERACTIVE_POINTS),
    maxDaInflightPoints: Atomics.load(atomics, Q_MAX_DA_INFLIGHT),
    passivePoints: localCfg.passivePoints,
    frameBudgetMs: localCfg.frameBudgetMs,
    svgCeiling: localCfg.svgCeiling,
  });
}

export function readTelemetrySnapshot() {
  const { atomics, sharedMemory } = ensureQuotaLedger();
  let memBytes = 0;
  let passiveCount = 0;
  for (const inst of registry.values()) {
    if (!inst.isSelf()) memBytes += inst.bytes();
    if (inst.tier === "passive") passiveCount += 1;
  }

  let p95 = 0;
  if (frameCount > 0) {
    const sorted = Array.from(frameTimes.subarray(0, frameCount)).sort((a, b) => a - b);
    p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  }

  const daInflight = Atomics.load(atomics, Q_DA_POINTS_INFLIGHT);
  const visRetained = Atomics.load(atomics, Q_VIS_POINTS_RETAINED);

  return Object.freeze({
    ts: Date.now(),
    da_plans_active: Atomics.load(atomics, Q_DA_PLANS_ACTIVE),
    da_chunks_inflight: Atomics.load(atomics, Q_DA_CHUNKS_INFLIGHT),
    da_points_inflight: daInflight,
    vis_charts_mounted: Atomics.load(atomics, Q_VIS_CHARTS_MOUNTED),
    vis_charts_interactive: Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE),
    vis_charts_passive: passiveCount,
    vis_points_retained: visRetained,
    total_points_live: daInflight + visRetained,
    vis_memory_bytes: memBytes,
    gov_compactions_total: Atomics.load(atomics, Q_GOV_COMPACTIONS),
    gov_backpressure_stalls_total: Atomics.load(atomics, Q_GOV_STALLS),
    vis_governor_promotions_total: promotionsTotal,
    vis_governor_demotions_total: demotionsTotal,
    vis_frame_last_ms: Number(lastFrameMs.toFixed(2)),
    vis_frame_p95_ms: Number(p95.toFixed(2)),
    vis_frame_deferred_total: deferredFramesTotal,
    sharedMemory,
    budget: readBudget(),
  });
}

export function notifyTelemetry() {
  telemetryBus.dispatchEvent(new CustomEvent("sample", { detail: readTelemetrySnapshot() }));
}

function flushGlobalFrame() {
  globalRaf = 0;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const t0 = now();

  const ordered = [...dirtyQueue].sort((a, b) => {
    if (a.hovered !== b.hovered) return a.hovered ? -1 : 1;
    if (a.tier !== b.tier) return a.tier === "interactive" ? -1 : 1;
    return b.lastTouch - a.lastTouch;
  });

  for (let i = 0; i < ordered.length; i += 1) {
    ordered[i].measure();
  }

  let paintedAppChart = false;
  for (let i = 0; i < ordered.length; i += 1) {
    const inst = ordered[i];
    if (i > 0 && now() - t0 + inst.estMs() > localCfg.frameBudgetMs) {
      deferredFramesTotal += dirtyQueue.size;
      break;
    }
    dirtyQueue.delete(inst);
    if (!inst.isSelf()) paintedAppChart = true;
    inst.paint();
    if (now() - t0 >= localCfg.frameBudgetMs && dirtyQueue.size > 0) {
      deferredFramesTotal += dirtyQueue.size;
      break;
    }
  }

  lastFrameMs = now() - t0;
  frameTimes[frameIdx] = lastFrameMs;
  frameIdx = (frameIdx + 1) % FRAME_RING;
  if (frameCount < FRAME_RING) frameCount += 1;

  if (paintedAppChart) notifyTelemetry();

  if (dirtyQueue.size > 0 && typeof requestAnimationFrame === "function") {
    globalRaf = /** @type {any} */ (loopFrame(flushGlobalFrame, { priority: "normal" }));
  }
}

/** @param {ManagedChart} inst */
export function schedulePaint(inst) {
  dirtyQueue.add(inst);
  if (typeof requestAnimationFrame !== "function") {
    dirtyQueue.delete(inst);
    inst.paint();
    return;
  }
  if (globalRaf === 0) {
    globalRaf = /** @type {any} */ (loopFrame(flushGlobalFrame, { priority: "normal" }));
  }
}

/** @param {ManagedChart} inst */
export function unschedulePaint(inst) {
  dirtyQueue.delete(inst);
}

/**
 * @param {number} incomingPoints
 * @param {number} [requesterId]
 */
export function reclaimGlobalHeadroom(incomingPoints, requesterId = -1) {
  const { atomics } = ensureQuotaLedger();
  const maxTotal = Atomics.load(atomics, Q_MAX_TOTAL_POINTS);
  const live = () =>
    Atomics.load(atomics, Q_VIS_POINTS_RETAINED) + Atomics.load(atomics, Q_DA_POINTS_INFLIGHT);

  if (live() + incomingPoints <= maxTotal) return;

  const victims = [...registry.values()]
    .filter((c) => !c.isSelf())
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier === "passive" ? -1 : 1;
      if (a.id === requesterId) return 1;
      if (b.id === requesterId) return -1;
      return a.lastTouch - b.lastTouch || b.points() - a.points();
    });

  for (const v of victims) {
    if (live() + incomingPoints <= maxTotal) break;
    const floor = v.tier === "passive" ? 256 : 2048;
    if (v.points() > floor) {
      v.compact(Math.max(floor, v.points() >> 1));
      schedulePaint(v);
    }
  }
}

export function backfillInteractiveSlots() {
  const { atomics } = ensureQuotaLedger();
  const maxInter = Atomics.load(atomics, Q_MAX_INTERACTIVE_CHARTS);
  if (Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE) >= maxInter) return;

  const waiting = [...registry.values()]
    .filter((c) => c.tier === "passive")
    .sort((a, b) => {
      if (a.isSelf() !== b.isSelf()) return a.isSelf() ? 1 : -1;
      return b.lastTouch - a.lastTouch;
    });

  for (const cand of waiting) {
    if (Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE) >= maxInter) break;
    Atomics.add(atomics, Q_VIS_CHARTS_INTERACTIVE, 1);
    cand.setTier("interactive");
    schedulePaint(cand);
  }
}

/** @param {ManagedChart} target */
export function promoteToInteractive(target) {
  const { atomics } = ensureQuotaLedger();
  target.lastTouch = bumpTouchClock();
  if (target.tier === "interactive") return;

  const maxInter = Atomics.load(atomics, Q_MAX_INTERACTIVE_CHARTS);
  if (maxInter <= 0) return;

  while (Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE) >= maxInter) {
    /** @type {ManagedChart | null} */
    let victim = null;
    for (const c of registry.values()) {
      if (c.tier === "interactive" && c.id !== target.id) {
        if (!victim) victim = c;
        else if (c.isSelf() !== victim.isSelf()) {
          if (c.isSelf()) victim = c;
        } else if (c.lastTouch < victim.lastTouch) {
          victim = c;
        }
      }
    }
    if (!victim) break;
    victim.setTier("passive");
    Atomics.sub(atomics, Q_VIS_CHARTS_INTERACTIVE, 1);
    victim.compact(localCfg.passivePoints);
    demotionsTotal += 1;
    schedulePaint(victim);
  }

  if (Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE) < maxInter) {
    Atomics.add(atomics, Q_VIS_CHARTS_INTERACTIVE, 1);
    target.setTier("interactive");
    promotionsTotal += 1;
    schedulePaint(target);
    notifyTelemetry();
  }
}

/** @param {Partial<VisBudget>} [patch] */
export function budget(patch) {
  const { atomics } = ensureQuotaLedger();
  if (patch) {
    if (typeof patch.maxTotalPoints === "number" && patch.maxTotalPoints > 0) {
      Atomics.store(atomics, Q_MAX_TOTAL_POINTS, Math.trunc(patch.maxTotalPoints));
    }
    if (typeof patch.maxInteractiveCharts === "number" && patch.maxInteractiveCharts >= 0) {
      Atomics.store(atomics, Q_MAX_INTERACTIVE_CHARTS, Math.trunc(patch.maxInteractiveCharts));
    }
    if (typeof patch.maxInteractivePoints === "number" && patch.maxInteractivePoints > 0) {
      Atomics.store(atomics, Q_MAX_INTERACTIVE_POINTS, Math.trunc(patch.maxInteractivePoints));
    }
    if (typeof patch.maxDaInflightPoints === "number" && patch.maxDaInflightPoints > 0) {
      Atomics.store(atomics, Q_MAX_DA_INFLIGHT, Math.trunc(patch.maxDaInflightPoints));
    }
    if (typeof patch.passivePoints === "number" && patch.passivePoints >= 64) {
      localCfg.passivePoints = Math.trunc(patch.passivePoints);
    }
    if (typeof patch.frameBudgetMs === "number" && patch.frameBudgetMs > 0) {
      localCfg.frameBudgetMs = patch.frameBudgetMs;
    }
    if (typeof patch.svgCeiling === "number" && patch.svgCeiling >= 0) {
      localCfg.svgCeiling = Math.trunc(patch.svgCeiling);
    }

    let actualInter = 0;
    for (const c of registry.values()) {
      if (c.tier === "interactive") actualInter += 1;
    }
    Atomics.store(atomics, Q_VIS_CHARTS_INTERACTIVE, actualInter);
    const capInter = Atomics.load(atomics, Q_MAX_INTERACTIVE_CHARTS);
    while (Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE) > capInter) {
      const oldest = [...registry.values()]
        .filter((c) => c.tier === "interactive")
        .sort((a, b) => a.lastTouch - b.lastTouch)[0];
      if (!oldest) break;
      oldest.setTier("passive");
      Atomics.sub(atomics, Q_VIS_CHARTS_INTERACTIVE, 1);
      oldest.compact(localCfg.passivePoints);
      demotionsTotal += 1;
      schedulePaint(oldest);
    }
    backfillInteractiveSlots();
    reclaimGlobalHeadroom(0);
    notifyTelemetry();
  }
  return readBudget();
}

export const telemetry = Object.assign(telemetryBus, {
  snapshot: readTelemetrySnapshot,

  /**
   * Stream `[ts, metric]` `VisFrame` samples tagged with `SELF_TAG` + a `lmn` status badge helper.
   * @param {{ metric?: "points" | "inflight" | "frameMs", sampleMs?: number, heartbeatMs?: number, signal?: AbortSignal }} [opts]
   */
  async *stream(opts = {}) {
    const metric = opts.metric ?? "points";
    const sampleMs = Math.max(16, opts.sampleMs ?? 120);
    const heartbeatMs = Math.max(sampleMs, opts.heartbeatMs ?? 1000);
    const t0 = Date.now();
    /** @type {Array<ReturnType<typeof readTelemetrySnapshot>>} */
    const queue = [readTelemetrySnapshot()];
    /** @type {(() => void) | null} */
    let wake = null;

    const onSample = (/** @type {Event} */ ev) => {
      queue.push(/** @type {CustomEvent} */ (ev).detail);
      if (queue.length > 128) queue.shift();
      const w = wake;
      wake = null;
      w?.();
    };
    telemetryBus.addEventListener("sample", onSample);

    const hb = setInterval(() => {
      if (queue.length === 0) {
        queue.push(readTelemetrySnapshot());
        const w = wake;
        wake = null;
        w?.();
      }
    }, heartbeatMs);

    opts.signal?.addEventListener(
      "abort",
      () => {
        const w = wake;
        wake = null;
        w?.();
      },
      { once: true },
    );

    try {
      while (!opts.signal?.aborted) {
        if (queue.length === 0) {
          await new Promise((r) => {
            wake = () => r(undefined);
          });
        }
        if (opts.signal?.aborted || queue.length === 0) continue;
        const latest = /** @type {ReturnType<typeof readTelemetrySnapshot>} */ (
          queue[queue.length - 1]
        );
        queue.length = 0;
        const data = new Float32Array([
          (latest.ts - t0) / 1000,
          metric === "frameMs"
            ? latest.vis_frame_last_ms
            : metric === "inflight"
              ? latest.da_points_inflight
              : latest.vis_points_retained,
        ]);
        yield/** @type {any} */ ({
          [FRAME_TAG]: true,
          [SELF_TAG]: true,
          kind: "cols",
          shape: [2, 1],
          data,
          origins: new Float64Array([0, 0]),
        });
        await new Promise((r) => setTimeout(r, sampleMs));
      }
    } finally {
      clearInterval(hb);
      telemetryBus.removeEventListener("sample", onSample);
    }
  },

  badge(text = "telemetry") {
    return lmn("span", { class: "davis-vis-telemetry-badge" }, text);
  },
});

/** Return a JSON-safe camelCase snapshot of global visual governor and frame telemetry. */
export function inspect() {
  const raw = readTelemetrySnapshot();
  const a = loopInspect();
  let hibernated = 0;
  for (const inst of registry.values()) {
    if (inst.visible === false) hibernated += 1;
  }
  return Object.freeze({
    ts: Date.now(),
    mounted: Number(raw.vis_charts_mounted ?? registry.size),
    interactive: Number(raw.vis_charts_interactive ?? 0),
    passive: Math.max(
      0,
      Number(raw.vis_charts_mounted ?? registry.size) - Number(raw.vis_charts_interactive ?? 0),
    ),
    hibernated,
    retainedPoints: Number(raw.vis_points_retained ?? 0),
    inflightPoints: Number(raw.da_points_inflight ?? 0),
    livePoints: Number(raw.total_points_live ?? 0),
    memoryBytes: Number(raw.vis_memory_bytes ?? 0),
    compactions: Number(raw.gov_compactions_total ?? 0),
    stalls: Number(raw.gov_backpressure_stalls_total ?? 0),
    promotions: Number(raw.vis_governor_promotions_total ?? 0),
    demotions: Number(raw.vis_governor_demotions_total ?? 0),
    frameLastMs: a.frameLastMs || Number(raw.vis_frame_last_ms ?? 0),
    frameP95Ms: a.frameP95Ms || Number(raw.vis_frame_p95_ms ?? 0),
    frameDeferred: a.frameDeferred,
    pressure: loopPressure(),
    sharedMemory: Boolean(raw.sharedMemory),
    budget: readBudget(),
  });
}

/**
 * Stream live governor telemetry frames for self-hosted HUD visualization.
 * @param {Parameters<typeof telemetry.stream>[0]} [opts]
 */
export function stream(opts) {
  return telemetry.stream(opts);
}
