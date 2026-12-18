// @ts-check

import { features as hintsFeatures } from "../../lmn/hints.js";
import { lmn } from "../../lmn/lmn.js";
import { watch as loopWatch } from "../../op/scheduler.js";
import { bindChartInteraction } from "./_interact.js";
import { createPaintController } from "./_paint.js";
import { bindMountVis } from "./_shared.js";
import { area as mountArea } from "./area.js";
import { bar as mountBar } from "./bar.js";
import { candle as mountCandle } from "./candle.js";
import { cursor } from "./cursor.js";
import { assertGeoProjection } from "./geo.js";
import {
  allocChartId,
  backfillInteractiveSlots,
  budget,
  bumpTouchClock,
  claimChartSlot,
  FRAME_TAG,
  notifyTelemetry,
  OPEN_TAG,
  promoteToInteractive,
  QUOTA_TAG,
  registry,
  releaseChartSlot,
  schedulePaint,
  telemetry,
  unschedulePaint,
  inspect as visInspect,
  stream as visStream,
} from "./gov.js";
import { line as mountLine } from "./line.js";
import { spark as mountSpark } from "./spark.js";
import { createChartStore, fmtNum, infer, isVisFrame } from "./store.js";

export { FRAME_TAG, infer, OPEN_TAG, QUOTA_TAG };

const ON_INSPECT = Symbol.for("lmnop.inspect");

function ensureCustomElement() {
  lmn.define("da-vis");
}

/** @param {readonly [number, number] | null | undefined} d */
function assertDomain(d) {
  if (
    d != null &&
    (!Array.isArray(d) || d.length !== 2 || !Number.isFinite(d[0]) || !Number.isFinite(d[1]))
  ) {
    throw new RangeError("vis: domain must be a finite [min, max] tuple");
  }
}

/** @param {unknown} v */
function isLayarContext(v) {
  if (!v || typeof v !== "object") return false;
  const c = /** @type {any} */ (v);
  return "host" in c && "state" in c && "bind" in c && "signal" in c && "lmn" in c;
}

/**
 * @param {import("./gov.js").VisMode} requestedMode
 * @param {any} inputOrCtx
 * @param {import("./gov.js").VisOptions} [options]
 * @returns {any}
 */
function mountVis(requestedMode, inputOrCtx, options = {}) {
  ensureCustomElement();

  if (isLayarContext(inputOrCtx)) {
    const ctx = inputOrCtx;
    const slot = ctx.lmn("div", { class: "vis-layar-host" });
    /** @type {{ dispose: () => void } | null} */
    let current = null;
    ctx.bind(() => {
      current?.dispose();
      const src = ctx.state.matrix ?? ctx.state.frames ?? ctx.state.stream;
      if (!src) return;
      const el = mountVis(requestedMode, src, {
        sync: ctx.view.sync ?? ctx.scope?.__visSync,
        label: ctx.state.title ?? ctx.id,
        labels: ctx.state.labels,
        windowX: ctx.view.windowX ?? ctx.state.windowX,
      });
      current = el;
      lmn(slot, null, [el]);
    });
    ctx.signal.addEventListener("abort", () => current?.dispose(), { once: true });
    return slot;
  }

  const hostEl =
    options.host && options.host.nodeType === 1 ? /** @type {HTMLElement} */ (options.host) : null;
  const chrome = options.chrome !== false && hostEl?.dataset?.chrome !== "false";
  const interactiveOpt = options.interactive !== false;
  const geoProjection = /** @type {import("../davis.d.ts").GeoProjection | undefined} */ (
    options.projection ?? hostEl?.dataset?.projection
  );
  if (requestedMode === "geo") assertGeoProjection(geoProjection);
  assertDomain(options.domainX);
  assertDomain(options.domainY);
  if (
    options.windowX !== undefined &&
    (typeof options.windowX !== "number" ||
      !Number.isFinite(options.windowX) ||
      options.windowX <= 0)
  ) {
    throw new RangeError("vis: windowX must be a positive finite number");
  }
  const baseWindowX = options.windowX ?? null;

  const id = allocChartId();
  const ctrl = new AbortController();
  const initTier = claimChartSlot();

  /** @type {Exclude<import("./gov.js").VisMode, "auto">} */
  const initMode = requestedMode === "auto" ? "line" : requestedMode;
  const modeLocked = requestedMode !== "auto";
  /** @type {((m: Exclude<import("./gov.js").VisMode, "auto">) => void) | undefined} */
  let resolveMode;
  const modePromise = new Promise((r) => {
    resolveMode = r;
  });
  if (modeLocked) resolveMode?.(initMode);

  /** @param {import("./gov.js").VisFrame} f */
  const cloneGeoFrame = (f) => ({
    ...f,
    data: f.data.slice(),
    origins: f.origins ? f.origins.slice() : new Float64Array(f.shape[0]),
  });

  /** @type {import("./_paint.js").VisState} */
  const st = {
    destroyed: false,
    tier: initTier,
    mode: initMode,
    lastGeoFrame: null,
    geoTargets: [],
    geoHoverFeatId: -1,
    geoTransform: { scale: 1, offX: 0, offY: 0 },
    dirtyWhileHidden: false,
    customDomainX: options.domainX ?? null,
    customDomainY: options.domainY ?? null,
    lastDomainX: options.domainX ?? [0, 1],
    lastDomainY: options.domainY ?? [0, 1],
    lastRenderer: initMode === "geo" || initMode === "grid" ? "canvas" : "svg",
    canvasEl: null,
    cachedW: 0,
    cachedH: 0,
    estPaintMs: 0.75,
    sliceLabels: options.labels ?? [],
    streaming: true,
    scrub: null,
    lastPointer: null,
    zoomSpanX: baseWindowX,
    followLive: true,
    pinnedLoX: 0,
    plotBox: {
      x0: 48,
      x1: 600,
      y0: 12,
      y1: 196,
      loX: 0,
      hiX: 1,
      loY: 0,
      hiY: 1,
      visStart: 0,
      visEnd: 0,
      windowed: false,
    },
  };

  const metaTextEl = lmn("span", { class: "davis-vis-meta-text" }, "waiting for VisFrame...");
  const liveBtnEl = /** @type {HTMLElement} */ (
    lmn(
      "span",
      {
        role: "button",
        tabindex: 0,
        class: "davis-vis-live",
        hidden: true,
        "data-live": "true",
        title: "Snap to newest live stream window",
      },
      "● LIVE",
    )
  );
  const captionEl = lmn("figcaption", { class: "davis-vis-meta" }, [metaTextEl, liveBtnEl]);
  if (!chrome) captionEl.style.display = "none";
  const stageBox = lmn("div", { class: "davis-vis-stage" });
  const figEl = lmn("figure", { class: "davis-vis-fig" }, [captionEl, stageBox]);
  if (!interactiveOpt) figEl.style.pointerEvents = "none";

  const root = /** @type {HTMLElement & { _teardown?: () => void }} */ (
    hostEl ??
      lmn(
        "da-vis",
        {
          "data-vis-id": id,
          "data-vis-tier": st.tier,
          "data-vis-mode": st.mode,
          role: "img",
          tabindex: st.tier === "interactive" ? 0 : -1,
          "aria-label": options.label ?? `Chart ${id}`,
        },
        [figEl],
      )
  );

  const store = createChartStore({
    id,
    getTier: () => st.tier,
    getMode: () => st.mode,
    setMode: (next) => {
      if (modeLocked) return;
      st.mode = next;
      lmn(root, { "data-vis-mode": st.mode });
      resolveMode?.(st.mode);
    },
    getLabels: () => st.sliceLabels,
    setLabels: (next) => {
      st.sliceLabels = next;
    },
    isDead: () => st.destroyed || ctrl.signal.aborted,
    onScrubClamp: () => {
      if (st.scrub && st.scrub.idx >= store.len()) st.scrub = null;
    },
  });

  const isScrollableMode = () =>
    st.mode === "line" || st.mode === "area" || st.mode === "candle" || st.mode === "spans";

  const { paint, updateScrubByDataX } = createPaintController({
    st,
    root,
    stageBox,
    liveBtnEl,
    metaTextEl,
    chrome,
    geoProjection,
    baseWindowX,
    options,
    store,
    isScrollableMode,
    getManaged: () => managed,
  });

  /** @type {import("./gov.js").ManagedChart} */
  const managed = {
    id,
    isSelf: store.isSelf,
    tier: st.tier,
    lastTouch: bumpTouchClock(),
    hovered: false,
    visible: true,
    points: store.points,
    bytes: store.bytes,
    setTier(next) {
      st.tier = next;
      managed.tier = next;
      lmn(root, { "data-vis-tier": next, tabindex: next === "interactive" ? 0 : -1 });
      if (next === "passive") {
        managed.hovered = false;
        st.scrub = null;
      }
    },
    compact: store.compact,
    measure() {
      if (st.destroyed) return;
      if (st.cachedW === 0 || st.cachedH === 0) {
        st.cachedW = figEl.clientWidth || 520;
        st.cachedH = figEl.clientHeight || 210;
      }
    },
    estMs: () => st.estPaintMs,
    paint,
  };

  registry.set(id, managed);

  bindChartInteraction({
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
  });

  loopWatch(
    root,
    ({ visible, active }) => {
      managed.visible = visible;
      if (active && st.dirtyWhileHidden && !st.destroyed) {
        schedulePaint(managed);
      }
    },
    { signal: ctrl.signal },
  );

  root.addEventListener(
    "keydown",
    (ev) => {
      if (st.tier !== "interactive") return;
      const g = store.grid();
      if (st.mode === "grid" && g.rows > 0 && g.cols > 0) {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(ev.key)) return;
        ev.preventDefault();
        const r = Math.max(
          0,
          Math.min(
            g.rows - 1,
            (st.scrub?.row ?? 0) + (ev.key === "ArrowDown" ? 1 : ev.key === "ArrowUp" ? -1 : 0),
          ),
        );
        const col = Math.max(
          0,
          Math.min(
            g.cols - 1,
            (st.scrub?.col ?? 0) + (ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0),
          ),
        );
        const cellIdx = r * g.cols + col;
        st.scrub = {
          idx: cellIdx,
          row: r,
          col,
          dataX: col,
          dataY: null,
          label: `[r${r}, c${col}] = ${fmtNum(g.origin + g.data[cellIdx])}`,
        };
        lmn.announce(st.scrub.label);
        schedulePaint(managed);
        return;
      }

      const len = store.len();
      if (len === 0 || (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight")) return;
      ev.preventDefault();
      const cur = st.scrub ? st.scrub.idx : len >> 1;
      const step = ev.shiftKey ? Math.max(1, len >> 5) : 1;
      const next = Math.max(0, Math.min(len - 1, cur + (ev.key === "ArrowRight" ? step : -step)));
      updateScrubByDataX(store.valAt(0, next), true);
      if (st.scrub) lmn.announce(st.scrub.label);
    },
    { signal: ctrl.signal },
  );

  if (options.sync) {
    const syncHub = options.sync;
    syncHub.addEventListener(
      "sync",
      () => {
        if (managed.hovered) return;
        updateScrubByDataX(syncHub.x, false);
      },
      { signal: ctrl.signal },
    );
  }

  if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
    const onThemeMut = () => {
      if (!st.destroyed) schedulePaint(managed);
    };
    const mo = new MutationObserver(onThemeMut);
    mo.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class"],
    });
    if (document.body) {
      mo.observe(document.body, {
        attributes: true,
        attributeFilter: ["data-theme", "class"],
      });
    }
    /** @type {MediaQueryList | null} */
    let mq = null;
    if (typeof matchMedia === "function") {
      mq = matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", onThemeMut);
    }
    ctrl.signal.addEventListener(
      "abort",
      () => {
        mo.disconnect();
        mq?.removeEventListener("change", onThemeMut);
      },
      { once: true },
    );
  }

  if (hintsFeatures().resizeObserver) {
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      const w = Math.round(cr?.width || 0);
      const h = Math.round(cr?.height || 0);
      if (h > 0) st.cachedH = h;
      if (w > 0 && Math.abs(w - st.cachedW) >= 4) {
        st.cachedW = w;
        schedulePaint(managed);
      }
    });
    ro.observe(figEl);
    ctrl.signal.addEventListener("abort", () => ro.disconnect(), { once: true });
  }

  const dispose = () => {
    if (st.destroyed) return;
    st.destroyed = true;
    ctrl.abort();
    unschedulePaint(managed);
    registry.delete(id);

    store.releaseQuota();
    const wasInteractive = st.tier === "interactive";
    releaseChartSlot(wasInteractive);
    if (wasInteractive) backfillInteractiveSlots();
    notifyTelemetry();
  };

  root._teardown = dispose;

  const done = (async () => {
    if (inputOrCtx === null || inputOrCtx === undefined) {
      st.streaming = false;
      if (!st.destroyed) schedulePaint(managed);
      return;
    }
    if (isVisFrame(inputOrCtx)) {
      if (st.mode === "geo") {
        st.lastGeoFrame = cloneGeoFrame(inputOrCtx);
        inputOrCtx.release?.();
        st.streaming = false;
        if (!st.destroyed && !ctrl.signal.aborted) schedulePaint(managed);
        return;
      }
      store.ingest(inputOrCtx);
      if (!st.destroyed && !ctrl.signal.aborted) {
        store.flushStage();
        st.streaming = false;
        schedulePaint(managed);
      }
      return;
    }
    if (Symbol.asyncIterator in Object(inputOrCtx)) {
      const streamable =
        typeof inputOrCtx[OPEN_TAG] === "function" ? inputOrCtx[OPEN_TAG](ctrl.signal) : inputOrCtx;
      for await (const item of streamable) {
        if (st.destroyed || ctrl.signal.aborted) {
          if (Array.isArray(item)) {
            for (const sub of item) sub?.release?.();
          } else {
            item?.release?.();
          }
          break;
        }
        if (Array.isArray(item)) {
          for (const sub of item) store.ingest(sub);
        } else {
          store.ingest(item);
        }
        if (!st.destroyed) schedulePaint(managed);
      }
      if (st.destroyed || ctrl.signal.aborted) return;
      store.flushStage();
      st.streaming = false;
      schedulePaint(managed);
      return;
    }
    if (Symbol.iterator in Object(inputOrCtx)) {
      for (const item of inputOrCtx) {
        if (st.destroyed || ctrl.signal.aborted) {
          item?.release?.();
          break;
        }
        store.ingest(item);
      }
      if (st.destroyed || ctrl.signal.aborted) return;
      store.flushStage();
      st.streaming = false;
      schedulePaint(managed);
      return;
    }
    dispose();
    throw new TypeError("vis: input must be a VisFrame or Iterable/AsyncIterable of VisFrames.");
  })();

  return Object.defineProperties(root, {
    mode: { get: () => modePromise, enumerable: true },
    tier: { get: () => st.tier, enumerable: true },
    done: { value: done, enumerable: true },
    push: {
      value: (/** @type {import("./gov.js").VisFrame} */ frame) => {
        if (st.destroyed) {
          frame?.release?.();
          return;
        }
        if (st.mode === "geo" && isVisFrame(frame)) {
          st.lastGeoFrame = cloneGeoFrame(frame);
          frame.release?.();
          schedulePaint(managed);
          return;
        }
        store.ingest(frame);
        schedulePaint(managed);
      },
    },
    set: {
      value: (/** @type {import("./gov.js").VisFrame} */ frame) => {
        if (st.destroyed) {
          frame?.release?.();
          return;
        }
        if (st.mode === "geo" && isVisFrame(frame)) {
          st.lastGeoFrame = cloneGeoFrame(frame);
          frame.release?.();
          schedulePaint(managed);
          return;
        }
        store.clear();
        store.ingest(frame);
        schedulePaint(managed);
      },
    },
    reset: {
      value: (/** @type {any} */ nextSource) => {
        if (st.destroyed) return;
        st.customDomainX = options.domainX ?? null;
        st.customDomainY = options.domainY ?? null;
        st.geoHoverFeatId = -1;
        if (isVisFrame(nextSource)) {
          /** @type {any} */ (root).set(nextSource);
        } else {
          schedulePaint(managed);
        }
      },
    },
    viewport: {
      value: (/** @type {import("../davis.d.ts").ViewportPatch | undefined} */ patch) => {
        assertDomain(patch?.domainX);
        assertDomain(patch?.domainY);
        if (patch?.domainX) {
          st.customDomainX = patch.domainX;
          st.lastDomainX = patch.domainX;
        }
        if (patch?.domainY) {
          st.customDomainY = patch.domainY;
          st.lastDomainY = patch.domainY;
        }
        if (patch && !st.destroyed) schedulePaint(managed);
        return Object.freeze({ domainX: st.lastDomainX, domainY: st.lastDomainY });
      },
    },
    inspect: {
      value: () =>
        Object.freeze({
          id,
          mode: st.mode,
          renderer: st.lastRenderer,
          tier: st.tier,
          visible: managed.visible !== false,
          points: st.mode === "geo" ? (st.lastGeoFrame?.shape[1] ?? 0) : store.points(),
          ingested: st.mode === "geo" ? (st.lastGeoFrame?.shape[1] ?? 0) : store.ingested(),
          bytes: st.mode === "geo" ? (st.lastGeoFrame?.data.byteLength ?? 0) : store.bytes(),
          estPaintMs: Number(st.estPaintMs.toFixed(2)),
          domainX: st.lastDomainX,
          domainY: st.lastDomainY,
        }),
    },
    [ON_INSPECT]: {
      value: () => /** @type {any} */ (root).inspect(),
    },
    activate: {
      value: () => {
        if (!st.destroyed) promoteToInteractive(managed);
      },
    },
    dispose: { value: dispose },
  });
}

bindMountVis(mountVis);

export const vis = Object.assign(
  (/** @type {any} */ input, /** @type {import("./gov.js").VisOptions} */ opts) =>
    mountVis("auto", input, opts),
  {
    infer,
    budget,
    inspect: visInspect,
    stream: visStream,
    telemetry,
    cursor,
    FRAME_TAG,
    QUOTA_TAG,
    OPEN_TAG,
    bins: mountBar,
    bar: mountBar,
    pie: (/** @type {any} */ s, /** @type {import("./gov.js").VisOptions} */ o) =>
      mountVis("pie", s, o),
    line: mountLine,
    spark: mountSpark,
    scatter: (/** @type {any} */ s, /** @type {import("./gov.js").VisOptions} */ o) =>
      mountVis("scatter", s, o),
    area: mountArea,
    spans: (/** @type {any} */ s, /** @type {import("./gov.js").VisOptions} */ o) =>
      mountVis("spans", s, o),
    candle: mountCandle,
    grid: (/** @type {any} */ s, /** @type {import("./gov.js").VisOptions} */ o) =>
      mountVis("grid", s, o),
    geo: (/** @type {any} */ s, /** @type {import("./gov.js").VisOptions} */ o) => {
      assertGeoProjection(o?.projection);
      return mountVis("geo", s, o);
    },
  },
);
