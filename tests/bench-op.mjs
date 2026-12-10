// @ts-check
import { performance } from "node:perf_hooks";
import { beginFragment, renderMarkdownTable, writeFragment } from "../scripts/sync-readme.mjs";
import { op } from "../src/op.js";

/**
 * @typedef {{
 *   Workload: string,
 *   Throughput: string,
 *   Elapsed: string,
 *   Check: string,
 * }} BenchRow
 */

const flush = () => Promise.resolve();

/**
 * @param {number} subsCount
 * @param {number} ticks
 * @returns {Promise<BenchRow>}
 */
async function benchWideFanOut(subsCount, ticks) {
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
  const totalOps = subsCount * ticks;
  return {
    Workload: `1. Wide fan-out (1->${subsCount} x ${ticks})`,
    Throughput: `${Math.round((totalOps / elapsedMs) * 1000).toLocaleString()} upd/s`,
    Elapsed: `${elapsedMs.toFixed(1)} ms`,
    Check: `sink=${sink}`,
  };
}

/**
 * @param {number} ticks
 * @returns {Promise<BenchRow>}
 */
async function benchDiamond(ticks) {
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
}

/**
 * @param {number} ticks
 * @returns {Promise<BenchRow>}
 */
async function benchDynamicBranch(ticks) {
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
}

/**
 * @param {number} cycles
 * @returns {Promise<BenchRow>}
 */
async function benchScopeChurn(cycles) {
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
  const heapAfter = process.memoryUsage().heapUsed;
  const deltaMiB = ((heapAfter - heapBefore) / (1024 * 1024)).toFixed(2);
  return {
    Workload: `4. Scope create/bind/abort (${cycles})`,
    Throughput: `${Math.round((cycles / elapsedMs) * 1000).toLocaleString()} ops/s`,
    Elapsed: `${elapsedMs.toFixed(1)} ms`,
    Check: `heapDelta=${deltaMiB} MiB`,
  };
}

/**
 * @param {number} totalOps
 * @returns {Promise<BenchRow>}
 */
async function benchLaneRaces(totalOps) {
  const lanes = ["r0", "r1", "r2", "r3"];
  /** @type {Record<string, number>} */
  const highest = Object.fromEntries(lanes.map((k) => [k, -1]));
  let stale = 0;
  /** @type {Array<Promise<void>>} */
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
}

/**
 * @param {number} selectors
 * @param {number} switches
 * @returns {Promise<BenchRow>}
 */
async function benchDerivedMemoSkip(selectors, switches) {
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
  const totalChecks = selectors * switches;
  return {
    Workload: `6. Derived memo skip (${selectors} x ${switches})`,
    Throughput: `${Math.round((totalChecks / elapsedMs) * 1000).toLocaleString()} chk/s`,
    Elapsed: `${elapsedMs.toFixed(1)} ms`,
    Check: `applies=${applies}/${switches * 2 - 1}`,
  };
}

/**
 * @param {number} cycles
 * @returns {Promise<BenchRow>}
 */
async function benchStandaloneChurn(cycles) {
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
  const heapAfter = process.memoryUsage().heapUsed;
  const deltaMiB = ((heapAfter - heapBefore) / (1024 * 1024)).toFixed(2);
  return {
    Workload: `7. Standalone state/bind/dispose (${cycles})`,
    Throughput: `${Math.round((cycles / elapsedMs) * 1000).toLocaleString()} ops/s`,
    Elapsed: `${elapsedMs.toFixed(1)} ms`,
    Check: `heapDelta=${deltaMiB} MiB`,
  };
}

async function main() {
  beginFragment("bench-op.md");

  const rows = [
    await benchWideFanOut(1_000, 50),
    await benchDiamond(2_000),
    await benchDynamicBranch(5_000),
    await benchScopeChurn(5_000),
    await benchLaneRaces(5_000),
    await benchDerivedMemoSkip(1_000, 100),
    await benchStandaloneChurn(10_000),
  ];

  console.table(rows);

  writeFragment(
    "bench-op.md",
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

await main();
