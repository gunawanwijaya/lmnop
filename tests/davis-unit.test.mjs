// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import { align } from "../src/davis/da/align.js";
import { da, OPEN_TAG, QUOTA_TAG } from "../src/davis/da/da.js";
import { decimate } from "../src/davis/da/decimate.js";
import { ring } from "../src/davis/da/ring.js";
import { topology } from "../src/davis/da/topology.js";
import { cursor } from "../src/davis/vis/cursor.js";
import { cdpModule, runCdpUnits, withBrowser } from "./_lib.mjs";

/**
 * @param {{
 *   da: typeof import("../src/davis/da/da.js").da,
 *   vis: any,
 *   lmn: typeof import("../src/lmnop.js").lmn,
 * }} deps
 */
function visBrowserUnit({ da, vis, lmn }) {
  const raf = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
  /** @param {number} ms */
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const getGrid = () => {
    let grid = /** @type {HTMLElement | null} */ (document.getElementById("vis-grid"));
    if (!grid) {
      const root = document.getElementById("root");
      if (!root) throw new Error("Missing #root mount");
      grid = /** @type {HTMLElement} */ (
        lmn("div", {
          id: "vis-grid",
          style: "display:grid;grid-template-columns:repeat(3,320px);gap:8px",
        })
      );
      lmn(root, null, [grid]);
    }
    return grid;
  };

  const n = 60;
  const x = Float64Array.from({ length: n }, (_, i) => i);
  const y = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.2) * 50 + i);
  const yCorr = Float64Array.from({ length: n }, (_, i) => i * 2.5 + 10);
  const lo = Float64Array.from({ length: n }, (_, i) => y[i] - 5);
  const hi = Float64Array.from({ length: n }, (_, i) => y[i] + 5);

  /**
   * @param {number} svgCeiling
   * @param {number} maxInteractiveCharts
   * @param {number} winX
   */
  const runRenderPass = async (svgCeiling, maxInteractiveCharts, winX) => {
    const grid = getGrid();
    vis.budget({
      maxTotalPoints: 10_000_000,
      maxInteractiveCharts,
      maxInteractivePoints: 4000,
      passivePoints: 256,
      svgCeiling,
      frameBudget: 1000,
    });
    const sync = vis.cursor();
    {
      const defCur = vis.cursor();
      if (defCur.name !== "default") throw new Error("Expected default cursor name");
      defCur.x = 0;
      if (defCur.x !== 0) throw new Error("Expected finite 0 on cursor.x");

      const probeCur = vis.cursor("cdp-probe", {
        offsetPx: 10,
        touchOffsetPx: 48,
        touchHeadroomPx: 60,
      });
      const deadAc = new AbortController();
      deadAc.abort();
      probeCur.subscribe(() => {}, { signal: deadAc.signal })();
      let seenX = /** @type {number | null} */ (null);
      const subAc = new AbortController();
      const liveStopAc = new AbortController();
      const unsub = probeCur.subscribe(
        (/** @type {{ x: number | null }} */ s) => {
          seenX = s.x;
        },
        { signal: subAc.signal },
      );
      const stopLive = probeCur.subscribe(() => {}, { signal: liveStopAc.signal });
      liveStopAc.abort();
      stopLive();

      probeCur.x = 42;
      probeCur.x = Number.NaN;
      probeCur.move({ x: 120, pointerType: "touch", sourceId: "c1" });
      if (seenX !== 120 || probeCur.current.x !== 120 || probeCur.name !== "cdp-probe") {
        throw new Error("vis.cursor move/subscribe mismatch");
      }
      const xh = document.createElement("div");
      const tt = document.createElement("div");
      const placed = probeCur.render(xh, tt, {
        xPx: 80,
        yPx: 140,
        tooltipWidth: 90,
        tooltipHeight: 24,
        bounds: { width: 320, height: 240 },
        pointerType: "touch",
      });
      if (!placed || xh.hidden || tt.hidden || !xh.style.transform.includes("translate3d")) {
        throw new Error("vis.cursor render failed");
      }
      const mousePlaced = probeCur.render(xh, tt, {
        xPx: 64,
        bounds: { width: 320, height: 240 },
        pointerType: "mouse",
      });
      if (mousePlaced?.placement !== "bottom") {
        throw new Error("vis.cursor mouse render failed");
      }
      probeCur.x = null;
      probeCur.subscribe(() => {})();
      if (probeCur.render(xh, null, { xPx: 50 }) !== null) {
        throw new Error("vis.cursor render without tooltipEl should return null");
      }
      if (probeCur.render(xh, tt, { xPx: 50, bounds: { width: 320, height: 240 } }) === null) {
        throw new Error("vis.cursor render with omitted pointerType should fall back");
      }
      if (probeCur.render(xh, tt, { xPx: Number.NaN }) !== null) {
        throw new Error("vis.cursor NaN xPx should hide & return null");
      }
      probeCur.render(xh, tt, { xPx: null });
      if (!xh.hidden || !tt.hidden) throw new Error("vis.cursor null hide failed");
      if (probeCur.render(null, null, { xPx: null }) !== null) {
        throw new Error("vis.cursor null elements hide should return null");
      }
      if (probeCur.render(null, tt, { xPx: 50 }) !== null) {
        throw new Error("vis.cursor missing bounds should return null");
      }
      probeCur.clear("c1");
      probeCur.clear();
      probeCur.place({ x: 10, y: 10, width: 40, height: 20, bounds: { width: 320, height: 240 } });
      subAc.abort();
      unsub();
    }
    const cSpark = vis.spark(
      da.frame([
        [0, 1, 2],
        [2, 5, 3],
      ]),
    );
    cSpark.dispose();
    const cSparkNull = Object.assign({ setAttribute: undefined }, {});
    void cSparkNull;
    const cLine = vis.line(da.frame([x, y]), {
      sync,
      ...(winX ? { windowX: winX } : {}),
      label: "line",
    });
    const cArea = vis.area(da.frame([x, lo, hi]), {
      sync,
      ...(winX ? { windowX: winX } : {}),
      label: "area",
    });
    const cScatter = vis.scatter(da.frame([x, yCorr]), { label: "scatter" });
    const cCandle = vis.candle(
      da.frame([
        x,
        x.map((v) => v - 8),
        x.map((v) => v - 3),
        x,
        x.map((v) => v + 3),
        x.map((v) => v + 8),
      ]),
      { ...(winX ? { windowX: winX } : {}), label: "candle" },
    );
    const cBins = vis.bins(da.frame([y]), { label: "bins" });
    const cPie = vis.pie(da.frame([[40, 35, 25]]), { labels: ["A", "B", "C"] });
    const cPieFull = vis.pie(da.frame([[100]]), { labels: ["Solo"] });
    const cSpans = vis.spans(
      da.frame([
        [0, 10, 20, 30],
        [12, 12, 12, 15],
        [0, 1, 2, 3],
        [0, 2, 0, 1],
      ]),
    );
    const cGrid = vis.grid(
      da.frame(
        [
          [-1, 0, 1],
          [0.5, -0.5, 2],
        ],
        { kind: "grid" },
      ),
    );
    const all = [cLine, cArea, cScatter, cCandle, cBins, cPie, cPieFull, cSpans, cGrid];

    lmn(grid, null, all);
    await Promise.all(all.map((el) => el.done));
    await raf();

    for (const el of all) {
      el.activate();
      const stg = el.querySelector(".davis-vis-stage");
      if (!stg) continue;
      const r = stg.getBoundingClientRect();
      const cx = r.left + r.width * 0.5;
      const cy = r.top + r.height * 0.5;
      const mx = el === cPie ? cx + Math.min(r.width, r.height) * 0.3 : cx;
      const my = cy;
      stg.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 1, clientX: mx, clientY: my, bubbles: true }),
      );
      if (el === cLine) {
        stg.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -120,
            ctrlKey: true,
            clientX: mx,
            clientY: my,
            bubbles: true,
            cancelable: true,
          }),
        );
        stg.dispatchEvent(
          new WheelEvent("wheel", { deltaX: -40, bubbles: true, cancelable: true }),
        );
        stg.dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerId: 2,
            clientX: mx,
            clientY: r.bottom - 6,
            bubbles: true,
          }),
        );
        stg.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 2,
            clientX: mx - 20,
            clientY: r.bottom - 6,
            bubbles: true,
          }),
        );
        stg.dispatchEvent(
          new PointerEvent("pointerup", {
            pointerId: 2,
            clientX: mx - 20,
            clientY: r.bottom - 6,
            bubbles: true,
          }),
        );
        stg.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 1,
            clientX: mx,
            clientY: my,
            bubbles: true,
          }),
        );
      }
    }
    await raf();
    await raf();

    cLine.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    cLine.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true, bubbles: true }),
    );
    cGrid.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    cGrid.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    await raf();

    for (const [el, offX, offY] of /** @type {const} */ ([
      [cGrid, 2, 2],
      [cPie, 0.5, 0.5],
      [cScatter, 0.05, 0.95],
    ])) {
      const stg = el.querySelector(".davis-vis-stage");
      if (!stg) continue;
      const r = stg.getBoundingClientRect();
      stg.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: offX <= 1 ? r.left + r.width * offX : r.left + offX,
          clientY: offY <= 1 ? r.top + r.height * offY : r.top + offY,
          bubbles: true,
        }),
      );
    }
    await raf();

    for (const el of all) {
      el.querySelector(".davis-vis-stage")?.dispatchEvent(
        new PointerEvent("pointerleave", { bubbles: true }),
      );
    }
    cGrid.push(
      da.frame(
        [
          [2, 0],
          [0, -2],
        ],
        { kind: "grid" },
      ),
    );
    await raf();
    lmn(grid, null, []);
    await wait(15);
  };

  return {
    async svgSuiteAndInteractions() {
      await runRenderPass(500, 10, 0);
    },

    async canvasSuiteAndInteractions() {
      await runRenderPass(0, 10, 25);
    },

    async storeGovernorAndInputEdgeCases() {
      const grid = getGrid();
      vis.budget({
        maxTotalPoints: 10_000_000,
        maxInteractiveCharts: 3,
        maxInteractivePoints: 4096,
        passivePoints: 256,
        svgCeiling: 0,
        frameBudget: 16,
      });

      const ctrl = new AbortController();
      const cGrow = vis.line(
        da.frame([
          [0, 1, 2],
          [1, 2, 3],
        ]),
        { windowX: 200 },
      );
      const cNull = vis.line(null, { windowX: 200 });
      const cFlat = vis.line(
        da.frame([
          [0, 1, 2],
          [5, 5, 5],
        ]),
        { windowX: 100 },
      );
      const cScales = vis.line(
        da.frame([
          [0, 1, 2, 3],
          [2e9, 5e6, 5e4, 0.125],
        ]),
      );
      const cSmallK = vis.line(
        da.frame([
          [0, 1],
          [10_000, 10_005],
        ]),
      );
      const cSync = vis.line([
        da.frame([
          [0, 1, 2],
          [1, 2, 3],
        ]),
      ]);

      async function* asyncFrames() {
        yield da.frame([
          [0, 1],
          [10, 5],
        ]);
        yield [
          da.frame([
            [2, 3],
            [5, 5],
          ]),
          da.frame([[4], [1]]),
        ];
      }
      const cAsync = vis.line(asyncFrames());

      const selfChart = vis.line(
        vis.telemetry.stream({
          metric: "points",
          sample: 25,
          heartbeatMs: 60,
          signal: ctrl.signal,
        }),
        { windowX: 1 },
      );

      lmn(grid, null, [cGrow, cNull, cFlat, cScales, cSmallK, cSync, cAsync, selfChart]);
      await Promise.all([
        cGrow.done,
        cNull.done,
        cFlat.done,
        cScales.done,
        cSmallK.done,
        cSync.done,
        cAsync.done,
      ]);
      await raf();

      selfChart.activate();
      cFlat.activate();
      cScales.activate();
      cSmallK.activate();
      cGrow.activate();
      cGrow.push(
        da.frame([
          Float64Array.from({ length: 3000 }, (_, i) => i + 3),
          Float64Array.from({ length: 3000 }, (_, i) => 3000 - i),
        ]),
      );
      vis.budget({
        maxInteractiveCharts: 1,
        maxDaInflightPoints: 524_288,
        maxTotalPoints: 500,
        frameBudget: 0.0001,
      });
      cGrow.push(
        da.frame([
          [4000, 4001, 4002],
          [10, 5, 1],
        ]),
      );
      cGrow.push(
        da.frame([
          [4010, 4011],
          [7, 7],
        ]),
      );
      cGrow.push(da.frame([[4020], [9]]));
      await raf();
      await raf();

      let badPushThrew = false;
      try {
        cNull.push(/** @type {any} */ ({ notAFrame: true }));
      } catch (e) {
        badPushThrew = e instanceof TypeError;
      }
      if (!badPushThrew) throw new Error("Expected TypeError on invalid push()");

      let badInputThrew = false;
      try {
        await vis.line(/** @type {any} */ (123)).done;
      } catch (e) {
        badInputThrew = e instanceof TypeError;
      }
      if (!badInputThrew) throw new Error("Expected TypeError on invalid vis() input");
      for (const badVisCfg of [
        () => vis.line(null, { windowX: 0 }),
        () => vis.line(null, { windowX: Number.NaN }),
        () => vis.line(null, { domainX: /** @type {any} */ ("bad") }),
        () => vis.line(null, { domainX: /** @type {any} */ ([0]) }),
        () => vis.line(null, { domainX: [Number.NaN, 10] }),
        () => cNull.viewport({ domainY: [0, Number.POSITIVE_INFINITY] }),
      ]) {
        let vThrew = false;
        try {
          badVisCfg();
        } catch (e) {
          vThrew = e instanceof RangeError;
        }
        if (!vThrew) throw new Error("Expected RangeError on invalid vis domain/windowX");
      }

      async function* slowAsync() {
        yield da.frame([[0], [1]]);
        await wait(15);
        yield [da.frame([[1], [2]])];
      }
      const cAbort = vis.line(slowAsync());
      grid.appendChild(cAbort);
      await wait(5);
      cAbort.remove();
      await wait(25);

      ctrl.abort();
      lmn(grid, null, []);
      await wait(25);
      cNull.push(da.frame([[999], [999]]));

      /** @type {(() => void) | null} */
      let bindCb = null;
      const paneSlot = vis(
        /** @type {any} */ ({
          id: "p1",
          host: grid,
          state: { matrix: da.frame([x, y]), title: "layar-chart" },
          view: {},
          scope: {},
          signal: new AbortController().signal,
          lmn,
          bind(/** @type {() => void} */ fn) {
            bindCb = fn;
          },
        }),
      );
      /** @type {(() => void) | null} */ (bindCb)?.();
      lmn(grid, null, [paneSlot]);
      await raf();
      lmn(grid, null, []);
      await wait(20);
    },
    async multiSeriesLineAndTheme() {
      const root = document.getElementById("root") ?? document.body;
      const raf = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
      const host = lmn("div", {
        style:
          "width:480px;height:220px;color-scheme:light dark;--vis-fg:light-dark(#111827,#f3f4f6);--vis-accent:var(--vis-fg);",
      });
      root.append(host);

      const frame = da.frame([
        [0, 1, 2, 3, 4],
        [10, 22, Number.NaN, 35, 12],
        [5, 15, 20, 42, 9],
        [2, 8, 12, 6, 14],
        [4, 9, 11, 16, 7],
        [6, 13, 17, 19, 11],
        [8, 14, 16, 21, 13],
      ]);
      const chart = vis.line(frame, { label: "7-series line" });
      host.append(chart);
      await chart.done;
      await raf();
      await raf();

      // Trigger MutationObserver theme repaint
      document.documentElement.setAttribute("data-theme", "light");
      await raf();
      document.documentElement.removeAttribute("data-theme");
      await raf();

      // Exercise 7-series SVG & Canvas grouped tooltip cards (>4 series + "+1 more" overflow),
      // NaN gap handling, and crowded pill collision/clamping
      const nCols = Array.from({ length: 8 }, (_, c) =>
        Array.from({ length: 24 }, (_, i) =>
          c === 0 ? i : i === 6 && c === 1 ? Number.NaN : 10 + c * 4 + Math.sin(i * 0.3) * 3,
        ),
      );
      vis.budget({ maxInteractiveCharts: 32, maxInteractivePoints: 250_000, svgCeiling: 512 });
      /** @type {string} */
      const xyUrl = "/src/davis/vis/xy.js";
      const lineUrl = "/src/davis/vis/line.js";
      const { buildXySvg, paintXyCanvas } = /** @type {any} */ (await import(xyUrl));
      const { buildLineSvg, paintLineCanvas } = /** @type {any} */ (await import(lineUrl));
      /**
       * @param {number} dimsCount
       * @param {(col: number, i: number) => number} yFn
       * @param {number} [hxVal]
       */
      const mkGeo = (dimsCount, yFn, hxVal = 80) => ({
        mode: "line",
        cw: 320,
        ch: 120,
        x0: 40,
        x1: 300,
        y0: 10,
        y1: 100,
        pw: 260,
        ph: 90,
        loX: 0,
        hiX: 10,
        visStart: 0,
        visEnd: 4,
        len: 5,
        dims: dimsCount,
        yb: { lo: 0, hi: 100, step: 50, ticks: [0, 50, 100] },
        theme: {
          ink: "#f8fafc",
          bg: "#090e1a",
          muted: "#94a3b8",
          grid: "#1e293b",
          accent: "#38bdf8",
          scrub: "#fbbf24",
        },
        driver: { lineSvg: buildLineSvg, lineCanvas: paintLineCanvas },
        ols: null,
        scrub: { idx: 2, dataX: (hxVal - 40) / 26, dataY: 50, label: "x=2" },
        valAt: (/** @type {number} */ col, /** @type {number} */ i) =>
          col === 0 ? i * 2.5 : yFn(col, i),
        sx: (/** @type {number} */ x) => 40 + (x / 10) * 260,
        sy: (/** @type {number} */ y) => 100 - (y / 100) * 90,
      });
      // 1) 8-col (7-series -> ov.card + "+1 more") on both left & right flip edges in SVG & Canvas
      const cvs = document.createElement("canvas");
      cvs.width = 320;
      cvs.height = 120;
      const ctx2d = cvs.getContext("2d");
      for (const xPos of [2, 9.5]) {
        const g7 = mkGeo(
          8,
          (col, i) => (col === 2 && i === 1 ? Number.NaN : col * 12),
          40 + xPos * 26,
        );
        g7.scrub.dataX = xPos;
        buildXySvg(g7);
        if (ctx2d) paintXyCanvas(ctx2d, g7);
      }
      // 2) 5-col (4-series -> 2..4 inline stacked pills) clustered at bottom to hit over > 0 backtrack
      const g4 = mkGeo(5, (col) => col * 0.5, 120);
      g4.scrub.dataX = 3;
      buildXySvg(g4);
      if (ctx2d) paintXyCanvas(ctx2d, g4);
      for (const opts of [{}, { windowX: 12 }]) {
        const multi = vis.line(da.frame(nCols), opts);
        multi.style.cssText = "position:fixed;top:0;left:0;width:320px;height:180px;";
        host.append(multi);
        await multi.done;
        await raf();
        await raf();
        const st = (multi.shadowRoot ?? multi).querySelector(".davis-vis-stage");
        const surf = st?.querySelector("svg, canvas") ?? st;
        if (surf) {
          const r = surf.getBoundingClientRect();
          for (const [xf, yf] of [
            [0.25, 0.3],
            [0.5, 0.5],
            [0.85, 0.8],
          ]) {
            surf.dispatchEvent(
              new PointerEvent("pointermove", {
                pointerId: 1,
                clientX: r.left + r.width * xf,
                clientY: r.top + r.height * yf,
                bubbles: true,
                composed: true,
              }),
            );
            await raf();
          }
        }
        multi.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        await raf();
        multi.dispose();
      }

      // 4-col (3-series) line clustered near bottom to hit 2..4 multi-series pills + bottom clamp backtrack (line 104)
      const threeSeries = vis.line(
        da.frame([
          [0, 1, 2, 3],
          [0.1, 0.1, 0.1, 0.1],
          [0.15, 0.15, 0.15, 0.15],
          [0.2, 0.2, 0.2, 0.2],
          [100, 100, 100, 100],
        ]),
      );
      threeSeries.style.cssText = "position:fixed;top:0;left:0;width:240px;height:90px;";
      host.append(threeSeries);
      await threeSeries.done;
      await raf();
      await raf();
      const tsSurf =
        (threeSeries.shadowRoot ?? threeSeries)
          .querySelector(".davis-vis-stage")
          ?.querySelector("svg, canvas") ?? null;
      if (tsSurf) {
        const tr = tsSurf.getBoundingClientRect();
        tsSurf.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 1,
            clientX: tr.left + tr.width * 0.5,
            clientY: tr.top + tr.height * 0.85,
            bubbles: true,
            composed: true,
          }),
        );
        await raf();
      }
      threeSeries.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await raf();
      threeSeries.dispose();

      // Crowded 3-band area scrub in a compact stage to hit vertical collision/clamping
      const tightArea = vis.area(
        da.frame([
          [0, 1, 2, 3, 4],
          [10, 10.1, 10, 10.2, 10],
          [10.3, 10.4, 10.3, 10.5, 10.3],
        ]),
      );
      tightArea.style.cssText = "position:fixed;top:0;left:0;width:240px;height:90px;";
      host.append(tightArea);
      await tightArea.done;
      await raf();
      await raf();
      const areaSurf =
        (tightArea.shadowRoot ?? tightArea)
          .querySelector(".davis-vis-stage")
          ?.querySelector("svg, canvas") ?? null;
      if (areaSurf) {
        const ar = areaSurf.getBoundingClientRect();
        for (const [xf, yf] of [
          [0.3, 0.1],
          [0.5, 0.5],
          [0.8, 0.9],
        ]) {
          areaSurf.dispatchEvent(
            new PointerEvent("pointermove", {
              pointerId: 1,
              clientX: ar.left + ar.width * xf,
              clientY: ar.top + ar.height * yf,
              bubbles: true,
              composed: true,
            }),
          );
          await raf();
        }
      }
      tightArea.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await raf();
      tightArea.dispose();

      // Verify 1-finger touch scrubs without detaching LIVE, while mouse drag detaches & GO LIVE button snaps back
      const streamLine = vis.line(
        da.frame([
          Array.from({ length: 40 }, (_, i) => i),
          Array.from({ length: 40 }, (_, i) => Math.sin(i * 0.2) * 10 + 20),
        ]),
        { windowX: 10 },
      );
      streamLine.style.cssText = "position:fixed;top:0;left:0;width:320px;height:160px;";
      host.append(streamLine);
      await streamLine.done;
      await raf();
      await raf();
      const slRoot = streamLine.shadowRoot ?? streamLine;
      const slStage = slRoot.querySelector(".davis-vis-stage");
      const liveBtn = /** @type {HTMLButtonElement | null} */ (
        slRoot.querySelector(".davis-vis-live")
      );
      if (slStage && liveBtn) {
        const sr = slStage.getBoundingClientRect();
        // 1-finger touch drag: must stay data-live="true"
        slStage.dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerId: 11,
            pointerType: "touch",
            clientX: sr.left + 200,
            clientY: sr.top + 60,
            bubbles: true,
          }),
        );
        slStage.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 11,
            pointerType: "touch",
            clientX: sr.left + 80,
            clientY: sr.top + 60,
            bubbles: true,
          }),
        );
        slStage.dispatchEvent(
          new PointerEvent("pointerup", {
            pointerId: 11,
            pointerType: "touch",
            clientX: sr.left + 80,
            clientY: sr.top + 60,
            bubbles: true,
          }),
        );
        await raf();
        if (liveBtn.getAttribute("data-live") !== "true") {
          throw new Error("Expected 1-finger touch scrub to keep LIVE sticky");
        }
        // Mouse drag right (scroll backward in history): must flip to data-live="false" ("⏭ GO LIVE")
        slStage.dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerId: 12,
            pointerType: "mouse",
            buttons: 1,
            clientX: sr.left + 80,
            clientY: sr.top + 60,
            bubbles: true,
          }),
        );
        slStage.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 12,
            pointerType: "mouse",
            buttons: 1,
            clientX: sr.left + 220,
            clientY: sr.top + 60,
            bubbles: true,
          }),
        );
        slStage.dispatchEvent(
          new PointerEvent("pointerup", {
            pointerId: 12,
            pointerType: "mouse",
            buttons: 0,
            clientX: sr.left + 220,
            clientY: sr.top + 60,
            bubbles: true,
          }),
        );
        await raf();
        await raf();
        if (liveBtn.getAttribute("data-live") !== "false") {
          throw new Error("Expected mouse pan into history to expose GO LIVE button");
        }
        // Tap GO LIVE pill -> snaps back to newest live window
        liveBtn.click();
        await raf();
        await raf();
        if (liveBtn.getAttribute("data-live") !== "true") {
          throw new Error("Expected GO LIVE button click to re-stick LIVE stream");
        }
      }
      streamLine.dispose();

      chart.dispose();
      host.remove();
    },

    async tooltipsAxesStreamingAndTileUnderlay() {
      const root = document.getElementById("root") ?? document.body;
      const raf = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
      /**
       * @param {unknown} cond
       * @param {string} msg
       */
      const must = (cond, msg) => {
        if (!cond) throw new Error(`Assertion failed: ${msg}`);
      };

      vis.budget({ maxInteractiveCharts: 32, maxInteractivePoints: 250_000, svgCeiling: 512 });
      const host = lmn("div", {
        style: "position:fixed;top:0;left:0;width:360px;height:200px;",
      });
      root.append(host);

      // 1. formatX horizontal axis ticks in SVG & windowed Canvas
      let svgFmtCalls = 0;
      let cvsFmtCalls = 0;
      const fmtSvgChart = vis.line(
        da.frame([
          [0, 5, 10],
          [2, 8, 4],
        ]),
        {
          formatX: (/** @type {number} */ v) => {
            svgFmtCalls += 1;
            return `T${Math.round(v)}`;
          },
        },
      );
      host.append(fmtSvgChart);
      await fmtSvgChart.done;
      await raf();
      await raf();
      const fmtTexts = [...fmtSvgChart.querySelectorAll("svg text")].map(
        (n) => n.textContent ?? "",
      );
      must(svgFmtCalls > 0 && fmtTexts.includes("T0"), "SVG formatX ticks rendered");
      fmtSvgChart.dispose();
      fmtSvgChart.remove();

      const fmtCvsChart = vis.line(
        da.frame([
          Array.from({ length: 20 }, (_, i) => i * 2),
          Array.from({ length: 20 }, (_, i) => 10 + (i % 5)),
        ]),
        {
          windowX: 12,
          formatX: (/** @type {number} */ v) => {
            cvsFmtCalls += 1;
            return `C${Math.round(v)}`;
          },
        },
      );
      host.append(fmtCvsChart);
      await fmtCvsChart.done;
      await raf();
      await raf();
      must(cvsFmtCalls > 0, "Canvas formatX ticks invoked");
      fmtCvsChart.dispose();
      fmtCvsChart.remove();

      // 2. 3-pill (H/M/L) translucent scrub tooltips on vis.area & vis.candle (1-bin + windowed live)
      const area3 = vis.area(
        da.frame([
          [0, 1, 2, 3],
          [10, 12, 11, 14],
          [20, 24, 22, 28],
        ]),
      );
      host.append(area3);
      await area3.done;
      await raf();
      await raf();
      area3.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await raf();
      await raf();
      const areaTexts = [...area3.querySelectorAll("svg text")].map((n) => n.textContent ?? "");
      must(
        areaTexts.some((t) => t.startsWith("H ")) &&
          areaTexts.some((t) => t.startsWith("M ")) &&
          areaTexts.some((t) => t.startsWith("L ")),
        "vis.area renders H, M, L scrub tooltips",
      );
      must(
        area3.querySelector('svg rect[fill-opacity="0.88"]') !== null,
        "scrub tooltip pills keep chart visible with 0.88 fill-opacity",
      );
      area3.dispose();
      area3.remove();

      // Single-candle chart (covers single-bin pitch fallback) + 3-pill H/M/L scrub check
      const cx8 = [10, 12, 14, 16, 18, 20, 22, 24];
      const oneCandle = vis.candle(
        da.frame([
          cx8,
          cx8.map((v) => v + 80),
          cx8.map((v, i) => v + (i % 2 === 0 ? 83 : 89)),
          cx8.map((v) => v + 86),
          cx8.map((v, i) => v + (i % 2 === 0 ? 89 : 83)),
          cx8.map((v) => v + 92),
        ]),
      );
      host.append(oneCandle);
      await oneCandle.done;
      await raf();
      await raf();
      oneCandle.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await raf();
      await raf();
      await raf();
      const cTexts = [...oneCandle.querySelectorAll("svg text")].map((n) => n.textContent ?? "");
      must(
        cTexts.some((t) => t.startsWith("O ")) &&
          cTexts.some((t) => t.startsWith("H ")) &&
          cTexts.some((t) => t.startsWith("L ")) &&
          cTexts.some((t) => t.startsWith("C ")),
        "vis.candle renders O, H, L, C scrub tooltips",
      );
      oneCandle.dispose();
      oneCandle.remove();

      // Sliding-window live candles (covers live right-edge half-candle viewport pad)
      const liveCandles = vis.candle(
        da.frame([
          Array.from({ length: 20 }, (_, i) => i * 2),
          Array.from({ length: 20 }, (_, i) => 90 + (i % 4)),
          Array.from({ length: 20 }, (_, i) => 92 + (i % 4)),
          Array.from({ length: 20 }, (_, i) => 95 + (i % 4)),
          Array.from({ length: 20 }, (_, i) => 97 + (i % 4)),
          Array.from({ length: 20 }, (_, i) => 100 + (i % 4)),
        ]),
        { windowX: 12 },
      );
      host.append(liveCandles);
      await liveCandles.done;
      await raf();
      await raf();
      liveCandles.dispose();
      liveCandles.remove();

      // 3. N-line DOM assertions (3-series stacked pills vs 7-series grouped card + ultra-tight clamp)
      const line3 = vis.line(
        da.frame([
          [0, 1, 2, 3],
          [10, 11, 12, 13],
          [20, 21, 22, 23],
          [30, 31, 32, 33],
        ]),
      );
      host.append(line3);
      await line3.done;
      await raf();
      await raf();
      line3.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await raf();
      await raf();
      const l3Texts = [...line3.querySelectorAll("svg text")].map((n) => n.textContent ?? "");
      must(
        l3Texts.some((t) => t.startsWith("S1 ")) &&
          l3Texts.some((t) => t.startsWith("S2 ")) &&
          l3Texts.some((t) => t.startsWith("S3 ")),
        "3-series vis.line renders S1..S3 inline pills",
      );
      line3.dispose();
      line3.remove();

      const line7 = vis.line(
        da.frame(
          Array.from({ length: 8 }, (_, c) => [0, 1, 2, 3].map((i) => (c === 0 ? i : c * 10 + i))),
        ),
      );
      host.append(line7);
      await line7.done;
      await raf();
      await raf();
      line7.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await raf();
      await raf();
      const l7Texts = [...line7.querySelectorAll("svg text")].map((n) => n.textContent ?? "");
      must(
        l7Texts.includes("+1 more") || l7Texts.some((t) => t.startsWith("S6 ")),
        "multi-series (>4) vis.line renders grouped tooltip card",
      );
      line7.dispose();
      line7.remove();

      /** @type {string} */
      const xyModUrl = "/src/davis/vis/xy.js";
      const candleModUrl = "/src/davis/vis/candle.js";
      const lineModUrl = "/src/davis/vis/line.js";
      const { buildXySvg } = /** @type {any} */ (await import(xyModUrl));
      const { buildCandleSvg } = /** @type {any} */ (await import(candleModUrl));
      const { buildLineSvg } = /** @type {any} */ (await import(lineModUrl));
      buildXySvg({
        mode: "candle",
        driver: { candleSvg: buildCandleSvg },
        cw: 240,
        ch: 80,
        x0: 30,
        x1: 220,
        y0: 8,
        y1: 64,
        pw: 190,
        ph: 56,
        loX: 9.4,
        hiX: 10.6,
        visStart: 0,
        visEnd: 0,
        len: 1,
        dims: 6,
        yb: { lo: 90, hi: 110, step: 10, ticks: [90, 100, 110] },
        theme: {},
        ols: null,
        scrub: { idx: 0, dataX: 10, dataY: 100, label: "x=10" },
        valAt: (/** @type {number} */ col) => [10, 95, 98, 100, 104, 108][col] ?? 100,
        sx: (/** @type {number} */ x) => 30 + ((x - 9.4) / 1.2) * 190,
        sy: (/** @type {number} */ y) => 64 - ((y - 90) / 20) * 56,
      });
      buildXySvg({
        mode: "line",
        driver: { lineSvg: buildLineSvg },
        cw: 240,
        ch: 40,
        x0: 30,
        x1: 220,
        y0: 8,
        y1: 28,
        pw: 190,
        ph: 20,
        loX: 0,
        hiX: 4,
        visStart: 0,
        visEnd: 2,
        len: 3,
        dims: 4,
        yb: { lo: 0, hi: 10, step: 10, ticks: [0, 10] },
        theme: {},
        ols: null,
        scrub: { idx: 1, dataX: 2, dataY: 0, label: "x=2" },
        valAt: (/** @type {number} */ col, /** @type {number} */ i) => (col === 0 ? i * 2 : 0),
        sx: (/** @type {number} */ x) => 30 + (x / 4) * 190,
        sy: (/** @type {number} */ y) => 28 - (y / 10) * 20,
      });

      // 4. 2-finger touch pan/pinch, keyboard Enter/Space on LIVE badge, and right-edge auto-snap
      const touchWin = vis.line(
        da.frame([
          Array.from({ length: 50 }, (_, i) => i),
          Array.from({ length: 50 }, (_, i) => 50 + Math.cos(i * 0.25) * 15),
        ]),
        { windowX: 12 },
      );
      host.append(touchWin);
      await touchWin.done;
      await raf();
      await raf();
      const twStage = touchWin.querySelector(".davis-vis-stage");
      const twLive = /** @type {HTMLElement | null} */ (touchWin.querySelector(".davis-vis-live"));
      must(twStage !== null && twLive !== null, "windowed chart mounts stage and LIVE pill");
      if (twStage && twLive) {
        const r = twStage.getBoundingClientRect();
        // 2-finger touch centroid pan right + pinch spread -> detaches LIVE into GO LIVE
        twStage.dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerId: 21,
            pointerType: "touch",
            clientX: r.left + 70,
            clientY: r.top + 60,
            bubbles: true,
          }),
        );
        twStage.dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerId: 22,
            pointerType: "touch",
            clientX: r.left + 130,
            clientY: r.top + 60,
            bubbles: true,
          }),
        );
        twStage.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 21,
            pointerType: "touch",
            clientX: r.left + 150,
            clientY: r.top + 60,
            bubbles: true,
          }),
        );
        twStage.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 22,
            pointerType: "touch",
            clientX: r.left + 250,
            clientY: r.top + 60,
            bubbles: true,
          }),
        );
        twStage.dispatchEvent(
          new PointerEvent("pointerup", {
            pointerId: 21,
            pointerType: "touch",
            clientX: r.left + 150,
            clientY: r.top + 60,
            bubbles: true,
          }),
        );
        twStage.dispatchEvent(
          new PointerEvent("pointerup", {
            pointerId: 22,
            pointerType: "touch",
            clientX: r.left + 250,
            clientY: r.top + 60,
            bubbles: true,
          }),
        );
        await raf();
        await raf();
        await raf();
        must(
          twLive.getAttribute("data-live") === "false",
          "2-finger touch pan detaches stream into GO LIVE mode",
        );

        // Keyboard Enter on role="button" pill snaps back to LIVE
        twLive.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        await raf();
        await raf();
        await raf();
        must(
          twLive.getAttribute("data-live") === "true",
          "Enter key on GO LIVE pill re-sticks stream",
        );

        // Wheel pan backward -> detach, then Space key -> re-stick, then wheel pan to right tail -> auto-stick
        twStage.dispatchEvent(
          new WheelEvent("wheel", { deltaX: -160, clientX: r.left + 120, bubbles: true }),
        );
        await raf();
        await raf();
        await raf();
        must(twLive.getAttribute("data-live") === "false", "wheel pan backward detaches LIVE");
        twLive.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
        await raf();
        await raf();
        await raf();
        must(twLive.getAttribute("data-live") === "true", "Space key on GO LIVE re-sticks LIVE");

        twStage.dispatchEvent(
          new WheelEvent("wheel", { deltaX: -160, clientX: r.left + 120, bubbles: true }),
        );
        await raf();
        await raf();
        twStage.dispatchEvent(
          new WheelEvent("wheel", { deltaX: 900, clientX: r.left + 120, bubbles: true }),
        );
        await raf();
        await raf();
        await raf();
        must(
          twLive.getAttribute("data-live") === "true",
          "panning back to right edge auto-sticks LIVE",
        );
      }
      touchWin.dispose();
      touchWin.remove();

      // 5. Stream batched VisFrame[], mid-stream abort release, post-destroy push/set release & activate/reset
      let releasedAfterDestroy = 0;
      /** @param {number} x0 */
      const mkTrackedFrame = (x0) => {
        const base = da.frame([
          [x0, x0 + 1],
          [1, 2],
        ]);
        const origRel = base.release;
        return {
          ...base,
          release() {
            releasedAfterDestroy += 1;
            origRel?.call(base);
          },
        };
      };

      /** @type {any} */
      let batchStreamChart = null;
      async function* batchedGen() {
        yield [mkTrackedFrame(0), mkTrackedFrame(2)];
        batchStreamChart?.dispose();
        yield [mkTrackedFrame(4)];
      }
      batchStreamChart = vis.line(batchedGen());
      batchStreamChart.activate();
      batchStreamChart.reset();
      await batchStreamChart.done;
      const beforeDeadPush = releasedAfterDestroy;
      batchStreamChart.push(mkTrackedFrame(10));
      batchStreamChart.set(mkTrackedFrame(12));
      must(
        releasedAfterDestroy >= beforeDeadPush + 2,
        "push() and set() after destroy() immediately release incoming VisFrames",
      );

      const syncHost = /** @type {HTMLElement & { _teardown?: () => void }} */ (
        document.createElement("da-vis")
      );
      const syncIterable = {
        *[Symbol.iterator]() {
          yield mkTrackedFrame(0);
          syncHost._teardown?.();
          yield mkTrackedFrame(2);
        },
      };
      const syncAbortChart = vis.line(syncIterable, { host: syncHost });
      await syncAbortChart.done;

      // 6. extensions/davis/geo.js createTileUnderlay() offline rendering, antimeridian wrap & theme switch
      const OrigImage = globalThis.Image;
      const srcDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
      const TINY_GIF =
        "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
      class OfflineTileImage extends OrigImage {}
      if (srcDesc?.set && srcDesc?.get) {
        Object.defineProperty(OfflineTileImage.prototype, "src", {
          configurable: true,
          get() {
            return srcDesc.get?.call(this);
          },
          set(/** @type {string} */ v) {
            srcDesc.set?.call(this, typeof v === "string" && !v.startsWith("data:") ? TINY_GIF : v);
          },
        });
      }
      try {
        globalThis.Image = /** @type {any} */ (OfflineTileImage);
        /** @type {string} */
        const geoExtUrl = "/extensions/davis/geo.js";
        const { createTileUnderlay } = /** @type {any} */ (await import(geoExtUrl));
        const underlay = createTileUnderlay({ maxTiles: 8 });
        const geoPts = da.frame([
          [106.8, 103.8, 175.2, -178.4],
          [-6.2, 1.35, -36.8, -18.1],
          [0, 1, 2, 3],
          [10, 20, 15, 12],
          [0, 0, 0, 0],
        ]);
        const geoMap = vis.geo(geoPts, {
          projection: "mercator",
          domainX: [-195, 195],
          domainY: [-55, 35],
          underlay,
        });
        host.append(geoMap);
        await geoMap.done;
        await new Promise((r) => setTimeout(r, 25));
        await raf();
        await raf();

        // Exercise theme filter switching + dynamic geo push/set/reset + cache hit pan
        document.documentElement.setAttribute("data-theme", "light");
        geoMap.viewport({ domainX: [95, 145], domainY: [-15, 22] });
        await raf();
        await raf();
        document.documentElement.setAttribute("data-theme", "dark");
        geoMap.push(
          da.frame([
            [106.8, 115.2],
            [-6.2, -8.6],
            [0, 1],
            [18, 24],
            [0, 0],
          ]),
        );
        geoMap.set(
          da.frame([
            [106.8, 110.4],
            [-6.2, -7.8],
            [0, 1],
            [14, 19],
            [0, 0],
          ]),
        );
        geoMap.reset();
        await raf();
        await raf();
        document.documentElement.removeAttribute("data-theme");
        underlay.destroy?.();
        geoMap.dispose();
        geoMap.remove();
      } finally {
        globalThis.Image = OrigImage;
      }

      host.remove();
      vis.budget({ maxInteractiveCharts: 12, maxInteractivePoints: 250_000, svgCeiling: 512 });
    },

    async geoUnderlayAndInspect() {
      const root = document.getElementById("root") ?? document.body;
      const raf = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));

      // 1. Strict projection guard
      let threw = false;
      try {
        vis.geo(
          da.geo({ type: "Point", coordinates: [0, 0] }),
          /** @type {any} */ ({ projection: "bogus" }),
        );
      } catch {
        threw = true;
      }
      if (!threw) throw new Error("vis.geo() must require explicit projection");

      // 2. GeoJSON with Point, LineString (antimeridian), and Polygon with interior hole
      const geoFrame = da.geo(
        {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { v: 10, name: "pt" },
              geometry: { type: "Point", coordinates: [106.8, -6.2] },
            },
            {
              type: "Feature",
              properties: { v: 20, name: "ls" },
              geometry: {
                type: "LineString",
                coordinates: [
                  [179, 0],
                  [-179, 1],
                ],
              },
            },
            {
              type: "Feature",
              properties: { v: 50, name: "poly" },
              geometry: {
                type: "Polygon",
                coordinates: [
                  [
                    [106.7, -6.1],
                    [106.9, -6.1],
                    [106.9, -6.3],
                    [106.7, -6.3],
                    [106.7, -6.1],
                  ],
                  [
                    [106.75, -6.15],
                    [106.85, -6.15],
                    [106.85, -6.25],
                    [106.75, -6.25],
                    [106.75, -6.15],
                  ],
                ],
              },
            },
          ],
        },
        { prop: "v", labelProp: "name" },
      );

      // 3. Declarative <da-vis> underlay adoption (chrome: false, interactive: false)
      const host = document.createElement("da-vis");
      const underlay = document.createElement("div");
      underlay.className = "user-underlay";
      host.append(underlay);
      root.append(host);

      const gVis = vis.geo(geoFrame, {
        projection: "mercator",
        host,
        chrome: false,
        interactive: false,
      });
      await raf();
      if (!host.contains(underlay)) throw new Error("Underlay element was not preserved");

      // 4. viewport(), push(), set(), reset(), visual.inspect() & [Symbol.for("lmnop.inspect")]
      const vp = gVis.viewport({ domainX: [106.5, 107.1], domainY: [-6.5, -5.9] });
      if (vp.domainX[0] !== 106.5) throw new Error("viewport() domainX mismatch");
      gVis.push(geoFrame);
      gVis.set(geoFrame);
      await raf();

      const vSnap = gVis.inspect();
      const symSnap = /** @type {any} */ (gVis)[Symbol.for("lmnop.inspect")]();
      JSON.stringify(vSnap);
      if (vSnap.mode !== "geo" || vSnap.renderer !== "canvas" || symSnap.id !== vSnap.id) {
        throw new Error("Invalid visual.inspect() snapshot");
      }

      gVis.reset(geoFrame);
      gVis.reset();
      await raf();

      // 5. Planar projection + point/polygon hitTestGeo hover + empty GeoJSON bounds
      const hitFrame = da.geo(
        {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { v: 10, name: "zone" },
              geometry: {
                type: "Polygon",
                coordinates: [
                  [
                    [0, 0],
                    [10, 0],
                    [10, 10],
                    [0, 10],
                    [0, 0],
                  ],
                ],
              },
            },
            {
              type: "Feature",
              properties: { v: 99, name: "center" },
              geometry: { type: "Point", coordinates: [5, 5] },
            },
          ],
        },
        { prop: "v", labelProp: "name" },
      );
      let underlayCalls = 0;
      let underlayRepainted = false;
      const ptVis = vis.geo(hitFrame, {
        projection: "planar",
        underlay: (
          /** @type {CanvasRenderingContext2D} */ ctx,
          /** @type {{ scale: number, pad: number, requestPaint?: () => void }} */ view,
        ) => {
          underlayCalls += 1;
          if (!(view.scale > 0)) throw new Error("Expected positive scale in GeoUnderlayView");
          ctx.fillStyle = "rgba(0,0,0,0.02)";
          ctx.fillRect(view.pad, view.pad, 8, 8);
          if (!underlayRepainted) {
            underlayRepainted = true;
            view.requestPaint?.();
          }
        },
      });
      ptVis.style.cssText = "position:fixed;top:0;left:0;width:320px;height:200px;z-index:9999;";
      root.prepend(ptVis);
      await ptVis.mode;
      await raf();
      await raf();
      const stage = (ptVis.shadowRoot ?? ptVis).querySelector(".davis-vis-stage");
      const cvs = (ptVis.shadowRoot ?? ptVis).querySelector("canvas");
      if (!stage || !cvs) throw new Error("Expected stage and canvas on vis.geo()");
      {
        const r = cvs.getBoundingClientRect();
        // Hit center Point
        stage.dispatchEvent(
          new PointerEvent("pointermove", {
            clientX: r.left + r.width * 0.5,
            clientY: r.top + r.height * 0.5,
          }),
        );
        await raf();
        // Hit Polygon interior away from center Point
        stage.dispatchEvent(
          new PointerEvent("pointermove", {
            clientX: r.left + r.width * 0.35,
            clientY: r.top + r.height * 0.35,
          }),
        );
        await raf();
        stage.dispatchEvent(new PointerEvent("pointerleave"));
        await raf();
        stage.dispatchEvent(
          new PointerEvent("pointermove", { clientX: r.left + 1, clientY: r.top + 1 }),
        );
        ptVis.push(hitFrame);
        ptVis.reset();
        ptVis.reset(hitFrame);
        await raf();
        if (underlayCalls < 2) throw new Error("Expected underlay callback & requestPaint repaint");
      }

      // Single-point + empty FeatureCollection degenerate bounds
      const emptyVis = vis.geo(da.geo({ type: "FeatureCollection", features: [] }), {
        projection: "equirect",
      });
      root.append(emptyVis);
      await raf();
      emptyVis.set(da.geo({ type: "Point", coordinates: [106.8, -6.2] }));
      await raf();
      emptyVis.dispose();
      emptyVis.remove();

      // 5b. vis.geo() all-NaN coordinates & values on mounted visual (vis-geo.js 76-79, 93-94, 182-183)
      const nanGeoVis = vis.geo(
        da.frame([
          [Number.NaN, Number.NaN],
          [Number.NaN, Number.NaN],
          [Number.NaN, Number.NaN],
        ]),
        { projection: "planar", interactive: true },
      );
      nanGeoVis.style.cssText = "position:fixed;top:0;left:0;width:320px;height:200px;";
      root.prepend(nanGeoVis);
      await nanGeoVis.mode;
      await raf();
      await raf();
      nanGeoVis.set(
        da.frame([
          [Number.NaN, 1],
          [Number.NaN, 2],
          [Number.NaN, Number.NaN],
        ]),
      );
      await raf();
      nanGeoVis.dispose();
      nanGeoVis.remove();

      // 5c. vis.grid() pointer scrub inside & outside plot box (vis-part.js 327-345)
      const gridScrubVis = vis.grid(
        da.frame(
          [
            [1, 2, 3],
            [4, 5, 6],
          ],
          { kind: "grid" },
        ),
        { interactive: true },
      );
      gridScrubVis.style.cssText =
        "position:fixed;top:0;left:0;width:320px;height:200px;z-index:9999;";
      root.prepend(gridScrubVis);
      await gridScrubVis.mode;
      await raf();
      await raf();
      const gStage = (gridScrubVis.shadowRoot ?? gridScrubVis).querySelector(".davis-vis-stage");
      if (!gStage) throw new Error("Expected .davis-vis-stage on vis.grid()");
      const gr = gStage.getBoundingClientRect();
      gStage.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 1,
          clientX: gr.left + gr.width * 0.5,
          clientY: gr.top + gr.height * 0.5,
          bubbles: true,
        }),
      );
      gStage.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
      gStage.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await raf();
      gStage.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: gr.left + gr.width * 0.5,
          clientY: gr.top + gr.height * 0.5,
          bubbles: true,
        }),
      );
      await raf();
      gStage.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: gr.left - 40,
          clientY: gr.top - 40,
          bubbles: true,
        }),
      );
      await raf();
      gridScrubVis.dispose();
      gridScrubVis.remove();

      // 5d. vis-store.js: >=1e4 ticks, inverted domain & post-compaction flushStage() branches (299, 301-302, 304-305)
      const bigTickVis = vis.line(
        da.frame([
          [0, 10000, 20000],
          [0, 50000, 100000],
        ]),
      );
      bigTickVis.style.cssText = "position:fixed;top:0;left:0;width:320px;height:200px;";
      root.prepend(bigTickVis);
      await bigTickVis.mode;
      await raf();
      bigTickVis.viewport({ domainX: [20000, 0] });
      await raf();
      await raf();
      bigTickVis.dispose();
      bigTickVis.remove();

      // Direct vis-store, vis-part pie miss, vis-gov badge/LRU/deferral/metrics & ON_INSPECT coverage
      const { niceAxis, createChartStore } = await import("../src/davis/vis/store.js");
      const invAxis = niceAxis(20, 0);
      if (invAxis.lo > 0 || invAxis.hi < 20) throw new Error("niceAxis inverted swap failed");
      const miniStore = createChartStore({
        id: 99999,
        getTier: () => "passive",
        getMode: () => "line",
        setMode: () => {},
        getLabels: () => [],
        setLabels: () => {},
        isDead: () => false,
        onScrubClamp: () => {},
      });
      miniStore.ingest(
        /** @type {any} */ (
          da.frame([
            [0, 1, 2, 3, 4, 5, 6, 7, 8],
            [1, 2, 3, 4, 5, 4, 3, 2, 1],
          ])
        ),
      );
      miniStore.compact(4); // 9 % 4 === 1 hits end === i (vis-store.js 232-234)
      miniStore.releaseQuota();

      // Constant-Y stream of 2051 pts in passive tier: compacts at 2048 -> bucketSpan=2, leaves 2 equal pts in stage (301-302)
      const constXs = Array.from({ length: 2051 }, (_, i) => i);
      const constYs = Array.from({ length: 2051 }, () => 5);
      const constStreamVis = vis.line(
        {
          async *[Symbol.asyncIterator]() {
            yield da.frame([constXs, constYs]);
          },
        },
        { interactive: false },
      );
      root.prepend(constStreamVis);
      await constStreamVis.done;
      await raf();
      constStreamVis.dispose();
      constStreamVis.remove();

      // Pie center-hole scrub miss (vis-part.js 368) + [Symbol.for("lmnop.inspect")] (vis.js 1060)
      const pieScrub = vis.pie(da.frame([[10, 20, 30]]), { labels: ["a", "b", "c"] });
      pieScrub.style.cssText = "position:fixed;top:0;left:0;width:240px;height:200px;";
      root.prepend(pieScrub);
      await pieScrub.done;
      await raf();
      const pieInspect = /** @type {any} */ (pieScrub)[Symbol.for("lmnop.inspect")]();
      if (pieInspect.mode !== "pie") throw new Error("Expected ON_INSPECT mode=pie");
      const pStage = pieScrub.querySelector(".davis-vis-stage");
      if (pStage) {
        const pr = pStage.getBoundingClientRect();
        pStage.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 1, bubbles: true }));
        pStage.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));
        // Outer hit then dead-center hole miss
        pStage.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 1,
            clientX: pr.left + pr.width * 0.5,
            clientY: pr.top + pr.height * 0.5 - 60,
            bubbles: true,
          }),
        );
        pStage.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 1,
            clientX: pr.left + pr.width * 0.5,
            clientY: pr.top + pr.height * 0.5,
            bubbles: true,
          }),
        );
      }
      await raf();
      pieScrub.dispose();
      pieScrub.remove();

      // vis-gov.js: telemetry.badge(), LRU victim tie-break (318), frameBudgetMs deferral (207-208), stream metrics
      const badgeEl = vis.telemetry.badge("hud");
      if (badgeEl?.textContent !== "hud") throw new Error("Expected telemetry badge");
      const prevBudget = vis.budget();
      vis.budget({ maxInteractiveCharts: 2, frameBudget: 0.0001 });
      const lruA = vis.line(
        da.frame([
          [0, 1],
          [1, 2],
        ]),
      );
      const lruB = vis.line(
        da.frame([
          [0, 1],
          [2, 3],
        ]),
      );
      const lruC = vis.line(
        da.frame([
          [0, 1],
          [3, 4],
        ]),
      );
      root.prepend(lruA, lruB, lruC);
      await Promise.all([lruA.done, lruB.done, lruC.done]);
      // Promote lruC when A & B are interactive -> victim scan compares B.lastTouch vs A.lastTouch (318)
      lruB.activate();
      lruA.activate();
      lruC.activate();
      lruA.set(
        da.frame([
          [0, 1],
          [4, 5],
        ]),
      );
      lruB.set(
        da.frame([
          [0, 1],
          [5, 6],
        ]),
      );
      lruC.set(
        da.frame([
          [0, 1],
          [6, 7],
        ]),
      );
      await raf();
      await raf();
      vis.budget({
        maxInteractiveCharts: prevBudget.maxInteractiveCharts,
        frameBudget: prevBudget.frameBudgetMs,
      });
      lruA.dispose();
      lruB.dispose();
      lruC.dispose();
      lruA.remove();
      lruB.remove();
      lruC.remove();

      const { arcPath } = await import("../src/davis/vis/_shared.js");
      const { fmtNum, fmtTick } = await import("../src/davis/vis/store.js");
      const { SELF_TAG } = await import("../src/davis/vis/_shared.js");
      arcPath(0, 0, 0, 1);
      arcPath(0, 20, 0, Math.PI * 2);
      arcPath(10, 20, 0, Math.PI * 2);
      arcPath(0, 20, 0, Math.PI * 1.5);
      for (const n of [Number.NaN, 2e9, 3e6, 4e4, 42, 3.14]) fmtNum(n);
      for (const [v, st] of [
        [Number.NaN, 1],
        [2e9, 1e8],
        [3e6, 1e5],
        [2e4, 5],
        [2e4, 500],
        [12, 2],
        [1.25, 0.05],
      ])
        fmtTick(v, st);

      const divGrid = vis.grid(
        da.frame(
          [
            [-10, 0, 15],
            [-5, 5, 20],
          ],
          { kind: "grid" },
        ),
      );
      divGrid.style.cssText = "position:fixed;top:0;left:0;width:200px;height:140px;";
      root.prepend(divGrid);
      await divGrid.done;
      await raf();
      divGrid.dispose();
      divGrid.remove();

      const selfF = /** @type {any} */ (
        da.frame([
          [0, 1],
          [1, 2],
        ])
      );
      selfF[SELF_TAG] = true;
      miniStore.ingest(
        /** @type {any} */ (
          da.frame([
            [0, 1],
            [1, 2],
          ])
        ),
      );
      miniStore.ingest(selfF);
      miniStore.releaseQuota();

      const b0 = vis.budget();
      vis.budget({
        maxTotalPoints: 180,
        maxInteractivePoints: 500,
        maxDaInflightPoints: 4096,
        passivePoints: 128,
        svgCeiling: 64,
      });
      const q1 = vis.line(
        da.frame([
          Array.from({ length: 150 }, (_, i) => i),
          Array.from({ length: 150 }, (_, i) => i),
        ]),
        { interactive: false },
      );
      const q2 = vis.line(
        da.frame([
          Array.from({ length: 150 }, (_, i) => i),
          Array.from({ length: 150 }, (_, i) => i),
        ]),
        { interactive: false },
      );
      await Promise.all([q1.done, q2.done]);
      q1.set(
        da.frame(
          [
            [1, 2],
            [3, 4],
          ],
          { kind: "grid" },
        ),
      );
      q1.dispose();
      q2.dispose();

      vis.budget({ frameBudget: 0.05, maxInteractiveCharts: 0 });
      const d1 = vis.line(
        da.frame([
          [0, 1],
          [1, 2],
        ]),
      );
      const d2 = vis.line(
        da.frame([
          [0, 1],
          [2, 3],
        ]),
      );
      d1.activate();
      root.prepend(d1, d2);
      await Promise.all([d1.done, d2.done]);
      await raf();
      await raf();
      const sRaf = globalThis.requestAnimationFrame;
      try {
        // @ts-expect-error non-rAF schedulePaint
        globalThis.requestAnimationFrame = undefined;
        d1.set(
          da.frame([
            [0, 1],
            [9, 10],
          ]),
        );
      } finally {
        globalThis.requestAnimationFrame = sRaf;
      }
      d1.dispose();
      d2.dispose();
      d1.remove();
      d2.remove();
      vis.budget(b0);

      const wac = new AbortController();
      const wst = vis.stream({ sample: 16, heartbeatMs: 5000, signal: wac.signal });
      await wst.next();
      await new Promise((r) => setTimeout(r, 28));
      const pNext = wst.next();
      await Promise.resolve();
      vis.budget({ svgCeiling: b0.svgCeiling });
      await pNext;
      wac.abort();
      await wst.next();

      const zv = vis.line(
        da.frame([
          Array.from({ length: 40 }, (_, i) => i),
          Array.from({ length: 40 }, (_, i) => i),
        ]),
      );
      zv.style.cssText = "position:fixed;top:0;left:0;width:320px;height:200px;";
      root.prepend(zv);
      await zv.done;
      await raf();
      if (zv.tier !== "interactive") zv.activate();
      for (let k = 0; k < 20; k += 1)
        zv.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
      const zs = zv.querySelector(".davis-vis-stage");
      if (zs) {
        const zr = zs.getBoundingClientRect();
        zs.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -120,
            ctrlKey: true,
            clientX: zr.left + 50,
            clientY: zr.top + 50,
            cancelable: true,
          }),
        );
        await raf();
        zs.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: 120,
            ctrlKey: true,
            clientX: zr.left + 50,
            clientY: zr.top + 50,
            cancelable: true,
          }),
        );
        await raf();
      }
      zv.push(
        da.frame([
          [41, 42],
          [1, 2],
        ]),
      );
      zv.dispose();
      zv.push(da.frame([[43], [0]]));
      zv.set(da.frame([[43], [0]]));
      zv.reset();
      zv.remove();

      /** @type {any} */
      let ak = null;
      ak = vis.line({
        async *[Symbol.asyncIterator]() {
          yield da.frame([
            [0, 1],
            [1, 2],
          ]);
          ak.dispose();
          yield da.frame([
            [2, 3],
            [3, 4],
          ]);
        },
      });
      await ak.done;

      const itVis = vis.line([
        da.frame([
          [0, 1],
          [1, 2],
        ]),
        da.frame([
          [2, 3],
          [3, 4],
        ]),
      ]);
      await itVis.done;
      itVis.dispose();

      const layAc = new AbortController();
      /** @type {(() => void) | null} */
      let layFn = null;
      const layCtx = {
        id: "p1",
        host: document.createElement("div"),
        state: /** @type {any} */ ({
          matrix: da.frame([
            [0, 1],
            [1, 2],
          ]),
          title: "T",
        }),
        view: {},
        scope: {},
        signal: layAc.signal,
        lmn: (/** @type {string} */ t, /** @type {any} */ a) =>
          Object.assign(document.createElement(t), { className: a?.class ?? "" }),
        bind: (/** @type {() => void} */ fn) => {
          layFn = fn;
          fn();
        },
      };
      vis.line(/** @type {any} */ (layCtx));
      layCtx.state.matrix = null;
      /** @type {(() => void) | null} */ (layFn)?.();
      layCtx.state.matrix = da.frame([
        [0, 1],
        [3, 4],
      ]);
      /** @type {(() => void) | null} */ (layFn)?.();
      layAc.abort();

      for (const metric of /** @type {const} */ (["frameMs", "inflight"])) {
        const mac = new AbortController();
        const mst = vis.stream({ metric, sample: 16, signal: mac.signal });
        const m1 = await mst.next();
        mac.abort();
        await mst.next();
        if (!m1.value) throw new Error("Expected metric frame");
      }

      /** @param {number[]} tailX @param {number[]} tailY */
      const makeStream = (tailX, tailY) => ({
        async *[Symbol.asyncIterator]() {
          const xs = Array.from({ length: 16384 }, (_, i) => i);
          const ys = xs.map((i) => (i % 2 === 0 ? i : -i));
          yield da.frame([xs, ys]);
          yield da.frame([tailX, tailY]);
        },
      });
      for (const [tx, ty] of [
        [[100], [5]],
        [
          [100, 101],
          [5, 5],
        ],
        [
          [100, 101],
          [1, 9],
        ],
      ]) {
        const stVis = vis.line(makeStream(tx, ty), { interactive: false });
        stVis.style.cssText = "position:fixed;top:0;left:0;width:320px;height:200px;";
        root.prepend(stVis);
        await stVis.mode;
        await raf();
        await raf();
        stVis.dispose();
        stVis.remove();
      }

      // 6. vis.inspect() & vis.stream()
      const gSnap = vis.inspect();
      JSON.stringify(gSnap);
      if (gSnap.mounted < 2) throw new Error("Expected >= 2 mounted visuals");

      const ac = new AbortController();
      const st = vis.stream(
        /** @type {any} */ ({ sample: 10, heartbeatMs: 15, signal: ac.signal }),
      );
      const first = await st.next();
      const second = await st.next();
      ac.abort();
      if (!second.value) throw new Error("vis.stream() heartbeat did not emit second frame");
      if (!first.value) throw new Error("vis.stream() did not emit frame");

      // 6b. visual.set() replace semantics + NaN-gap line break
      const lineVis = vis.line(
        da.frame([
          [0, 1, 2, 3],
          [10, Number.NaN, 30, 40],
        ]),
      );
      root.append(lineVis);
      await raf();
      lineVis.set(
        da.frame([
          [0, 1],
          [5, 15],
        ]),
      );
      await raf();
      if (lineVis.inspect().points !== 2) {
        throw new Error(
          `Expected set() to replace buffer to 2 pts, got ${lineVis.inspect().points}`,
        );
      }
      const cursorA = vis.cursor();
      const cursorB = vis.cursor();
      if (cursorA === cursorB) throw new Error("vis.cursor() must return isolated hubs");
      const lineSnap = lineVis.inspect();
      if (lineSnap.ingested < 2 || typeof lineSnap.estPaintMs !== "number") {
        throw new Error("visual.inspect() missing ingested/estPaintMs");
      }
      lineVis.viewport({ domainX: [10, 20], domainY: [0, 50] });
      await raf();
      if (lineVis.inspect().domainX[0] !== 10) {
        throw new Error("visual.viewport() did not apply custom domainX to XY chart");
      }
      lineVis.viewport({ domainX: [10, 20] });
      await raf();
      lineVis.viewport({ domainX: null });
      await raf();
      lineVis.dispose();
      lineVis.remove();

      // 7. Post-destroy guards
      gVis.dispose();
      gVis.push(geoFrame);
      gVis.set(geoFrame);
      gVis.reset();
      ptVis.dispose();
      host.remove();
      ptVis.remove();
    },

    async hibernationGeoInteractCanvasPartAndLeakGate() {
      const root = document.getElementById("root") ?? document.body;
      const raf = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
      const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

      vis.budget({
        maxTotalPoints: 10_000_000,
        maxInteractiveCharts: 12,
        maxInteractivePoints: 250_000,
        passivePoints: 256,
        svgCeiling: 8,
        frameBudget: 16,
      });

      const host = lmn("div", {
        style: "position:fixed;top:0;left:0;width:360px;height:210px;",
      });
      root.append(host);

      // 1. Off-screen loopWatch hibernation (dirtyWhileHidden -> wake repaint + vis.inspect().hibernated)
      const offBox = lmn("div", {
        style: "position:fixed;top:99999px;left:0;width:300px;height:180px;",
      });
      root.append(offBox);
      const hibChart = vis.line(
        da.frame([
          [0, 1, 2],
          [1, 2, 3],
        ]),
      );
      offBox.append(hibChart);
      await hibChart.done;
      await wait(45);
      // Push while off-screen -> sets dirtyWhileHidden = true and skips paint
      hibChart.push(
        da.frame([
          [3, 4],
          [4, 5],
        ]),
      );
      await raf();
      const hibSnap = vis.inspect();
      if (hibSnap.hibernated < 1) {
        throw new Error(
          `Expected hibernated >= 1 for off-screen visual, got ${hibSnap.hibernated}`,
        );
      }
      // Move on-screen -> IntersectionObserver wakes chart and flushes dirtyWhileHidden paint
      offBox.style.top = "0px";
      await wait(45);
      await raf();
      hibChart.dispose();
      offBox.remove();

      // 2. Interactive vis.geo() pan (360-deg wrap + lat clamp > 180 / < -180), wheel zoom, dblclick reset
      const geoInteractive = vis.geo(
        da.geo({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { v: 1, name: "wrapLine" },
              geometry: {
                type: "LineString",
                coordinates: [
                  [175, -10],
                  [-175, 10],
                ],
              },
            },
            {
              type: "Feature",
              properties: { v: 2, name: "pt" },
              geometry: { type: "Point", coordinates: [106.8, -6.2] },
            },
          ],
        }),
        { projection: "equirect" },
      );
      host.append(geoInteractive);
      await geoInteractive.done;
      await raf();
      await raf();
      const geoStage = geoInteractive.querySelector(".davis-vis-stage");
      if (!geoStage) throw new Error("Expected geo stage");
      const gr = geoStage.getBoundingClientRect();
      // Zoom out with Ctrl+wheel, then pan far past 360° X and ±180° Y to exercise wraparound & lat clamping, then dblclick reset
      geoStage.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: 200,
          ctrlKey: true,
          clientX: gr.left + 120,
          clientY: gr.top + 80,
          bubbles: true,
          cancelable: true,
        }),
      );
      await raf();
      geoStage.dispatchEvent(
        new WheelEvent("wheel", {
          deltaX: 2400,
          deltaY: 2400,
          clientX: gr.left + 120,
          clientY: gr.top + 80,
          bubbles: true,
          cancelable: true,
        }),
      );
      await raf();
      geoStage.dispatchEvent(
        new WheelEvent("wheel", {
          deltaX: -4800,
          deltaY: -4800,
          clientX: gr.left + 120,
          clientY: gr.top + 80,
          bubbles: true,
          cancelable: true,
        }),
      );
      await raf();
      geoStage.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      await raf();
      geoInteractive.dispose();
      geoInteractive.remove();

      // 3. Canvas scrub paths for pie, bins & spans (svgCeiling=0 forces Canvas + active scrub)
      vis.budget({ svgCeiling: 0 });
      const cvsPie = vis.pie(da.frame([[30, 50, 20]]), { labels: ["A", "B", "C"] });
      const cvsBins = vis.bins(da.frame([Array.from({ length: 32 }, (_, i) => i * 3)]));
      const cvsSpans = vis.spans(
        da.frame([
          [0, 15, 30],
          [10, 20, 12],
          [0, 1, 2],
          [0, 2, 0],
        ]),
      );
      for (const ch of [cvsPie, cvsBins, cvsSpans]) {
        host.replaceChildren(ch);
        await ch.done;
        await raf();
        const stg = ch.querySelector(".davis-vis-stage");
        if (stg) {
          const r = stg.getBoundingClientRect();
          // Scrub inside plot
          stg.dispatchEvent(
            new PointerEvent("pointermove", {
              pointerId: 1,
              clientX: ch === cvsPie ? r.left + r.width * 0.5 + 45 : r.left + r.width * 0.5,
              clientY: r.top + r.height * 0.5,
              bubbles: true,
            }),
          );
          await raf();
          // Scrub outside left plot margin (hits clear: true in bins/pie)
          stg.dispatchEvent(
            new PointerEvent("pointermove", {
              pointerId: 1,
              clientX: r.left + 2,
              clientY: r.top + 2,
              bubbles: true,
            }),
          );
          await raf();
        }
        ch.dispose();
      }

      // 4. LRU promoteToInteractive victim selection when a self-telemetry chart holds an interactive slot
      vis.budget({ maxInteractiveCharts: 2, svgCeiling: 512 });
      const selfAc = new AbortController();
      const selfInter = vis.line(vis.stream({ sample: 20, signal: selfAc.signal }));
      const appInter = vis.line(
        da.frame([
          [0, 1],
          [1, 2],
        ]),
      );
      const appPassive = vis.line(
        da.frame([
          [0, 1],
          [3, 4],
        ]),
      );
      host.replaceChildren(selfInter, appInter, appPassive);
      await Promise.all([appInter.done, appPassive.done]);
      await wait(30);
      // Promoting appPassive must evict selfInter (isSelf === true) before appInter
      appInter.activate();
      appPassive.activate();
      if (selfInter.tier !== "passive" || appPassive.tier !== "interactive") {
        throw new Error("Expected LRU promotion to demote self-telemetry chart first");
      }
      selfAc.abort();
      selfInter.dispose();
      appInter.dispose();
      appPassive.dispose();
      host.remove();

      // 4b. vis-gov.js comparators: dirtyQueue hovered/tier sort, i>0 estMs deferral (218-219), 3-passive backfill & 0-arg stream/badge
      const defaultBadge = vis.telemetry.badge();
      if (defaultBadge.textContent !== "telemetry") throw new Error("Expected default badge label");
      const zeroArgStream = vis.stream();
      const zFirst = await zeroArgStream.next();
      await zeroArgStream.return();
      if (!zFirst.value) throw new Error("Expected frame from 0-arg vis.stream()");

      // Mount 1 interactive + 3 passive (1 self + 2 app), then destroy interactive -> hits backfillInteractiveSlots .sort()
      vis.budget({ maxInteractiveCharts: 1, frameBudget: 16 });
      const bfSelfAc = new AbortController();
      const bfActive = vis.line(
        da.frame([
          [0, 1],
          [1, 2],
        ]),
      );
      const bfPass1 = vis.line(
        da.frame([
          [0, 1],
          [2, 3],
        ]),
      );
      const bfPassSelf = vis.line(vis.telemetry.stream({ sample: 20, signal: bfSelfAc.signal }));
      const bfPass2 = vis.line(
        da.frame([
          [0, 1],
          [4, 5],
        ]),
      );
      const bfHost = lmn("div", { style: "position:fixed;top:0;left:0;width:320px;height:180px;" });
      root.append(bfHost);
      bfHost.append(bfActive, bfPass1, bfPassSelf, bfPass2);
      await Promise.all([bfActive.done, bfPass1.done, bfPass2.done]);
      await wait(30);
      bfActive.dispose(); // triggers backfillInteractiveSlots across [bfPass1, bfPassSelf, bfPass2]

      // Trigger dirtyQueue hovered vs non-hovered & interactive vs passive sort + i>0 estMs budget deferral (218-219)
      const hiddenFast = lmn("div", {
        style: "position:fixed;top:99999px;left:0;width:240px;height:140px;",
      });
      root.append(hiddenFast);
      vis.budget({ maxInteractiveCharts: 2, frameBudget: 16 });
      const fastHiddenVis = vis.line(
        da.frame([
          [0, 1],
          [1, 2],
        ]),
      );
      hiddenFast.append(fastHiddenVis);
      await fastHiddenVis.done;
      await wait(45);
      // Hover bfPass2 so its hovered=true sorts first (or fastHiddenVis is interactive while bfPass1 is passive)
      const p2Stage = bfPass2.querySelector(".davis-vis-stage");
      if (p2Stage) {
        const r = p2Stage.getBoundingClientRect();
        p2Stage.dispatchEvent(
          new PointerEvent("pointermove", {
            clientX: r.left + 40,
            clientY: r.top + 40,
            bubbles: true,
          }),
        );
      }
      await raf();
      vis.budget({ frameBudget: 0.35 });
      fastHiddenVis.push(
        da.frame([
          [2, 3],
          [3, 4],
        ]),
      ); // fast 0ms hidden paint at i=0
      bfPass2.push(
        da.frame([
          [2, 3],
          [5, 6],
        ]),
      ); // estMs ~0.75 > 0.35 at i=1 -> hits lines 218-219!
      bfPass1.push(
        da.frame([
          [2, 3],
          [7, 8],
        ]),
      );
      await raf();
      await raf();

      bfSelfAc.abort();
      fastHiddenVis.dispose();
      bfPass1.dispose();
      bfPassSelf.dispose();
      bfPass2.dispose();
      hiddenFast.remove();
      bfHost.remove();

      // 4c. Deep branch sweep across vis-geo, vis-part, vis-store, vis-xy, vis-gov & vis
      const { computeGeoBounds } = await import("../src/davis/vis/_shared.js");
      const { renderGeoCanvas, hitTestGeo } = await import("../src/davis/vis/geo.js");
      const b2d = computeGeoBounds(
        /** @type {any} */ ({
          [vis.FRAME_TAG]: true,
          kind: "cols",
          shape: [2, 2],
          data: new Float32Array([100, 102, -5, -6]),
        }),
        "equirect",
      );
      if (b2d.maxV !== 1) throw new Error("Expected default [0,1] value range for D=2 geo frame");
      const mpolyFrame = da.geo(
        {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { v: 7, name: "archipelago" },
              geometry: {
                type: "MultiPolygon",
                coordinates: [
                  [
                    [
                      [0, 0],
                      [4, 0],
                      [4, 4],
                      [0, 4],
                      [0, 0],
                    ],
                  ],
                  [
                    [
                      [6, 6],
                      [9, 6],
                      [9, 9],
                      [6, 9],
                      [6, 6],
                    ],
                  ],
                ],
              },
            },
          ],
        },
        { prop: "v", labelProp: "name" },
      );
      const geoCvs = document.createElement("canvas");
      geoCvs.width = 200;
      geoCvs.height = 120;
      const geoCtx = geoCvs.getContext("2d");
      if (geoCtx) {
        const gRes = renderGeoCanvas(geoCtx, /** @type {any} */ (mpolyFrame), {
          projection: "planar",
          width: 200,
          height: 120,
          pad: 8,
          hoverFeatId: 0,
        });
        hitTestGeo(geoCtx, gRes.targets, 10, 10);
        // D=2 frame (no origins, no val col -> hits L180, L181, L212)
        renderGeoCanvas(
          geoCtx,
          /** @type {any} */ ({
            [vis.FRAME_TAG]: true,
            kind: "cols",
            shape: [2, 2],
            data: new Float32Array([100, 102, -5, -6]),
          }),
          { projection: "equirect", width: 200, height: 120 },
        );
        // Hovered LineString + NaN-lat vertex (hits L242, L310, L311)
        const lineHoverFrame = da.geo({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { v: 5, name: "route" },
              geometry: {
                type: "LineString",
                coordinates: [
                  [0, 0],
                  [5, Number.NaN],
                  [10, 10],
                ],
              },
            },
          ],
        });
        renderGeoCanvas(geoCtx, /** @type {any} */ (lineHoverFrame), {
          projection: "planar",
          width: 200,
          height: 120,
          hoverFeatId: 0,
        });
      }

      const { buildPartSvg, paintPartCanvas, hitTestPart } = await import(
        "../src/davis/vis/part.js"
      );
      const partCvs = document.createElement("canvas");
      partCvs.width = 240;
      partCvs.height = 140;
      const partCtx = partCvs.getContext("2d");
      const basePartGeo = {
        cw: 240,
        ch: 140,
        x0: 40,
        x1: 220,
        y0: 10,
        y1: 118,
        pw: 180,
        ph: 108,
        loX: 10,
        hiX: 20,
        minX: 5,
        maxX: 5,
        minY: 0,
        maxY: 2,
        len: 3,
        labels: [],
        theme: undefined,
        sx: (/** @type {number} */ v) => 40 + ((v - 10) / 10) * 180,
        sy: (/** @type {number} */ v) => 118 - (v / 2) * 108,
      };
      buildPartSvg({ ...basePartGeo, mode: "pie", scrub: { idx: 0 }, valAt: () => 0 });
      buildPartSvg({ ...basePartGeo, mode: "bins", scrub: { idx: 0 }, valAt: () => 5 });
      buildPartSvg({
        ...basePartGeo,
        mode: "spans",
        loX: 10,
        hiX: 10,
        scrub: { idx: 1 },
        valAt: (/** @type {number} */ c, /** @type {number} */ i) =>
          [[0, 12, 30][i], [4, 5, 4][i], i, i === 1 ? 2 : 0][c],
      });
      if (partCtx) {
        paintPartCanvas(partCtx, {
          ...basePartGeo,
          mode: "pie",
          scrub: { idx: 0 },
          valAt: () => 0,
        });
        paintPartCanvas(partCtx, {
          ...basePartGeo,
          mode: "bins",
          scrub: { idx: 0 },
          valAt: () => 5,
        });
        paintPartCanvas(partCtx, {
          ...basePartGeo,
          mode: "spans",
          scrub: { idx: 1 },
          valAt: (/** @type {number} */ c, /** @type {number} */ i) =>
            [[0, 12, 30][i], [4, 5, 4][i], i, i === 1 ? 2 : 0][c],
        });
        paintPartCanvas(partCtx, {
          ...basePartGeo,
          mode: "grid",
          minY: 1,
          maxY: 1,
          scrub: { idx: 3, row: 1, col: 1 },
          grid: { rows: 2, cols: 2, data: new Float32Array([1, 1, 1, 1]), origin: 0 },
        });
      }
      const plotBoxPart = { x0: 40, x1: 220, y0: 10, y1: 118, loX: 0, hiX: 30 };
      hitTestPart({
        mode: "grid",
        mousePx: undefined,
        mousePy: undefined,
        pw: 180,
        ph: 108,
        plotBox: plotBoxPart,
        grid: { rows: 0, cols: 0 },
      });
      hitTestPart({
        mode: "pie",
        mousePx: undefined,
        mousePy: undefined,
        cw: 240,
        ch: 140,
        len: 2,
        labels: [],
        valAt: () => 10,
      });
      hitTestPart({
        mode: "pie",
        mousePx: 85,
        mousePy: 70,
        cw: 240,
        ch: 140,
        len: 2,
        labels: [],
        valAt: () => 10,
      });
      hitTestPart({
        mode: "bins",
        mousePx: undefined,
        pw: 180,
        plotBox: plotBoxPart,
        len: 2,
        minX: 0,
        maxX: 10,
        valAt: () => 5,
      });
      hitTestPart({
        mode: "bins",
        mousePx: 235,
        pw: 180,
        plotBox: plotBoxPart,
        len: 2,
        minX: 0,
        maxX: 10,
        valAt: () => 5,
        svgBinsCount: undefined,
      });
      hitTestPart({
        mode: "spans",
        mousePx: 100,
        mousePy: undefined,
        pw: 180,
        ph: 108,
        plotBox: plotBoxPart,
        len: 2,
        minY: 0,
        maxY: 1,
        targetDataX: 25,
        valAt: (/** @type {number} */ c, /** @type {number} */ i) =>
          [[0, 10][i], [5, 5][i], i, 0][c],
      });

      const {
        isVisFrame,
        createChartStore: mkStore,
        fmtTick,
      } = await import("../src/davis/vis/store.js");
      if (isVisFrame(null) || isVisFrame({})) throw new Error("Expected false for non-VisFrame");
      if (vis.infer(da.frame([[10, 20]]), ["A", "B"]) !== "pie")
        throw new Error("infer pie failed");
      if (vis.infer(da.frame([[10], [20]])) !== "line") throw new Error("infer N=1 line failed");
      if (
        vis.infer(
          da.frame([
            [10, 2, 9, 1],
            [1, 2, 3, 4],
          ]),
        ) !== "scatter"
      ) {
        throw new Error("infer scatter failed");
      }

      vis.budget({ maxTotalPoints: 96, maxInteractivePoints: 500, passivePoints: 96 });
      const soloStore = mkStore({
        id: 88888,
        getTier: () => "passive",
        getMode: () => "candle",
        setMode: () => {},
        getLabels: () => [],
        setLabels: () => {},
        isDead: () => false,
        onScrubClamp: () => {},
      });
      soloStore.ingest(
        /** @type {any} */ ({
          [vis.FRAME_TAG]: true,
          kind: "cols",
          shape: [6, 0],
          data: new Float32Array(0),
        }),
      );
      const cLen = 140;
      soloStore.ingest(
        /** @type {any} */ (
          da.frame([
            Array.from({ length: cLen }, (_, i) => (i === 2 ? Number.NaN : i)),
            Array.from({ length: cLen }, (_, i) => 100 - (i % 7)),
            Array.from({ length: cLen }, () => 102),
            Array.from({ length: cLen }, (_, i) => (i % 2 === 0 ? 115 : 95)),
            Array.from({ length: cLen }, () => 104),
            Array.from({ length: cLen }, (_, i) => 120 + (i % 5)),
          ])
        ),
      );
      // Feed 2 descending rows while bucketSpan > 1 so stageMaxSeq < stageMinSeq (else branch in flushStage)
      soloStore.ingest(
        /** @type {any} */ (
          da.frame([
            [200, 201],
            [90, 80],
            [95, 85],
            [110, 82],
            [105, 84],
            [115, 88],
          ])
        ),
      );
      soloStore.flushStage();
      soloStore.releaseQuota();

      vis.budget({
        maxTotalPoints: 10_000_000,
        maxInteractivePoints: 250_000,
        passivePoints: 2048,
      });
      const nanArea = vis.area(
        da.frame([
          [0, 1, 2],
          [10, Number.NaN, 12],
          [20, 25, Number.NaN],
        ]),
      );
      await nanArea.done;
      nanArea.dispose();

      const { computeXyViewport, resolveVisThemeColor } = await import("../src/davis/vis/xy.js");
      if (
        resolveVisThemeColor(document.documentElement, "--vis-does-not-exist", "#123456") !==
        "#123456"
      ) {
        throw new Error("Expected fallback color");
      }
      const pannedCandleVp = computeXyViewport({
        mode: "candle",
        len: 10,
        minX: 0,
        maxX: 100,
        minY: 10,
        maxY: 50,
        baseWindowX: 20,
        zoomSpanX: 20,
        followLive: false,
        pinnedLoX: 30,
        valAt: (/** @type {number} */ c, /** @type {number} */ i) => (c === 0 ? i * 10 : 20 + c),
        xs: () => Float32Array.from({ length: 10 }, (_, i) => i * 10),
        originX: () => 0,
      });
      if (!(pannedCandleVp.loX < 30 && pannedCandleVp.hiX > 50)) {
        throw new Error("Expected panned candle viewport padding on both edges");
      }

      const xyHost = lmn("div", { style: "position:fixed;top:0;left:0;width:320px;height:190px;" });
      root.append(xyHost);
      const singlePtLine = vis.line(da.frame([[42], [10]]));
      xyHost.append(singlePtLine);
      await singlePtLine.done;
      await raf();
      singlePtLine.dispose();

      for (const ceil of [512, 0]) {
        vis.budget({ svgCeiling: ceil, maxInteractiveCharts: 12 });
        const uncorr = vis.scatter(
          da.frame([
            [0, 0, 10, 10],
            [0, 10, 0, 10],
          ]),
        );
        xyHost.replaceChildren(uncorr);
        await uncorr.done;
        await raf();
        const stg = uncorr.querySelector(".davis-vis-stage");
        if (stg) {
          const r = stg.getBoundingClientRect();
          uncorr.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
          await raf();
          stg.dispatchEvent(
            new PointerEvent("pointermove", {
              clientX: r.left + r.width * 0.5,
              clientY: r.top + r.height * 0.5,
              bubbles: true,
            }),
          );
          await raf();
        }
        uncorr.dispose();
      }
      xyHost.remove();

      const savedLedger = /** @type {any} */ (globalThis)[vis.QUOTA_TAG];
      try {
        delete (/** @type {any} */ (globalThis)[vis.QUOTA_TAG]);
        vis.budget();
      } finally {
        /** @type {any} */ (globalThis)[vis.QUOTA_TAG] = savedLedger;
      }
      vis.budget({
        maxTotalPoints: -1,
        maxInteractiveCharts: -1,
        maxInteractivePoints: 0,
        maxDaInflightPoints: 0,
        passivePoints: 10,
        frameBudget: 0,
        svgCeiling: -5,
      });
      vis.budget({
        maxTotalPoints: 5000,
        maxInteractiveCharts: 2,
        maxInteractivePoints: 8000,
        passivePoints: 512,
        frameBudget: 8,
        svgCeiling: 512,
      });
      const bigInter = vis.line(
        da.frame([
          Array.from({ length: 3000 }, (_, i) => i),
          Array.from({ length: 3000 }, (_, i) => Math.sin(i)),
        ]),
      );
      const smallPass = vis.line(
        da.frame([
          Array.from({ length: 100 }, (_, i) => i),
          Array.from({ length: 100 }, (_, i) => i),
        ]),
      );
      const requester = vis.line(
        da.frame([
          Array.from({ length: 2600 }, (_, i) => i),
          Array.from({ length: 2600 }, (_, i) => Math.cos(i)),
        ]),
      );
      await Promise.all([bigInter.done, smallPass.done, requester.done]);
      bigInter.dispose();
      smallPass.dispose();
      requester.dispose();

      const autoHost = lmn("div", {
        style: "position:fixed;top:0;left:0;width:320px;height:190px;",
      });
      root.append(autoHost);
      const daStreamPlan = da(
        {
          version: 1,
          nodes: {
            s: { op: "source", bind: "rows", schema: { x: "f32", y: "f32" } },
            p: { op: "pack", from: "s", cols: ["x", "y"], precision: "f32" },
          },
          outputs: { out: "p" },
        },
        {
          sources: {
            rows: Array.from({ length: 24 }, (_, i) => ({ x: i, y: i * 2 })),
          },
        },
        { batchRows: 16 },
      );
      const autoStreamVis = vis(daStreamPlan.stream("out"), { windowX: 8 });
      autoHost.append(autoStreamVis);
      await autoStreamVis.done;
      if ((await autoStreamVis.mode) !== "line")
        throw new Error("Expected auto-inferred line mode");
      await raf();
      const autoStage = autoStreamVis.querySelector(".davis-vis-stage");
      if (autoStage) {
        autoStage.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, bubbles: true }));
        autoStage.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      }
      await raf();
      autoStreamVis.dispose();

      const pairSync = vis.cursor();
      const sA = vis.line(
        da.frame([
          [0, 1, 2],
          [1, 2, 3],
        ]),
        { sync: pairSync },
      );
      const sB = vis.pie(da.frame([[40, 60]]), { labels: ["X", "Y"] });
      const gKey = vis.grid(
        da.frame(
          [
            [1, 2],
            [3, 4],
          ],
          { kind: "grid" },
        ),
      );
      autoHost.replaceChildren(sA, sB, gKey);
      await Promise.all([sA.done, sB.done, gKey.done]);
      await raf();
      sB.querySelector(".davis-vis-stage")?.dispatchEvent(
        new MouseEvent("dblclick", { bubbles: true }),
      );
      const sAStage = sA.querySelector(".davis-vis-stage");
      if (sAStage) {
        const r = sAStage.getBoundingClientRect();
        sAStage.dispatchEvent(
          new PointerEvent("pointermove", {
            clientX: r.left + 60,
            clientY: r.top + 40,
            bubbles: true,
          }),
        );
        await raf();
        sAStage.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }));
        await raf();
      }
      gKey.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      gKey.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      gKey.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
      gKey.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
      gKey.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await raf();
      sA.dispose();
      sB.dispose();
      gKey.dispose();
      autoHost.remove();

      // 4d. Final 99/99/90 branch closure for vis-store, vis-gov, vis-xy & vis
      // --- vis-store.js: dead store ingest release (336-337) & fresh store normal->SELF_TAG quota refund (349-350)
      let deadReleased = 0;
      let storeDead = false;
      const refundStore = mkStore({
        id: 77777,
        getTier: () => "interactive",
        getMode: () => "line",
        setMode: () => {},
        getLabels: () => [],
        setLabels: () => {},
        isDead: () => storeDead,
        onScrubClamp: () => {},
      });
      refundStore.ingest(
        /** @type {any} */ (
          da.frame([
            [0, 1, 2],
            [10, 20, 30],
          ])
        ),
      );
      const selfRefundFrame = /** @type {any} */ (
        da.frame([
          [3, 4],
          [40, 50],
        ])
      );
      const { SELF_TAG: GOV_SELF_TAG } = await import("../src/davis/vis/_shared.js");
      const { reclaimGlobalHeadroom } = await import("../src/davis/vis/gov.js");
      selfRefundFrame[GOV_SELF_TAG] = true;
      refundStore.ingest(selfRefundFrame);
      storeDead = true;
      const deadFrame = /** @type {any} */ (da.frame([[5], [60]]));
      deadFrame.release = () => {
        deadReleased += 1;
      };
      refundStore.ingest(deadFrame);
      if (deadReleased !== 1) throw new Error("Expected dead store.ingest() to release frame");
      refundStore.releaseQuota();

      // --- vis-gov.js: live budget() demotion sort (>=3 interactive -> cap 1), reclaimGlobalHeadroom requesterId & tie-breaks, promoteToInteractive isSelf false-branch
      vis.budget({
        maxTotalPoints: 10_000_000,
        maxInteractiveCharts: 4,
        passivePoints: 256,
        svgCeiling: 512,
      });
      const govHost = lmn("div", {
        style: "position:fixed;top:0;left:0;width:360px;height:220px;",
      });
      root.append(govHost);
      const gSelfAc = new AbortController();
      const gSelf = vis.line(vis.stream({ sample: 25, signal: gSelfAc.signal }));
      const g1 = vis.line(
        da.frame([
          Array.from({ length: 2400 }, (_, i) => i),
          Array.from({ length: 2400 }, (_, i) => i),
        ]),
      );
      const g2 = vis.line(
        da.frame([
          Array.from({ length: 2600 }, (_, i) => i),
          Array.from({ length: 2600 }, (_, i) => i * 2),
        ]),
      );
      const g3 = vis.line(
        da.frame([
          Array.from({ length: 500 }, (_, i) => i),
          Array.from({ length: 500 }, (_, i) => i),
        ]),
      );
      govHost.append(gSelf, g1, g2, g3);
      await Promise.all([g1.done, g2.done, g3.done]);
      await wait(30);
      g2.activate();
      g1.activate();
      // Shrink maxInteractiveCharts 4 -> 2 so budget() demotes oldest interactive charts via .sort()
      vis.budget({ maxInteractiveCharts: 2 });
      // Now g1 & g2 are interactive or gSelf was demoted; put gSelf + g1 + g2 interactive under cap 2 to hit c.isSelf()===false when victim.isSelf()===true
      vis.budget({ maxInteractiveCharts: 3 });
      gSelf.activate();
      g1.activate();
      g2.activate();
      vis.budget({ maxInteractiveCharts: 2 });
      gSelf.activate(); // gSelf + g2 interactive; g1 & g3 passive
      g3.activate(); // scans gSelf (victim=gSelf, isSelf=true) then g2 (isSelf=false -> hits line 327 false branch!)
      // Exercise reclaimGlobalHeadroom with explicit requesterId matching first vs second chart
      vis.budget({ maxTotalPoints: 3000 });
      reclaimGlobalHeadroom(2500, g2.inspect().id);
      reclaimGlobalHeadroom(2500, g3.inspect().id);
      gSelfAc.abort();
      gSelf.dispose();
      g1.dispose();
      g2.dispose();
      g3.dispose();
      govHost.remove();

      // --- vis-xy.js: non-finite & zero-span ticks, null scrub, seriesCount fallback, bearish/NaN candle & area scrub, Canvas out-of-bounds hx & right-edge pill flip
      const { buildXySvg: xySvg, paintXyCanvas: xyCvs } = await import("../src/davis/vis/xy.js");
      if (hitTestPart(/** @type {any} */ ({ mode: "line" })) !== null)
        throw new Error("expected null for non-part mode");
      const { buildLineSvg, paintLineCanvas } = await import("../src/davis/vis/line.js");
      const { buildAreaSvg, paintAreaCanvas } = await import("../src/davis/vis/area.js");
      const { buildCandleSvg, paintCandleCanvas } = await import("../src/davis/vis/candle.js");
      const cEl = document.createElement("canvas");
      cEl.width = 260;
      cEl.height = 120;
      const c2d = cEl.getContext("2d");
      const baseXy = {
        cw: 260,
        ch: 120,
        x0: 36,
        x1: 244,
        y0: 10,
        y1: 96,
        pw: 208,
        ph: 86,
        visStart: 0,
        visEnd: 1,
        len: 2,
        yb: { lo: 0, hi: 100, step: 50, ticks: [0, 50, 100] },
        driver: {
          lineSvg: buildLineSvg,
          lineCanvas: paintLineCanvas,
          areaSvg: buildAreaSvg,
          areaCanvas: paintAreaCanvas,
          candleSvg: buildCandleSvg,
          candleCanvas: paintCandleCanvas,
        },
        sx: (/** @type {number} */ v) => 36 + (v / 10) * 208,
        sy: (/** @type {number} */ v) => 96 - (v / 100) * 86,
      };
      // 1) loX = NaN, scrub = null, seriesCount fallback without dims
      xySvg({
        ...baseXy,
        mode: "line",
        loX: Number.NaN,
        hiX: 10,
        seriesCount: 2,
        scrub: null,
        valAt: (/** @type {number} */ c, /** @type {number} */ i) => (c === 0 ? i * 5 : 20 * c),
      });
      // 2) loX === hiX (span === 0), area with NaN lo/hi scrub
      xySvg({
        ...baseXy,
        mode: "area",
        loX: 5,
        hiX: 5,
        scrub: { idx: 0, dataX: 5, dataY: Number.NaN },
        valAt: (/** @type {number} */ c) => (c === 0 ? 5 : Number.NaN),
      });
      // 3) bearish candle (close < open) with custom theme.up/down + partial NaN values + right-edge pill flip in Canvas & out-of-range hx < x0
      const bearGeo = {
        ...baseXy,
        mode: "candle",
        loX: 0,
        hiX: 10,
        theme: { up: "#10b981", down: "#ef4444" },
        scrub: { idx: 0, dataX: 9.8, dataY: 40 },
        valAt: (/** @type {number} */ c, /** @type {number} */ i) =>
          i === 0 ? [9.8, 20, 80, 50, 30, 90][c] : [10, Number.NaN, 40, 45, 60, Number.NaN][c],
      };
      xySvg(bearGeo);
      const bullNoTheme = {
        ...baseXy,
        mode: "candle",
        loX: 0,
        hiX: 10,
        theme: undefined,
        scrub: { idx: 0, dataX: 5, dataY: 50 },
        valAt: (/** @type {number} */ c, /** @type {number} */ i) =>
          i === 0 ? [5, 20, 30, 50, 80, 90][c] : [8, 20, 80, 50, 30, 90][c],
      };
      xySvg(bullNoTheme);
      xySvg({
        ...baseXy,
        mode: "line",
        loX: 0,
        hiX: 10,
        seriesCount: 2,
        theme: undefined,
        scrub: { idx: 0, dataX: 5, dataY: 20 },
        valAt: (/** @type {number} */ c, /** @type {number} */ i) => (c === 0 ? i * 5 : 20 * c),
      });
      if (c2d) {
        xyCvs(c2d, bearGeo);
        xyCvs(c2d, bullNoTheme);
        xyCvs(c2d, { ...bearGeo, theme: undefined, scrub: { idx: 1, dataX: -5, dataY: 40 } });
      }

      // --- vis.js: windowed minimapDrag onMove (849-850) + onPan (869), non-windowed wheel zoom-in & full zoom-out reset (897-901), scrub compaction clamp (onScrubClamp), ResizeObserver width delta
      vis.budget({
        maxTotalPoints: 10_000_000,
        maxInteractiveCharts: 12,
        maxInteractivePoints: 512,
        passivePoints: 128,
        svgCeiling: 16,
      });
      const mmHost = lmn("div", { style: "position:fixed;top:0;left:0;width:340px;height:200px;" });
      root.append(mmHost);
      const mmChart = vis.line(
        da.frame([
          Array.from({ length: 64 }, (_, i) => i),
          Array.from({ length: 64 }, (_, i) => Math.sin(i * 0.2) * 20 + 50),
        ]),
        { windowX: 16, stopPropagation: true },
      );
      mmHost.append(mmChart);
      await mmChart.done;
      await raf();
      await raf();
      const mmStage = mmChart.querySelector(".davis-vis-stage");
      if (mmStage) {
        const r = mmStage.getBoundingClientRect();
        // Pointerdown with buttons:1 inside bottom minimap strip (y >= r.bottom - 3), then drag horizontally -> triggers minimapDrag in BOTH onPan (869) & onMove (849-850)!
        mmStage.dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerId: 55,
            pointerType: "mouse",
            buttons: 1,
            clientX: r.left + r.width * 0.7,
            clientY: r.bottom - 2,
            bubbles: true,
          }),
        );
        mmStage.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 55,
            pointerType: "mouse",
            buttons: 1,
            clientX: r.left + r.width * 0.3,
            clientY: r.bottom - 2,
            bubbles: true,
          }),
        );
        await raf();
        mmStage.dispatchEvent(
          new PointerEvent("pointerup", {
            pointerId: 55,
            pointerType: "mouse",
            buttons: 0,
            clientX: r.left + r.width * 0.3,
            clientY: r.bottom - 2,
            bubbles: true,
          }),
        );
        await raf();
      }
      // Set scrub to tail index, then push >512 pts to force compaction & fire onScrubClamp!
      mmChart.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true }),
      );
      await raf();
      mmChart.push(
        da.frame([
          Array.from({ length: 600 }, (_, i) => 100 + i),
          Array.from({ length: 600 }, (_, i) => i % 30),
        ]),
      );
      // Resize host width by > 4px to fire ResizeObserver repaint
      mmHost.style.width = "420px";
      await raf();
      await raf();
      mmChart.dispose();

      // Non-windowed chart: Ctrl+wheel zoom in, mouse drag pan while zoomed, then Ctrl+wheel zoom all the way out (hits 897-901)
      const nwChart = vis.line(
        da.frame([
          Array.from({ length: 40 }, (_, i) => i),
          Array.from({ length: 40 }, (_, i) => i * 1.5),
        ]),
      );
      mmHost.replaceChildren(nwChart);
      await nwChart.done;
      await raf();
      await raf();
      const nwStage = nwChart.querySelector(".davis-vis-stage");
      if (nwStage) {
        const r = nwStage.getBoundingClientRect();
        nwStage.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -240,
            ctrlKey: true,
            clientX: r.left + 100,
            clientY: r.top + 60,
            bubbles: true,
            cancelable: true,
          }),
        );
        await raf();
        nwStage.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: 600,
            ctrlKey: true,
            clientX: r.left + 100,
            clientY: r.top + 60,
            bubbles: true,
            cancelable: true,
          }),
        );
        await raf();
      }
      nwChart.dispose();
      mmHost.remove();

      // 4e. Cover Home/End keys, passive click promotion, wheel pan without wheelPan opt, and store NaN/empty edges
      const keyHost = lmn("div", {
        style: "position:fixed;top:0;left:0;width:320px;height:180px;",
      });
      root.append(keyHost);
      const kChart = vis.line(
        da.frame([
          [0, 1, 2, 3, 4, 5],
          [10, 20, 15, 25, 30, 5],
        ]),
      );
      keyHost.append(kChart);
      await kChart.done;
      await raf();
      for (const key of ["Home", "End", "ArrowLeft", "ArrowRight"]) {
        kChart.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
        await raf();
      }
      // Click a passive chart to promote via click listener on root
      vis.budget({ maxInteractiveCharts: 1, svgCeiling: 512 });
      const pChart = vis.line(
        da.frame([
          [0, 1, 2],
          [3, 1, 4],
        ]),
      );
      keyHost.append(pChart);
      await pChart.done;
      await raf();
      pChart.click();
      const lblFrame = /** @type {any} */ (
        da.frame([
          [0, 1],
          [2, 3],
        ])
      );
      lblFrame.labels = ["Alpha", "Beta"];
      pChart.push(lblFrame);
      await raf();
      kChart.dispose();
      pChart.dispose();
      keyHost.remove();

      // Extra vis-store branches: empty N=0 frame + NaN rows in multi-col store
      const edgeStore = mkStore({
        id: 66666,
        getTier: () => "interactive",
        getMode: () => "line",
        setMode: () => {},
        getLabels: () => [],
        setLabels: () => {},
        isDead: () => false,
        onScrubClamp: () => {},
      });
      edgeStore.ingest(
        /** @type {any} */ ({
          [vis.FRAME_TAG]: true,
          kind: "cols",
          shape: [2, 0],
          data: new Float32Array(0),
        }),
      );
      edgeStore.ingest(
        /** @type {any} */ (
          da.frame([
            [0, Number.NaN, 2, 3],
            [1, Number.NaN, 3, 4],
          ])
        ),
      );
      edgeStore.compact(100); // len <= target no-op guard (vis-store.js L216/L226)
      edgeStore.flushStage();
      edgeStore.releaseQuota();
      const labeled1Col = /** @type {any} */ (da.frame([[10, 20]]));
      labeled1Col.labels = ["X", "Y"];
      vis.infer(labeled1Col);
      fmtTick(1234.5, 0.5);

      // vis-xy.js: all-NaN scrub early return (L59), customDomainX/Y (L191/L194), direct theme color (L155)
      document.documentElement.style.setProperty("--vis-test-hex", "#336699");
      resolveVisThemeColor(document.documentElement, "--vis-test-hex", "#000000");
      resolveVisThemeColor(/** @type {any} */ (null), "--vis-test-hex", "#000000");
      document.documentElement.style.removeProperty("--vis-test-hex");
      computeXyViewport({
        mode: "line",
        len: 4,
        minX: 0,
        maxX: 10,
        minY: 0,
        maxY: 50,
        baseWindowX: null,
        zoomSpanX: null,
        followLive: true,
        pinnedLoX: 0,
        customDomainX: [2, 8],
        customDomainY: [10, 40],
        valAt: (/** @type {number} */ c, /** @type {number} */ i) => (c === 0 ? i * 3 : i * 10),
        xs: () => new Float32Array([0, 3, 6, 9]),
        originX: () => 0,
      });
      xySvg({
        ...baseXy,
        mode: "line",
        loX: 0,
        hiX: 10,
        dims: 3,
        scrub: { idx: 0, dataX: 2, dataY: Number.NaN },
        valAt: (/** @type {number} */ c) => (c === 0 ? 2 : Number.NaN),
      });

      // 4f. Push vis-store.js & vis.js past 95% branch coverage
      // --- vis-store.js: origin-less frames across grid & K=1..6, default compact(), commitSlot ensureCapacity (L298)
      for (const [modeName, shape, vals] of /** @type {const} */ ([
        ["grid", [2, 2], [1, 2, 3, 4]],
        ["bins", [1, 3], [1, 5, 9]],
        ["line", [2, 3], [0, 1, 2, 10, 20, 30]],
        ["area", [3, 2], [0, 1, 5, 6, 15, 16]],
        ["spans", [4, 2], [0, 5, 10, 8, 0, 1, 0, 1]],
        ["line", [5, 2], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]],
        ["candle", [6, 2], [0, 1, 10, 11, 12, 13, 15, 16, 18, 19, 20, 21]],
      ])) {
        const stNoOrig = mkStore({
          id: 55000 + shape[0],
          getTier: () => "interactive",
          getMode: () => /** @type {any} */ (modeName),
          setMode: () => {},
          getLabels: () => [],
          setLabels: () => {},
          isDead: () => false,
          onScrubClamp: () => {},
        });
        stNoOrig.ingest(
          /** @type {any} */ ({
            [vis.FRAME_TAG]: true,
            kind: modeName === "grid" ? "grid" : "cols",
            shape: [...shape],
            data: new Float32Array(vals),
          }),
        );
        if (shape[0] === 2 && modeName === "line") {
          // Push past INIT_CAP (64) one row at a time via streaming bucketSpan=1 -> hits commitSlot L298 & default compact() L241
          for (let r = 0; r < 70; r += 1) {
            stNoOrig.ingest(
              /** @type {any} */ ({
                [vis.FRAME_TAG]: true,
                kind: "cols",
                shape: [2, 1],
                data: new Float32Array([10 + r, 20 + r]),
              }),
            );
          }
          stNoOrig.compact();
        }
        stNoOrig.releaseQuota();
      }

      // --- vis.js: detached 0x0 fallback dims, loop.pressure(1) dpr=1, null geo inspect, planar geo zoom, unlabeled geo hover,
      //     initial grid ArrowUp/ArrowLeft, non-windowed minimap/pan guards, passive keydown/move no-ops, ctx.id title fallback
      const { scheduler: visLoop } = await import("../src/op/scheduler.js");
      // 1) Detached (unmounted) chart paint + scrub -> clientWidth=0 hits || figEl.clientWidth || 520 & || 210 (L287-288, L567-568)
      const detChart = vis.line(
        /** @type {any} */ ({
          [vis.FRAME_TAG]: true,
          kind: "cols",
          shape: [2, 3],
          data: new Float32Array([0, 5, 10, 1, 4, 2]),
        }),
      );
      await detChart.done;
      await raf();
      const detStage = detChart.querySelector(".davis-vis-stage");
      detStage?.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 61,
          pointerType: "mouse",
          buttons: 1,
          clientX: 40,
          clientY: 205,
          bubbles: true,
        }),
      );
      detStage?.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 61,
          pointerType: "mouse",
          buttons: 1,
          clientX: 90,
          clientY: 205,
          bubbles: true,
        }),
      );
      detStage?.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 61,
          pointerType: "mouse",
          buttons: 0,
          bubbles: true,
        }),
      );
      // Non-windowed drag pan (hits curSpan >= fullSpan L873-874)
      detStage?.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 62,
          pointerType: "mouse",
          buttons: 1,
          clientX: 60,
          clientY: 60,
          bubbles: true,
        }),
      );
      detStage?.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 62,
          pointerType: "mouse",
          buttons: 1,
          clientX: 110,
          clientY: 60,
          bubbles: true,
        }),
      );
      await raf();
      detChart.dispose();

      // 2) loop.pressure(1) dpr=1 branch on both XY Canvas & Geo Canvas (L247, L430), plus null geo inspect (L1213-1215),
      //    planar geo zoom (? 1e5 at L750), and unlabeled geo feature hover (|| `feature #${hit.featId}` at L838)
      const nullGeo = vis.geo(null, { projection: "planar" });
      const ngSnap = nullGeo.inspect();
      if (ngSnap.points !== 0 || ngSnap.bytes !== 0) throw new Error("Expected 0 pts on null geo");
      nullGeo.dispose();

      const covHost = lmn("div", {
        style: "position:fixed;top:0;left:0;width:320px;height:180px;",
      });
      root.append(covHost);
      visLoop.pressure(1);
      vis.budget({ svgCeiling: 0, maxInteractiveCharts: 12 });
      const p1Line = vis.line(
        da.frame([
          [0, 5],
          [5, 5],
        ]),
        { windowX: 10 },
      );
      const unlabeledGeo = vis.geo(
        da.geo({
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              properties: { v: 12 },
              geometry: { type: "Point", coordinates: [5, 5] },
            },
          ],
        }),
        { projection: "planar" },
      );
      covHost.append(p1Line, unlabeledGeo);
      await Promise.all([p1Line.done, unlabeledGeo.done]);
      await raf();
      // Click GO LIVE when zoomSpanX === null && baseWindowX !== null (L776)
      p1Line
        .querySelector(".davis-vis-live")
        ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      const ugStage = unlabeledGeo.querySelector(".davis-vis-stage");
      if (ugStage) {
        const ur = ugStage.getBoundingClientRect();
        // Hover unlabeled center point -> L838 fallback label; Ctrl+wheel zoom on planar -> L750 ? 1e5; pan on planar -> L719-720
        ugStage.dispatchEvent(
          new PointerEvent("pointermove", {
            clientX: ur.left + ur.width * 0.5,
            clientY: ur.top + ur.height * 0.5,
            bubbles: true,
          }),
        );
        await raf();
        ugStage.dispatchEvent(
          new WheelEvent("wheel", {
            deltaY: -120,
            ctrlKey: true,
            clientX: ur.left + ur.width * 0.5,
            clientY: ur.top + ur.height * 0.5,
            bubbles: true,
            cancelable: true,
          }),
        );
        await raf();
        ugStage.dispatchEvent(
          new WheelEvent("wheel", {
            deltaX: 40,
            deltaY: 30,
            clientX: ur.left + ur.width * 0.5,
            clientY: ur.top + ur.height * 0.5,
            bubbles: true,
            cancelable: true,
          }),
        );
        await raf();
      }
      visLoop.pressure(0);
      p1Line.dispose();
      unlabeledGeo.dispose();

      // 3) Grid initial ArrowUp & ArrowLeft when scrub is null (hits L964 & L971 ?? 0 and ? -1), plus unhandled key (L958)
      const gUp = vis.grid(
        da.frame(
          [
            [1, 2],
            [3, 4],
          ],
          { kind: "grid" },
        ),
      );
      const gLeft = vis.grid(
        da.frame(
          [
            [1, 2],
            [3, 4],
          ],
          { kind: "grid" },
        ),
      );
      covHost.replaceChildren(gUp, gLeft);
      await Promise.all([gUp.done, gLeft.done]);
      await raf();
      gUp.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
      gUp.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
      gLeft.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
      await raf();
      gUp.dispose();
      gLeft.dispose();

      // 4) Passive chart pointermove/keydown/zoom early returns (L549, L844, L885, L955) & ctx.id fallback (L69)
      vis.budget({ maxInteractiveCharts: 0, svgCeiling: 512 });
      const passOnly = vis.line(
        da.frame([
          [0, 1, 2],
          [1, 2, 3],
        ]),
      );
      covHost.replaceChildren(passOnly);
      await passOnly.done;
      await raf();
      const poStage = passOnly.querySelector(".davis-vis-stage");
      poStage?.dispatchEvent(
        new PointerEvent("pointermove", { clientX: 50, clientY: 50, bubbles: true }),
      );
      poStage?.dispatchEvent(
        new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true, bubbles: true }),
      );
      passOnly.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await raf();
      passOnly.dispose();

      const ctxNoTitleAc = new AbortController();
      vis.line(
        /** @type {any} */ ({
          id: "fallback-pane-id",
          host: document.createElement("div"),
          state: {
            matrix: da.frame([
              [0, 1],
              [1, 2],
            ]),
          },
          view: {},
          scope: {},
          signal: ctxNoTitleAc.signal,
          lmn: (/** @type {string} */ t) => document.createElement(t),
          bind: (/** @type {() => void} */ fn) => fn(),
        }),
      );
      ctxNoTitleAc.abort();
      covHost.remove();

      // 4g. Final vis.js >= 95% branch closure:
      // - origin-less geo frame (cloneGeoFrame L116) + null geo stage interactions (L829, L862, L880)
      // - devicePixelRatio = 0 fallback (L247, L430)
      // - windowed hover scrub on area, candle & 1-dim bins + out-of-window scrub clear (L357-376)
      // - 1-dim line/bins keyboard scrub (: null / : dx at L643, L649)
      // - onScrubClamp false branch (scrub.idx === 0 < store.len() at L228)
      // - post-destroy activate() / viewport() & document.body data-theme mutation
      const savedDpr = globalThis.devicePixelRatio;
      Object.defineProperty(globalThis, "devicePixelRatio", { configurable: true, value: 0 });
      try {
        const extraHost = lmn("div", {
          style: "position:fixed;top:0;left:0;width:320px;height:180px;",
        });
        root.append(extraHost);

        // Origin-less geo frame (L116) + dpr=0 fallback (L247) + empty geo interactions (L829, L862, L880)
        const emptyGeo = vis.geo(null, { projection: "equirect" });
        extraHost.append(emptyGeo);
        await emptyGeo.done;
        await raf();
        const egStage = emptyGeo.querySelector(".davis-vis-stage");
        egStage?.dispatchEvent(
          new PointerEvent("pointermove", { clientX: 40, clientY: 40, bubbles: true }),
        );
        egStage?.dispatchEvent(
          new WheelEvent("wheel", { deltaX: 20, deltaY: 10, cancelable: true, bubbles: true }),
        );
        egStage?.dispatchEvent(
          new WheelEvent("wheel", { deltaY: -80, ctrlKey: true, cancelable: true, bubbles: true }),
        );
        await raf();
        emptyGeo.set(
          /** @type {any} */ ({
            [vis.FRAME_TAG]: true,
            kind: "cols",
            shape: [2, 2],
            data: new Float32Array([100, 105, -5, -6]),
          }),
        );
        await raf();
        emptyGeo.dispose();

        // Windowed area, candle & 1-dim line with active hover + data push (L357-376, L430)
        vis.budget({ svgCeiling: 0, maxInteractiveCharts: 12, maxInteractivePoints: 512 });
        const winArea = vis.area(
          da.frame([
            Array.from({ length: 20 }, (_, i) => i),
            Array.from({ length: 20 }, (_, i) => 10 + i),
            Array.from({ length: 20 }, (_, i) => 20 + i),
          ]),
          { windowX: 6 },
        );
        const winCandle = vis.candle(
          da.frame([
            Array.from({ length: 20 }, (_, i) => i),
            Array.from({ length: 20 }, () => 10),
            Array.from({ length: 20 }, () => 12),
            Array.from({ length: 20 }, () => 15),
            Array.from({ length: 20 }, () => 18),
            Array.from({ length: 20 }, () => 22),
          ]),
          { windowX: 6 },
        );
        const win1D = vis.line(da.frame([Array.from({ length: 20 }, (_, i) => i + 1)]), {
          windowX: 6,
        });
        for (const wch of [winArea, winCandle, win1D]) {
          extraHost.replaceChildren(wch);
          await wch.done;
          await raf();
          const wst = wch.querySelector(".davis-vis-stage");
          if (wst) {
            const wr = wst.getBoundingClientRect();
            wst.dispatchEvent(
              new PointerEvent("pointermove", {
                clientX: wr.left + wr.width * 0.5,
                clientY: wr.top + wr.height * 0.5,
                bubbles: true,
              }),
            );
            await raf();
            // Trigger repaint while hovered & windowed -> hits L351-373 for area, candle, and 1D!
            document.body.setAttribute("data-theme", "dark");
            await raf();
            document.body.removeAttribute("data-theme");
          }
        }
        // Keyboard scrub on 1D line (hits store.dims() > 1 false branch at L643 & L649),
        // then unhover + wheel pan window away so scrub.dataX < vp.loX clears scrub (L374-375)!
        win1D
          .querySelector(".davis-vis-stage")
          ?.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }));
        await raf();
        win1D.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
        await raf();
        win1D.push(da.frame([Array.from({ length: 30 }, (_, i) => 50 + i)]));
        await raf();

        // onScrubClamp false branch (scrub.idx === 0 < store.len() survives compaction at L228)
        for (let k = 0; k < 25; k += 1) {
          winArea.dispatchEvent(
            new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true, bubbles: true }),
          );
        }
        winArea.push(
          da.frame([
            Array.from({ length: 600 }, (_, i) => 100 + i),
            Array.from({ length: 600 }, () => 5),
            Array.from({ length: 600 }, () => 15),
          ]),
        );
        await raf();

        winArea.dispose();
        winArea.activate();
        winArea.viewport({ domainX: [0, 5] });
        winCandle.dispose();
        win1D.dispose();
        extraHost.remove();
      } finally {
        Object.defineProperty(globalThis, "devicePixelRatio", {
          configurable: true,
          value: savedDpr,
        });
      }

      // 4h. Cover panGeoBy ?? lastDomainX/Y (L719-720), onScrubClamp scrub=null (L228), and 1-finger touch onPan return (L867)
      {
        const h2 = lmn("div", { style: "position:fixed;top:0;left:0;width:320px;height:180px;" });
        root.append(h2);
        const freshGeo = vis.geo(da.geo({ type: "Point", coordinates: [106.8, -6.2] }), {
          projection: "equirect",
        });
        h2.append(freshGeo);
        await freshGeo.done;
        await raf();
        const fgStage = freshGeo.querySelector(".davis-vis-stage");
        // Pan BEFORE any zoom/customDomain so customDomainX/Y are null -> hits ?? lastDomainX & ?? lastDomainY
        fgStage?.dispatchEvent(
          new WheelEvent("wheel", { deltaX: 25, deltaY: 15, cancelable: true, bubbles: true }),
        );
        await raf();
        freshGeo.dispose();

        // onScrubClamp true branch (scrub at tail idx >= compacted store.len() -> scrub = null at L228)
        vis.budget({ maxInteractiveCharts: 12, maxInteractivePoints: 256, svgCeiling: 0 });
        const clampLine = vis.line(
          da.frame([
            Array.from({ length: 240 }, (_, i) => i),
            Array.from({ length: 240 }, (_, i) => i * 2),
          ]),
        );
        h2.replaceChildren(clampLine);
        await clampLine.done;
        await raf();
        // Move scrub to index >= 200 (near right edge), then push 100 pts to compact store to ~128 (< 200) -> scrub = null!
        const clStage = clampLine.querySelector(".davis-vis-stage");
        if (clStage) {
          const cr = clStage.getBoundingClientRect();
          clStage.dispatchEvent(
            new PointerEvent("pointermove", {
              clientX: cr.right - 4,
              clientY: cr.top + 40,
              bubbles: true,
            }),
          );
          await raf();
          // 1-finger touch drag -> hits L867 touchPointers.has(pointerId) return
          clStage.dispatchEvent(
            new PointerEvent("pointerdown", {
              pointerId: 91,
              pointerType: "touch",
              clientX: cr.left + 40,
              clientY: cr.top + 40,
              bubbles: true,
            }),
          );
          clStage.dispatchEvent(
            new PointerEvent("pointermove", {
              pointerId: 91,
              pointerType: "touch",
              clientX: cr.left + 120,
              clientY: cr.top + 40,
              bubbles: true,
            }),
          );
          clStage.dispatchEvent(
            new PointerEvent("pointerup", { pointerId: 91, pointerType: "touch", bubbles: true }),
          );
          await raf();
        }
        clampLine.push(
          da.frame([
            Array.from({ length: 100 }, (_, i) => 240 + i),
            Array.from({ length: 100 }, (_, i) => i),
          ]),
        );
        await raf();
        clampLine.dispose();
        h2.remove();
      }

      // gov-post-paint-cutoff: ensure post-paint frameBudget branch in gov.js is hit deterministically
      {
        const govMod = await import("../src/davis/vis/gov.js");
        const prevFb = govMod.localCfg.frameBudget;
        govMod.localCfg.frameBudget = 0.2;
        const cFirst = {
          id: 980001,
          isSelf: () => true,
          tier: /** @type {const} */ ("interactive"),
          lastTouch: 99999999,
          hovered: true,
          points: () => 0,
          bytes: () => 0,
          setTier() {},
          compact: () => 0,
          measure() {},
          estMs: () => 0,
          paint() {
            const deadline = performance.now() + 1.0;
            while (performance.now() < deadline) {}
          },
        };
        const cSecond = { ...cFirst, id: 980002, hovered: false, estMs: () => 5, paint() {} };
        govMod.schedulePaint(cFirst);
        govMod.schedulePaint(cSecond);
        await raf();
        await raf();
        govMod.unschedulePaint(cSecond);
        // gov-pre-paint-cutoff: fast i=0 + heavy estMs at i=1 hits L195-196 deterministically
        govMod.localCfg.frameBudget = 50;
        const cPreFirst = { ...cFirst, id: 980003, paint() {} };
        const cPreSecond = { ...cSecond, id: 980004, estMs: () => 500, paint() {} };
        govMod.schedulePaint(cPreFirst);
        govMod.schedulePaint(cPreSecond);
        await raf();
        govMod.unschedulePaint(cPreSecond);
        await raf();
        // Fault isolation: a throwing chart paint() still re-schedules remaining dirtyQueue siblings
        let siblingPainted = false;
        const cBoom = {
          ...cFirst,
          id: 980005,
          hovered: true,
          paint() {
            throw new Error("underlay-boom");
          },
        };
        const cSurvivor = {
          ...cSecond,
          id: 980006,
          hovered: false,
          estMs: () => 0.1,
          paint() {
            siblingPainted = true;
          },
        };
        govMod.schedulePaint(cBoom);
        govMod.schedulePaint(cSurvivor);
        const { scheduler: loop } = await import("../src/op/scheduler.js");
        let caughtBoom = false;
        try {
          loop.flush();
        } catch {
          caughtBoom = true;
        }
        loop.flush();
        if (!caughtBoom || !siblingPainted) {
          throw new Error("Expected gov.js flushGlobalFrame to recover and paint sibling chart");
        }
        govMod.localCfg.frameBudget = prevFb;
      }

      // 5. Reset default budget and verify 0 leaked mounted charts or retained points
      vis.budget({
        maxTotalPoints: 10_000_000,
        maxInteractiveCharts: 12,
        maxInteractivePoints: 250_000,
        passivePoints: 2048,
        svgCeiling: 512,
        frameBudget: 8,
      });
      await wait(25);
      const endSnap = vis.inspect();
      if (endSnap.mounted !== 0 || endSnap.retainedPoints !== 0) {
        throw new Error(
          `vis (CDP) leaked state: mounted=${endSnap.mounted} retainedPoints=${endSnap.retainedPoints}`,
        );
      }
    },

    async graphCanvasAndArbitration() {
      const root = document.getElementById("root") ?? document.body;
      const raf = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
      const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
      /**
       * @param {unknown} cond
       * @param {string} msg
       */
      const must = (cond, msg) => {
        if (!cond) throw new Error(`graph assertion failed: ${msg}`);
      };

      const { graph } = await import("../src/davis/vis/graph.js");
      const { VIS_EVT } = await import("../src/davis/vis/_shared.js");

      const host = document.createElement("div");
      host.style.width = "480px";
      host.style.height = "280px";
      host.style.position = "fixed";
      host.style.top = "0";
      host.style.left = "0";
      root.append(host);

      const sampleInput = {
        nodes: [
          {
            id: "a",
            label: "Alpha",
            class: "styled",
            attrs: { "data-kind": "src", "data-hot": true, style: "color:red" },
          },
          { id: "b" },
          { id: "c" },
          { id: "d" },
        ],
        edges: [
          {
            from: "a",
            to: "b",
            label: "next",
            arrow: /** @type {const} */ ("both"),
            class: "dashed",
            attrs: { "data-rel": "next" },
          },
          { from: "b", to: "c", arrow: /** @type {const} */ ("reverse"), class: "dashed" },
          { from: "c", to: "d", arrow: /** @type {const} */ ("none") },
          { from: "a", to: "d" },
          { from: "d", to: "a", label: "loop" },
          { from: "b", to: "b", label: "retry" },
        ],
      };

      for (const badGraph of [
        () => graph(sampleInput, { direction: /** @type {any} */ ("DIAG") }),
        () => graph(sampleInput, { lodScale: Number.NaN }),
        () => graph(sampleInput, { maxDomNodes: -1 }),
        () => graph(sampleInput, { minScale: 0 }),
        () => graph(sampleInput, { minScale: 3, maxScale: 1 }),
        () => graph(sampleInput, { maxScale: Number.POSITIVE_INFINITY }),
        () => graph(sampleInput, { cullMargin: -2 }),
      ]) {
        let bgThrew = false;
        try {
          badGraph();
        } catch (e) {
          bgThrew = e instanceof RangeError;
        }
        must(bgThrew, "invalid vis.graph option throws RangeError");
      }

      const g = graph(sampleInput, {
        lodScale: 0.5,
        maxDomNodes: 10,
        minScale: 0.15,
        maxScale: 2,
      });
      g.style.width = "100%";
      g.style.height = "100%";
      host.append(g);
      await raf();
      await raf();

      must(g.data.nodes.length === 4, "g.data getter exposes layout");
      must(g.querySelector('[data-node-id="a"]')?.textContent === "Alpha", "node label renders");
      const gNodeA = g.querySelector('[data-node-id="a"]');
      must(gNodeA?.classList.contains("styled") === true, "node class applied");
      must(gNodeA?.getAttribute("data-kind") === "src", "node data attr applied");
      must(
        gNodeA?.getAttribute("style")?.includes("color:red") !== true,
        "blocked style attr not applied",
      );
      must(g.querySelectorAll('[data-davis="edge-label"]').length === 3, "edge labels render");
      must(g.inspect().lod === "dom", "starts in DOM LOD mode");
      must(g.focus("b") === true, "focus existing node returns true");
      must(g.focus("missing") === false, "focus missing node returns false");
      await raf();
      await raf();

      /** @type {string[]} */
      const selected = [];
      let hostMoves = 0;
      let hostClicks = 0;
      let hostWheels = 0;
      g.addEventListener(VIS_EVT.SELECT, (ev) => {
        selected.push(/** @type {CustomEvent<{ id: string }>} */ (ev).detail.id);
      });
      host.addEventListener("pointermove", () => {
        hostMoves += 1;
      });
      host.addEventListener("click", () => {
        hostClicks += 1;
      });
      host.addEventListener("wheel", () => {
        hostWheels += 1;
      });

      const nodeLayer = /** @type {HTMLElement | null} */ (
        g.querySelector('[data-davis="layer nodes"]')
      );
      const nodeEl = /** @type {HTMLElement | null} */ (g.querySelector('[data-davis~="node"]'));
      if (!nodeLayer || !nodeEl) throw new Error("DOM node layer and node element missing");
      const nodeId = nodeEl.getAttribute("data-node-id");

      nodeEl.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      const edgeGroups = [...g.querySelectorAll('[data-davis="layer edges"] g[data-from]')];
      must(
        (() => {
          const dim = edgeGroups.find((el) => el.getAttribute("data-dim") === "true");
          return (
            dim !== undefined &&
            edgeGroups.some((el) => !el.hasAttribute("data-dim")) &&
            getComputedStyle(dim).opacity === "0.18"
          );
        })(),
        "hover focus highlights incident edges",
      );
      nodeLayer.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      nodeLayer.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }));
      must(
        edgeGroups.every((el) => !el.hasAttribute("data-dim")),
        "pointerleave restores edge opacity",
      );

      // Rule 5: DOM tap -> vis:select once
      nodeEl.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 2, clientX: 10, clientY: 10, bubbles: true }),
      );
      nodeEl.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 2, clientX: 10, clientY: 10, bubbles: true }),
      );
      must(selected.length === 1 && selected[0] === nodeId, "DOM tap emits vis:select");

      // Rules 2 & 4: slop ignored, pan stops propagation, pointerup suppresses click
      g.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 3,
          clientX: 100,
          clientY: 100,
          bubbles: true,
        }),
      );
      g.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 99,
          clientX: 180,
          clientY: 180,
          bubbles: true,
        }),
      );
      g.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 3,
          clientX: 102,
          clientY: 102,
          bubbles: true,
        }),
      );
      const movesBeforeDrag = hostMoves;
      g.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 3,
          clientX: 150,
          clientY: 130,
          bubbles: true,
        }),
      );
      g.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 3,
          clientX: 170,
          clientY: 140,
          bubbles: true,
        }),
      );
      must(hostMoves === movesBeforeDrag, "active pan stops pointermove propagation");
      g.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 99, clientX: 170, clientY: 140, bubbles: true }),
      );
      g.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 3, clientX: 170, clientY: 140, bubbles: true }),
      );
      const clicksBefore = hostClicks;
      const supClick = new MouseEvent("click", { bubbles: true, cancelable: true });
      g.dispatchEvent(supClick);
      must(supClick.defaultPrevented && hostClicks === clicksBefore, "post-drag click suppressed");
      const freeClick = new MouseEvent("click", { bubbles: true, cancelable: true });
      g.dispatchEvent(freeClick);
      must(
        !freeClick.defaultPrevented && hostClicks === clicksBefore + 1,
        "subsequent click passes",
      );

      g.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 4, clientX: 50, clientY: 50, bubbles: true }),
      );
      g.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 4, bubbles: true }));

      // Rule 3: non-passive wheel zoom, min/max clamp & Canvas LOD repaint (same-size + resize)
      const rect = g.getBoundingClientRect();
      const wIn = new WheelEvent("wheel", {
        deltaY: -10000,
        clientX: rect.left + 120,
        clientY: rect.top + 80,
        bubbles: true,
        cancelable: true,
      });
      g.dispatchEvent(wIn);
      must(
        wIn.defaultPrevented && hostWheels === 0,
        "wheel zoom prevents default and stops bubble",
      );
      must(g.inspect().scale === 2, "wheel zoom clamps to maxScale");
      g.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -500,
          clientX: rect.left + 120,
          clientY: rect.top + 80,
          bubbles: true,
          cancelable: true,
        }),
      );
      g.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: 10000,
          clientX: rect.left + 120,
          clientY: rect.top + 80,
          bubbles: true,
          cancelable: true,
        }),
      );
      await raf();
      await raf();
      must(g.inspect().lod === "canvas", "zooming below lodScale enters Canvas LOD");
      // Second zoom tick while in Canvas LOD exercises unchanged canvas width/height path
      g.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -120,
          clientX: rect.left + 120,
          clientY: rect.top + 80,
          bubbles: true,
          cancelable: true,
        }),
      );
      await raf();
      await raf();
      document.documentElement.setAttribute("data-theme", "dark");
      await raf();
      document.documentElement.removeAttribute("data-theme");
      await raf();

      host.style.width = "520px";
      host.style.height = "300px";
      await wait(35);
      await raf();
      g.fit();
      await raf();
      await raf();
      must(g.inspect().lod === "dom", "fit() transitions back to DOM LOD");

      // Rule 5: HitGrid fallback & miss
      const snap = g.inspect();
      const nA = /** @type {import("../src/davis/da/topology.d.ts").TopologyLayout} */ (
        g.data
      ).nodes.find((n) => n.id === "a");
      if (!nA) throw new Error("node a missing");
      const r2 = g.getBoundingClientRect();
      const hitX = r2.left + snap.tx + (nA.x + nA.width * 0.5) * snap.scale;
      const hitY = r2.top + snap.ty + (nA.y + nA.height * 0.5) * snap.scale;
      const selBeforeGrid = selected.length;
      g.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 5,
          clientX: hitX,
          clientY: hitY,
          bubbles: true,
        }),
      );
      g.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 5,
          clientX: hitX,
          clientY: hitY,
          bubbles: true,
        }),
      );
      must(
        selected.length === selBeforeGrid + 1 && selected[selected.length - 1] === "a",
        "HitGrid fallback emits vis:select",
      );
      g.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 6,
          clientX: -500,
          clientY: -500,
          bubbles: true,
        }),
      );
      g.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 6,
          clientX: -500,
          clientY: -500,
          bubbles: true,
        }),
      );
      must(selected.length === selBeforeGrid + 1, "HitGrid miss emits nothing");

      // Precomputed TB TopologyLayout inheriting direction + smoothEdgePath 0/1/2/4-pt & empty bounds
      g.data = {
        direction: "TB",
        nodes: [{ id: "p0", x: 0, y: 0, width: 100, height: 40, rank: 0, order: 0, label: "P0" }],
        edges: [
          {
            id: "e0",
            from: "p0",
            to: "p0",
            backEdge: false,
            selfLoop: false,
            points: [],
            label: "empty",
          },
          { id: "e1", from: "p0", to: "p0", backEdge: false, selfLoop: false, points: [[10, 10]] },
          {
            id: "e2",
            from: "p0",
            to: "p0",
            backEdge: false,
            selfLoop: false,
            points: [
              [10, 10],
              [90, 40],
            ],
          },
          {
            id: "e4",
            from: "p0",
            to: "p0",
            backEdge: true,
            selfLoop: false,
            points: [
              [10, 10],
              [30, 30],
              [60, 10],
              [90, 40],
            ],
          },
        ],
        bounds: { width: 0, height: 0 },
        hitGrid: { query: () => null },
      };
      g.fit();
      await raf();
      await raf();

      // TB direction, maxDomNodes Canvas LOD on mount, external signal abort & double fit/dispose
      const extAc = new AbortController();
      const gTb = graph(
        {
          nodes: [{ id: "t0" }, { id: "t1" }, { id: "t2" }],
          edges: [
            { from: "t0", to: "t1" },
            { from: "t1", to: "t2" },
          ],
        },
        {
          direction: "TB",
          maxDomNodes: 2,
          signal: extAc.signal,
          nodeTemplate: () => {
            const el = document.createElement("div");
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = "act";
            el.append(btn);
            return el;
          },
          patchNode: (el, node) => {
            el.setAttribute("data-patched", node.id);
          },
        },
      );
      host.append(gTb);
      await raf();
      await raf();
      must(gTb.inspect().lod === "canvas", "maxDomNodes triggers Canvas LOD on mount");

      // Rule 1: primary button click skips pan; middle button pans from interactive control
      const gBtn = graph(
        {
          nodes: [{ id: "u0" }, { id: "u1" }],
          edges: [{ from: "u0", to: "u1" }],
        },
        {
          direction: "TB",
          nodeTemplate: () => {
            const el = document.createElement("div");
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = "btn";
            el.append(btn);
            return el;
          },
          patchNode: (el, node) => {
            el.setAttribute("data-patched", node.id);
          },
        },
      );
      host.append(gBtn);
      await raf();
      await raf();
      const patchedBtn = gBtn.querySelector("button");
      if (!patchedBtn || !gBtn.querySelector('[data-patched="u0"]')) {
        throw new Error("patchNode or button missing");
      }
      patchedBtn.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 7,
          button: 0,
          clientX: 10,
          clientY: 10,
          bubbles: true,
        }),
      );
      patchedBtn.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 7, clientX: 40, clientY: 40, bubbles: true }),
      );
      must(gBtn.inspect().tx === 0, "button primary drag does not pan");
      patchedBtn.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 8,
          button: 1,
          clientX: 10,
          clientY: 10,
          bubbles: true,
        }),
      );
      patchedBtn.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 8, clientX: 35, clientY: 25, bubbles: true }),
      );
      patchedBtn.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 8, clientX: 35, clientY: 25, bubbles: true }),
      );
      await raf();
      await raf();
      must(gBtn.inspect().tx !== 0, "middle-button drag pans from button");

      gTb.fit();
      gTb.fit();
      const noDirLayout = /** @type {import("../src/davis/da/topology.d.ts").TopologyLayout} */ ({
        nodes: [],
        edges: [],
        bounds: { width: 0, height: 0 },
        hitGrid: { query: () => null },
      });
      g.data = noDirLayout;
      gTb.data = noDirLayout;
      extAc.abort();
      gTb.dispose();
      gTb.dispose();
      gTb.fit();
      /** @type {any} */ (gBtn)[Symbol.dispose]?.();

      // DOM viewport culling, hidden SVG edges + themed Canvas LOD, and keyboard/a11y focus navigation
      const kHost = document.createElement("div");
      kHost.style.width = "360px";
      kHost.style.height = "180px";
      kHost.style.position = "fixed";
      kHost.style.top = "0";
      kHost.style.left = "0";
      kHost.style.setProperty("--vis-bg", "#111827");
      kHost.style.setProperty("--vis-surface", "#1f2937");
      kHost.style.setProperty("--vis-axis", "#94a3b8");
      kHost.style.setProperty("--vis-fg", "#f8fafc");
      kHost.style.setProperty("--vis-accent", "#f59e0b");
      const kStyle = document.createElement("style");
      kStyle.textContent =
        '[data-davis~="node"].styled{background:#1e293b;border-right:1.5px solid #38bdf8;border-top:3px solid #38bdf8;color:#f8fafc}[data-davis="edge"].dashed [data-davis="edge-line"]{stroke:#f472b6;stroke-dasharray:4px 3px}';
      kHost.append(kStyle);
      root.append(kHost);

      const gKbd = graph(
        {
          nodes: [
            { id: "a", label: "Alpha", class: "styled", attrs: { "data-kind": "src" } },
            { id: "b" },
            { id: "b2" },
            { id: "c" },
            { id: "d" },
          ],
          edges: [
            { from: "a", to: "b", label: "next", class: "dashed" },
            { from: "a", to: "b2" },
            { from: "b", to: "c" },
            { from: "b2", to: "c" },
            { from: "c", to: "d" },
            { from: "d", to: "a" },
            { from: "b", to: "b" },
          ],
        },
        {
          ariaLabel: "Pipeline",
          cullMargin: 0,
          lodScale: 0.34,
          minScale: 0.15,
          maxScale: 2,
          nodeTemplate: () => {
            const el = document.createElement("div");
            const inp = document.createElement("input");
            inp.type = "text";
            el.append(inp);
            return el;
          },
          patchNode: (el, node) => {
            el.setAttribute("data-label", node.label ?? node.id);
          },
        },
      );
      gKbd.style.width = "100%";
      gKbd.style.height = "100%";
      kHost.append(gKbd);
      await wait(35);
      await raf();
      await raf();

      must(gKbd.getAttribute("role") === "region", "graph role is region");
      must(gKbd.getAttribute("aria-label") === "Pipeline", "ariaLabel applied");
      must(gKbd.tabIndex === 0, "graph root is focusable");
      must(gKbd.inspect().culled >= 1, "off-screen nodes culled in DOM mode");
      must(gKbd.querySelector('[data-node-id="d"]') === null, "culled node d absent from DOM");

      /** @type {string[]} */
      const kSel = [];
      gKbd.addEventListener(VIS_EVT.SELECT, (ev) => {
        kSel.push(/** @type {CustomEvent<{ id: string }>} */ (ev).detail.id);
      });
      const kLive = gKbd.querySelector('[role="status"]');
      const kEdges = /** @type {SVGSVGElement | null} */ (
        gKbd.querySelector('[data-davis="layer edges"]')
      );
      if (!kLive || !kEdges) throw new Error("live region or edgeSvg missing");

      // Keyboard ignored with modifier key or inside text input
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, bubbles: true }));
      const kInput = gKbd.querySelector("input");
      if (!kInput) throw new Error("node input missing");
      kInput.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      must(gKbd.inspect().activeId === null, "keydown inside input ignored");
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      must(kSel.length === 0, "Enter without activeId does not emit");

      // Spatial keyboard navigation: Arrow*, boundary miss, Home/End, Enter/Space, Escape, 0/f
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      must(gKbd.inspect().activeId === "a", "ArrowRight picks first node");
      must((kLive.textContent ?? "").includes("Alpha, 1 in, 2 out"), "aria-live announces node");
      must(Boolean(gKbd.getAttribute("aria-activedescendant")), "aria-activedescendant set");
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
      must(gKbd.inspect().activeId === "a", "left boundary keeps active node");
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      const rank1Id = gKbd.inspect().activeId;
      must(rank1Id === "b" || rank1Id === "b2", "ArrowRight moves to rank 1");
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
      must(gKbd.inspect().activeId === "a", "ArrowLeft returns to a");
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
      await raf();
      await raf();
      must(gKbd.inspect().activeId === "d", "End jumps to last node and pans into view");
      must(
        gKbd.querySelector('[data-node-id="d"]') !== null,
        "End mounts previously culled node d",
      );
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      await raf();
      await raf();
      must(kSel[kSel.length - 1] === "d" && gKbd.inspect().selectedId === "d", "Enter selects d");
      must(
        gKbd.querySelector('[data-node-id="d"]')?.getAttribute("aria-pressed") === "true",
        "selected node has aria-pressed=true",
      );
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
      await raf();
      await raf();
      must(gKbd.inspect().activeId === "a", "Home returns to a");
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
      must(kSel[kSel.length - 1] === "a", "Space selects a");
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));

      // Fit via keyboard (0 / f) mounts all nodes
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true }));
      await raf();
      await raf();
      must(gKbd.inspect().culled === 0, "fit() mounts all nodes in viewport");
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "f", bubbles: true }));
      await raf();
      await raf();

      // Hover over active/selected node then leave keeps keyboard activeId intact
      const kNodeA = gKbd.querySelector('[data-node-id="a"]');
      if (!kNodeA) throw new Error("kNodeA missing");
      kNodeA.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      kNodeA.dispatchEvent(new PointerEvent("pointerleave", { bubbles: true }));
      must(gKbd.inspect().activeId === "a", "pointerleave preserves activeId");

      // Themed Canvas LOD hides SVG edges; test both scale < 0.2 (no arrows/labels) and ~0.4 (arrows/labels)
      const kRect = gKbd.getBoundingClientRect();
      gKbd.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: 10000,
          clientX: kRect.left + 100,
          clientY: kRect.top + 80,
          bubbles: true,
          cancelable: true,
        }),
      );
      await raf();
      await raf();
      must(gKbd.inspect().lod === "canvas", "entered Canvas LOD");
      must(getComputedStyle(kEdges).display === "none", "SVG edges hidden in Canvas LOD");
      must(kEdges.getAttribute("aria-hidden") === "true", "SVG edges aria-hidden in Canvas LOD");
      must(
        gKbd.getAttribute("aria-activedescendant") === null,
        "no activedescendant in Canvas LOD",
      );

      // Zoom up slightly inside Canvas LOD (scale >= 0.2, height*scale >= 12) to draw arrows & labels
      gKbd.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -420,
          clientX: kRect.left + 100,
          clientY: kRect.top + 80,
          bubbles: true,
          cancelable: true,
        }),
      );
      await raf();
      await raf();
      must(gKbd.inspect().lod === "canvas" && gKbd.inspect().scale >= 0.25, "mid Canvas LOD scale");

      // Pan far off-screen in Canvas LOD to hit Canvas edge/node culling branches
      gKbd.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 21, clientX: 50, clientY: 50, bubbles: true }),
      );
      gKbd.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 21,
          clientX: -2000,
          clientY: -2000,
          bubbles: true,
        }),
      );
      gKbd.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 21,
          clientX: -2000,
          clientY: -2000,
          bubbles: true,
        }),
      );
      await raf();
      await raf();
      must(gKbd.inspect().culled === 5, "all nodes culled when panned off-screen in Canvas LOD");

      // TB Canvas LOD with unthemed fallback + Escape clears active/selected state
      kHost.style.removeProperty("--vis-bg");
      kHost.style.removeProperty("--vis-surface");
      kHost.style.removeProperty("--vis-axis");
      kHost.style.removeProperty("--vis-fg");
      kHost.style.removeProperty("--vis-accent");
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      must(
        gKbd.inspect().activeId === null && gKbd.inspect().selectedId === null,
        "Escape clears activeId and selectedId",
      );
      gKbd.data = {
        direction: "TB",
        nodes: [
          { id: "t0", x: 0, y: 0, width: 100, height: 60, rank: 0, order: 0 },
          { id: "t1", x: 0, y: 120, width: 100, height: 60, rank: 1, order: 0 },
        ],
        edges: [
          {
            id: "te0",
            from: "t0",
            to: "t1",
            backEdge: false,
            selfLoop: false,
            arrow: /** @type {const} */ ("both"),
            points: [
              [50, 60],
              [50, 120],
            ],
          },
          { id: "te1", from: "t0", to: "t0", backEdge: false, selfLoop: false, points: [] },
          {
            id: "te2",
            from: "t0",
            to: "t1",
            backEdge: false,
            selfLoop: false,
            points: [
              [50, 60],
              [50, 60],
              [50, 120],
            ],
            label: "deg",
          },
        ],
        bounds: { width: 100, height: 180 },
        hitGrid: { query: () => null },
      };
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
      await raf();
      await raf();
      // Zoom back to DOM mode and verify SVG edges reappear
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true }));
      await raf();
      await raf();
      must(gKbd.inspect().lod === "dom", "returned to DOM LOD");
      must(getComputedStyle(kEdges).display !== "none", "SVG edges restored in DOM mode");
      must(kEdges.getAttribute("aria-hidden") === null, "SVG edges aria-hidden cleared");

      // Replacing data drops stale hovered/active/selected IDs; empty layout ignores ArrowRight
      const kFirst = gKbd.querySelector('[data-node-id="t0"]');
      kFirst?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      gKbd.data = noDirLayout;
      must(
        gKbd.inspect().activeId === null && gKbd.inspect().selectedId === null,
        "data replacement clears stale IDs",
      );
      gKbd.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));

      gKbd.dispose();
      kHost.remove();

      g.dispose();
      host.remove();
    },
  };
}

test("davis (unit)", async (t) => {
  await t.test("da (Node)", async (t) => {
    await t.test(
      "negative: validate() catches syntax, schema, cycle, missing refs & dead hints",
      () => {
        const badJson = da.validate('{\n  "version": 1,\n  bad\n}');
        assert.equal(badJson.ok, false);
        assert.equal(badJson.diagnostics[0].stage, "syntax");

        assert.equal(da.validate(null).ok, false);
        assert.equal(da.validate({ version: 2, nodes: null, outputs: [] }).ok, false);
        assert.equal(da.validate({ version: 1, nodes: {}, outputs: null }).ok, false);

        const dagCheck = da.validate({
          version: 1,
          nodes: {
            __proto__: { op: "source", bind: "x" },
            badOp: { op: "bogus" },
            emptySrc: { op: "source", bind: "" },
            shortMux: { op: "mux", from: ["missingUp"] },
            missingFrom: { op: "filter", from: "ghost", where: true },
            cycA: { op: "select", from: "cycB", cols: ["x"] },
            cycB: { op: "select", from: "cycA", cols: ["x"] },
            deadNode: { op: "source", bind: "unused" },
          },
          outputs: { out1: "cycA", badOut: "nope" },
        });
        assert.equal(dagCheck.ok, false);
        assert.ok(
          dagCheck.diagnostics.some((/** @type {any} */ d) => d.message.includes("Cycle detected")),
        );
        assert.ok(dagCheck.diagnostics.some((/** @type {any} */ d) => d.severity === "hint"));

        assert.throws(
          () => da(/** @type {any} */ ({ version: 2, nodes: {}, outputs: {} }), { sources: {} }),
          TypeError,
        );
      },
    );

    await t.test(
      "positive: dtypes, fixed:0..18 math, casts, conditionals, comparisons & expressions",
      async () => {
        const plan = da(
          JSON.stringify({
            version: 1,
            params: { bonus: 5, flag: true },
            nodes: {
              s: {
                op: "source",
                bind: "rows",
                schema: {
                  a: "fixed:4",
                  b: "fixed:2",
                  z0: "fixed:0",
                  f: "f64",
                  i: "i32",
                  ok: "bool",
                  tag: "dict",
                },
              },
              calc: {
                op: "assign",
                from: "s",
                cols: {
                  sumFix: ["add", "$a", "$b"],
                  subFix: ["sub", "$a", { $lit: "1.2500", dtype: "fixed:4" }],
                  mulFix: ["mul", "$a", { $lit: "-2.0000", dtype: "fixed:4" }],
                  divFix: ["div", "$a", "$b"],
                  divZeroFix: ["div", "$a", { $lit: "0", dtype: "fixed:4" }],
                  modFix: ["mod", "$a", "$b"],
                  scaleDown: ["cast", "$a", "fixed:2"],
                  scaleUp: ["cast", "$b", "fixed:4"],
                  fixToStr: ["cast", "$a", "utf8"],
                  z0Str: ["cast", "$z0", "utf8"],
                  numToFix: ["cast", "$f", "fixed:2"],
                  numToI32: ["cast", "$f", "i32"],
                  litNum: { $lit: 42, dtype: "f64" },
                  boolLit: false,
                  unaryMath: [
                    "add",
                    ["round", ["sqrt", ["abs", ["neg", "$f"]]], 2],
                    ["sub", ["exp", 0], ["log", 1]],
                  ],
                  fMath: ["mod", ["div", ["mul", ["sub", "$f", 1], 3], 2], 5],
                  cmpFix: ["and", ["gt", "$a", "$b"], ["or", ["lte", "$b", "$a"], ["not", "$ok"]]],
                  cmpEq: [
                    "and",
                    ["eq", "$tag", { $lit: "alpha", dtype: "utf8" }],
                    ["neq", "$i", 99],
                  ],
                  cmpRange: ["and", ["gte", "$f", 0], ["lt", "$f", 100]],
                  coal: ["coalesce", "$a", { $param: "bonus" }],
                  nullCheck: ["isNull", "$a"],
                  picked: ["if", { $param: "flag" }, "$f", null],
                },
              },
              sel: {
                op: "select",
                from: "calc",
                cols: [
                  "sumFix",
                  "subFix",
                  "mulFix",
                  "divFix",
                  "divZeroFix",
                  "modFix",
                  "scaleDown",
                  "scaleUp",
                  "fixToStr",
                  "z0Str",
                  "numToFix",
                  "numToI32",
                  "litNum",
                  "boolLit",
                  "unaryMath",
                  "fMath",
                  "cmpFix",
                  "cmpEq",
                  "cmpRange",
                  "coal",
                  "nullCheck",
                  "picked",
                ],
              },
            },
            outputs: { out: "sel" },
          }),
          {
            sources: {
              rows: [
                { a: "10.5000", b: "2.25", z0: "99", f: 16.4, i: 4, ok: true, tag: "alpha" },
                { a: "-4.1255", b: 1.5, z0: -7, f: Number.NaN, i: "bad", ok: 0, tag: null },
                { a: "bad-num", b: "", z0: null, f: -9, i: 2.9, ok: "true", tag: "beta" },
                { a: 3n * 10000n, b: "1e1", z0: 0, f: 0, i: 0, ok: false, tag: "alpha" },
              ],
            },
          },
        );

        const rows = await plan.collect("out");
        assert.ok(rows);
        assert.equal(rows[0].sumFix, "12.7500");
        assert.equal(rows[0].subFix, "9.2500");
        assert.equal(rows[0].mulFix, "-21.0000");
        assert.equal(rows[0].divZeroFix, null);
        assert.equal(rows[0].scaleDown, "10.50");
        assert.equal(rows[0].scaleUp, "2.2500");
        assert.equal(rows[0].fixToStr, "10.5000");
        assert.equal(rows[0].z0Str, "99");
        assert.equal(rows[0].cmpFix, true);
        assert.equal(rows[0].cmpEq, true);
        assert.equal(rows[2].nullCheck, true);
        assert.equal(rows[2].coal, "5.0000");

        const autoPlan = da(
          {
            version: 1,
            nodes: { s: { op: "source", bind: "autoRows" } },
            outputs: { out: "s" },
          },
          {
            sources: {
              autoRows: [
                { flag: true, numStr: "12.5", label: "hello" },
                { flag: false, numStr: null, label: "" },
              ],
            },
          },
        );
        const autoRows = await autoPlan.collect("out");
        assert.equal(autoRows?.[0].flag, true);
        assert.equal(autoRows?.[0].numStr, 12.5);
      },
    );

    await t.test(
      "positive: plan.all() + Response.clone(), via, fillNull, window, groupBy, sortBy, mux & concat",
      async () => {
        const resp = new Response("a,b\n1,10\n2,20\n");
        /** @param {AsyncIterable<any>} upstream */
        const pter = async function* (upstream) {
          const dec = new TextDecoder();
          let txt = "";
          for await (const chunk of upstream) txt += dec.decode(chunk, { stream: true });
          const lines = txt.trim().split("\n").slice(1);
          for (const l of lines) {
            const [a, b] = l.split(",");
            yield { k: "g1", x: Number(a), y: Number(b), fx: "1.50" };
          }
          yield [
            { k: "g2", x: 3, y: null, fx: null },
            { k: "g2", x: 4, y: 40, fx: "2.50" },
          ];
        };

        const plan = da(
          {
            version: 1,
            nodes: {
              sResp: { op: "source", bind: "httpResp" },
              parsed: {
                op: "via",
                from: "sResp",
                ext: "csv",
                schema: { k: "utf8", x: "f64", y: "f64", fx: "fixed:2" },
              },
              sCols: {
                op: "source",
                bind: "colTable",
                schema: { k: "utf8", x: "f64", y: "f64", fx: "fixed:2" },
              },
              sGen: {
                op: "source",
                bind: "syncIter",
                schema: { k: "utf8", x: "f64", y: "f64", fx: "fixed:2" },
              },
              cat: { op: "concat", from: ["parsed", "sCols"] },
              merged: { op: "mux", from: ["cat", "sGen"] },
              filledF: { op: "fillNull", from: "merged", strategy: "forward" },
              filledM: { op: "fillNull", from: "merged", strategy: "mean" },
              filledObj: { op: "fillNull", from: "merged", strategy: { y: 99, fx: "9.99" } },
              filledZ: { op: "fillNull", from: "merged", strategy: "zero" },
              clean: { op: "dropNulls", from: "filledM", cols: ["x", "y"] },
              filt: { op: "filter", from: "clean", where: ["gt", "$x", 0] },
              win: {
                op: "window",
                from: "filt",
                size: 3,
                step: 1,
                cols: {
                  wMean: ["mean", "$y"],
                  wMin: ["min", "$y"],
                  wMax: ["max", "$y"],
                  wSum: ["sum", "$y"],
                  wStd: ["std", "$y"],
                },
              },
              grpHash: {
                op: "groupBy",
                from: "win",
                keys: ["k"],
                maxGroups: 2,
                aggs: {
                  cnt: ["count", "$y"],
                  s: ["sum", "$y"],
                  m: ["mean", "$y"],
                  lo: ["min", "$y"],
                  hi: ["max", "$y"],
                  sd: ["std", "$y"],
                  p50: ["quantile", "$y", 0.5],
                  fxSum: ["sum", "$fx"],
                  fxMin: ["min", "$fx"],
                  fxMax: ["max", "$fx"],
                  fxAvg: ["mean", "$fx"],
                },
              },
              sorted: { op: "sortBy", from: "grpHash", col: "k", dir: "desc" },
              grpOrd: {
                op: "groupBy",
                from: "filt",
                keys: ["k"],
                ordered: true,
                aggs: { lo: ["min", "$y"], hi: ["max", "$y"], avg: ["mean", "$y"] },
              },
            },
            outputs: {
              board: "sorted",
              ordered: "grpOrd",
              f1: "filledF",
              f2: "filledObj",
              f3: "filledZ",
            },
          },
          {
            sources: {
              httpResp: resp,
              colTable: { k: ["g1", "g3"], x: [5, 6], y: [50, null], fx: ["3.00", null] },
              syncIter: new Set([{ k: "g4", x: 7, y: 70, fx: "4.00" }]),
            },
            exts: { csv: pter },
          },
          { batchRows: 16 },
        );

        const allOut = await plan.all();
        assert.ok(allOut && allOut.board.length >= 2);
        assert.ok(allOut.ordered.length >= 2);
        assert.ok(allOut.f1.length >= 4 && allOut.f2.length >= 4 && allOut.f3.length >= 4);
        assert.equal(allOut.f1.slice(0, 2).length, 2);
        assert.ok(allOut.board.slice(0, 2).length >= 1);
      },
    );

    await t.test(
      "positive/negative: diamond multicast, grid/cols pack, da.frame, errors & quota",
      async () => {
        const saved = /** @type {any} */ (globalThis)[QUOTA_TAG];
        delete (/** @type {any} */ (globalThis)[QUOTA_TAG]);
        assert.equal(
          da.quota({ maxTotalPoints: 10_000_000, maxDaInflightPoints: 524_288 }).max_total_points,
          10_000_000,
        );
        /** @type {any} */ (globalThis)[QUOTA_TAG] = saved;

        const standalone = da.frame(
          [
            [100, 101, 102],
            [1, 2, 3],
          ],
          { kind: "cols", precision: "f32", cols: ["t", "v"] },
        );
        assert.deepEqual(standalone.shape, [2, 3]);
        standalone.release();

        const gridStandalone = da.frame(
          [
            [1, 2],
            [3, 4],
          ],
          { kind: "grid", precision: "f64" },
        );
        assert.deepEqual(gridStandalone.shape, [2, 2]);

        const diamond = da(
          {
            version: 1,
            nodes: {
              base: { op: "source", bind: "pts", schema: { x: "f64", y: "f32" } },
              left: { op: "assign", from: "base", cols: { z: ["add", "$x", "$y"] } },
              right: { op: "assign", from: "base", cols: { z: ["sub", "$x", "$y"] } },
              joined: { op: "mux", from: ["left", "right"] },
              pCols: {
                op: "pack",
                from: "joined",
                kind: "cols",
                cols: ["x", "z"],
                precision: "f32",
              },
              pGrid: { op: "pack", from: "base", kind: "grid", cols: ["x", "y"], precision: "f64" },
            },
            outputs: { colsOut: "pCols", gridOut: "pGrid" },
          },
          {
            sources: {
              pts: Array.from({ length: 40 }, (_, i) => ({ x: i + 10, y: i * 0.5 })),
            },
          },
          { batchRows: 16 },
        );

        const emptyRowsFromFrame = await diamond.peek("gridOut", 5);
        assert.deepEqual(emptyRowsFromFrame, []);

        let totalColsPts = 0;
        for await (const frame of diamond.stream("colsOut")) {
          totalColsPts += frame.shape[1];
          frame.release();
          frame.release();
        }
        assert.equal(totalColsPts, 80);

        assert.throws(() => diamond.stream("missingOutput"), /unknown output/);
        assert.throws(
          () => da({ version: 1, nodes: {}, outputs: {} }, /** @type {any} */ (null)),
          TypeError,
        );
        assert.throws(
          () => da({ version: 1, nodes: {}, outputs: {} }, /** @type {any} */ ({})),
          TypeError,
        );
        assert.throws(() => diamond.peek("colsOut", 0), RangeError);
        assert.throws(() => diamond.collect("colsOut", { maxRows: 0 }), RangeError);
        assert.throws(() => diamond.all(["colsOut"], { maxRows: -5 }), RangeError);
        await assert.rejects(
          async () => await diamond.collect("colsOut").with({ batchRows: 0 }),
          RangeError,
        );
        await assert.rejects(
          async () => await diamond.collect("colsOut").with({ maxRamBytes: 0 }),
          RangeError,
        );
        await assert.rejects(
          async () => await diamond.collect("colsOut").with({ maxRecordBytes: Number.NaN }),
          RangeError,
        );

        const maxRowsPlan = da(
          {
            version: 1,
            nodes: {
              s: { op: "source", bind: "big" },
              srt: { op: "sortBy", from: "s", col: "v", dir: "asc" },
            },
            outputs: { raw: "s", srt: "srt" },
          },
          { sources: { big: Array.from({ length: 40 }, (_, i) => ({ v: 40 - i })) } },
          { batchRows: 16, maxRamBytes: 16 * 128 },
        );
        await assert.rejects(
          async () => await maxRowsPlan.collect("raw", { maxRows: 10 }),
          RangeError,
        );
        await assert.rejects(
          async () => await maxRowsPlan.all(["raw"], { maxRows: 10 }),
          RangeError,
        );
        await assert.rejects(async () => await maxRowsPlan.collect("srt"), RangeError);

        const badColPlan = da(
          {
            version: 1,
            nodes: {
              s: { op: "source", bind: "rows" },
              f: { op: "filter", from: "s", where: ["gt", "$missing", 1] },
            },
            outputs: { out: "f" },
          },
          { sources: { rows: [{ x: 1 }] } },
        );
        await assert.rejects(async () => await badColPlan.collect("out"), /unknown column/);

        const unboundSrc = da(
          { version: 1, nodes: { s: { op: "source", bind: "missing" } }, outputs: { out: "s" } },
          { sources: {} },
        );
        await assert.rejects(async () => await unboundSrc.collect("out"), /missing source binding/);

        const unboundPter = da(
          {
            version: 1,
            nodes: { s: { op: "source", bind: "x" }, v: { op: "via", from: "s", ext: "missing" } },
            outputs: { out: "v" },
          },
          { sources: { x: [{ a: 1 }] } },
        );
        await assert.rejects(async () => await unboundPter.collect("out"), /missing ext/);

        const ctrl = new AbortController();
        for await (const f of /** @type {any} */ (diamond.stream("colsOut"))[OPEN_TAG](
          ctrl.signal,
        )) {
          f.release();
          ctrl.abort();
          break;
        }
        assert.equal(da.quota().da_points_inflight, 0);
        assert.equal(da.quota().da_plans_active, 0);
      },
    );

    await t.test(
      "negative/edge: unsafe keys, invalid expr, .with(), limit abort, multicast & sortBy caps",
      async () => {
        const unsafeDiag = da.validate({
          version: 1,
          nodes: { constructor: { op: "source", bind: "s" } },
          outputs: { out: "constructor" },
        });
        assert.ok(
          unsafeDiag.diagnostics.some(
            (/** @type {any} */ d) => d.stage === "schema" && d.nodeId === "constructor",
          ),
        );

        assert.throws(
          () =>
            da(
              {
                version: 1,
                nodes: {
                  s: { op: "source", bind: "s", schema: { a: "f64", b: "f64" } },
                  bad: { op: "assign", from: "s", cols: { x: /** @type {any} */ ([]) } },
                },
                outputs: { out: "bad" },
              },
              { sources: { s: [{ a: 1, b: 2 }] } },
            ),
          TypeError,
        );

        const ccRows = [
          { a: "1", b: null, c: null },
          { a: "2", b: 10, c: null },
          { a: "3", b: null, c: 5 },
        ];
        const castCoalescePlan = da(
          {
            version: 1,
            nodes: {
              s: { op: "source", bind: "s", schema: { a: "utf8", b: "f64", c: "f64" } },
              x: {
                op: "assign",
                from: "s",
                cols: {
                  num: ["cast", "$a", "f64"],
                  bothNull: ["coalesce", "$b", "$c"],
                },
              },
              flt: { op: "filter", from: "x", where: ["gt", "$num", 1] },
              dn: { op: "dropNulls", from: "x", cols: ["b"] },
            },
            outputs: { flt: "flt", dn: "dn" },
          },
          { sources: { s: ccRows } },
        );
        const fltRes = await castCoalescePlan.peek("flt");
        assert.ok(fltRes);
        assert.equal(fltRes.length, 2);
        const dnRes = await castCoalescePlan.peek("dn");
        assert.ok(dnRes);
        assert.equal(dnRes.length, 1);

        const qSpec = {
          version: 1,
          nodes: {
            s: { op: "source", bind: "s", schema: { x: "f64" } },
            p: { op: "pack", from: "s", kind: "cols", cols: ["x"], precision: "f32" },
          },
          outputs: { rows: "s", packed: "p" },
        };
        async function* multiChunk() {
          yield [{ x: 1 }, { x: 2 }, { x: 3 }];
          yield [{ x: 4 }, { x: 5 }, { x: 6 }];
        }
        const limited = await da(/** @type {any} */ (qSpec), { sources: { s: multiChunk() } })
          .peek("rows")
          .with({ limit: 2, batchRows: 2 });
        assert.ok(limited && limited.length >= 2);
        const allRes = await da(/** @type {any} */ (qSpec), {
          sources: { s: [{ x: 1 }, { x: 2 }] },
        }).all();
        assert.ok(allRes);
        assert.equal(allRes.rows.length, 2);
        assert.equal(allRes.packed.length, 0);

        const ac = new AbortController();
        const rs = new ReadableStream({
          pull(ctrl) {
            ctrl.enqueue(new TextEncoder().encode("1\n"));
          },
        });
        const rsSpec = {
          version: 1,
          nodes: { s: { op: "source", bind: "s" } },
          outputs: { out: "s" },
        };
        ac.abort();
        await Promise.resolve(
          da(/** @type {any} */ (rsSpec), { sources: { s: rs } }, { signal: ac.signal }).peek(
            "out",
          ),
        ).catch(() => {});

        async function* mixedSrc() {
          yield { x: 1 };
          yield { x: 2 };
          yield { x: 3 };
          yield new Uint8Array([1, 2]);
          yield [{ x: 4 }, { x: 5 }, { x: 6 }];
        }
        const mixedOut = await da(
          /** @type {any} */ (rsSpec),
          { sources: { s: mixedSrc() } },
          { batchRows: 2 },
        ).peek("out");
        assert.ok(mixedOut && mixedOut.length >= 5);

        const fanSpec = {
          version: 1,
          nodes: {
            s: { op: "source", bind: "s", schema: { x: "f64" } },
            a: { op: "filter", from: "s", where: ["gt", "$x", 0] },
            b: { op: "filter", from: "s", where: ["gt", "$x", 0] },
          },
          outputs: { a: "a", b: "b" },
        };
        async function* failingSrc() {
          yield [{ x: 1 }];
          throw new Error("boom-multicast");
        }
        await assert.rejects(
          async () =>
            await da(/** @type {any} */ (fanSpec), { sources: { s: failingSrc() } }).all(),
          /boom-multicast/,
        );

        async function* manyBatches() {
          for (let i = 1; i <= 12; i += 1) yield [{ x: i }];
        }
        const fanOk = await da(
          /** @type {any} */ (fanSpec),
          { sources: { s: manyBatches() } },
          { batchRows: 1 },
        ).all();
        assert.ok(fanOk);
        assert.equal(fanOk.a.length, 12);

        const aggSpec = {
          version: 1,
          nodes: {
            s: { op: "source", bind: "s", schema: { k: "utf8", v: "f64" } },
            gOrd: {
              op: "groupBy",
              from: "s",
              keys: ["k"],
              ordered: true,
              aggs: { total: ["sum", "$v"] },
            },
            gMax: {
              op: "groupBy",
              from: "s",
              keys: ["k"],
              maxGroups: 2,
              aggs: { total: ["sum", "$v"] },
            },
            srt: { op: "sortBy", from: "s", col: "k", dir: "desc" },
          },
          outputs: { gOrd: "gOrd", gMax: "gMax", srt: "srt" },
        };
        const grpRows = [
          { k: "a", v: 1 },
          { k: "b", v: 2 },
          { k: "c", v: 3 },
          { k: null, v: 4 },
        ];
        const ordOut = await da(
          /** @type {any} */ (aggSpec),
          { sources: { s: grpRows } },
          { batchRows: 1 },
        ).peek("gOrd");
        assert.ok(ordOut);
        assert.equal(ordOut.length, 4);
        const maxOut = await da(/** @type {any} */ (aggSpec), { sources: { s: grpRows } }).peek(
          "gMax",
        );
        assert.ok(maxOut);
        assert.equal(maxOut.length, 4);
        const srtOut = await da(/** @type {any} */ (aggSpec), { sources: { s: grpRows } }).peek(
          "srt",
        );
        assert.ok(srtOut);
        assert.equal(srtOut[0].k, "c");

        const bigRows = Array.from({ length: 20 }, (_, i) => ({ k: String(i), v: i }));
        await assert.rejects(
          async () =>
            await da(
              /** @type {any} */ (aggSpec),
              { sources: { s: bigRows } },
              { maxRamBytes: 128 },
            ).peek("srt"),
          RangeError,
        );
      },
    );

    await t.test(
      "edge: active RS abort, batchRows flushes, multicast HWM backpressure, quota stall",
      async () => {
        const rsAc = new AbortController();
        const slowRs = new ReadableStream({
          async pull(ctrl) {
            await new Promise((r) => setTimeout(r, 30));
            ctrl.enqueue(new TextEncoder().encode("1\n"));
          },
        });
        setTimeout(() => rsAc.abort(), 5);
        await Promise.resolve(
          da(
            { version: 1, nodes: { s: { op: "source", bind: "s" } }, outputs: { out: "s" } },
            { sources: { s: slowRs } },
            { signal: rsAc.signal },
          ).collect("out"),
        ).catch(() => {});

        const N = 36;
        async function* arrFlushSrc() {
          yield Array.from({ length: N }, (_, i) => ({ x: i }));
          yield Array.from({ length: 10 }, (_, i) => ({ x: N + i }));
        }
        const shortRes = await da(
          {
            version: 1,
            nodes: { s: { op: "source", bind: "s", schema: { x: "f64" } } },
            outputs: { out: "s" },
          },
          { sources: { s: arrFlushSrc() } },
          { batchRows: 16 },
        ).peek("out", 5);
        assert.equal(shortRes, undefined);
        const fullArrRes = await da(
          {
            version: 1,
            nodes: { s: { op: "source", bind: "s", schema: { x: "f64" } } },
            outputs: { out: "s" },
          },
          { sources: { s: arrFlushSrc() } },
          { batchRows: 16 },
        ).collect("out");
        assert.equal(fullArrRes?.length, N + 10);

        async function* objFlushSrc() {
          for (let i = 0; i < N; i += 1) yield { x: i };
        }
        const objRes = await da(
          {
            version: 1,
            nodes: { s: { op: "source", bind: "s", schema: { x: "f64" } } },
            outputs: { out: "s" },
          },
          { sources: { s: objFlushSrc() } },
          { batchRows: 16 },
        ).collect("out");
        assert.ok(objRes && objRes.length === N);

        const ordRows = Array.from({ length: N }, (_, i) => ({ k: String(i), v: 1 }));
        const ordBig = await da(
          {
            version: 1,
            nodes: {
              s: { op: "source", bind: "s", schema: { k: "utf8", v: "f64" } },
              g: {
                op: "groupBy",
                from: "s",
                keys: ["k"],
                ordered: true,
                aggs: { s: ["sum", "$v"] },
              },
            },
            outputs: { g: "g" },
          },
          { sources: { s: ordRows } },
          { batchRows: 16 },
        ).collect("g");
        assert.ok(ordBig && ordBig.length === N);

        const hwmSpec = {
          version: 1,
          nodes: {
            s: { op: "source", bind: "s", schema: { x: "f64" } },
            fast: { op: "filter", from: "s", where: ["gt", "$x", -1] },
            slow: { op: "via", from: "s", ext: "slowPass", schema: { x: "f64" } },
          },
          outputs: { fast: "fast", slow: "slow" },
        };
        /** @param {AsyncIterable<any>} inp */
        async function* slowPass(inp) {
          for await (const b of inp) {
            await new Promise((r) => setTimeout(r, 2));
            yield b;
          }
        }
        async function* burstBatches() {
          for (let i = 0; i < 24; i += 1) yield [{ x: i }];
        }
        const hwmOut = await da(/** @type {any} */ (hwmSpec), {
          sources: { s: burstBatches() },
          exts: { slowPass },
        }).all();
        assert.ok(hwmOut && hwmOut.fast.length === 24 && hwmOut.slow.length === 24);

        const closeAc = new AbortController();
        async function* slowBurst() {
          for (let i = 0; i < 20; i += 1) {
            await new Promise((r) => setTimeout(r, 4));
            yield [{ x: i }];
          }
        }
        setTimeout(() => closeAc.abort(), 10);
        await Promise.resolve(
          da(
            /** @type {any} */ (hwmSpec),
            { sources: { s: slowBurst() }, exts: { slowPass } },
            { signal: closeAc.signal },
          ).all(),
        ).catch(() => {});

        da.quota({ maxDaInflightPoints: 16 });
        const packAc = new AbortController();
        const packStream = da(
          {
            version: 1,
            nodes: {
              s: { op: "source", bind: "s", schema: { x: "f64" } },
              p: { op: "pack", from: "s", kind: "cols", cols: ["x"], precision: "f32" },
            },
            outputs: { p: "p" },
          },
          { sources: { s: Array.from({ length: 48 }, (_, i) => ({ x: i })) } },
          { batchRows: 16, signal: packAc.signal },
        ).stream("p");
        const packIter = packStream[Symbol.asyncIterator]();
        try {
          const first = await packIter.next();
          assert.ok(!first.done);
          const secondP = packIter.next();
          await new Promise((r) => setTimeout(r, 12));
          first.value.release();
          const second = await secondP;
          assert.ok(!second.done);
          const thirdP = packIter.next();
          await new Promise((r) => setTimeout(r, 1));
          packAc.abort();
          await thirdP.catch(() => {});
          second.value.release();
        } finally {
          await packIter.return?.().catch(() => {});
          da.quota({ maxDaInflightPoints: 524_288 });
        }
      },
    );
    await t.test(
      "positive/negative: da.inspect(), plan.inspect(), da.geo(), AST validation, string ops, NaN & TypedArray fast-path",
      async () => {
        // 1. da.inspect() JSON-safe camelCase
        const snap = da.inspect();
        JSON.stringify(snap);
        assert.equal(snap.activePlans, 0);
        const colInferPlan = da(
          {
            version: 1,
            nodes: {
              s: { op: "source", bind: "cols" },
              srt: { op: "sortBy", from: "s", col: "f64", dir: "desc" },
            },
            outputs: { out: "srt" },
          },
          {
            sources: {
              cols: {
                f32: new Float32Array([1.5, 2.5]),
                i32: new Int32Array([10, 20]),
                bi: new BigInt64Array([1n, 2n]),
                f64: new Float64Array([3.0, 1.0]),
                flag: [null, true],
                numStr: [null, "42.5"],
                txt: ["", "ok"],
              },
            },
          },
        );
        const colRows = await colInferPlan.collect("out");
        assert.equal(colRows?.length, 2);

        const rowTypesPlan = da(
          {
            version: 1,
            nodes: {
              s: { op: "source", bind: "rows", schema: { n: "i32", b: "bool" } },
            },
            outputs: { out: "s" },
          },
          {
            sources: {
              rows: [
                { n: 7, b: "true" },
                { n: Number.NaN, b: false },
              ],
            },
          },
        );
        const typedRows = await rowTypesPlan.collect("out");
        assert.equal(typedRows?.length, 2);
        assert.equal(typeof snap.maxTotalPoints, "number");

        // 2. AST depth, unknown op, arity & unsafe key checks in da.validate()
        /** @type {any} */
        let deep = "$x";
        for (let i = 0; i < 70; i += 1) deep = ["neg", deep];
        const astBad = da.validate({
          version: 1,
          nodes: {
            s: { op: "source", bind: "s" },
            f1: { op: "filter", from: "s", where: deep },
            f2: { op: "filter", from: "s", where: ["bogusOp", "$x", 1] },
            f3: { op: "filter", from: "s", where: ["add", "$x"] },
            f4: { op: "filter", from: "s", where: ["eq", "$__proto__", 1] },
            a1: { op: "assign", from: "s", cols: { constructor: 1 } },
            s1: { op: "select", from: "s", cols: ["prototype"] },
          },
          outputs: { o1: "f1", o2: "f2", o3: "f3", o4: "f4", o5: "a1", o6: "s1" },
        });
        assert.equal(astBad.ok, false);
        assert.ok(
          astBad.diagnostics.some((/** @type {any} */ d) =>
            d.message.includes("maximum nesting depth"),
          ),
        );
        assert.ok(
          astBad.diagnostics.some((/** @type {any} */ d) =>
            d.message.includes("Unknown expression operator"),
          ),
        );
        assert.ok(
          astBad.diagnostics.some((/** @type {any} */ d) =>
            d.message.includes("expects 2..2 args"),
          ),
        );

        // 3. Symbolic aliases, string ops (has/prefix/suffix), TypedArray columnar fast-path & BigInt sortBy
        const symPlan = da(
          {
            version: 1,
            nodes: {
              s: { op: "source", bind: "tbl", schema: { x: "f64", amt: "fixed:4", msg: "utf8" } },
              a: {
                op: "assign",
                from: "s",
                cols: {
                  plus: ["+", "$x", 10],
                  hit: ["&&", ["has", "$msg", "err"], ["prefix", "$msg", "/api"]],
                  endOk: ["suffix", "$msg", "500"],
                },
              },
              srt: { op: "sortBy", from: "a", col: "amt", dir: "asc" },
            },
            outputs: { out: "srt" },
          },
          {
            sources: {
              tbl: {
                x: new Float64Array([1, Number.NaN, 3]),
                amt: new BigInt64Array([30000n, 10000n, 20000n]),
                msg: ["/api/err/500", "/health/200", "/api/err/500"],
              },
            },
          },
        );
        const symRows = await symPlan.collect("out");
        assert.ok(symRows && symRows.length === 3);
        assert.equal(symRows[0].amt, "1.0000");
        assert.equal(symRows[0].plus, null);
        assert.equal(symRows[1].hit, true);
        assert.equal(symRows[1].endOk, true);
        assert.equal(symPlan.inspect().emittedRows, 3);

        // 4. maxRecordBytes enforcement on ReadableStream
        const bigRs = new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array(64));
            c.close();
          },
        });
        await assert.rejects(
          async () =>
            await da(
              { version: 1, nodes: { s: { op: "source", bind: "r" } }, outputs: { o: "s" } },
              { sources: { r: bigRs } },
              { maxRecordBytes: 16 },
            ).collect("o"),
          RangeError,
        );

        // 5. da.geo() across all GeoJSON geometry types
        assert.throws(() => da.geo(null), TypeError);
        const fc = da.geo(
          {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: { density: 42, name: "pt" },
                geometry: { type: "Point", coordinates: [106.8, -6.2] },
              },
              {
                type: "Feature",
                properties: { density: 10, name: "mp" },
                geometry: {
                  type: "MultiPoint",
                  coordinates: [
                    [106.81, -6.21],
                    [106.82, -6.22],
                  ],
                },
              },
              {
                type: "Feature",
                properties: { density: 20, name: "ls" },
                geometry: {
                  type: "LineString",
                  coordinates: [
                    [106.8, -6.2],
                    [106.9, -6.3],
                  ],
                },
              },
              {
                type: "Feature",
                properties: { density: 30, name: "mls" },
                geometry: {
                  type: "MultiLineString",
                  coordinates: [
                    [
                      [106.8, -6.2],
                      [106.85, -6.25],
                    ],
                  ],
                },
              },
              {
                type: "Feature",
                properties: { density: 99, name: "poly" },
                geometry: {
                  type: "Polygon",
                  coordinates: [
                    [
                      [106.8, -6.2],
                      [106.9, -6.2],
                      [106.9, -6.3],
                      [106.8, -6.2],
                    ],
                  ],
                },
              },
              {
                type: "Feature",
                properties: { density: 50, name: "mpoly" },
                geometry: {
                  type: "MultiPolygon",
                  coordinates: [
                    [
                      [
                        [106.7, -6.1],
                        [106.75, -6.1],
                        [106.75, -6.15],
                        [106.7, -6.1],
                      ],
                    ],
                  ],
                },
              },
              {
                type: "Feature",
                properties: { density: 5, name: "gc" },
                geometry: {
                  type: "GeometryCollection",
                  geometries: [{ type: "Point", coordinates: [106.83, -6.23] }],
                },
              },
            ],
          },
          { prop: "density", labelProp: "name", precision: "f32" },
        );
        assert.equal(fc.kind, "geo");
        assert.equal(fc.shape[0], 5);
        assert.ok(fc.shape[1] >= 15);
        assert.equal(fc.labels?.[4], "poly");
        fc.release();
      },
    );

    await t.test(
      "positive/negative: join (inner, left, tuple on, select projection & maxRamBytes cap)",
      async () => {
        const leftRows = [
          { id: 1, name: "a", score: 10 },
          { id: 2, name: "b", score: 20 },
          { id: 3, name: "c", score: 30 },
          { id: null, name: "d", score: 40 },
        ];
        const rightRows = [
          { id: 1, rid: 1, tag: "x" },
          { id: 2, rid: 2, tag: "y" },
          { id: 2, rid: 2, tag: "y2" },
          { id: null, rid: null, tag: "skip" },
        ];

        // 1. Inner join with single key
        const innerPlan = {
          version: 1,
          nodes: {
            l: { op: "source", bind: "l" },
            r: { op: "source", bind: "r" },
            j: { op: "join", from: "l", right: "r", on: "id", how: "inner" },
          },
          outputs: { out: "j" },
        };
        const innerRes = await da(/** @type {any} */ (innerPlan), {
          sources: { l: leftRows, r: rightRows },
        }).all();
        assert.ok(innerRes);
        assert.equal(innerRes.out.length, 3);
        assert.deepEqual(
          innerRes.out.map((/** @type {any} */ r) => [r.id, r.name, r.tag]),
          [
            [1, "a", "x"],
            [2, "b", "y"],
            [2, "b", "y2"],
          ],
        );

        // 2. Left join with tuple key + select projection
        const leftPlan = {
          version: 1,
          nodes: {
            l: { op: "source", bind: "l" },
            r: { op: "source", bind: "r" },
            j: {
              op: "join",
              from: "l",
              right: "r",
              on: ["id", "rid"],
              how: "left",
              select: ["id", "name", "tag"],
            },
          },
          outputs: { out: "j" },
        };
        const leftRes = await da(/** @type {any} */ (leftPlan), {
          sources: { l: leftRows, r: rightRows },
        }).all();
        assert.ok(leftRes);
        assert.equal(leftRes.out.length, 5);
        assert.deepEqual(Object.keys(leftRes.out[0]).sort(), ["id", "name", "tag"]);
        assert.equal(leftRes.out[3].id, 3);
        assert.equal(leftRes.out[3].tag, null);
        assert.equal(leftRes.out[4].id, null);
        assert.equal(leftRes.out[4].tag, null);

        // 2b. Preserve fixed:* decimal dtypes across join (with and without select)
        const fixedJoinPlan = {
          version: 1,
          nodes: {
            l: { op: "source", bind: "l", schema: { id: "i32", amt: "fixed:2" } },
            r: { op: "source", bind: "r", schema: { id: "i32", fee: "fixed:2" } },
            jAll: { op: "join", from: "l", right: "r", on: "id" },
            jSel: { op: "join", from: "l", right: "r", on: "id", select: ["id", "amt", "fee"] },
          },
          outputs: { allCols: "jAll", selCols: "jSel" },
        };
        const fixedRes = await da(/** @type {any} */ (fixedJoinPlan), {
          sources: {
            l: [{ id: 1, amt: "12.50" }],
            r: [{ id: 1, fee: "0.75" }],
          },
        }).all();
        assert.equal(fixedRes?.allCols[0].amt, "12.50");
        assert.equal(fixedRes?.allCols[0].fee, "0.75");
        assert.deepEqual(fixedRes?.selCols[0], { id: 1, amt: "12.50", fee: "0.75" });

        // 3. maxRamBytes cap on right side (> 16 rows with tiny maxRamBytes)
        const bigRight = Array.from({ length: 20 }, (_, i) => ({ id: i, tag: `t${i}` }));
        await assert.rejects(async () => {
          await da(/** @type {any} */ (innerPlan), {
            sources: { l: leftRows, r: bigRight },
          })
            .all()
            .with({ maxRamBytes: 128 });
        }, /maxRamBytes row cap/);
      },
    );

    await t.test(
      "edge/fuzz: seeded chunk-split invariance, join/expr validation guards & zero-leak quota gate",
      async () => {
        // 1. Remaining da.validate() diagnostics: join missing upstream/invalid on/unsafe select, unsafe groupBy/window keys, invalid expr object
        const vBad = da.validate({
          version: 1,
          nodes: {
            s: { op: "source", bind: "s" },
            jBad: {
              op: "join",
              from: "missingL",
              right: "missingR",
              on: ["ok", ""],
              select: ["__proto__"],
            },
            gBad: {
              op: "groupBy",
              from: "s",
              keys: ["constructor"],
              aggs: { prototype: ["sum", "$x"] },
            },
            wBad: {
              op: "window",
              from: "s",
              size: 3,
              cols: { __proto__: ["min", "$x"] },
            },
            fBadObj: { op: "filter", from: "s", where: /** @type {any} */ ({ bogus: 1 }) },
            fBadTuple: { op: "filter", from: "s", where: /** @type {any} */ ([123, 1]) },
            catShort: { op: "concat", from: ["s"] },
          },
          outputs: { a: "jBad", b: "gBad", c: "wBad", d: "fBadObj", e: "fBadTuple", f: "catShort" },
        });
        assert.equal(vBad.ok, false);
        assert.ok(vBad.diagnostics.length >= 7);

        // 2. Direct Feature & raw Geometry inputs to da.geo() + empty da.frame([]) + f64 da.geo()
        const singleFeat = da.geo(
          {
            type: "Feature",
            properties: { v: "bad-num", label: "solo" },
            geometry: { type: "Point", coordinates: [106.8, -6.2] },
          },
          { prop: "v", labelProp: "label", precision: "f64" },
        );
        assert.equal(singleFeat.data instanceof Float64Array, true);
        const rawGeom = da.geo({ type: "Point", coordinates: [100, 1] });
        assert.equal(rawGeom.shape[1], 1);
        const emptyFrame = da.frame([]);
        assert.deepEqual(emptyFrame.shape, [0, 0]);
        assert.throws(() => da.frame(/** @type {any} */ (null)), TypeError);
        assert.throws(() => da.frame(/** @type {any} */ ([null])), TypeError);
        assert.throws(() => da.frame([[1, 2], [3]]), RangeError);
        assert.throws(() => da.frame([[1]], { kind: /** @type {any} */ ("bogus") }), TypeError);
        assert.throws(() => da.frame([[1]], { precision: /** @type {any} */ ("f16") }), TypeError);
        assert.throws(
          () =>
            da.geo(
              { type: "Point", coordinates: [0, 0] },
              { precision: /** @type {any} */ ("f16") },
            ),
          TypeError,
        );

        // 3. Columnar invalid fixed/i32/bool masks + string/fixed null expression branches + empty sortBy
        const maskPlan = da(
          {
            version: 1,
            nodes: {
              s: {
                op: "source",
                bind: "cols",
                schema: { fx: "fixed:2", iv: "i32", bv: "bool", sv: "utf8" },
              },
              a: {
                op: "assign",
                from: "s",
                cols: {
                  strLit: /** @type {any} */ ("const-tag"),
                  nullFixedCast: ["cast", "$fx", "fixed:4"],
                  badFixedCast: ["cast", "$sv", "fixed:2"],
                  hasNull: ["has", "$sv", "ok"],
                  ifPick: ["if", "$bv", "$fx", { $lit: "1.25", dtype: "fixed:2" }],
                  fixModZero: ["mod", "$fx", { $lit: "0.00", dtype: "fixed:2" }],
                },
              },
            },
            outputs: { out: "a" },
          },
          {
            sources: {
              cols: {
                fx: ["10.50", "not-a-decimal", null],
                iv: [4, "not-an-int", null],
                bv: [1, "1", 0],
                sv: ["ok-1", "bad", null],
              },
            },
          },
        );
        const maskRows = await maskPlan.collect("out");
        assert.equal(maskRows?.length, 3);
        assert.equal(maskRows?.[0].strLit, "const-tag");
        assert.equal(maskRows?.[1].nullFixedCast, null);
        assert.equal(maskRows?.[1].badFixedCast, null);
        assert.equal(maskRows?.[2].hasNull, false);
        assert.equal(maskRows?.[2].ifPick, "1.25");
        assert.equal(maskRows?.[0].fixModZero, "0.00");

        const emptySort = await da(
          {
            version: 1,
            nodes: {
              s: { op: "source", bind: "e", schema: { x: "f64" } },
              srt: { op: "sortBy", from: "s", col: "x" },
            },
            outputs: { out: "srt" },
          },
          { sources: { e: [] } },
        ).collect("out");
        assert.deepEqual(emptySort, []);

        // 4. Seeded chunk-split differential fuzz: batchRows=16 vs batchRows=1024 must produce identical results
        let seed = 0x51f15eed;
        const nextRand = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed / 0x1_0000_0000;
        };
        const keys = ["jkt", "sin", "sjc", "fra"];
        const seededRows = Array.from({ length: 320 }, (_, idx) => ({
          seq: idx,
          region: keys[idx % keys.length],
          amt: nextRand() < 0.08 ? null : (nextRand() * 500 - 50).toFixed(4),
          lat: nextRand() < 0.06 ? Number.NaN : Number((5 + nextRand() * 95).toFixed(2)),
        }));
        const dimRows = [
          { region: "jkt", tier: "apac", fee: "0.0150" },
          { region: "sin", tier: "apac", fee: "0.0125" },
          { region: "sjc", tier: "amer", fee: "0.0200" },
        ];
        const diffSpec = {
          version: 1,
          nodes: {
            tx: {
              op: "source",
              bind: "tx",
              schema: { seq: "i32", region: "utf8", amt: "fixed:4", lat: "f64" },
            },
            dim: {
              op: "source",
              bind: "dim",
              schema: { region: "utf8", tier: "utf8", fee: "fixed:4" },
            },
            clean: { op: "dropNulls", from: "tx", cols: ["amt", "lat"] },
            joined: { op: "join", from: "clean", right: "dim", on: "region", how: "left" },
            enriched: {
              op: "assign",
              from: "joined",
              cols: {
                net: [
                  "sub",
                  "$amt",
                  ["coalesce", ["mul", "$amt", "$fee"], { $lit: "0.0000", dtype: "fixed:4" }],
                ],
              },
            },
            win: {
              op: "window",
              from: "enriched",
              size: 8,
              step: 2,
              cols: { loLat: ["min", "$lat"], hiLat: ["max", "$lat"], avgLat: ["mean", "$lat"] },
            },
            grp: {
              op: "groupBy",
              from: "enriched",
              keys: ["region"],
              aggs: {
                cnt: ["count", "$net"],
                totalNet: ["sum", "$net"],
                minNet: ["min", "$net"],
                maxNet: ["max", "$net"],
              },
            },
            sortedGrp: { op: "sortBy", from: "grp", col: "region", dir: "asc" },
          },
          outputs: { win: "win", grp: "sortedGrp" },
        };

        const smallChunks = await da(
          /** @type {any} */ (diffSpec),
          { sources: { tx: seededRows, dim: dimRows } },
          { batchRows: 16 },
        ).all();
        const largeChunks = await da(
          /** @type {any} */ (diffSpec),
          { sources: { tx: seededRows, dim: dimRows } },
          { batchRows: 1024 },
        ).all();
        assert.deepEqual(smallChunks, largeChunks);

        // 4b. Cover remaining da.js, da-expr.js & da-ops.js branches and async yield functions
        // - plan.stream() yielding raw DaBatch (non-pack output, da.js 242-243)
        // - ReadableStream string chunks (da-ops.js 146)
        // - >4ms slice yield callbacks in columnar & array ingestSource (da-ops.js 179-181, 192-194)
        // - createMulticast highWaterMark pause/resume & all-closed early exit (da-ops.js 272-281)
        // - cast/coalesce/if null-mask branches on fixed:* & float columns (da-expr.js 519-593)
        const strRs = new ReadableStream({
          start(c) {
            c.enqueue("a,b\n1,2\n");
            c.close();
          },
        });
        const strChunks = [];
        const rawStreamPlan = da(
          { version: 1, nodes: { s: { op: "source", bind: "r" } }, outputs: { raw: "s" } },
          { sources: { r: strRs } },
        );
        for await (const ch of rawStreamPlan.stream("raw")) strChunks.push(ch);
        assert.equal(strChunks.length, 1);

        // Trigger >4ms macrotask yield in both columnar table and row-array ingestSource
        const slowCol = new Float64Array(40);
        Object.defineProperty(slowCol, "subarray", {
          value(/** @type {number} */ s, /** @type {number} */ e) {
            const end = performance.now() + 4.5;
            while (performance.now() < end) {}
            return Float64Array.prototype.subarray.call(this, s, e);
          },
        });
        const slowArr = new Proxy(
          Array.from({ length: 40 }, (_, i) => ({ x: i })),
          {
            get(target, prop, recv) {
              if (prop === "slice") {
                const end = performance.now() + 4.5;
                while (performance.now() < end) {}
              }
              return Reflect.get(target, prop, recv);
            },
          },
        );
        for (const srcVal of [{ x: slowCol }, slowArr]) {
          const batchPlan = da(
            { version: 1, nodes: { s: { op: "source", bind: "s" } }, outputs: { out: "s" } },
            { sources: { s: srcVal } },
            { batchRows: 16 },
          );
          let rowsSeen = 0;
          for await (const b of /** @type {any} */ (batchPlan.stream("out"))) {
            rowsSeen += b.rows;
          }
          assert.equal(rowsSeen, 40);
        }

        // Direct createMulticast highWaterMark stall & all-subscribers-closed upstream.return()
        const { createMulticast } = await import("../src/davis/da/_streams.js");
        let upstreamReturned = 0;
        const [subFast, subSlow] = createMulticast(
          async function* () {
            try {
              for (let i = 0; i < 12; i += 1) yield i;
            } finally {
              upstreamReturned += 1;
            }
          },
          2,
          2,
        );
        const itFast = subFast[Symbol.asyncIterator]();
        const itSlow = subSlow[Symbol.asyncIterator]();
        // Fast consumer drains 4 items while slow consumer does not pull -> hits queue.length >= highWaterMark (2)
        const drainedFast = [];
        const fastTask = (async () => {
          for (let i = 0; i < 4; i += 1) {
            const step = await itFast.next();
            drainedFast.push(step.value);
          }
        })();
        await new Promise((r) => setTimeout(r, 10));
        for (let i = 0; i < 4; i += 1) await itSlow.next();
        await fastTask;
        assert.equal(drainedFast.length, 4);
        await itFast.return?.();
        await itSlow.return?.();
        assert.equal(upstreamReturned, 1);

        // Close all subscribers while upstream.next() is in flight -> pump() hits active.length === 0 (da-ops.js L272-275)
        let hwmReturned = 0;
        const [hmA, hmB] = createMulticast(
          async function* () {
            try {
              yield 0;
              await new Promise((r) => setTimeout(r, 12));
              yield 1;
              yield 2;
            } finally {
              hwmReturned += 1;
            }
          },
          2,
          2,
        );
        const hmItA = hmA[Symbol.asyncIterator]();
        const hmItB = hmB[Symbol.asyncIterator]();
        await Promise.all([hmItA.next(), hmItB.next()]);
        await Promise.all([hmItA.return?.(), hmItB.return?.()]);
        await new Promise((r) => setTimeout(r, 25));
        assert.equal(hwmReturned, 1);

        // Fixed/float null-mask branches in cast, coalesce, if & comparisons
        const exprNullPlan = da(
          {
            version: 1,
            nodes: {
              s: {
                op: "source",
                bind: "rows",
                schema: { fx1: "fixed:2", fx2: "fixed:2", flt: "f64", cond: "bool" },
              },
              a: {
                op: "assign",
                from: "s",
                cols: {
                  nullFixToF64: ["cast", "$fx1", "f64"],
                  nullF64ToI32: ["cast", "$flt", "i32"],
                  coalBothFixNull: ["coalesce", "$fx1", "$fx2"],
                  ifNullFix: ["if", "$cond", "$fx1", "$fx2"],
                  ifNullFlt: ["if", "$cond", "$flt", "$flt"],
                  cmpNull: ["eq", "$fx1", "$fx2"],
                },
              },
            },
            outputs: { out: "a" },
          },
          {
            sources: {
              rows: [
                { fx1: null, fx2: null, flt: Number.NaN, cond: true },
                { fx1: null, fx2: "3.50", flt: 4.2, cond: false },
              ],
            },
          },
        );
        const exprNullRows = await exprNullPlan.collect("out");
        assert.equal(exprNullRows?.[0].nullFixToF64, null);
        assert.equal(exprNullRows?.[0].nullF64ToI32, null);
        assert.equal(exprNullRows?.[0].coalBothFixNull, null);
        assert.equal(exprNullRows?.[0].ifNullFix, null);
        assert.equal(exprNullRows?.[0].ifNullFlt, null);
        assert.equal(exprNullRows?.[0].cmpNull, false);

        // 4c. Batch 1 precision branch closure for da-col.js, da-expr.js & da-ops.js
        const { toFixedBigInt, rowsToBatch } = await import("../src/davis/da/col.js");
        const { evalExpr } = await import("../src/davis/da/expr.js");
        assert.equal(toFixedBigInt(null, 2), null);
        assert.equal(toFixedBigInt("1.235", 2), 124n);
        assert.equal(rowsToBatch([], { x: "f64" }).rows, 0);

        const tinyBatch = rowsToBatch([{ x: 1 }], { x: "f64" });
        assert.throws(() => evalExpr(/** @type {any} */ ({ bad: 1 }), tinyBatch, {}), TypeError);
        assert.throws(
          () => evalExpr(/** @type {any} */ (["notAnOp", "$x"]), tinyBatch, {}),
          TypeError,
        );

        // da-ops.js L135: ReadableStream whose cancel() rejects on abort
        const rejAc = new AbortController();
        const rejRs = new ReadableStream({
          async pull(c) {
            await new Promise((r) => setTimeout(r, 30));
            c.enqueue(new Uint8Array([1]));
          },
          cancel() {
            return Promise.reject(new Error("cancel-fail"));
          },
        });
        setTimeout(() => rejAc.abort(), 5);
        await Promise.resolve(
          da(
            { version: 1, nodes: { s: { op: "source", bind: "r" } }, outputs: { o: "s" } },
            { sources: { r: rejRs } },
            { signal: rejAc.signal },
          ).collect("o"),
        ).catch(() => {});

        // da-ops.js: dropNulls default cols, all-null window & groupBy, sortBy with 2+ nulls, pack default precision
        const nullAggPlan = da(
          {
            version: 1,
            nodes: {
              s: { op: "source", bind: "rows", schema: { k: "utf8", v: "f64", fx: "fixed:2" } },
              dn: { op: "dropNulls", from: "s" },
              win: {
                op: "window",
                from: "s",
                size: 2,
                cols: {
                  wMean: ["mean", "$v"],
                  wMin: ["min", "$v"],
                  wMax: ["max", "$v"],
                  wSum: ["sum", "$v"],
                  wStd: ["std", "$v"],
                },
              },
              grp: {
                op: "groupBy",
                from: "s",
                keys: ["k"],
                aggs: {
                  lo: ["min", "$v"],
                  hi: ["max", "$v"],
                  avg: ["mean", "$v"],
                  q50: ["quantile", "$v", 0.5],
                  fxLo: ["min", "$fx"],
                  fxHi: ["max", "$fx"],
                },
              },
              srt: { op: "sortBy", from: "s", col: "v", dir: "asc" },
              srtDesc: { op: "sortBy", from: "s", col: "v", dir: "desc" },
              pk: { op: "pack", from: "s", cols: ["v"] },
            },
            outputs: { dn: "dn", win: "win", grp: "grp", srt: "srt", srtDesc: "srtDesc", pk: "pk" },
          },
          {
            sources: {
              rows: [
                { k: "nulls", v: null, fx: null },
                { k: "nulls", v: null, fx: null },
                { k: "one", v: 5, fx: "1.00" },
              ],
            },
          },
        );
        const nullAggRes = await nullAggPlan.all(["dn", "win", "grp", "srt", "srtDesc"]);
        assert.equal(nullAggRes?.dn.length, 1);
        assert.equal(nullAggRes?.grp.length, 2);
        assert.equal(nullAggRes?.srt.length, 3);
        for await (const f of nullAggPlan.stream("pk")) f.release();

        const abArr = new AbortController();
        abArr.abort();
        await Promise.resolve(
          da(
            { version: 1, nodes: { s: { op: "source", bind: "a" } }, outputs: { o: "s" } },
            { sources: { a: [{ x: 1 }, { x: 2 }] } },
            { signal: abArr.signal },
          ).collect("o"),
        ).catch(() => {});

        // da-ops.js >95%: null source (L125), body-less Response (L128), non-byte RS chunk (L147),
        // empty columnar {} (L172), and mid-stream columnar/array abort (L175, L189)
        for (const emptySrc of [null, new Response(null), {}]) {
          const out = await da(
            { version: 1, nodes: { s: { op: "source", bind: "e" } }, outputs: { o: "s" } },
            { sources: { e: emptySrc } },
          ).collect("o");
          assert.deepEqual(out, []);
        }
        const objRs = new ReadableStream({
          start(c) {
            c.enqueue({ x: 7 });
            c.close();
          },
        });
        const objRsChunks = [];
        for await (const ch of da(
          { version: 1, nodes: { s: { op: "source", bind: "r" } }, outputs: { o: "s" } },
          { sources: { r: objRs } },
        ).stream("o")) {
          objRsChunks.push(ch);
        }
        assert.equal(objRsChunks.length, 1);

        for (const bigSrc of [
          { x: new Float64Array(32) },
          Array.from({ length: 32 }, (_, i) => ({ x: i })),
        ]) {
          const midAc = new AbortController();
          const st = da(
            { version: 1, nodes: { s: { op: "source", bind: "b" } }, outputs: { o: "s" } },
            { sources: { b: bigSrc } },
            { batchRows: 8, signal: midAc.signal },
          ).stream("o");
          for await (const _ of st) {
            midAc.abort();
          }
        }

        // 5. Strict zero-leak atomic ledger invariant across all da (Node) tests
        const finalSnap = da.inspect();
        assert.equal(finalSnap.activePlans, 0, "Leaked activePlans in QUOTA_TAG");
        assert.equal(finalSnap.inflightChunks, 0, "Leaked inflightChunks in QUOTA_TAG");
        assert.equal(finalSnap.inflightPoints, 0, "Leaked inflightPoints in QUOTA_TAG");
      },
    );
    await t.test(
      "positive/edge: da/{ring,align,decimate,topology} & vis/cursor sync + mobile thumb clearance",
      () => {
        const r = ring(4, ["t", "rps"], { timeUnit: "ns" });
        const base = 1_700_000_000_000_000_000n;
        r.push(base, "10.5");
        r.push(base + 500_000n, 20);
        r.push(base + 200_000n, 999);
        r.push(base + 1_000_000n, 30);
        r.gap(base + 1_500_000n);
        assert.equal(r.health, "gap");
        r.push(base + 2_000_000n, 40);
        assert.equal(r.length, 4);
        assert.equal(r.health, "live");

        const rf = r.toFrame();
        assert.deepEqual(rf.shape, [2, 4]);
        const x0 = rf.origins ? rf.origins[0] + rf.data[0] : rf.data[0];
        const x3 = rf.origins ? rf.origins[0] + rf.data[3] : rf.data[3];
        assert.ok(Math.abs(x3 - x0 - 1.5) < 1e-3);
        assert.ok(Number.isNaN(rf.data[4 + 2]));
        r.stale(base + 2_500_000n);
        assert.equal(r.health, "stale");
        r.clear();
        assert.equal(r.length, 0);

        const s1 = { name: "a", t: [1000, 3000], y: [10, 30] };
        const s2 = { name: "b", t: [2000, 3000], y: [200, 300] };
        const fNan = align([s1, s2], { fill: "nan", timeUnit: "ms" });
        assert.deepEqual(fNan.shape, [3, 3]);
        assert.deepEqual(fNan.cols, ["t", "a", "b"]);
        assert.ok(Number.isNaN(fNan.data[3 + 1]));
        assert.ok(Number.isNaN(fNan.data[6 + 0]));
        const fPrev = align([s1, s2], { fill: "prev", timeUnit: "ms" });
        const aAt2000 = (fPrev.origins?.[1] ?? 0) + fPrev.data[3 + 1];
        assert.equal(aAt2000, 10);

        const N = 4000;
        const xs = new Float64Array(N);
        const ys = new Float64Array(N);
        for (let i = 0; i < N; i += 1) {
          xs[i] = i;
          ys[i] = Math.sin(i * 0.05);
        }
        ys[1234] = 9999;
        ys[2500] = -8888;
        ys[3000] = Number.NaN;
        const dec = decimate(xs, ys, 100);
        assert.ok(dec.length <= 400);
        let hasPeak = false;
        let hasTrough = false;
        let hasGap = false;
        for (let i = 0; i < dec.length; i += 1) {
          if (dec.y[i] === 9999) hasPeak = true;
          if (dec.y[i] === -8888) hasTrough = true;
          if (Number.isNaN(dec.y[i])) hasGap = true;
        }
        assert.equal(hasPeak && hasTrough && hasGap, true);

        const layout = topology({
          nodes: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "island" }],
          edges: [
            { from: "a", to: "b" },
            { from: "b", to: "c" },
            { from: "c", to: "a" },
            { from: "b", to: "b" },
          ],
        });
        assert.equal(layout.nodes.length, 4);
        assert.ok(layout.edges.some((e) => e.backEdge));
        assert.ok(layout.edges.some((e) => e.selfLoop));
        const n0 = layout.nodes[0];
        assert.equal(layout.hitGrid.query(n0.x + 10, n0.y + 10)?.id, n0.id);
        assert.equal(layout.hitGrid.query(-500, -500), null);

        const bus = cursor("mobile", { offsetPx: 12, touchOffsetPx: 52, touchHeadroomPx: 64 });
        /** @type {Array<number | null>} */
        const seenA = [];
        /** @type {Array<number | null>} */
        const seenB = [];
        const ac = new AbortController();
        const unsubA = bus.subscribe((st) => seenA.push(st.x));
        bus.subscribe((st) => seenB.push(st.x), { signal: ac.signal });
        bus.move({ x: 1000, pointerType: "touch", sourceId: "c1" });
        ac.abort();
        bus.clear("c1");
        assert.deepEqual(seenA, [1000, null]);
        assert.deepEqual(seenB, [1000]);
        unsubA();

        const bounds = { width: 390, height: 240 };
        const touchPos = bus.place({
          x: 200,
          y: 180,
          width: 90,
          height: 26,
          bounds,
          pointerType: "touch",
        });
        assert.equal(touchPos.y, 180 - 52 - 26);
        assert.equal(touchPos.placement, "top");
        const topTouch = bus.place({
          x: 50,
          y: 24,
          width: 90,
          height: 26,
          bounds,
          pointerType: "touch",
        });
        assert.equal(topTouch.y, 4);
        assert.equal(topTouch.placement, "right");

        const xh = /** @type {any} */ ({ hidden: true, style: { transform: "" } });
        const tt = /** @type {any} */ ({ hidden: true, style: { transform: "" } });
        assert.ok(
          bus.render(xh, tt, {
            xPx: 150.4,
            yPx: 160,
            tooltipWidth: 80,
            tooltipHeight: 24,
            bounds,
            pointerType: "touch",
          }),
        );
        assert.equal(xh.style.transform, "translate3d(150px, 0, 0)");
        assert.equal(bus.render(xh, tt, { xPx: null }), null);
        assert.equal(xh.hidden && tt.hidden, true);
      },
    );

    await t.test(
      "positive/edge: topology multi-rank dummies, ports, TB direction, guards & hitGrid cell miss",
      () => {
        assert.throws(
          () => topology({ nodes: [], edges: [] }, { direction: /** @type {any} */ ("DIAG") }),
          TypeError,
        );
        const empty = topology(/** @type {any} */ ({}));
        assert.deepEqual(empty.nodes, []);
        assert.deepEqual(empty.edges, []);
        assert.deepEqual(empty.bounds, { width: 0, height: 0 });
        assert.equal(empty.hitGrid.query(0, 0), null);
        assert.deepEqual(topology(/** @type {any} */ (null)).nodes, []);
        const edgeIn = topology(
          {
            nodes: [
              { id: "x", width: 0, height: -5 },
              { id: "y", width: 80, height: 40 },
              { id: "z", width: 100, height: 40 },
            ],
            edges: [
              { from: "ghost", to: "x" },
              { from: "x", to: "y" },
            ],
          },
          { nodeWidth: 100, nodeHeight: 40, rankGap: 0, nodeGap: 28 },
        );
        assert.equal(edgeIn.hitGrid.query(10, 20)?.id, "x");
        assert.equal(edgeIn.hitGrid.query(10, 50), null);
        assert.equal(edgeIn.hitGrid.query(190, 20), null);

        const lr = topology(
          {
            nodes: [
              {
                id: "a",
                width: 120,
                height: 48,
                label: "Start",
                class: "styled",
                attrs: { "data-kind": "start" },
              },
              { id: "a" },
              /** @type {any} */ (null),
              /** @type {any} */ ({ id: 42 }),
              { id: "b" },
              { id: "b2", height: 40 },
              { id: "c" },
              { id: "d" },
              { id: "island" },
            ],
            edges: [
              /** @type {any} */ (null),
              { from: "a", to: "ghost" },
              {
                id: "a-b",
                from: "a",
                to: "b",
                label: "next",
                arrow: "both",
                class: "dashed",
                attrs: { "data-kind": "flow" },
              },
              { from: "a", to: "b2" },
              { from: "a", to: "d" },
              { from: "b", to: "c" },
              { from: "b2", to: "c" },
              { from: "c", to: "d" },
              { from: "d", to: "a", label: "loop" },
              { from: "b", to: "b", label: "retry" },
            ],
          },
          { nodeWidth: 100, nodeHeight: 40, rankGap: 0, nodeGap: 0 },
        );
        assert.equal(lr.nodes.length, 6);
        const longLr = lr.edges.find((e) => e.from === "a" && e.to === "d");
        assert.ok(longLr && longLr.points.length === 4);
        assert.ok(lr.edges.some((e) => e.id === "a-b"));
        assert.ok(lr.edges.some((e) => e.backEdge && e.from === "d" && e.to === "a"));
        assert.ok(lr.edges.some((e) => e.selfLoop && e.from === "b"));

        const na = lr.nodes.find((n) => n.id === "a");
        assert.ok(na);
        assert.equal(lr.direction, "LR");
        assert.equal(na.label, "Start");
        assert.equal(lr.edges.find((e) => e.id === "a-b")?.label, "next");
        assert.equal(lr.edges.find((e) => e.backEdge)?.points.length, 6);
        for (const n of lr.nodes) {
          assert.ok(
            n.x >= 0 &&
              n.y >= 0 &&
              n.x + n.width <= lr.bounds.width &&
              n.y + n.height <= lr.bounds.height,
          );
        }
        for (const e of lr.edges) {
          for (const [px, py] of e.points) {
            assert.ok(px >= 0 && py >= 0 && px <= lr.bounds.width && py <= lr.bounds.height);
          }
        }
        assert.equal(lr.hitGrid.query(10, na.y - 10), null);
        assert.equal(lr.hitGrid.query(na.x + 10, na.y + 10)?.id, "a");

        const tb = topology(
          {
            nodes: [
              { id: "r0", width: 80, height: 32 },
              { id: "r1" },
              { id: "r1b" },
              { id: "r2" },
              { id: "r3" },
            ],
            edges: [
              { from: "r0", to: "r1" },
              { from: "r0", to: "r1b" },
              { from: "r0", to: "r3" },
              { from: "r1", to: "r2" },
              { from: "r1b", to: "r2" },
              { from: "r2", to: "r3" },
              { from: "r3", to: "r0" },
              { from: "r1", to: "r1" },
            ],
          },
          { direction: "TB", nodeWidth: -10, nodeHeight: 0, rankGap: -5, nodeGap: -1 },
        );
        assert.equal(tb.nodes.length, 5);
        const longTb = tb.edges.find((e) => e.from === "r0" && e.to === "r3");
        assert.ok(longTb && longTb.points.length === 4);
        assert.equal(tb.direction, "TB");
        const tbR0 = tb.nodes.find((n) => n.id === "r0");
        const tbR3 = tb.nodes.find((n) => n.id === "r3");
        const tbBack = tb.edges.find((e) => e.backEdge);
        assert.ok(tbR0 && tbR3 && tbBack && tbBack.points.length === 6);
        assert.ok(tbBack.points[2][0] < Math.min(tbR0.x, tbR3.x));
        assert.equal(tbBack.points[2][0], tbBack.points[3][0]);
        for (const e of tb.edges) {
          for (const [px, py] of e.points) {
            assert.ok(px >= 0 && py >= 0 && px <= tb.bounds.width && py <= tb.bounds.height);
          }
        }
        assert.ok(tb.bounds.height > tb.bounds.width * 0.5);
      },
    );
  });

  await t.test("vis (CDP)", async (t) => {
    const pages = {
      "/__vis_cov.html": '<!doctype html><meta charset="utf-8"><div id="root"></div>',
      "/__cdp/vis.mjs": cdpModule(visBrowserUnit, {
        "/src/davis/da/da.js": ["da"],
        "/src/davis/vis/vis.js": ["vis"],
        "/src/lmnop.js": ["lmn"],
      }),
    };

    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/__vis_cov.html", {
        coverageInclude: /^\/src\/davis\/vis\/[^_/][^/]*\.js$/,
      });

      await runCdpUnits(t, tab, "/__cdp/vis.mjs", [
        [
          "positive: SVG chart suite, pointer/wheel/keyboard scrub & minimap",
          "svgSuiteAndInteractions",
        ],
        [
          "positive: Canvas chart suite, windowed pan/zoom, scrub & grid",
          "canvasSuiteAndInteractions",
        ],
        [
          "negative/edge: store growth/compaction, governor LRU/demotion, bad inputs & abort",
          "storeGovernorAndInputEdgeCases",
        ],
        [
          "positive: multi-series vis.line 7-col scratch, bounds & theme repaint",
          "multiSeriesLineAndTheme",
        ],
        [
          "positive/negative: vis.geo(), underlay adoption, viewport/set/reset & vis.inspect()",
          "geoUnderlayAndInspect",
        ],
        [
          "positive/edge: H/M/L & N-line tooltips, formatX, 1 vs 2-finger touch, LIVE pill & tile underlay",
          "tooltipsAxesStreamingAndTileUnderlay",
        ],
        [
          "edge/leak: off-screen hibernation, geo 360-wrap pan/zoom, Canvas part scrub, self-LRU & 0-leak gate",
          "hibernationGeoInteractCanvasPartAndLeakGate",
        ],
        [
          "positive/edge: vis/graph hybrid SVG/Canvas LOD, HitGrid & 5-rule event arbitration",
          "graphCanvasAndArbitration",
        ],
      ]);

      const cov = await tab.closeTab();
      /** @type {ReadonlyArray<[string, number, number?]>} */
      const expected = [
        ["src/davis/vis/geo.js", 97],
        ["src/davis/vis/gov.js", 90],
        ["src/davis/vis/store.js", 95],
        ["src/davis/vis/line.js", 92],
        ["src/davis/vis/area.js", 92],
        ["src/davis/vis/candle.js", 92],
        ["src/davis/vis/bar.js", 95],
        ["src/davis/vis/xy.js", 92],
        ["src/davis/vis/part.js", 96],
        ["src/davis/vis/vis.js", 95],
        ["src/davis/vis/graph.js", 92],
      ];
      for (const [file, minBranch, minLine = 100] of expected) {
        const st = cov[file];
        assert.ok(st, `Missing CDP coverage for ${file}`);
        assert.ok(
          st.linePct >= minLine && st.funcPct >= 100 && st.branchPct >= minBranch,
          `${file} below target gate (${minLine}% lines, 100% funcs, ${minBranch}% branches): lines=${st.linePct.toFixed(2)}% funcs=${st.funcPct.toFixed(2)}% branches=${st.branchPct.toFixed(2)}%`,
        );
      }
    });
  });
});

/**
 * @param {{
 *   da: typeof import("../src/davis/da/da.js").da,
 *   spark: typeof import("../src/davis/vis/spark.js").spark,
 *   line: typeof import("../src/davis/vis/line.js").line,
 *   area: typeof import("../src/davis/vis/area.js").area,
 *   bar: typeof import("../src/davis/vis/bar.js").bar,
 *   candle: typeof import("../src/davis/vis/candle.js").candle,
 * }} deps
 */
function visLeafStandaloneUnit({ da, spark, line, area, bar, candle }) {
  return {
    async visLeafStandaloneUnit() {
      const raf = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
      const root = document.getElementById("root");
      if (!root) throw new Error("Missing #root");
      const host = document.createElement("div");
      host.style.cssText = "display:grid;grid-template-columns:repeat(4,180px);gap:6px;";
      root.append(host);

      const nSmall = 24;
      const xs = Array.from({ length: nSmall }, (_, i) => i);
      const ys = xs.map((i) => 10 + (i % 7) * 5);
      const lo = ys.map((v) => v - 3);
      const hi = ys.map((v) => v + 4);
      const ohlc = [
        xs,
        xs.map((i) => 90 + (i % 5)),
        xs.map((i) => 95 + (i % 5)),
        xs.map((i) => 100 + (i % 5)),
        xs.map((i) => 105 + (i % 5)),
        xs.map((i) => 110 + (i % 5)),
      ];

      const nBig = 5000;
      const bxs = Array.from({ length: nBig }, (_, i) => i);
      const bys = bxs.map((i) => (i * 17) % 100);
      const bohlc = [
        bxs,
        bxs.map((i) => 90 + (i % 5)),
        bxs.map((i) => 95 + (i % 5)),
        bxs.map((i) => 100 + (i % 5)),
        bxs.map((i) => 105 + (i % 5)),
        bxs.map((i) => 110 + (i % 5)),
      ];

      const charts = /** @type {Array<{ name: string, el: any, expectCanvas?: boolean }>} */ ([
        { name: "spark", el: spark(da.frame([xs, ys]), { chrome: false, interactive: false }) },
        { name: "line", el: line(da.frame([xs, ys]), { label: "leaf-line" }) },
        { name: "area", el: area(da.frame([xs, lo, hi]), { label: "leaf-area" }) },
        { name: "bar-svg", el: bar(da.frame([ys]), { label: "leaf-bar" }) },
        { name: "candle-svg", el: candle(da.frame(ohlc), { label: "leaf-candle" }) },
        {
          name: "bar-cvs",
          el: bar(da.frame([bys]), { label: "leaf-bar-cvs" }),
          expectCanvas: true,
        },
        {
          name: "candle-cvs",
          el: candle(da.frame(bohlc), { label: "leaf-candle-cvs" }),
          expectCanvas: true,
        },
      ]);

      try {
        for (const c of charts) {
          c.el.style.cssText = "width:180px;height:110px;display:block;";
          host.append(c.el);
        }
        for (const c of charts) {
          if (c.el.done) await c.el.done;
        }
        for (let f = 0; f < 30; f += 1) {
          await raf();
          const ready = charts.every((c) => {
            const scope = c.el.shadowRoot ?? c.el;
            return Boolean(scope.querySelector(c.expectCanvas ? "canvas" : "svg, canvas"));
          });
          if (ready) break;
        }

        for (const c of charts) {
          const scope = c.el.shadowRoot ?? c.el;
          const surf = scope.querySelector(c.expectCanvas ? "canvas" : "svg, canvas");
          if (!surf) {
            throw new Error(`Standalone ${c.name} failed to mount surface`);
          }
          if (c.name === "bar-svg") {
            const r = surf.getBoundingClientRect();
            surf.dispatchEvent(
              new PointerEvent("pointermove", {
                clientX: r.left + r.width * 0.5,
                clientY: r.top + r.height * 0.5,
                bubbles: true,
              }),
            );
          }
        }
        await raf();
        await raf();

        const leaked = performance
          .getEntriesByType("resource")
          .map((e) => e.name)
          .filter((u) => /\/src\/davis\/vis\/(vis|part|geo)\.js(\?|$)/.test(u));
        if (leaked.length > 0) {
          throw new Error(
            `Standalone leaf mounts fetched forbidden module(s): ${leaked.join(", ")}`,
          );
        }
      } finally {
        for (const c of charts) c.el.dispose?.();
        host.remove();
      }
    },
  };
}

test("davis/vis standalone leaf mounts operate without loading vis.js, part.js, or geo.js", async (t) => {
  const pages = {
    "/__vis_leaf.html": '<!doctype html><meta charset="utf-8"><div id="root"></div>',
    "/__cdp/vis-leaf.mjs": cdpModule(visLeafStandaloneUnit, {
      "/src/davis/da/da.js": ["da"],
      "/src/davis/vis/spark.js": ["spark"],
      "/src/davis/vis/line.js": ["line"],
      "/src/davis/vis/area.js": ["area"],
      "/src/davis/vis/bar.js": ["bar"],
      "/src/davis/vis/candle.js": ["candle"],
    }),
  };
  await withBrowser(pages, async ({ openTab }) => {
    const tab = await openTab("/__vis_leaf.html", { coverage: false });
    await runCdpUnits(t, tab, "/__cdp/vis-leaf.mjs", [
      [
        "standalone leaf mounts render SVG/Canvas and hit-test without barrel",
        "visLeafStandaloneUnit",
      ],
    ]);
    await tab.closeTab();
  });
});
