// @ts-check
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { da, OPEN_TAG } from "../davis/src/da.js";
import { beginFragment, renderMarkdownTable, syncFileMarkers } from "../scripts/sync-readme.mjs";
import { cdpModule, flushBenchTables, recordReport, sleep, withBrowser } from "./_lib.test.mjs";

/** @param {{ da: typeof import("../davis/src/da.js").da, vis: any }} deps */
function visBrowserStress({ da, vis }) {
  /** @param {number} ms */
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const getStage = () => {
    const el = document.getElementById("stage");
    if (!el) throw new Error("Missing #stage mount");
    return el;
  };

  return {
    async compactionTeardownRace() {
      const stage = getStage();
      vis.budget({
        maxTotalPoints: 10_000_000,
        maxInteractiveCharts: 6,
        maxInteractivePoints: 512,
        passivePoints: 256,
        frameBudgetMs: 8,
      });

      for (let wave = 0; wave < 60; wave += 1) {
        const charts = [];
        for (let c = 0; c < 16; c += 1) {
          const plan = da(
            {
              version: 1,
              nodes: {
                s: { op: "source", bind: "feed", schema: { t: "f32", v: "f32" } },
                p: { op: "pack", from: "s", cols: ["t", "v"], precision: "f32" },
              },
              outputs: { out: "p" },
            },
            {
              sources: {
                feed: async function* () {
                  for (let b = 0; b < 8; b += 1) {
                    const batch = new Array(300);
                    for (let i = 0; i < 300; i += 1) {
                      batch[i] = { t: b * 300 + i, v: Math.sin(i * 0.1 + c) * 40 };
                    }
                    yield batch;
                    if (b % 2 === 1) await wait(0);
                  }
                },
              },
            },
            { batchRows: 300 },
          );
          charts.push(vis.line(plan.stream("out"), { windowX: 120 }));
        }

        stage.replaceChildren(...charts);
        if (wave % 2 === 0) await wait(2);
        else await new Promise((r) => queueMicrotask(() => r(undefined)));
      }

      stage.replaceChildren();
      await wait(80);
      return vis.telemetry.snapshot();
    },

    async globalCap14M() {
      const stage = getStage();
      stage.style.display = "grid";
      stage.style.gridTemplateColumns = "repeat(4, 240px)";

      vis.budget({
        maxTotalPoints: 10_000_000,
        maxInteractiveCharts: 12,
        maxInteractivePoints: 1_000_000,
        passivePoints: 2048,
        frameBudgetMs: 8,
      });

      let peakLive = 0;
      const onSample = (/** @type {any} */ e) => {
        if (e.detail.total_points_live > peakLive) peakLive = e.detail.total_points_live;
      };
      vis.telemetry.addEventListener("sample", onSample);

      const CHARTS = 18;
      const BATCH = 30_000;
      const BATCHES = 26;
      const els = Array.from({ length: CHARTS }, (_, i) => {
        const el = vis.line(null, { label: `cap-${i}` });
        stage.appendChild(el);
        return el;
      });

      const templateY = new Float32Array(BATCH);
      for (let i = 0; i < BATCH; i += 1) templateY[i] = Math.sin(i * 0.03) * 100;

      for (let b = 0; b < BATCHES; b += 1) {
        const slab = new Float32Array(BATCH * 2);
        for (let i = 0; i < BATCH; i += 1) {
          slab[i] = b * BATCH + i;
          slab[BATCH + i] = templateY[i];
        }
        for (let c = 0; c < CHARTS; c += 1) {
          els[c].push(
            /** @type {any} */ ({
              [vis.FRAME_TAG]: true,
              kind: "cols",
              shape: [2, BATCH],
              data: slab,
              origins: new Float64Array([0, 0]),
            }),
          );
        }
        const snap = vis.telemetry.snapshot();
        const live = Number(snap.total_points_live);
        if (live > peakLive) peakLive = live;
        if (b % 4 === 0) await wait(0);
      }

      const mid = vis.telemetry.snapshot();
      vis.telemetry.removeEventListener("sample", onSample);
      stage.replaceChildren();
      await wait(30);
      const end = vis.telemetry.snapshot();
      return { peakLive, mid, end };
    },

    async warmupGrid() {
      const stage = getStage();
      const el = vis.grid(
        da.frame(
          [
            [1, -1],
            [-0.5, 1],
          ],
          { kind: "grid" },
        ),
      );
      stage.appendChild(el);
      await el.done;
      stage.replaceChildren();
      await wait(30);
    },

    async churn50Cycles() {
      const stage = getStage();
      const sync = vis.syncCursor();

      for (let round = 0; round < 50; round += 1) {
        const els = [];
        for (let k = 0; k < 15; k += 1) {
          const f = da.frame([
            Float64Array.from({ length: 600 }, (_, i) => i),
            Float64Array.from({ length: 600 }, (_, i) => Math.sin(i * 0.05 + k)),
          ]);
          els.push(vis.line(f, { sync, windowX: 150 }));
        }
        stage.replaceChildren(...els);
        els[14].activate();
        els[0]
          .querySelector(".davis-vis-stage")
          ?.dispatchEvent(new WheelEvent("wheel", { deltaX: 35, bubbles: true, cancelable: true }));
        els[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        if (round % 5 === 0) await wait(4);
      }

      stage.replaceChildren();
      await wait(40);
      return {
        snap: vis.telemetry.snapshot(),
        liveTags: document.querySelectorAll("da-vis").length,
      };
    },

    async slidingIdleFrameP95() {
      const stage = getStage();
      const ctrl = new AbortController();

      const app = vis.area(
        da.frame([
          Float64Array.from({ length: 300 }, (_, i) => i),
          Float64Array.from({ length: 300 }, (_, i) => 10 + Math.sin(i * 0.1)),
          Float64Array.from({ length: 300 }, (_, i) => 20 + Math.cos(i * 0.1)),
        ]),
      );
      const self = vis.line(
        vis.telemetry.stream({
          metric: "points",
          sampleMs: 50,
          heartbeatMs: 150,
          signal: ctrl.signal,
        }),
        { windowX: 1.0 },
      );
      stage.replaceChildren(app, self);
      await app.done;
      await wait(100);

      const r0 = vis.telemetry.snapshot().vis_points_retained;
      await wait(750);
      const end = vis.telemetry.snapshot();

      ctrl.abort();
      stage.replaceChildren();
      await wait(30);
      return { r0, r1: end.vis_points_retained, p95: end.vis_frame_p95_ms };
    },
  };
}

test("davis (bench)", async (t) => {
  t.after(flushBenchTables);
  beginFragment("bench-davis-vis.md");
  beginFragment("bench-davis-da.md");

  /** @type {Array<{ Gate: string, Status: string, Detail: string }>} */
  const visRows = [];
  /** @type {Array<{ Gate: string, Status: string, Detail: string }>} */
  const daRows = [];

  await t.test("vis (CDP -> bench-davis-vis.md)", async (t) => {
    const pages = {
      "/__stress.html": '<!doctype html><meta charset="utf-8"><div id="stage"></div>',
      "/__cdp/davis-stress.mjs": cdpModule(visBrowserStress, {
        "/davis/src/davis.js": ["da", "vis"],
      }),
    };

    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/__stress.html", { coverage: false });
      const mod = "/__cdp/davis-stress.mjs";

      await t.test("1. CDP 60x16 Compaction Teardown Race", async () => {
        const t0 = performance.now();
        /** @type {any} */
        const res = await tab.callModule(mod, "compactionTeardownRace");
        assert.equal(res.vis_charts_mounted, 0, `Mounted leak: ${res.vis_charts_mounted}`);
        assert.equal(
          res.vis_points_retained,
          0,
          `Retained points leak: ${res.vis_points_retained}`,
        );
        assert.equal(res.da_points_inflight, 0, `Inflight points leak: ${res.da_points_inflight}`);
        assert.equal(res.da_plans_active, 0, `Active plans leak: ${res.da_plans_active}`);
        visRows.push({
          Gate: "1. CDP 60x16 Compaction Teardown Race",
          Status: "PASS",
          Detail: `${(performance.now() - t0).toFixed(0)}ms | compactions=${res.gov_compactions_total} | leaked=0`,
        });
      });

      await t.test("2. CDP 14.04M -> 10M Global Cap", async () => {
        const t0 = performance.now();
        /** @type {any} */
        const cap = await tab.callModule(mod, "globalCap14M");
        assert.ok(cap.peakLive <= 10_000_000, `Global 10M cap breached: ${cap.peakLive}`);
        assert.equal(cap.mid.vis_charts_interactive, 12);
        assert.equal(cap.mid.vis_charts_passive, 6);
        assert.equal(cap.end.vis_points_retained, 0);
        assert.equal(cap.end.vis_charts_mounted, 0);
        visRows.push({
          Gate: "2. CDP 14.04M -> 10M Global Cap",
          Status: "PASS",
          Detail: `${(performance.now() - t0).toFixed(0)}ms | peak=${cap.peakLive.toLocaleString()}/10M | tiers=12/6`,
        });
      });

      await t.test("3. CDP 50x Churn Post-GC Leak Gate", async () => {
        const t0 = performance.now();
        await tab.callModule(mod, "warmupGrid");
        const before = await tab.snapshotMetrics(true);
        /** @type {any} */
        const afterSnap = await tab.callModule(mod, "churn50Cycles");
        const after = await tab.snapshotMetrics(true);

        const listenerDelta = after.JSEventListeners - before.JSEventListeners;
        const heapDeltaMiB = (after.JSHeapUsedSize - before.JSHeapUsedSize) / 1_048_576;

        assert.equal(afterSnap.liveTags, 0, `Orphaned <da-vis> elements: ${afterSnap.liveTags}`);
        assert.equal(afterSnap.snap.vis_charts_mounted, 0);
        assert.equal(afterSnap.snap.vis_points_retained, 0);
        assert.ok(listenerDelta <= 0, `Leaked JSEventListeners: +${listenerDelta}`);
        assert.ok(heapDeltaMiB < 2.5, `Post-GC V8 heap grew by ${heapDeltaMiB.toFixed(2)} MiB`);
        visRows.push({
          Gate: "3. CDP 50x Churn Post-GC Leak Gate",
          Status: "PASS",
          Detail: `${(performance.now() - t0).toFixed(0)}ms | listeners=${listenerDelta >= 0 ? "+" : ""}${listenerDelta} | heapDelta=${heapDeltaMiB.toFixed(2)} MiB`,
        });
      });

      await t.test("4. CDP Sliding Idle + Frame P95", async () => {
        const t0 = performance.now();
        /** @type {any} */
        const soak = await tab.callModule(mod, "slidingIdleFrameP95");
        assert.equal(soak.r0, 300);
        assert.equal(soak.r1, 300);
        assert.ok(soak.p95 <= 8.0, `Frame p95 exceeded 8.0ms budget: ${soak.p95}ms`);
        visRows.push({
          Gate: "4. CDP Sliding Idle + Frame P95",
          Status: "PASS",
          Detail: `${(performance.now() - t0).toFixed(0)}ms | idleRetained=${soak.r0}->${soak.r1} | p95=${soak.p95}ms`,
        });
      });

      await tab.closeTab();
    });

    recordReport({
      title: "bench-davis-vis: CDP stress & leak gates",
      columns: ["Gate", "Status", "Detail"],
      align: ["left", "left", "left"],
      rows: visRows,
      fragment: "bench-davis-vis.md",
    });
  });

  await t.test("da (Node -> bench-davis-da.md)", async (t) => {
    await t.test("1. Node 500k fixed:4 + Slab Stream", async () => {
      globalThis.gc?.();
      const h0 = process.memoryUsage().heapUsed;
      const t0 = performance.now();
      const ROWS = 500_000;

      async function* gen() {
        for (let off = 0; off < ROWS; off += 4096) {
          const n = Math.min(4096, ROWS - off);
          const out = new Array(n);
          for (let i = 0; i < n; i += 1) {
            out[i] = {
              seq: off + i,
              k: "qris",
              amt: (off + i) % 2 === 0 ? "10.0025" : "9.9975",
            };
          }
          yield out;
        }
      }

      const plan = da(
        {
          version: 1,
          nodes: {
            s: { op: "source", bind: "tx", schema: { seq: "f64", k: "utf8", amt: "fixed:4" } },
            a: { op: "assign", from: "s", cols: { amtF: ["cast", "$amt", "f64"] } },
            g: {
              op: "groupBy",
              from: "a",
              keys: ["k"],
              ordered: true,
              aggs: { sum: ["sum", "$amt"], cnt: ["count", "$amt"] },
            },
            p: { op: "pack", from: "a", cols: ["seq", "amtF"], precision: "f32" },
          },
          outputs: { ledger: "g", slabs: "p" },
        },
        { sources: { tx: gen } },
        { batchRows: 4096 },
      );

      const rows = await plan.collect("ledger");
      assert.equal(rows?.[0]?.sum, "5000000.0000");

      let packed = 0;
      for await (const f of plan.stream("slabs")) {
        packed += f.shape[1];
        f.release();
      }
      assert.equal(packed, ROWS);

      globalThis.gc?.();
      const heapDelta = (process.memoryUsage().heapUsed - h0) / 1_048_576;
      daRows.push({
        Gate: "1. Node 500k fixed:4 + Slab Stream",
        Status: "PASS",
        Detail: `${(performance.now() - t0).toFixed(0)}ms | sum=${rows?.[0]?.sum} | heapDelta=${heapDelta.toFixed(2)} MiB`,
      });
    });

    await t.test("2. Node Backpressure + 100x Abort", async () => {
      const t0 = performance.now();
      da.quota({ maxDaInflightPoints: 2048 });
      const stalls0 = da.quota().gov_backpressure_stalls_total;

      const bp = da(
        {
          version: 1,
          nodes: {
            s: { op: "source", bind: "d", schema: { x: "f32", y: "f32" } },
            p: { op: "pack", from: "s", cols: ["x", "y"], precision: "f32" },
          },
          outputs: { out: "p" },
        },
        { sources: { d: Array.from({ length: 4096 }, (_, i) => ({ x: i, y: i })) } },
        { batchRows: 1024 },
      );

      const it = bp.stream("out")[Symbol.asyncIterator]();
      const first = await it.next();
      let secondDone = false;
      const secondP = it.next().then((r) => {
        secondDone = true;
        return r;
      });
      await sleep(16);
      assert.equal(secondDone, false, "Expected second slab to stall on full 2,048-pt quota");
      assert.ok(da.quota().gov_backpressure_stalls_total > stalls0);
      first.value.release();
      const second = await secondP;
      second.value?.release?.();
      await it.return?.();

      da.quota({ maxDaInflightPoints: 524_288 });

      await Promise.all(
        Array.from({ length: 100 }, async (_, idx) => {
          const ctrl = new AbortController();
          const p = da(
            {
              version: 1,
              nodes: {
                s: { op: "source", bind: "d", schema: { x: "f32", y: "f32" } },
                p: { op: "pack", from: "s", cols: ["x", "y"], precision: "f32" },
              },
              outputs: { out: "p" },
            },
            {
              sources: {
                d: async function* () {
                  for (let b = 0; b < 10; b += 1) {
                    yield Array.from({ length: 512 }, (_, i) => ({ x: i, y: idx }));
                    await sleep(1);
                  }
                },
              },
            },
            { batchRows: 512 },
          );
          let n = 0;
          for await (const f of /** @type {any} */ (p.stream("out"))[OPEN_TAG](ctrl.signal)) {
            if (++n === (idx % 3) + 1) {
              ctrl.abort();
              break;
            }
            f.release();
          }
        }),
      );

      const q = da.quota();
      assert.equal(q.da_plans_active, 0);
      assert.equal(q.da_chunks_inflight, 0);
      assert.equal(q.da_points_inflight, 0);

      daRows.push({
        Gate: "2. Node Backpressure + 100x Abort",
        Status: "PASS",
        Detail: `${(performance.now() - t0).toFixed(0)}ms | stalls=${q.gov_backpressure_stalls_total} | leaked=0`,
      });
    });

    recordReport({
      title: "bench-davis-da: Node throughput & backpressure",
      columns: ["Gate", "Status", "Detail"],
      align: ["left", "left", "left"],
      rows: daRows,
      fragment: "bench-davis-da.md",
    });
  });

  syncFileMarkers("davis/README.md", {
    "stress-davis.md": renderMarkdownTable(
      ["Gate", "Status", "Detail"],
      [...visRows, ...daRows],
      ["left", "left", "left"],
    ),
  });
});
