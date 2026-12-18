// @ts-check
import { offSignalAbort, onSignalAbort } from "./_shared.js";

const NOOP = () => {};

const PRESSURE_TAG = Symbol.for("lmnop.pressure");
const FRAME_RING = 64;
const DEFAULT_FRAME_BUDGET_MS = 6;

/** @type {import("./scheduler.d.ts").PressureLevel} */
let currentPressure = 0;

/** @typedef {{ task: () => void, prio: 0 | 1 | 2, dead: boolean, done: () => void }} MeasureEntry */
/** @typedef {{ task: (leftMs: number) => void, prio: 0 | 1 | 2, dead: boolean, done: () => void }} FrameEntry */
/** @type {MeasureEntry[]} */
const measureQueue = [];
/** @type {FrameEntry[]} */
const frameQueue = [];
let liveQueued = 0;
let rafId = 0;
let vsyncTick = 0;
let lastFrameMs = 0;
let frameDeferred = 0;
const frameTimes = new Float64Array(FRAME_RING);
let frameIdx = 0;
let frameCount = 0;

const defaultNowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** @param {unknown} level @returns {import("./scheduler.d.ts").PressureLevel} */
function clampPressure(level) {
  if (level === 0 || level === 1 || level === 2 || level === 3) return level;
  if (typeof level === "number" && Number.isFinite(level)) {
    const n = Math.trunc(level);
    if (n <= 0) return 0;
    if (n >= 3) return 3;
    return /** @type {import("./scheduler.d.ts").PressureLevel} */ (n);
  }
  return 0;
}

/** @param {import("./scheduler.d.ts").PressureLevel} [level] */
export function pressure(level) {
  if (level !== undefined) {
    const next = clampPressure(level);
    if (next !== currentPressure) {
      currentPressure = next;
      if (next === 2) vsyncTick = 0;
      const host = /** @type {Record<symbol, import("./scheduler.d.ts").PressureLevel>} */ (
        /** @type {unknown} */ (globalThis)
      );
      host[PRESSURE_TAG] = next;
      if (next < 3 && liveQueued > 0) scheduleFlush();
    }
  }
  return currentPressure;
}

/** @param {import("./scheduler.d.ts").FramePriority | undefined} p @returns {0 | 1 | 2} */
function prioRank(p) {
  if (p === undefined || p === "normal") return 1;
  if (p === "high") return 0;
  if (p === "low") return 2;
  throw new TypeError(`scheduler: invalid priority "${String(p)}"`);
}

/** @param {() => number} [clockFn] */
export function flush(clockFn = defaultNowMs) {
  rafId = 0;
  vsyncTick += 1;

  if (currentPressure === 2 && vsyncTick % 2 === 1) {
    if (liveQueued > 0) scheduleFlush();
    return;
  }

  const t0 = clockFn();
  const budgetMs = currentPressure >= 3 ? 4 : DEFAULT_FRAME_BUDGET_MS;

  const reads = measureQueue.splice(0);
  if (reads.length > 1) reads.sort((a, b) => a.prio - b.prio);

  const batch = frameQueue.splice(0);
  if (batch.length > 1) batch.sort((a, b) => a.prio - b.prio);

  /** @type {FrameEntry[]} */
  const deferred = [];
  let ranAny = false;

  try {
    while (reads.length > 0) {
      const r = /** @type {MeasureEntry} */ (reads.shift());
      if (r.dead) continue;
      r.dead = true;
      liveQueued -= 1;
      r.done();
      r.task();
    }

    while (batch.length > 0) {
      const item = /** @type {FrameEntry} */ (batch.shift());
      if (item.dead) continue;
      if (currentPressure === 3 && item.prio === 2) {
        deferred.push(item);
        continue;
      }
      if (ranAny && clockFn() - t0 >= budgetMs) {
        deferred.push(item, ...batch.splice(0));
        frameDeferred += deferred.length;
        break;
      }
      ranAny = true;
      item.dead = true;
      liveQueued -= 1;
      item.done();
      item.task(Math.max(0, budgetMs - (clockFn() - t0)));
    }
  } finally {
    if (reads.length > 0) measureQueue.unshift(...reads);
    if (deferred.length > 0 || batch.length > 0) frameQueue.push(...deferred, ...batch);

    if (ranAny) {
      lastFrameMs = clockFn() - t0;
      frameTimes[frameIdx] = lastFrameMs;
      frameIdx = (frameIdx + 1) % FRAME_RING;
      if (frameCount < FRAME_RING) frameCount += 1;
    }

    const hasRunnable =
      measureQueue.some((x) => !x.dead) ||
      frameQueue.some((x) => !x.dead && !(currentPressure === 3 && x.prio === 2));
    if (hasRunnable) scheduleFlush();
  }
}

function scheduleFlush() {
  if (rafId === 0 && typeof requestAnimationFrame === "function") {
    rafId = requestAnimationFrame(() => flush());
  }
}

function cancelRafIfEmpty() {
  if (liveQueued === 0) {
    measureQueue.length = 0;
    frameQueue.length = 0;
    if (rafId !== 0 && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }
}

/**
 * @template TTask
 * @param {Array<{ task: TTask, prio: 0 | 1 | 2, dead: boolean, done: () => void }>} queue
 * @param {TTask} task
 * @param {0 | 1 | 2} prio
 * @param {AbortSignal | undefined} sig
 */
function pushTask(queue, task, prio, sig) {
  const entry = { task, prio, dead: false, done: NOOP };
  queue.push(entry);
  liveQueued += 1;
  scheduleFlush();
  const cancel = () => {
    if (!entry.dead) {
      entry.dead = true;
      liveQueued -= 1;
      entry.done();
      cancelRafIfEmpty();
    }
  };
  if (sig) {
    entry.done = () => offSignalAbort(sig, cancel);
    onSignalAbort(sig, cancel);
  }
  return cancel;
}

/**
 * Schedule a DOM-read callback executed before `mutate`/`frame` writes in the next rAF.
 * @param {() => void} task
 * @param {import("./scheduler.d.ts").FrameOptions} [opts]
 * @returns {() => void}
 */
export function measure(task, opts = {}) {
  if (typeof task !== "function")
    throw new TypeError("scheduler.measure(task): task must be a function");
  const prio = prioRank(opts.priority);
  if (opts.signal?.aborted) return NOOP;
  if (typeof requestAnimationFrame !== "function") {
    task();
    return NOOP;
  }
  return pushTask(measureQueue, task, prio, opts.signal);
}

/**
 * Schedule a 6ms time-sliced DOM-write callback.
 * @param {(budgetLeftMs: number) => void} task
 * @param {import("./scheduler.d.ts").FrameOptions} [opts]
 * @returns {() => void}
 */
export function mutate(task, opts = {}) {
  if (typeof task !== "function")
    throw new TypeError("scheduler.mutate(task): task must be a function");
  const prio = prioRank(opts.priority);
  if (opts.signal?.aborted) return NOOP;
  if (typeof requestAnimationFrame !== "function") {
    task(DEFAULT_FRAME_BUDGET_MS);
    return NOOP;
  }
  return pushTask(frameQueue, task, prio, opts.signal);
}

export const frame = mutate;

/** @typedef {{ el: Element, onChange: (st: import("./scheduler.d.ts").WatchState) => void, visible: boolean, stop: () => void }} WatchRecord */
/** @type {Map<Element, WatchRecord>} */
const watched = new Map();
/** @type {IntersectionObserver | null} */
let sharedIo = null;
/** @type {Document | null} */
let boundDoc = null;
let tabVisible = true;

function readTabVisible() {
  const doc = globalThis.document;
  return doc?.visibilityState !== "hidden";
}

/** @param {boolean} isVis */
const computeWatchState = (isVis) => ({ visible: isVis, tabVisible, active: isVis && tabVisible });

const onDocVisibility = () => {
  const next = readTabVisible();
  if (next === tabVisible) return;
  tabVisible = next;
  for (const rec of watched.values()) rec.onChange(computeWatchState(rec.visible));
};

function ensureWatchEnvironment() {
  const doc = globalThis.document;
  if (doc && boundDoc !== doc) {
    boundDoc?.removeEventListener("visibilitychange", onDocVisibility);
    doc.addEventListener("visibilitychange", onDocVisibility);
    boundDoc = doc;
    tabVisible = readTabVisible();
  }
  if (!sharedIo && typeof IntersectionObserver === "function") {
    sharedIo = new IntersectionObserver((entries) => {
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        const rec = watched.get(entry.target);
        if (!rec) continue;
        const nextVis = Boolean(entry.isIntersecting);
        if (nextVis !== rec.visible) {
          rec.visible = nextVis;
          rec.onChange(computeWatchState(nextVis));
        }
      }
    });
  }
}

/**
 * Observe element intersection and document visibility.
 * @param {Element} el
 * @param {(state: import("./scheduler.d.ts").WatchState) => void} onChange
 * @param {import("./scheduler.d.ts").WatchOptions} [opts]
 * @returns {() => void}
 */
export function watch(el, onChange, opts = {}) {
  if (!el || typeof el !== "object" || el.nodeType !== 1 || typeof onChange !== "function") {
    throw new TypeError("scheduler.watch(el, onChange): expected DOM Element and callback");
  }
  if (opts.signal?.aborted) return () => {};
  const prev = watched.get(el);
  if (prev) prev.stop();
  ensureWatchEnvironment();

  /** @type {WatchRecord} */
  const rec = {
    el,
    onChange,
    visible: true,
    stop: () => {
      watched.delete(el);
      sharedIo?.unobserve(el);
      opts.signal?.removeEventListener("abort", rec.stop);
      if (watched.size === 0) {
        sharedIo?.disconnect();
        sharedIo = null;
        boundDoc?.removeEventListener("visibilitychange", onDocVisibility);
        boundDoc = null;
      }
    },
  };

  watched.set(el, rec);
  sharedIo?.observe(el);
  opts.signal?.addEventListener("abort", rec.stop, { once: true });
  onChange(computeWatchState(true));
  return rec.stop;
}

/** @returns {import("./scheduler.d.ts").LoopSnapshot} */
export function inspect() {
  let p95 = 0;
  if (frameCount > 0) {
    const sorted = Array.from(frameTimes.subarray(0, frameCount)).sort((a, b) => a - b);
    p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  }
  return Object.freeze({
    pressure: currentPressure,
    tabVisible,
    frameLastMs: Number(lastFrameMs.toFixed(2)),
    frameP95Ms: Number(p95.toFixed(2)),
    frameDeferred,
    watchedElements: watched.size,
  });
}

export const scheduler = /* @__PURE__ */ Object.freeze({
  measure,
  mutate,
  frame,
  pressure,
  watch,
  flush,
  inspect,
});
