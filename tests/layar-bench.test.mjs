// @ts-check
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { ar } from "../layar/src/ar.js";
import { beginFragment } from "../scripts/sync-readme.mjs";
import { op } from "../src/op.js";
import {
  arHarness,
  cdpModule,
  flush,
  flushBenchTables,
  readIntFlag,
  recordReport,
  withBrowser,
} from "./_lib.test.mjs";

const LAY_PANES = readIntFlag("panes", 1_000);
const LAY_TICKS = readIntFlag("lay-ticks", 10);
const LAY_RACES = readIntFlag("lay-races", 500);

/** @param {number} bytes */
const formatMiB = (bytes) => `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;

/** @param {typeof import("../layar/src/layar.js")} deps */
function layBrowserBench({ ar, lay }) {
  /** @type {import("../layar/src/layar.d.ts").LayElement<any> | null} */
  let activeStage = null;

  const getApp = () => {
    const el = document.getElementById("app");
    if (!el) throw new Error("Missing #app mount");
    return el;
  };

  return {
    async warmup() {
      const w = lay(
        { views: { v: { a: {} } }, panes: { a: { use: ({ lmn }) => lmn("span") } } },
        { a: ar(() => ({})) },
      );
      getApp().replaceChildren(w);
      await w.ready;
      w.destroy();
      w.remove();
    },

    /** @param {number} count */
    async mountStage(count) {
      /** @type {Record<string, import("../layar/src/layar.d.ts").LayPaneSpec>} */
      const panes = {};
      /** @type {import("../layar/src/layar.d.ts").LayViewSpec} */
      const full = { $display: "grid" };
      /** @type {import("../layar/src/layar.d.ts").LayViewSpec} */
      const half = { $display: "grid" };
      const halfLimit = Math.floor(count / 2);

      for (let i = 0; i < count; i += 1) {
        const id = `p${i}`;
        full[id] = { index: i };
        if (i < halfLimit) half[id] = { index: halfLimit - 1 - i };
        panes[id] = {
          state: { n: i },
          use: ({ lmn, bind, scope, state }) =>
            lmn("span", {
              do: (el) =>
                bind(() => {
                  el.textContent = `${state.n}:${scope.tick}`;
                }),
            }),
        };
      }

      const t0 = performance.now();
      const stage = lay({ views: { full, half }, panes }, {}, { view: "full", scope: { tick: 0 } });
      getApp().replaceChildren(stage);
      await stage.ready;
      const elapsedMs = performance.now() - t0;
      activeStage = stage;
      return elapsedMs;
    },

    /** @param {number} ticks */
    async fanOutScope(ticks) {
      if (!activeStage) throw new Error("Stage not mounted");
      const t0 = performance.now();
      for (let t = 1; t <= ticks; t += 1) {
        activeStage.scope.tick = t;
        await Promise.resolve();
      }
      return performance.now() - t0;
    },

    /** @param {number} expectedRemaining */
    async morphViewHalf(expectedRemaining) {
      if (!activeStage) throw new Error("Stage not mounted");
      const t0 = performance.now();
      activeStage.view = "half";
      await Promise.resolve();
      const elapsedMs = performance.now() - t0;
      const left = activeStage.querySelectorAll(":scope > [data-pane]").length;
      if (left !== expectedRemaining) {
        throw new Error(`Expected ${expectedRemaining} panes after morph, got ${left}`);
      }
      return elapsedMs;
    },

    /** @param {number} races */
    async runArRaceStorm(races) {
      if (activeStage) {
        activeStage.destroy();
        activeStage.remove();
        activeStage = null;
      }

      let committed = -1;
      let stale = 0;
      /** @type {(() => void) | null} */
      let onFinalCommit = null;
      const finalSettled = new Promise((ok) => {
        onFinalCommit = () => ok(undefined);
      });

      const stage = lay(
        { views: { v: { race: {} } }, panes: { race: { state: { v: 0 } } } },
        {
          race: ar(
            async ({ scope, signal }) => {
              const target = scope.gen;
              await new Promise((ok, bad) => {
                const t = setTimeout(ok, 2);
                signal.addEventListener(
                  "abort",
                  () => {
                    clearTimeout(t);
                    bad(signal.reason);
                  },
                  { once: true },
                );
              });
              return { v: target };
            },
            {
              reduce(st, raw) {
                if (raw.v < committed) stale += 1;
                committed = raw.v;
                st.v = raw.v;
                if (raw.v === races) onFinalCommit?.();
              },
            },
          ),
        },
        { scope: { gen: 0 } },
      );
      getApp().replaceChildren(stage);
      await stage.ready;

      const t0 = performance.now();
      for (let g = 1; g <= races; g += 1) {
        stage.scope.gen = g;
        await Promise.resolve();
      }
      await Promise.race([finalSettled, new Promise((r) => setTimeout(r, 2_000))]);
      const elapsedMs = performance.now() - t0;
      if (committed !== races) stale += 1;

      stage.destroy();
      stage.remove();
      return { elapsedMs, stale };
    },
  };
}

test("layar (bench)", async (t) => {
  t.after(flushBenchTables);

  await t.test("ar (Node -> bench-layar-ar.md)", async (t) => {
    beginFragment("bench-layar-ar.md");
    /** @type {Array<{ Workload: string, Throughput: string, Elapsed: string, Check: string }>} */
    const arRows = [];

    await t.test("1. Cold hydrate + commit (1,000 panes)", async () => {
      const panes = 1_000;
      const ac = new AbortController();
      const scope = op.state({ window: "15m" }, { signal: ac.signal });
      const states = new Array(panes);
      const t0 = performance.now();
      for (let i = 0; i < panes; i += 1) {
        const { state, ctx } = arHarness(ac.signal);
        ctx.scope = scope;
        states[i] = state;
        ar(({ scope: sc }) => ({ plain: i + (sc.window === "15m" ? 0 : 1) }))(ctx);
      }
      await flush();
      await flush();
      const elapsedMs = performance.now() - t0;
      ac.abort();
      const last = states[panes - 1].plain;
      assert.equal(last, panes - 1);
      arRows.push({
        Workload: `1. Cold hydrate + commit (${panes.toLocaleString()} panes)`,
        Throughput: `${Math.round((panes / elapsedMs) * 1000).toLocaleString()} panes/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `last=${last}`,
      });
    });

    await t.test("2. Pool-shaped refresh (500 panes, limit=16)", async () => {
      const panes = 500;
      const limit = 16;
      const prev = ar.limit(limit);
      const ac = new AbortController();
      let inflight = 0;
      let peak = 0;
      const jobs = new Array(panes);
      try {
        const t0 = performance.now();
        for (let i = 0; i < panes; i += 1) {
          const { ctx } = arHarness(ac.signal);
          ar(
            async () => {
              inflight += 1;
              if (inflight > peak) peak = inflight;
              await flush();
              inflight -= 1;
              return { plain: i };
            },
            { immediate: false },
          )(ctx);
          jobs[i] = ctx.refresh();
        }
        await Promise.all(jobs);
        const elapsedMs = performance.now() - t0;
        assert.ok(peak <= limit, `Pool exceeded limit ${limit}: peak=${peak}`);
        arRows.push({
          Workload: `2. Pool-shaped refresh (${panes} panes, limit=${limit})`,
          Throughput: `${Math.round((panes / elapsedMs) * 1000).toLocaleString()} beats/s`,
          Elapsed: `${elapsedMs.toFixed(1)} ms`,
          Check: `peakInflight=${peak}/${limit}`,
        });
      } finally {
        ac.abort();
        ar.limit(prev);
      }
    });

    await t.test("3. AsyncIterable stream (2,500 chunks)", async () => {
      const chunks = 2_500;
      const ac = new AbortController();
      const { state, ctx } = arHarness(ac.signal);
      const t0 = performance.now();
      ar(
        async function* () {
          for (let i = 1; i <= chunks; i += 1) yield i;
        },
        {
          immediate: false,
          reduce(st, n) {
            st.plain = n;
          },
        },
      )(ctx);
      await ctx.refresh();
      const elapsedMs = performance.now() - t0;
      ac.abort();
      assert.equal(state.plain, chunks);
      arRows.push({
        Workload: `3. AsyncIterable stream (${chunks.toLocaleString()} chunks)`,
        Throughput: `${Math.round((chunks / elapsedMs) * 1000).toLocaleString()} chunks/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `final=${state.plain}`,
      });
    });

    await t.test("4. ar.url parse & coerce (2,000 cycles)", async () => {
      const cycles = 2_000;
      const ac = new AbortController();
      const sync = ar.url(
        "/d/:service",
        { service: "sla", limit: 10, live: false },
        { url: "http://localhost/d/billing?limit=50&live=true" },
      );
      const t0 = performance.now();
      let lastLimit = 0;
      for (let i = 0; i < cycles; i += 1) {
        const scope = op.state(/** @type {Record<string, any>} */ ({}), { signal: ac.signal });
        sync({
          scope,
          bind: (/** @type {any} */ fn) => op.bind(fn, { signal: ac.signal }),
          signal: ac.signal,
        });
        lastLimit = scope.limit;
      }
      const elapsedMs = performance.now() - t0;
      ac.abort();
      assert.equal(lastLimit, 50);
      arRows.push({
        Workload: `4. ar.url parse & coerce (${cycles.toLocaleString()} cycles)`,
        Throughput: `${Math.round((cycles / elapsedMs) * 1000).toLocaleString()} ops/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `limit=${lastLimit}`,
      });
    });

    recordReport({
      title: "bench-node: ar",
      columns: ["Workload", "Throughput", "Elapsed", "Check"],
      align: ["left", "right", "right", "left"],
      codeCols: ["Throughput", "Elapsed", "Check"],
      rows: arRows,
      fragment: "bench-layar-ar.md",
      syncTo: [{ file: "layar/README.md", plain: true }],
    });
  });

  await t.test("lay (CDP -> bench-layar-lay.md)", async (t) => {
    beginFragment("bench-layar-lay.md");
    const pages = {
      "/lay-bench.html": '<!doctype html><html><body><div id="app"></div></body></html>',
      "/__cdp/lay-bench.mjs": cdpModule(layBrowserBench, { "/layar/src/layar.js": ["ar", "lay"] }),
    };

    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/lay-bench.html", { coverage: false });
      const mod = "/__cdp/lay-bench.mjs";

      await tab.callModule(mod, "warmup");
      const base = await tab.snapshotMetrics();
      let prevLayouts = base.LayoutCount;

      /** @type {Array<Record<string, string | number>>} */
      const rows = [
        {
          Phase: "0. Baseline (idle)",
          Throughput: "—",
          Elapsed: "—",
          Nodes: base.Nodes,
          Listeners: base.JSEventListeners,
          HeapUsed: formatMiB(base.JSHeapUsedSize),
          Layouts: 0,
        },
      ];

      /**
       * @param {string} phase
       * @param {number} ops
       * @param {string} unit
       * @param {number} dt
       * @param {boolean} [gc]
       */
      const stepRow = async (phase, ops, unit, dt, gc = false) => {
        const m = await tab.snapshotMetrics(gc);
        const lDelta = Math.max(0, m.LayoutCount - prevLayouts);
        prevLayouts = m.LayoutCount;
        rows.push({
          Phase: phase,
          Throughput:
            ops > 0 && dt > 0 ? `${Math.round((ops * 1000) / dt).toLocaleString()} ${unit}/s` : "—",
          Elapsed: dt > 0 ? `${dt.toFixed(1)} ms` : "—",
          Nodes: m.Nodes,
          Listeners: m.JSEventListeners,
          HeapUsed: formatMiB(m.JSHeapUsedSize),
          Layouts: lDelta,
        });
        return m;
      };

      await t.test(`1. Mount stage (${LAY_PANES.toLocaleString()} panes)`, async () => {
        const dt = /** @type {number} */ (await tab.callModule(mod, "mountStage", LAY_PANES));
        await stepRow(
          `1. Mount stage (${LAY_PANES.toLocaleString()} panes)`,
          LAY_PANES,
          "panes",
          dt,
        );
      });

      await t.test(`2. Scope fan-out (${LAY_PANES.toLocaleString()}x${LAY_TICKS})`, async () => {
        const dt = /** @type {number} */ (await tab.callModule(mod, "fanOutScope", LAY_TICKS));
        await stepRow(
          `2. Scope fan-out (${LAY_PANES.toLocaleString()}x${LAY_TICKS})`,
          LAY_PANES * LAY_TICKS,
          "upd",
          dt,
        );
      });

      const half = Math.floor(LAY_PANES / 2);
      await t.test(`3. View morph (${LAY_PANES.toLocaleString()} -> ${half})`, async () => {
        const dt = /** @type {number} */ (await tab.callModule(mod, "morphViewHalf", half));
        await stepRow(
          `3. View morph (${LAY_PANES.toLocaleString()} -> ${half})`,
          LAY_PANES,
          "panes",
          dt,
        );
      });

      let stale = 0;
      await t.test(`4. ar race storm (${LAY_RACES} ops)`, async () => {
        const p4 = /** @type {{ elapsedMs: number, stale: number }} */ (
          await tab.callModule(mod, "runArRaceStorm", LAY_RACES)
        );
        stale = p4.stale;
        await stepRow(`4. ar race storm (${LAY_RACES} ops)`, LAY_RACES, "ops", p4.elapsedMs);
      });

      await t.test("5. Post-teardown + GC leak gate", async () => {
        const mPost = await stepRow("5. Post-teardown + GC", 0, "ops", 0, true);
        await tab.closeTab();

        const nDelta = mPost.Nodes - base.Nodes;
        const lDelta = mPost.JSEventListeners - base.JSEventListeners;
        const verdict = `StaleRaceCommits=${stale} | Nodes=${nDelta >= 0 ? `+${nDelta}` : nDelta} | JSEventListeners=${lDelta >= 0 ? `+${lDelta}` : lDelta}`;

        assert.ok(
          stale === 0 && nDelta <= 0 && lDelta <= 0,
          `Stage CDP leak/race gate failed: ${verdict}`,
        );

        recordReport({
          title: "bench-lay-cdp: lay + ar",
          columns: ["Phase", "Throughput", "Elapsed", "Nodes", "Listeners", "HeapUsed", "Layouts"],
          align: ["left", "right", "right", "right", "right", "right", "right"],
          codeCols: ["Throughput", "Elapsed"],
          rows,
          verdict,
          fragment: "bench-layar-lay.md",
          syncTo: [{ file: "layar/README.md" }],
        });
      });
    });
  });
});
