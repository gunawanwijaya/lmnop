// @ts-check

const PRESSURE_TAG = Symbol.for("lmnop.pressure");
const FRAME_RING = 64;
const DEFAULT_FRAME_BUDGET_MS = 8;

/** @type {import("./loop.d.ts").PressureLevel} */
let currentPressure = 0;

/** @type {Array<{ task: (leftMs: number) => void, prio: 0 | 1 | 2 }>} */
const frameQueue = [];
let rafId = 0;
let vsyncTick = 0;
let lastFrameMs = 0;
let frameDeferred = 0;
const frameTimes = new Float64Array(FRAME_RING);
let frameIdx = 0;
let frameCount = 0;

const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** @param {unknown} level @returns {import("./loop.d.ts").PressureLevel} */
function clampPressure(level) {
  if (level === 0 || level === 1 || level === 2 || level === 3) return level;
  if (typeof level === "number" && Number.isFinite(level)) {
    const n = Math.trunc(level);
    if (n <= 0) return 0;
    if (n >= 3) return 3;
    return /** @type {import("./loop.d.ts").PressureLevel} */ (n);
  }
  return 0;
}

/** @param {import("./loop.d.ts").PressureLevel} [level] */
export function pressure(level) {
  if (level !== undefined) {
    const next = clampPressure(level);
    if (next !== currentPressure) {
      currentPressure = next;
      const host = /** @type {Record<symbol, import("./loop.d.ts").PressureLevel>} */ (
        /** @type {unknown} */ (globalThis)
      );
      host[PRESSURE_TAG] = next;
      if (
        next < 3 &&
        frameQueue.length > 0 &&
        rafId === 0 &&
        typeof requestAnimationFrame === "function"
      ) {
        rafId = requestAnimationFrame(flushFrameQueue);
      }
    }
  }
  return currentPressure;
}

/** @param {import("./loop.d.ts").FramePriority | undefined} p @returns {0 | 1 | 2} */
function prioRank(p) {
  if (p === "high") return 0;
  if (p === "low") return 2;
  return 1;
}

function flushFrameQueue() {
  rafId = 0;
  vsyncTick += 1;

  if (currentPressure === 2 && vsyncTick % 2 === 1) {
    if (frameQueue.length > 0 && typeof requestAnimationFrame === "function") {
      rafId = requestAnimationFrame(flushFrameQueue);
    }
    return;
  }

  const t0 = nowMs();
  const budgetMs = currentPressure >= 3 ? 4 : currentPressure === 2 ? 6 : DEFAULT_FRAME_BUDGET_MS;

  frameQueue.sort((a, b) => a.prio - b.prio);

  /** @type {Array<{ task: (leftMs: number) => void, prio: 0 | 1 | 2 }>} */
  const deferred = [];
  let ranAny = false;

  while (frameQueue.length > 0) {
    const item = /** @type {{ task: (leftMs: number) => void, prio: 0 | 1 | 2 }} */ (
      frameQueue.shift()
    );
    if (currentPressure === 3 && item.prio === 2) {
      deferred.push(item);
      continue;
    }
    const elapsed = nowMs() - t0;
    if (ranAny && item.prio > 0 && elapsed + 0.5 > budgetMs) {
      deferred.push(item);
      frameDeferred += 1;
      continue;
    }
    ranAny = true;
    item.task(Math.max(0, budgetMs - (nowMs() - t0)));
    if (frameQueue.length > 0 && nowMs() - t0 >= budgetMs) {
      deferred.push(...frameQueue.splice(0));
      frameDeferred += deferred.length;
      break;
    }
  }

  for (let i = 0; i < deferred.length; i += 1) frameQueue.push(deferred[i]);

  if (ranAny) {
    lastFrameMs = nowMs() - t0;
    frameTimes[frameIdx] = lastFrameMs;
    frameIdx = (frameIdx + 1) % FRAME_RING;
    if (frameCount < FRAME_RING) frameCount += 1;
  }

  const hasRunnable =
    frameQueue.length > 0 && !(currentPressure === 3 && frameQueue.every((x) => x.prio === 2));
  if (hasRunnable && typeof requestAnimationFrame === "function") {
    rafId = requestAnimationFrame(flushFrameQueue);
  }
}

/**
 * Schedule a frame-budgeted callback.
 * @param {(budgetLeftMs: number) => void} task
 * @param {import("./loop.d.ts").FrameOptions} [opts]
 * @returns {() => void}
 */
export function frame(task, opts = {}) {
  if (opts.signal?.aborted) return () => {};
  const entry = { task, prio: prioRank(opts.priority) };

  if (typeof requestAnimationFrame !== "function") {
    task(DEFAULT_FRAME_BUDGET_MS);
    return () => {};
  }

  frameQueue.push(entry);
  if (rafId === 0) {
    rafId = requestAnimationFrame(flushFrameQueue);
  }

  const cancel = () => {
    const idx = frameQueue.indexOf(entry);
    if (idx !== -1) frameQueue.splice(idx, 1);
    if (frameQueue.length === 0 && rafId !== 0 && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  opts.signal?.addEventListener("abort", cancel, { once: true });
  return cancel;
}

// Shared viewport & document visibility watcher
/**
 * @typedef {{
 *   el: Element,
 *   onChange: (st: import("./loop.d.ts").WatchState) => void,
 *   visible: boolean,
 *   stop: () => void,
 * }} WatchRecord
 */

/** @type {Map<Element, WatchRecord>} */
const watched = new Map();
/** @type {IntersectionObserver | null} */
let sharedIo = null;
/** @type {Document | null} */
let boundDoc = null;
let tabVisible = true;

function readTabVisible() {
  const doc = globalThis.document;
  if (!doc) return true;
  return doc.visibilityState !== "hidden";
}

/** @param {boolean} isVis */
function computeWatchState(isVis) {
  return {
    visible: isVis,
    tabVisible,
    active: isVis && tabVisible,
  };
}

function notifyAllWatchers() {
  for (const rec of watched.values()) {
    rec.onChange(computeWatchState(rec.visible));
  }
}

const onDocVisibility = () => {
  const next = readTabVisible();
  if (next === tabVisible) return;
  tabVisible = next;
  notifyAllWatchers();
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

function teardownWatchEnvironmentIfIdle() {
  if (watched.size > 0) return;
  if (sharedIo) {
    sharedIo.disconnect();
    sharedIo = null;
  }
  if (boundDoc) {
    boundDoc.removeEventListener("visibilitychange", onDocVisibility);
    boundDoc = null;
  }
}

/**
 * Observe element intersection and document visibility.
 * @param {Element} el
 * @param {(state: import("./loop.d.ts").WatchState) => void} onChange
 * @param {import("./loop.d.ts").WatchOptions} [opts]
 * @returns {() => void}
 */
export function watch(el, onChange, opts = {}) {
  if (opts.signal?.aborted) return () => {};
  ensureWatchEnvironment();

  const prev = watched.get(el);
  if (prev) prev.stop();

  /** @type {WatchRecord} */
  const rec = {
    el,
    onChange,
    visible: true,
    stop: () => {
      watched.delete(el);
      sharedIo?.unobserve(el);
      opts.signal?.removeEventListener("abort", rec.stop);
      teardownWatchEnvironmentIfIdle();
    },
  };

  watched.set(el, rec);
  sharedIo?.observe(el);
  opts.signal?.addEventListener("abort", rec.stop, { once: true });
  onChange(computeWatchState(true));
  return rec.stop;
}

/** @returns {import("./loop.d.ts").LoopSnapshot} */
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

export const loop = /* @__PURE__ */ Object.freeze({
  frame,
  pressure,
  watch,
  inspect,
});
