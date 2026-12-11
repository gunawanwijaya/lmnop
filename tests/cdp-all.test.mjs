// @ts-check
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { ssr } from "../src/ssr.js";
import { computeV8Coverage, withChromiumBrowser } from "./_cdp.mjs";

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
      use: "/layar/widgets/heartbeat-pill.js",
      state: { service: "01-sla", up: true, rps: 42.5 },
    },
    chart: {
      use: "/layar/widgets/chart-line.js",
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

test("real Chromium CDP (parallel Promise.all): lmn + lay atomic browser suites (>=95% V8 cov)", async () => {
  ssr.tpl(
    "ssr-card",
    '<template><article class="ssr-card"><h3 data-lmn="title"></h3><span data-lmn="price"></span></article></template>',
  );
  const serverHtml = String(
    ssr("#ssr-card", {
      id: "hydrated-card-1",
      "data-ssr": true,
      do(_el, { title, price }) {
        ssr(title, null, "Kopi Tubruk");
        ssr(price, null, "Rp 15.000");
      },
    }),
  );

  const LMN_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"></head><body>
  <svg hidden>
    <symbol id="icon-bolt" viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></symbol>
  </svg>
  <template id="tpl-pair"><div class="pair"><i class="ic" data-lmn="icon"></i><i class="ic" data-lmn="icon"></i></div></template>
  <template id="tpl-mixed">prefix<span>inner</span></template>
  <template id="shimmer-card">
    <article class="card" data-loading>
      <img data-lmn="thumb"><h3 data-lmn="title">placeholder</h3>
      <span data-lmn="price"></span><span data-lmn="price"></span>
    </article>
  </template>
  <div id="ssr-mount">${serverHtml}</div>
  <iframe id="sandbox-frame" src="/frame.html"></iframe>
</body></html>`;

  const FRAME_PAGE = `<!doctype html><html><body>
    <div id="frame-box"><span data-lmn="label"></span></div>
    <div id="frame-box-2"><span data-lmn="label"></span></div>
    <template id="frame-tpl"><section class="in-frame">frame</section></template>
  </body></html>`;

  const LAY_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style id="dyn"></style></head><body><div id="app"></div></body></html>`;

  const pages = {
    "/lmn.html": LMN_PAGE,
    "/frame.html": FRAME_PAGE,
    "/lay.html": LAY_PAGE,
    "/shapes/sla.layar.json": REMOTE_SHAPE,
    "/slow-widget.js": `
      await new Promise((r) => setTimeout(r, 45));
      export default ({ lmn }) => lmn("div", { class: "slow" }, "slow");
    `,
  };

  await withChromiumBrowser(pages, async ({ openTab }) => {
    const runLmnTab = async () => {
      const tab = await openTab("/lmn.html");
      const out = await tab.callModule("/tests/browser-lmnop.test.mjs");
      assert.deepEqual(out, { ok: true, units: 6 });

      const covEntry = await tab.takeCoverage("/src/lmn.js");
      assert.ok(covEntry, "Expected V8 coverage entry for /src/lmn.js");
      const src = await readFile(resolve(process.cwd(), "src/lmn.js"), "utf8");
      const stats = computeV8Coverage(src, covEntry);
      console.log(
        `[cdp:cov] src/lmn.js | lines=${stats.linePct.toFixed(2)}% | branches=${stats.branchPct.toFixed(2)}% | funcs=${stats.funcPct.toFixed(2)}% | uncovered=[${stats.uncoveredLineNums.join(",")}]`,
      );
      assert.ok(
        stats.linePct >= 95 && stats.funcPct >= 95 && stats.branchPct >= 90,
        `src/lmn.js coverage below gate`,
      );
      await tab.closeTab();
    };

    const runLayTab = async () => {
      const tab = await openTab("/lay.html");
      const out = await tab.callModule("/tests/browser-layar.test.mjs");
      assert.deepEqual(out, { ok: true, units: 5 });

      const covEntry = await tab.takeCoverage("/layar/src/lay.js");
      assert.ok(covEntry, "Expected V8 coverage entry for /layar/src/lay.js");
      const src = await readFile(resolve(process.cwd(), "layar/src/lay.js"), "utf8");
      const stats = computeV8Coverage(src, covEntry);
      console.log(
        `[cdp:cov] layar/src/lay.js | lines=${stats.linePct.toFixed(2)}% | branches=${stats.branchPct.toFixed(2)}% | funcs=${stats.funcPct.toFixed(2)}% | uncovered=[${stats.uncoveredLineNums.join(",")}]`,
      );
      assert.ok(
        stats.linePct >= 95 && stats.funcPct >= 95 && stats.branchPct >= 90,
        `layar/src/lay.js coverage below gate`,
      );
      await tab.closeTab();
    };

    await Promise.all([runLmnTab(), runLayTab()]);
  });
});
