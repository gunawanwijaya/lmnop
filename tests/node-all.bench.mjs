// @ts-check
import { performance } from "node:perf_hooks";
import { ar } from "../layar/src/ar.js";
import { beginFragment, renderMarkdownTable, writeFragment } from "../scripts/sync-readme.mjs";
import { op } from "../src/op.js";
import { ssr } from "../src/ssr.js";

const ON_REFRESH = Symbol.for("layar.onRefresh");
const ONLY = process.argv.find((a) => a.startsWith("--only="))?.slice(7) ?? "all";
const flush = () => Promise.resolve();

/**
 * @param {string} fragName
 * @param {string} label
 * @param {Array<{ Workload: string, Throughput: string, Elapsed: string, Check: string }>} rows
 */
function commitBenchTable(fragName, label, rows) {
  console.log(`\n[${label}]`);
  console.table(rows);
  writeFragment(
    fragName,
    renderMarkdownTable(
      ["Workload", "Throughput", "Elapsed", "Check"],
      rows.map((r) => ({
        Workload: r.Workload,
        Throughput: `\`${r.Throughput}\``,
        Elapsed: `\`${r.Elapsed}\``,
        Check: `\`${r.Check}\``,
      })),
      ["left", "right", "right", "left"],
    ),
  );
}

// ---------------------------------------------------------------------------
// 1. op benchmarks (bench-op.md)
// ---------------------------------------------------------------------------
async function runOpSuite() {
  beginFragment("bench-op.md");

  const wideFanOut = async (subsCount = 1_000, ticks = 50) => {
    let sink = 0;
    let elapsedMs = 0;
    await op({ key: "bench-wide", state: { v: 0 } }, async ({ state, bind, abort }) => {
      for (let i = 0; i < subsCount; i += 1) {
        bind(
          () => state.v,
          (val) => {
            sink += Number(val);
          },
        );
      }
      const t0 = performance.now();
      for (let t = 1; t <= ticks; t += 1) {
        state.v = t;
        await flush();
      }
      elapsedMs = performance.now() - t0;
      abort();
    });
    return {
      Workload: `1. Wide fan-out (1->${subsCount} x ${ticks})`,
      Throughput: `${Math.round(((subsCount * ticks) / elapsedMs) * 1000).toLocaleString()} upd/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `sink=${sink}`,
    };
  };

  const diamond = async (ticks = 2_000) => {
    let evals = 0;
    let last = 0;
    let elapsedMs = 0;
    await op(
      { key: "bench-diamond", state: { a: 0, b: 0, c: 0, d: 0 } },
      async ({ state, bind, abort }) => {
        bind(
          () => state.a + state.b + state.c + state.d,
          (val) => {
            evals += 1;
            last = Number(val);
          },
        );
        evals = 0;
        const t0 = performance.now();
        for (let t = 1; t <= ticks; t += 1) {
          state.a = t;
          state.b = t * 2;
          state.c = t * 3;
          state.d = t * 4;
          await flush();
        }
        elapsedMs = performance.now() - t0;
        abort();
      },
    );
    return {
      Workload: `2. Diamond coalescing (4->1 x ${ticks})`,
      Throughput: `${Math.round((ticks / elapsedMs) * 1000).toLocaleString()} ticks/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `evals=${evals}/${ticks}, last=${last}`,
    };
  };

  const dynamicBranch = async (ticks = 5_000) => {
    let seen = 0;
    let elapsedMs = 0;
    await op(
      { key: "bench-dyn", state: { flag: true, a: 1, b: 2 } },
      async ({ state, bind, abort }) => {
        bind(
          () => (state.flag ? state.a : state.b),
          (v) => {
            seen = Number(v);
          },
        );
        const t0 = performance.now();
        for (let t = 1; t <= ticks; t += 1) {
          state.flag = (t & 1) === 0;
          if (state.flag) state.a = t;
          else state.b = t;
          await flush();
        }
        elapsedMs = performance.now() - t0;
        abort();
      },
    );
    return {
      Workload: `3. Dynamic branch switch (${ticks} ticks)`,
      Throughput: `${Math.round((ticks / elapsedMs) * 1000).toLocaleString()} ticks/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `last=${seen}`,
    };
  };

  const scopeChurn = async (cycles = 5_000) => {
    const heapBefore = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    for (let i = 0; i < cycles; i += 1) {
      await op({ key: "bench-churn", state: { x: i } }, ({ state, bind, abort }) => {
        bind(
          () => state.x,
          () => {},
        );
        abort();
      });
    }
    const elapsedMs = performance.now() - t0;
    const deltaMiB = ((process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024)).toFixed(2);
    return {
      Workload: `4. Scope create/bind/abort (${cycles})`,
      Throughput: `${Math.round((cycles / elapsedMs) * 1000).toLocaleString()} ops/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `heapDelta=${deltaMiB} MiB`,
    };
  };

  const laneRaces = async (totalOps = 5_000) => {
    const lanes = ["r0", "r1", "r2", "r3"];
    /** @type {Record<string, number>} */
    const highest = Object.fromEntries(lanes.map((k) => [k, -1]));
    let stale = 0;
    const pending = new Array(totalOps);
    const t0 = performance.now();
    for (let i = 0; i < totalOps; i += 1) {
      const lane = lanes[i & 3];
      pending[i] = op({ key: lane }, async () => i).then((res) => {
        if (res !== undefined) {
          if (res < highest[lane]) stale += 1;
          highest[lane] = res;
        }
      });
    }
    await Promise.all(pending);
    const elapsedMs = performance.now() - t0;
    await op();
    if (stale > 0) throw new Error(`Stale race commits: ${stale}`);
    return {
      Workload: `5. Keyed race storm (${totalOps} ops, 4 lanes)`,
      Throughput: `${Math.round((totalOps / elapsedMs) * 1000).toLocaleString()} ops/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `stale=${stale}`,
    };
  };

  const derivedMemoSkip = async (selectors = 1_000, switches = 100) => {
    let applies = 0;
    let elapsedMs = 0;
    await op({ key: "bench-memo", state: { selected: -1 } }, async ({ state, bind, abort }) => {
      for (let i = 0; i < selectors; i += 1) {
        bind(
          () => state.selected === i,
          () => {
            applies += 1;
          },
        );
      }
      applies = 0;
      const t0 = performance.now();
      for (let t = 0; t < switches; t += 1) {
        state.selected = t % selectors;
        await flush();
      }
      elapsedMs = performance.now() - t0;
      abort();
    });
    return {
      Workload: `6. Derived memo skip (${selectors} x ${switches})`,
      Throughput: `${Math.round(((selectors * switches) / elapsedMs) * 1000).toLocaleString()} chk/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `applies=${applies}/${switches * 2 - 1}`,
    };
  };

  const standaloneChurn = async (cycles = 10_000) => {
    const shared = op.state({ v: 0 });
    const heapBefore = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    for (let i = 0; i < cycles; i += 1) {
      const dispose = op.bind(() => {
        void shared.v;
      });
      if ((i & 63) === 0) {
        shared.v = i;
        await flush();
      }
      dispose();
    }
    const elapsedMs = performance.now() - t0;
    const deltaMiB = ((process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024)).toFixed(2);
    return {
      Workload: `7. Standalone state/bind/dispose (${cycles})`,
      Throughput: `${Math.round((cycles / elapsedMs) * 1000).toLocaleString()} ops/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `heapDelta=${deltaMiB} MiB`,
    };
  };

  commitBenchTable("bench-op.md", "bench-node: op", [
    await wideFanOut(),
    await diamond(),
    await dynamicBranch(),
    await scopeChurn(),
    await laneRaces(),
    await derivedMemoSkip(),
    await standaloneChurn(),
  ]);
}

// ---------------------------------------------------------------------------
// 2. ssr benchmarks (bench-ssr.md)
// ---------------------------------------------------------------------------
async function runSsrSuite() {
  beginFragment("bench-ssr.md");

  const catalogTable = (rowCount = 1_000, rounds = 10) => {
    ssr.tpl(
      "bench-row",
      '<template><tr class="row"><td data-lmn="id"></td><td data-lmn="name"></td><td data-lmn="price"></td></tr></template>',
    );
    let htmlLen = 0;
    const t0 = performance.now();
    for (let r = 0; r < rounds; r += 1) {
      const rows = new Array(rowCount);
      for (let i = 0; i < rowCount; i += 1) {
        rows[i] = ssr("#bench-row", {
          "data-idx": i,
          do(_el, { id, name, price }) {
            ssr(id, null, i + 1);
            ssr(name, null, `Kopi Susu #${i}`);
            ssr(price, null, "Rp 18.000");
          },
        });
      }
      htmlLen = String(ssr("table", null, [ssr("tbody", null, rows)])).length;
    }
    const elapsedMs = performance.now() - t0;
    ssr.tpl("bench-row", null);
    return {
      Workload: `1. Template table render (${rowCount} rows x ${rounds})`,
      Throughput: `${Math.round(((rowCount * rounds) / elapsedMs) * 1000).toLocaleString()} rows/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `bytes=${htmlLen.toLocaleString()}`,
    };
  };

  const serialization = (/** @type {number} */ nodeCount, /** @type {boolean} */ dirty) => {
    const sample = dirty
      ? 'Es Kopi <script>alert("xss")</script> & "Gula Aren"'
      : "Es Kopi Susu Gula Aren 250ml";
    const t0 = performance.now();
    const items = new Array(nodeCount);
    for (let i = 0; i < nodeCount; i += 1) {
      items[i] = ssr("li", { class: "item", "data-id": i }, sample);
    }
    const html = String(ssr("ul", null, items));
    const elapsedMs = performance.now() - t0;
    return {
      Workload: dirty
        ? `3. XSS-escaped tree (${nodeCount.toLocaleString()} nodes)`
        : `2. Clean text tree (${nodeCount.toLocaleString()} nodes)`,
      Throughput: `${Math.round((nodeCount / elapsedMs) * 1000).toLocaleString()} nodes/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `bytes=${html.length.toLocaleString()}`,
    };
  };

  const asyncOpHydration = async (requests = 2_000) => {
    ssr.tpl(
      "bench-card",
      '<template><article><h3 data-lmn="title"></h3><span data-lmn="price"></span></article></template>',
    );
    let lastLen = 0;
    const t0 = performance.now();
    for (let i = 0; i < requests; i += 1) {
      let page;
      await op({ key: "bench-ssr-req" }, ({ track }) => {
        page = ssr("#bench-card", {
          id: `c-${i}`,
          do(_el, { title, price }) {
            track(
              Promise.resolve().then(() => {
                ssr(title, null, `Item ${i}`);
                ssr(price, null, "Rp 20.000");
              }),
            );
          },
        });
      });
      lastLen = String(page).length;
    }
    const elapsedMs = performance.now() - t0;
    ssr.tpl("bench-card", null);
    return {
      Workload: `4. Async op + ssr track() (${requests.toLocaleString()} reqs)`,
      Throughput: `${Math.round((requests / elapsedMs) * 1000).toLocaleString()} req/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `bytes=${lastLen}`,
    };
  };

  commitBenchTable("bench-ssr.md", "bench-node: ssr", [
    catalogTable(),
    serialization(10_000, false),
    serialization(10_000, true),
    await asyncOpHydration(),
  ]);
}

// ---------------------------------------------------------------------------
// 3. ar benchmarks (bench-ar.md)
// ---------------------------------------------------------------------------
async function runArSuite() {
  beginFragment("bench-ar.md");

  /**
   * @param {AbortSignal} signal
   * @param {import("../src/lmnop.d.ts").Stateful<any>} scope
   * @param {number} idx
   */
  const makeCtx = (signal, scope, idx) => {
    const state = op.state({ v: -1 }, { signal });
    const status = op.state(
      {
        phase: "idle",
        inflight: false,
        tick: 0,
        errors: 0,
        latencyMs: 0,
        updatedAt: 0,
        error: null,
      },
      { signal },
    );
    /** @type {Set<() => Promise<void>>} */
    const refreshers = new Set();
    return {
      state,
      ctx: /** @type {any} */ ({
        id: `p${idx}`,
        host: null,
        state,
        scope,
        view: {},
        status,
        lmn: () => null,
        bind: (/** @type {() => any} */ g, /** @type {any} */ a, /** @type {any} */ o) =>
          typeof a === "function" ? op.bind(g, a, { ...o, signal }) : op.bind(g, { ...a, signal }),
        signal,
        refresh: async () => {
          await Promise.all([...refreshers].map((fn) => fn()));
        },
        [ON_REFRESH]: (/** @type {() => Promise<void>} */ fn) => {
          refreshers.add(fn);
        },
        emit() {},
        on() {},
      }),
    };
  };

  const coldHydrate = async (panes = 1_000) => {
    const ac = new AbortController();
    const scope = op.state({ window: "15m" }, { signal: ac.signal });
    const states = new Array(panes);
    const t0 = performance.now();
    for (let i = 0; i < panes; i += 1) {
      const { state, ctx } = makeCtx(ac.signal, scope, i);
      states[i] = state;
      ar(({ scope: sc }) => ({ v: i + (sc.window === "15m" ? 0 : 1) }))(ctx);
    }
    await flush();
    await flush();
    const elapsedMs = performance.now() - t0;
    ac.abort();
    const last = states[panes - 1].v;
    if (last !== panes - 1) throw new Error(`Expected ${panes - 1}, got ${last}`);
    return {
      Workload: `1. Cold hydrate + commit (${panes.toLocaleString()} panes)`,
      Throughput: `${Math.round((panes / elapsedMs) * 1000).toLocaleString()} panes/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `last=${last}`,
    };
  };

  const concurrencyPool = async (panes = 500, limit = 16) => {
    const prev = ar.limit(limit);
    const ac = new AbortController();
    const scope = op.state({ q: "init" }, { signal: ac.signal });
    let inflight = 0;
    let peak = 0;
    const jobs = new Array(panes);
    try {
      const t0 = performance.now();
      for (let i = 0; i < panes; i += 1) {
        const { ctx } = makeCtx(ac.signal, scope, i);
        ar(
          async () => {
            inflight += 1;
            if (inflight > peak) peak = inflight;
            await flush();
            inflight -= 1;
            return { v: i };
          },
          { immediate: false },
        )(ctx);
        jobs[i] = ctx.refresh();
      }
      await Promise.all(jobs);
      const elapsedMs = performance.now() - t0;
      if (peak > limit) throw new Error(`Pool exceeded limit ${limit}: peak=${peak}`);
      return {
        Workload: `2. Pool-shaped refresh (${panes} panes, limit=${limit})`,
        Throughput: `${Math.round((panes / elapsedMs) * 1000).toLocaleString()} beats/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `peakInflight=${peak}/${limit}`,
      };
    } finally {
      ac.abort();
      ar.limit(prev);
    }
  };

  const asyncStream = async (chunks = 2_500) => {
    const ac = new AbortController();
    const scope = op.state({}, { signal: ac.signal });
    const { state, ctx } = makeCtx(ac.signal, scope, 0);
    const t0 = performance.now();
    ar(
      async function* () {
        for (let i = 1; i <= chunks; i += 1) yield i;
      },
      {
        immediate: false,
        reduce(st, n) {
          st.v = n;
        },
      },
    )(ctx);
    await ctx.refresh();
    const elapsedMs = performance.now() - t0;
    ac.abort();
    if (state.v !== chunks) throw new Error(`Expected ${chunks}, got ${state.v}`);
    return {
      Workload: `3. AsyncIterable stream (${chunks.toLocaleString()} chunks)`,
      Throughput: `${Math.round((chunks / elapsedMs) * 1000).toLocaleString()} chunks/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `final=${state.v}`,
    };
  };

  const urlCoercion = (cycles = 2_000) => {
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
    return {
      Workload: `4. ar.url parse & coerce (${cycles.toLocaleString()} cycles)`,
      Throughput: `${Math.round((cycles / elapsedMs) * 1000).toLocaleString()} ops/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `limit=${lastLimit}`,
    };
  };

  commitBenchTable("bench-ar.md", "bench-node: ar", [
    await coldHydrate(),
    await concurrencyPool(),
    await asyncStream(),
    urlCoercion(),
  ]);
}

if (ONLY === "all" || ONLY === "op") await runOpSuite();
if (ONLY === "all" || ONLY === "ssr") await runSsrSuite();
if (ONLY === "all" || ONLY === "ar") await runArSuite();
