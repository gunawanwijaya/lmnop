// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import urlExt from "../extensions/layar/url.js";
import { ar } from "../layar/src/ar.js";
import { op } from "../src/op.js";
import { arHarness, cdpModule, runCdpUnits, sleep, withBrowser } from "./_lib.test.mjs";

/** @param {typeof import("../layar/src/layar.js")} deps */
function layBrowserUnit({ ar, lay }) {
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

      emptyStage.destroy();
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
        { views: { v: { a: {} } }, panes: { a: { mount: ({ lmn }) => lmn("b") } } },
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
            mount: (/** @type {any} */ { lmn, bind, computed, scope }) => {
              const label = computed(() => `sub:${scope.window}`);
              return lmn("em", {
                do: (/** @type {Element} */ el) =>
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
              /** @type {import("../layar/src/layar.d.ts").PaneContext} */ {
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
      twinApp.destroy();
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
      app.view = "unknownView";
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
                const { lmn, bind } = ctx;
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
          panes: { h: { mount: ({ lmn }) => lmn("div", null, "hib") } },
        },
        {},
      );
      const hSpacer = document.createElement("div");
      hSpacer.style.height = "3000px";
      box.append(hSpacer, hibernatedTeardownStage);
      await wait(70);
      assertEq(hibernatedTeardownStage.inspect().counts.hibernated, 1);
      hibernatedTeardownStage.destroy();
      hSpacer.remove();
      stage.destroy();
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
            panes: { a: { mount: ({ lmn }) => lmn("div", null, "n") } },
          },
          {},
          { lanes: true },
        );
        assertEq(nativeStage.dataset.lanes, "native", "native lanes attribute");
        nativeStage.destroy();

        CSS.supports = () => false;
        const polyStage = lay(
          {
            views: { v: { a: { index: 0 } } },
            panes: {
              a: {
                mount: ({ lmn }) => lmn("div", { style: "height:80px" }, "p"),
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
        docWithVt.startViewTransition = (/** @type {() => void} */ cb) => {
          cb();
          return {
            finished: Promise.resolve(),
            ready: Promise.resolve(),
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
                  a: { mount: ({ lmn }) => lmn("div", null, "a") },
                  b: { mount: ({ lmn }) => lmn("div", null, "b") },
                },
              },
              {},
              { announce: true, transitions: true, lanes: true },
            )
          );
          box.append(animStage);
          await wait(30);
          animStage.view = "v2";
          await wait(30);
          animStage.destroy();
          animStage.remove();
        } finally {
          docWithVt.startViewTransition = origVt;
        }
        polyStage.destroy();
        polyStage.remove();
      } finally {
        CSS.supports = origSupports;
      }

      // SSR host adoption
      const ssrStage = lay({
        views: { v: { a: { index: 0 } } },
        panes: { a: { mount: ({ lmn }) => lmn("span", null, "adopted") } },
      });
      box.append(ssrStage);
      const existingHost = ssrStage.querySelector('[data-pane="a"]');
      assertEq(existingHost?.textContent, "adopted");
      ssrStage.destroy();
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
          mount: (/** @type {any} */ { lmn }) => lmn("span", null, "x"),
        };
      }
      const bigApp = lay({ views: { main: bigView }, panes: bigPanes });
      box.append(bigApp);
      assertEq(bigApp.querySelectorAll(":scope > [data-pane]").length, 1000);
      assertEq(bigApp.inspect().counts.mounted, 1000);
      bigApp.destroy();
      bigApp.remove();
      assertEq(box.querySelectorAll("[data-pane]").length, 0);
      box.remove();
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
  });

  await t.test("lay (CDP)", async (t) => {
    const pages = {
      "/lay.html":
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><style id="dyn"></style></head><body><div id="app"></div></body></html>',
      "/__cdp/lay.mjs": cdpModule(layBrowserUnit, { "/layar/src/layar.js": ["ar", "lay"] }),
    };

    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/lay.html", { coverageInclude: /^\/layar\/src\/lay\.js$/ });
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
          "edge: IntersectionObserver off-screen hibernation & animation pause",
          "viewportHibernationAndAnimationPause",
        ],
        [
          "edge: SSR host adoption & 1,000-pane scale mount & teardown",
          "ssrAdoptionAndThousandPaneScale",
        ],
      ]);

      const cov = await tab.closeTab();
      const stats = cov["layar/src/lay.js"];
      assert.ok(stats, "Expected V8 coverage entry for layar/src/lay.js");
      assert.ok(
        stats.linePct >= 95 && stats.funcPct >= 95 && stats.branchPct >= 90,
        `layar/src/lay.js coverage below gate: lines=${stats.linePct.toFixed(2)}% branches=${stats.branchPct.toFixed(2)}%`,
      );
    });
  });
});
