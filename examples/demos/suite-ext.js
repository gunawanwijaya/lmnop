// @ts-check
import csvStreamExt from "../../extensions/davis/csv.js";
import { downloadBlob, frameToCsv, frameToJson } from "../../extensions/davis/export.js";
import {
  createTileUnderlay,
  formatTileUrl,
  greatCircleArc,
  normalizeGeoStream,
  syncMapCamera,
} from "../../extensions/davis/geo.js";
import {
  normalizeLoki,
  normalizePrometheus,
  normalizePyroscope,
  normalizeTempo,
} from "../../extensions/davis/lgtm.js";
import {
  bindMediaSeekCursor,
  createEqualizer,
  sampleSpectrum,
  sampleWaveform,
} from "../../extensions/davis/media.js";
import { governPressure, streamRum } from "../../extensions/davis/rum.js";
import sseJsonExt from "../../extensions/davis/sse.js";
import chartLine from "../../extensions/layar/chart-line.js";
import heartbeatPill from "../../extensions/layar/heartbeat-pill.js";
import { stagePalette } from "../../extensions/layar/palette.js";
import urlSync from "../../extensions/layar/url.js";
import { wmKeys, wmTheme } from "../../extensions/layar/wm.js";
import { carousel } from "../../extensions/lmnop/carousel.js";
import { da } from "../../src/davis/da/da.js";
import { vis } from "../../src/davis/vis/vis.js";
import { resolveVisThemeColor } from "../../src/davis/vis/xy.js";
import { lay } from "../../src/layar/lay/lay.js";
import { lmn } from "../../src/lmn/lmn.js";
import { op } from "../../src/op/op.js";
import { segmented } from "../index.js";

/** @param {number} sec */
const fmtTime = (sec) => {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** @param {number} hz */
const fmtHz = (hz) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));

/**
 * Synthesize Bach's Prelude in C Major (BWV 846, public domain) into a 16-second 16-bit PCM WAV.
 * @returns {Uint8Array}
 */
function buildBachPreludeWav() {
  const sr = 22050;
  const bars = [
    [60, 64, 67, 72, 76],
    [60, 62, 69, 74, 77],
    [59, 62, 67, 74, 77],
    [60, 64, 67, 72, 76],
    [60, 64, 69, 76, 81],
    [60, 62, 66, 69, 74],
    [59, 62, 67, 74, 79],
    [59, 60, 64, 67, 72],
  ];
  const pattern = [0, 1, 2, 3, 4, 2, 3, 4, 0, 1, 2, 3, 4, 2, 3, 4];
  const stepSec = 0.125;
  const totalSamples = Math.floor(bars.length * pattern.length * stepSec * sr);
  const pcm = new Float32Array(totalSamples);

  for (let b = 0; b < bars.length; b += 1) {
    const chord = bars[b];
    for (let p = 0; p < pattern.length; p += 1) {
      const midi = chord[pattern[p]];
      const freq = 440 * 2 ** ((midi - 69) / 12);
      const start = Math.floor((b * pattern.length + p) * stepSec * sr);
      const durSamples = Math.min(
        totalSamples - start,
        Math.floor((pattern[p] < 2 ? 1.1 : 0.65) * sr),
      );
      const amp = pattern[p] === 0 ? 0.24 : pattern[p] === 1 ? 0.18 : 0.14;
      for (let i = 0; i < durSamples; i += 1) {
        const t = i / sr;
        const env = Math.min(1, t / 0.008) * Math.exp(-t * (pattern[p] < 2 ? 2.4 : 4.2));
        const w = 2 * Math.PI * freq * t;
        const sig =
          Math.sin(w) +
          0.42 * Math.sin(2 * w) +
          0.18 * Math.sin(3 * w) +
          0.08 * Math.sin(4 * w) +
          0.04 * Math.sin(6 * w);
        pcm[start + i] += sig * env * amp;
      }
    }
  }

  const dataBytes = totalSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const writeStr = (/** @type {number} */ off, /** @type {string} */ str) => {
    for (let i = 0; i < str.length; i += 1) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < totalSamples; i += 1) {
    const clamped = Math.max(-1, Math.min(1, pcm[i] * 0.85));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  return new Uint8Array(buf);
}

/** @param {string} title @param {string} val @param {string} [rating] */
const makeKpi = (title, val, rating) =>
  lmn("div", { class: "ext-kpi", ...(rating ? { "data-rating": rating } : {}) }, [
    lmn("span", { class: "meta" }, title),
    lmn("strong", null, val),
  ]);

/** @param {string} label @param {HTMLElement} preEl */
const makeDetails = (label, preEl) =>
  lmn("details", { class: "ext-details" }, [lmn("summary", null, label), preEl]);

/**
 * Tab 3: extensions/davis/{csv, sse, geo, export}.js — tables + live Tile38 vis.geo() map + camera sync
 * @param {AbortSignal} signal
 */
function buildIngestTab(signal) {
  const enc = new TextEncoder();
  const kpiHost = lmn("div", { class: "ext-kpis" });
  const csvHost = lmn("div", { class: "stack" });
  const sseTbody = lmn("tbody");
  const sseHost = lmn("div", { class: "stack" }, [
    lmn("strong", null, "sseJson() Live Output"),
    lmn("table", null, [
      lmn("thead", null, [
        lmn("tr", null, [
          lmn("th", null, "Seq"),
          lmn("th", null, "Wiki"),
          lmn("th", null, "Byte Delta"),
        ]),
      ]),
      sseTbody,
    ]),
  ]);
  const geoHost = lmn("div", { class: "ext-geo-wrap" });
  const geoMeta = lmn("div", { class: "meta" });
  const rawPre = lmn("pre", null, "// Click Re-run to test csv, sse, geo & export");

  const tileUnderlay = createTileUnderlay({ signal });
  /** @type {any} */
  let geoChart = null;
  /** @type {ReturnType<typeof da.geo> | null} */
  let lastGeoFrame = null;
  let tickSeq = 0;

  /** @type {Record<string, [number, number, number, number]>} */
  const CAMERAS = {
    sea: [99.5, 114.5, -8.5, 3.2],
    jkt: [105.4, 108.4, -7.2, -5.0],
    sin: [102.6, 105.2, 0.3, 2.4],
  };
  let curBounds = CAMERAS.sea;
  /** @type {Set<() => void>} */
  const mapListeners = new Set();
  const mockMap = {
    getBounds: () => ({
      getWest: () => curBounds[0],
      getEast: () => curBounds[1],
      getSouth: () => curBounds[2],
      getNorth: () => curBounds[3],
    }),
    on: (/** @type {string} */ _ev, /** @type {() => void} */ cb) => mapListeners.add(cb),
    off: (/** @type {string} */ _ev, /** @type {() => void} */ cb) => mapListeners.delete(cb),
  };

  /** @type {(() => void) | null} */
  let stopCam = null;
  signal.addEventListener(
    "abort",
    () => {
      stopCam?.();
      geoChart?.dispose();
    },
    { once: true },
  );

  const renderTile38Map = () => {
    tickSeq += 1;
    const t = tickSeq * 0.45;
    const rawTile38 = {
      command: "set",
      ts: Date.now(),
      objects: [
        {
          id: "fleet-jkt",
          object: {
            type: "Point",
            coordinates: [106.82 + Math.sin(t) * 0.35, -6.18 + Math.cos(t) * 0.25],
          },
          value: 88,
        },
        {
          id: "fleet-sin",
          object: {
            type: "Point",
            coordinates: [103.82 + Math.cos(t) * 0.25, 1.35 + Math.sin(t) * 0.18],
          },
          value: 94,
        },
        {
          id: "fleet-sub",
          object: {
            type: "Point",
            coordinates: [112.75 + Math.sin(t * 0.7) * 0.3, -7.25 + Math.cos(t * 0.7) * 0.2],
          },
          value: 76,
        },
      ],
    };
    const geoEvents = normalizeGeoStream(rawTile38);
    const arcJktSin = greatCircleArc([106.8294, -6.1862], [103.8198, 1.3521], 24);
    const arcJktSub = greatCircleArc([106.8294, -6.1862], [112.7521, -7.2575], 24);
    lastGeoFrame = da.geo(
      {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { name: "JKT ↔ SIN Geodesic", value: 90 },
            geometry: { type: "LineString", coordinates: arcJktSin },
          },
          {
            type: "Feature",
            properties: { name: "JKT ↔ SUB Geodesic", value: 80 },
            geometry: { type: "LineString", coordinates: arcJktSub },
          },
          ...geoEvents.map((ev) => ({
            type: "Feature",
            properties: { name: `${ev.id} (tick #${tickSeq})`, value: ev.value ?? 50 },
            geometry: { type: "Point", coordinates: [ev.lon, ev.lat] },
          })),
        ],
      },
      { prop: "value", labelProp: "name" },
    );

    stopCam?.();
    geoChart?.dispose();
    geoChart = vis.geo(lastGeoFrame, {
      projection: "mercator",
      label: `Live Tile38 normalizeGeoStream() + syncMapCamera() (tick #${tickSeq})`,
      underlay: tileUnderlay,
    });
    geoHost.replaceChildren(geoChart);
    stopCam = syncMapCamera(geoChart, mockMap, { signal });
    return geoEvents;
  };

  const runIngest = async () => {
    const csvHandle = da(
      /** @type {any} */ ({
        version: 1,
        nodes: {
          raw: { op: "source", bind: "bytes" },
          rows: {
            op: "via",
            from: "raw",
            ext: "csvStream",
            params: { headerPrefix: "time", withSeq: true },
          },
        },
        outputs: { rows: "rows" },
      }),
      {
        sources: {
          bytes: async function* () {
            yield enc.encode("time,temp,hum\n12:00,29.4,71\n13:00,30.1,68\n14:00,31.2,64\n");
          },
        },
        exts: { csvStream: csvStreamExt },
      },
      { signal, batchRows: 4 },
    );
    const sseHandle = da(
      /** @type {any} */ ({
        version: 1,
        nodes: {
          raw: { op: "source", bind: "bytes" },
          events: {
            op: "via",
            from: "raw",
            ext: "sseJson",
            params: {
              map: (/** @type {any} */ ev, /** @type {number} */ seq) => ({
                seq,
                wiki: String(ev.wiki ?? "idwiki"),
                delta: Number(ev.delta ?? 0),
              }),
            },
          },
        },
        outputs: { events: "events" },
      }),
      {
        sources: {
          bytes: async function* () {
            yield enc.encode(
              'data: {"wiki":"idwiki","delta":42}\n\ndata: {"wiki":"enwiki","delta":18}\n\ndata: {"wiki":"jawiki","delta":96}\n\n',
            );
          },
        },
        exts: { sseJson: sseJsonExt },
      },
      { signal, batchRows: 4 },
    );

    const [csvRows, sseRows] = await Promise.all([
      csvHandle.collect("rows"),
      sseHandle.collect("events"),
    ]);
    if (signal.aborted) return;

    const geoEvents = renderTile38Map();
    const tileUrl = formatTileUrl("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      z: 11,
      x: 1612,
      y: 1054,
    });

    kpiHost.replaceChildren(
      makeKpi("CSV Rows", String(csvRows.length), "good"),
      makeKpi("SSE Events", String(sseRows.length), "good"),
      makeKpi("Tile38 Fleet Pts", String(geoEvents.length), "good"),
      makeKpi("Camera Sync", "active", "good"),
    );

    csvHost.replaceChildren(
      lmn("strong", null, "csvStream() Output"),
      lmn("table", null, [
        lmn("thead", null, [
          lmn("tr", null, [
            lmn("th", null, "#"),
            lmn("th", null, "Time"),
            lmn("th", null, "Temp"),
            lmn("th", null, "Humidity"),
          ]),
        ]),
        lmn(
          "tbody",
          null,
          csvRows.map((/** @type {any} */ r) =>
            lmn("tr", null, [
              lmn("td", null, String(r._seq)),
              lmn("td", null, String(r.time)),
              lmn("td", null, `${r.temp} °C`),
              lmn("td", null, `${r.hum}%`),
            ]),
          ),
        ),
      ]),
    );

    sseTbody.replaceChildren(
      ...sseRows.map((/** @type {any} */ r) =>
        lmn("tr", null, [
          lmn("td", null, String(r.seq)),
          lmn("td", null, String(r.wiki)),
          lmn("td", null, `+${r.delta} B`),
        ]),
      ),
    );

    geoMeta.textContent = `Tile URL: ${tileUrl} · Camera: lon [${curBounds[0]}, ${curBounds[1]}] lat [${curBounds[2]}, ${curBounds[3]}]`;
    rawPre.textContent = JSON.stringify(
      { csvRows, sseRows, geoEvents, tileUrl, bounds: curBounds },
      null,
      2,
    );
  };
  void runIngest();

  const streamLiveSse = async () => {
    await op({ key: "ext-live-sse", signal }, async ({ signal: runSig }) => {
      const wikis = ["idwiki", "enwiki", "jawiki", "dewiki", "frwiki"];
      sseTbody.replaceChildren();
      let seen = 0;
      for await (const rawEv of sseJsonExt(
        (async function* () {
          for (let i = 0; i < 6 && !runSig.aborted; i += 1) {
            const wiki = wikis[i % wikis.length];
            const delta = 18 + ((i * 37) % 140);
            yield enc.encode(`data: ${JSON.stringify({ wiki, delta })}\n\n`);
            await new Promise((r) => setTimeout(r, 220));
          }
        })(),
        {
          signal: runSig,
          params: {
            map: (/** @type {any} */ ev, /** @type {number} */ seq) => ({
              seq,
              wiki: String(ev.wiki ?? "idwiki"),
              delta: Number(ev.delta ?? 0),
            }),
          },
        },
      )) {
        if (runSig.aborted) break;
        const row = /** @type {any} */ (rawEv);
        seen += 1;
        sseTbody.prepend(
          lmn("tr", null, [
            lmn("td", null, String(row.seq ?? seen)),
            lmn("td", null, String(row.wiki ?? "idwiki")),
            lmn("td", null, `+${Number(row.delta ?? 0)} B`),
          ]),
        );
        const strong = kpiHost.children[1]?.querySelector("strong");
        if (strong) strong.textContent = `${seen} live`;
      }
    });
  };

  /** @param {"sea" | "jkt" | "sin"} key */
  const moveCam = (key) => {
    curBounds = CAMERAS[key];
    for (const cb of mapListeners) cb();
    geoMeta.textContent = `syncMapCamera() -> ${key.toUpperCase()} bounds: lon [${curBounds[0]}, ${curBounds[1]}] lat [${curBounds[2]}, ${curBounds[3]}]`;
  };

  return lmn("div", { class: "ext-panel", role: "tabpanel", hidden: true }, [
    lmn("div", { class: "bar" }, [
      lmn("strong", null, "extensions/davis/{csv, sse, geo, export}.js"),
      lmn(
        "button",
        {
          type: "button",
          class: "primary push-end",
          do: ({ on }) => {
            on("click", () => void streamLiveSse(), { signal });
          },
        },
        "Stream Live SSE",
      ),
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on(
              "click",
              () => {
                renderTile38Map();
              },
              { signal },
            );
          },
        },
        "Push Tile38 Tick",
      ),
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on("click", () => moveCam("sea"), { signal });
          },
        },
        "Cam: SE Asia",
      ),
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on("click", () => moveCam("jkt"), { signal });
          },
        },
        "Cam: Jakarta",
      ),
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on("click", () => moveCam("sin"), { signal });
          },
        },
        "Cam: Singapore",
      ),
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on(
              "click",
              () => {
                if (lastGeoFrame)
                  downloadBlob(
                    frameToCsv(lastGeoFrame, { precision: 4 }),
                    "tile38-fleet.csv",
                    "text/csv;charset=utf-8",
                  );
              },
              { signal },
            );
          },
        },
        "Export CSV",
      ),
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on(
              "click",
              () => {
                if (lastGeoFrame)
                  downloadBlob(
                    frameToJson(lastGeoFrame, { precision: 4, indent: 2 }),
                    "tile38-fleet.json",
                    "application/json;charset=utf-8",
                  );
              },
              { signal },
            );
          },
        },
        "Export JSON",
      ),
    ]),
    kpiHost,
    geoHost,
    geoMeta,
    lmn("div", { class: "grid-2" }, [csvHost, sseHost]),
    makeDetails("Raw Normalized JSON", rawPre),
  ]);
}

/**
 * Tab 4: extensions/davis/lgtm.js — live <da-vis> charts + Loki log table
 * @param {AbortSignal} signal
 */
function buildLgtmTab(signal) {
  const visHost = lmn("div", { class: "stack" });
  const rawPre = lmn("pre");
  /** @type {any} */
  let activeChart = null;
  signal.addEventListener("abort", () => activeChart?.dispose(), { once: true });

  /** @type {"prometheus" | "tempo" | "pyroscope" | "loki"} */
  let lgtmKind = "prometheus";
  const lgtmSel = segmented({
    label: "LGTM",
    ariaLabel: "LGTM normalizer",
    value: /** @type {"prometheus" | "tempo" | "pyroscope" | "loki"} */ ("prometheus"),
    options: [
      { value: "prometheus", label: "Prometheus (Line)" },
      { value: "tempo", label: "Tempo (Traces)" },
      { value: "pyroscope", label: "Pyroscope (Flame)" },
      { value: "loki", label: "Loki (Logs)" },
    ],
    onChange: (val) => {
      lgtmKind = val;
      renderLgtm();
    },
    signal,
  });

  const renderLgtm = () => {
    activeChart?.dispose();
    activeChart = null;
    const m = lgtmKind;

    if (m === "prometheus") {
      const rows = normalizePrometheus({
        data: {
          resultType: "matrix",
          result: [
            {
              metric: { __name__: "http_req_duration_ms", region: "id-jkt" },
              values: [
                [1734480000, "14.2"],
                [1734480015, "18.4"],
                [1734480030, "24.1"],
                [1734480045, "19.8"],
                [1734480060, "28.6"],
                [1734480075, "21.3"],
                [1734480090, "16.5"],
                [1734480105, "22.9"],
              ],
            },
          ],
        },
      });
      const t0 = rows[0]?.ts ?? 0;
      const frame = da.frame([rows.map((r) => (r.ts - t0) / 1000), rows.map((r) => r.value)], {
        kind: "cols",
        cols: ["sec", "ms"],
      });
      activeChart = vis.line(frame, {
        label: "normalizePrometheus -> http_req_duration_ms (id-jkt)",
      });
      visHost.replaceChildren(activeChart);
      rawPre.textContent = JSON.stringify(rows, null, 2);
    } else if (m === "tempo") {
      const base = 1734480000000;
      const rows = normalizeTempo({
        batches: [
          {
            resource: {
              attributes: [{ key: "service.name", value: { stringValue: "edge-gateway" } }],
            },
            scopeSpans: [
              {
                spans: [
                  {
                    traceId: "tr-01",
                    spanId: "s1",
                    parentSpanId: "",
                    name: "GET /v1/checkout",
                    startTimeUnixNano: base,
                    endTimeUnixNano: base + 84,
                  },
                  {
                    traceId: "tr-01",
                    spanId: "s2",
                    parentSpanId: "s1",
                    name: "jwt.verify",
                    startTimeUnixNano: base + 4,
                    endTimeUnixNano: base + 18,
                  },
                ],
              },
            ],
          },
          {
            resource: {
              attributes: [{ key: "service.name", value: { stringValue: "orders-svc" } }],
            },
            scopeSpans: [
              {
                spans: [
                  {
                    traceId: "tr-01",
                    spanId: "s3",
                    parentSpanId: "s1",
                    name: "orders.reserve",
                    startTimeUnixNano: base + 20,
                    endTimeUnixNano: base + 68,
                  },
                  {
                    traceId: "tr-01",
                    spanId: "s4",
                    parentSpanId: "s3",
                    name: "pg.insert_tx",
                    startTimeUnixNano: base + 26,
                    endTimeUnixNano: base + 58,
                  },
                  {
                    traceId: "tr-01",
                    spanId: "s5",
                    parentSpanId: "s1",
                    name: "qris.notify",
                    startTimeUnixNano: base + 62,
                    endTimeUnixNano: base + 82,
                  },
                ],
              },
            ],
          },
        ],
      });
      const t0 = rows[0]?.startMs ?? 0;
      const frame = da.frame(
        [
          rows.map((r) => r.startMs - t0),
          rows.map((r) => r.durationMs),
          rows.map((_, i) => i),
          rows.map((r) => (r.durationMs > 40 ? 2 : 0)),
        ],
        { kind: "cols", cols: ["start", "dur", "lane", "status"] },
      );
      activeChart = vis(frame, { label: "normalizeTempo -> Trace Waterfall (ms)" });
      visHost.replaceChildren(
        activeChart,
        lmn("table", null, [
          lmn("thead", null, [
            lmn("tr", null, [
              lmn("th", null, "Service"),
              lmn("th", null, "Span"),
              lmn("th", null, "Start"),
              lmn("th", null, "Duration"),
            ]),
          ]),
          lmn(
            "tbody",
            null,
            rows.map((r) =>
              lmn("tr", null, [
                lmn("td", null, r.service),
                lmn("td", null, r.name),
                lmn("td", null, `+${r.startMs - t0} ms`),
                lmn("td", null, `${r.durationMs} ms`),
              ]),
            ),
          ),
        ]),
      );
      rawPre.textContent = JSON.stringify(rows, null, 2);
    } else if (m === "pyroscope") {
      const rows = normalizePyroscope({
        flamebearer: {
          sampleRate: 100,
          units: "samples",
          names: ["main", "parseAst", "evalDag", "packSlab", "emitCanvas", "flushDom"],
          levels: [
            [0, 32, 2, 0],
            [0, 12, 4, 1, 0, 20, 3, 2],
            [0, 10, 10, 3, 2, 11, 6, 4, 0, 7, 7, 5],
          ],
        },
      });
      const frame = da.frame(
        [
          rows.map((r) => r.startMs),
          rows.map((r) => r.durationMs),
          rows.map((r) => r.level),
          rows.map((r) => (r.selfMs >= 80 ? 2 : 0)),
        ],
        { kind: "cols", cols: ["start", "dur", "level", "hot"] },
      );
      activeChart = vis(frame, { label: "normalizePyroscope -> CPU Flame Spans (ms)" });
      visHost.replaceChildren(activeChart);
      rawPre.textContent = JSON.stringify(rows, null, 2);
    } else {
      const rows = normalizeLoki({
        data: {
          result: [
            {
              stream: { app: "checkout", level: "info" },
              values: [
                ["1734480000000000000", "42.5"],
                ["1734480005000000000", "order created id=901 region=id-jkt"],
                ["1734480010000000000", "38.2"],
              ],
            },
            {
              stream: { app: "checkout", level: "warn" },
              values: [["1734480015000000000", "retry #1 upstream qris-gateway 503"]],
            },
          ],
        },
      });
      visHost.replaceChildren(
        lmn("table", null, [
          lmn("thead", null, [
            lmn("tr", null, [
              lmn("th", null, "Time"),
              lmn("th", null, "Stream"),
              lmn("th", null, "Log / Metric"),
              lmn("th", null, "Numeric"),
            ]),
          ]),
          lmn(
            "tbody",
            null,
            rows.map((r) =>
              lmn("tr", null, [
                lmn("td", null, new Date(r.ts).toISOString().slice(11, 19)),
                lmn("td", null, `${r.stream.app}:${r.stream.level}`),
                lmn("td", null, r.line),
                lmn("td", null, r.value !== undefined ? String(r.value) : "—"),
              ]),
            ),
          ),
        ]),
      );
      rawPre.textContent = JSON.stringify(rows, null, 2);
    }
  };
  renderLgtm();

  return lmn("div", { class: "ext-panel", role: "tabpanel", hidden: true }, [
    lgtmSel,
    visHost,
    makeDetails("Raw Normalized JSON", rawPre),
  ]);
}

/**
 * Tab 5: extensions/davis/media.js — Bach Prelude in C PCM player + slow stream sim + 10-band EQ
 * @param {AbortSignal} signal
 */
function buildMediaTab(signal) {
  /** @type {Uint8Array | null} */
  let wavBytesCache = null;
  const audioEl = /** @type {HTMLAudioElement} */ (lmn("audio", { preload: "auto", loop: true }));
  let objectUrl = "";
  const ensureWavBytes = () => {
    if (!wavBytesCache) wavBytesCache = buildBachPreludeWav();
    if (!objectUrl) {
      objectUrl = URL.createObjectURL(
        new Blob([/** @type {BlobPart} */ (wavBytesCache)], { type: "audio/wav" }),
      );
      audioEl.src = objectUrl;
    }
    return wavBytesCache;
  };

  const canvas = /** @type {HTMLCanvasElement} */ (
    lmn("canvas", { class: "media-canvas", width: 760, height: 170 })
  );
  const playBtn = /** @type {HTMLButtonElement} */ (
    lmn("button", { type: "button", class: "primary" }, "▶ Play")
  );
  const muteBtn = /** @type {HTMLButtonElement} */ (lmn("button", { type: "button" }, "🔊 Audio"));
  const streamSpinner = lmn("span", { class: "spinner", hidden: true, "aria-hidden": "true" });
  const streamBtn = /** @type {HTMLButtonElement} */ (
    lmn("button", { type: "button" }, [streamSpinner, "Simulate Slow Stream"])
  );
  const trackLabel = lmn(
    "span",
    { class: "meta push-end" },
    "J.S. Bach — Prelude in C (BWV 846 · PCM Blob)",
  );
  const timeEl = lmn("span", { class: "meta" }, "0:00 / 0:16");
  const scrubRange = /** @type {HTMLInputElement} */ (
    lmn("input", {
      type: "range",
      min: "0",
      max: "100",
      step: "0.25",
      value: "0",
      "aria-label": "Seek track position",
    })
  );
  const progFill = /** @type {HTMLElement} */ (lmn("div", { class: "media-prog-fill" }));
  const progLabel = lmn("span", { class: "meta" });
  const progWrap = lmn("div", { class: "media-prog-wrap", hidden: true }, [
    progLabel,
    lmn("div", { class: "media-prog-track" }, [progFill]),
  ]);

  const seekCursor = /** @type {EventTarget & { x?: number | null }} */ (new EventTarget());
  const seekBind = bindMediaSeekCursor(audioEl, seekCursor, {
    spanX: 100,
    signal,
    onSeek: (sec) => {
      timeEl.textContent = `${fmtTime(sec)} / ${fmtTime(audioEl.duration || 16)}`;
    },
  });

  /** @type {AudioContext | null} */
  let audioCtx = null;
  /** @type {MediaElementAudioSourceNode | null} */
  let mediaSrc = null;
  /** @type {ReturnType<typeof createEqualizer> | null} */
  let eq = null;
  /** @type {Float32Array | undefined} */
  let peaks;
  let rafId = 0;

  const BAND_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const bandGains = new Float32Array(BAND_FREQS.length);
  /** @type {Array<{ input: HTMLInputElement, readout: Element }>} */
  const bandCtrls = [];

  const ensureAudioGraph = async () => {
    const Ctx = globalThis.AudioContext;
    if (!Ctx) return false;
    if (!audioCtx) {
      audioCtx = new Ctx();
      eq = createEqualizer(audioCtx, {
        frequencies: BAND_FREQS,
        fftSize: 1024,
        smoothingTimeConstant: 0.78,
      });
      for (let i = 0; i < bandGains.length; i += 1) eq.setBandGain(i, bandGains[i]);
      mediaSrc = audioCtx.createMediaElementSource(audioEl);
      mediaSrc.connect(eq.input);
      eq.output.connect(audioCtx.destination);
    }
    if (audioCtx.state === "suspended") await audioCtx.resume();
    return true;
  };

  /** @param {readonly number[]} gains */
  const applyPreset = (gains) => {
    for (let i = 0; i < BAND_FREQS.length; i += 1) {
      const db = gains[i] ?? 0;
      bandGains[i] = db;
      eq?.setBandGain(i, db);
      bandCtrls[i].input.value = String(db);
      bandCtrls[i].readout.textContent = `${db > 0 ? "+" : ""}${db}dB`;
    }
  };

  const drawFrame = () => {
    if (signal.aborted) return;
    const g = canvas.getContext("2d");
    if (g) {
      const [w, h] = [canvas.width, canvas.height];
      g.clearRect(0, 0, w, h);
      const accent = resolveVisThemeColor(canvas, "--vis-accent", "#38bdf8");
      const scrub = resolveVisThemeColor(canvas, "--vis-scrub", "#fbbf24");
      const grid = resolveVisThemeColor(canvas, "--vis-grid", "rgba(148,163,184,0.2)");
      const muted = resolveVisThemeColor(canvas, "--vis-muted", "#94a3b8");

      g.strokeStyle = grid;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, h * 0.25);
      g.lineTo(w, h * 0.25);
      g.stroke();

      if (eq) {
        const spec = sampleSpectrum(eq.analyser, { bins: 32, peaks, peakDecay: 0.014 });
        peaks = spec.peaks;
        const wf = sampleWaveform(eq.analyser, { points: 128 });
        const barW = (w - 16) / spec.mag.length;
        const baseY = h - 10;
        const maxBarH = h * 0.62;

        g.fillStyle = accent;
        for (let i = 0; i < spec.mag.length; i += 1) {
          const bh = Math.max(2, spec.mag[i] * maxBarH);
          const x = 8 + i * barW;
          g.globalAlpha = 0.85;
          g.fillRect(x + 1.5, baseY - bh, Math.max(2, barW - 3), bh);
          const py = baseY - spec.peaks[i] * maxBarH;
          g.globalAlpha = 1;
          g.fillStyle = scrub;
          g.fillRect(x + 1.5, py - 2, Math.max(2, barW - 3), 2.5);
          g.fillStyle = accent;
        }

        g.strokeStyle = scrub;
        g.lineWidth = 1.6;
        g.beginPath();
        for (let i = 0; i < wf.sample.length; i += 1) {
          const px = 8 + (i / (wf.sample.length - 1)) * (w - 16);
          const py = h * 0.25 + wf.sample[i] * (h * 0.2);
          if (i === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        }
        g.stroke();
      } else {
        g.fillStyle = muted;
        g.font = "12px ui-monospace, monospace";
        g.textAlign = "center";
        g.fillText(
          "Press ▶ Play to run live 10-band Web Audio EQ, spectrum & waveform",
          w / 2,
          h / 2,
        );
      }
    }
    if (!audioEl.paused && !signal.aborted) {
      rafId = requestAnimationFrame(drawFrame);
    } else {
      rafId = 0;
    }
  };

  const syncTransport = () => {
    playBtn.textContent = audioEl.paused ? "▶ Play" : "⏸ Pause";
    const dur = Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 16;
    timeEl.textContent = `${fmtTime(audioEl.currentTime)} / ${fmtTime(dur)}`;
    scrubRange.value = String(((audioEl.currentTime / dur) * 100).toFixed(2));
    seekBind.sync();
  };

  audioEl.addEventListener("timeupdate", syncTransport, { signal });
  audioEl.addEventListener("loadedmetadata", syncTransport, { signal });
  audioEl.addEventListener(
    "play",
    () => {
      syncTransport();
      if (!rafId) rafId = requestAnimationFrame(drawFrame);
    },
    { signal },
  );
  audioEl.addEventListener("pause", syncTransport, { signal });

  playBtn.addEventListener(
    "click",
    async () => {
      if (audioEl.paused) {
        ensureWavBytes();
        await ensureAudioGraph();
        await audioEl.play().catch(() => {});
      } else {
        audioEl.pause();
      }
      syncTransport();
    },
    { signal },
  );

  muteBtn.addEventListener(
    "click",
    () => {
      audioEl.muted = !audioEl.muted;
      muteBtn.textContent = audioEl.muted ? "🔇 Muted" : "🔊 Audio";
    },
    { signal },
  );

  scrubRange.addEventListener(
    "input",
    () => {
      seekCursor.dispatchEvent(
        new CustomEvent("scrub", { detail: { x: Number(scrubRange.value) } }),
      );
    },
    { signal },
  );

  streamBtn.addEventListener(
    "click",
    async () => {
      streamSpinner.hidden = false;
      progWrap.hidden = false;
      progFill.style.width = "0%";
      try {
        await op({ key: "ext-media-slow-stream", signal }, async ({ signal: s }) => {
          const wavBytes = ensureWavBytes();
          audioEl.pause();
          const chunkCount = 24;
          const chunkSize = Math.ceil(wavBytes.byteLength / chunkCount);
          /** @type {Uint8Array[]} */
          const chunks = [];
          let loaded = 0;
          for (let i = 0; i < chunkCount; i += 1) {
            if (s.aborted) return;
            await new Promise((r) => setTimeout(r, 55));
            if (s.aborted) return;
            const slice = wavBytes.subarray(
              i * chunkSize,
              Math.min(wavBytes.byteLength, (i + 1) * chunkSize),
            );
            chunks.push(slice);
            loaded += slice.byteLength;
            const pct = Math.round((loaded / wavBytes.byteLength) * 100);
            progFill.style.width = `${pct}%`;
            progLabel.textContent = `Streaming simulated 3G WAV chunks: ${(loaded / 1024).toFixed(0)} / ${(wavBytes.byteLength / 1024).toFixed(0)} KiB (${pct}%)`;
          }
          const nextUrl = URL.createObjectURL(
            new Blob(/** @type {BlobPart[]} */ (chunks), { type: "audio/wav" }),
          );
          if (objectUrl) URL.revokeObjectURL(objectUrl);
          objectUrl = nextUrl;
          audioEl.src = objectUrl;
          trackLabel.textContent = "J.S. Bach — Prelude in C (streamed 24 chunks)";
          await ensureAudioGraph();
          await audioEl.play().catch(() => {});
          progLabel.textContent = "Stream buffered (100%) — playing through 10-band EQ";
        });
      } finally {
        streamSpinner.hidden = true;
      }
    },
    { signal },
  );

  const fileInput = /** @type {HTMLInputElement} */ (
    lmn("input", {
      type: "file",
      accept: "audio/*",
      "aria-label": "Load local audio file",
      do: ({ on }) => {
        on(
          "change",
          async () => {
            const file = fileInput.files?.[0];
            if (!file) return;
            const nextUrl = URL.createObjectURL(file);
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            objectUrl = nextUrl;
            audioEl.src = objectUrl;
            trackLabel.textContent = file.name;
            progWrap.hidden = true;
            await ensureAudioGraph();
            await audioEl.play().catch(() => {});
          },
          { signal },
        );
      },
    })
  );

  const eqGrid = lmn(
    "div",
    { class: "eq-grid" },
    BAND_FREQS.map((hz, i) => {
      const readout = lmn("span", { class: "meta" }, "0dB");
      const inp = /** @type {HTMLInputElement} */ (
        lmn("input", {
          type: "range",
          min: "-12",
          max: "12",
          step: "1",
          value: "0",
          "aria-label": `${fmtHz(hz)} Hz gain`,
          do: ({ on }) => {
            on(
              "input",
              () => {
                const db = Number(inp.value);
                bandGains[i] = db;
                eq?.setBandGain(i, db);
                readout.textContent = `${db > 0 ? "+" : ""}${db}dB`;
              },
              { signal },
            );
          },
        })
      );
      bandCtrls.push({ input: inp, readout });
      return lmn("label", { class: "eq-band" }, [lmn("strong", null, fmtHz(hz)), inp, readout]);
    }),
  );

  const PRESETS = /** @type {const} */ ([
    ["Flat", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    ["Bass", [8, 7, 5, 2, 0, -1, 0, 1, 2, 2]],
    ["Vocal", [-3, -2, 0, 2, 5, 6, 5, 3, 1, 0]],
    ["Treble", [-2, -1, 0, 0, 1, 2, 4, 6, 8, 9]],
  ]);

  window.addEventListener(
    "lmnop:theme",
    () => {
      if (!rafId) drawFrame();
    },
    { signal },
  );
  signal.addEventListener(
    "abort",
    () => {
      if (rafId) cancelAnimationFrame(rafId);
      audioEl.pause();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      seekBind.stop();
      mediaSrc?.disconnect();
      eq?.disconnect();
      if (audioCtx) void audioCtx.close().catch(() => {});
    },
    { once: true },
  );

  drawFrame();

  return lmn("div", { class: "ext-panel", role: "tabpanel", hidden: true }, [
    lmn("div", { class: "bar" }, [
      playBtn,
      muteBtn,
      streamBtn,
      lmn("label", { class: "file-btn" }, ["Load Audio...", fileInput]),
      trackLabel,
    ]),
    progWrap,
    lmn("div", { class: "media-scrub" }, [scrubRange, timeEl]),
    canvas,
    lmn("div", { class: "bar" }, [
      lmn("strong", null, "10-Band Biquad EQ (createEqualizer)"),
      ...PRESETS.map(([name, vals]) =>
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on("click", () => applyPreset(vals), { signal });
            },
          },
          name,
        ),
      ),
    ]),
    eqGrid,
  ]);
}

/**
 * Tab 6: extensions/davis/rum.js — live RUM stream, governor pressure & <da-vis> trace
 * @param {AbortSignal} signal
 */
function buildRumTab(signal) {
  const kpiHost = lmn("div", { class: "ext-kpis" });
  const chartHost = lmn("div");
  const rawPre = lmn("pre", null, "// Click Start RUM + Governor to sample live metrics");

  let simP95 = 4.5;
  let sampleIdx = 0;
  /** @type {AbortController | null} */
  let rumCtrl = null;
  /** @type {ReturnType<typeof governPressure> | null} */
  let gov = null;
  /** @type {any} */
  let rumChart = null;
  /** @type {import("../../extensions/davis/rum.js").RumSample | null} */
  let lastSample = null;

  const renderKpis = () => {
    const lvl = gov?.level() ?? 0;
    const lvlRating = lvl >= 3 ? "poor" : lvl >= 1 ? "needs-improvement" : "good";
    kpiHost.replaceChildren(
      makeKpi("Governor Pressure", `Tier ${lvl}`, lvlRating),
      makeKpi(
        "Simulated Frame p95",
        `${simP95.toFixed(1)} ms`,
        simP95 >= 24 ? "poor" : simP95 >= 12 ? "needs-improvement" : "good",
      ),
      makeKpi("Last RUM Metric", lastSample ? lastSample.metric : "idle"),
      makeKpi(
        "Last Value / Rating",
        lastSample ? `${Number(lastSample.value.toFixed(2))} (${lastSample.rating})` : "—",
        lastSample?.rating,
      ),
    );
  };

  const stopRum = () => {
    rumCtrl?.abort();
    rumCtrl = null;
    gov?.stop();
    gov = null;
  };
  signal.addEventListener(
    "abort",
    () => {
      stopRum();
      rumChart?.dispose();
    },
    { once: true },
  );

  rumChart = vis.line(da.frame([[0], [4.5]], { kind: "cols", cols: ["t", "ms"] }), {
    windowX: 30,
    domainY: [0, 32],
    label: "RUM + Governor Frame p95 (ms · 12ms warn / 24ms crit)",
  });
  chartHost.replaceChildren(rumChart);
  renderKpis();

  const toggleBtn = /** @type {HTMLButtonElement} */ (
    lmn(
      "button",
      {
        type: "button",
        class: "primary",
        do: ({ on }) => {
          on(
            "click",
            async () => {
              if (rumCtrl) {
                stopRum();
                toggleBtn.textContent = "Start RUM + Governor";
                renderKpis();
                return;
              }
              const ctrl = new AbortController();
              rumCtrl = ctrl;
              const combined = AbortSignal.any([signal, ctrl.signal]);
              toggleBtn.textContent = "Stop RUM";

              const syntheticTarget = {
                inspect: () => ({ frameP95Ms: simP95 }),
              };
              gov = governPressure({
                inspectTargets: [/** @type {any} */ (vis), syntheticTarget],
                sample: 250,
                escalateAfter: 500,
                recoverAfter: 1000,
                onPressureChange: () => renderKpis(),
                signal: combined,
              });

              for await (const row of streamRum({
                sample: 350,
                inspectTargets: [/** @type {any} */ (vis), syntheticTarget],
                signal: combined,
              })) {
                lastSample = row;
                rawPre.textContent = JSON.stringify(row, null, 2);
                if (row.metric === "frameP95Ms") {
                  sampleIdx += 1;
                  rumChart.push(da.frame([[sampleIdx], [row.value]], { kind: "cols" }));
                }
                renderKpis();
              }
            },
            { signal },
          );
        },
      },
      "Start RUM + Governor",
    )
  );

  return lmn("div", { class: "ext-panel", role: "tabpanel", hidden: true }, [
    lmn("div", { class: "bar" }, [
      toggleBtn,
      lmn(
        "button",
        {
          type: "button",
          class: "danger",
          do: ({ on }) => {
            on(
              "click",
              () => {
                simP95 = 28;
                gov?.sample(simP95, Date.now());
                renderKpis();
              },
              { signal },
            );
          },
        },
        "Simulate Spike (28ms -> Tier 3)",
      ),
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on(
              "click",
              () => {
                simP95 = 4.5;
                gov?.sample(simP95, Date.now());
                renderKpis();
              },
              { signal },
            );
          },
        },
        "Cool-Down (4.5ms)",
      ),
    ]),
    kpiHost,
    chartHost,
    makeDetails("Latest Raw RumSample JSON", rawPre),
  ]);
}

/**
 * Tab 7: Editable schemas/{davis,layar}.v1.json Validate & Run playground
 * @param {AbortSignal} signal
 */
function buildSchemaTab(signal) {
  const DAVIS_SAMPLE = {
    version: 1,
    nodes: {
      src: { op: "source", bind: "events", schema: { ts: "f64", region: "utf8", ms: "fixed:2" } },
      hot: { op: "filter", from: "src", where: ["gte", "$ms", "15.00"] },
      grouped: {
        op: "groupBy",
        from: "hot",
        keys: ["region"],
        aggs: { count: ["count", "$ms"], maxMs: ["max", "$ms"] },
      },
    },
    outputs: { main: "grouped" },
  };
  const LAYAR_SAMPLE = {
    views: {
      main: {
        nav: { index: 0, size: "170px" },
        detail: { index: 1, split: "right", of: "nav", ratio: 0.34, min: 140 },
        footer: { index: 2, split: "down", of: "detail", ratio: 0.58, min: 80 },
      },
    },
    panes: {
      nav: { state: { title: "Navigation Pane", items: 4 } },
      detail: { state: { title: "Primary Detail", status: "ready" } },
      footer: { state: { title: "Console Output", lines: 12 } },
    },
  };

  /** @type {Record<string, any>} */
  const schemaCache = {};
  /** @type {any} */
  let previewStage = null;
  signal.addEventListener("abort", () => previewStage?.dispose(), { once: true });

  /** @type {"davis" | "layar"} */
  let schemaKind = "davis";
  const schemaSel = segmented({
    label: "Schema",
    ariaLabel: "Schema file",
    value: /** @type {"davis" | "layar"} */ ("davis"),
    options: [
      { value: "davis", label: "davis.v1.json (da)" },
      { value: "layar", label: "layar.v1.json (<lay-ar>)" },
    ],
    onChange: (val) => {
      schemaKind = val;
      void resetSample();
    },
    signal,
  });
  const editor = /** @type {HTMLTextAreaElement} */ (
    lmn("textarea", {
      class: "schema-editor",
      spellcheck: false,
      "aria-label": "Editable JSON payload",
    })
  );
  const statusEl = lmn(
    "div",
    { class: "meta schema-status" },
    "Edit JSON and click Validate & Run.",
  );
  const previewHost = lmn("div", { class: "schema-preview stack" });
  const schemaPre = lmn("pre");

  const loadSchemaDef = async (/** @type {"davis" | "layar"} */ kind) => {
    if (!schemaCache[kind]) {
      const res = await fetch(
        kind === "davis" ? "../schemas/davis.v1.json" : "../schemas/layar.v1.json",
        { signal },
      );
      schemaCache[kind] = await res.json();
    }
    const schema = schemaCache[kind];
    schemaPre.textContent = JSON.stringify(
      {
        $id: schema.$id,
        title: schema.title,
        required: schema.required,
        properties: Object.keys(schema.properties ?? {}),
      },
      null,
      2,
    );
    return schema;
  };

  const resetSample = async () => {
    const kind = schemaKind;
    editor.value = JSON.stringify(kind === "davis" ? DAVIS_SAMPLE : LAYAR_SAMPLE, null, 2);
    await validateAndRun();
  };

  const validateAndRun = async () => {
    previewStage?.dispose();
    previewStage = null;
    const kind = schemaKind;
    const schema = await loadSchemaDef(kind);
    if (signal.aborted) return;

    /** @type {any} */
    let parsed;
    try {
      parsed = JSON.parse(editor.value);
    } catch (err) {
      statusEl.dataset.valid = "false";
      statusEl.textContent = `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`;
      previewHost.replaceChildren();
      return;
    }

    const required = Array.isArray(schema.required) ? schema.required : [];
    const missing = required.filter(
      (/** @type {string} */ k) => !(parsed && typeof parsed === "object" && k in parsed),
    );
    if (missing.length > 0) {
      statusEl.dataset.valid = "false";
      statusEl.textContent = `Schema validation failed (${schema.$id}): missing required key(s) [${missing.join(", ")}]`;
      previewHost.replaceChildren();
      return;
    }

    if (kind === "davis") {
      try {
        const sampleEvents = [
          { ts: 1, region: "id-jkt", ms: "18.40" },
          { ts: 2, region: "id-jkt", ms: "24.10" },
          { ts: 3, region: "sg-sin", ms: "11.20" },
          { ts: 4, region: "sg-sin", ms: "19.80" },
        ];
        const plan = da(parsed, { sources: { events: sampleEvents } }, { signal });
        const outKey = Object.keys(parsed.outputs ?? {})[0];
        if (!outKey) throw new Error("outputs object must declare at least one output");
        const rows = await plan.collect(outKey);
        statusEl.dataset.valid = "true";
        statusEl.textContent = `Valid ${schema.$id} — executed da() DAG (${plan.report.order.join(" -> ")}) -> ${rows.length} row(s).`;
        const cols = rows.length > 0 ? Object.keys(rows[0]) : [];
        previewHost.replaceChildren(
          cols.length > 0
            ? lmn("table", null, [
                lmn("thead", null, [
                  lmn(
                    "tr",
                    null,
                    cols.map((c) => lmn("th", null, c)),
                  ),
                ]),
                lmn(
                  "tbody",
                  null,
                  rows.map((/** @type {any} */ r) =>
                    lmn(
                      "tr",
                      null,
                      cols.map((c) => lmn("td", null, String(r[c] ?? ""))),
                    ),
                  ),
                ),
              ])
            : lmn("pre", null, JSON.stringify(rows, null, 2)),
        );
      } catch (err) {
        statusEl.dataset.valid = "false";
        statusEl.textContent = `da() execution error: ${err instanceof Error ? err.message : String(err)}`;
        previewHost.replaceChildren();
      }
    } else {
      try {
        /** @type {Record<string, any>} */
        const panes = {};
        for (const [id, def] of Object.entries(parsed.panes ?? {})) {
          const d = /** @type {any} */ (def ?? {});
          panes[id] = {
            state: d.state ?? {},
            mount: (/** @type {import("../../src/layar/layar.d.ts").PaneContext} */ { state }) =>
              lmn("div", { class: "stack" }, [
                lmn("strong", null, String(state.title ?? id)),
                lmn("span", { class: "meta" }, JSON.stringify(state)),
              ]),
          };
        }
        const firstView = Object.keys(parsed.views ?? {})[0];
        if (!firstView) throw new Error("views object must define at least one view");
        previewStage = lay({ views: parsed.views, panes }, {}, { view: firstView });
        previewHost.replaceChildren(previewStage);
        statusEl.dataset.valid = "true";
        statusEl.textContent = `Valid ${schema.$id} — mounted live <lay-ar> preview (view="${firstView}", ${Object.keys(panes).length} panes).`;
      } catch (err) {
        statusEl.dataset.valid = "false";
        statusEl.textContent = `lay() mount error: ${err instanceof Error ? err.message : String(err)}`;
        previewHost.replaceChildren();
      }
    }
  };

  void resetSample();

  return lmn("div", { class: "ext-panel", role: "tabpanel", hidden: true }, [
    lmn("div", { class: "bar" }, [
      schemaSel,
      lmn(
        "button",
        {
          type: "button",
          class: "primary",
          do: ({ on }) => {
            on("click", () => void validateAndRun(), { signal });
          },
        },
        "Validate & Run",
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
                try {
                  const obj = JSON.parse(editor.value);
                  delete obj[schemaKind === "davis" ? "outputs" : "views"];
                  editor.value = JSON.stringify(obj, null, 2);
                  void validateAndRun();
                } catch {}
              },
              { signal },
            );
          },
        },
        "Break Required Key",
      ),
      lmn(
        "button",
        {
          type: "button",
          class: "push-end",
          do: ({ on }) => {
            on("click", () => void resetSample(), { signal });
          },
        },
        "Reset Sample",
      ),
    ]),
    editor,
    statusEl,
    previewHost,
    makeDetails("Loaded JSON Schema Metadata", schemaPre),
  ]);
}

/**
 * Full-width tabbed workspace covering all 13 extension modules + editable v1 JSON schemas.
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  // --- Tab 1: extensions/lmnop/carousel.js ---
  const storyCarousel = carousel(
    [
      {
        badge: "extensions/lmnop/carousel.js",
        title: "1. Zero-VDOM Story & Promo Carousel",
        subtitle: "Tap left/right 28% edges, swipe horizontally, or drag the bottom scrubber.",
      },
      {
        badge: "CIRCULAR RING",
        title: "2. Frame-Synced SVG Countdown Ring",
        subtitle: "Top-right SVG stroke-dashoffset ring pauses on press-hold or button click.",
      },
      {
        badge: "LAYAR PANE READY",
        title: "3. Plugs Straight into <lay-ar> via carouselPane()",
        subtitle: "Auto-pauses countdown when off-screen or hibernated inside a layar stage.",
      },
    ],
    { interval: 3200, signal },
  );
  signal.addEventListener("abort", () => storyCarousel.remove(), { once: true });

  const carouselPanel = lmn("div", { class: "ext-panel", role: "tabpanel" }, [
    lmn("div", { class: "bar" }, [
      lmn("strong", null, "extensions/lmnop/carousel.js"),
      lmn(
        "button",
        {
          type: "button",
          class: "push-end",
          do: ({ on }) => {
            on("click", () => storyCarousel.prev(), { signal });
          },
        },
        "← Prev",
      ),
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on("click", () => storyCarousel.next(), { signal });
          },
        },
        "Next →",
      ),
    ]),
    storyCarousel,
  ]);

  // --- Tab 2: extensions/layar/{heartbeat-pill, chart-line, url, wm, palette}.js ---
  const seedPts = Array.from({ length: 12 }, (_, i) => ({
    x: Date.now() - (12 - i) * 1500,
    y: Number((0.045 + Math.sin(i * 0.55) * 0.025 + 0.02).toFixed(3)),
  }));
  const miniStage = lay(
    /** @type {any} */ ({
      views: {
        split: {
          hb: { index: 0, showTick: true },
          cl: {
            index: 1,
            split: "right",
            of: "hb",
            ratio: 0.42,
            min: 180,
            compact: true,
            showThreshold: true,
          },
        },
        stack: {
          hb: { index: 0, showTick: true },
          cl: {
            index: 1,
            split: "down",
            of: "hb",
            ratio: 0.45,
            min: 100,
            compact: true,
            showThreshold: true,
          },
        },
      },
      panes: {
        hb: { mount: heartbeatPill, state: { service: "ext-edge", up: true, rps: 148.2 } },
        cl: {
          mount: chartLine,
          state: { title: "ext p95", unit: "s", threshold: 0.09, points: seedPts },
        },
      },
    }),
    { $scope: urlSync(undefined, { region: "id-jkt" }) },
    { view: "split", scope: { region: "id-jkt" }, signal },
  );

  let offWmTheme = miniStage.use(wmTheme("gapped"));
  /** @type {(() => void) | null} */
  let offWmKeys = null;
  let activeWmTheme = "gapped";
  let activeWmKeys = "off";
  const wmMeta = lmn("div", { class: "meta" }, "Stage theme: gapped · Keymap: off");
  const syncWmMeta = () => {
    wmMeta.textContent = `Stage theme: ${activeWmTheme} · Keymap: ${activeWmKeys} · view=${miniStage.view} · ?search=${location.search || "(default)"}`;
  };
  /** @type {import("../../extensions/layar/palette.js").PaletteHandle | null} */
  let miniPalette = null;
  const offMiniPalette = miniStage.use(
    stagePalette({
      views: ["split", "stack"],
      onReady: (h) => {
        miniPalette = h;
      },
      onView: () => syncWmMeta(),
      onRun: (cmd) => {
        wmMeta.textContent = `⌘K -> ${cmd.label}`;
      },
    }),
  );
  signal.addEventListener(
    "abort",
    () => {
      offWmTheme();
      offWmKeys?.();
      offMiniPalette();
    },
    { once: true },
  );

  const layarPanel = lmn("div", { class: "ext-panel", role: "tabpanel", hidden: true }, [
    lmn("div", { class: "bar" }, [
      .../** @type {const} */ (["gapped", "hairline", "tmux", "tango"]).map((name) =>
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  offWmTheme();
                  offWmTheme = miniStage.use(wmTheme(name));
                  activeWmTheme = name;
                  syncWmMeta();
                },
                { signal },
              );
            },
          },
          `wm:${name}`,
        ),
      ),
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on(
              "click",
              () => {
                offWmKeys?.();
                if (activeWmKeys === "off") {
                  offWmKeys = miniStage.use(
                    wmKeys({
                      preset: "i3",
                      onChord: ({ label }) => {
                        wmMeta.textContent = `Stage theme: ${activeWmTheme} · ${label}`;
                      },
                    }),
                  );
                  activeWmKeys = "i3";
                } else {
                  offWmKeys = null;
                  activeWmKeys = "off";
                }
                syncWmMeta();
              },
              { signal },
            );
          },
        },
        "Toggle wmKeys(i3)",
      ),
      lmn(
        "button",
        {
          type: "button",
          class: "primary",
          do: ({ on }) => {
            on("click", () => miniPalette?.toggle(), { signal });
          },
        },
        "⌘K Palette",
      ),
      lmn(
        "button",
        {
          type: "button",
          class: "push-end",
          do: ({ on }) => {
            on(
              "click",
              () => {
                const order = ["id-jkt", "sg-sin", "us-sjc"];
                const cur = order.indexOf(String(miniStage.scope.region || "id-jkt"));
                miniStage.scope.region = order[(cur + 1) % order.length];
                syncWmMeta();
              },
              { signal },
            );
          },
        },
        "Cycle urlSync ?region",
      ),
    ]),
    lmn("div", { class: "ext-mini-stage" }, [miniStage]),
    wmMeta,
  ]);

  const tabs = [
    { id: "carousel", label: "carousel", panel: carouselPanel },
    { id: "layar", label: "layar (5)", panel: layarPanel },
    { id: "ingest", label: "csv / sse / geo / export", panel: buildIngestTab(signal) },
    { id: "lgtm", label: "lgtm", panel: buildLgtmTab(signal) },
    { id: "media", label: "media", panel: buildMediaTab(signal) },
    { id: "rum", label: "rum", panel: buildRumTab(signal) },
    { id: "schemas", label: "v1 schemas", panel: buildSchemaTab(signal) },
  ];

  /** @type {HTMLButtonElement[]} */
  const tabBtns = [];
  const activateTab = (/** @type {string} */ id) => {
    for (let i = 0; i < tabs.length; i += 1) {
      const on = tabs[i].id === id;
      tabBtns[i].setAttribute("aria-selected", String(on));
      tabs[i].panel.hidden = !on;
    }
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  };
  for (const t of tabs) {
    tabBtns.push(
      /** @type {HTMLButtonElement} */ (
        lmn(
          "button",
          {
            type: "button",
            class: "ext-tab",
            role: "tab",
            "aria-selected": t.id === "carousel" ? "true" : "false",
            do: ({ on }) => {
              on("click", () => activateTab(t.id), { signal });
            },
          },
          t.label,
        )
      ),
    );
  }

  host.append(
    lmn("section", { class: "panel" }, [
      lmn("div", { class: "ext-tablist", role: "tablist", "aria-label": "Extensions" }, tabBtns),
      ...tabs.map((t) => t.panel),
    ]),
  );
}
