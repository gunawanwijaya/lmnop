// @ts-check

const PRESSURE_TAG = Symbol.for("lmnop.pressure");
const FRAME_RING = 64;
const DEFAULT_FRAME_BUDGET_MS = 6;

/** @type {import("./scheduler.d.ts").PressureLevel} */
let currentPressure = 0;

/** @type {Array<{ task: () => void, prio: 0 | 1 | 2 }>} */
const measureQueue = [];
/** @type {Array<{ task: (leftMs: number) => void, prio: 0 | 1 | 2 }>} */
const frameQueue = [];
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
      if (next < 3 && (measureQueue.length > 0 || frameQueue.length > 0)) scheduleFlush();
    }
  }
  return currentPressure;
}

/** @param {import("./scheduler.d.ts").FramePriority | undefined} p @returns {0 | 1 | 2} */
function prioRank(p) {
  if (p === "high") return 0;
  if (p === "low") return 2;
  return 1;
}

/** @param {() => number} [clockFn] */
export function flush(clockFn = defaultNowMs) {
  rafId = 0;
  vsyncTick += 1;

  if (currentPressure === 2 && vsyncTick % 2 === 1) {
    if (measureQueue.length > 0 || frameQueue.length > 0) scheduleFlush();
    return;
  }

  const t0 = clockFn();
  const budgetMs = currentPressure >= 3 ? 4 : DEFAULT_FRAME_BUDGET_MS;

  if (measureQueue.length > 0) {
    const reads = measureQueue.splice(0);
    reads.sort((a, b) => a.prio - b.prio);
    for (let i = 0; i < reads.length; i += 1) reads[i].task();
  }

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
    if (ranAny && clockFn() - t0 >= budgetMs) {
      deferred.push(item, ...frameQueue.splice(0));
      frameDeferred += deferred.length;
      break;
    }
    ranAny = true;
    item.task(Math.max(0, budgetMs - (clockFn() - t0)));
  }

  for (let i = 0; i < deferred.length; i += 1) frameQueue.push(deferred[i]);

  if (ranAny) {
    lastFrameMs = clockFn() - t0;
    frameTimes[frameIdx] = lastFrameMs;
    frameIdx = (frameIdx + 1) % FRAME_RING;
    if (frameCount < FRAME_RING) frameCount += 1;
  }

  const hasRunnable =
    measureQueue.length > 0 ||
    (frameQueue.length > 0 && !(currentPressure === 3 && frameQueue.every((x) => x.prio === 2)));
  if (hasRunnable) scheduleFlush();
}

function scheduleFlush() {
  if (rafId === 0 && typeof requestAnimationFrame === "function") {
    rafId = requestAnimationFrame(() => flush());
  }
}

function cancelRafIfEmpty() {
  if (
    measureQueue.length === 0 &&
    frameQueue.length === 0 &&
    rafId !== 0 &&
    typeof cancelAnimationFrame === "function"
  ) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

/**
 * Schedule a DOM-read callback executed before `mutate`/`frame` writes in the next rAF.
 * @param {() => void} task
 * @param {import("./scheduler.d.ts").FrameOptions} [opts]
 * @returns {() => void}
 */
export function measure(task, opts = {}) {
  if (opts.signal?.aborted) return () => {};
  const entry = { task, prio: prioRank(opts.priority) };
  if (typeof requestAnimationFrame !== "function") {
    task();
    return () => {};
  }
  measureQueue.push(entry);
  scheduleFlush();
  const cancel = () => {
    const idx = measureQueue.indexOf(entry);
    if (idx !== -1) measureQueue.splice(idx, 1);
    cancelRafIfEmpty();
  };
  opts.signal?.addEventListener("abort", cancel, { once: true });
  return cancel;
}

/**
 * Schedule a 6ms time-sliced DOM-write callback.
 * @param {(budgetLeftMs: number) => void} task
 * @param {import("./scheduler.d.ts").FrameOptions} [opts]
 * @returns {() => void}
 */
export function mutate(task, opts = {}) {
  if (opts.signal?.aborted) return () => {};
  const entry = { task, prio: prioRank(opts.priority) };
  if (typeof requestAnimationFrame !== "function") {
    task(DEFAULT_FRAME_BUDGET_MS);
    return () => {};
  }
  frameQueue.push(entry);
  scheduleFlush();
  const cancel = () => {
    const idx = frameQueue.indexOf(entry);
    if (idx !== -1) frameQueue.splice(idx, 1);
    cancelRafIfEmpty();
  };
  opts.signal?.addEventListener("abort", cancel, { once: true });
  return cancel;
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
