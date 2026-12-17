// @ts-check
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import csvExt from "../extensions/davis/csv.js";
import { formatTileUrl, normalizeGeoStream } from "../extensions/davis/geo.js";
import {
  normalizeLoki,
  normalizePrometheus,
  normalizePyroscope,
  normalizeTempo,
} from "../extensions/davis/lgtm.js";
import { sampleSpectrum, sampleWaveform } from "../extensions/davis/media.js";
import { governPressure } from "../extensions/davis/rum.js";
import sseExt from "../extensions/davis/sse.js";
import urlExt from "../extensions/layar/url.js";
import { WM_THEMES } from "../extensions/layar/wm.js";
import { op } from "../src/op/op.js";

const ITER = Math.max(50, Number(process.env.BENCH_ITER ?? 400));

/**
 * @param {string} name
 * @param {number} n
 * @param {() => void | Promise<void>} fn
 */
async function runBench(name, n, fn) {
  for (let w = 0; w < 5; w += 1) await fn();
  const t0 = performance.now();
  for (let i = 0; i < n; i += 1) await fn();
  const elapsedMs = Math.max(0.001, performance.now() - t0);
  const usPerOp = ((elapsedMs * 1000) / n).toFixed(2);
  const opsSec = Math.round((n / elapsedMs) * 1000).toLocaleString("en-US");
  console.log(
    `[ext:bench] ${name.padEnd(36)} | N=${String(n).padStart(5)} | ${usPerOp.padStart(8)} us/op | ${opsSec.padStart(11)} ops/s`,
  );
  return elapsedMs;
}

describe("extensions (N-iter bench)", () => {
  it("benchmarks csv, sse, lgtm, geo, media, rum, url & wm presets", async () => {
    const csvBlob = new TextEncoder().encode(
      `time,temp,hum\n${Array.from({ length: 128 }, (_, i) => `2026-12-17T00:00,${25 + (i % 7)},${60 + (i % 20)}`).join("\n")}\n`,
    );
    const ac = new AbortController();
    await runBench("davis/csv (128 rows/iter)", Math.min(ITER, 150), async () => {
      let c = 0;
      for await (const _ of csvExt(
        (async function* () {
          yield csvBlob;
        })(),
        {
          signal: ac.signal,
          maxRecordBytes: 65536,
        },
      )) {
        c += 1;
      }
      assert.equal(c, 128);
    });

    const sseBlob = new TextEncoder().encode(
      Array.from({ length: 64 }, (_, i) => `data: {"seq":${i},"delta":${i * 3}}\n\n`).join(""),
    );
    await runBench("davis/sse (64 frames/iter)", Math.min(ITER, 150), async () => {
      let c = 0;
      for await (const _ of sseExt(
        (async function* () {
          yield sseBlob;
        })(),
        { signal: ac.signal },
      )) {
        c += 1;
      }
      assert.equal(c, 64);
    });

    const promPayload = {
      data: {
        result: [
          {
            metric: { __name__: "cpu" },
            values: Array.from({ length: 100 }, (_, i) => [1700000000 + i, String(i * 0.5)]),
          },
        ],
      },
    };
    const lokiPayload = {
      data: {
        result: [
          {
            stream: { job: "gw" },
            values: Array.from({ length: 64 }, (_, i) => [String(1700000000000 + i), String(i)]),
          },
        ],
      },
    };
    const tempoPayload = {
      batches: [
        {
          resource: { serviceName: "api" },
          instrumentationLibrarySpans: [
            {
              spans: Array.from({ length: 32 }, (_, i) => ({
                traceId: "t1",
                spanId: `s${i}`,
                name: "op",
                startTimeUnixNano: i * 1_000_000,
                endTimeUnixNano: (i + 2) * 1_000_000,
              })),
            },
          ],
        },
      ],
    };
    const pyroPayload = {
      flamebearer: {
        names: ["root", "hot"],
        sampleRate: 100,
        levels: [Array.from({ length: 64 }, (_, i) => (i % 4 === 3 ? 1 : 5))],
      },
    };

    await runBench("davis/lgtm (prom+loki+tempo+pyro)", ITER, () => {
      assert.equal(normalizePrometheus(promPayload).length, 100);
      assert.equal(normalizeLoki(lokiPayload).length, 64);
      assert.equal(normalizeTempo(tempoPayload).length, 32);
      assert.equal(normalizePyroscope(pyroPayload).length, 16);
    });

    const geoPayload = {
      command: "set",
      ts: 1700000000000,
      objects: Array.from({ length: 32 }, (_, i) => ({
        id: `n${i}`,
        point: [106.8 + i * 0.01, -6.2],
        value: i,
      })),
    };
    await runBench("davis/geo (32 Tile38 pts + URL)", ITER * 2, () => {
      assert.equal(normalizeGeoStream(geoPayload).length, 32);
      formatTileUrl("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { z: 12, x: 3260, y: 2120 });
    });

    const mockAnalyser = /** @type {any} */ ({
      frequencyBinCount: 128,
      fftSize: 256,
      getByteFrequencyData(/** @type {Uint8Array} */ a) {
        a.fill(180);
      },
      getFloatTimeDomainData(/** @type {Float32Array} */ a) {
        a.fill(0.25);
      },
    });
    const peaks = new Float32Array(32);
    await runBench("davis/media (spectrum32 + wave64)", ITER * 2, () => {
      sampleSpectrum(mockAnalyser, { bins: 32, peaks });
      sampleWaveform(mockAnalyser, { points: 64 });
    });

    const gov = governPressure({ sample: 60_000, escalateAfter: 100, recoverAfter: 100 });
    let clk = 1000;
    await runBench("davis/rum (governPressure.sample)", ITER * 4, () => {
      clk += 50;
      gov.sample(clk % 200 === 0 ? 26 : 6, clk);
    });
    gov.stop();

    await runBench("layar/url + wm preset lookup", ITER, () => {
      const s = op.state({});
      const c = new AbortController();
      urlExt(
        "/v/:view",
        { view: "lanes", limit: 4 },
        { url: "http://localhost/v/workbench?limit=8" },
      )({
        scope: s,
        bind: op.bind,
        computed: op.computed,
        signal: c.signal,
      });
      c.abort();
      assert.equal(typeof WM_THEMES.tmux["--lay-sash-hover"], "string");
    });
  });
});
