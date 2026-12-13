// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import { da, OPEN_TAG, QUOTA_TAG } from "../davis/src/da.js";
import { cdpModule, runCdpUnits, withBrowser } from "./_lib.test.mjs";

/**
 * @param {{
 *   da: typeof import("../davis/src/da.js").da,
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
      frameBudgetMs: 1000,
    });
    const sync = vis.syncCursor();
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
        frameBudgetMs: 16,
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
          sampleMs: 25,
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
        frameBudgetMs: 0.0001,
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
      const xyUrl = "/davis/src/vis-xy.js";
      const { buildXySvg, paintXyCanvas } = /** @type {any} */ (await import(xyUrl));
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
        multi.destroy();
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
      threeSeries.destroy();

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
      tightArea.destroy();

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
      streamLine.destroy();

      chart.destroy();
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
      fmtSvgChart.destroy();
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
      fmtCvsChart.destroy();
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
      area3.destroy();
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
      oneCandle.destroy();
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
      liveCandles.destroy();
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
      line3.destroy();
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
      line7.destroy();
      line7.remove();

      /** @type {string} */
      const xyModUrl = "/davis/src/vis-xy.js";
      const { buildXySvg } = /** @type {any} */ (await import(xyModUrl));
      buildXySvg({
        mode: "candle",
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
      touchWin.destroy();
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
        batchStreamChart?.destroy();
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

      /** @type {any} */
      let syncAbortChart = null;
      const syncIterable = {
        *[Symbol.iterator]() {
          yield mkTrackedFrame(0);
          syncAbortChart?.destroy();
          yield mkTrackedFrame(2);
        },
      };
      syncAbortChart = vis.line(syncIterable);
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
        geoMap.destroy();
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
        vis.geo(da.geo({ type: "Point", coordinates: [0, 0] }), /** @type {any} */ ({}));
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
      emptyVis.destroy();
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
      nanGeoVis.destroy();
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
      gridScrubVis.destroy();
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
      bigTickVis.destroy();
      bigTickVis.remove();

      // Direct vis-store, vis-part pie miss, vis-gov badge/LRU/deferral/metrics & ON_INSPECT coverage
      const { niceAxis, createChartStore } = await import("../davis/src/vis-store.js");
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
      constStreamVis.destroy();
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
      pieScrub.destroy();
      pieScrub.remove();

      // vis-gov.js: telemetry.badge(), LRU victim tie-break (318), frameBudgetMs deferral (207-208), stream metrics
      const badgeEl = vis.telemetry.badge("hud");
      if (badgeEl?.textContent !== "hud") throw new Error("Expected telemetry badge");
      const prevBudget = vis.budget();
      vis.budget({ maxInteractiveCharts: 2, frameBudgetMs: 0.0001 });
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
        frameBudgetMs: prevBudget.frameBudgetMs,
      });
      lruA.destroy();
      lruB.destroy();
      lruC.destroy();
      lruA.remove();
      lruB.remove();
      lruC.remove();

      const { arcPath } = await import("../davis/src/vis-part.js");
      const { fmtNum, fmtTick } = await import("../davis/src/vis-store.js");
      const { SELF_TAG } = await import("../davis/src/vis-gov.js");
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
      divGrid.destroy();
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
      q1.destroy();
      q2.destroy();

      vis.budget({ frameBudgetMs: 0.05, maxInteractiveCharts: 0 });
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
      d1.destroy();
      d2.destroy();
      d1.remove();
      d2.remove();
      vis.budget(b0);

      const wac = new AbortController();
      const wst = vis.stream({ sampleMs: 16, heartbeatMs: 5000, signal: wac.signal });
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
      zv.destroy();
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
          ak.destroy();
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
      itVis.destroy();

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
        const mst = vis.stream({ metric, sampleMs: 16, signal: mac.signal });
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
        stVis.destroy();
        stVis.remove();
      }

      // 6. vis.inspect() & vis.stream()
      const gSnap = vis.inspect();
      JSON.stringify(gSnap);
      if (gSnap.mounted < 2) throw new Error("Expected >= 2 mounted visuals");

      const ac = new AbortController();
      const st = vis.stream(
        /** @type {any} */ ({ sampleMs: 10, heartbeatMs: 15, signal: ac.signal }),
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
      lineVis.viewport({ domainX: [10, 20] });
      await raf();
      lineVis.viewport({ domainX: null });
      await raf();
      lineVis.destroy();
      lineVis.remove();

      // 7. Post-destroy guards
      gVis.destroy();
      gVis.push(geoFrame);
      gVis.set(geoFrame);
      gVis.reset();
      ptVis.destroy();
      host.remove();
      ptVis.remove();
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
        assert.ok(dagCheck.diagnostics.some((d) => d.message.includes("Cycle detected")));
        assert.ok(dagCheck.diagnostics.some((d) => d.severity === "hint"));

        assert.throws(() => da({ version: 2, nodes: {}, outputs: {} }, { sources: {} }), TypeError);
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
          unsafeDiag.diagnostics.some((d) => d.stage === "schema" && d.nodeId === "constructor"),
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
        const limited = await da(qSpec, { sources: { s: multiChunk() } })
          .peek("rows")
          .with({ limit: 2, batchRows: 2 });
        assert.ok(limited && limited.length >= 2);
        const allRes = await da(qSpec, { sources: { s: [{ x: 1 }, { x: 2 }] } }).all();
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
          da(rsSpec, { sources: { s: rs } }, { signal: ac.signal }).peek("out"),
        ).catch(() => {});

        async function* mixedSrc() {
          yield { x: 1 };
          yield { x: 2 };
          yield { x: 3 };
          yield new Uint8Array([1, 2]);
          yield [{ x: 4 }, { x: 5 }, { x: 6 }];
        }
        const mixedOut = await da(rsSpec, { sources: { s: mixedSrc() } }, { batchRows: 2 }).peek(
          "out",
        );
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
          async () => await da(fanSpec, { sources: { s: failingSrc() } }).all(),
          /boom-multicast/,
        );

        async function* manyBatches() {
          for (let i = 1; i <= 12; i += 1) yield [{ x: i }];
        }
        const fanOk = await da(fanSpec, { sources: { s: manyBatches() } }, { batchRows: 1 }).all();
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
        const ordOut = await da(aggSpec, { sources: { s: grpRows } }, { batchRows: 1 }).peek(
          "gOrd",
        );
        assert.ok(ordOut);
        assert.equal(ordOut.length, 4);
        const maxOut = await da(aggSpec, { sources: { s: grpRows } }).peek("gMax");
        assert.ok(maxOut);
        assert.equal(maxOut.length, 4);
        const srtOut = await da(aggSpec, { sources: { s: grpRows } }).peek("srt");
        assert.ok(srtOut);
        assert.equal(srtOut[0].k, "c");

        const bigRows = Array.from({ length: 20 }, (_, i) => ({ k: String(i), v: i }));
        await assert.rejects(
          async () =>
            await da(aggSpec, { sources: { s: bigRows } }, { maxRamBytes: 128 }).peek("srt"),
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

        const N = 20;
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
        const hwmOut = await da(hwmSpec, {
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
            hwmSpec,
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
        assert.ok(astBad.diagnostics.some((d) => d.message.includes("maximum nesting depth")));
        assert.ok(
          astBad.diagnostics.some((d) => d.message.includes("Unknown expression operator")),
        );
        assert.ok(astBad.diagnostics.some((d) => d.message.includes("expects 2..2 args")));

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
        const innerRes = await da(innerPlan, { sources: { l: leftRows, r: rightRows } }).all();
        assert.ok(innerRes);
        assert.equal(innerRes.out.length, 3);
        assert.deepEqual(
          innerRes.out.map((r) => [r.id, r.name, r.tag]),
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
        const leftRes = await da(leftPlan, { sources: { l: leftRows, r: rightRows } }).all();
        assert.ok(leftRes);
        assert.equal(leftRes.out.length, 5);
        assert.deepEqual(Object.keys(leftRes.out[0]).sort(), ["id", "name", "tag"]);
        assert.equal(leftRes.out[3].id, 3);
        assert.equal(leftRes.out[3].tag, null);
        assert.equal(leftRes.out[4].id, null);
        assert.equal(leftRes.out[4].tag, null);

        // 3. maxRamBytes cap on right side (> 16 rows with tiny maxRamBytes)
        const bigRight = Array.from({ length: 20 }, (_, i) => ({ id: i, tag: `t${i}` }));
        await assert.rejects(async () => {
          await da(innerPlan, {
            sources: { l: leftRows, r: bigRight },
          })
            .all()
            .with({ maxRamBytes: 128 });
        }, /maxRamBytes row cap/);
      },
    );
  });

  await t.test("vis (CDP)", async (t) => {
    const pages = {
      "/__vis_cov.html": '<!doctype html><meta charset="utf-8"><div id="root"></div>',
      "/__cdp/vis.mjs": cdpModule(visBrowserUnit, {
        "/davis/src/da.js": ["da"],
        "/davis/src/vis.js": ["vis"],
        "/src/lmnop.js": ["lmn"],
      }),
    };

    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/__vis_cov.html", {
        coverageInclude: /^\/davis\/src\/vis.*\.js$/,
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
      ]);

      const cov = await tab.closeTab();
      const expected = [
        "davis/src/vis-geo.js",
        "davis/src/vis-gov.js",
        "davis/src/vis-store.js",
        "davis/src/vis-xy.js",
        "davis/src/vis-part.js",
        "davis/src/vis.js",
      ];
      for (const file of expected) {
        assert.ok(cov[file], `Missing CDP coverage for ${file}`);
        assert.ok(
          cov[file].linePct >= 95,
          `Expected >=95% line coverage for ${file}, got ${cov[file].linePct.toFixed(1)}%`,
        );
      }
    });
  });
});
