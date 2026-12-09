// @ts-check
import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { op } from "../src/op.js";

const flush = () => Promise.resolve();

/**
 * @param {number} subsCount
 * @param {number} ticks
 */
async function benchWideFanOut(subsCount, ticks) {
  let sink = 0;
  let result;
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
    const elapsedMs = performance.now() - t0;
    abort();
    const totalOps = subsCount * ticks;
    result = {
      Workload: `1. Wide fan-out (1->${subsCount} x ${ticks})`,
      Throughput: `${Math.round((totalOps / elapsedMs) * 1000).toLocaleString()} upd/s`,
      Elapsed: `${elapsedMs.toFixed(1)} ms`,
      Check: `sink=${sink}`,
    };
  });
  return result;
}

/** @param {number} ticks */
async function benchDiamond(ticks) {
  let evals = 0;
  let last = 0;
  let result;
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
      const elapsedMs = performance.now() - t0;
      abort();
      result = {
        Workload: `2. Diamond coalescing (4->1 x ${ticks})`,
        Throughput: `${Math.round((ticks / elapsedMs) * 1000).toLocaleString()} ticks/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `evals=${evals}/${ticks}, last=${last}`,
      };
    },
  );
  return result;
}

/** @param {number} ticks */
async function benchDynamicBranch(ticks) {
  let seen = 0;
  let result;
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
      const elapsedMs = performance.now() - t0;
      abort();
      result = {
        Workload: `3. Dynamic branch switch (${ticks} ticks)`,
        Throughput: `${Math.round((ticks / elapsedMs) * 1000).toLocaleString()} ticks/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `last=${seen}`,
      };
    },
  );
  return result;
}

/** @param {number} cycles */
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

/** @param {number} totalOps */
async function benchLaneRaces(totalOps) {
  const lanes = ["r0", "r1", "r2", "r3"];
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
}

async function main() {
  const rows = [
    await benchWideFanOut(1_000, 50),
    await benchDiamond(2_000),
    await benchDynamicBranch(5_000),
    await benchScopeChurn(5_000),
    await benchLaneRaces(5_000),
  ];

  console.table(rows);
  mkdirSync(".cache/artifacts", { recursive: true });
  writeFileSync(
    ".cache/artifacts/bench-op.json",
    `${JSON.stringify({ timestamp: new Date().toISOString(), rows }, null, 2)}\n`,
  );
}

await main();
