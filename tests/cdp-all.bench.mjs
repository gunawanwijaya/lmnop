// @ts-check
import { beginFragment, renderMarkdownTable, writeFragment } from "../scripts/sync-readme.mjs";
import { withChromiumBrowser } from "./_cdp.mjs";

/**
 * @param {string} name
 * @param {number} fallback
 */
function readIntFlag(name, fallback) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((arg) => arg.startsWith(prefix));
  if (!hit) return fallback;
  const parsed = Number.parseInt(hit.slice(prefix.length), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const BURST_ROWS = readIntFlag("burst", 25_000);
const STREAM_ROWS = readIntFlag("stream", 100_000);
const CHUNK_ROWS = readIntFlag("chunk", 2_500);
const WINDOW_ROWS = readIntFlag("window", 5_000);
const SIGNAL_SLOTS = readIntFlag("signals", 10_000);
const SIGNAL_TICKS = readIntFlag("ticks", 10);
const RACE_OPS = readIntFlag("races", 2_500);

const LAY_PANES = readIntFlag("panes", 1_000);
const LAY_TICKS = readIntFlag("lay-ticks", 10);
const LAY_RACES = readIntFlag("lay-races", 500);

/** @param {number} bytes */
const formatMiB = (bytes) => `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;

beginFragment("bench-cdp.md");
beginFragment("bench-lay-cdp.md");

const PAGES = {
  "/lmn-bench.html": '<!doctype html><html><body><div id="root"></div></body></html>',
  "/lay-bench.html": '<!doctype html><html><body><div id="app"></div></body></html>',
};

await withChromiumBrowser(PAGES, async ({ chromeBin, openTab }) => {
  console.log(`[cdp] binary=${chromeBin} (parallel 2-tab Promise.all)`);

  const runKernelBench = async () => {
    const tab = await openTab("/lmn-bench.html", { coverage: false });
    const mod = "/tests/browser-lmnop.bench.mjs";

    await tab.callModule(mod, "mountEmpty");
    const base = await tab.snapshotMetrics();

    /** @type {{ elapsedMs: number, opsPerSec: number }} */
    const burst = await tab.callModule(mod, "runBurstPrepend", BURST_ROWS);
    const mBurst = await tab.snapshotMetrics();

    await tab.callModule(mod, "initWindowedStream", WINDOW_ROWS, CHUNK_ROWS);
    /** @type {number} */
    const streamMs = await tab.callModule(mod, "runWindowSlice", 0, STREAM_ROWS, CHUNK_ROWS);
    await tab.callModule(mod, "finishWindowedStream");
    const streamRate = Math.round((STREAM_ROWS / streamMs) * 1000);
    const mStream = await tab.snapshotMetrics();

    /** @type {{ elapsedMs: number, opsPerSec: number }} */
    const sig = await tab.callModule(mod, "runSignalsAndListeners", SIGNAL_SLOTS, SIGNAL_TICKS);
    const mSig = await tab.snapshotMetrics();

    /** @type {{ elapsedMs: number, opsPerSec: number, staleCommits: number }} */
    const race = await tab.callModule(mod, "runAsyncRaceStorm", RACE_OPS);
    const mRace = await tab.snapshotMetrics();

    await tab.callModule(mod, "teardownAll");
    const mPost = await tab.snapshotMetrics();
    await tab.closeTab();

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
      {
        Phase: `1. Burst prepend (${BURST_ROWS.toLocaleString()} rows)`,
        Throughput: `\`${burst.opsPerSec.toLocaleString()} rows/s\``,
        Elapsed: `\`${burst.elapsedMs.toFixed(1)} ms\``,
        Nodes: mBurst.Nodes,
        Listeners: mBurst.JSEventListeners,
        HeapUsed: formatMiB(mBurst.JSHeapUsedSize),
        Layouts: mBurst.LayoutCount - base.LayoutCount,
      },
      {
        Phase: `2. async do(el) stream (${STREAM_ROWS.toLocaleString()} rows)`,
        Throughput: `\`${streamRate.toLocaleString()} rows/s\``,
        Elapsed: `\`${streamMs.toFixed(1)} ms\``,
        Nodes: mStream.Nodes,
        Listeners: mStream.JSEventListeners,
        HeapUsed: formatMiB(mStream.JSHeapUsedSize),
        Layouts: mStream.LayoutCount - mBurst.LayoutCount,
      },
      {
        Phase: `3. State + do() click (${SIGNAL_SLOTS.toLocaleString()}x${SIGNAL_TICKS})`,
        Throughput: `\`${sig.opsPerSec.toLocaleString()} upd/s\``,
        Elapsed: `\`${sig.elapsedMs.toFixed(1)} ms\``,
        Nodes: mSig.Nodes,
        Listeners: mSig.JSEventListeners,
        HeapUsed: formatMiB(mSig.JSHeapUsedSize),
        Layouts: mSig.LayoutCount - mStream.LayoutCount,
      },
      {
        Phase: `4. Async race storm (${RACE_OPS.toLocaleString()} ops)`,
        Throughput: `\`${race.opsPerSec.toLocaleString()} ops/s\``,
        Elapsed: `\`${race.elapsedMs.toFixed(1)} ms\``,
        Nodes: mRace.Nodes,
        Listeners: mRace.JSEventListeners,
        HeapUsed: formatMiB(mRace.JSHeapUsedSize),
        Layouts: mRace.LayoutCount - mSig.LayoutCount,
      },
      {
        Phase: "5. Post-teardown + GC",
        Throughput: "—",
        Elapsed: "—",
        Nodes: mPost.Nodes,
        Listeners: mPost.JSEventListeners,
        HeapUsed: formatMiB(mPost.JSHeapUsedSize),
        Layouts: mPost.LayoutCount - mRace.LayoutCount,
      },
    ];

    const nDelta = mPost.Nodes - base.Nodes;
    const lDelta = mPost.JSEventListeners - base.JSEventListeners;
    const verdict = `StaleRaceCommits=${race.staleCommits} | Nodes=${nDelta >= 0 ? `+${nDelta}` : nDelta} | JSEventListeners=${lDelta >= 0 ? `+${lDelta}` : lDelta}`;

    if (race.staleCommits > 0 || nDelta > 0 || lDelta > 0) {
      throw new Error(`Kernel CDP leak/race gate failed: ${verdict}`);
    }

    const md = renderMarkdownTable(
      ["Phase", "Throughput", "Elapsed", "Nodes", "Listeners", "HeapUsed", "Layouts"],
      rows,
      ["left", "right", "right", "right", "right", "right", "right"],
    );
    writeFragment("bench-cdp.md", `${md}\n\nPost-GC verdict: \`${verdict}\``);
    return { rows, verdict };
  };

  const runLayBench = async () => {
    const tab = await openTab("/lay-bench.html", { coverage: false });
    const mod = "/tests/browser-layar.bench.mjs";

    await tab.callModule(mod, "warmup");
    const base = await tab.snapshotMetrics();
    let prevLayouts = base.LayoutCount;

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
      return {
        m,
        row: {
          Phase: phase,
          Throughput:
            ops > 0 && dt > 0
              ? `\`${Math.round((ops * 1000) / dt).toLocaleString()} ${unit}/s\``
              : "—",
          Elapsed: dt > 0 ? `\`${dt.toFixed(1)} ms\`` : "—",
          Nodes: m.Nodes,
          Listeners: m.JSEventListeners,
          HeapUsed: formatMiB(m.JSHeapUsedSize),
          Layouts: lDelta,
        },
      };
    };

    const p1Ms = /** @type {number} */ (await tab.callModule(mod, "mountStage", LAY_PANES));
    const s1 = await stepRow(
      `1. Mount stage (${LAY_PANES.toLocaleString()} panes)`,
      LAY_PANES,
      "panes",
      p1Ms,
    );

    const p2Ms = /** @type {number} */ (await tab.callModule(mod, "fanOutScope", LAY_TICKS));
    const s2 = await stepRow(
      `2. Scope fan-out (${LAY_PANES.toLocaleString()}x${LAY_TICKS})`,
      LAY_PANES * LAY_TICKS,
      "upd",
      p2Ms,
    );

    const half = Math.floor(LAY_PANES / 2);
    const p3Ms = /** @type {number} */ (await tab.callModule(mod, "morphViewHalf", half));
    const s3 = await stepRow(
      `3. View morph (${LAY_PANES.toLocaleString()} -> ${half})`,
      LAY_PANES,
      "panes",
      p3Ms,
    );

    const p4 = /** @type {{ elapsedMs: number, stale: number }} */ (
      await tab.callModule(mod, "runArRaceStorm", LAY_RACES)
    );
    const s4 = await stepRow(`4. ar race storm (${LAY_RACES} ops)`, LAY_RACES, "ops", p4.elapsedMs);

    const s5 = await stepRow("5. Post-teardown + GC", 0, "ops", 0, true);
    await tab.closeTab();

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
      s1.row,
      s2.row,
      s3.row,
      s4.row,
      s5.row,
    ];

    const nDelta = s5.m.Nodes - base.Nodes;
    const lDelta = s5.m.JSEventListeners - base.JSEventListeners;
    const verdict = `StaleRaceCommits=${p4.stale} | Nodes=${nDelta >= 0 ? `+${nDelta}` : nDelta} | JSEventListeners=${lDelta >= 0 ? `+${lDelta}` : lDelta}`;

    if (p4.stale > 0 || nDelta > 0 || lDelta > 0) {
      throw new Error(`Stage CDP leak/race gate failed: ${verdict}`);
    }

    const md = renderMarkdownTable(
      ["Phase", "Throughput", "Elapsed", "Nodes", "Listeners", "HeapUsed", "Layouts"],
      rows,
      ["left", "right", "right", "right", "right", "right", "right"],
    );
    writeFragment("bench-lay-cdp.md", `${md}\n\nPost-GC verdict: \`${verdict}\``);
    return { rows, verdict };
  };

  const [kernelOut, layOut] = await Promise.all([runKernelBench(), runLayBench()]);

  console.log("\n[bench-cdp: lmn + op]");
  console.table(kernelOut.rows);
  console.log(`[verdict:lmnop] ${kernelOut.verdict}\n`);

  console.log("[bench-lay-cdp: lay + ar]");
  console.table(layOut.rows);
  console.log(`[verdict:layar] ${layOut.verdict}`);
});
