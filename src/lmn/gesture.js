// @ts-check
import { frame } from "../op/scheduler.js";

const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/**
 * Attach frame-coalesced pan, pinch-zoom/rotate, wheel, and keyboard handlers with cached bounds.
 * @param {HTMLElement} el
 * @param {import("./gesture.d.ts").GestureHandlers} handlers
 * @param {import("./gesture.d.ts").GestureOptions} [opts]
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
  let lastTapX = 0;
  let lastTapY = 0;
  let dragMoved = false;
  let suppressNextClick = false;

  /** @type {import("./gesture.d.ts").GesturePoint | null} */
  let pendingMove = null;
  /** @type {import("./gesture.d.ts").GesturePan | null} */
  let pendingPan = null;
  /** @type {import("./gesture.d.ts").GestureZoom | null} */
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
    if (typeof el.getBoundingClientRect !== "function") return;
    const r = el.getBoundingClientRect();
    if (r.width > 0) width = r.width;
    if (r.height > 0) height = r.height;
  };

  el.addEventListener(
    "pointerdown",
    (ev) => {
      if (opts.stopPropagation) ev.stopPropagation();
      if (sig.aborted) return;
      refreshBounds();
      handlers.onActivate?.(ev, { width, height });

      if (ev.pointerType === "mouse" && ev.button !== 0 && ev.button !== 1) return;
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
        dragMoved = false;
        if (ev.pointerType !== "mouse") {
          const now = nowMs();
          if (
            now - lastTapAt < 300 &&
            Math.hypot(ev.clientX - lastTapX, ev.clientY - lastTapY) < 24
          ) {
            lastTapAt = 0;
            panX = 0;
            panY = 0;
            zoomScale = 1;
            handlers.onReset?.();
          } else {
            lastTapAt = now;
            lastTapX = ev.clientX;
            lastTapY = ev.clientY;
          }
        }
      }
      el.setPointerCapture?.(ev.pointerId);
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
          if (Math.hypot(dx, dy) > 4) dragMoved = true;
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

  el.addEventListener(
    "click",
    (ev) => {
      if (suppressNextClick) {
        suppressNextClick = false;
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    },
    { capture: true, signal: sig },
  );

  const onPointerEnd = (/** @type {PointerEvent} */ ev) => {
    if (!pointers.has(ev.pointerId)) return;
    pointers.delete(ev.pointerId);
    if (pointers.size < 2) lastPinchDist = 0;
    if (primaryDrag?.pointerId === ev.pointerId) {
      if (dragMoved) suppressNextClick = true;
      dragMoved = false;
      primaryDrag = null;
    }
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
