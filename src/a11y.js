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
  const deadzone = typeof opts.deadzone === "number" && opts.deadzone > 0 ? opts.deadzone : 0;
  const boundsCfg = opts.bounds;
  const inset = typeof boundsCfg?.inset === "number" && boundsCfg.inset >= 0 ? boundsCfg.inset : 0;
  const followMode = boundsCfg?.follow === "pointer" ? "pointer" : "pan";
  const pinchMode = opts.pinchMode ?? "all";
  const allowZoom = pinchMode === "all" || pinchMode === "zoom";
  const allowRotate = pinchMode === "all" || pinchMode === "rotate";
  const allowPinchPan = pinchMode === "all";
  const hasZoomBounds = opts.zoomBounds != null;
  const minZoom = typeof opts.zoomBounds?.min === "number" ? opts.zoomBounds.min : 0;
  const maxZoom = typeof opts.zoomBounds?.max === "number" ? opts.zoomBounds.max : Infinity;
  let panX = 0;
  let panY = 0;
  let zoomScale = 1;
  let lastPinchDist = 0;
  let lastPinchMidX = 0;
  let lastPinchMidY = 0;
  let lastPinchAngle = 0;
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
    if (pendingPan) {
      const p = pendingPan;
      pendingPan = null;
      if (handlers.onPan && (p.dx !== 0 || p.dy !== 0)) handlers.onPan(p);
    }
    if (pendingMove && handlers.onMove) {
      const m = pendingMove;
      pendingMove = null;
      handlers.onMove(m);
    }
  };

  const getLimits = () => {
    const maxX =
      typeof boundsCfg?.maxX === "number" ? boundsCfg.maxX : Math.max(0, width * 0.5 - inset);
    const maxY =
      typeof boundsCfg?.maxY === "number" ? boundsCfg.maxY : Math.max(0, height * 0.5 - inset);
    return { maxX, maxY };
  };

  /**
   * @param {number} dx
   * @param {number} dy
   * @param {number} pointerId
   * @param {"pan" | "scrub" | "pinch"} mode
   */
  const queuePan = (dx, dy, pointerId, mode) => {
    pendingPan = pendingPan
      ? { dx: pendingPan.dx + dx, dy: pendingPan.dy + dy, pointerId, mode }
      : { dx, dy, pointerId, mode };
  };

  /**
   * @param {number} dx
   * @param {number} dy
   * @param {number} pointerId
   * @param {"pan" | "scrub" | "pinch"} mode
   */
  const applyPanDelta = (dx, dy, pointerId, mode) => {
    if (!boundsCfg || mode === "scrub") {
      queuePan(dx, dy, pointerId, mode);
      return;
    }
    const { maxX, maxY } = getLimits();
    const nextX = Math.max(-maxX, Math.min(maxX, panX + dx));
    const nextY = Math.max(-maxY, Math.min(maxY, panY + dy));
    const appliedDx = nextX - panX;
    const appliedDy = nextY - panY;
    panX = nextX;
    panY = nextY;
    if (appliedDx !== 0 || appliedDy !== 0) {
      queuePan(appliedDx, appliedDy, pointerId, mode);
    }
  };

  /**
   * @param {number} factor
   * @param {number} localX
   * @param {number} localY
   * @param {number} [angle]
   */
  const queueZoom = (factor, localX, localY, angle = 0) => {
    let appliedFactor = 1;
    if (allowZoom && factor !== 1 && factor > 0) {
      if (hasZoomBounds) {
        const nextScale = Math.max(minZoom, Math.min(maxZoom, zoomScale / factor));
        appliedFactor = nextScale > 0 ? zoomScale / nextScale : 1;
        zoomScale = nextScale;
      } else {
        appliedFactor = factor;
      }
    }
    const appliedAngle = allowRotate ? angle : 0;
    if (appliedFactor === 1 && appliedAngle === 0) return;
    pendingZoom = pendingZoom
      ? {
          factor: pendingZoom.factor * appliedFactor,
          angle: pendingZoom.angle + appliedAngle,
          localX,
          localY,
          width,
          height,
        }
      : { factor: appliedFactor, angle: appliedAngle, localX, localY, width, height };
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
      if (opts.stopPropagation) ev.stopPropagation();
      if (sig.aborted) return;
      const bounds = refreshBounds();
      handlers.onActivate?.(ev, { width, height });

      if (pointers.size >= 2 && !pointers.has(ev.pointerId)) return;
      pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pointers.size === 2) {
        const pts = [...pointers.values()];
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        lastPinchMidX = (pts[0].x + pts[1].x) * 0.5;
        lastPinchMidY = (pts[0].y + pts[1].y) * 0.5;
        lastPinchAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        primaryDrag = null;
      } else if (pointers.size === 1) {
        primaryDrag = { pointerId: ev.pointerId, x: ev.clientX, y: ev.clientY };
        const now = nowMs();
        if (now - lastTapAt < 300) {
          lastTapAt = 0;
          panX = 0;
          panY = 0;
          zoomScale = 1;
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

      if (pointers.size > 0 && !pointers.has(ev.pointerId)) return;
      if (opts.stopPropagation && pointers.has(ev.pointerId)) ev.stopPropagation();
      if (pointers.has(ev.pointerId)) {
        pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      }

      if (pointers.size >= 2) {
        const pts = [...pointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const clientMidX = (pts[0].x + pts[1].x) * 0.5;
        const clientMidY = (pts[0].y + pts[1].y) * 0.5;
        const midX = clientMidX - rect.left;
        const midY = clientMidY - rect.top;
        const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        if (lastPinchDist > 4 && dist > 4) {
          let da = angle - lastPinchAngle;
          if (da > Math.PI) da -= Math.PI * 2;
          else if (da < -Math.PI) da += Math.PI * 2;
          queueZoom(lastPinchDist / dist, midX, midY, (da * 180) / Math.PI);
        }
        const mdx = clientMidX - lastPinchMidX;
        const mdy = clientMidY - lastPinchMidY;
        if (lastPinchDist === 0 || !allowPinchPan) {
          lastPinchMidX = clientMidX;
          lastPinchMidY = clientMidY;
        } else if (mdx !== 0 || mdy !== 0) {
          lastPinchMidX = clientMidX;
          lastPinchMidY = clientMidY;
          applyPanDelta(mdx, mdy, ev.pointerId, "pinch");
        }
        lastPinchDist = dist;
        lastPinchAngle = angle;
        scheduleFlush();
        return;
      }

      if (primaryDrag && primaryDrag.pointerId === ev.pointerId) {
        const isUnpressedMouse = ev.pointerType === "mouse" && ev.buttons === 0;
        const dx = ev.clientX - primaryDrag.x;
        const dy = ev.clientY - primaryDrag.y;
        if (isUnpressedMouse) {
          primaryDrag.x = ev.clientX;
          primaryDrag.y = ev.clientY;
        } else if (Math.hypot(dx, dy) >= deadzone && (dx !== 0 || dy !== 0)) {
          primaryDrag.x = ev.clientX;
          primaryDrag.y = ev.clientY;
          applyPanDelta(dx, dy, ev.pointerId, "pan");
        }
      }

      if (boundsCfg && followMode === "pointer") {
        const { maxX, maxY } = getLimits();
        const relX = Math.max(-maxX, Math.min(maxX, localX - width * 0.5));
        const relY = Math.max(-maxY, Math.min(maxY, localY - height * 0.5));
        const pdx = relX - panX;
        const pdy = relY - panY;
        panX = relX;
        panY = relY;
        if (Math.hypot(pdx, pdy) >= deadzone && (pdx !== 0 || pdy !== 0)) {
          queuePan(pdx, pdy, ev.pointerId, "pan");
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
    if (!pointers.has(ev.pointerId)) return;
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
  el.addEventListener(
    "pointercancel",
    (ev) => {
      pendingMove = null;
      pendingPan = null;
      pendingZoom = null;
      onPointerEnd(ev);
    },
    { signal: sig },
  );

  el.addEventListener(
    "pointerleave",
    () => {
      pendingMove = null;
      pendingPan = null;
      pendingZoom = null;
      handlers.onLeave?.();
    },
    { signal: sig },
  );

  el.addEventListener(
    "dblclick",
    (ev) => {
      if (opts.stopPropagation) ev.stopPropagation();
      panX = 0;
      panY = 0;
      zoomScale = 1;
      handlers.onReset?.();
    },
    { signal: sig },
  );

  el.addEventListener(
    "wheel",
    (ev) => {
      if (opts.stopPropagation) ev.stopPropagation();
      if (sig.aborted) return;
      const rect =
        typeof el.getBoundingClientRect === "function"
          ? el.getBoundingClientRect()
          : { left: 0, top: 0 };
      const localX = ev.clientX - rect.left;
      const localY = ev.clientY - rect.top;
      const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? Math.max(100, height) : 1;
      const wx = ev.deltaX * unit;
      const wy = ev.deltaY * unit;
      if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey) {
        if (!opts.allowDefaultWheel) ev.preventDefault();
        const raw = Math.abs(wy) >= Math.abs(wx) ? wy : wx;
        const deg = Math.max(-15, Math.min(15, raw * 0.05));
        if (deg !== 0) {
          queueZoom(1, localX, localY, deg);
          scheduleFlush();
        }
      } else if (ev.ctrlKey || ev.metaKey) {
        if (!opts.allowDefaultWheel) ev.preventDefault();
        const factor = Math.min(1.25, Math.max(0.8, Math.exp(wy * 0.0008)));
        if (factor !== 1) {
          queueZoom(factor, localX, localY, 0);
          scheduleFlush();
        }
      } else if (opts.wheelPan) {
        const dx = ev.shiftKey && wx === 0 ? -wy : -wx;
        const dy = ev.shiftKey && wx === 0 ? 0 : -wy;
        if (Math.hypot(dx, dy) >= deadzone && (dx !== 0 || dy !== 0)) {
          if (!opts.allowDefaultWheel) ev.preventDefault();
          applyPanDelta(dx, dy, -1, "pan");
          scheduleFlush();
        }
      } else if (ev.shiftKey || Math.abs(wx) > Math.abs(wy)) {
        const delta = Math.abs(wx) > Math.abs(wy) ? wx : wy;
        if (Math.abs(delta) >= deadzone) {
          if (!opts.allowDefaultWheel) ev.preventDefault();
          applyPanDelta(-delta, 0, -1, "pan");
          scheduleFlush();
        }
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

/** @returns {import("./a11y.d.ts").A11yFeatures} */
export function features() {
  const g = /** @type {any} */ (globalThis);
  const doc = g.document;
  const win = doc?.defaultView ?? g;
  const mq = (/** @type {string} */ q) =>
    typeof win.matchMedia === "function" ? Boolean(win.matchMedia(q)?.matches) : false;
  const cssSup =
    typeof g.CSS?.supports === "function"
      ? (/** @type {string} */ p, /** @type {string} */ v) => Boolean(g.CSS.supports(p, v))
      : () => false;
  const nativeLanes =
    cssSup("display", "grid-lanes") ||
    cssSup("grid-template-rows", "masonry") ||
    cssSup("display", "masonry");
  return Object.freeze({
    reducedMotion: mq("(prefers-reduced-motion: reduce)"),
    highContrast: mq("(prefers-contrast: more)"),
    forcedColors: mq("(forced-colors: active)"),
    coarsePointer: mq("(pointer: coarse)"),
    touch: Number(g.navigator?.maxTouchPoints ?? 0) > 0 || "ontouchstart" in g,
    lanes: nativeLanes ? "native" : "poly",
    viewTransitions: Boolean(doc && "startViewTransition" in doc),
    canvas2d: typeof g.HTMLCanvasElement === "function",
    offscreenCanvas: typeof g.OffscreenCanvas === "function",
    resizeObserver: typeof g.ResizeObserver === "function",
    intersectionObserver: typeof g.IntersectionObserver === "function",
    customElements: Boolean(g.customElements),
    urlPattern: typeof g.URLPattern === "function",
    sharedMemory: typeof g.SharedArrayBuffer === "function",
    bluetooth: Boolean(g.navigator?.bluetooth),
    usb: Boolean(g.navigator?.usb),
    serial: Boolean(g.navigator?.serial),
    hid: Boolean(g.navigator?.hid),
    wakeLock: Boolean(g.navigator?.wakeLock),
  });
}

/**
 * @param {import("./a11y.d.ts").A11ySupportKind} kind
 * @param {string} query
 * @returns {boolean}
 */
export function supports(kind, query) {
  if (typeof query !== "string" || !query) return false;
  const g = /** @type {any} */ (globalThis);
  if (kind === "css") {
    return typeof g.CSS?.supports === "function" ? Boolean(g.CSS.supports(query)) : false;
  }
  if (kind === "media") {
    const win = g.document?.defaultView ?? g;
    return typeof win.matchMedia === "function" ? Boolean(win.matchMedia(query)?.matches) : false;
  }
  if (kind === "js") {
    let cur = g;
    for (const part of query.split(".")) {
      if (!part || cur == null || (typeof cur !== "object" && typeof cur !== "function")) {
        return false;
      }
      cur = cur[part];
    }
    return cur !== undefined;
  }
  return false;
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
  features,
  supports,
  inspect,
});
