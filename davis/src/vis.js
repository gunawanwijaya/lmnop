// @ts-check

import { lmn } from "../../src/dom.js";
import { gesture } from "../../src/gesture.js";
import { features as hintsFeatures } from "../../src/hints.js";
import { pressure as loopPressure, watch as loopWatch } from "../../src/loop.js";
import { assertGeoProjection, hitTestGeo, renderGeoCanvas } from "./vis-geo.js";
import {
  allocChartId,
  backfillInteractiveSlots,
  budget,
  bumpTouchClock,
  ensureQuotaLedger,
  FRAME_TAG,
  localCfg,
  notifyTelemetry,
  OPEN_TAG,
  promoteToInteractive,
  Q_MAX_INTERACTIVE_CHARTS,
  Q_VIS_CHARTS_INTERACTIVE,
  Q_VIS_CHARTS_MOUNTED,
  QUOTA_TAG,
  registry,
  schedulePaint,
  telemetry,
  unschedulePaint,
  inspect as visInspect,
  stream as visStream,
} from "./vis-gov.js";
import { buildPartSvg, hitTestPart, paintPartCanvas } from "./vis-part.js";
import { bisectNearest, createChartStore, fmtNum, infer, isVisFrame } from "./vis-store.js";
import { buildXySvg, computeXyViewport, paintXyCanvas, resolveVisThemeColor } from "./vis-xy.js";

export { FRAME_TAG, infer, OPEN_TAG, QUOTA_TAG };

const ON_INSPECT = Symbol.for("lmnop.inspect");

function ensureCustomElement() {
  lmn.define("da-vis");
}

/** @param {unknown} v */
function isLayarContext(v) {
  if (!v || typeof v !== "object") return false;
  const c = /** @type {any} */ (v);
  return "host" in c && "state" in c && "bind" in c && "signal" in c && "lmn" in c;
}

/**
 * @param {import("./vis-gov.js").VisMode} requestedMode
 * @param {any} inputOrCtx
 * @param {import("./vis-gov.js").VisOptions} [options]
 * @returns {any}
 */
function mountVis(requestedMode, inputOrCtx, options = {}) {
  ensureCustomElement();

  if (isLayarContext(inputOrCtx)) {
    const ctx = inputOrCtx;
    const slot = ctx.lmn("div", { class: "vis-layar-host" });
    /** @type {{ destroy: () => void } | null} */
    let current = null;
    ctx.bind(() => {
      current?.destroy();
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
    ctx.signal.addEventListener("abort", () => current?.destroy(), { once: true });
    return slot;
  }

  const { atomics } = ensureQuotaLedger();
  const id = allocChartId();
  const ctrl = new AbortController();
  let destroyed = false;

  const maxInter = Atomics.load(atomics, Q_MAX_INTERACTIVE_CHARTS);
  let tier = /** @type {import("./vis-gov.js").VisTier} */ ("passive");
  if (Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE) < maxInter) {
    Atomics.add(atomics, Q_VIS_CHARTS_INTERACTIVE, 1);
    tier = "interactive";
  }
  Atomics.add(atomics, Q_VIS_CHARTS_MOUNTED, 1);

  /** @type {Exclude<import("./vis-gov.js").VisMode, "auto">} */
  let mode = requestedMode === "auto" ? "line" : requestedMode;
  const modeLocked = requestedMode !== "auto";
  /** @type {((m: Exclude<import("./vis-gov.js").VisMode, "auto">) => void) | undefined} */
  let resolveMode;
  const modePromise = new Promise((r) => {
    resolveMode = r;
  });
  if (modeLocked) resolveMode?.(mode);

  const hostEl =
    options.host && options.host.nodeType === 1 ? /** @type {HTMLElement} */ (options.host) : null;
  const chrome = options.chrome !== false && hostEl?.dataset?.chrome !== "false";
  const interactiveOpt = options.interactive !== false;
  const geoProjection = /** @type {import("./davis.d.ts").GeoProjection | undefined} */ (
    options.projection ?? hostEl?.dataset?.projection
  );
  if (requestedMode === "geo") assertGeoProjection(geoProjection);

  /** @param {import("./vis-gov.js").VisFrame} f */
  const cloneGeoFrame = (f) => ({
    ...f,
    data: f.data.slice(),
    origins: f.origins ? f.origins.slice() : new Float64Array(f.shape[0]),
  });
  /** @type {import("./vis-gov.js").VisFrame | null} */
  let lastGeoFrame = null;
  /** @type {import("./vis-geo.js").GeoHitTarget[]} */
  let geoTargets = [];
  let geoHoverFeatId = -1;
  let geoTransform = { scale: 1, offX: 0, offY: 0 };
  let dirtyWhileHidden = false;
  /** @type {readonly [number, number] | null} */
  let customDomainX = options.domainX ?? null;
  /** @type {readonly [number, number] | null} */
  let customDomainY = options.domainY ?? null;
  /** @type {readonly [number, number]} */
  let lastDomainX = customDomainX ?? [0, 1];
  /** @type {readonly [number, number]} */
  let lastDomainY = customDomainY ?? [0, 1];
  let lastRenderer = /** @type {"svg" | "canvas"} */ (
    mode === "geo" || mode === "grid" ? "canvas" : "svg"
  );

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
          "data-vis-tier": tier,
          "data-vis-mode": mode,
          role: "img",
          tabindex: tier === "interactive" ? 0 : -1,
          "aria-label": options.label ?? `Chart ${id}`,
        },
        [figEl],
      )
  );

  /** @type {HTMLCanvasElement | null} */
  let canvasEl = null;
  /** @type {SVGSVGElement | null} */
  let svgEl = null;
  let cachedW = 0;
  let cachedH = 0;
  let estPaintMs = 0.75;
  let lastMetaText = "";
  let lastRendererTag = "";
  let sliceLabels = options.labels ?? [];
  let streaming = true;

  /** @type {{ idx: number, dataX: number, dataY: number | null, label: string, row?: number, col?: number } | null} */
  let scrub = null;
  /** @type {{ mx: number, my: number } | null} */
  let lastPointer = null;

  const baseWindowX =
    typeof options.windowX === "number" && options.windowX > 0 ? options.windowX : null;
  /** @type {number | null} */
  let zoomSpanX = baseWindowX;
  let followLive = true;
  let pinnedLoX = 0;

  let plotBox = {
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
  };

  const store = createChartStore({
    id,
    getTier: () => tier,
    getMode: () => mode,
    setMode: (next) => {
      if (modeLocked) return;
      mode = next;
      lmn(root, { "data-vis-mode": mode });
      resolveMode?.(mode);
    },
    getLabels: () => sliceLabels,
    setLabels: (next) => {
      sliceLabels = next;
    },
    isDead: () => destroyed || ctrl.signal.aborted,
    onScrubClamp: () => {
      if (scrub && scrub.idx >= store.len()) scrub = null;
    },
  });

  const isScrollableMode = () =>
    mode === "line" || mode === "area" || mode === "candle" || mode === "spans";

  const paint = () => {
    if (destroyed) return;
    if (managed.visible === false) {
      dirtyWhileHidden = true;
      return;
    }
    dirtyWhileHidden = false;
    if (mode === "geo" && lastGeoFrame) {
      const gw = stageBox.clientWidth || 520;
      const gh = stageBox.clientHeight || 210;
      svgEl = null;
      lastRenderer = "canvas";
      const dpr = loopPressure() >= 1 ? 1 : Math.min(2, globalThis.devicePixelRatio || 1);
      if (!canvasEl) {
        canvasEl = /** @type {HTMLCanvasElement} */ (lmn("canvas", { class: "davis-vis-surface" }));
        lmn(stageBox, null, [canvasEl]);
      }
      const tw = Math.round(gw * dpr);
      const th = Math.round(gh * dpr);
      if (canvasEl.width !== tw || canvasEl.height !== th) {
        lmn(canvasEl, { width: tw, height: th });
      }
      const c = canvasEl.getContext("2d");
      if (c) {
        c.save();
        c.scale(dpr, dpr);
        c.clearRect(0, 0, gw, gh);
        const res = renderGeoCanvas(c, lastGeoFrame, {
          projection: /** @type {import("./davis.d.ts").GeoProjection} */ (geoProjection),
          width: gw,
          height: gh,
          pad: chrome ? 8 : 0,
          domainX: customDomainX,
          domainY: customDomainY,
          hoverFeatId: geoHoverFeatId,
          underlay: options.underlay,
          requestPaint: () => schedulePaint(managed),
        });
        geoTargets = res.targets;
        lastDomainX = res.domainX;
        lastDomainY = res.domainY;
        geoTransform = { scale: res.scale, offX: res.offX, offY: res.offY };
        c.restore();
      }
      if (chrome) {
        liveBtnEl.hidden = true;
        metaTextEl.textContent = `geo (${geoProjection}) · ${lastGeoFrame.shape[1]} pts`;
      }
      return;
    }

    const p0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    const cw = Math.max(200, Math.round(cachedW || figEl.clientWidth || 520));
    const ch = Math.max(130, Math.round((cachedH || figEl.clientHeight || 210) - 24));
    const x0 = mode === "pie" ? 12 : 48;
    const x1 = cw - 12;
    const y0 = 12;
    const y1 = ch - 22;
    const pw = Math.max(1, x1 - x0);
    const ph = Math.max(1, y1 - y0);

    const { minX, maxX, minY, maxY } = store.bounds();
    const len = store.len();
    const dims = store.dims();
    const theme = {
      ink: resolveVisThemeColor(root, "--vis-fg", "#f8fafc"),
      muted: resolveVisThemeColor(root, "--vis-muted", "#94a3b8"),
      grid: resolveVisThemeColor(root, "--vis-grid", "rgba(148,163,184,0.15)"),
      accent: resolveVisThemeColor(root, "--vis-accent", "#38bdf8"),
      scrub: resolveVisThemeColor(root, "--vis-scrub", "#fbbf24"),
      up: resolveVisThemeColor(root, "--vis-up", "#34d399"),
      down: resolveVisThemeColor(root, "--vis-down", "#f87171"),
      bg: resolveVisThemeColor(root, "--vis-bg", "#090e1a"),
    };
    const vp = computeXyViewport({
      mode,
      len,
      dims,
      minX,
      maxX,
      minY,
      maxY,
      baseWindowX,
      zoomSpanX,
      followLive,
      pinnedLoX,
      customDomainX,
      customDomainY,
      valAt: store.valAt,
      xs: store.xs,
      originX: store.originX,
    });
    pinnedLoX = vp.nextPinnedLoX;

    const retained = store.points();
    const useSvg =
      !streaming &&
      !vp.windowed &&
      mode !== "grid" &&
      retained > 0 &&
      retained <= localCfg.svgCeiling;

    plotBox = {
      x0,
      x1,
      y0,
      y1,
      loX: vp.loX,
      hiX: vp.hiX,
      loY: vp.yb.lo,
      hiY: vp.yb.hi,
      visStart: vp.visStart,
      visEnd: vp.visEnd,
      windowed: vp.windowed,
    };
    lastDomainX = [vp.loX, vp.hiX];
    lastDomainY = [vp.yb.lo, vp.yb.hi];

    if (vp.windowed && scrub && len > 0) {
      if (lastPointer && managed.hovered) {
        const ratio = Math.max(0, Math.min(1, (lastPointer.mx - x0) / pw));
        const nextTargetX = vp.loX + ratio * (vp.hiX - vp.loX);
        const idx = bisectNearest(store.xs(), store.originX(), len, nextTargetX);
        const dx = store.valAt(0, idx);
        const numY =
          mode === "area"
            ? (store.valAt(1, idx) + store.valAt(2, idx)) * 0.5
            : mode === "candle"
              ? store.valAt(3, idx)
              : store.dims() > 1
                ? store.valAt(1, idx)
                : dx;
        const dyLabel =
          mode === "area"
            ? `${fmtNum(store.valAt(1, idx))}..${fmtNum(store.valAt(2, idx))}`
            : mode === "candle"
              ? `O=${fmtNum(store.valAt(2, idx))} H=${fmtNum(store.valAt(5, idx))} L=${fmtNum(store.valAt(1, idx))} C=${fmtNum(store.valAt(4, idx))}`
              : fmtNum(numY);
        scrub = { idx, dataX: dx, dataY: numY, label: `x=${fmtNum(dx)} y=${dyLabel}` };
      } else if (scrub.dataX < vp.loX || scrub.dataX > vp.hiX) {
        scrub = null;
      }
    }

    const sx = (/** @type {number} */ v) =>
      x0 + ((v - plotBox.loX) / (plotBox.hiX - plotBox.loX || 1)) * pw;
    const sy = (/** @type {number} */ v) =>
      y1 - ((v - plotBox.loY) / (plotBox.hiY - plotBox.loY || 1)) * ph;
    const activeScrub = tier === "interactive" ? scrub : null;

    if (useSvg) {
      canvasEl = null;
      const geo = {
        mode,
        cw,
        ch,
        x0,
        x1,
        y0,
        y1,
        pw,
        ph,
        loX: vp.loX,
        hiX: vp.hiX,
        yb: vp.yb,
        visStart: vp.visStart,
        visEnd: vp.visEnd,
        len,
        dims,
        theme,
        minX,
        maxX,
        minY,
        maxY,
        labels: sliceLabels,
        ols: store.ols(),
        scrub: activeScrub,
        formatX: options.formatX,
        valAt: store.valAt,
        sx,
        sy,
      };
      const nodes =
        mode === "pie" || mode === "bins" || mode === "spans" ? buildPartSvg(geo) : buildXySvg(geo);

      lastRenderer = "svg";
      if (!svgEl) {
        svgEl = lmn("svg", { class: "davis-vis-surface", viewBox: `0 0 ${cw} ${ch}` }, nodes);
        lmn(stageBox, null, [svgEl]);
      } else {
        lmn(svgEl, { viewBox: `0 0 ${cw} ${ch}` }, nodes);
      }
    } else {
      svgEl = null;
      lastRenderer = "canvas";
      const dpr = loopPressure() >= 1 ? 1 : Math.min(2, globalThis.devicePixelRatio || 1);
      if (!canvasEl) {
        canvasEl = /** @type {HTMLCanvasElement} */ (lmn("canvas", { class: "davis-vis-surface" }));
        lmn(stageBox, null, [canvasEl]);
      }
      const tw = Math.round(cw * dpr);
      const th = Math.round(ch * dpr);
      if (canvasEl.width !== tw || canvasEl.height !== th) {
        lmn(canvasEl, { width: tw, height: th });
      }
      const c = canvasEl.getContext("2d");
      if (c) {
        c.save();
        c.scale(dpr, dpr);
        c.clearRect(0, 0, cw, ch);

        const geo = {
          mode,
          cw,
          ch,
          x0,
          x1,
          y0,
          y1,
          pw,
          ph,
          loX: vp.loX,
          hiX: vp.hiX,
          yb: vp.yb,
          visStart: vp.visStart,
          visEnd: vp.visEnd,
          len,
          dims,
          theme,
          minX,
          maxX,
          minY,
          maxY,
          grid: store.grid(),
          ols: store.ols(),
          scrub: activeScrub,
          formatX: options.formatX,
          valAt: store.valAt,
          sx,
          sy,
        };

        if (mode === "grid" || mode === "pie" || mode === "bins" || mode === "spans") {
          paintPartCanvas(c, geo);
        } else {
          paintXyCanvas(c, geo);
        }

        if (mode === "spans" && Number.isFinite(plotBox.loX) && Number.isFinite(plotBox.hiX)) {
          c.font = "10px ui-monospace, system-ui, sans-serif";
          c.fillStyle = theme.muted;
          c.textAlign = "left";
          c.fillText(fmtNum(plotBox.loX), x0, y1 + 12);
          c.textAlign = "right";
          c.fillText(fmtNum(plotBox.hiX), x1, y1 + 12);
        }

        if (vp.windowed && maxX > minX) {
          const full = Math.max(maxX - minX, plotBox.hiX - plotBox.loX, 1e-6);
          const tStart = Math.max(0, (plotBox.loX - minX) / full);
          const tWidth = Math.min(1 - tStart, (plotBox.hiX - plotBox.loX) / full);
          const barY = ch - 6;
          c.fillStyle = "rgba(148,163,184,0.18)";
          c.fillRect(x0, barY, pw, 4);
          c.fillStyle = followLive ? theme.up : theme.scrub;
          c.fillRect(x0 + tStart * pw, barY, Math.max(12, tWidth * pw), 4);
        }

        c.restore();
      }
    }

    const rendererTag = useSvg ? "svg" : "canvas";
    const { m2x, m2y, cxy } = store.ols();
    const r2Info =
      mode === "scatter" && m2x > 0 && m2y > 0
        ? ` · R²=${((cxy * cxy) / (m2x * m2y)).toFixed(2)}`
        : "";
    const winInfo = vp.windowed ? (followLive ? " · LIVE" : " · SCROLL") : "";
    const tierTag = tier === "interactive" ? "interactive" : "passive · click";
    const metaText = scrub
      ? `[vis.${mode} · ${rendererTag}${winInfo}] ${scrub.label}${r2Info} · ${fmtNum(retained)} pts`
      : `[vis.${mode} · ${rendererTag} · ${tierTag}${winInfo}] ${fmtNum(retained)}/${fmtNum(store.ingested())} pts${r2Info}`;

    if (chrome) {
      const showLivePill = vp.windowed && isScrollableMode();
      liveBtnEl.hidden = !showLivePill;
      if (showLivePill) {
        const nextLiveAttr = followLive ? "true" : "false";
        if (liveBtnEl.getAttribute("data-live") !== nextLiveAttr) {
          lmn(liveBtnEl, { "data-live": nextLiveAttr }, followLive ? "● LIVE" : "⏭ GO LIVE");
        }
      }
    }
    if (metaText !== lastMetaText) {
      lastMetaText = metaText;
      metaTextEl.textContent = metaText;
    }
    if (rendererTag !== lastRendererTag) {
      lastRendererTag = rendererTag;
      lmn(root, { "data-renderer": rendererTag });
    }
    const dt = (typeof performance !== "undefined" ? performance.now() : Date.now()) - p0;
    estPaintMs = estPaintMs * 0.5 + dt * 0.5;
  };

  /**
   * @param {number | null} targetDataX
   * @param {boolean} broadcast
   * @param {number} [mousePx]
   * @param {number} [mousePy]
   */
  const updateScrubByDataX = (targetDataX, broadcast, mousePx, mousePy) => {
    const hasData = store.points() > 0;
    if (tier !== "interactive" || !hasData) return;

    if (targetDataX === null || !Number.isFinite(targetDataX)) {
      if (!scrub && !managed.hovered) return;
      managed.hovered = false;
      scrub = null;
      if (broadcast && options.sync) {
        options.sync.x = null;
        options.sync.dispatchEvent(new Event("sync"));
      }
      schedulePaint(managed);
      return;
    }

    const { minX, maxX, minY, maxY } = store.bounds();
    const len = store.len();
    const pw = Math.max(1, plotBox.x1 - plotBox.x0);
    const ph = Math.max(1, plotBox.y1 - plotBox.y0);
    const cw = Math.max(200, Math.round(cachedW || figEl.clientWidth || 520));
    const ch = Math.max(130, Math.round((cachedH || figEl.clientHeight || 210) - 24));

    const partHit = hitTestPart({
      mode,
      mousePx,
      mousePy,
      pw,
      ph,
      plotBox,
      cw,
      ch,
      len,
      labels: sliceLabels,
      minX,
      maxX,
      minY,
      maxY,
      grid: store.grid(),
      valAt: store.valAt,
      targetDataX,
      svgBinsCount: !streaming && !plotBox.windowed && len <= localCfg.svgCeiling ? 20 : 24,
    });

    if (partHit) {
      if (partHit.clear) {
        if (scrub) {
          scrub = null;
          schedulePaint(managed);
        }
        return;
      }
      scrub = partHit.scrub;
      schedulePaint(managed);
      return;
    }

    let idx = 0;
    const spanX = plotBox.hiX - plotBox.loX || 1;
    const spanY = plotBox.hiY - plotBox.loY || 1;

    if (mode === "line" || mode === "area" || mode === "candle") {
      idx = bisectNearest(store.xs(), store.originX(), len, targetDataX);
    } else if (mode === "scatter") {
      let bestDist = Number.POSITIVE_INFINITY;
      const has2D = mousePx !== undefined && mousePy !== undefined;
      const scanStride = Math.max(1, Math.floor(len / 8192));
      for (let i = 0; i < len; i += scanStride) {
        const vx = store.valAt(0, i);
        const vy = store.valAt(1, i);
        const d = has2D
          ? (plotBox.x0 + ((vx - plotBox.loX) / spanX) * pw - mousePx) ** 2 +
            (plotBox.y1 - ((vy - plotBox.loY) / spanY) * ph - mousePy) ** 2
          : Math.abs(vx - targetDataX);
        if (d < bestDist) {
          bestDist = d;
          idx = i;
        }
      }
      if (has2D && bestDist > 36 * 36) {
        if (scrub) {
          scrub = null;
          schedulePaint(managed);
        }
        return;
      }
    }

    const dx = store.valAt(0, idx);
    const numY =
      mode === "area"
        ? (store.valAt(1, idx) + store.valAt(2, idx)) * 0.5
        : mode === "candle"
          ? store.valAt(3, idx)
          : store.dims() > 1
            ? store.valAt(1, idx)
            : null;
    const dy =
      mode === "area"
        ? `${fmtNum(store.valAt(1, idx))}..${fmtNum(store.valAt(2, idx))}`
        : mode === "candle"
          ? `O=${fmtNum(store.valAt(2, idx))} H=${fmtNum(store.valAt(5, idx))} L=${fmtNum(store.valAt(1, idx))} C=${fmtNum(store.valAt(4, idx))}`
          : fmtNum(store.dims() > 1 ? store.valAt(1, idx) : dx);

    scrub = { idx, dataX: dx, dataY: numY, label: `x=${fmtNum(dx)} y=${dy}` };
    if (broadcast && options.sync) {
      options.sync.x = dx;
      options.sync.dispatchEvent(new Event("sync"));
    }
    schedulePaint(managed);
  };

  /** @type {import("./vis-gov.js").ManagedChart} */
  const managed = {
    id,
    isSelf: store.isSelf,
    tier,
    lastTouch: bumpTouchClock(),
    hovered: false,
    visible: true,
    points: store.points,
    bytes: store.bytes,
    setTier(next) {
      tier = next;
      managed.tier = next;
      lmn(root, { "data-vis-tier": next, tabindex: next === "interactive" ? 0 : -1 });
      if (next === "passive") {
        managed.hovered = false;
        scrub = null;
      }
    },
    compact: store.compact,
    measure() {
      if (destroyed) return;
      if (cachedW === 0 || cachedH === 0) {
        cachedW = figEl.clientWidth || 520;
        cachedH = figEl.clientHeight || 210;
      }
    },
    estMs: () => estPaintMs,
    paint,
  };

  registry.set(id, managed);

  let minimapDrag = false;

  /** @param {number} nextLoX @param {number} span */
  const applyPanLoX = (nextLoX, span) => {
    const { minX, maxX } = store.bounds();
    const maxLo = Math.max(minX, maxX - span);
    const clamped = Math.max(minX, Math.min(maxLo, nextLoX));
    pinnedLoX = clamped;
    followLive = clamped >= maxLo - span * 0.035;
    schedulePaint(managed);
  };

  /** @param {number} mx */
  const scrubMinimapAt = (mx) => {
    const { minX, maxX } = store.bounds();
    const full = maxX - minX;
    const span = Math.min(full, zoomSpanX ?? full);
    if (full <= span) return;
    const pw = Math.max(1, plotBox.x1 - plotBox.x0);
    const ratio = Math.max(0, Math.min(1, (mx - plotBox.x0) / pw));
    applyPanLoX(minX + ratio * full - span * 0.5, span);
  };

  /** @param {number} dx @param {number} dy */
  const panGeoBy = (dx, dy) => {
    const sc = geoTransform.scale;
    if (!(sc > 0)) return;
    const [x0, x1] = customDomainX ?? lastDomainX;
    const [y0, y1] = customDomainY ?? lastDomainY;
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
    customDomainX = [nx0, nx1];
    customDomainY = [ny0, ny1];
    schedulePaint(managed);
  };

  /** @param {number} factor @param {number} localX @param {number} localY */
  const zoomGeoAt = (factor, localX, localY) => {
    const sc = geoTransform.scale;
    if (!(sc > 0) || !(factor > 0) || factor === 1) return;
    const [x0, x1] = customDomainX ?? lastDomainX;
    const [y0, y1] = customDomainY ?? lastDomainY;
    const spanX = Math.max(1e-9, x1 - x0);
    const maxSpanX = geoProjection === "planar" ? 1e5 : 720;
    const clampedFactor = Math.max(1e-4 / spanX, Math.min(maxSpanX / spanX, factor));
    const ax = x0 + (localX - geoTransform.offX) / sc;
    const ay = y1 - (localY - geoTransform.offY) / sc;
    customDomainX = [ax + (x0 - ax) * clampedFactor, ax + (x1 - ax) * clampedFactor];
    customDomainY = [ay + (y0 - ay) * clampedFactor, ay + (y1 - ay) * clampedFactor];
    schedulePaint(managed);
  };

  if (interactiveOpt) {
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
        followLive = true;
        if (zoomSpanX === null && baseWindowX !== null) zoomSpanX = baseWindowX;
        const { maxX } = store.bounds();
        if (zoomSpanX !== null) pinnedLoX = maxX - zoomSpanX;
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
          if (mode === "geo") return;
          const { minX, maxX } = store.bounds();
          const fullSpan = maxX - minX;
          const curSpan = zoomSpanX ?? fullSpan;
          if (
            tier === "interactive" &&
            isScrollableMode() &&
            store.len() > 1 &&
            curSpan < fullSpan &&
            plotBox.windowed &&
            "clientX" in ev
          ) {
            const pe = /** @type {PointerEvent} */ (ev);
            const rect = stageBox.getBoundingClientRect();
            const mx = pe.clientX - rect.left;
            const my = pe.clientY - rect.top;
            if (my >= plotBox.y1 - 2) {
              minimapDrag = true;
              scrubMinimapAt(mx);
            }
          }
        },
        onMove({ localX, localY }) {
          if (mode === "geo") {
            if (!canvasEl || geoTargets.length === 0) return;
            const c = canvasEl.getContext("2d");
            if (!c) return;
            const hitRadius = hintsFeatures().coarsePointer ? 22 : 12;
            const hit = hitTestGeo(c, geoTargets, localX, localY, hitRadius);
            const nextId = hit ? hit.featId : -1;
            if (nextId !== geoHoverFeatId) {
              geoHoverFeatId = nextId;
              if (chrome && hit) {
                metaTextEl.textContent = `${hit.label || `feature #${hit.featId}`} · ${fmtNum(hit.val)}`;
              }
              schedulePaint(managed);
            }
            return;
          }
          if (tier !== "interactive" || store.points() === 0) return;
          managed.hovered = true;
          managed.lastTouch = bumpTouchClock();
          lastPointer = { mx: localX, my: localY };
          if (minimapDrag) {
            scrubMinimapAt(localX);
            return;
          }
          const pw = Math.max(1, plotBox.x1 - plotBox.x0);
          const ratio = Math.max(0, Math.min(1, (localX - plotBox.x0) / pw));
          const dataX =
            Number.isFinite(plotBox.loX) && Number.isFinite(plotBox.hiX)
              ? plotBox.loX + ratio * (plotBox.hiX - plotBox.loX)
              : ratio;
          updateScrubByDataX(dataX, true, localX, localY);
        },
        onPan({ dx, dy, pointerId, mode: panMode }) {
          if (mode === "geo") {
            if (lastGeoFrame) panGeoBy(dx, dy);
            return;
          }
          // 1-finger touch scrubs tooltips only so user never accidentally detaches LIVE stream;
          // 2-finger touch (panMode === "pinch") and desktop mouse/wheel pan the window.
          if (panMode === "pan" && touchPointers.has(pointerId)) return;
          if (tier !== "interactive" || !isScrollableMode() || store.len() <= 1 || minimapDrag) {
            return;
          }
          const { minX, maxX } = store.bounds();
          const fullSpan = maxX - minX;
          const curSpan = Math.min(fullSpan, zoomSpanX ?? fullSpan);
          if (curSpan >= fullSpan) return;
          const pw = Math.max(1, plotBox.x1 - plotBox.x0);
          applyPanLoX(plotBox.loX - (dx / pw) * curSpan, curSpan);
        },
        onZoom({ factor, localX, localY }) {
          if (mode === "geo") {
            if (lastGeoFrame) zoomGeoAt(factor, localX, localY);
            return;
          }
          const { minX, maxX } = store.bounds();
          const len = store.len();
          if (tier !== "interactive" || !isScrollableMode() || len < 2 || maxX <= minX) return;
          const fullSpan = maxX - minX;
          const curSpan = Math.min(fullSpan, zoomSpanX ?? fullSpan);
          const pw = Math.max(1, plotBox.x1 - plotBox.x0);
          const ratio = Math.max(0, Math.min(1, (localX - plotBox.x0) / pw));
          const avgStep = fullSpan / Math.max(2, len - 1);
          const minSpan = Math.max(
            avgStep * 4,
            baseWindowX ? baseWindowX * 0.15 : fullSpan / 500,
            1e-3,
          );
          const nextSpan = Math.max(minSpan, Math.min(fullSpan, curSpan * factor));
          if (baseWindowX === null && nextSpan >= fullSpan * 0.995) {
            zoomSpanX = null;
            followLive = true;
            schedulePaint(managed);
            return;
          }
          zoomSpanX = nextSpan;
          const anchorX = plotBox.loX + ratio * curSpan;
          applyPanLoX(anchorX - ratio * nextSpan, nextSpan);
        },
        onLeave() {
          lastPointer = null;
          if (mode === "geo") {
            if (geoHoverFeatId !== -1) {
              geoHoverFeatId = -1;
              schedulePaint(managed);
            }
            return;
          }
          if (!minimapDrag) updateScrubByDataX(null, true);
        },
        onReset() {
          if (mode === "geo") {
            customDomainX = options.domainX ?? null;
            customDomainY = options.domainY ?? null;
            geoHoverFeatId = -1;
            schedulePaint(managed);
            return;
          }
          if (!isScrollableMode()) return;
          zoomSpanX = baseWindowX;
          followLive = true;
          schedulePaint(managed);
        },
      },
      {
        signal: ctrl.signal,
        wheelPan: mode === "geo" || baseWindowX !== null,
        pinchMode: "all",
        stopPropagation: options.stopPropagation,
      },
    );
  }

  loopWatch(
    root,
    ({ visible, active }) => {
      managed.visible = visible;
      if (active && dirtyWhileHidden && !destroyed) {
        schedulePaint(managed);
      }
    },
    { signal: ctrl.signal },
  );

  root.addEventListener(
    "keydown",
    (ev) => {
      if (tier !== "interactive") return;
      const g = store.grid();
      if (mode === "grid" && g.rows > 0 && g.cols > 0) {
        if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(ev.key)) return;
        ev.preventDefault();
        const r = Math.max(
          0,
          Math.min(
            g.rows - 1,
            (scrub?.row ?? 0) + (ev.key === "ArrowDown" ? 1 : ev.key === "ArrowUp" ? -1 : 0),
          ),
        );
        const col = Math.max(
          0,
          Math.min(
            g.cols - 1,
            (scrub?.col ?? 0) + (ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : 0),
          ),
        );
        const cellIdx = r * g.cols + col;
        scrub = {
          idx: cellIdx,
          row: r,
          col,
          dataX: col,
          dataY: null,
          label: `[r${r}, c${col}] = ${fmtNum(g.origin + g.data[cellIdx])}`,
        };
        lmn.announce(scrub.label);
        schedulePaint(managed);
        return;
      }

      const len = store.len();
      if (len === 0 || (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight")) return;
      ev.preventDefault();
      const cur = scrub ? scrub.idx : len >> 1;
      const step = ev.shiftKey ? Math.max(1, len >> 5) : 1;
      const next = Math.max(0, Math.min(len - 1, cur + (ev.key === "ArrowRight" ? step : -step)));
      updateScrubByDataX(store.valAt(0, next), true);
      if (scrub) lmn.announce(scrub.label);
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
      if (!destroyed) schedulePaint(managed);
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
      if (h > 0) cachedH = h;
      if (w > 0 && Math.abs(w - cachedW) >= 4) {
        cachedW = w;
        schedulePaint(managed);
      }
    });
    ro.observe(figEl);
    ctrl.signal.addEventListener("abort", () => ro.disconnect(), { once: true });
  }

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    ctrl.abort();
    unschedulePaint(managed);
    registry.delete(id);

    store.releaseQuota();
    if (tier === "interactive") {
      Atomics.sub(atomics, Q_VIS_CHARTS_INTERACTIVE, 1);
      backfillInteractiveSlots();
    }
    Atomics.sub(atomics, Q_VIS_CHARTS_MOUNTED, 1);
    notifyTelemetry();
  };

  root._teardown = destroy;

  const done = (async () => {
    if (inputOrCtx === null || inputOrCtx === undefined) {
      streaming = false;
      if (!destroyed) schedulePaint(managed);
      return;
    }
    if (isVisFrame(inputOrCtx)) {
      if (mode === "geo") {
        lastGeoFrame = cloneGeoFrame(inputOrCtx);
        inputOrCtx.release?.();
        streaming = false;
        if (!destroyed && !ctrl.signal.aborted) schedulePaint(managed);
        return;
      }
      store.ingest(inputOrCtx);
      if (!destroyed && !ctrl.signal.aborted) {
        store.flushStage();
        streaming = false;
        schedulePaint(managed);
      }
      return;
    }
    if (Symbol.asyncIterator in Object(inputOrCtx)) {
      const streamable =
        typeof inputOrCtx[OPEN_TAG] === "function" ? inputOrCtx[OPEN_TAG](ctrl.signal) : inputOrCtx;
      for await (const item of streamable) {
        if (destroyed || ctrl.signal.aborted) {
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
        if (!destroyed) schedulePaint(managed);
      }
      if (destroyed || ctrl.signal.aborted) return;
      store.flushStage();
      streaming = false;
      schedulePaint(managed);
      return;
    }
    if (Symbol.iterator in Object(inputOrCtx)) {
      for (const item of inputOrCtx) {
        if (destroyed || ctrl.signal.aborted) {
          item?.release?.();
          break;
        }
        store.ingest(item);
      }
      if (destroyed || ctrl.signal.aborted) return;
      store.flushStage();
      streaming = false;
      schedulePaint(managed);
      return;
    }
    destroy();
    throw new TypeError("vis: input must be a VisFrame or Iterable/AsyncIterable of VisFrames.");
  })();

  return Object.defineProperties(root, {
    mode: { get: () => modePromise, enumerable: true },
    tier: { get: () => tier, enumerable: true },
    done: { value: done, enumerable: true },
    push: {
      value: (/** @type {import("./vis-gov.js").VisFrame} */ frame) => {
        if (destroyed) {
          frame?.release?.();
          return;
        }
        if (mode === "geo" && isVisFrame(frame)) {
          lastGeoFrame = cloneGeoFrame(frame);
          frame.release?.();
          schedulePaint(managed);
          return;
        }
        store.ingest(frame);
        schedulePaint(managed);
      },
    },
    set: {
      value: (/** @type {import("./vis-gov.js").VisFrame} */ frame) => {
        if (destroyed) {
          frame?.release?.();
          return;
        }
        if (mode === "geo" && isVisFrame(frame)) {
          lastGeoFrame = cloneGeoFrame(frame);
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
        if (destroyed) return;
        customDomainX = options.domainX ?? null;
        customDomainY = options.domainY ?? null;
        geoHoverFeatId = -1;
        if (isVisFrame(nextSource)) {
          /** @type {any} */ (root).set(nextSource);
        } else {
          schedulePaint(managed);
        }
      },
    },
    viewport: {
      value: (/** @type {import("./davis.d.ts").ViewportPatch | undefined} */ patch) => {
        if (patch?.domainX) {
          customDomainX = patch.domainX;
          lastDomainX = patch.domainX;
        }
        if (patch?.domainY) {
          customDomainY = patch.domainY;
          lastDomainY = patch.domainY;
        }
        if (patch && !destroyed) schedulePaint(managed);
        return Object.freeze({ domainX: lastDomainX, domainY: lastDomainY });
      },
    },
    inspect: {
      value: () =>
        Object.freeze({
          id,
          mode,
          renderer: lastRenderer,
          tier,
          visible: managed.visible !== false,
          points: mode === "geo" ? (lastGeoFrame?.shape[1] ?? 0) : store.points(),
          ingested: mode === "geo" ? (lastGeoFrame?.shape[1] ?? 0) : store.ingested(),
          bytes: mode === "geo" ? (lastGeoFrame?.data.byteLength ?? 0) : store.bytes(),
          estPaintMs: Number(estPaintMs.toFixed(2)),
          domainX: lastDomainX,
          domainY: lastDomainY,
        }),
    },
    [ON_INSPECT]: {
      value: () => /** @type {any} */ (root).inspect(),
    },
    activate: {
      value: () => {
        if (!destroyed) promoteToInteractive(managed);
      },
    },
    destroy: { value: destroy },
  });
}

export const vis = Object.assign(
  (/** @type {any} */ input, /** @type {import("./vis-gov.js").VisOptions} */ opts) =>
    mountVis("auto", input, opts),
  {
    infer,
    budget,
    inspect: visInspect,
    stream: visStream,
    telemetry,
    syncCursor: () => Object.assign(new EventTarget(), { /** @type {number | null} */ x: null }),
    FRAME_TAG,
    QUOTA_TAG,
    OPEN_TAG,
    bins: (/** @type {any} */ s, /** @type {import("./vis-gov.js").VisOptions} */ o) =>
      mountVis("bins", s, o),
    pie: (/** @type {any} */ s, /** @type {import("./vis-gov.js").VisOptions} */ o) =>
      mountVis("pie", s, o),
    line: (/** @type {any} */ s, /** @type {import("./vis-gov.js").VisOptions} */ o) =>
      mountVis("line", s, o),
    scatter: (/** @type {any} */ s, /** @type {import("./vis-gov.js").VisOptions} */ o) =>
      mountVis("scatter", s, o),
    area: (/** @type {any} */ s, /** @type {import("./vis-gov.js").VisOptions} */ o) =>
      mountVis("area", s, o),
    spans: (/** @type {any} */ s, /** @type {import("./vis-gov.js").VisOptions} */ o) =>
      mountVis("spans", s, o),
    candle: (/** @type {any} */ s, /** @type {import("./vis-gov.js").VisOptions} */ o) =>
      mountVis("candle", s, o),
    grid: (/** @type {any} */ s, /** @type {import("./vis-gov.js").VisOptions} */ o) =>
      mountVis("grid", s, o),
    geo: (/** @type {any} */ s, /** @type {import("./vis-gov.js").VisOptions} */ o) => {
      assertGeoProjection(o?.projection);
      return mountVis("geo", s, o);
    },
  },
);
