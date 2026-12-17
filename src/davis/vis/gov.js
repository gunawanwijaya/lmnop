// @ts-check

import { lmn } from "../../lmn/lmn.js";
import {
  frame as loopFrame,
  inspect as loopInspect,
  pressure as loopPressure,
} from "../../op/scheduler.js";
import {
  claimChartSlot,
  ensureQuotaLedger,
  getInteractiveChartCap,
  getInteractiveCharts,
  getLivePoints,
  getMaxTotalPoints,
  QUOTA_TAG,
  readQuota,
  releaseChartSlot,
  releaseInteractiveSlot,
  setInteractiveCharts,
  setQuotaLimits,
  tryClaimInteractiveSlot,
} from "../_quota.js";

export const FRAME_TAG = Symbol.for("davis.frame");
export { claimChartSlot, ensureQuotaLedger, QUOTA_TAG, releaseChartSlot };
export const OPEN_TAG = Symbol.for("davis.open");
export const SELF_TAG = Symbol("davis.self");

export const INIT_CAP = 2048;
export const SELF_MAX_POINTS = 4096;
const FRAME_RING = 64;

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
 *   frameBudget: number,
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

export const localCfg = {
  passivePoints: 2048,
  frameBudget: 8,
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
  const q = readQuota();
  return Object.freeze({
    maxTotalPoints: q.maxTotalPoints,
    maxInteractiveCharts: q.maxInteractiveCharts,
    maxInteractivePoints: q.maxInteractivePoints,
    maxDaInflightPoints: q.maxDaInflightPoints,
    passivePoints: localCfg.passivePoints,
    frameBudget: localCfg.frameBudget,
    svgCeiling: localCfg.svgCeiling,
  });
}

export function readTelemetrySnapshot() {
  const q = readQuota();
  const { sharedMemory } = q;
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

  return Object.freeze({
    ts: Date.now(),
    da_plans_active: q.daPlansActive,
    da_chunks_inflight: q.daChunksInflight,
    da_points_inflight: q.daPointsInflight,
    vis_charts_mounted: q.visChartsMounted,
    vis_charts_interactive: q.visChartsInteractive,
    vis_charts_passive: passiveCount,
    vis_points_retained: q.visPointsRetained,
    total_points_live: q.daPointsInflight + q.visPointsRetained,
    vis_memory_bytes: memBytes,
    gov_compactions_total: q.compactions,
    gov_backpressure_stalls_total: q.stalls,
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
    if (i > 0 && now() - t0 + inst.estMs() > localCfg.frameBudget) {
      deferredFramesTotal += dirtyQueue.size;
      break;
    }
    dirtyQueue.delete(inst);
    if (!inst.isSelf()) paintedAppChart = true;
    inst.paint();
    if (now() - t0 >= localCfg.frameBudget && dirtyQueue.size > 0) {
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
  const maxTotal = getMaxTotalPoints(atomics);
  const live = () => getLivePoints(atomics);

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
  if (getInteractiveCharts(atomics) >= getInteractiveChartCap(atomics)) return;

  const waiting = [...registry.values()]
    .filter((c) => c.tier === "passive")
    .sort((a, b) => {
      if (a.isSelf() !== b.isSelf()) return a.isSelf() ? 1 : -1;
      return b.lastTouch - a.lastTouch;
    });

  for (const cand of waiting) {
    if (!tryClaimInteractiveSlot(atomics)) break;
    cand.setTier("interactive");
    schedulePaint(cand);
  }
}

/** @param {ManagedChart} target */
export function promoteToInteractive(target) {
  const { atomics } = ensureQuotaLedger();
  target.lastTouch = bumpTouchClock();
  if (target.tier === "interactive") return;

  const maxInter = getInteractiveChartCap(atomics);
  if (maxInter <= 0) return;

  while (getInteractiveCharts(atomics) >= maxInter) {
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
    releaseInteractiveSlot(atomics);
    victim.compact(localCfg.passivePoints);
    demotionsTotal += 1;
    schedulePaint(victim);
  }

  if (tryClaimInteractiveSlot(atomics)) {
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
    setQuotaLimits(patch);
    if (typeof patch.passivePoints === "number" && patch.passivePoints >= 64) {
      localCfg.passivePoints = Math.trunc(patch.passivePoints);
    }
    if (typeof patch.frameBudget === "number" && patch.frameBudget > 0) {
      localCfg.frameBudget = patch.frameBudget;
    }
    if (typeof patch.svgCeiling === "number" && patch.svgCeiling >= 0) {
      localCfg.svgCeiling = Math.trunc(patch.svgCeiling);
    }

    let actualInter = 0;
    for (const c of registry.values()) {
      if (c.tier === "interactive") actualInter += 1;
    }
    setInteractiveCharts(actualInter, atomics);
    const capInter = getInteractiveChartCap(atomics);
    while (getInteractiveCharts(atomics) > capInter) {
      const oldest = [...registry.values()]
        .filter((c) => c.tier === "interactive")
        .sort((a, b) => a.lastTouch - b.lastTouch)[0];
      if (!oldest) break;
      oldest.setTier("passive");
      releaseInteractiveSlot(atomics);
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
    const heartbeatMs = Math.max(sampleMs + 16, opts.heartbeatMs ?? 1000);
    const t0 = Date.now();
    /** @type {Array<ReturnType<typeof readTelemetrySnapshot>>} */
    const queue = [readTelemetrySnapshot()];
    /** @type {((v?: undefined) => void) | null} */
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
            wake = r;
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
    mounted: raw.vis_charts_mounted,
    interactive: raw.vis_charts_interactive,
    passive: raw.vis_charts_passive,
    hibernated,
    retainedPoints: raw.vis_points_retained,
    inflightPoints: raw.da_points_inflight,
    livePoints: raw.total_points_live,
    memoryBytes: raw.vis_memory_bytes,
    compactions: raw.gov_compactions_total,
    stalls: raw.gov_backpressure_stalls_total,
    promotions: raw.vis_governor_promotions_total,
    demotions: raw.vis_governor_demotions_total,
    frameLastMs: a.frameLastMs || raw.vis_frame_last_ms,
    frameP95Ms: a.frameP95Ms || raw.vis_frame_p95_ms,
    frameDeferred: a.frameDeferred,
    pressure: loopPressure(),
    sharedMemory: raw.sharedMemory,
    budget: raw.budget,
  });
}

/**
 * Stream live governor telemetry frames for self-hosted HUD visualization.
 * @param {Parameters<typeof telemetry.stream>[0]} [opts]
 */
export function stream(opts) {
  return telemetry.stream(opts);
}
