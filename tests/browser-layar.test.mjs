// @ts-check
import { ar, lay } from "../layar/src/layar.js";

/**
 * @param {unknown} actual
 * @param {unknown} expected
 * @param {string} [msg]
 */
function assertEq(actual, expected, msg = "") {
  if (!Object.is(actual, expected)) {
    throw new Error(`Assertion failed (${msg}): ${String(actual)} !== ${String(expected)}`);
  }
}

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeMount() {
  const box = document.createElement("div");
  document.body.append(box);
  return box;
}

async function testEmptyAndBlockedUnsafeUrls() {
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
}

async function testPreBootViewSupersessionRace() {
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
  await sleep(65);
  assertEq(raceApp.querySelectorAll(":scope > [data-pane]").length, 1, "0 zombie slow panes");
  raceApp.destroy();
  box.remove();
}

async function testStageLifecycleSwapCssMorphAndSsrAdopt() {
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
  await sleep(25);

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
  await sleep(15);
  app.scope.lateKey = "v2";
  await sleep(15);
  assertEq(dynamicReadValue, "v2");

  const beforeGhost = ghostRefreshes;
  await app.refresh("ghost:pane[0]");
  await app.refresh();
  assertEq(ghostRefreshes - beforeGhost >= 2, true);

  assertEq(app.querySelectorAll(":scope > [data-pane]").length, 3);
  assertEq(app.view, "viewOps");
  app.view = "unknownViewIgnored";
  app.scope.window = "1h";
  await sleep(10);

  app.view = "viewKiosk";
  await sleep(20);
  assertEq(app.querySelectorAll(":scope > [data-pane]").length, 1);
  assertEq(
    /** @type {HTMLElement | null} */ (app.querySelector("figure.lay-chart"))?.dataset.compact,
    "true",
  );

  const dynStyle = /** @type {HTMLElement} */ (document.getElementById("dyn"));
  dynStyle.textContent = "lay-ar.css-morph { --lay-view: viewOps; width: 600px; }";
  app.classList.add("css-morph");
  app.style.width = "620px";
  await sleep(40);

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

  // Reparenting survives microtask; genuine removal triggers disconnectedCallback teardown
  const wrap = document.createElement("div");
  box.append(wrap);
  wrap.append(app);
  await sleep(10);
  wrap.remove();
  await sleep(20);

  const app2 = lay(subSpec, {}, { signal: extCtrl.signal });
  box.append(app2);
  await app2.ready;
  extCtrl.abort();
  box.remove();
}

async function testThousandPaneScaleMountAndTeardown() {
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
}

async function testFetchEvictionAndResolveSerial() {
  const origFetch = globalThis.fetch;
  let flakyHits = 0;
  globalThis.fetch = async (input, init) => {
    const u = String(input);
    if (u.includes("/flaky.json")) {
      flakyHits += 1;
      if (flakyHits === 1) return new Response("err", { status: 503 });
      return new Response(JSON.stringify({ views: { v: {} } }), { status: 200 });
    }
    if (u.includes("/evict-")) {
      return new Response('{"views":{},"panes":{}}', { status: 200 });
    }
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
}

export async function runSuite() {
  await Promise.all([
    testEmptyAndBlockedUnsafeUrls(),
    testPreBootViewSupersessionRace(),
    testStageLifecycleSwapCssMorphAndSsrAdopt(),
    testThousandPaneScaleMountAndTeardown(),
  ]);
  // Run global fetch mock sequentially so it never intercepts sibling tests
  await testFetchEvictionAndResolveSerial();
  return { ok: true, units: 5 };
}
