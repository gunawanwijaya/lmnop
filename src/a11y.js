// @ts-check

const PRESSURE_TAG = Symbol.for("lmnop.pressure");
const FRAME_RING = 64;

/** @type {import("./a11y.d.ts").PressureLevel} */
let currentPressure = 0;

/** @type {Set<() => void>} */
const pressureListeners = new Set();

/** @param {unknown} level @returns {import("./a11y.d.ts").PressureLevel} */
function clampPressure(level) {
  if (level === 0 || level === 1 || level === 2 || level === 3) return level;
  if (typeof level === "number" && Number.isFinite(level)) {
    const n = Math.trunc(level);
    if (n <= 0) return 0;
    if (n >= 3) return 3;
    return /** @type {import("./a11y.d.ts").PressureLevel} */ (n);
  }
  return 0;
}

/** @param {import("./a11y.d.ts").PressureLevel} [level] */
export function pressure(level) {
  if (level !== undefined) {
    const next = clampPressure(level);
    if (next !== currentPressure) {
      currentPressure = next;
      const host = /** @type {Record<symbol, import("./a11y.d.ts").PressureLevel>} */ (
        /** @type {unknown} */ (globalThis)
      );
      host[PRESSURE_TAG] = next;
      for (const fn of [...pressureListeners]) fn();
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

// Frame budget scheduler (on-demand rAF, zero idle ticks, Tier 2 -> 30fps, Tier 3 -> freeze low)
/** @type {Array<{ task: (leftMs: number) => void, prio: 0 | 1 | 2 }>} */
const frameQueue = [];
let rafId = 0;
let vsyncTick = 0;
let lastFrameMs = 0;
let frameDeferred = 0;
const frameTimes = new Float64Array(FRAME_RING);
let frameIdx = 0;
let frameCount = 0;
const DEFAULT_FRAME_BUDGET_MS = 8;

const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** @param {import("./a11y.d.ts").FramePriority | undefined} p @returns {0 | 1 | 2} */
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
 * @param {import("./a11y.d.ts").FrameOptions} [opts]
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

// Shared viewport, document visibility & media query watcher
/**
 * @typedef {{
 *   el: Element,
 *   onChange: (st: import("./a11y.d.ts").WatchState) => void,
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
let reducedMotion = false;
let highContrast = false;
/** @type {MediaQueryList | null} */
let rmQuery = null;
/** @type {MediaQueryList | null} */
let hcQuery = null;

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
    reducedMotion,
    highContrast,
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

const onMediaChange = () => {
  reducedMotion = Boolean(rmQuery?.matches);
  highContrast = Boolean(hcQuery?.matches);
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
  const win = doc?.defaultView ?? /** @type {any} */ (globalThis);
  if (typeof win.matchMedia === "function" && !rmQuery) {
    rmQuery = win.matchMedia("(prefers-reduced-motion: reduce)");
    hcQuery = win.matchMedia("(prefers-contrast: more)");
    reducedMotion = Boolean(rmQuery?.matches);
    highContrast = Boolean(hcQuery?.matches);
    rmQuery?.addEventListener?.("change", onMediaChange);
    hcQuery?.addEventListener?.("change", onMediaChange);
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
  rmQuery?.removeEventListener?.("change", onMediaChange);
  hcQuery?.removeEventListener?.("change", onMediaChange);
  rmQuery = null;
  hcQuery = null;
}

/**
 * Observe element intersection, document visibility, and accessibility media queries.
 * @param {Element} el
 * @param {(state: import("./a11y.d.ts").WatchState) => void} onChange
 * @param {import("./a11y.d.ts").WatchOptions} [opts]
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

// Frame-coalesced pointer, touch pinch, wheel & keyboard gesture helper
/**
 * Attach frame-coalesced pan, pinch-zoom, wheel, and keyboard handlers with cached bounds.
 * @param {HTMLElement} el
 * @param {import("./a11y.d.ts").GestureHandlers} handlers
 * @param {import("./a11y.d.ts").GestureOptions} [opts]
 * @returns {() => void}
 */
export function gesture(el, handlers, opts = {}) {
  if (opts.signal?.aborted) return () => {};
  const ctrl = new AbortController();
  const sig = opts.signal ? AbortSignal.any([ctrl.signal, opts.signal]) : ctrl.signal;

  let width = el.clientWidth || 520;
  let height = el.clientHeight || 210;

  /** @type {ResizeObserver | null} */
  let ro = null;
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (!cr) return;
      if (cr.width > 0) width = cr.width;
      if (cr.height > 0) height = cr.height;
    });
    ro.observe(el);
  }

  /** @type {Map<number, { x: number, y: number }>} */
  const pointers = new Map();
  let lastPinchDist = 0;
  /** @type {{ pointerId: number, x: number, y: number } | null} */
  let primaryDrag = null;
  let lastTapAt = 0;

  /** @type {import("./a11y.d.ts").GesturePoint | null} */
  let pendingMove = null;
  /** @type {import("./a11y.d.ts").GesturePan | null} */
  let pendingPan = null;
  /** @type {import("./a11y.d.ts").GestureZoom | null} */
  let pendingZoom = null;
  let flushScheduled = false;

  const flushGestures = () => {
    flushScheduled = false;
    if (sig.aborted) return;
    if (pendingZoom && handlers.onZoom) {
      const z = pendingZoom;
      pendingZoom = null;
      handlers.onZoom(z);
    }
    if (pendingPan && handlers.onPan) {
      const p = pendingPan;
      pendingPan = null;
      handlers.onPan(p);
    }
    if (pendingMove && handlers.onMove) {
      const m = pendingMove;
      pendingMove = null;
      handlers.onMove(m);
    }
  };

  const scheduleFlush = () => {
    if (flushScheduled) return;
    flushScheduled = true;
    frame(flushGestures, { priority: "high", signal: sig });
  };

  const refreshBounds = () => {
    if (typeof el.getBoundingClientRect !== "function") return { left: 0, top: 0 };
    const r = el.getBoundingClientRect();
    if (r.width > 0) width = r.width;
    if (r.height > 0) height = r.height;
    return r;
  };

  el.addEventListener(
    "pointerdown",
    (ev) => {
      if (sig.aborted) return;
      const bounds = refreshBounds();
      handlers.onActivate?.(ev, { width, height });

      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size === 2) {
        const pts = [...pointers.values()];
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        primaryDrag = null;
      } else if (pointers.size === 1) {
        primaryDrag = { pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY };
        const now = nowMs();
        if (now - lastTapAt < 300) {
          lastTapAt = 0;
          handlers.onReset?.();
        } else {
          lastTapAt = now;
        }
      }
      el.setPointerCapture?.(ev.pointerId);
      void bounds;
    },
    { signal: sig },
  );

  el.addEventListener(
    "pointermove",
    (ev) => {
      if (sig.aborted) return;
      const rect =
        typeof el.getBoundingClientRect === "function"
          ? el.getBoundingClientRect()
          : { left: 0, top: 0 };
      const localX = ev.clientX - rect.left;
      const localY = ev.clientY - rect.top;

      if (pointers.has(ev.pointerId)) {
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      }

      if (pointers.size >= 2) {
        const pts = [...pointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const midX = (pts[0].x + pts[1].x) * 0.5 - rect.left;
        const midY = (pts[0].y + pts[1].y) * 0.5 - rect.top;
        if (lastPinchDist > 4 && dist > 4) {
          const factor = lastPinchDist / dist;
          pendingZoom = { factor, localX: midX, localY: midY, width, height };
        }
        lastPinchDist = dist;
        scheduleFlush();
        return;
      }

      if (primaryDrag && primaryDrag.pointerId === ev.pointerId) {
        const dx = ev.clientX - primaryDrag.x;
        const dy = ev.clientY - primaryDrag.y;
        primaryDrag.x = ev.clientX;
        primaryDrag.y = ev.clientY;
        if (dx !== 0 || dy !== 0) {
          pendingPan = {
            dx,
            dy,
            pointerId: ev.pointerId,
            mode: ev.pointerType === "mouse" && ev.buttons === 0 ? "scrub" : "pan",
          };
        }
      }

      pendingMove = {
        clientX: ev.clientX,
        clientY: ev.clientY,
        localX,
        localY,
        width,
        height,
      };
      scheduleFlush();
    },
    { signal: sig },
  );

  const onPointerEnd = (/** @type {PointerEvent} */ ev) => {
    pointers.delete(ev.pointerId);
    if (pointers.size < 2) lastPinchDist = 0;
    if (primaryDrag?.pointerId === ev.pointerId) primaryDrag = null;
    try {
      el.releasePointerCapture?.(ev.pointerId);
    } catch {
      // Ignore if pointer capture was never acquired
    }
  };

  el.addEventListener("pointerup", onPointerEnd, { signal: sig });
  el.addEventListener("pointercancel", onPointerEnd, { signal: sig });

  el.addEventListener(
    "pointerleave",
    () => {
      pendingMove = null;
      handlers.onLeave?.();
    },
    { signal: sig },
  );

  el.addEventListener(
    "dblclick",
    () => {
      handlers.onReset?.();
    },
    { signal: sig },
  );

  el.addEventListener(
    "wheel",
    (ev) => {
      if (sig.aborted) return;
      const rect =
        typeof el.getBoundingClientRect === "function"
          ? el.getBoundingClientRect()
          : { left: 0, top: 0 };
      const localX = ev.clientX - rect.left;
      const localY = ev.clientY - rect.top;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) {
        if (!opts.allowDefaultWheel) ev.preventDefault();
        pendingZoom = {
          factor: ev.deltaY > 0 ? 1.2 : 0.82,
          localX,
          localY,
          width,
          height,
        };
        scheduleFlush();
      } else if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) {
        if (!opts.allowDefaultWheel) ev.preventDefault();
        const delta = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
        pendingPan = { dx: -delta, dy: 0, pointerId: -1, mode: "pan" };
        scheduleFlush();
      }
    },
    { passive: false, signal: sig },
  );

  el.addEventListener(
    "keydown",
    (ev) => {
      if (!sig.aborted) handlers.onKey?.(ev);
    },
    { signal: sig },
  );

  const cleanup = () => {
    ro?.disconnect();
    ro = null;
    pointers.clear();
    primaryDrag = null;
    pendingMove = null;
    pendingPan = null;
    pendingZoom = null;
    flushScheduled = false;
    ctrl.abort();
  };

  sig.addEventListener("abort", cleanup, { once: true });
  return cleanup;
}

// Reparent-safe Custom Element factory
/**
 * Register a Custom Element class with microtask-deferred teardown safe across DOM moves.
 * @param {string} tagName
 */
export function defineElement(tagName) {
  const ce = globalThis.customElements;
  if (!ce || ce.get(tagName)) return;
  const Base = globalThis.HTMLElement ?? class {};
  class LmnopElement extends Base {
    /** @type {(() => void) | null} */
    _teardown = null;
    _detaching = false;

    connectedCallback() {
      this._detaching = false;
    }

    disconnectedCallback() {
      this._detaching = true;
      queueMicrotask(() => {
        if (this._detaching && !this.isConnected) {
          this._teardown?.();
        }
      });
    }
  }
  ce.define(tagName, LmnopElement);
}

// Rate-limited singleton aria-live announcer
/** @type {HTMLElement | null} */
let livePolite = null;
/** @type {HTMLElement | null} */
let liveAssertive = null;
let lastAnnounceAt = Number.NEGATIVE_INFINITY;

/** @param {"polite" | "assertive"} politeness */
function ensureLiveRegion(politeness) {
  const doc = globalThis.document;
  if (!doc?.body) return null;
  const existing = politeness === "assertive" ? liveAssertive : livePolite;
  if (existing?.isConnected) return existing;

  const region = doc.createElement("div");
  region.setAttribute("role", "status");
  region.setAttribute("aria-live", politeness);
  region.setAttribute("aria-atomic", "true");
  region.style.position = "fixed";
  region.style.width = "1px";
  region.style.height = "1px";
  region.style.overflow = "hidden";
  region.style.clipPath = "inset(50%)";
  region.style.whiteSpace = "nowrap";
  doc.body.append(region);

  if (politeness === "assertive") liveAssertive = region;
  else livePolite = region;
  return region;
}

/**
 * Announce a status string via a throttled live region so high-rate streams never flood AT.
 * @param {string} text
 * @param {import("./a11y.d.ts").AnnounceOptions} [opts]
 */
export function announce(text, opts = {}) {
  const politeness = opts.politeness === "assertive" ? "assertive" : "polite";
  const cooldownMs =
    typeof opts.cooldownMs === "number" && opts.cooldownMs >= 0 ? opts.cooldownMs : 1500;
  const t = nowMs();
  if (politeness !== "assertive" && t - lastAnnounceAt < cooldownMs) return;
  lastAnnounceAt = t;

  const el = ensureLiveRegion(politeness);
  if (!el) return;
  el.textContent = "";
  queueMicrotask(() => {
    if (el.isConnected) el.textContent = text;
  });
}

/** @returns {import("./a11y.d.ts").A11ySnapshot} */
export function inspect() {
  let p95 = 0;
  if (frameCount > 0) {
    const sorted = Array.from(frameTimes.subarray(0, frameCount)).sort((a, b) => a - b);
    p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
  }
  return Object.freeze({
    pressure: currentPressure,
    tabVisible,
    reducedMotion,
    highContrast,
    frameLastMs: Number(lastFrameMs.toFixed(2)),
    frameP95Ms: Number(p95.toFixed(2)),
    frameDeferred,
    watchedElements: watched.size,
  });
}

export const a11y = /* @__PURE__ */ Object.freeze({
  frame,
  watch,
  gesture,
  defineElement,
  announce,
  pressure,
  inspect,
});
