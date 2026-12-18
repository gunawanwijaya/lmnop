// @ts-check
import { da } from "../../src/davis/da/da.js";
import { cursor } from "../../src/davis/vis/cursor.js";
import { hitTestPart, paintPartCanvas } from "../../src/davis/vis/part.js";
import {
  bisectNearest,
  createChartStore,
  fmtNum,
  fmtTick,
  infer,
  isVisFrame,
  niceAxis,
} from "../../src/davis/vis/store.js";
import { vis } from "../../src/davis/vis/vis.js";
import {
  buildXySvg,
  computeXyViewport,
  paintXyCanvas,
  resolveVisThemeColor,
} from "../../src/davis/vis/xy.js";
import { lmn } from "../../src/lmn/lmn.js";

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  // 1. Thumb-safe cursor sandbox
  const cur = cursor("demo-thumb", { offsetPx: 12, touchOffsetPx: 52, touchHeadroomPx: 64 });
  const xhair = lmn("div", { "data-davis": "crosshair", hidden: true });
  const xtip = lmn("div", { "data-davis": "tooltip", class: "cur-tip", hidden: true });
  const curPad = lmn(
    "div",
    {
      "data-davis": "chart",
      class: "cur-pad",
      do: ({ el, on }) => {
        on(
          "pointermove",
          (ev) => {
            const pe = /** @type {PointerEvent} */ (ev);
            const rect = el.getBoundingClientRect();
            const xPx = pe.clientX - rect.left;
            const yPx = pe.clientY - rect.top;
            xtip.textContent = `x=${Math.round(xPx)}px (${pe.pointerType})`;
            cur.render(xhair, xtip, {
              xPx,
              yPx,
              tooltipWidth: 112,
              tooltipHeight: 24,
              bounds: { width: rect.width, height: rect.height },
              pointerType: pe.pointerType,
            });
          },
          { signal },
        );
        on("pointerleave", () => cur.render(xhair, xtip, { xPx: null }), { signal });
      },
    },
    [xhair, xtip],
  );

  // 2. Partition, XY & Store primitives
  const partCanvas = /** @type {HTMLCanvasElement} */ (
    lmn("canvas", { class: "dv-canvas", width: 320, height: 170 })
  );
  const xySvgHost = lmn("div", { class: "dv-svg-wrap" });
  const xyCanvas = /** @type {HTMLCanvasElement} */ (
    lmn("canvas", { class: "dv-canvas", width: 320, height: 170 })
  );
  const storeOut = lmn("pre");

  let dead = false;
  let storeMode = "line";
  /** @type {readonly string[]} */
  let storeLabels = [];
  const store = createChartStore(
    /** @type {any} */ ({
      id: 9001,
      isDead: () => dead,
      getTier: () => "interactive",
      getMode: () => storeMode,
      setMode: (/** @type {string} */ m) => {
        storeMode = m;
      },
      getLabels: () => storeLabels,
      setLabels: (/** @type {readonly string[]} */ l) => {
        storeLabels = l;
      },
      onScrubClamp: () => {},
    }),
  );
  signal.addEventListener(
    "abort",
    () => {
      dead = true;
      store.releaseQuota();
    },
    { once: true },
  );

  function renderVisPrimitives() {
    store.clear();
    const frame = da.frame(
      [
        [0, 1, 2, 3, 4],
        [12, 28, 19, 44, 37],
      ],
      { kind: "cols", cols: ["x", "latency"] },
    );
    store.ingest(/** @type {any} */ (frame));
    const b = store.bounds();
    const inferredMode = infer(/** @type {any} */ (frame), frame.labels);
    const axis = niceAxis(b.minY, b.maxY);
    const nearestIdx = bisectNearest(store.xs(), store.originX(), store.len(), 2.3);

    const theme = {
      accent: resolveVisThemeColor(host, "--vis-accent", "#38bdf8"),
      down: resolveVisThemeColor(host, "--vis-down", "#f87171"),
      scrub: resolveVisThemeColor(host, "--vis-scrub", "#fbbf24"),
      ink: resolveVisThemeColor(host, "--vis-fg", "#e2e8f0"),
      muted: resolveVisThemeColor(host, "--vis-muted", "#94a3b8"),
      grid: resolveVisThemeColor(host, "--vis-grid", "rgba(148,163,184,0.2)"),
      bg: resolveVisThemeColor(host, "--vis-bg", "#0b0f19"),
    };

    // part.js grid + hitTestPart
    const gridData = new Float32Array([10, 40, 75, 25, 90, 55, 15, 65, 80]);
    const partGeom = {
      mode: "grid",
      pw: 272,
      ph: 130,
      x0: 28,
      x1: 300,
      y0: 14,
      y1: 144,
      minY: 0,
      maxY: 100,
      grid: { rows: 3, cols: 3, data: gridData, origin: 0 },
      theme,
    };
    const pCtx = partCanvas.getContext("2d");
    if (pCtx) {
      pCtx.clearRect(0, 0, partCanvas.width, partCanvas.height);
      paintPartCanvas(pCtx, partGeom);
    }
    const partHit = hitTestPart({
      mode: "grid",
      mousePx: 164,
      mousePy: 79,
      pw: partGeom.pw,
      ph: partGeom.ph,
      plotBox: { x0: partGeom.x0, y0: partGeom.y0 },
      grid: partGeom.grid,
    });

    // xy.js computeXyViewport + buildXySvg + paintXyCanvas
    const vp = computeXyViewport({
      mode: "line",
      len: store.len(),
      dims: store.dims(),
      minX: b.minX,
      maxX: b.maxX,
      minY: b.minY,
      maxY: b.maxY,
      baseWindowX: null,
      zoomSpanX: null,
      followLive: true,
      pinnedLoX: b.minX,
      valAt: store.valAt,
      xs: store.xs,
      originX: store.originX,
    });
    const [x0, y0, pw, ph] = [34, 14, 272, 124];
    const [x1, y1] = [x0 + pw, y0 + ph];
    const spanX = Math.max(1e-9, vp.hiX - vp.loX);
    const spanY = Math.max(1e-9, vp.yb.hi - vp.yb.lo);
    const xyGeom = {
      mode: "line",
      dims: store.dims(),
      len: store.len(),
      visStart: vp.visStart,
      visEnd: vp.visEnd,
      pw,
      ph,
      x0,
      x1,
      y0,
      y1,
      loX: vp.loX,
      hiX: vp.hiX,
      yb: vp.yb,
      sx: (/** @type {number} */ v) => x0 + ((v - vp.loX) / spanX) * pw,
      sy: (/** @type {number} */ v) => y1 - ((v - vp.yb.lo) / spanY) * ph,
      valAt: store.valAt,
      ols: store.ols(),
      theme,
    };

    xySvgHost.replaceChildren(lmn("svg", { viewBox: "0 0 320 170" }, buildXySvg(xyGeom)));
    const xyCtx = xyCanvas.getContext("2d");
    if (xyCtx) {
      xyCtx.clearRect(0, 0, xyCanvas.width, xyCanvas.height);
      paintXyCanvas(xyCtx, xyGeom);
    }

    storeOut.textContent = JSON.stringify(
      {
        isVisFrame: isVisFrame(frame),
        inferredMode,
        visInferReady: Boolean(vis.infer),
        niceAxis: axis,
        fmtNum: fmtNum(142500),
        fmtTick: fmtTick(44, axis.step),
        bisectNearestIdx: nearestIdx,
        store: {
          dims: store.dims(),
          len: store.len(),
          ingested: store.ingested(),
          points: store.points(),
          bytes: store.bytes(),
          bounds: b,
        },
        hitTestPart: partHit,
      },
      null,
      2,
    );
  }

  host.append(
    lmn("section", { class: "panel" }, [
      lmn("strong", null, "1. Thumb-Safe Crosshair & Tooltip Bus (davis/vis/cursor)"),
      lmn(
        "div",
        { class: "meta" },
        "Hover or touch-drag inside the box to verify 52px touch clearance & translate3d positioning.",
      ),
      curPad,
    ]),
    lmn("section", { class: "panel" }, [
      lmn("div", { class: "bar" }, [
        lmn(
          "strong",
          null,
          "2. Partition, XY & Store Primitives (part.js, xy.js, store.js, vis.infer)",
        ),
        lmn(
          "button",
          {
            type: "button",
            class: "primary push-end",
            do: ({ on }) => {
              on("click", renderVisPrimitives, { signal });
            },
          },
          "Re-run",
        ),
      ]),
      lmn("div", { class: "dv-row-3" }, [
        lmn("div", { class: "dv-box" }, [
          lmn("div", { class: "tag" }, "part.js paintPartCanvas (grid)"),
          partCanvas,
        ]),
        lmn("div", { class: "dv-box" }, [
          lmn("div", { class: "tag" }, "xy.js buildXySvg"),
          xySvgHost,
        ]),
        lmn("div", { class: "dv-box" }, [
          lmn("div", { class: "tag" }, "xy.js paintXyCanvas"),
          xyCanvas,
        ]),
      ]),
      storeOut,
    ]),
  );

  renderVisPrimitives();
  window.addEventListener("lmnop:theme", renderVisPrimitives, { signal });
}
