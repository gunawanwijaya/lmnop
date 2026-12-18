// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import { AREAS } from "../examples/demos/manifest.js";
import { withBrowser } from "./_lib.mjs";

const ALL_ROUTES = AREAS.flatMap((area) =>
  area.tabs.map((tab) => ({
    areaId: area.id,
    areaLabel: area.label,
    tabId: tab.id,
    tabLabel: tab.label,
    hasCss: Boolean(tab.css),
    hash: `#${area.id}/${tab.id}`,
  })),
);

test("examples SPA (CDP smoke)", async (t) => {
  await withBrowser({}, async ({ openTab }) => {
    const tab = await openTab("/examples/index.html", { coverage: false, autoReport: false });
    try {
      await tab.evalPage(`(() => {
        window.__exErrors = [];
        window.addEventListener("error", (e) => {
          window.__exErrors.push(String(e.error?.stack || e.message || e));
        });
        window.addEventListener("unhandledrejection", (e) => {
          window.__exErrors.push(String(e.reason?.stack || e.reason || e));
        });
        return true;
      })()`);

      for (const route of ALL_ROUTES) {
        await t.test(`route ${route.hash} mounts cleanly`, async () => {
          const result = await tab.evalPage(`(async () => {
            window.__exErrors.length = 0;
            const targetHash = ${JSON.stringify(route.hash)};
            const targetArea = ${JSON.stringify(route.areaId)};
            const targetTab = ${JSON.stringify(route.tabId)};
            if (location.hash !== targetHash) location.hash = targetHash;

            const deadline = performance.now() + 5000;
            while (performance.now() < deadline) {
              const stage = document.querySelector(".ex-stage");
              if (
                document.body.dataset.area === targetArea &&
                document.body.dataset.demo === targetTab &&
                stage &&
                stage.childElementCount > 0
              ) {
                break;
              }
              await new Promise((r) => setTimeout(r, 10));
            }
            await new Promise((r) => requestAnimationFrame(r));
            await new Promise((r) => setTimeout(r, 12));

            const stage = document.querySelector(".ex-stage");
            const stageText = stage?.textContent ?? "";
            const activeArea = document.querySelector(\`.ex-links a[aria-current="page"]\`)?.textContent ?? "";
            const activeSub = document.querySelector(\`.ex-subtabs button[aria-selected="true"]\`)?.textContent ?? "";
            return {
              area: document.body.dataset.area ?? "",
              demo: document.body.dataset.demo ?? "",
              childCount: stage?.childElementCount ?? 0,
              activeArea,
              activeSub,
              failedLoad: stageText.includes("Module pending or failed to load"),
              hasNullPre: [...(stage?.querySelectorAll("pre") ?? [])].some((p) => p.textContent?.trim() === "null"),
              windowErrors: [...window.__exErrors],
            };
          })()`);

          const cdpErrors = tab.takeExceptions();
          assert.deepEqual(
            cdpErrors,
            [],
            `CDP exceptions on ${route.hash}: ${cdpErrors.join("; ")}`,
          );
          assert.deepEqual(result.windowErrors, [], `Window errors on ${route.hash}`);
          assert.equal(result.area, route.areaId, `body[data-area] mismatch on ${route.hash}`);
          assert.equal(result.demo, route.tabId, `body[data-demo] mismatch on ${route.hash}`);
          assert.equal(
            result.activeArea,
            route.areaLabel,
            `active nav link mismatch on ${route.hash}`,
          );
          assert.equal(result.activeSub, route.tabLabel, `active subtab mismatch on ${route.hash}`);
          assert.equal(result.failedLoad, false, `demo module failed to load on ${route.hash}`);
          assert.equal(result.hasNullPre, false, `unexpected null <pre> output on ${route.hash}`);
          assert.ok(result.childCount > 0, `empty stage on ${route.hash}`);
        });
      }

      await t.test(
        "interactive regressions: da-plan offline, op-chat race, op-runtime P3 -> lmn, vis-graph/geo/shell",
        async () => {
          const res = await tab.evalPage(`(async () => {
            const waitFor = async (fn, ms = 4000) => {
              const end = performance.now() + ms;
              while (performance.now() < end) {
                const v = fn();
                if (v) return v;
                await new Promise((r) => setTimeout(r, 10));
              }
              return fn();
            };

            location.hash = "#da/da-plan";
            await waitFor(
              () =>
                document.body.dataset.demo === "da-plan" &&
                document.querySelectorAll(".ex-stage table tbody tr").length === 7,
            );
            const pre = document.querySelector(".ex-stage pre")?.textContent ?? "";
            const daPlan = {
              rows: document.querySelectorAll(".ex-stage table tbody tr").length,
              hasVis: Boolean(document.querySelector(".ex-stage da-vis")),
              hasColsKind: pre.includes('"kind": "cols"'),
            };

            location.hash = "#op/op-chat";
            const raceBtn = await waitFor(
              () =>
                document.body.dataset.demo === "op-chat" &&
                [...document.querySelectorAll(".ex-stage button")].find((b) =>
                  b.textContent?.includes("Simulate Fast-Type Race"),
                ),
            );
            raceBtn?.click();
            await waitFor(
              () =>
                (document.querySelector(".ex-stage .hud")?.textContent ?? "").includes(
                  "staleOverwrites=0",
                ) && document.querySelectorAll(".ex-stage .op-lane-row").length >= 3,
            );
            const opChat = {
              hud: document.querySelector(".ex-stage .hud")?.textContent ?? "",
              lanes: document.querySelectorAll(".ex-stage .op-lane-row").length,
            };

            location.hash = "#op/op-runtime";
            const p3Btn = await waitFor(
              () =>
                document.body.dataset.demo === "op-runtime" &&
                [...document.querySelectorAll(".ex-stage .seg-btn")].find((b) =>
                  b.textContent?.includes("P3"),
                ),
            );
            p3Btn?.click();
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            const t0 = performance.now();
            document.querySelector('.ex-links a[href="#lmn/lmn-dom"]')?.click();
            await waitFor(
              () =>
                document.body.dataset.demo === "lmn-dom" &&
                document.querySelector(".ex-stage svg.chart"),
              2500,
            );
            const elapsedMs = Math.round(performance.now() - t0);
            const { scheduler } = await import("/src/op/scheduler.js");
            const opToLmn = {
              demo: document.body.dataset.demo ?? "",
              elapsedMs,
              pressureAfter: scheduler.pressure(),
            };

            location.hash = "#vis/vis-gallery";
            const hasGeo = Boolean(
              await waitFor(
                () =>
                  document.body.dataset.demo === "vis-gallery" &&
                  document.querySelector('.ex-stage da-vis[data-vis-mode="geo"]'),
              ),
            );

            location.hash = "#vis/vis-primitives";
            const hasScopedCurPad = Boolean(
              await waitFor(
                () =>
                  document.body.dataset.demo === "vis-primitives" &&
                  document.querySelector('.ex-stage .cur-pad[data-davis="chart"]'),
              ),
            );

            location.hash = "#vis/vis-graph";
            const hasGraph = Boolean(
              await waitFor(
                () =>
                  document.body.dataset.demo === "vis-graph" &&
                  document.querySelector('.ex-stage [data-davis~="graph"]'),
              ),
            );
            const [btnPrev, btnJs, btnCss] = [...document.querySelectorAll(".ex-views .ex-view-btn")];
            btnJs?.click();
            const jsLen = Number(
              await waitFor(() => {
                const n = document.querySelector(".ex-code-pre")?.textContent?.length ?? 0;
                return n > 100 ? n : 0;
              }),
            );
            btnCss?.click();
            const cssLen = Number(
              await waitFor(() => {
                const n = document.querySelector(".ex-code-pre")?.textContent?.length ?? 0;
                return n > 50 && n !== jsLen ? n : 0;
              }),
            );
            btnPrev?.click();

            const darkRadio = /** @type {HTMLInputElement | null} */ (
              document.querySelector('#ex-theme input[value="dark"]')
            );
            if (darkRadio) {
              darkRadio.checked = true;
              darkRadio.dispatchEvent(new Event("change", { bubbles: true }));
            }
            const themeApplied = document.documentElement.dataset.theme ?? "";
            return {
              daPlan,
              opChat,
              opToLmn,
              visAndShell: { hasGeo, hasScopedCurPad, hasGraph, jsLen, cssLen, themeApplied },
            };
          })()`);

          const cdpErrors = tab.takeExceptions();
          assert.deepEqual(
            cdpErrors,
            [],
            `CDP exceptions in interactive checks: ${cdpErrors.join("; ")}`,
          );
          assert.equal(res.daPlan.rows, 7, "da-plan should render 7 offline daily rows");
          assert.equal(res.daPlan.hasVis, true, "da-plan should mount da-vis corridor");
          assert.equal(res.daPlan.hasColsKind, true, "da-plan should populate VisFrame metadata");
          assert.ok(
            res.opChat.hud.includes("staleOverwrites=0"),
            `Expected 0 stale overwrites: ${res.opChat.hud}`,
          );
          assert.ok(
            res.opChat.lanes >= 3,
            `Expected >= 3 lane waterfall rows, got ${res.opChat.lanes}`,
          );
          assert.equal(res.opToLmn.demo, "lmn-dom", "expected transition to lmn-dom");
          assert.ok(
            res.opToLmn.elapsedMs < 1500,
            `op-runtime -> lmn-dom transition too slow: ${res.opToLmn.elapsedMs}ms`,
          );
          assert.equal(
            res.opToLmn.pressureAfter,
            0,
            "op-runtime teardown must reset global scheduler pressure to 0",
          );
          assert.equal(res.visAndShell.hasGeo, true, "vis-gallery should mount geo flight map");
          assert.equal(
            res.visAndShell.hasScopedCurPad,
            true,
            "vis-primitives .cur-pad must carry data-davis=chart",
          );
          assert.equal(
            res.visAndShell.hasGraph,
            true,
            "vis-graph should mount [data-davis~=graph]",
          );
          assert.ok(res.visAndShell.jsLen > 100, "shell JS viewer should fetch demo source");
          assert.ok(res.visAndShell.cssLen > 50, "shell CSS viewer should fetch vis-graph.css");
          assert.equal(
            res.visAndShell.themeApplied,
            "dark",
            "shell theme radio should update data-theme",
          );
        },
      );
    } finally {
      await tab.closeTab();
    }
  });
});
