// @ts-check
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, resolve, sep } from "node:path";

/**
 * @typedef {{
 *   Nodes: number,
 *   JSEventListeners: number,
 *   JSHeapUsedSize: number,
 *   LayoutCount: number,
 *   RecalcStyleCount: number,
 * }} CdpSnapshot
 */

/**
 * @typedef {{
 *   elapsedMs: number,
 *   opsPerSec: number,
 *   totalOps: number,
 *   staleCommits?: number,
 * }} PhaseTiming
 */

/**
 * Parse positive integer CLI flag `--key=value` or fallback.
 * @param {string} name
 * @param {number} fallback
 * @returns {number}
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

/**
 * Locate a local Chrome or Chromium binary.
 * @returns {string}
 */
function findChromeBinary() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }

  const candidates =
    process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
      : process.platform === "win32"
        ? [
            "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
            "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          ]
        : ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"];

  for (const bin of candidates) {
    if (bin.includes(sep)) {
      if (existsSync(bin)) return bin;
      continue;
    }
    try {
      const resolved = execFileSync("which", [bin], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (resolved) return resolved;
    } catch {
      // Try next candidate
    }
  }

  throw new Error("No Chrome/Chromium binary found. Set CHROME_BIN=/path/to/chromium.");
}

const BENCH_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>lmnop CDP Benchmark</title>
</head>
<body>
  <div id="root"></div>
  <script type="module">
    import { lmn, op } from "/src/index.js";

    const root = document.getElementById("root");
    const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

    function buildRowSlot() {
      const node = document.createElement("tr");
      const c0 = document.createElement("td");
      const t0 = document.createTextNode("");
      c0.appendChild(t0);

      const c1 = document.createElement("td");
      const t1 = document.createTextNode("");
      c1.appendChild(t1);

      const c2 = document.createElement("td");
      const t2 = document.createTextNode("");
      c2.appendChild(t2);

      node.append(c0, c1, c2);
      return { node, t0, t1, t2 };
    }

    function updateRowSlot(slot, id) {
      slot.t0.nodeValue = String(id);
      slot.t1.nodeValue = "item-" + id;
      slot.t2.nodeValue = String((id * 37) & 0xffff);
    }

    let pushStreamChunk = null;
    let chunkBuffer = [];

    window.__bench = {
      async mountEmpty() {
        pushStreamChunk = null;
        await op();
        root.replaceChildren(lmn("div", { id: "idle" }));
        await nextFrame();
      },

      async runBurstPrepend(totalRows) {
        await op();
        const tbody = lmn("tbody");
        root.replaceChildren(lmn("table", null, [tbody]));
        await nextFrame();

        const t0 = performance.now();
        const frag = document.createDocumentFragment();
        for (let i = 0; i < totalRows; i += 1) {
          const slot = buildRowSlot();
          updateRowSlot(slot, i);
          frag.appendChild(slot.node);
        }
        tbody.prepend(frag);
        await nextFrame();
        const elapsedMs = performance.now() - t0;

        return {
          elapsedMs,
          totalOps: totalRows,
          opsPerSec: Math.round((totalRows / elapsedMs) * 1000),
        };
      },

      async initWindowedStream(maxLiveRows, chunkRows) {
        await op({ key: "bench" }, async () => {
          const tbody = lmn("tbody", {
            do(el) {
              const ring = new Array(maxLiveRows);
              let head = 0;
              const initFrag = document.createDocumentFragment();
              for (let i = 0; i < maxLiveRows; i += 1) {
                const slot = buildRowSlot();
                updateRowSlot(slot, i);
                ring[i] = slot;
                initFrag.appendChild(slot.node);
              }
              el.appendChild(initFrag);

              pushStreamChunk = (items) => {
                const take = Math.min(items.length, maxLiveRows);
                head = (((head - take) % maxLiveRows) + maxLiveRows) % maxLiveRows;
                const frag = document.createDocumentFragment();
                for (let i = 0; i < take; i += 1) {
                  const slot = ring[(head + i) % maxLiveRows];
                  updateRowSlot(slot, items[i]);
                  frag.appendChild(slot.node);
                }
                el.insertBefore(frag, el.firstChild);
              };
            },
          });

          chunkBuffer = new Array(chunkRows);
          root.replaceChildren(lmn("table", null, [tbody]));
        });
        await nextFrame();
      },

      runWindowSlice(startRow, sliceRows, chunkRows) {
        if (!pushStreamChunk) throw new Error("stream not initialized");
        let done = 0;
        const t0 = performance.now();

        while (done < sliceRows) {
          const batch = Math.min(chunkRows, sliceRows - done);
          const buf = batch === chunkBuffer.length ? chunkBuffer : new Array(batch);
          for (let i = 0; i < batch; i += 1) {
            buf[i] = startRow + done + i;
          }
          pushStreamChunk(buf);
          done += batch;
        }
        return performance.now() - t0;
      },

      async finishWindowedStream() {
        await nextFrame();
      },

      async runSignalsAndListeners(slotCount, ticks) {
        pushStreamChunk = null;
        let clicks = 0;
        const onClick = () => {
          clicks += 1;
        };

        return op(
          { key: "bench", state: { tick: 0 } },
          async ({ state, signal, bind }) => {
            const host = lmn("div", { id: "sig-host" });
            const frag = document.createDocumentFragment();
            const readTick = () => state.tick;

            for (let i = 0; i < slotCount; i += 1) {
              const text = document.createTextNode("");
              bind(readTick, (v) => {
                text.nodeValue = String(v);
              });
              const row = lmn(
                "button",
                {
                  type: "button",
                  do(el) {
                    el.addEventListener("click", onClick, { signal });
                  },
                },
                text,
              );
              frag.appendChild(row);
            }
            host.appendChild(frag);
            root.replaceChildren(host);
            await nextFrame();

            const t0 = performance.now();
            for (let t = 1; t <= ticks; t += 1) {
              state.tick = t;
              await Promise.resolve();
            }
            await nextFrame();
            const elapsedMs = performance.now() - t0;
            const totalOps = slotCount * ticks;

            return {
              elapsedMs,
              totalOps,
              opsPerSec: Math.round((totalOps / elapsedMs) * 1000),
              clicks,
            };
          },
        );
      },

      async runAsyncRaceStorm(totalRaces) {
        pushStreamChunk = null;
        let statusEl;
        let raceState;

        await op({ key: "bench" });

        await op({ key: "race-ui", state: { winner: -1 } }, async ({ state, bind }) => {
          raceState = state;
          statusEl = lmn("output", { id: "race-out" });
          bind(
            () => state.winner,
            (v) => {
              lmn(statusEl, null, String(v));
            },
          );
          root.replaceChildren(statusEl);
        });
        await nextFrame();

        let highestCommitted = -1;
        let staleCommits = 0;
        const pending = new Array(totalRaces);

        const t0 = performance.now();
        for (let seq = 0; seq < totalRaces; seq += 1) {
          const reverseDelayMs = ((totalRaces - 1 - seq) % 7) + 1;
          const unabortable = (seq & 3) === 0;

          pending[seq] = op({ key: "race-bench" }, ({ signal }) => {
            return new Promise((resolve, reject) => {
              const timer = setTimeout(() => resolve(seq), reverseDelayMs);
              if (!unabortable) {
                signal.addEventListener(
                  "abort",
                  () => {
                    clearTimeout(timer);
                    reject(new DOMException("Superseded", "AbortError"));
                  },
                  { once: true },
                );
              }
            });
          }).then((res) => {
            if (res !== undefined) {
              const val = Number(res);
              if (val < highestCommitted) staleCommits += 1;
              highestCommitted = val;
              raceState.winner = val;
            }
          });
        }

        await Promise.all(pending);
        await new Promise((r) => setTimeout(r, 12));
        await nextFrame();
        const elapsedMs = performance.now() - t0;

        if (statusEl.textContent !== String(totalRaces - 1)) {
          staleCommits += 1;
        }

        return {
          elapsedMs,
          totalOps: totalRaces,
          opsPerSec: Math.round((totalRaces / elapsedMs) * 1000),
          staleCommits,
        };
      },

      async teardownAll() {
        pushStreamChunk = null;
        await op();
        root.replaceChildren(lmn("div", { id: "cleared" }));
        await nextFrame();
        await new Promise((r) => setTimeout(r, 0));
      },
    };
  </script>
</body>
</html>`;

/**
 * Start a loopback static server for `/__bench.html` and `/src/*`.
 * @param {string} projectRoot
 * @returns {Promise<{ origin: string, close: () => Promise<void> }>}
 */
function startBenchServer(projectRoot) {
  const srcRoot = resolve(projectRoot, "src");

  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");

    if (reqUrl.pathname === "/__bench.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(BENCH_HTML);
      return;
    }

    if (reqUrl.pathname.startsWith("/src/")) {
      const targetPath = resolve(projectRoot, `.${reqUrl.pathname}`);
      if (!targetPath.startsWith(`${srcRoot}${sep}`)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      try {
        const body = await readFile(targetPath);
        const mime =
          extname(targetPath) === ".js"
            ? "text/javascript; charset=utf-8"
            : "text/plain; charset=utf-8";
        res.writeHead(200, { "content-type": mime });
        res.end(body);
        return;
      } catch {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
    }

    res.writeHead(204);
    res.end();
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.once("error", rejectPromise);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        rejectPromise(new Error("Failed to bind loopback port"));
        return;
      }
      resolvePromise({
        origin: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}

/**
 * Spawn headless Chrome and resolve its browser-level CDP WebSocket URL.
 * @param {string} chromeBin
 * @param {string} userDataDir
 */
function launchHeadlessChrome(chromeBin, userDataDir) {
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${userDataDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-extensions",
    "--disable-sync",
    "--mute-audio",
    "--js-flags=--expose-gc",
  ];

  if (process.env.CI || process.env.CHROME_NO_SANDBOX === "1" || process.getuid?.() === 0) {
    args.push("--no-sandbox");
  }

  const proc = spawn(chromeBin, [...args, "about:blank"], {
    stdio: ["ignore", "ignore", "pipe"],
  });

  /** @type {Promise<string>} */
  const wsEndpoint = new Promise((resolveWs, rejectWs) => {
    let stderrBuf = "";
    const timer = setTimeout(() => {
      rejectWs(new Error(`Timed out waiting for CDP endpoint.\n${stderrBuf}`));
    }, 10_000);

    proc.once("error", (err) => {
      clearTimeout(timer);
      rejectWs(err);
    });

    proc.once("exit", (code) => {
      clearTimeout(timer);
      rejectWs(new Error(`Chrome exited early with code ${code}.\n${stderrBuf}`));
    });

    proc.stderr.on("data", (chunk) => {
      stderrBuf += String(chunk);
      const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match?.[1]) {
        clearTimeout(timer);
        resolveWs(match[1]);
      }
    });
  });

  return { proc, wsEndpoint };
}

/**
 * Minimal multiplexed CDP client over Node global WebSocket.
 * @param {string} wsUrl
 */
async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;

  /** @type {Map<number, { resolve: (v: Record<string, unknown>) => void, reject: (e: Error) => void }>} */
  const pending = new Map();

  await new Promise((resolveOpen, rejectOpen) => {
    ws.addEventListener("open", () => resolveOpen(undefined), { once: true });
    ws.addEventListener(
      "error",
      () => rejectOpen(new Error(`Failed to open CDP WebSocket: ${wsUrl}`)),
      { once: true },
    );
  });

  ws.addEventListener("message", (ev) => {
    const text = typeof ev.data === "string" ? ev.data : String(ev.data);
    const msg =
      /** @type {{ id?: number, result?: Record<string, unknown>, error?: { message?: string } }} */ (
        JSON.parse(text)
      );
    if (typeof msg.id !== "number") return;
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);

    if (msg.error) {
      entry.reject(new Error(msg.error.message ?? "CDP command failed"));
    } else {
      entry.resolve(msg.result ?? {});
    }
  });

  /**
   * @param {string} method
   * @param {Record<string, unknown>} [params]
   * @param {string} [sessionId]
   * @returns {Promise<Record<string, unknown>>}
   */
  function send(method, params = {}, sessionId) {
    const id = nextId;
    nextId += 1;
    /** @type {Record<string, unknown>} */
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;

    return new Promise((resolveCmd, rejectCmd) => {
      pending.set(id, { resolve: resolveCmd, reject: rejectCmd });
      ws.send(JSON.stringify(payload));
    });
  }

  return {
    send,
    close() {
      for (const entry of pending.values()) {
        entry.reject(new Error("CDP connection closed"));
      }
      pending.clear();
      ws.close();
    },
  };
}

/**
 * Format bytes as MiB string.
 * @param {number} bytes
 * @returns {string}
 */
function formatMiB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

async function main() {
  const chromeBin = findChromeBinary();
  const profileDir = mkdtempSync(resolve(tmpdir(), "lmnop-cdp-"));
  const server = await startBenchServer(process.cwd());
  const { proc, wsEndpoint } = launchHeadlessChrome(chromeBin, profileDir);
  /** @type {Awaited<ReturnType<typeof connectCdp>> | null} */
  let cdp = null;

  try {
    const wsUrl = await wsEndpoint;
    cdp = await connectCdp(wsUrl);
    const client = cdp;

    const created = await client.send("Target.createTarget", {
      url: `${server.origin}/__bench.html`,
    });
    const targetId = String(created.targetId ?? "");
    const attached = await client.send("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    const sessionId = String(attached.sessionId ?? "");

    await client.send("Runtime.enable", {}, sessionId);
    await client.send("Performance.enable", { timeDomain: "timeTicks" }, sessionId);
    await client.send("HeapProfiler.enable", {}, sessionId);

    /**
     * Evaluate an async expression inside the benchmark page.
     * @template T
     * @param {string} expression
     * @returns {Promise<T>}
     */
    async function pageEval(expression) {
      const start = Date.now();
      while (expression.includes("__bench") && Date.now() - start < 5_000) {
        const probe = await client.send(
          "Runtime.evaluate",
          { expression: "Boolean(window.__bench)", returnByValue: true },
          sessionId,
        );
        const probeRes = /** @type {{ value?: unknown }} */ (probe.result ?? {});
        if (probeRes.value === true) break;
        await new Promise((r) => setTimeout(r, 25));
      }

      const out = await client.send(
        "Runtime.evaluate",
        {
          expression,
          awaitPromise: true,
          returnByValue: true,
        },
        sessionId,
      );
      if (out.exceptionDetails) {
        throw new Error(`Page exception: ${JSON.stringify(out.exceptionDetails)}`);
      }
      const resultObj = /** @type {{ value?: T }} */ (out.result ?? {});
      return /** @type {T} */ (resultObj.value);
    }

    /**
     * Force V8 + Blink Oilpan GC and snapshot CDP Performance metrics.
     * @returns {Promise<CdpSnapshot>}
     */
    async function snapshotMetrics() {
      await client.send("HeapProfiler.collectGarbage", {}, sessionId);
      await pageEval("new Promise((r) => setTimeout(r, 10))");
      await client.send("HeapProfiler.collectGarbage", {}, sessionId);

      const raw = await client.send("Performance.getMetrics", {}, sessionId);
      const list = /** @type {Array<{ name: string, value: number }>} */ (raw.metrics ?? []);
      /** @type {Record<string, number>} */
      const map = {};
      for (const item of list) {
        map[item.name] = item.value;
      }
      return {
        Nodes: map.Nodes ?? 0,
        JSEventListeners: map.JSEventListeners ?? 0,
        JSHeapUsedSize: map.JSHeapUsedSize ?? 0,
        LayoutCount: map.LayoutCount ?? 0,
        RecalcStyleCount: map.RecalcStyleCount ?? 0,
      };
    }

    console.log(`[cdp] binary=${chromeBin}`);
    console.log(
      `[cdp] config: burst=${BURST_ROWS} | stream=${STREAM_ROWS} (chunk=${CHUNK_ROWS}, window=${WINDOW_ROWS}) | signals=${SIGNAL_SLOTS}x${SIGNAL_TICKS} | races=${RACE_OPS}\n`,
    );

    await pageEval("window.__bench.mountEmpty()");
    const baseline = await snapshotMetrics();

    /** @type {PhaseTiming} */
    const burstTiming = await pageEval(`window.__bench.runBurstPrepend(${BURST_ROWS})`);
    const afterBurst = await snapshotMetrics();

    await pageEval(`window.__bench.initWindowedStream(${WINDOW_ROWS}, ${CHUNK_ROWS})`);
    const sliceLimit = 1_000_000;
    let processed = 0;
    let streamElapsedMs = 0;

    while (processed < STREAM_ROWS) {
      const sliceRows = Math.min(sliceLimit, STREAM_ROWS - processed);
      /** @type {number} */
      const sliceMs = await pageEval(
        `window.__bench.runWindowSlice(${processed}, ${sliceRows}, ${CHUNK_ROWS})`,
      );
      streamElapsedMs += sliceMs;
      processed += sliceRows;
      if (STREAM_ROWS > sliceLimit) {
        const rate = Math.round((processed / streamElapsedMs) * 1000);
        console.log(
          `[stream] ${processed.toLocaleString()}/${STREAM_ROWS.toLocaleString()} rows (${streamElapsedMs.toFixed(0)} ms, ${rate.toLocaleString()} rows/s)`,
        );
      }
    }
    await pageEval("window.__bench.finishWindowedStream()");
    /** @type {PhaseTiming} */
    const streamTiming = {
      elapsedMs: streamElapsedMs,
      totalOps: STREAM_ROWS,
      opsPerSec: Math.round((STREAM_ROWS / streamElapsedMs) * 1000),
    };
    const afterStream = await snapshotMetrics();

    /** @type {PhaseTiming} */
    const signalTiming = await pageEval(
      `window.__bench.runSignalsAndListeners(${SIGNAL_SLOTS}, ${SIGNAL_TICKS})`,
    );
    const afterSignals = await snapshotMetrics();

    /** @type {PhaseTiming} */
    const raceTiming = await pageEval(`window.__bench.runAsyncRaceStorm(${RACE_OPS})`);
    const afterRaces = await snapshotMetrics();

    await pageEval("window.__bench.teardownAll()");
    const afterTeardown = await snapshotMetrics();

    const rows = [
      {
        Phase: "0. Baseline (idle)",
        Throughput: "—",
        Elapsed: "—",
        Nodes: baseline.Nodes,
        Listeners: baseline.JSEventListeners,
        HeapUsed: formatMiB(baseline.JSHeapUsedSize),
        Layouts: baseline.LayoutCount,
      },
      {
        Phase: `1. Burst prepend (${BURST_ROWS.toLocaleString()} rows)`,
        Throughput: `${burstTiming.opsPerSec.toLocaleString()} rows/s`,
        Elapsed: `${burstTiming.elapsedMs.toFixed(1)} ms`,
        Nodes: afterBurst.Nodes,
        Listeners: afterBurst.JSEventListeners,
        HeapUsed: formatMiB(afterBurst.JSHeapUsedSize),
        Layouts: afterBurst.LayoutCount - baseline.LayoutCount,
      },
      {
        Phase: `2. async do(el) stream (${STREAM_ROWS.toLocaleString()} rows)`,
        Throughput: `${streamTiming.opsPerSec.toLocaleString()} rows/s`,
        Elapsed: `${streamTiming.elapsedMs.toFixed(1)} ms`,
        Nodes: afterStream.Nodes,
        Listeners: afterStream.JSEventListeners,
        HeapUsed: formatMiB(afterStream.JSHeapUsedSize),
        Layouts: afterStream.LayoutCount - afterBurst.LayoutCount,
      },
      {
        Phase: `3. State + do() click (${SIGNAL_SLOTS.toLocaleString()}x${SIGNAL_TICKS})`,
        Throughput: `${signalTiming.opsPerSec.toLocaleString()} upd/s`,
        Elapsed: `${signalTiming.elapsedMs.toFixed(1)} ms`,
        Nodes: afterSignals.Nodes,
        Listeners: afterSignals.JSEventListeners,
        HeapUsed: formatMiB(afterSignals.JSHeapUsedSize),
        Layouts: afterSignals.LayoutCount - afterStream.LayoutCount,
      },
      {
        Phase: `4. Async race storm (${RACE_OPS.toLocaleString()} ops)`,
        Throughput: `${raceTiming.opsPerSec.toLocaleString()} ops/s`,
        Elapsed: `${raceTiming.elapsedMs.toFixed(1)} ms`,
        Nodes: afterRaces.Nodes,
        Listeners: afterRaces.JSEventListeners,
        HeapUsed: formatMiB(afterRaces.JSHeapUsedSize),
        Layouts: afterRaces.LayoutCount - afterSignals.LayoutCount,
      },
      {
        Phase: "5. Post-teardown + GC",
        Throughput: "—",
        Elapsed: "—",
        Nodes: afterTeardown.Nodes,
        Listeners: afterTeardown.JSEventListeners,
        HeapUsed: formatMiB(afterTeardown.JSHeapUsedSize),
        Layouts: afterTeardown.LayoutCount - afterRaces.LayoutCount,
      },
    ];

    console.table(rows);

    mkdirSync(".cache/artifacts", { recursive: true });
    writeFileSync(
      ".cache/artifacts/bench.json",
      `${JSON.stringify(
        {
          timestamp: new Date().toISOString(),
          config: {
            burst: BURST_ROWS,
            stream: STREAM_ROWS,
            chunk: CHUNK_ROWS,
            window: WINDOW_ROWS,
            signals: SIGNAL_SLOTS,
            ticks: SIGNAL_TICKS,
            races: RACE_OPS,
          },
          rows,
        },
        null,
        2,
      )}\n`,
    );

    const staleCount = raceTiming.staleCommits ?? 0;
    const listenerDelta = afterTeardown.JSEventListeners - baseline.JSEventListeners;
    const nodeDelta = afterTeardown.Nodes - baseline.Nodes;
    console.log(
      `[verdict] StaleRaceCommits=${staleCount} | Nodes=${nodeDelta >= 0 ? `+${nodeDelta}` : nodeDelta} | JSEventListeners=${listenerDelta >= 0 ? `+${listenerDelta}` : listenerDelta}`,
    );

    if (staleCount > 0) {
      throw new Error(`Async race leak detected: ${staleCount} stale out-of-order DOM commits`);
    }
    if (listenerDelta > 0) {
      throw new Error(
        `Event listener leak detected after teardown: +${listenerDelta} listeners retained`,
      );
    }
  } finally {
    cdp?.close();
    if (proc.exitCode === null) {
      proc.kill("SIGKILL");
      await new Promise((r) => proc.once("exit", r));
    }
    await server.close();
    rmSync(profileDir, { recursive: true, force: true });
  }
}

await main();
