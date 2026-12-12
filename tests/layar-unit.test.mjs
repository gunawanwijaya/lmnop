// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import { ar } from "../layar/src/ar.js";
import { op } from "../src/op.js";
import { arHarness, cdpModule, runCdpUnits, sleep, withBrowser } from "./_lib.test.mjs";

const REMOTE_SHAPE = JSON.stringify({
  views: {
    viewOps: {
      $display: "grid",
      pill: { index: 0, showLatency: true },
      chart: { index: 1, compact: false, showThreshold: true },
      "ghost:pane[0]": { index: 2 },
    },
    viewKiosk: {
      $display: "flex",
      chart: { compact: true, showThreshold: false },
    },
  },
  panes: {
    pill: {
      use: "/extensions/layar/heartbeat-pill.js",
      state: { service: "01-sla", up: true, rps: 42.5 },
    },
    chart: {
      use: "/extensions/layar/chart-line.js",
      state: {
        title: "Breach p90",
        threshold: 0.12,
        points: [
          { x: 1, y: 0.08 },
          { x: 2, y: 0.14 },
        ],
      },
    },
  },
});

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
    async emptyAndBlockedUrls() {
      let errThrown = false;
      try {
        lay([]);
      } catch (e) {
        errThrown = e instanceof TypeError;
      }
      assertEq(errThrown, true, "empty sources throws TypeError");

      let blockedUnsafe = false;
      try {
        await lay({
          views: { v: { x: {} } },
          panes: { x: { use: "data:text/javascript,export default ()=>{}" } },
        }).ready;
      } catch (e) {
        blockedUnsafe = e instanceof TypeError;
      }
      assertEq(blockedUnsafe, true, "data: URL blocked");

      const emptyApp = lay({ views: {}, panes: {} });
      await emptyApp.ready;
      emptyApp.destroy();
    },

    async preBootSupersessionRace() {
      const box = makeMount();
      const raceApp = lay({
        views: {
          viewSlow: { slowPane: { index: 0 }, fastPane: { index: 1 } },
          viewFast: { fastPane: { index: 0 } },
        },
        panes: {
          slowPane: { use: "/slow-widget.js" },
          fastPane: { use: ({ lmn }) => lmn("span", null, "fast") },
        },
      });
      box.append(raceApp);
      raceApp.view = "viewFast";
      await raceApp.ready;
      await wait(65);
      assertEq(raceApp.querySelectorAll(":scope > [data-pane]").length, 1, "0 zombie slow panes");
      raceApp.destroy();
      box.remove();
    },

    async stageLifecycleSwapCssMorphAndSsrAdopt() {
      const box = makeMount();
      const subSpec = {
        views: { v: { sub: { index: 0 } } },
        panes: {
          sub: {
            use: (/** @type {any} */ { lmn, bind, scope }) =>
              lmn("em", {
                do: (/** @type {Element} */ el) =>
                  bind(
                    () => scope.window,
                    (/** @type {unknown} */ w) => {
                      el.textContent = String(w);
                    },
                  ),
              }),
          },
        },
      };

      const preAborted = new AbortController();
      preAborted.abort();
      await lay(subSpec, {}, { signal: preAborted.signal }).ready;

      const extCtrl = new AbortController();
      let emitted = 0;
      let ghostRefreshes = 0;
      let scopeHookRuns = 0;
      let eventTargetBoundOk = false;
      let dynamicReadValue = "";

      const app = lay(
        [
          "/shapes/sla.layar.json?v=2",
          JSON.parse(
            '{"views":{"__proto__":{},"viewOps":{"pill":{"index":0,"showLatency":true}}},"panes":{"__proto__":{},"pill":{"state":{"rps":50}}}}',
          ),
        ],
        {
          $scope: [
            ar.url("/", { service: "01-sla", window: "15m" }),
            ({ bind, scope }) => {
              bind(() => {
                void scope.window;
                scopeHookRuns += 1;
              });
            },
          ],
          pill: [
            (
              /** @type {import("../layar/src/layar.d.ts").PaneContext} */ {
                on,
                emit,
                state,
                scope,
                bind,
              },
            ) => {
              state.addEventListener("noop", () => {});
              eventTargetBoundOk = true;
              const subAc = new AbortController();
              bind(
                () => scope.window,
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
              on("ping", () => {
                emitted += 1;
              });
              emit("ping", { ok: true });
            },
          ],
          "ghost:pane[0]": ar(() => {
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
          scope: { service: "01-sla", window: "15m", lateKey: "v1" },
          signal: extCtrl.signal,
        },
      );

      const ssrSection = document.createElement("section");
      ssrSection.setAttribute("data-pane", "pill");
      app.append(ssrSection);

      box.replaceChildren(app);
      await app.ready;
      await wait(25);

      const twinApp = lay("/shapes/sla.layar.json?v=2");
      box.append(twinApp);
      await twinApp.ready;
      const gradIds = [...box.querySelectorAll("linearGradient")].map((g) => g.id);
      assertEq(
        new Set(gradIds).size === gradIds.length && gradIds.length >= 2,
        true,
        "unique SVG gradient IDs",
      );
      twinApp.destroy();
      twinApp.remove();

      await app.swap("pill", ({ lmn, state, scope, bind }) => {
        bind(() => {
          if (state.unlocked) dynamicReadValue = String(scope.lateKey ?? "");
        });
        state.unlocked = true;
        return lmn("span", null, "pill-v2");
      });
      await wait(15);
      app.scope.lateKey = "v2";
      await wait(15);
      assertEq(dynamicReadValue, "v2");

      const beforeGhost = ghostRefreshes;
      await app.refresh("ghost:pane[0]");
      await app.refresh();
      assertEq(ghostRefreshes - beforeGhost >= 2, true);

      assertEq(app.querySelectorAll(":scope > [data-pane]").length, 3);
      assertEq(app.view, "viewOps");
      app.view = "unknownViewIgnored";
      app.scope.window = "1h";
      await wait(10);

      app.view = "viewKiosk";
      await wait(20);
      assertEq(app.querySelectorAll(":scope > [data-pane]").length, 1);
      assertEq(
        /** @type {HTMLElement | null} */ (app.querySelector("figure.lay-chart"))?.dataset.compact,
        "true",
      );

      const dynStyle = /** @type {HTMLElement} */ (document.getElementById("dyn"));
      dynStyle.textContent = "lay-ar.css-morph { --lay-view: viewOps; width: 600px; }";
      app.classList.add("css-morph");
      app.style.width = "620px";
      await wait(40);

      await app.swap("chart", subSpec);
      assertEq(app.querySelector("lay-ar em")?.textContent, "1h");

      let cleaned = false;
      await app.swap("chart", () => () => {
        cleaned = true;
      });
      assertEq(app.querySelector('[data-pane="chart"]')?.children.length, 0);
      await app.swap("chart", ({ host }) => {
        host.textContent = "imperative";
      });
      assertEq(cleaned, true);
      await app.swap("newInactivePane", ({ lmn }) => lmn("b", null, "x"));
      await app.swap("__proto__", ({ lmn }) => lmn("b", null, "blocked"));

      assertEq(eventTargetBoundOk, true);
      assertEq(scopeHookRuns >= 2, true);
      assertEq(emitted, 2);

      const wrap = document.createElement("div");
      box.append(wrap);
      wrap.append(app);
      await wait(10);
      wrap.remove();
      await wait(20);

      const app2 = lay(subSpec, {}, { signal: extCtrl.signal });
      box.append(app2);
      await app2.ready;
      extCtrl.abort();
      box.remove();
    },

    async thousandPaneScaleMountAndTeardown() {
      const box = makeMount();
      /** @type {Record<string, any>} */
      const bigPanes = {};
      /** @type {Record<string, any>} */
      const bigView = { $display: "grid" };
      for (let i = 0; i < 1000; i += 1) {
        bigView[`p${i}`] = { index: i };
        bigPanes[`p${i}`] = { use: (/** @type {any} */ { lmn }) => lmn("span", null, "x") };
      }
      const bigApp = lay({ views: { main: bigView }, panes: bigPanes });
      box.append(bigApp);
      await bigApp.ready;
      assertEq(bigApp.querySelectorAll(":scope > [data-pane]").length, 1000);
      bigApp.destroy();
      bigApp.remove();
      assertEq(box.querySelectorAll("[data-pane]").length, 0);
      box.remove();
    },

    async fetchEvictionAndResolveSerial() {
      const origFetch = globalThis.fetch;
      let flakyHits = 0;
      globalThis.fetch = async (input, init) => {
        const u = String(input);
        if (u.includes("/flaky.json")) {
          flakyHits += 1;
          if (flakyHits === 1) return new Response("err", { status: 503 });
          return new Response(JSON.stringify({ views: { v: {} } }), { status: 200 });
        }
        if (u.includes("/evict-")) return new Response('{"views":{},"panes":{}}', { status: 200 });
        return origFetch(input, init);
      };
      try {
        let firstFlakyFailed = false;
        try {
          await lay("/flaky.json?v=1").ready;
        } catch {
          firstFlakyFailed = true;
        }
        assertEq(firstFlakyFailed, true);

        const resolvedApp = lay(
          "flaky-alias",
          {},
          { resolve: (u) => (u === "flaky-alias" ? "/flaky.json?v=1" : u) },
        );
        await resolvedApp.ready;
        resolvedApp.destroy();
        assertEq(flakyHits, 2);

        const evictUrls = Array.from({ length: 130 }, (_, i) => `/evict-${i}.json`);
        const evictApp = lay(evictUrls);
        await evictApp.ready;
        evictApp.destroy();
      } finally {
        globalThis.fetch = origFetch;
      }
    },
  };
}

test("layar (unit)", async (t) => {
  await t.test("ar (Node)", async (t) => {
    await t.test(
      "negative/positive: validation, pre-abort, plain/null-proto commits, __proto__ guard",
      async () => {
        assert.throws(() => ar(/** @type {any} */ (null)), TypeError);
        assert.throws(() => ar.limit(0), TypeError);
        assert.throws(() => ar.limit(-1), TypeError);
        assert.equal(ar.limit(), Number.POSITIVE_INFINITY);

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

        await sleep(10);
        assert.equal(state.plain, 7);
        assert.equal(/** @type {any} */ ({}).polluted, undefined);
        await ctx.refresh();
        assert.equal(state.nullProto, 9);
        await ctx.refresh();
        assert.equal(status.phase, "error");
        await ctx.refresh();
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
        await sleep(15);
        scope.service = "billing";
        await sleep(15);
        assert.deepEqual(seen, ["sla", "billing"]);
        ac.abort();

        const multiAc = new AbortController();
        const multi = arHarness(multiAc.signal);
        ar(() => ({ multiA: multi.state.multiA + 1 }))(multi.ctx);
        ar(() => ({ multiB: multi.state.multiB + 10 }))(multi.ctx);
        await sleep(10);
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
        await sleep(25);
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

    await t.test("edge: ar.limit(max) FIFO pool & aborted queued beat elision", async () => {
      const prevLim = ar.limit(2);
      try {
        const poolAc = new AbortController();
        const abortQueuedAc = new AbortController();
        let inflightNow = 0;
        let peakInflight = 0;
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
        assert.equal(abortedQueuedRan, false);
        poolAc.abort();
      } finally {
        ar.limit(prevLim);
      }
    });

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
      "edge: dynamic heartbeat, backoff, visibilitychange pause & catch-up",
      async () => {
        const docBus = new EventTarget();
        let visState = "visible";
        Object.defineProperty(docBus, "visibilityState", { get: () => visState });
        const prevDoc = globalThis.document;
        // @ts-expect-error mock minimal document
        globalThis.document = docBus;

        const ac = new AbortController();
        try {
          const { ctx, state, status } = arHarness(ac.signal);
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

          await sleep(140);
          assert.equal(seenErrors.length, 2);
          assert.equal(state.count >= 2, true);

          visState = "hidden";
          docBus.dispatchEvent(new Event("visibilitychange"));
          visState = "visible";
          docBus.dispatchEvent(new Event("visibilitychange"));

          visState = "hidden";
          docBus.dispatchEvent(new Event("visibilitychange"));
          await sleep(30);
          visState = "visible";
          docBus.dispatchEvent(new Event("visibilitychange"));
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
      "positive/edge: ar.url coercion, path-param elision, popstate reset, push mode",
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

          const savedHist = globalThis.history;
          // @ts-expect-error zero-history branch
          globalThis.history = undefined;
          ar.url(
            "/d/:service",
            { service: "sla", limit: 5, live: false },
            { url: "http://localhost/d/init?limit=12&live=true&extra=yes", passthrough: true },
          )({ scope: urlScope, bind: urlBind, signal: urlAc.signal });
          assert.equal(urlScope.service, "init");
          assert.equal(urlScope.limit, 12);
          assert.equal(urlScope.extra, "yes");
          globalThis.history = savedHist;

          ar.url("/d/:service", { service: "sla", limit: 5, live: false })({
            scope: urlScope,
            bind: urlBind,
            signal: urlAc.signal,
          });
          assert.equal(urlScope.service, "gateway");
          assert.equal(urlScope.limit, 5);
          assert.equal(urlScope.live, true);
          assert.equal(urlScope.rogue, undefined);

          urlScope.limit = 50;
          await sleep(10);
          assert.equal(histCalls.at(-1)?.mode, "replace");
          assert.equal(locState.search.includes("limit=50"), true);
          assert.equal(locState.search.includes("service="), false);

          const beforeBack = histCalls.length;
          updateLoc("http://localhost/d/rag");
          winBus.dispatchEvent(new Event("popstate"));
          await sleep(10);
          assert.equal(urlScope.service, "rag");
          assert.equal(urlScope.limit, 5);
          assert.equal(urlScope.live, false);
          assert.equal(histCalls.length, beforeBack);

          urlScope.limit = 25;
          await sleep(10);
          urlScope.limit = 5;
          await sleep(10);
          assert.equal(locState.search.includes("limit="), false);

          ar.url(
            undefined,
            { tab: "overview" },
            { history: "push" },
          )({
            scope: urlScope,
            bind: urlBind,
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
      "/shapes/sla.layar.json": REMOTE_SHAPE,
      "/slow-widget.js": `
        await new Promise((r) => setTimeout(r, 45));
        export default ({ lmn }) => lmn("div", { class: "slow" }, "slow");
      `,
      "/__cdp/lay.mjs": cdpModule(layBrowserUnit, { "/layar/src/layar.js": ["ar", "lay"] }),
    };

    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/lay.html", { coverageInclude: /^\/layar\/src\/lay\.js$/ });
      await runCdpUnits(t, tab, "/__cdp/lay.mjs", [
        ["negative: empty sources, data: URL blocked, empty views", "emptyAndBlockedUrls"],
        ["edge: pre-boot view supersession race (0 zombies)", "preBootSupersessionRace"],
        [
          "positive: lifecycle, SSR adopt, SVG gradients, swap, CSS morph",
          "stageLifecycleSwapCssMorphAndSsrAdopt",
        ],
        ["edge: 1,000-pane scale mount & teardown", "thousandPaneScaleMountAndTeardown"],
        ["edge: fetch 503 retry, resolve(), 130-URL eviction", "fetchEvictionAndResolveSerial"],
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
