// @ts-check
import csvStreamExt from "../../extensions/davis/csv.js";
import sseJsonExt from "../../extensions/davis/sse.js";
import { da, vis } from "../../src/davis/davis.js";
import { lmn, op } from "../../src/lmnop.js";
import { segmented } from "../index.js";

/** @type {any} */
const BIG_ARCHIVE_PLAN = {
  version: 1,
  nodes: {
    http_bytes: { op: "source", bind: "remoteBody" },
    csv_rows: {
      op: "via",
      from: "http_bytes",
      ext: "csvStream",
      params: { headerPrefix: "time", withSeq: true },
    },
    clean: {
      op: "dropNulls",
      from: "csv_rows",
      cols: ["_seq", "temperature_2m", "relative_humidity_2m"],
    },
    typed: {
      op: "assign",
      from: "clean",
      cols: { seq: ["cast", "$_seq", "f64"], temp: ["cast", "$temperature_2m", "f64"] },
    },
    weekly_corridor: {
      op: "window",
      from: "typed",
      size: 168,
      step: 24,
      cols: { minT: ["min", "$temp"], maxT: ["max", "$temp"] },
    },
    slabs: {
      op: "pack",
      from: "weekly_corridor",
      kind: "cols",
      cols: ["seq", "minT", "maxT"],
      precision: "f32",
    },
  },
  outputs: { slabs: "slabs" },
};

/** @type {any} */
const BIG_USGS_PLAN = {
  version: 1,
  nodes: {
    http_bytes: { op: "source", bind: "remoteBody" },
    csv_rows: {
      op: "via",
      from: "http_bytes",
      ext: "csvStream",
      params: { headerPrefix: "time", withSeq: true },
    },
    typed: {
      op: "assign",
      from: "csv_rows",
      cols: { seq: ["cast", "$_seq", "f64"], mag: ["cast", "$mag", "f64"] },
    },
    valid: { op: "dropNulls", from: "typed", cols: ["seq", "mag"] },
    rolling_mag: {
      op: "window",
      from: "valid",
      size: 48,
      step: 4,
      cols: { lo: ["min", "$mag"], hi: ["max", "$mag"] },
    },
    slabs: {
      op: "pack",
      from: "rolling_mag",
      kind: "cols",
      cols: ["seq", "lo", "hi"],
      precision: "f32",
    },
  },
  outputs: { slabs: "slabs" },
};

/** @type {any} */
const BIG_SSE_PLAN = {
  version: 1,
  nodes: {
    http_bytes: { op: "source", bind: "remoteBody" },
    events: {
      op: "via",
      from: "http_bytes",
      ext: "sseJson",
      params: {
        map: (/** @type {any} */ ev, /** @type {number} */ seq) => ({
          ts: Number(ev.timestamp || Date.now() / 1000) * 1000,
          delta: Math.abs(Number(ev.length?.new ?? 0) - Number(ev.length?.old ?? 0)),
          seq,
        }),
      },
    },
    rolling: {
      op: "window",
      from: "events",
      size: 24,
      step: 1,
      cols: { lo: ["min", "$delta"], hi: ["max", "$delta"] },
    },
    slabs: {
      op: "pack",
      from: "rolling",
      kind: "cols",
      cols: ["seq", "lo", "hi"],
      precision: "f32",
    },
  },
  outputs: { slabs: "slabs" },
};

/** @type {any} */
const BIG_CANDLE_PLAN = {
  version: 1,
  nodes: {
    ticks: { op: "source", bind: "remoteBody" },
    ohlc: { op: "via", from: "ticks", ext: "candleBins", params: { binSec: 2 } },
    slabs: {
      op: "pack",
      from: "ohlc",
      kind: "cols",
      cols: ["t", "q0", "q1", "q2", "q3", "q4"],
      precision: "f32",
    },
  },
  outputs: { slabs: "slabs" },
};

/** @param {Record<string, number[]>} colsObj */
function makeNumericBatch(colsObj) {
  const keys = Object.keys(colsObj);
  const rows = keys.length > 0 ? colsObj[keys[0]].length : 0;
  /** @type {Record<string, any>} */
  const cols = Object.create(null);
  for (const k of keys) {
    cols[k] = { dtype: "f64", scale: 0, data: Float64Array.from(colsObj[k]), valid: null };
  }
  return { rows, cols };
}

/** @param {AsyncIterable<any>} upstream @param {{ params?: { binSec?: number }, signal?: AbortSignal }} ctx */
async function* candleBinsExt(upstream, { params, signal }) {
  const binMs = Math.max(500, (params?.binSec ?? 2) * 1000);
  let [bucket, t0, o, h, l, c, count] = [-1, 0, 0, -Infinity, Infinity, 0, 0];
  const flush = () => ({
    t: Number(((bucket * binMs - t0) / 1000).toFixed(1)),
    q0: l,
    q1: o,
    q2: (o + c) * 0.5,
    q3: c,
    q4: h,
  });

  for await (const batch of upstream) {
    if (signal?.aborted) break;
    const tsCol = batch.cols?.ts?.data;
    const pxCol = batch.cols?.price?.data;
    if (!tsCol || !pxCol) continue;
    const out = [];
    for (let i = 0; i < batch.rows; i += 1) {
      const ts = Number(tsCol[i]);
      const px = Number(pxCol[i]);
      if (!Number.isFinite(ts) || !Number.isFinite(px)) continue;
      const b = Math.floor(ts / binMs);
      if (bucket === -1) {
        [bucket, t0, o, h, l, c, count] = [b, b * binMs, px, px, px, px, 1];
      } else if (b > bucket) {
        out.push(flush());
        [bucket, o, h, l, c, count] = [b, px, px, px, px, 1];
      } else {
        if (px > h) h = px;
        if (px < l) l = px;
        c = px;
        count += 1;
      }
    }
    if (out.length > 0) {
      yield makeNumericBatch({
        t: out.map((r) => r.t),
        q0: out.map((r) => r.q0),
        q1: out.map((r) => r.q1),
        q2: out.map((r) => r.q2),
        q3: out.map((r) => r.q3),
        q4: out.map((r) => r.q4),
      });
    }
  }
  if (count > 0 && !signal?.aborted) {
    const last = flush();
    yield makeNumericBatch({
      t: [last.t],
      q0: [last.q0],
      q1: [last.q1],
      q2: [last.q2],
      q3: [last.q3],
      q4: [last.q4],
    });
  }
}

/** @param {{ signal: AbortSignal, syntheticOnly?: boolean }} ctx */
async function* liveTradeTickStream({ signal, syntheticOnly = false }) {
  /** @type {Array<{ ts: number, price: number }>} */
  const queue = [];
  /** @type {(() => void) | null} */
  let wake = null;
  let closed = false;
  let gotLive = false;

  /** @param {{ ts: number, price: number }} row */
  const push = (row) => {
    queue.push(row);
    if (queue.length > 512) queue.shift();
    const w = wake;
    wake = null;
    w?.();
  };

  /** @type {WebSocket | null} */
  let ws = null;
  if (!syntheticOnly) {
    try {
      ws = new WebSocket("wss://ws.kraken.com/v2");
      ws.addEventListener("open", () => {
        ws?.send(
          JSON.stringify({
            method: "subscribe",
            params: { channel: "trade", symbol: ["BTC/USD"] },
          }),
        );
      });
      ws.addEventListener("message", (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.channel === "trade" && Array.isArray(msg.data)) {
            gotLive = true;
            for (const tr of msg.data) {
              const px = Number(tr.price);
              const ts = tr.timestamp ? Date.parse(tr.timestamp) : Date.now();
              if (Number.isFinite(px)) push({ ts, price: px });
            }
          }
        } catch {}
      });
      ws.addEventListener("error", () => ws?.close());
    } catch {
      ws = null;
    }
  }

  let price = 98_420;
  const fallbackTimer = setInterval(() => {
    if (gotLive || signal.aborted) return;
    price = Math.max(1000, price + (Math.random() - 0.495) * 42);
    push({ ts: Date.now(), price: Number(price.toFixed(2)) });
  }, 220);

  const onAbort = () => {
    closed = true;
    clearInterval(fallbackTimer);
    ws?.close();
    const w = wake;
    wake = null;
    w?.();
  };
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    while (!closed && !signal.aborted) {
      if (queue.length === 0) {
        await new Promise((r) => {
          wake = () => r(undefined);
        });
      }
      if (queue.length > 0) {
        const batch = queue.splice(0, queue.length);
        yield makeNumericBatch({ ts: batch.map((r) => r.ts), price: batch.map((r) => r.price) });
      }
    }
  } finally {
    onAbort();
  }
}

/**
 * Synthetic offline byte generators for CSV & SSE streams so all 4 modes work without internet.
 * @param {"archive" | "usgs" | "wikimedia"} mode
 * @param {(n: number) => void} onBytes
 */
function makeSyntheticByteSource(mode, onBytes) {
  const enc = new TextEncoder();
  return async function* (/** @type {{ signal: AbortSignal }} */ { signal: s }) {
    if (mode === "wikimedia") {
      let i = 0;
      while (!s.aborted) {
        const oldLen = 1200 + ((i * 173) % 4000);
        const delta = Math.round(
          20 + Math.abs(Math.sin(i * 0.27)) * 420 + (i % 11 === 0 ? 520 : 0),
        );
        const chunk = enc.encode(
          `data: ${JSON.stringify({ timestamp: Date.now() / 1000, length: { old: oldLen, new: oldLen + delta } })}\n\n`,
        );
        onBytes(chunk.byteLength);
        yield chunk;
        i += 1;
        await new Promise((r) => setTimeout(r, 75));
      }
      return;
    }

    const total = mode === "archive" ? 8760 : 2400;
    const chunkRows = 240;
    const header =
      mode === "archive"
        ? "latitude,longitude\n-6.19,106.83\n\ntime,temperature_2m,relative_humidity_2m\n"
        : "time,latitude,longitude,depth,mag\n";
    const hBytes = enc.encode(header);
    onBytes(hBytes.byteLength);
    yield hBytes;

    for (let i = 0; i < total && !s.aborted; i += chunkRows) {
      const lines = [];
      const end = Math.min(total, i + chunkRows);
      for (let r = i; r < end; r += 1) {
        if (mode === "archive") {
          const temp = (27.5 + Math.sin(r * 0.26) * 3.8 + Math.cos(r * 0.00072) * 1.6).toFixed(1);
          const hum = Math.round(70 + Math.cos(r * 0.26) * 15);
          lines.push(`2025-01-01T00:00,${temp},${hum}`);
        } else {
          const mag = (1.6 + Math.abs(Math.sin(r * 0.08)) * 3.2 + (r % 37 === 0 ? 1.8 : 0)).toFixed(
            2,
          );
          lines.push(`2026-12-01T00:00:00Z,-6.2,106.8,10.0,${mag}`);
        }
      }
      const chunk = enc.encode(`${lines.join("\n")}\n`);
      onBytes(chunk.byteLength);
      yield chunk;
      await new Promise((r) => setTimeout(r, 22));
    }
  };
}

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  const hudEl = lmn("div", { class: "hud" });
  const spinner = lmn("span", { class: "spinner", hidden: true, "aria-hidden": "true" });
  const statusEl = lmn(
    "div",
    { class: "meta" },
    "Streams raw HTTP/WS (or Synthetic Offline) chunks -> DaBatch -> VisFrame slabs with O(chunk) RAM.",
  );
  const visHost = lmn("div");
  const slabPre = lmn("pre", null, "// Live streaming slab telemetry & backpressure stats");
  /** @type {"candles" | "usgs" | "archive" | "wikimedia"} */
  let activeMode = "candles";
  const modeSel = segmented({
    label: "Stream",
    ariaLabel: "Streaming dataset",
    value: /** @type {"candles" | "usgs" | "archive" | "wikimedia"} */ ("candles"),
    options: [
      { value: "candles", label: "1. BTC/USD Candles (WS / GBM)" },
      { value: "usgs", label: "2. USGS Quakes CSV" },
      { value: "archive", label: "3. Open-Meteo 58-Yr CSV" },
      { value: "wikimedia", label: "4. Wikimedia SSE Firehose" },
    ],
    onChange: (val) => {
      activeMode = val;
    },
    signal,
  });

  /** @type {any} */
  let activeVis = null;
  let simulateSlowVis = false;
  let syntheticOffline = false;

  const refreshHud = (extra = "") => {
    const s = da.inspect();
    hudEl.textContent =
      `[da.inspect] activePlans=${s.activePlans} | inflightChunks=${s.inflightChunks} | ` +
      `inflightPoints=${s.inflightPoints}/${s.maxInflightPoints} | retained=${s.retainedPoints} | ` +
      `stalls=${s.stalls}${extra ? ` · ${extra}` : ""}`;
  };
  const iv = setInterval(() => refreshHud(), 180);
  signal.addEventListener(
    "abort",
    () => {
      clearInterval(iv);
      da.quota({ maxDaInflightPoints: 524_288 });
      activeVis?.dispose();
    },
    { once: true },
  );
  refreshHud();

  async function startStream() {
    const mode = activeMode;
    spinner.hidden = false;
    try {
      await op({ key: "da-big-stream", signal }, async ({ signal: runSig }) => {
        const urls = {
          archive:
            "https://archive-api.open-meteo.com/v1/archive?latitude=-6.1862&longitude=106.8294&start_date=1968-01-01&end_date=2025-12-31&hourly=temperature_2m,relative_humidity_2m&format=csv",
          usgs: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_month.csv",
          wikimedia: "https://stream.wikimedia.org/v2/stream/recentchange",
        };
        const plan =
          mode === "archive"
            ? BIG_ARCHIVE_PLAN
            : mode === "usgs"
              ? BIG_USGS_PLAN
              : mode === "wikimedia"
                ? BIG_SSE_PLAN
                : BIG_CANDLE_PLAN;
        const windowByMode = { archive: 8760, usgs: 400, wikimedia: 80, candles: 56 };
        const streamStartMs = Date.now();
        const formatX =
          mode === "archive"
            ? (/** @type {number} */ h) =>
                new Date(Date.UTC(1968, 0, 1) + h * 3_600_000).toISOString().slice(0, 7)
            : mode === "candles"
              ? (/** @type {number} */ sec) =>
                  new Date(streamStartMs + sec * 1000).toLocaleTimeString([], {
                    hour12: false,
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })
              : (/** @type {number} */ seq) => `#${Math.round(seq).toLocaleString()}`;

        activeVis?.dispose();
        activeVis =
          mode === "candles"
            ? vis.candle(null, {
                windowX: windowByMode.candles,
                formatX,
                label: "BTC/USD 2s OHLC Candle Bins",
              })
            : vis.area(null, {
                windowX: windowByMode[mode],
                formatX,
                label: `${mode} corridor (sliding window)`,
              });
        visHost.replaceChildren(activeVis);

        const t0 = performance.now();
        let bytesRead = 0;
        let slabsReceived = 0;
        let usedFallback = syntheticOffline;
        /** @type {any} */
        let sourceFn = null;

        if (mode === "candles") {
          statusEl.textContent = syntheticOffline
            ? "Streaming synthetic BTC/USD GBM ticks -> 2s OHLC candle bins..."
            : "Connecting to live BTC/USD trade feed -> 2s OHLC candle bins...";
          sourceFn = (/** @type {{ signal: AbortSignal }} */ ctx) =>
            liveTradeTickStream({ signal: ctx.signal, syntheticOnly: syntheticOffline });
        } else if (syntheticOffline) {
          statusEl.textContent = `Streaming synthetic offline ${mode} chunks through ${mode === "wikimedia" ? "sseJson" : "csvStream"}...`;
          sourceFn = makeSyntheticByteSource(mode, (n) => {
            bytesRead += n;
          });
        } else {
          statusEl.textContent = `Opening HTTP ReadableStream (4s TTFB budget) -> ${urls[mode]} ...`;
          try {
            const fetchSig = AbortSignal.any([runSig, AbortSignal.timeout(4000)]);
            const res = await fetch(urls[mode], { signal: fetchSig });
            if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
            const body = res.body;
            sourceFn = async function* (/** @type {{ signal: AbortSignal }} */ { signal: s }) {
              const reader = body.getReader();
              try {
                while (!s.aborted) {
                  const { value, done } = await reader.read();
                  if (done) break;
                  bytesRead += value.byteLength;
                  if (slabsReceived === 0) {
                    statusEl.textContent = `Receiving HTTP bytes (${(bytesRead / 1024).toFixed(1)} KiB) -> parsing rows...`;
                  }
                  yield value;
                }
              } finally {
                reader.releaseLock();
              }
            };
          } catch (err) {
            if (runSig.aborted) return;
            usedFallback = true;
            statusEl.textContent = `Remote fetch timed out / unavailable (${err instanceof Error ? err.message : String(err)}) — streaming synthetic ${mode} rows...`;
            sourceFn = makeSyntheticByteSource(mode, (n) => {
              bytesRead += n;
            });
          }
        }

        const batchRows =
          mode === "wikimedia" || mode === "candles" ? 16 : mode === "usgs" ? 64 : 256;
        const handle = da(
          plan,
          {
            sources: { remoteBody: sourceFn },
            exts: { csvStream: csvStreamExt, sseJson: sseJsonExt, candleBins: candleBinsExt },
          },
          { signal: runSig, batchRows },
        );

        let emittedPoints = 0;
        const srcTag = usedFallback ? " [synthetic]" : "";
        for await (const frame of handle.stream("slabs", { signal: runSig })) {
          spinner.hidden = true;
          slabsReceived += 1;
          const [, N] = frame.shape;
          emittedPoints += N;
          const dtSec = (performance.now() - t0) / 1000;
          const mb = (bytesRead / 1048576).toFixed(2);
          statusEl.textContent =
            mode === "candles"
              ? `Streaming candles${srcTag}: ${emittedPoints} OHLC bins (${slabsReceived} slabs)`
              : `Streaming${srcTag}: ${mb} MiB read | ${slabsReceived} slabs | ${emittedPoints.toLocaleString()} pts (${Math.round(emittedPoints / Math.max(0.05, dtSec)).toLocaleString()} pts/s)`;
          slabPre.textContent = JSON.stringify(
            {
              slab: slabsReceived,
              shape: frame.shape,
              bufferBytes: frame.data.byteLength,
              originsF64: Array.from(frame.origins ?? []),
              inspect: da.inspect(),
            },
            null,
            2,
          );
          if (simulateSlowVis) await new Promise((r) => setTimeout(r, 45));
          activeVis.push(frame);
          refreshHud(mode === "candles" ? `${emittedPoints} candles` : `${mb} MiB streamed`);
        }

        if (!runSig.aborted) {
          statusEl.textContent += ` — Stream complete (${(performance.now() - t0).toFixed(0)} ms).`;
        }
        refreshHud();
      });
    } finally {
      spinner.hidden = true;
    }
  }

  host.append(
    hudEl,
    lmn("section", { class: "panel" }, [
      lmn("strong", null, "First-Class Streaming Normalization (CSV, SSE & Live WebSocket OHLC)"),
      modeSel,
      lmn("div", { class: "bar" }, [
        lmn(
          "button",
          {
            type: "button",
            class: "primary",
            do: ({ on }) => {
              on("click", () => void startStream(), { signal });
            },
          },
          [spinner, "Start Stream"],
        ),
        lmn(
          "button",
          {
            type: "button",
            class: "danger",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  op({ key: "da-big-stream" });
                  statusEl.textContent =
                    "Aborted via op({ key: 'da-big-stream' }) — reader closed & quota released.";
                  refreshHud();
                },
                { signal },
              );
            },
          },
          "Abort Stream",
        ),
        lmn(
          "button",
          {
            type: "button",
            do: ({ el: b, on }) => {
              on(
                "click",
                () => {
                  simulateSlowVis = !simulateSlowVis;
                  da.quota({ maxDaInflightPoints: simulateSlowVis ? 1024 : 524_288 });
                  b.textContent = simulateSlowVis
                    ? "Tight Quota: ON (1,024 pts)"
                    : "Simulate Tight Quota";
                  refreshHud();
                },
                { signal },
              );
            },
          },
          "Simulate Tight Quota",
        ),
        lmn("label", { class: "bar meta" }, [
          lmn("input", {
            type: "checkbox",
            do: ({ on }) => {
              on(
                "change",
                (e) => {
                  syntheticOffline = /** @type {HTMLInputElement} */ (e.target).checked;
                },
                { signal },
              );
            },
          }),
          "Synthetic Offline Stream",
        ]),
      ]),
      statusEl,
      visHost,
      slabPre,
    ]),
  );
}
