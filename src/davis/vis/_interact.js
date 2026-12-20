// @ts-check

import { gesture } from "../../lmn/gesture.js";
import { features as hintsFeatures } from "../../lmn/hints.js";
import { bumpTouchClock, promoteToInteractive, schedulePaint } from "./gov.js";
import { fmtNum } from "./store.js";

/**
 * Attach pointer, wheel, pinch, minimap, geo hover/pan/zoom, and live-pill handlers.
 * @param {{
 *   st: import("./_paint.js").VisState,
 *   ctrl: AbortController,
 *   stageBox: HTMLElement,
 *   liveBtnEl: HTMLElement,
 *   metaTextEl: HTMLElement,
 *   chrome: boolean,
 *   interactiveOpt: boolean,
 *   geoProjection: import("../davis.d.ts").GeoProjection | undefined,
 *   baseWindowX: number | null,
 *   options: import("./gov.js").VisOptions,
 *   store: ReturnType<typeof import("./store.js").createChartStore>,
 *   managed: import("./gov.js").ManagedChart,
 *   isScrollableMode: () => boolean,
 *   updateScrubByDataX: (
 *     targetDataX: number | null,
 *     broadcast: boolean,
 *     mousePx?: number,
 *     mousePy?: number,
 *   ) => void,
 * }} ctx
 */
export function bindChartInteraction(ctx) {
  const {
    st,
    ctrl,
    stageBox,
    liveBtnEl,
    metaTextEl,
    chrome,
    interactiveOpt,
    geoProjection,
    baseWindowX,
    options,
    store,
    managed,
    isScrollableMode,
    updateScrubByDataX,
  } = ctx;

  if (!interactiveOpt) return;

  let minimapDrag = false;

  /** @param {number} nextLoX @param {number} span */
  const applyPanLoX = (nextLoX, span) => {
    const { minX, maxX } = store.bounds();
    const maxLo = Math.max(minX, maxX - span);
    const clamped = Math.max(minX, Math.min(maxLo, nextLoX));
    st.pinnedLoX = clamped;
    st.followLive = clamped >= maxLo - span * 0.035;
    schedulePaint(managed);
  };

  /** @param {number} mx */
  const scrubMinimapAt = (mx) => {
    const { minX, maxX } = store.bounds();
    const full = maxX - minX;
    const span = Math.min(full, st.zoomSpanX ?? full);
    if (full <= span) return;
    const pw = Math.max(1, st.plotBox.x1 - st.plotBox.x0);
    const ratio = Math.max(0, Math.min(1, (mx - st.plotBox.x0) / pw));
    applyPanLoX(minX + ratio * full - span * 0.5, span);
  };

  /** @param {number} dx @param {number} dy */
  const panGeoBy = (dx, dy) => {
    const sc = st.geoTransform.scale;
    if (!(sc > 0)) return;
    const [x0, x1] = st.customDomainX ?? st.lastDomainX;
    const [y0, y1] = st.customDomainY ?? st.lastDomainY;
    let nx0 = x0 - dx / sc;
    let nx1 = x1 - dx / sc;
    let ny0 = y0 + dy / sc;
    let ny1 = y1 + dy / sc;
    if (geoProjection !== "planar") {
      const shiftX = Math.round(((nx0 + nx1) * 0.5) / 360) * 360;
      nx0 -= shiftX;
      nx1 -= shiftX;
      const midY = (ny0 + ny1) * 0.5;
      if (midY > 180) {
        ny0 -= midY - 180;
        ny1 -= midY - 180;
      } else if (midY < -180) {
        ny0 -= midY + 180;
        ny1 -= midY + 180;
      }
    }
    st.customDomainX = [nx0, nx1];
    st.customDomainY = [ny0, ny1];
    schedulePaint(managed);
  };

  /** @param {number} factor @param {number} localX @param {number} localY */
  const zoomGeoAt = (factor, localX, localY) => {
    const sc = st.geoTransform.scale;
    if (!(sc > 0) || !(factor > 0) || factor === 1) return;
    const [x0, x1] = st.customDomainX ?? st.lastDomainX;
    const [y0, y1] = st.customDomainY ?? st.lastDomainY;
    const spanX = Math.max(1e-9, x1 - x0);
    const maxSpanX = geoProjection === "planar" ? 1e5 : 720;
    const clampedFactor = Math.max(1e-4 / spanX, Math.min(maxSpanX / spanX, factor));
    const ax = x0 + (localX - st.geoTransform.offX) / sc;
    const ay = y1 - (localY - st.geoTransform.offY) / sc;
    st.customDomainX = [ax + (x0 - ax) * clampedFactor, ax + (x1 - ax) * clampedFactor];
    st.customDomainY = [ay + (y0 - ay) * clampedFactor, ay + (y1 - ay) * clampedFactor];
    schedulePaint(managed);
  };

  liveBtnEl.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        liveBtnEl.click();
      }
    },
    { signal: ctrl.signal },
  );
  liveBtnEl.addEventListener(
    "click",
    (ev) => {
      ev.stopPropagation();
      promoteToInteractive(managed);
      st.followLive = true;
      if (st.zoomSpanX === null && baseWindowX !== null) st.zoomSpanX = baseWindowX;
      const { maxX } = store.bounds();
      if (st.zoomSpanX !== null) st.pinnedLoX = maxX - st.zoomSpanX;
      schedulePaint(managed);
    },
    { signal: ctrl.signal },
  );

  /** @type {Set<number>} */
  const touchPointers = new Set();
  stageBox.addEventListener(
    "pointerdown",
    (ev) => {
      if (ev.pointerType === "touch") touchPointers.add(ev.pointerId);
    },
    { capture: true, signal: ctrl.signal },
  );
  const clearMinimap = (/** @type {PointerEvent} */ ev) => {
    minimapDrag = false;
    touchPointers.delete(ev.pointerId);
  };
  stageBox.addEventListener("pointerup", clearMinimap, { signal: ctrl.signal });
  stageBox.addEventListener("pointercancel", clearMinimap, { signal: ctrl.signal });

  gesture(
    stageBox,
    {
      onActivate(ev) {
        promoteToInteractive(managed);
        if (st.mode === "geo") return;
        const { minX, maxX } = store.bounds();
        const fullSpan = maxX - minX;
        const curSpan = st.zoomSpanX ?? fullSpan;
        if (
          st.tier === "interactive" &&
          isScrollableMode() &&
          store.len() > 1 &&
          curSpan < fullSpan &&
          st.plotBox.windowed &&
          "clientX" in ev
        ) {
          const pe = /** @type {PointerEvent} */ (ev);
          const rect = stageBox.getBoundingClientRect();
          const mx = pe.clientX - rect.left;
          const my = pe.clientY - rect.top;
          if (my >= st.plotBox.y1 - 2) {
            minimapDrag = true;
            scrubMinimapAt(mx);
          }
        }
      },
      onMove({ localX, localY }) {
        if (st.mode === "geo") {
          const cEl = st.canvasEl;
          if (!cEl || st.geoTargets.length === 0) return;
          const c = cEl.getContext("2d");
          if (!c) return;
          const hitRadius = hintsFeatures().coarsePointer ? 22 : 12;
          const hit = st.driver.geoHit
            ? st.driver.geoHit(c, st.geoTargets, localX, localY, hitRadius)
            : null;
          const nextId = hit ? hit.featId : -1;
          if (nextId === st.geoHoverFeatId) return;
          st.geoHoverFeatId = nextId;
          if (chrome && hit) {
            metaTextEl.textContent = `${hit.label || `feature #${hit.featId}`} · ${fmtNum(hit.val)}`;
          }
          schedulePaint(managed);
          return;
        }
        if (st.tier !== "interactive" || store.points() === 0) return;
        managed.hovered = true;
        managed.lastTouch = bumpTouchClock();
        st.lastPointer = { mx: localX, my: localY };
        if (minimapDrag) {
          scrubMinimapAt(localX);
          return;
        }
        const pw = Math.max(1, st.plotBox.x1 - st.plotBox.x0);
        const ratio = Math.max(0, Math.min(1, (localX - st.plotBox.x0) / pw));
        const dataX =
          Number.isFinite(st.plotBox.loX) && Number.isFinite(st.plotBox.hiX)
            ? st.plotBox.loX + ratio * (st.plotBox.hiX - st.plotBox.loX)
            : ratio;
        updateScrubByDataX(dataX, true, localX, localY);
      },
      onPan({ dx, dy, pointerId, mode: panMode }) {
        if (st.mode === "geo") {
          if (st.lastGeoFrame) panGeoBy(dx, dy);
          return;
        }
        // 1-finger touch scrubs tooltips only so user never accidentally detaches LIVE stream;
        // 2-finger touch (panMode === "pinch") and desktop mouse/wheel pan the window.
        if (panMode === "pan" && touchPointers.has(pointerId)) return;
        if (st.tier !== "interactive" || !isScrollableMode() || store.len() <= 1 || minimapDrag) {
          return;
        }
        const { minX, maxX } = store.bounds();
        const fullSpan = maxX - minX;
        const curSpan = Math.min(fullSpan, st.zoomSpanX ?? fullSpan);
        if (curSpan >= fullSpan) return;
        const pw = Math.max(1, st.plotBox.x1 - st.plotBox.x0);
        applyPanLoX(st.plotBox.loX - (dx / pw) * curSpan, curSpan);
      },
      onZoom({ factor, localX, localY }) {
        if (st.mode === "geo") {
          if (st.lastGeoFrame) zoomGeoAt(factor, localX, localY);
          return;
        }
        const { minX, maxX } = store.bounds();
        const len = store.len();
        if (st.tier !== "interactive" || !isScrollableMode() || len < 2 || maxX <= minX) return;
        const fullSpan = maxX - minX;
        const curSpan = Math.min(fullSpan, st.zoomSpanX ?? fullSpan);
        const pw = Math.max(1, st.plotBox.x1 - st.plotBox.x0);
        const ratio = Math.max(0, Math.min(1, (localX - st.plotBox.x0) / pw));
        const avgStep = fullSpan / Math.max(2, len - 1);
        const minSpan = Math.max(
          avgStep * 4,
          baseWindowX ? baseWindowX * 0.15 : fullSpan / 500,
          1e-3,
        );
        const nextSpan = Math.max(minSpan, Math.min(fullSpan, curSpan * factor));
        if (baseWindowX === null && nextSpan >= fullSpan * 0.995) {
          st.zoomSpanX = null;
          st.followLive = true;
          schedulePaint(managed);
          return;
        }
        st.zoomSpanX = nextSpan;
        const anchorX = st.plotBox.loX + ratio * curSpan;
        applyPanLoX(anchorX - ratio * nextSpan, nextSpan);
      },
      onLeave() {
        st.lastPointer = null;
        if (st.mode === "geo") {
          if (st.geoHoverFeatId !== -1) {
            st.geoHoverFeatId = -1;
            schedulePaint(managed);
          }
          return;
        }
        if (!minimapDrag) updateScrubByDataX(null, true);
      },
      onReset() {
        if (st.mode === "geo") {
          st.customDomainX = options.domainX ?? null;
          st.customDomainY = options.domainY ?? null;
          st.geoHoverFeatId = -1;
          schedulePaint(managed);
          return;
        }
        if (!isScrollableMode()) return;
        st.zoomSpanX = baseWindowX;
        st.followLive = true;
        schedulePaint(managed);
      },
    },
    {
      signal: ctrl.signal,
      wheelPan: st.mode === "geo" || baseWindowX !== null,
      pinchMode: "all",
      stopPropagation: options.stopPropagation,
    },
  );
}
