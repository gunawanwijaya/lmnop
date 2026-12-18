// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import urlExt from "../extensions/layar/url.js";
import { ar } from "../src/layar/ar/ar.js";
import {
  decodeSplitTree,
  encodeSplitTree,
  hydrateSnapshot,
  isValidCssSize,
  serializeSnapshot,
  validateSnapshot,
} from "../src/layar/ar/snapshot.js";
import { findJunctions, snap, solve1d, solveJunction } from "../src/layar/ar/solver.js";
import { op } from "../src/op/op.js";
import { arHarness, cdpModule, runCdpUnits, sleep, withBrowser } from "./_lib.mjs";

/**
 * @param {typeof import("../src/layar/layar.js") & {
 *   lmn: typeof import("../src/lmn/lmn.js").lmn,
 *   pane: typeof import("../src/layar/lay/pane.js").pane,
 *   sash: typeof import("../src/layar/lay/split.js").sash,
 *   split: typeof import("../src/layar/lay/split.js").split,
 * }} deps
 */
function layBrowserUnit({ ar, lay, lmn, pane, sash, split }) {
  /**
   * @param {unknown} a
   * @param {unknown} b
   * @param {string} [msg]
   */
  const assertEq = (a, b, msg = "") => {
    if (!Object.is(a, b)) {
      throw new Error(`Assertion failed (${msg}): ${String(a)} !== ${String(b)}`);
    }
  };
  /** @param {number} ms */
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const makeMount = () => {
    const box = document.createElement("div");
    document.body.append(box);
    return box;
  };

  return {
    async guardsAndValidation() {
      const pEl1 = pane(
        { id: "p1", size: 200, min: 100, collapsible: true, collapsed: false },
        "a",
      );
      const pEl2 = pane({ collapsible: true, collapsed: true }, "a", "b");
      const pEl3 = pane();
      const spRow = split({}, pEl1, pEl2);
      const spCol = split({ dir: "col" }, pEl3);
      const spEmpty = split();
      const shCol = sash("col", { valueNow: 40, controls: "p1", label: "Col" });
      const shRow = sash("row");
      assertEq(spRow.getAttribute("data-layar"), "split row", "split row token");
      assertEq(spCol.getAttribute("data-layar"), "split col", "split col token");
      assertEq(spEmpty.childNodes.length, 0, "empty split");
      assertEq(shCol.getAttribute("aria-orientation"), "vertical", "vertical sash");
      assertEq(shRow.getAttribute("aria-orientation"), "horizontal", "horizontal sash");
      let threwEmpty = false;
      try {
        lay([]);
      } catch (e) {
        threwEmpty = e instanceof TypeError;
      }
      assertEq(threwEmpty, true, "empty sources throws TypeError");

      let threwBadSrc = false;
      try {
        lay(/** @type {any} */ (null));
      } catch (e) {
        threwBadSrc = e instanceof TypeError;
      }
      assertEq(threwBadSrc, true, "non-object source throws TypeError");

      const emptyStage = lay({ views: {}, panes: {} });
      assertEq(emptyStage.view, "", "empty views starts with empty view");
      assertEq(emptyStage.inspect().counts.mounted, 0, "0 panes mounted");

      let threwRefresh = false;
      try {
        // @ts-expect-error testing runtime 1+ guard
        await emptyStage.refresh();
      } catch (e) {
        threwRefresh = e instanceof TypeError;
      }
      assertEq(threwRefresh, true, "empty refresh() throws TypeError");

      let threwKillEmpty = false;
      try {
        emptyStage.kill("x", "   ");
      } catch (e) {
        threwKillEmpty = e instanceof TypeError;
      }
      assertEq(threwKillEmpty, true, "blank kill reason throws TypeError");

      let threwKillNull = false;
      try {
        emptyStage.kill("x", /** @type {any} */ (null));
      } catch (e) {
        threwKillNull = e instanceof TypeError;
      }
      assertEq(threwKillNull, true, "non-string/Error kill reason throws TypeError");

      for (const badLay of [
        () => lay({ views: { a: {} }, panes: {} }, {}, { view: "missingView" }),
        () => {
          emptyStage.view = "missingView";
        },
        () =>
          lay({
            views: { v: { a: {}, b: { split: /** @type {any} */ ("diag") } } },
            panes: { a: {}, b: {} },
          }),
        () =>
          lay({
            views: { v: { a: {}, b: { split: "right", ratio: 1.5 } } },
            panes: { a: {}, b: {} },
          }),
        () =>
          lay({
            views: { v: { a: {}, b: { split: "right", min: -5 } } },
            panes: { a: {}, b: {} },
          }),
      ]) {
        let badLayThrew = false;
        try {
          badLay();
        } catch (e) {
          badLayThrew = e instanceof Error;
        }
        assertEq(badLayThrew, true, "invalid lay view/split config throws");
      }

      emptyStage.dispose();
      // morph after destroy is a safe no-op
      emptyStage.morph({ views: { a: {} }, panes: {} });
      assertEq(emptyStage.inspect().counts.mounted, 0);
    },

    async lifecycleMorphKillInspectAndCssView() {
      const box = makeMount();
      const loadExt = (/** @type {string} */ name) =>
        import(`/extensions/layar/${name}.js`).then((m) => m.default);
      const [heartbeatPill, chartLine, urlExt] = await Promise.all([
        loadExt("heartbeat-pill"),
        loadExt("chart-line"),
        loadExt("url"),
      ]);

      const preAborted = new AbortController();
      preAborted.abort();
      const deadStage = lay(
        { views: { v: { a: {} } }, panes: { a: { mount: () => lmn("b") } } },
        {},
        { signal: preAborted.signal },
      );
      assertEq(deadStage.querySelectorAll("[data-pane]").length, 0, "pre-aborted mounts 0 panes");

      const extCtrl = new AbortController();
      let scopeHookRuns = 0;
      let ghostRefreshes = 0;
      let computedVal = "";
      let cleanupRan = false;

      const subSpec = {
        views: { v: { sub: { index: 0 } } },
        panes: {
          sub: {
            mount: (/** @type {any} */ { bind, computed, scope }) => {
              const label = computed(() => `sub:${scope.window}`);
              return lmn("em", {
                do: (/** @type {{ el: Element }} */ { el }) =>
                  bind(
                    () => label(),
                    (/** @type {unknown} */ txt) => {
                      el.textContent = String(txt);
                    },
                  ),
              });
            },
          },
        },
      };

      const baseSpec = {
        views: {
          viewOps: {
            pill: { index: 0, showTick: true },
            chart: { index: 1, compact: false, showThreshold: true },
            ghost: { index: 2 },
            nested: { index: 3 },
          },
          viewKiosk: {
            chart: { compact: true, showThreshold: false },
          },
        },
        panes: {
          pill: {
            mount: heartbeatPill,
            state: { service: "01-sla", up: true, rps: 42.5 },
          },
          chart: {
            mount: chartLine,
            state: {
              title: "Breach p90",
              threshold: 0.12,
              points: [
                { x: 1, y: 0.08 },
                { x: 2, y: 0.14 },
              ],
            },
          },
          ghost: { state: { ok: 0 } },
          nested: { mount: subSpec },
        },
      };

      const overlaySpec = JSON.parse(
        '{"views":{"__proto__":{},"viewOps":{"pill":{"index":0,"showTick":true}}},"panes":{"__proto__":{},"pill":{"state":{"rps":50}}}}',
      );

      const app = lay(
        [baseSpec, overlaySpec],
        {
          $scope: [
            urlExt("/", { service: "01-sla", window: "15m" }),
            ({ bind, computed, scope }) => {
              const tag = computed(() => `${scope.service}@${scope.window}`);
              bind(() => {
                computedVal = tag();
                scopeHookRuns += 1;
              });
            },
          ],
          pill: [
            (
              /** @type {import("../src/layar/layar.d.ts").PaneContext} */ {
                bind,
                computed,
                scope,
              },
            ) => {
              const subAc = new AbortController();
              const c = computed(() => scope.window, { signal: subAc.signal });
              bind(
                () => c(),
                () => {},
                { signal: subAc.signal },
              );
              bind(
                () => {
                  void scope.service;
                },
                { signal: subAc.signal },
              );
              subAc.abort();
            },
          ],
          ghost: ar(() => {
            ghostRefreshes += 1;
            return { ok: ghostRefreshes };
          }),
          chart: ar(() => ({
            points: [
              { x: 1, y: 0.05 },
              { x: 2, y: 0.11 },
              { x: 3, y: 0.16 },
            ],
          })),
        },
        {
          view: "viewOps",
          scope: { service: "01-sla", window: "15m" },
          signal: extCtrl.signal,
        },
      );

      box.replaceChildren(app);
      await wait(20);

      // Synchronous mount verification
      assertEq(app.view, "viewOps");
      assertEq(app.querySelectorAll(":scope > [data-pane]").length, 4);
      assertEq(computedVal, "01-sla@15m");
      assertEq(app.querySelector("lay-ar em")?.textContent, "sub:15m");

      // SVG gradient IDs stay unique across stages
      const twinApp = lay(baseSpec);
      box.append(twinApp);
      const gradIds = [...box.querySelectorAll("linearGradient")].map((g) => g.id);
      assertEq(
        new Set(gradIds).size === gradIds.length && gradIds.length >= 2,
        true,
        "unique SVG gradient IDs",
      );
      twinApp.dispose();
      twinApp.remove();

      // Explicit refresh(id, ...ids)
      const beforeGhost = ghostRefreshes;
      await app.refresh("ghost", "unknownPane");
      await app.refresh("ghost", "chart");
      assertEq(ghostRefreshes - beforeGhost >= 2, true, "refresh triggered ghost");

      // One-shot inspect() checks stage + ar engine telemetry + SVG SMIL animation count
      const symInspect = Symbol.for("lmnop.inspect");
      const paneTarget = app.querySelector("[data-lay-pane]") ?? app.firstElementChild ?? app;
      const v1 = document.createElement("da-vis");
      Object.defineProperty(v1, symInspect, { value: () => ({ mode: "geo" }) });
      const v2 = document.createElement("da-vis");
      Object.defineProperty(v2, symInspect, { value: () => ({ mode: "line" }) });
      const customEl = document.createElement("x-hud");
      Object.defineProperty(customEl, symInspect, { value: () => ({ fps: 60 }) });
      paneTarget.append(v1, v2, customEl);
      const snap1 = app.inspect();
      const multiVisInspect = snap1.panes.some(
        (row) => Boolean(row.engines.vis) && Boolean(row.engines["vis#1"]),
      );
      v1.remove();
      v2.remove();
      customEl.remove();
      assertEq(snap1.view, "viewOps");
      assertEq(multiVisInspect, true, "multi da-vis & custom host inspectors collected");
      assertEq(snap1.counts.mounted, 4);
      assertEq(snap1.observers.resize, true);
      const ghostRow = snap1.panes.find((p) => p.id === "ghost");
      assertEq(Boolean(ghostRow?.engines.ar), true, "ar engine registered in inspect()");
      const chartRow = snap1.panes.find((p) => p.id === "chart");
      assertEq((chartRow?.animations.total ?? 0) >= 1, true, "chart SVG SMIL detected");

      // Reactive inspect({ every, maxTicks, signal })
      const zeroSnap = app.inspect({ maxTicks: 0 });
      assertEq(zeroSnap.counts.mounted, 4);

      const reactAc = new AbortController();
      const defaultSnap = app.inspect({});
      assertEq(defaultSnap.counts.mounted, 4);
      const reactSnap = app.inspect({ every: 15, maxTicks: 2, signal: reactAc.signal });
      await wait(45);
      assertEq(reactSnap.view, "viewOps");
      reactAc.abort();

      // Unknown view is ignored; scope updates propagate to nested stage
      {
        let unknownThrew = false;
        try {
          app.view = "unknownView";
        } catch (e) {
          unknownThrew = e instanceof RangeError;
        }
        assertEq(unknownThrew, true, "unknown view setter throws RangeError");
      }
      app.scope.window = "1h";
      await wait(15);
      assertEq(app.querySelector("lay-ar em")?.textContent, "sub:1h");

      // View morph preserves surviving chart pane & updates compact flag
      app.view = "viewKiosk";
      await wait(15);
      assertEq(app.querySelectorAll(":scope > [data-pane]").length, 1);
      assertEq(
        /** @type {HTMLElement | null} */ (app.querySelector("figure.lay-chart"))?.dataset.compact,
        "true",
      );

      // CSS --lay-view ResizeObserver morph back to viewOps
      const dynStyle = /** @type {HTMLElement} */ (document.getElementById("dyn"));
      dynStyle.textContent =
        "lay-ar.css-morph { display: block; --lay-view: viewOps; width: 600px; }";
      app.classList.add("css-morph");
      app.style.width = "620px";
      await wait(40);
      assertEq(app.view, "viewOps");

      // stage.kill(paneId, reason) with string & Error
      app.kill("ghost", "operator-halt");
      app.kill("ghost", "duplicate-ignored");
      app.kill("nonexistent", new Error(""));
      const afterKill = app.inspect();
      assertEq(afterKill.counts.killed, 1);
      const killedGhost = afterKill.panes.find((p) => p.id === "ghost");
      assertEq(killedGhost?.phase, "killed");
      assertEq(killedGhost?.killReason, "operator-halt");
      assertEq(
        /** @type {HTMLElement | null} */ (app.querySelector('[data-pane="ghost"]'))?.dataset.phase,
        "killed",
      );

      // stage.morph(nextSpec) replaces mount, revives killed pane, runs cleanup fn, and disconnects RO on 1 view
      const morphCleanup = () => () => {
        cleanupRan = true;
      };
      app.morph({
        views: {
          viewOps: {
            chart: { index: 0, compact: false },
            ghost: { index: 1 },
            imperative: { index: 2 },
          },
        },
        panes: {
          chart: baseSpec.panes.chart,
          ghost: { mount: morphCleanup },
          imperative: {
            mount: ({ host }) => {
              host.textContent = "imperative";
            },
          },
        },
      });
      assertEq(app.inspect().observers.resize, false, "RO disconnected on single-view morph");
      assertEq(app.inspect().counts.killed, 0, "morph revived killed pane");
      assertEq(app.querySelector('[data-pane="imperative"]')?.textContent, "imperative");

      // Morphing to empty views clears all panes & runs cleanup fn
      app.morph({ views: {}, panes: {} });
      assertEq(cleanupRan, true, "cleanup callback ran on morph removal");
      assertEq(app.querySelectorAll(":scope > [data-pane]").length, 0);
      assertEq(app.view, "");

      // Reparent-safe disconnectedCallback vs genuine removal
      const reparentApp = lay(subSpec);
      const wrap = document.createElement("div");
      box.append(reparentApp, wrap);
      wrap.append(reparentApp);
      await wait(10);
      assertEq(reparentApp.querySelectorAll(":scope > [data-pane]").length, 1);
      wrap.remove();
      await wait(20);
      assertEq(reparentApp.inspect().counts.mounted, 0);

      // External signal abort tears down stage
      const app2 = lay(subSpec, {}, { signal: extCtrl.signal });
      box.append(app2);
      extCtrl.abort();
      assertEq(app2.inspect().counts.mounted, 0);
      assertEq(scopeHookRuns >= 2, true);
      box.remove();
    },

    async viewportHibernationAndAnimationPause() {
      const box = makeMount();
      const spacer = document.createElement("div");
      spacer.style.height = "3000px";
      box.append(spacer);

      /** @type {boolean[]} */
      const visHistory = [];
      let ticks = 0;

      const stage = lay(
        {
          views: { main: { off: { index: 0 } } },
          panes: {
            off: {
              mount: (ctx) => {
                const { bind } = ctx;
                const animBox = lmn("div", { class: "anim-box" }, "pulse");
                animBox.animate([{ opacity: 0.4 }, { opacity: 1 }], {
                  duration: 1000,
                  iterations: Number.POSITIVE_INFINITY,
                });
                const svg = lmn("svg", { width: 20, height: 20 }, [
                  lmn("circle", { cx: 10, cy: 10, r: 4 }, [
                    lmn("animate", {
                      attributeName: "r",
                      values: "3;6;3",
                      dur: "1s",
                      repeatCount: "indefinite",
                    }),
                  ]),
                ]);
                bind(() => {
                  visHistory.push(ctx.visible);
                });
                return lmn("div", null, [animBox, svg]);
              },
            },
          },
        },
        {
          off: ar(
            () => {
              ticks += 1;
              return { n: ticks };
            },
            { every: 25 },
          ),
        },
      );

      // Put stage 3000px below fold so IntersectionObserver reports isIntersecting=false
      box.append(stage);
      await wait(80);
      const hiddenSnap = stage.inspect();
      assertEq(hiddenSnap.counts.hibernated, 1, "off-screen pane hibernated");
      const hiddenPane = hiddenSnap.panes[0];
      assertEq(hiddenPane.visible, false);
      assertEq(hiddenPane.animations.paused >= 1, true, "off-screen animations paused");

      // Scroll pane into viewport -> wakes animations & ar timer
      spacer.style.height = "0px";
      await wait(80);
      const visSnap = stage.inspect();
      assertEq(visSnap.counts.visible, 1, "pane woke when scrolled into view");
      assertEq(visSnap.panes[0].visible, true);
      assertEq(visHistory.includes(false) && visHistory.at(-1) === true, true);

      // Kill while hibernated branch
      spacer.style.height = "3000px";
      await wait(60);
      stage.kill("off", new Error("hibernated-kill"));
      assertEq(stage.inspect().counts.killed, 1);

      // Destroy while hibernated (not killed) to cover hibernatedCount decrement
      const hibernatedTeardownStage = lay(
        {
          views: { main: { h: { index: 0 } } },
          panes: { h: { mount: () => lmn("div", null, "hib") } },
        },
        {},
      );
      const hSpacer = document.createElement("div");
      hSpacer.style.height = "3000px";
      box.append(hSpacer, hibernatedTeardownStage);
      await wait(70);
      assertEq(hibernatedTeardownStage.inspect().counts.hibernated, 1);
      hibernatedTeardownStage.dispose();
      hSpacer.remove();
      stage.dispose();
      box.remove();
    },

    async ssrAdoptionAndThousandPaneScale() {
      const box = makeMount();

      // Built-in data-lanes="native" & "poly" ResizeObserver fallback
      const origSupports = CSS.supports.bind(CSS);
      try {
        CSS.supports = (/** @type {string} */ p, v = "") => p === "display" && v === "grid-lanes";
        const nativeStage = lay(
          {
            views: { v: { a: { index: 0 } } },
            panes: { a: { mount: () => lmn("div", null, "n") } },
          },
          {},
          { lanes: true },
        );
        assertEq(nativeStage.dataset.lanes, "native", "native lanes attribute");
        nativeStage.dispose();

        CSS.supports = () => false;
        const polyStage = lay(
          {
            views: { v: { a: { index: 0 } } },
            panes: {
              a: {
                mount: () => lmn("div", { style: "height:80px" }, "p"),
              },
            },
          },
          {},
          { lanes: true },
        );
        assertEq(polyStage.dataset.lanes, "poly", "poly lanes attribute");
        box.append(polyStage);
        await wait(40);
        await new Promise((r) => requestAnimationFrame(() => r(undefined)));
        const polyPane = /** @type {HTMLElement | null} */ (
          polyStage.querySelector('[data-pane="a"]')
        );
        assertEq(polyPane?.style.gridRowEnd.startsWith("span "), true, "poly packs gridRowEnd");

        // Exercise announce view change, view transitions, and lanesRo teardown branches
        const docWithVt = /** @type {any} */ (document);
        const origVt = docWithVt.startViewTransition;
        let vtCount = 0;
        docWithVt.startViewTransition = (/** @type {() => void} */ cb) => {
          cb();
          vtCount += 1;
          return {
            finished:
              vtCount > 1
                ? Promise.reject(new DOMException("Skipped", "AbortError"))
                : Promise.resolve(),
            ready:
              vtCount > 1
                ? Promise.reject(new DOMException("Skipped", "AbortError"))
                : Promise.resolve(),
            updateCallbackDone: Promise.resolve(),
            skipTransition() {},
            types: new Set(),
          };
        };
        try {
          const animStage = /** @type {any} */ (
            lay(
              {
                views: {
                  v1: { a: { index: 0 } },
                  v2: { b: { index: 0 } },
                },
                panes: {
                  a: { mount: () => lmn("div", null, "a") },
                  b: { mount: () => lmn("div", null, "b") },
                },
              },
              {},
              { announce: true, transitions: true, lanes: true },
            )
          );
          box.append(animStage);
          await wait(30);
          animStage.view = "v2";
          animStage.view = "v2";
          await wait(20);
          animStage.view = "v1";
          await wait(20);
          animStage.dispose();
          animStage.remove();
        } finally {
          docWithVt.startViewTransition = origVt;
        }
        polyStage.dispose();
        polyStage.remove();
      } finally {
        CSS.supports = origSupports;
      }

      // SSR host adoption
      const ssrStage = lay({
        views: { v: { a: { index: 0 } } },
        panes: { a: { mount: () => lmn("span", null, "adopted") } },
      });
      box.append(ssrStage);
      const existingHost = ssrStage.querySelector('[data-pane="a"]');
      assertEq(existingHost?.textContent, "adopted");
      ssrStage.dispose();
      ssrStage.remove();

      // 1,000-pane synchronous mount & teardown
      /** @type {Record<string, any>} */
      const bigPanes = {};
      /** @type {Record<string, any>} */
      const bigView = {};
      for (let i = 0; i < 1000; i += 1) {
        bigView[`p${i}`] = { index: i };
        bigPanes[`p${i}`] = {
          state: { i },
          mount: () => lmn("span", null, "x"),
        };
      }
      const bigApp = lay({ views: { main: bigView }, panes: bigPanes });
      box.append(bigApp);
      assertEq(bigApp.querySelectorAll(":scope > [data-pane]").length, 1000);
      assertEq(bigApp.inspect().counts.mounted, 1000);
      bigApp.dispose();
      bigApp.remove();
      assertEq(box.querySelectorAll("[data-pane]").length, 0);
      box.remove();
    },

    async tilingSplitSashDragKeyboardAndReset() {
      const box = makeMount();
      box.style.width = "800px";
      box.style.height = "600px";

      /** @type {import("../src/layar/layar.d.ts").PaneContext | null} */
      let capturedCtx = null;

      const stage = lay({
        views: {
          tiled: {
            left: { index: 0 },
            right: { index: 1, split: "right", of: "left", ratio: 0.25, min: 100 },
            bottom: { index: 2, split: "down", of: "right", ratio: 0.6, min: 80 },
            implicit: {},
            topCap: { index: 4, split: "up", of: "missingAnchor", ratio: 0.3 },
            rightCap: { index: 5, split: "right", of: "missingAnchor" },
          },
          cards: {
            left: { index: 0 },
            right: { index: 1 },
            bottom: { index: 2, min: 90 },
          },
        },
        panes: {
          left: {
            mount: (ctx) => {
              capturedCtx = ctx;
              return lmn("div", null, "L");
            },
          },
          right: { mount: () => lmn("div", null, "R") },
          bottom: { mount: () => lmn("div", null, "B") },
          implicit: { mount: () => lmn("div", null, "I") },
          topCap: { mount: () => lmn("div", null, "T") },
          rightCap: { mount: () => lmn("div", null, "RC") },
          extra: { mount: () => lmn("div", null, "E") },
        },
      });
      stage.style.display = "block";
      stage.style.width = "800px";
      stage.style.height = "600px";
      box.append(stage);

      assertEq(stage.dataset.tiled, "true", "declarative split activates data-tiled");
      assertEq(
        stage.querySelectorAll(":scope > [data-lay-sash]").length,
        5,
        "5 flat sashes mounted",
      );

      // Validation guards on stage.split()
      let badDir = false;
      try {
        stage.split("left", "extra", /** @type {any} */ ("diagonal"));
      } catch (e) {
        badDir = e instanceof TypeError;
      }
      assertEq(badDir, true, "invalid split dir throws TypeError");

      let samePane = false;
      try {
        stage.split("left", "left", "right");
      } catch (e) {
        samePane = e instanceof TypeError;
      }
      assertEq(samePane, true, "splitting pane with itself throws TypeError");

      // Runtime ctx.split("left", ...) dynamically mounts & splits + re-docks existing leaf
      /** @type {import("../src/layar/layar.d.ts").PaneContext | null} */ (capturedCtx)?.split(
        "left",
        "extra",
        0.4,
      );
      stage.split("bottom", "extra", "down");
      stage.split("unknownTarget", "extra", "right");

      // Pointer drag & dblclick reset on both vertical (x) and horizontal (y) sashes
      const xSash = /** @type {HTMLElement} */ (
        stage.querySelector(':scope > [data-lay-sash="x"]')
      );
      const beforeNow = xSash.getAttribute("aria-valuenow");
      xSash.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 1,
          clientX: 200,
          clientY: 100,
          bubbles: true,
        }),
      );
      xSash.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          clientX: 320,
          clientY: 100,
          bubbles: true,
        }),
      );
      xSash.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 1, clientX: 320, clientY: 100, bubbles: true }),
      );
      await wait(25);
      assertEq(xSash.getAttribute("aria-valuenow") !== beforeNow, true, "xSash drag updated ratio");
      xSash.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      await wait(20);

      const ySash = /** @type {HTMLElement} */ (
        stage.querySelector(':scope > [data-lay-sash="y"]')
      );
      ySash.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 2,
          clientX: 100,
          clientY: 200,
          bubbles: true,
        }),
      );
      ySash.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 2,
          clientX: 100,
          clientY: 280,
          bubbles: true,
        }),
      );
      ySash.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 2, clientX: 100, clientY: 280, bubbles: true }),
      );
      await wait(25);

      // Motion-revealed 3-dot grip lifecycle (1st move, 2nd move reset timer, leave clear, re-wake before dispose)
      stage.dispatchEvent(
        new PointerEvent("pointermove", { clientX: 120, clientY: 120, bubbles: true }),
      );
      stage.dispatchEvent(
        new PointerEvent("pointermove", { clientX: 126, clientY: 126, bubbles: true }),
      );
      assertEq(stage.dataset.pointer, "true", "pointermove reveals 3-dot sash grips");
      stage.dispatchEvent(new PointerEvent("pointerleave"));
      assertEq(stage.dataset.pointer, undefined, "pointerleave hides 3-dot sash grips");
      stage.dispatchEvent(
        new PointerEvent("pointermove", { clientX: 130, clientY: 130, bubbles: true }),
      );

      const jEl = /** @type {HTMLElement | null} */ (
        stage.querySelector(":scope > [data-lay-junction]")
      );
      assertEq(Boolean(jEl), true, "2D T/X junction handle mounted");
      if (jEl) {
        jEl.dispatchEvent(new PointerEvent("pointerenter"));
        assertEq(
          stage.querySelectorAll(':scope > [data-lay-sash][data-active="true"]').length >= 2,
          true,
          "junction hover lights up all coupled X and Y sashes",
        );
        jEl.dispatchEvent(new PointerEvent("pointerleave"));
        assertEq(
          stage.querySelectorAll(':scope > [data-lay-sash][data-active="true"]').length,
          0,
          "junction pointerleave clears coupled active highlight when idle",
        );

        const jLeft0 = jEl.style.getPropertyValue("--lay-jx");
        const jTop0 = jEl.style.getPropertyValue("--lay-jy");
        jEl.dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerId: 3,
            buttons: 1,
            clientX: 200,
            clientY: 200,
            bubbles: true,
          }),
        );
        // pointerleave mid-drag keeps coupled sashes highlighted until pointerup
        jEl.dispatchEvent(new PointerEvent("pointerleave"));
        assertEq(
          stage.querySelectorAll(':scope > [data-lay-sash][data-active="true"]').length >= 2,
          true,
          "coupled sashes remain highlighted while dragging outside hit-box",
        );
        jEl.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 3,
            buttons: 1,
            clientX: 240,
            clientY: 230,
            bubbles: true,
          }),
        );
        jEl.dispatchEvent(
          new PointerEvent("pointerup", {
            pointerId: 3,
            clientX: 240,
            clientY: 230,
            bubbles: true,
          }),
        );
        await wait(25);
        assertEq(
          jEl.style.getPropertyValue("--lay-jx") !== jLeft0 ||
            jEl.style.getPropertyValue("--lay-jy") !== jTop0,
          true,
          "2D junction drag actually moves coupled sashes",
        );
        jEl.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
        await wait(20);
      }

      // Keyboard ArrowLeft / Shift+ArrowRight / Home / End / Enter / non-handled key on x & y sashes
      xSash.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
      xSash.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true }),
      );
      xSash.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
      xSash.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
      xSash.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      xSash.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      ySash.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
      ySash.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));

      // Collapsing both a left/first child and a right/second child via minimized/free flags
      const leftHost = /** @type {HTMLElement} */ (stage.querySelector('[data-pane="left"]'));
      const extraHost = /** @type {HTMLElement} */ (stage.querySelector('[data-pane="extra"]'));
      leftHost.dataset.minimized = "true";
      extraHost.dataset.free = "true";
      stage.layout();
      delete leftHost.dataset.minimized;
      delete extraHost.dataset.free;
      stage.layout();

      // stage.expand() & ctx.expand(): invalid dir, left/right/up/down rotations & boundary no-ops
      let badExpDir = false;
      try {
        stage.expand("bottom", /** @type {any} */ ("diag"));
      } catch (e) {
        badExpDir = e instanceof TypeError;
      }
      assertEq(badExpDir, true, "invalid expand dir throws TypeError");
      assertEq(stage.expand("bottom", "left"), true, "bottom expands left across sibling column");
      assertEq(
        stage.expand("rightCap", "right"),
        false,
        "boundary pane cannot expand further right",
      );
      assertEq(
        /** @type {import("../src/layar/layar.d.ts").PaneContext | null} */ (capturedCtx)?.expand(
          "left",
        ),
        false,
        "ctx.expand returns false at left boundary",
      );
      assertEq(stage.expand("left", "up"), false, "no-op up when no perpendicular split");
      assertEq(stage.expand("extra", "down"), false, "no-op down at bottom boundary");

      const rotStage = lay({
        views: {
          v: {
            a: { index: 0 },
            b: { index: 1, split: "right", of: "a", ratio: 0.5 },
            c: { index: 2, split: "down", of: "a", ratio: 0.5 },
          },
        },
        panes: {
          a: { mount: () => lmn("div", null, "A") },
          b: { mount: () => lmn("div", null, "B") },
          c: { mount: () => lmn("div", null, "C") },
        },
      });
      assertEq(
        rotStage.expand("a", "right"),
        true,
        "top-left leaf expands right (fromB=false, inSubA=true)",
      );
      rotStage.dispose();
      assertEq(rotStage.expand("a", "right"), false, "expand after destroy returns false");

      // stage.swap(), ctx.swap(), stage.reset() & free-float coordinate preservation
      assertEq(stage.swap("left", "left"), false, "swap with self returns false");
      assertEq(stage.swap("left", "missing"), false, "swap with missing pane returns false");
      assertEq(stage.swap("left", "right"), true, "stage.swap exchanges two tiled leaves");
      assertEq(
        /** @type {import("../src/layar/layar.d.ts").PaneContext | null} */ (capturedCtx)?.swap(
          "right",
        ),
        true,
        "ctx.swap exchanges back without remounting",
      );

      const rightHost = /** @type {HTMLElement} */ (stage.querySelector('[data-pane="right"]'));
      rightHost.dataset.free = "true";
      rightHost.style.setProperty("--lay-x", "120px");
      rightHost.style.setProperty("--lay-y", "80px");
      stage.reset();
      assertEq(
        rightHost.style.getPropertyValue("--lay-x"),
        "120px",
        "free-float --lay-x preserved",
      );
      assertEq(rightHost.style.getPropertyValue("--lay-y"), "80px", "free-float --lay-y preserved");
      delete rightHost.dataset.free;
      stage.reset();

      rotStage.reset();
      assertEq(rotStage.swap("a", "b"), false, "swap after destroy returns false");

      // equalize(), zoom(), focus(), hitTest(), serialize()/restore() & undo()/redo()
      stage.equalize();
      assertEq(stage.zoom("left"), "left", "zoom maximizes left pane");
      assertEq(stage.dataset.zoomed, "left", "root marks data-zoomed");
      assertEq(stage.zoom("missing"), "left", "zooming unknown pane keeps current zoom");
      assertEq(
        /** @type {import("../src/layar/layar.d.ts").PaneContext | null} */ (capturedCtx)?.zoom(),
        null,
        "ctx.zoom toggles off zoom",
      );

      // Spatial focus in all 4 directions + invalid dir TypeError
      let badFocusDir = false;
      try {
        stage.focus(/** @type {any} */ ("diag"));
      } catch (e) {
        badFocusDir = e instanceof TypeError;
      }
      assertEq(badFocusDir, true, "invalid focus dir throws TypeError");
      const rightFocus = stage.focus("right", "left");
      assertEq(typeof rightFocus, "string", "focus right from left finds neighbor");
      assertEq(
        typeof (
          /** @type {import("../src/layar/layar.d.ts").PaneContext | null} */ (capturedCtx)?.focus(
            "right",
          )
        ),
        "string",
        "ctx.focus delegates to stage.focus",
      );
      stage.focus("left", rightFocus ?? undefined);
      stage.focus("down", "right");
      stage.focus("up", "bottom");
      assertEq(stage.focus("left", "left"), null, "focus left from left edge returns null");

      // Magnetic drag-to-dock hitTest (edges + center + out of bounds)
      const stBox = stage.getBoundingClientRect();
      assertEq(
        stage.hitTest(stBox.left - 10, stBox.top - 10),
        null,
        "out-of-bounds hitTest returns null",
      );
      const leftBox = /** @type {HTMLElement} */ (
        stage.querySelector('[data-pane="left"]')
      ).getBoundingClientRect();
      const edgeHit = stage.hitTest(leftBox.left + 4, leftBox.top + leftBox.height / 2);
      assertEq(edgeHit?.zone, "left", "left edge hitTest returns left zone");
      const centerHit = stage.hitTest(
        stBox.left + stBox.width * 0.15,
        stBox.top + stBox.height * 0.5,
      );
      assertEq(Boolean(centerHit?.paneId), true, "interior hitTest resolves paneId");

      // Serialize, corrupt snapshot guard, schema-drift restore, undo/redo, and boot hydration
      const snap = stage.serialize();
      assertEq(snap.v, 1, "snapshot version is 1");
      assertEq(
        stage.restore(/** @type {any} */ ({ v: 99, trees: {} })),
        false,
        "invalid version rejected",
      );

      stage.swap("left", "right");
      assertEq(stage.undo(), true, "undo reverts swap");
      assertEq(stage.redo(), true, "redo reapplies swap");
      assertEq(stage.redo(), false, "redo at tip returns false");

      // Restore snapshot with free-float + minimized + zoom + schema-drift (pruned unknown + adopted missing)
      const driftSnap = {
        v: /** @type {const} */ (1),
        view: stage.view,
        trees: { [stage.view]: ["x", 0.4, "left", "ghostRemovedPane"] },
        free: { right: { x: "40px", y: "50px", w: "220px", h: "160px" } },
        minimized: ["bottom"],
        zoomed: "left",
      };
      assertEq(
        stage.restore(/** @type {any} */ (driftSnap)),
        true,
        "drift snapshot restores cleanly",
      );
      assertEq(stage.restore(snap), true, "original snapshot restores cleanly");

      // Boot-time hydration via options.layout
      const bootStage = lay(
        {
          views: {
            v: {
              a: { index: 0 },
              b: { index: 1, split: "right", of: "a", ratio: 0.5 },
            },
          },
          panes: {
            a: { mount: () => lmn("div", null, "A") },
            b: { mount: () => lmn("div", null, "B") },
          },
        },
        undefined,
        { layout: { v: 1, view: "v", trees: { v: ["x", 0.3, "b", "a"] } } },
      );
      assertEq(bootStage.serialize().v, 1, "boot-hydrated stage serializes");
      bootStage.dispose();
      assertEq(bootStage.undo(), false, "undo after destroy returns false");
      assertEq(bootStage.zoom("a"), null, "zoom after destroy returns null");
      assertEq(bootStage.focus("right"), null, "focus after destroy returns null");
      assertEq(bootStage.hitTest(10, 10), null, "hitTest after destroy returns null");
      bootStage.equalize();

      // Fixed-unit splits (size: "220px" / "10rem"), stage.pin(), ctx.pin() & tuple serialization
      const fixedStage = lay(
        {
          views: {
            v: {
              rail: { index: 0, size: "180px" },
              main: { index: 1, split: "right", of: "rail", min: 100 },
              drawer: { index: 2, split: "right", of: "main", size: "10rem", min: 80 },
            },
          },
          panes: {
            rail: { mount: () => lmn("div", null, "Rail") },
            main: { mount: () => lmn("div", null, "Main") },
            drawer: { mount: () => lmn("div", null, "Drawer") },
          },
        },
        undefined,
        { view: "v" },
      );
      box.append(fixedStage);
      fixedStage.style.cssText = "display:block;position:relative;width:800px;height:400px;";
      fixedStage.layout();

      const fixedSnap = fixedStage.serialize();
      assertEq(
        JSON.stringify(fixedSnap.trees.v).includes('"180px"'),
        true,
        "serialize encodes leading fixed size",
      );
      assertEq(
        JSON.stringify(fixedSnap.trees.v).includes('"-10rem"'),
        true,
        "serialize encodes trailing fixed size with leading minus",
      );

      fixedStage.equalize();
      assertEq(fixedStage.pin("rail", "bad"), false, "invalid unit rejected by pin()");
      assertEq(fixedStage.pin("rail", null), true, "pin(id, null) unpins pane");
      assertEq(fixedStage.pin("rail"), true, "pin(id) locks current pixel size");
      assertEq(fixedStage.pin("rail"), true, "pin(id) toggles off when already pinned");
      fixedStage.split("main", "extra", "down", "120px");
      const fixedJ = /** @type {HTMLElement | null} */ (
        fixedStage.querySelector(":scope > [data-lay-junction]")
      );
      if (fixedJ) {
        fixedJ.dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerId: 9,
            buttons: 1,
            clientX: 180,
            clientY: 280,
            bubbles: true,
          }),
        );
        fixedJ.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: 9,
            buttons: 1,
            clientX: 210,
            clientY: 250,
            bubbles: true,
          }),
        );
        fixedJ.dispatchEvent(
          new PointerEvent("pointerup", {
            pointerId: 9,
            clientX: 210,
            clientY: 250,
            bubbles: true,
          }),
        );
        await wait(25);
      }
      assertEq(fixedStage.restore(fixedSnap), true, "restore rehydrates fixed-unit tuple tree");

      // Cover options.sash, options.tokens, options.use, and stage.use() plugin lifecycle
      let pluginCleaned = 0;
      const styledStage = lay(
        {
          views: { v: { a: { index: 0 }, b: { index: 1, split: "right", of: "a" } } },
          panes: { a: { mount: () => lmn("div") }, b: { mount: () => lmn("div") } },
        },
        {},
        {
          sash: { snap: 0, grips: false, junctions: false, resetOnDblClick: false },
          tokens: { "--lay-sash-gap": "0px", ignoredKey: "1" },
          use: [
            (s) => {
              s.dataset.bootPlugin = "1";
              return () => {
                pluginCleaned += 1;
              };
            },
            () => {},
          ],
        },
      );
      document.body.append(styledStage);
      assertEq(
        styledStage.style.getPropertyValue("--lay-sash-gap"),
        "0px",
        "options.tokens applied",
      );
      assertEq(styledStage.dataset.bootPlugin, "1", "options.use ran on boot");
      const noResetSash = /** @type {HTMLElement} */ (styledStage.querySelector("[data-lay-sash]"));
      noResetSash.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      const noopOff = styledStage.use(() => {});
      noopOff();
      const manualOff = styledStage.use(() => () => {
        pluginCleaned += 10;
      });
      manualOff();
      manualOff();
      const gripStage = lay(
        {
          views: { v: { a: { index: 0 }, b: { index: 1, split: "right", of: "a" } } },
          panes: { a: { mount: () => lmn("div") }, b: { mount: () => lmn("div") } },
        },
        { $scope: () => {} },
        { sash: { grips: 1200 }, announce: true },
      );
      gripStage.kill("a", "announced-stop");
      gripStage.dispose();
      styledStage.dispose();
      const postDisposeOff = styledStage.use(() => () => {});
      postDisposeOff();
      assertEq(
        pluginCleaned,
        11,
        "stage.use() cleanups run once on manual off and stage.dispose()",
      );
      styledStage.remove();

      fixedStage.dispose();
      assertEq(fixedStage.pin("rail", "200px"), false, "pin after destroy returns false");

      // lay.icon(): built-in SVG, cached clone, and custom paths override
      const ic1 = lay.icon("pin");
      const ic2 = lay.icon("pin");
      assertEq(ic1.tagName.toLowerCase(), "svg", "lay.icon returns an SVG element");
      assertEq(ic1 !== ic2, true, "lay.icon returns a fresh clone each call");
      const customIc = lay.icon("custom-test", ["M0 0h16v16H0Z"]);
      assertEq(customIc.querySelectorAll("path").length, 1, "lay.icon registers custom paths");
      const unknownIc = lay.icon("nonexistent-icon");
      assertEq(unknownIc.querySelectorAll("path").length, 0, "lay.icon handles unknown name");

      // stage.dock(): magnetic drag-to-dock (center swap + edge split + guard + destroy)
      const dockStage = lay(
        {
          views: {
            v: {
              a: { index: 0 },
              b: { index: 1, split: "right", of: "a", ratio: 0.5, min: 80 },
            },
          },
          panes: {
            a: { mount: () => lmn("div", null, "A") },
            b: { mount: () => lmn("div", null, "B") },
          },
        },
        undefined,
        { view: "v" },
      );
      box.append(dockStage);
      dockStage.style.cssText = "display:block;position:relative;width:600px;height:300px;";
      dockStage.layout();

      // Non-primary button ignored
      dockStage.dock("a", new PointerEvent("pointerdown", { button: 2 }));

      // Drag "a" onto center of "b" -> swaps panes
      const bRect = /** @type {HTMLElement} */ (
        dockStage.querySelector('[data-pane="b"]')
      ).getBoundingClientRect();
      dockStage.dock("a", new PointerEvent("pointerdown", { button: 0, cancelable: true }));
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: bRect.left + bRect.width / 2,
          clientY: bRect.top + bRect.height / 2,
        }),
      );
      window.dispatchEvent(new PointerEvent("pointerup"));

      // Drag "a" onto right edge of "b" -> splits right
      const bRectR = /** @type {HTMLElement} */ (
        dockStage.querySelector('[data-pane="b"]')
      ).getBoundingClientRect();
      dockStage.dock("a", new PointerEvent("pointerdown", { button: 0, cancelable: true }));
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: bRectR.right - 4,
          clientY: bRectR.top + bRectR.height / 2,
        }),
      );
      window.dispatchEvent(new PointerEvent("pointerup"));

      // Drag "a" onto bottom edge of "b" -> splits down
      const bRect2 = /** @type {HTMLElement} */ (
        dockStage.querySelector('[data-pane="b"]')
      ).getBoundingClientRect();
      dockStage.dock("a", new PointerEvent("pointerdown", { button: 0, cancelable: true }));
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: bRect2.left + bRect2.width / 2,
          clientY: bRect2.bottom - 4,
        }),
      );
      window.dispatchEvent(new PointerEvent("pointerup"));

      // Dragging over self hides ghost & no-ops; destroy during drag cleans up
      const aRect = /** @type {HTMLElement} */ (
        dockStage.querySelector('[data-pane="a"]')
      ).getBoundingClientRect();
      dockStage.dock("a", new PointerEvent("pointerdown", { button: 0, cancelable: true }));
      window.dispatchEvent(
        new PointerEvent("pointermove", { clientX: aRect.left + 10, clientY: aRect.top + 10 }),
      );
      dockStage.dispose();

      // Switching to 3-pane non-tiled view clears sashes, then stage.split auto-seeds all 3 panes
      stage.view = "cards";
      assertEq(stage.dataset.tiled, undefined, "non-tiled view clears data-tiled");
      assertEq(stage.querySelectorAll(":scope > [data-lay-sash]").length, 0, "sashes removed");
      assertEq(stage.expand("left", "right"), false, "expand on non-tiled view returns false");
      assertEq(stage.swap("left", "right"), false, "swap on non-tiled view returns false");
      stage.split("left", "bottom", "down");
      assertEq(stage.dataset.tiled, "true", "imperative split upgrades 3-pane card view to tiled");

      // Test fit: "contain" (default), fit: "viewport", and custom fit modifier fn ({ w, h })
      const containStage = lay(
        { views: { v: { a: {} } }, panes: { a: { mount: () => lmn("div", null, "c") } } },
        {},
        { fit: "contain" },
      );
      assertEq(containStage.dataset.fit, undefined, "contain leaves data-fit unset");
      containStage.dispose();

      const vpStage = lay(
        { views: { v: { a: {} } }, panes: { a: { mount: () => lmn("div", null, "v") } } },
        {},
        { fit: "viewport" },
      );
      box.append(vpStage);
      assertEq(vpStage.dataset.fit, "viewport", "viewport sets data-fit=viewport");
      assertEq(vpStage.style.getPropertyValue("--lay-fit-h"), "0px", "default modifier is 0px");
      vpStage.dispose();
      vpStage.remove();

      const modStage = lay(
        { views: { v: { a: {} } }, panes: { a: { mount: () => lmn("div", null, "m") } } },
        {},
        { fit: ({ top }) => ({ w: -16, h: -(24 + (top >= 0 ? 0 : 0)) }) },
      );
      box.append(modStage);
      window.dispatchEvent(new Event("resize"));
      window.dispatchEvent(new Event("resize"));
      await wait(20);
      assertEq(modStage.style.getPropertyValue("--lay-fit-w"), "-16px", "custom width modifier");
      assertEq(modStage.style.getPropertyValue("--lay-fit-h"), "-24px", "custom height modifier");
      modStage.dispose();
      modStage.remove();

      stage.dispose();
      // split after destroy is a safe no-op
      stage.split("left", "right", "right");
      box.remove();
    },

    async fixedSashFocusHitTestAndRestoreEdgeCases() {
      const app = document.getElementById("app");
      if (!app) throw new Error("Missing #app");
      const raf = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));

      const stage = lay(
        {
          views: {
            fixedView: {
              nav: { index: 0 },
              main: { split: "right", of: "nav", size: "180px" },
            },
            plainView: {
              main: { index: 0 },
              extra: { split: "right", of: "main" },
            },
          },
          panes: {
            nav: {
              mount: (ctx) => {
                const btn = document.createElement("button");
                btn.id = "nav-btn";
                btn.textContent = "Nav";
                ctx.gesture({})();
                ctx.pin("180px");
                ctx.dock(new PointerEvent("pointerdown", { button: 2 }));
                return btn;
              },
            },
            main: {
              mount: () => {
                const btn = document.createElement("button");
                btn.id = "main-btn";
                btn.textContent = "Main";
                return btn;
              },
            },
            extra: {
              mount: () => {
                const div = document.createElement("div");
                div.textContent = "Extra";
                return div;
              },
            },
          },
        },
        {},
        { view: "fixedView" },
      );
      stage.style.cssText = "position:fixed;top:0;left:0;width:600px;height:300px;";
      app.replaceChildren(stage);
      await raf();

      const sash = /** @type {HTMLElement | null} */ (
        stage.querySelector('[role="separator"], [data-sash], .lay-sash')
      );
      if (!sash) throw new Error("Expected fixed-split sash element");
      sash.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      await raf();

      stage.style.width = "640px";
      await raf();
      await raf();

      const navBtn = /** @type {HTMLElement | null} */ (stage.querySelector("#nav-btn"));
      navBtn?.focus();
      const focused = stage.focus("right");
      if (focused !== "main")
        throw new Error(`Expected·focus(right)·->·main,·got·${String(focused)}`);

      if (stage.hitTest(50000, 50000) !== null)
        throw new Error("Expected null hitTest outside stage");
      if (stage.hitTest(Number.NaN, 0) !== null) throw new Error("Expected null hitTest on NaN");
      stage.equalize();
      stage.undo();
      stage.redo();

      stage.restore(
        /** @type {any} */ ({
          v: 1,
          view: "nonExistentView",
          trees: { fixedView: ["x", null, "nav", "main"] },
        }),
      );
      await raf();

      // Cover undoStack.shift() (>50 swaps), serialize minimized pane & restore clearing zoom
      for (let i = 0; i < 54; i += 1) stage.swap("nav", "main");
      const navHost = /** @type {HTMLElement | null} */ (stage.querySelector('[data-pane="nav"]'));
      if (navHost) navHost.dataset.minimized = "true";
      stage.zoom("main");
      const minSnap = stage.serialize();
      stage.restore({ v: 1, view: "fixedView", trees: minSnap.trees });
      if (navHost) delete navHost.dataset.minimized;

      stage.view = "plainView";
      await raf();

      stage.dispose();
      app.replaceChildren();
    },
  };
}

test("layar (unit)", async (t) => {
  await t.test("ar (Node)", async (t) => {
    await t.test(
      "negative/positive: validation, pre-abort, sync fast-path, plain/null-proto & __proto__ guard",
      async () => {
        assert.throws(() => ar(/** @type {any} */ (null)), TypeError);
        assert.throws(() => ar.limit(0), TypeError);
        assert.throws(() => ar.limit(-1), TypeError);
        assert.throws(() => ar(() => 1, { every: 0 }), RangeError);
        assert.throws(() => ar(() => 1, { timeout: -10 }), RangeError);
        assert.throws(() => ar(() => 1, { debounce: -1 }), RangeError);
        assert.throws(() => ar(() => 1, { jitter: 1.5 }), RangeError);
        assert.equal(ar.limit(), Number.POSITIVE_INFINITY);
        assert.deepEqual(ar.inspect(), {
          limit: Number.POSITIVE_INFINITY,
          active: 0,
          queued: 0,
        });

        const dead = new AbortController();
        dead.abort();
        ar(() => ({ ok: 1 }))(/** @type {any} */ ({ signal: dead.signal }));

        const ac = new AbortController();
        const { ctx, state, status } = arHarness(ac.signal);
        let step = 0;
        ar(() => {
          step += 1;
          if (step === 1) return JSON.parse('{"plain":7,"__proto__":{"polluted":true}}');
          if (step === 2) return Object.assign(Object.create(null), { nullProto: 9 });
          if (step === 3) throw new Error("sync-boom");
          return 42;
        })(ctx);

        // Synchronous fast-path commits immediately on step 1
        assert.equal(state.plain, 7);
        assert.equal(status.phase, "ready");
        assert.equal(status.tick, 1);
        assert.equal(/** @type {any} */ ({}).polluted, undefined);
        await ctx.refresh();
        assert.equal(state.nullProto, 9);
        await ctx.refresh();
        assert.equal(status.phase, "error");
        assert.equal(status.retries, 1);
        await ctx.refresh();
        assert.equal(status.phase, "ready");
        ac.abort();
      },
    );

    await t.test(
      "edge/negative: self-write retention, multi-relay refresh, throwing reducer isolation",
      async () => {
        const ac = new AbortController();
        const { ctx, scope } = arHarness(ac.signal);
        /** @type {string[]} */
        const seen = [];
        ar(
          ({ scope: sc, state: st }) => {
            void st.count;
            seen.push(sc.service);
            return { delta: 1 };
          },
          {
            reduce(st, raw) {
              st.count += raw.delta;
            },
          },
        )(ctx);
        await sleep(10);
        scope.service = "billing";
        await sleep(15);
        assert.deepEqual(seen, ["sla", "billing"]);
        ac.abort();

        const multiAc = new AbortController();
        const multi = arHarness(multiAc.signal);
        ar(() => ({ multiA: multi.state.multiA + 1 }))(multi.ctx);
        ar(() => ({ multiB: multi.state.multiB + 10 }))(multi.ctx);
        await multi.ctx.refresh();
        assert.equal(multi.state.multiA, 2);
        assert.equal(multi.state.multiB, 20);
        multiAc.abort();

        const badAc = new AbortController();
        const bad = arHarness(badAc.signal);
        let badRuns = 0;
        ar(
          ({ state: st }) => {
            void st.count;
            badRuns += 1;
            return 1;
          },
          {
            reduce(st) {
              st.count += 1;
              throw new Error("reduce-crash");
            },
          },
        )(bad.ctx);
        await sleep(20);
        assert.equal(badRuns, 1);
        assert.equal(bad.status.phase, "error");
        badAc.abort();
      },
    );

    await t.test("edge: unabortable timeout, trailing debounce, tracked preemption", async () => {
      const hangAc = new AbortController();
      const hang = arHarness(hangAc.signal);
      let lateCommitted = false;
      let timedOutErr = false;
      ar(() => sleep(60).then(() => ({ late: 1 })), {
        timeout: 15,
        reduce() {
          lateCommitted = true;
        },
        onError() {
          timedOutErr = true;
          return false;
        },
      })(hang.ctx);
      await sleep(80);
      assert.equal(timedOutErr, true);
      assert.equal(lateCommitted, false);
      hangAc.abort();

      const debAc = new AbortController();
      const deb = arHarness(debAc.signal);
      /** @type {string[]} */
      const queries = [];
      ar(
        ({ scope: sc }) => {
          queries.push(sc.q);
          return {};
        },
        { debounce: 20 },
      )(deb.ctx);
      await sleep(5);
      deb.scope.q = "k";
      await sleep(6);
      deb.scope.q = "ko";
      await sleep(6);
      deb.scope.q = "kopi";
      await sleep(35);
      assert.deepEqual(queries, ["", "kopi"]);
      debAc.abort();

      const raceAc = new AbortController();
      const race = arHarness(raceAc.signal);
      /** @type {string[]} */
      const committedWindows = [];
      ar(
        async ({ scope: sc, signal: beatSig }) => {
          const w = sc.window;
          await new Promise((ok, rej) => {
            const t = setTimeout(ok, 45);
            beatSig.addEventListener(
              "abort",
              () => {
                clearTimeout(t);
                rej(beatSig.reason);
              },
              { once: true },
            );
          });
          return { w };
        },
        {
          reduce: (_st, raw) => {
            committedWindows.push(raw.w);
          },
        },
      )(race.ctx);
      await sleep(10);
      race.scope.window = "1h";
      await sleep(75);
      assert.deepEqual(committedWindows, ["1h"]);
      raceAc.abort();
    });

    await t.test(
      "edge: ar.limit(max) FIFO pool, ar.inspect() & aborted queued beat elision",
      async () => {
        const prevLim = ar.limit(2);
        try {
          const poolAc = new AbortController();
          const abortQueuedAc = new AbortController();
          let inflightNow = 0;
          let peakInflight = 0;
          let peakQueued = 0;
          let abortedQueuedRan = false;
          /** @type {Array<Promise<void>>} */
          const refreshes = [];

          for (let i = 0; i < 6; i += 1) {
            const h = arHarness(i === 5 ? abortQueuedAc.signal : poolAc.signal);
            ar(
              async () => {
                if (i === 5) abortedQueuedRan = true;
                inflightNow += 1;
                peakInflight = Math.max(peakInflight, inflightNow);
                peakQueued = Math.max(peakQueued, ar.inspect().queued);
                await sleep(18);
                inflightNow -= 1;
                return { plain: i };
              },
              { immediate: false },
            )(h.ctx);
            refreshes.push(h.ctx.refresh());
          }
          abortQueuedAc.abort();
          await Promise.all(refreshes);
          assert.equal(peakInflight, 2);
          assert.equal(peakQueued >= 1, true);
          assert.equal(abortedQueuedRan, false);
          assert.deepEqual(ar.inspect(), { limit: 2, active: 0, queued: 0 });
          // Verify AsyncIterable abort exit path and queued beat replacement
          const iterAc = new AbortController();
          let queuedReplaced = false;
          const hIter = arHarness(iterAc.signal);
          ar(
            async function* ({ signal }) {
              yield { step: 1 };
              await sleep(25);
              if (signal.aborted) return;
              yield { step: 2 };
            },
            { immediate: false },
          )(hIter.ctx);
          const pIter = hIter.ctx.refresh();
          await sleep(8);
          iterAc.abort();
          await pIter;
          const hRepl1 = arHarness(poolAc.signal);
          const hRepl2 = arHarness(poolAc.signal);
          ar(
            async () => {
              await sleep(15);
              return { a: 1 };
            },
            { immediate: false },
          )(hRepl1.ctx);
          ar(
            async () => {
              queuedReplaced = true;
              return { a: 2 };
            },
            { immediate: false },
          )(hRepl2.ctx);
          const p1 = hRepl1.ctx.refresh();
          const p2 = hRepl2.ctx.refresh();
          await sleep(5);
          const p1b = hRepl1.ctx.refresh();
          await Promise.all([p1, p2, p1b]);
          assert.equal(queuedReplaced, true);
          poolAc.abort();
        } finally {
          ar.limit(prevLim);
        }
      },
    );

    await t.test(
      "negative/edge: onError retry-after, false circuit-breaker, throwing handler recovery",
      async () => {
        const cbAc = new AbortController();
        const cb = arHarness(cbAc.signal);
        let attempts = 0;
        ar(
          ({ scope: sc }) => {
            void sc.service;
            attempts += 1;
            if (attempts <= 3) throw new Error(`fail-${attempts}`);
            return { plain: 99 };
          },
          {
            every: 200,
            jitter: 0.2,
            onError(_err, { attempt }) {
              if (attempt === 1) return 12;
              if (attempt === 2) return false;
              return undefined;
            },
          },
        )(cb.ctx);
        await sleep(45);
        assert.equal(attempts, 2);
        cb.scope.service = "recovered-sla";
        await sleep(20);
        assert.equal(attempts, 3);
        cbAc.abort();

        const thAc = new AbortController();
        const th = arHarness(thAc.signal);
        let beats = 0;
        const origListeners = process.listeners("uncaughtException");
        process.removeAllListeners("uncaughtException");
        /** @type {unknown[]} */
        const uncaught = [];
        const onUncaught = (/** @type {unknown} */ e) => uncaught.push(e);
        process.on("uncaughtException", onUncaught);
        try {
          ar(
            () => {
              beats += 1;
              if (beats === 1) throw new Error("boom-1");
              return { plain: 88 };
            },
            {
              every: 15,
              jitter: 0.15,
              onError() {
                throw new Error("handler-threw");
              },
            },
          )(th.ctx);
          await sleep(45);
          assert.equal(beats >= 2, true);
          assert.equal(uncaught.length, 1);
        } finally {
          process.off("uncaughtException", onUncaught);
          for (const l of origListeners) process.on("uncaughtException", l);
          thAc.abort();
        }
      },
    );

    await t.test(
      "edge: dynamic heartbeat, backoff, visibilitychange & off-screen wake hibernation",
      async () => {
        const docBus = new EventTarget();
        let visState = "visible";
        Object.defineProperty(docBus, "visibilityState", { get: () => visState });
        const prevDoc = globalThis.document;
        // @ts-expect-error mock minimal document
        globalThis.document = docBus;

        const ac = new AbortController();
        try {
          const { ctx, state, status, setVisible, inspectEngines } = arHarness(ac.signal);
          /** @type {unknown[]} */
          const seenErrors = [];
          let beats = 0;
          ar(
            async ({ scope: sc, state: st, signal: beatSig, attempt }) => {
              void sc.service;
              void st.count;
              beats += 1;
              if (beats === 2) throw new Error("transient-503");
              if (beats === 3) {
                await new Promise((_, rej) => {
                  beatSig.addEventListener("abort", () => rej(beatSig.reason), { once: true });
                });
              }
              return { delta: 1, attempt };
            },
            {
              every: ({ state: st }) => (st.count < 8 ? 20 : false),
              timeout: 20,
              backoff: 2,
              reduce: (st, raw) => {
                st.count += raw.delta;
              },
              onError: (err) => {
                seenErrors.push(err);
              },
            },
          )(ctx);

          await sleep(220);
          assert.equal(seenErrors.length, 2);
          assert.equal(state.count >= 2, true);

          // Document hidden -> visible
          visState = "hidden";
          docBus.dispatchEvent(new Event("visibilitychange"));
          assert.equal(/** @type {any} */ (inspectEngines().ar).hibernated, true);
          visState = "visible";
          docBus.dispatchEvent(new Event("visibilitychange"));

          // Pane off-screen wake hook (ON_WAKE)
          setVisible(false);
          assert.equal(/** @type {any} */ (inspectEngines().ar).hibernated, true);
          await sleep(30);
          setVisible(true);
          assert.equal(/** @type {any} */ (inspectEngines().ar).hibernated, false);
          await sleep(30);

          await ctx.refresh();
          assert.equal(status.phase, "ready");
        } finally {
          ac.abort();
          globalThis.document = prevDoc;
        }
      },
    );

    await t.test(
      "positive/edge: immediate:false lazy subscription & AsyncIterable cleanup",
      async () => {
        let lazyRuns = 0;
        const lazyAc = new AbortController();
        const lazy = arHarness(lazyAc.signal);
        ar(
          ({ scope: sc }) => {
            void sc.window;
            lazyRuns += 1;
            return {};
          },
          { immediate: false },
        )(lazy.ctx);
        assert.equal(lazyRuns, 0);
        await lazy.ctx.refresh();
        assert.equal(lazyRuns, 1);
        lazy.scope.window = "6h";
        await sleep(15);
        assert.equal(lazyRuns, 2);
        lazyAc.abort();

        let closed = 0;
        const streamAc = new AbortController();
        const stream = arHarness(streamAc.signal);
        ar(
          async function* () {
            try {
              yield 10;
              yield 20;
              await sleep(60);
              yield 30;
            } finally {
              closed += 1;
            }
          },
          {
            immediate: false,
            reduce: (st, chunk) => {
              st.stream = [...st.stream, chunk];
            },
          },
        )(stream.ctx);
        const pending = stream.ctx.refresh();
        await sleep(15);
        streamAc.abort();
        await pending;
        assert.deepEqual(stream.state.stream, [10, 20]);
        assert.equal(closed, 1);

        let lateClosed = 0;
        const lateAc = new AbortController();
        const late = arHarness(lateAc.signal);
        ar(async () => {
          await sleep(25);
          return {
            [Symbol.asyncIterator]() {
              return {
                async next() {
                  return { value: 99, done: false };
                },
                async return() {
                  lateClosed += 1;
                  return { value: undefined, done: true };
                },
              };
            },
          };
        })(late.ctx);
        await sleep(5);
        lateAc.abort();
        await sleep(35);
        assert.equal(lateClosed, 1);
      },
    );

    await t.test(
      "positive/edge: extensions/layar/url.js two-way :param path + query sync, popstate & push mode",
      async () => {
        const prevLoc = globalThis.location;
        const prevHist = globalThis.history;
        const prevAdd = globalThis.addEventListener;
        const prevRem = globalThis.removeEventListener;
        const prevDisp = globalThis.dispatchEvent;

        const winBus = new EventTarget();
        /** @type {Array<{ mode: string, url: string }>} */
        const histCalls = [];
        const locState = {
          href: "http://localhost/d/gateway?limit=&live=1&rogue=ignored&__proto__=bad",
          pathname: "/d/gateway",
          search: "?limit=&live=1&rogue=ignored&__proto__=bad",
          hash: "",
        };
        /** @param {string} nextUrl */
        const updateLoc = (nextUrl) => {
          const u = new URL(nextUrl, "http://localhost");
          locState.href = u.href;
          locState.pathname = u.pathname;
          locState.search = u.search;
          locState.hash = u.hash;
        };

        // @ts-expect-error mock browser globals
        globalThis.location = locState;
        // @ts-expect-error mock browser history
        globalThis.history = {
          replaceState(_s, _t, url) {
            histCalls.push({ mode: "replace", url: String(url) });
            updateLoc(String(url));
          },
          pushState(_s, _t, url) {
            histCalls.push({ mode: "push", url: String(url) });
            updateLoc(String(url));
          },
        };
        globalThis.addEventListener = winBus.addEventListener.bind(winBus);
        globalThis.removeEventListener = winBus.removeEventListener.bind(winBus);
        globalThis.dispatchEvent = winBus.dispatchEvent.bind(winBus);

        const urlAc = new AbortController();
        try {
          const urlScope = op.state(/** @type {Record<string, any>} */ ({}), {
            signal: urlAc.signal,
          });
          const urlBind = (/** @type {() => void} */ fn) => op.bind(fn, { signal: urlAc.signal });
          const urlComputed = (/** @type {() => any} */ fn) =>
            op.computed(fn, { signal: urlAc.signal });

          const savedHist = globalThis.history;
          // @ts-expect-error zero-history branch
          globalThis.history = undefined;
          urlExt(
            "/d/:service",
            { service: "sla", limit: 5, live: false },
            { url: "http://localhost/d/init?limit=12&live=true&extra=yes", passthrough: true },
          )({ scope: urlScope, bind: urlBind, computed: urlComputed, signal: urlAc.signal });
          assert.equal(urlScope.service, "init");
          assert.equal(urlScope.limit, 12);
          assert.equal(urlScope.extra, "yes");
          globalThis.history = savedHist;

          urlExt("/d/:service", { service: "sla", limit: 5, live: false })({
            scope: urlScope,
            bind: urlBind,
            computed: urlComputed,
            signal: urlAc.signal,
          });
          assert.equal(urlScope.service, "gateway");
          assert.equal(urlScope.limit, 5);
          assert.equal(urlScope.live, true);
          assert.equal(urlScope.rogue, undefined);

          // Two-way :param path write + query write
          urlScope.service = "billing";
          urlScope.limit = 50;
          await sleep(10);
          assert.equal(histCalls.at(-1)?.mode, "replace");
          assert.equal(locState.pathname, "/d/billing");
          assert.equal(locState.search.includes("limit=50"), true);
          assert.equal(locState.search.includes("service="), false);

          // popstate restores defaults without pushing duplicate history
          const beforeBack = histCalls.length;
          updateLoc("http://localhost/d/rag");
          winBus.dispatchEvent(new Event("popstate"));
          await sleep(10);
          assert.equal(urlScope.service, "rag");
          assert.equal(urlScope.limit, 5);
          assert.equal(urlScope.live, false);
          assert.equal(histCalls.length, beforeBack);

          urlExt(
            undefined,
            { tab: "overview" },
            { history: "push" },
          )({
            scope: urlScope,
            bind: urlBind,
            computed: urlComputed,
            signal: urlAc.signal,
          });
          urlScope.tab = "logs";
          await sleep(10);
          assert.equal(histCalls.at(-1)?.mode, "push");
        } finally {
          urlAc.abort();
          globalThis.location = prevLoc;
          globalThis.history = prevHist;
          globalThis.addEventListener = prevAdd;
          globalThis.removeEventListener = prevRem;
          globalThis.dispatchEvent = prevDisp;
        }
      },
    );

    await t.test(
      "edge: hidden scheduleNext hibernation, aborted AsyncIterable return & pool queue elision",
      async () => {
        const REFRESH = Symbol.for("layar.onRefresh");

        // 1. scheduleNext() while hidden sets hibernated = true (ar.js 256-258)
        const hAc = new AbortController();
        const hHar = arHarness(hAc.signal);
        ar(
          async () => {
            await sleep(15);
            return { plain: 1 };
          },
          { every: 35, background: false },
        )(hHar.ctx);
        hHar.setVisible(false);
        await sleep(30);
        assert.equal(/** @type {any} */ (hHar.inspectEngines().ar).hibernated, true);
        hAc.abort();

        const wAc = new AbortController();
        const wHar = arHarness(wAc.signal);
        ar(() => ({ plain: 1 }), { every: 60_000, background: false })(wHar.ctx);
        wHar.setVisible(false);
        wHar.setVisible(true);
        assert.equal(/** @type {any} */ (wHar.inspectEngines().ar).hibernated, false);
        wAc.abort();

        // 2. AsyncIterable aborted mid-stream hits post-finally runSig.aborted return (ar.js 386)
        const sAc = new AbortController();
        const sCtx = /** @type {any} */ ({
          id: "s1",
          host: {},
          state: op.state({ v: 0 }),
          scope: op.state({}),
          view: op.state({}),
          status: op.state({ phase: "idle", busy: false, tick: 0, retries: 0, error: null }),
          visible: true,
          lmn: () => ({}),
          bind: op.bind,
          computed: op.computed,
          signal: sAc.signal,
          refresh: async () => {},
        });
        ar(() => ({
          [Symbol.asyncIterator]() {
            let n = 0;
            return {
              async next() {
                n += 1;
                if (n === 1) return { done: false, value: { v: 1 } };
                return { done: true, value: undefined };
              },
              async return() {
                sAc.abort();
                return { done: true, value: undefined };
              },
            };
          },
        }))(sCtx);
        await sleep(35);
        sAc.abort();

        // 3. Pool queue: limit raised while queued (413-416) & aborted queued pane elision (430-433)
        const prevLimit = ar.limit();
        ar.limit(1);
        /** @type {(() => void) | null} */
        let releaseBlocker = null;
        const acA = new AbortController();
        const acB = new AbortController();
        const acC = new AbortController();
        const mkCtx = (/** @type {string} */ id, /** @type {AbortSignal} */ signal) =>
          /** @type {any} */ ({
            id,
            host: {},
            state: op.state({ v: 0 }),
            scope: op.state({}),
            view: op.state({}),
            status: op.state({ phase: "idle", busy: false, tick: 0, retries: 0, error: null }),
            visible: true,
            lmn: () => ({}),
            bind: op.bind,
            computed: op.computed,
            signal,
            refresh: async () => {},
          });
        const ctxA = mkCtx("pA", acA.signal);
        const ctxB = mkCtx("pB", acB.signal);
        const ctxC = mkCtx("pC", acC.signal);
        ar(
          () =>
            new Promise((resolve) => {
              releaseBlocker = () => resolve({ v: 1 });
            }),
        )(ctxA);
        // ctxB enqueues queuedRun while ctxA holds slot 1
        ar(() => ({ v: 2 }))(ctxB);
        // ctxC overwrites queuedAction while queuedRun is still waiting in poolQueue
        ar(() => ({ v: 3 }))(ctxC);
        await sleep(5);
        // Abort ctxC before blocker releases so queuedRun hits paneSig.aborted (430-433)
        acC.abort();
        // Also test raising limit while a new queuedRun is pending and refreshing directly (413-416)
        const acD = new AbortController();
        const ctxD = mkCtx("pD", acD.signal);
        ar(() => ({ v: 4 }))(ctxD);
        ar.limit(4);
        await ctxD[REFRESH]?.();
        acD.abort();
        /** @type {(() => void) | null} */ (releaseBlocker)?.();
        await sleep(15);
        acA.abort();
        acB.abort();
        ar.limit(prevLimit);
        // Deterministic queuedRun abort elision (ar.js L430-433) via arHarness
        ar.limit(1);
        const qAc1 = new AbortController();
        const qAc2 = new AbortController();
        const qH1 = arHarness(qAc1.signal);
        const qH2 = arHarness(qAc2.signal);
        /** @type {(() => void) | null} */
        let doneQ1 = null;
        ar(
          () =>
            new Promise((resolve) => {
              doneQ1 = () => resolve({ plain: 1 });
            }),
        )(qH1.ctx);
        ar(() => ({ plain: 2 }))(qH2.ctx);
        await sleep(5);
        qAc2.abort();
        /** @type {(() => void) | null} */ (doneQ1)?.();
        await sleep(15);
        qAc1.abort();
        ar.limit(prevLimit);
        // Cover pressureScale under loop.pressure(2) & loop.pressure(3) + refresh after abort (L13, L410)
        const { scheduler: loop } = await import("../src/op/scheduler.js");
        for (const lv of /** @type {const} */ ([2, 3])) {
          loop.pressure(lv);
          const pAc = new AbortController();
          const pH = arHarness(pAc.signal);
          ar(() => ({ plain: lv }), { every: 20 })(pH.ctx);
          await sleep(10);
          pAc.abort();
          await pH.ctx.refresh();
        }
        loop.pressure(0);
        assert.equal(ar.inspect().active, 0);
        assert.equal(ar.inspect().queued, 0);
      },
    );
    await t.test(
      "positive/edge: ar/solver 1D snap/collapse, T-junctions & non-shearing 4-way X-junctions",
      () => {
        const s1 = snap(204, [200, 400], { snapPx: 6 });
        assert.equal(s1.pos, 200);
        assert.equal(s1.snappedTo, 200);
        const sAlt = snap(204, [200, 400], { snapPx: 6, altKey: true });
        assert.equal(sAlt.pos, 204);
        assert.equal(sAlt.snappedTo, null);
        const sOff = snap(204, [200, 400], { snapPx: 0 });
        assert.equal(sOff.pos, 204);
        assert.equal(sOff.snappedTo, null);

        const sash = {
          id: "s1",
          axis: /** @type {const} */ ("x"),
          pos: 200,
          start: 0,
          end: 600,
          minPos: 120,
          maxPos: 500,
          collapseThreshold: 30,
        };
        const rSnap = solve1d(sash, 46, { snapTargets: [250], snapPx: 6 });
        assert.equal(rSnap.pos, 250);
        assert.equal(rSnap.snappedTo, 250);
        assert.equal(rSnap.collapsed, false);
        const rCollapse = solve1d(sash, -120);
        assert.equal(rCollapse.pos, 120);
        assert.equal(rCollapse.collapsed, true);

        const sashes = [
          {
            id: "xTop",
            axis: /** @type {const} */ ("x"),
            pos: 300,
            start: 0,
            end: 300,
            minPos: 150,
            maxPos: 450,
          },
          {
            id: "xBot",
            axis: /** @type {const} */ ("x"),
            pos: 300.5,
            start: 300,
            end: 600,
            minPos: 200,
            maxPos: 340,
          },
          {
            id: "yMid",
            axis: /** @type {const} */ ("y"),
            pos: 300,
            start: 0,
            end: 800,
            minPos: 120,
            maxPos: 480,
          },
        ];
        const junctions = findJunctions(sashes, 1);
        assert.equal(junctions.length, 1);
        assert.equal(junctions[0].kind, "X");
        assert.equal(junctions[0].xSashes.length, 2);
        assert.equal(junctions[0].ySashes.length, 1);

        const solved = solveJunction(junctions[0], 100, -50);
        assert.equal(solved.dx, 39.5);
        assert.equal(solved.dy, -50);
        assert.equal(solved.positions.xTop, 339.5);
        assert.equal(solved.positions.xBot, 340);
        assert.equal(solved.positions.yMid, 250);
      },
    );
    await t.test("ar/snapshot: encode/decode split trees & v1 snapshot guards", () => {
      assert.equal(isValidCssSize("240px"), true);
      assert.equal(isValidCssSize("16rem"), true);
      assert.equal(isValidCssSize("0px"), false);
      assert.equal(isValidCssSize("50%"), false);

      /** @type {import("../src/layar/layar.d.ts").SerializedSplitNode} */
      const rawTree = ["x", "220px", "explorer", ["y", 0.42, "metrics", "workflow"]];
      const decoded = decodeSplitTree(rawTree, new Set(["explorer", "metrics", "workflow"]));
      assert.ok(decoded && decoded.kind === "split");
      assert.deepEqual(encodeSplitTree(decoded), rawTree);

      const untrustedTrees = JSON.parse(
        '{"main":["x","220px","explorer",["y",0.42,"metrics","workflow"]],"__proto__":"bad"}',
      );
      const snapObj = serializeSnapshot("main", untrustedTrees, { zoomed: "metrics" });
      assert.equal(validateSnapshot(snapObj), true);
      assert.equal(Object.hasOwn(snapObj.trees, "__proto__"), false);
      const hydrated = hydrateSnapshot(snapObj);
      assert.ok(hydrated);
      assert.equal(hydrated.view, "main");
      assert.equal(hydrated.zoomed, "metrics");
      assert.equal(validateSnapshot({ v: 2, trees: {} }), false);
      assert.equal(decodeSplitTree(["z", 0.5, "a", "b"]), null);
    });
  });

  await t.test("lay (CDP)", async (t) => {
    const pages = {
      "/lay.html":
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><style id="dyn"></style></head><body><div id="app"></div></body></html>',
      "/__cdp/lay.mjs": cdpModule(layBrowserUnit, {
        "/src/layar/layar.js": ["ar", "lay"],
        "/src/layar/lay/pane.js": ["pane"],
        "/src/layar/lay/split.js": ["sash", "split"],
        "/src/lmn/lmn.js": ["lmn"],
      }),
    };

    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/lay.html", {
        coverageInclude: /^\/src\/layar\/lay\/(?:stage|lay|pane|split)\.js$/,
      });
      await runCdpUnits(t, tab, "/__cdp/lay.mjs", [
        [
          "negative: empty sources, non-object source, empty refresh & kill guards",
          "guardsAndValidation",
        ],
        [
          "positive: sync lifecycle, morph, kill, inspect, computed & CSS --lay-view",
          "lifecycleMorphKillInspectAndCssView",
        ],
        [
          "positive/edge: flat-DOM split tiling, sash pointer/keyboard resize & collapse",
          "tilingSplitSashDragKeyboardAndReset",
        ],
        [
          "edge: IntersectionObserver off-screen hibernation & animation pause",
          "viewportHibernationAndAnimationPause",
        ],
        [
          "edge: SSR host adoption & 1,000-pane scale mount & teardown",
          "ssrAdoptionAndThousandPaneScale",
        ],
        [
          "edge: fixed-size sash resize, ResizeObserver teardown, activeElement focus, hitTest miss & restore fallback",
          "fixedSashFocusHitTestAndRestoreEdgeCases",
        ],
      ]);

      const cov = await tab.closeTab();
      const stats = cov["src/layar/lay/stage.js"];
      assert.ok(stats, "Expected V8 coverage entry for src/layar/lay/stage.js");
      assert.ok(
        stats.linePct >= 100 && stats.funcPct >= 100 && stats.branchPct >= 91,
        `src/layar/lay/lay.js coverage below gate: lines=${stats.linePct.toFixed(2)}% funcs=${stats.funcPct.toFixed(2)}% branches=${stats.branchPct.toFixed(2)}%`,
      );
    });
  });
});
