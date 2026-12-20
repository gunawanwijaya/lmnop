// @ts-check

import { lmn } from "../../lmn/lmn.js";
import { pressure as loopPressure } from "../../op/scheduler.js";
import { localCfg, schedulePaint } from "./gov.js";
import { bisectNearest, fmtNum } from "./store.js";
import { buildXySvg, computeXyViewport, paintXyCanvas, resolveVisThemeColor } from "./xy.js";

/**
 * @typedef {{
 *   idx: number,
 *   dataX: number,
 *   dataY: number | null,
 *   label: string,
 *   row?: number,
 *   col?: number,
 * }} ScrubPoint
 * @typedef {{
 *   x0: number,
 *   x1: number,
 *   y0: number,
 *   y1: number,
 *   loX: number,
 *   hiX: number,
 *   loY: number,
 *   hiY: number,
 *   visStart: number,
 *   visEnd: number,
 *   windowed: boolean,
 * }} PlotBox
 * @typedef {{
 *   candleSvg?: (g: any, th: any, ink: string) => Element[],
 *   candleCanvas?: (c: CanvasRenderingContext2D, g: any, th: any, ink: string, stride: number) => void,
 *   binsSvg?: (g: any, colors: any) => Element[],
 *   binsCanvas?: (c: CanvasRenderingContext2D, g: any, colors: any) => void,
 *   binsHit?: (h: any) => any,
 *   partSvg?: (g: any) => Element[],
 *   partCanvas?: (c: CanvasRenderingContext2D, g: any) => void,
 *   partHit?: (h: any) => any,
 *   geoAssert?: (projection: any) => void,
 *   geoRender?: (c: CanvasRenderingContext2D, frame: any, opts: any) => any,
 *   geoHit?: (c: CanvasRenderingContext2D, targets: any, x: number, y: number, r?: number) => any,
 * }} VisDriver
 * @typedef {{
 *   ink: string,
 *   muted: string,
 *   grid: string,
 *   accent: string,
 *   scrub: string,
 *   up: string,
 *   down: string,
 *   bg: string,
 * }} VisTheme
 * @typedef {{
 *   destroyed: boolean,
 *   tier: import("./gov.js").VisTier,
 *   mode: Exclude<import("./gov.js").VisMode, "auto">,
 *   driver: VisDriver,
 *   theme: VisTheme | null,
 *   lastGeoFrame: import("./gov.js").VisFrame | null,
 *   geoTargets: import("./geo.js").GeoHitTarget[],
 *   geoHoverFeatId: number,
 *   geoTransform: { scale: number, offX: number, offY: number },
 *   dirtyWhileHidden: boolean,
 *   customDomainX: readonly [number, number] | null,
 *   customDomainY: readonly [number, number] | null,
 *   lastDomainX: readonly [number, number],
 *   lastDomainY: readonly [number, number],
 *   lastRenderer: "svg" | "canvas",
 *   canvasEl: HTMLCanvasElement | null,
 *   cachedW: number,
 *   cachedH: number,
 *   estPaintMs: number,
 *   sliceLabels: NonNullable<import("./gov.js").VisOptions["labels"]>,
 *   streaming: boolean,
 *   scrub: ScrubPoint | null,
 *   lastPointer: { mx: number, my: number } | null,
 *   zoomSpanX: number | null,
 *   followLive: boolean,
 *   pinnedLoX: number,
 *   plotBox: PlotBox,
 * }} VisState
 */

/**
 * Create the SVG/Canvas paint loop and scrub hit-tester for a mounted chart.
 * @param {{
 *   st: VisState,
 *   root: HTMLElement,
 *   stageBox: HTMLElement,
 *   liveBtnEl: HTMLElement,
 *   metaTextEl: HTMLElement,
 *   chrome: boolean,
 *   geoProjection: import("../davis.d.ts").GeoProjection | undefined,
 *   baseWindowX: number | null,
 *   options: import("./gov.js").VisOptions,
 *   store: ReturnType<typeof import("./store.js").createChartStore>,
 *   isScrollableMode: () => boolean,
 *   getManaged: () => import("./gov.js").ManagedChart,
 * }} ctx
 */
export function createPaintController(ctx) {
  const {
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
    getManaged,
  } = ctx;

  /** @type {SVGSVGElement | null} */
  let svgEl = null;
  let lastMetaText = "";
  let lastRendererTag = "";

  const paint = () => {
    if (st.destroyed) return;
    const managed = getManaged();
    if (managed.visible === false) {
      st.dirtyWhileHidden = true;
      return;
    }
    st.dirtyWhileHidden = false;
    const geoFrame = st.lastGeoFrame;
    if (st.mode === "geo" && geoFrame) {
      const gw = stageBox.clientWidth || 520;
      const gh = stageBox.clientHeight || 210;
      svgEl = null;
      st.lastRenderer = "canvas";
      const dpr = loopPressure() >= 1 ? 1 : Math.min(2, globalThis.devicePixelRatio || 1);
      let cEl = st.canvasEl;
      if (!cEl) {
        cEl = /** @type {HTMLCanvasElement} */ (lmn("canvas", { class: "davis-vis-surface" }));
        st.canvasEl = cEl;
        lmn(stageBox, null, [cEl]);
      }
      const tw = Math.round(gw * dpr);
      const th = Math.round(gh * dpr);
      if (cEl.width !== tw || cEl.height !== th) {
        lmn(cEl, { width: tw, height: th });
      }
      const c = cEl.getContext("2d");
      if (c) {
        c.save();
        c.scale(dpr, dpr);
        c.clearRect(0, 0, gw, gh);
        const geoRender = st.driver.geoRender;
        if (!geoRender) {
          c.restore();
          return;
        }
        const res = geoRender(c, geoFrame, {
          projection: /** @type {import("../davis.d.ts").GeoProjection} */ (geoProjection),
          width: gw,
          height: gh,
          pad: chrome ? 8 : 0,
          domainX: st.customDomainX,
          domainY: st.customDomainY,
          hoverFeatId: st.geoHoverFeatId,
          underlay: options.underlay,
          requestPaint: () => schedulePaint(managed),
        });
        st.geoTargets = res.targets;
        st.lastDomainX = res.domainX;
        st.lastDomainY = res.domainY;
        st.geoTransform = { scale: res.scale, offX: res.offX, offY: res.offY };
        c.restore();
      }
      if (chrome) {
        liveBtnEl.hidden = true;
        metaTextEl.textContent = `geo (${geoProjection}) · ${geoFrame.shape[1]} pts`;
      }
      return;
    }

    const p0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    managed.measure();
    const cw = Math.max(200, Math.round(st.cachedW));
    const ch = Math.max(130, Math.round(st.cachedH - 24));
    const x0 = st.mode === "pie" ? 12 : 48;
    const x1 = cw - 12;
    const y0 = 12;
    const y1 = ch - 22;
    const pw = Math.max(1, x1 - x0);
    const ph = Math.max(1, y1 - y0);

    const { minX, maxX, minY, maxY } = store.bounds();
    const len = store.len();
    const dims = store.dims();
    let theme = st.theme;
    if (!theme) {
      theme = {
        ink: resolveVisThemeColor(root, "--vis-fg", "#f8fafc"),
        muted: resolveVisThemeColor(root, "--vis-muted", "#94a3b8"),
        grid: resolveVisThemeColor(root, "--vis-grid", "rgba(148,163,184,0.15)"),
        accent: resolveVisThemeColor(root, "--vis-accent", "#38bdf8"),
        scrub: resolveVisThemeColor(root, "--vis-scrub", "#fbbf24"),
        up: resolveVisThemeColor(root, "--vis-up", "#34d399"),
        down: resolveVisThemeColor(root, "--vis-down", "#f87171"),
        bg: resolveVisThemeColor(root, "--vis-bg", "#090e1a"),
      };
      if (root.isConnected) st.theme = theme;
    }
    const vp = computeXyViewport({
      mode: st.mode,
      len,
      dims,
      minX,
      maxX,
      minY,
      maxY,
      baseWindowX,
      zoomSpanX: st.zoomSpanX,
      followLive: st.followLive,
      pinnedLoX: st.pinnedLoX,
      customDomainX: st.customDomainX,
      customDomainY: st.customDomainY,
      valAt: store.valAt,
      xs: store.xs,
      originX: store.originX,
    });
    st.pinnedLoX = vp.nextPinnedLoX;

    const retained = store.points();
    const useSvg =
      !st.streaming &&
      !vp.windowed &&
      st.mode !== "grid" &&
      retained > 0 &&
      retained <= localCfg.svgCeiling;

    const plotBox = {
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
    st.plotBox = plotBox;
    st.lastDomainX = [vp.loX, vp.hiX];
    st.lastDomainY = [vp.yb.lo, vp.yb.hi];

    const curScrub = st.scrub;
    if (vp.windowed && curScrub && len > 0) {
      if (st.lastPointer && managed.hovered) {
        const ratio = Math.max(0, Math.min(1, (st.lastPointer.mx - x0) / pw));
        const nextTargetX = vp.loX + ratio * (vp.hiX - vp.loX);
        const idx = bisectNearest(store.xs(), store.originX(), len, nextTargetX);
        const dx = store.valAt(0, idx);
        const numY =
          st.mode === "area"
            ? (store.valAt(1, idx) + store.valAt(2, idx)) * 0.5
            : st.mode === "candle"
              ? store.valAt(3, idx)
              : store.dims() > 1
                ? store.valAt(1, idx)
                : dx;
        const dyLabel =
          st.mode === "area"
            ? `${fmtNum(store.valAt(1, idx))}..${fmtNum(store.valAt(2, idx))}`
            : st.mode === "candle"
              ? `O=${fmtNum(store.valAt(2, idx))} H=${fmtNum(store.valAt(5, idx))} L=${fmtNum(store.valAt(1, idx))} C=${fmtNum(store.valAt(4, idx))}`
              : fmtNum(numY);
        st.scrub = { idx, dataX: dx, dataY: numY, label: `x=${fmtNum(dx)} y=${dyLabel}` };
      } else if (curScrub.dataX < vp.loX || curScrub.dataX > vp.hiX) {
        st.scrub = null;
      }
    }

    const sx = (/** @type {number} */ v) =>
      x0 + ((v - plotBox.loX) / (plotBox.hiX - plotBox.loX || 1)) * pw;
    const sy = (/** @type {number} */ v) =>
      y1 - ((v - plotBox.loY) / (plotBox.hiY - plotBox.loY || 1)) * ph;
    const activeScrub = st.tier === "interactive" ? st.scrub : null;

    if (useSvg) {
      st.canvasEl = null;
      const geo = {
        mode: st.mode,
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
        driver: st.driver,
        minX,
        maxX,
        minY,
        maxY,
        labels: st.sliceLabels,
        ols: store.ols(),
        scrub: activeScrub,
        formatX: options.formatX,
        valAt: store.valAt,
        sx,
        sy,
      };
      const nodes =
        st.mode === "pie" || st.mode === "spans"
          ? (st.driver.partSvg?.(geo) ?? [])
          : st.mode === "bins"
            ? (st.driver.partSvg?.(geo) ?? st.driver.binsSvg?.(geo, geo.theme) ?? [])
            : buildXySvg(geo);

      st.lastRenderer = "svg";
      if (!svgEl) {
        svgEl = lmn("svg", { class: "davis-vis-surface", viewBox: `0 0 ${cw} ${ch}` }, nodes);
        lmn(stageBox, null, [svgEl]);
      } else {
        lmn(svgEl, { viewBox: `0 0 ${cw} ${ch}` }, nodes);
      }
    } else {
      svgEl = null;
      st.lastRenderer = "canvas";
      const dpr = loopPressure() >= 1 ? 1 : Math.min(2, globalThis.devicePixelRatio || 1);
      let cEl = st.canvasEl;
      if (!cEl) {
        cEl = /** @type {HTMLCanvasElement} */ (lmn("canvas", { class: "davis-vis-surface" }));
        st.canvasEl = cEl;
        lmn(stageBox, null, [cEl]);
      }
      const tw = Math.round(cw * dpr);
      const th = Math.round(ch * dpr);
      if (cEl.width !== tw || cEl.height !== th) {
        lmn(cEl, { width: tw, height: th });
      }
      const c = cEl.getContext("2d");
      if (c) {
        c.save();
        c.scale(dpr, dpr);
        c.clearRect(0, 0, cw, ch);

        const geo = {
          mode: st.mode,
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
          driver: st.driver,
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

        if (st.mode === "grid" || st.mode === "pie" || st.mode === "spans") {
          st.driver.partCanvas?.(c, geo);
        } else if (st.mode === "bins") {
          if (st.driver.partCanvas) st.driver.partCanvas(c, geo);
          else if (geo.len > 0) st.driver.binsCanvas?.(c, geo, geo.theme);
        } else {
          paintXyCanvas(c, geo);
        }

        if (st.mode === "spans" && Number.isFinite(plotBox.loX) && Number.isFinite(plotBox.hiX)) {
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
          c.fillStyle = st.followLive ? theme.up : theme.scrub;
          c.fillRect(x0 + tStart * pw, barY, Math.max(12, tWidth * pw), 4);
        }

        c.restore();
      }
    }

    const rendererTag = useSvg ? "svg" : "canvas";
    const { m2x, m2y, cxy } = store.ols();
    const r2Info =
      st.mode === "scatter" && m2x > 0 && m2y > 0
        ? ` · R²=${((cxy * cxy) / (m2x * m2y)).toFixed(2)}`
        : "";
    const winInfo = vp.windowed ? (st.followLive ? " · LIVE" : " · SCROLL") : "";
    const tierTag = st.tier === "interactive" ? "interactive" : "passive · click";
    const metaScrub = st.scrub;
    const metaText = metaScrub
      ? `[vis.${st.mode} · ${rendererTag}${winInfo}] ${metaScrub.label}${r2Info} · ${fmtNum(retained)} pts`
      : `[vis.${st.mode} · ${rendererTag} · ${tierTag}${winInfo}] ${fmtNum(retained)}/${fmtNum(store.ingested())} pts${r2Info}`;

    if (chrome) {
      const showLivePill = vp.windowed && isScrollableMode();
      liveBtnEl.hidden = !showLivePill;
      if (showLivePill) {
        const nextLiveAttr = st.followLive ? "true" : "false";
        if (liveBtnEl.getAttribute("data-live") !== nextLiveAttr) {
          lmn(liveBtnEl, { "data-live": nextLiveAttr }, st.followLive ? "● LIVE" : "⏭ GO LIVE");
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
    st.estPaintMs = st.estPaintMs * 0.5 + dt * 0.5;
  };

  /**
   * @param {number | null} targetDataX
   * @param {boolean} broadcast
   * @param {number} [mousePx]
   * @param {number} [mousePy]
   */
  const updateScrubByDataX = (targetDataX, broadcast, mousePx, mousePy) => {
    const hasData = store.points() > 0;
    if (st.tier !== "interactive" || !hasData) return;
    const managed = getManaged();

    if (targetDataX === null || !Number.isFinite(targetDataX)) {
      if (!st.scrub && !managed.hovered) return;
      managed.hovered = false;
      st.scrub = null;
      if (broadcast && options.sync) {
        options.sync.x = null;
        options.sync.dispatchEvent(new Event("sync"));
      }
      schedulePaint(managed);
      return;
    }

    const { minX, maxX, minY, maxY } = store.bounds();
    const len = store.len();
    managed.measure();
    const plotBox = st.plotBox;
    const pw = Math.max(1, plotBox.x1 - plotBox.x0);
    const ph = Math.max(1, plotBox.y1 - plotBox.y0);
    const cw = Math.max(200, Math.round(st.cachedW));
    const ch = Math.max(130, Math.round(st.cachedH - 24));

    const partHit =
      (st.driver.partHit ?? (st.mode === "bins" ? st.driver.binsHit : null))?.({
        mode: st.mode,
        mousePx,
        mousePy,
        pw,
        ph,
        plotBox,
        cw,
        ch,
        len,
        labels: st.sliceLabels,
        minX,
        maxX,
        minY,
        maxY,
        grid: store.grid(),
        valAt: store.valAt,
        targetDataX,
        svgBinsCount: !st.streaming && !plotBox.windowed && len <= localCfg.svgCeiling ? 20 : 24,
      }) ?? null;

    if (partHit) {
      if (partHit.clear) {
        if (st.scrub) {
          st.scrub = null;
          schedulePaint(managed);
        }
        return;
      }
      st.scrub = partHit.scrub;
      schedulePaint(managed);
      return;
    }

    let idx = 0;
    const spanX = plotBox.hiX - plotBox.loX || 1;
    const spanY = plotBox.hiY - plotBox.loY || 1;

    if (st.mode === "line" || st.mode === "area" || st.mode === "candle") {
      idx = bisectNearest(store.xs(), store.originX(), len, targetDataX);
    } else if (st.mode === "scatter") {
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
        if (st.scrub) {
          st.scrub = null;
          schedulePaint(managed);
        }
        return;
      }
    }

    const dx = store.valAt(0, idx);
    const numY =
      st.mode === "area"
        ? (store.valAt(1, idx) + store.valAt(2, idx)) * 0.5
        : st.mode === "candle"
          ? store.valAt(3, idx)
          : store.dims() > 1
            ? store.valAt(1, idx)
            : null;
    const dy =
      st.mode === "area"
        ? `${fmtNum(store.valAt(1, idx))}..${fmtNum(store.valAt(2, idx))}`
        : st.mode === "candle"
          ? `O=${fmtNum(store.valAt(2, idx))} H=${fmtNum(store.valAt(5, idx))} L=${fmtNum(store.valAt(1, idx))} C=${fmtNum(store.valAt(4, idx))}`
          : fmtNum(store.dims() > 1 ? store.valAt(1, idx) : dx);

    st.scrub = { idx, dataX: dx, dataY: numY, label: `x=${fmtNum(dx)} y=${dy}` };
    if (broadcast && options.sync) {
      options.sync.x = dx;
      options.sync.dispatchEvent(new Event("sync"));
    }
    schedulePaint(managed);
  };

  return { paint, updateScrubByDataX };
}
