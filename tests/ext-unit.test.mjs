// @ts-check
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import csvExt from "../extensions/davis/csv.js";
import {
  createTileUnderlay,
  formatTileUrl,
  normalizeGeoStream,
  syncMapCamera,
} from "../extensions/davis/geo.js";
import {
  normalizeLoki,
  normalizePrometheus,
  normalizePyroscope,
  normalizeTempo,
} from "../extensions/davis/lgtm.js";
import {
  bindMediaSeekCursor,
  createEqualizer,
  sampleSpectrum,
  sampleWaveform,
} from "../extensions/davis/media.js";
import { governPressure, streamRum } from "../extensions/davis/rum.js";
import sseExt from "../extensions/davis/sse.js";
import urlExt from "../extensions/layar/url.js";
import { WM_THEMES } from "../extensions/layar/wm.js";
import { op } from "../src/op/op.js";
import { cdpModule, runCdpUnits, withBrowser } from "./_lib.mjs";

/**
 * @param {{
 *   lay: typeof import("../src/layar/layar.js").lay,
 *   lmn: typeof import("../src/lmn/lmn.js").lmn,
 *   wmTheme: typeof import("../extensions/layar/wm.js").wmTheme,
 *   wmKeys: typeof import("../extensions/layar/wm.js").wmKeys,
 *   carousel: typeof import("../extensions/lmnop/carousel.js").carousel,
 *   carouselPane: typeof import("../extensions/lmnop/carousel.js").carouselPane,
 *   createTileUnderlay: typeof import("../extensions/davis/geo.js").createTileUnderlay,
 * }} deps
 */
function extBrowserUnit({ lay, lmn, wmTheme, wmKeys, carousel, carouselPane, createTileUnderlay }) {
  const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
  /** @param {unknown} a @param {unknown} b @param {string} [m] */
  const assertEq = (a, b, m = "") => {
    if (!Object.is(a, b)) {
      throw new Error(`Assertion failed (${m}): ${String(a)} !== ${String(b)}`);
    }
  };

  return {
    async layarWidgetsAndWmPresets() {
      const loadExt = (/** @type {string} */ name) =>
        import(`/extensions/layar/${name}.js`).then((m) => m.default);
      const [chartLine, heartbeatPill] = await Promise.all([
        loadExt("chart-line"),
        loadExt("heartbeat-pill"),
      ]);
      /** @type {string[]} */
      const chords = [];
      let splits = 0;
      const stage = lay(
        {
          views: {
            v1: {
              pill: { index: 0, showTick: true },
              chart: { index: 1, split: "right", of: "pill", showThreshold: true },
              promo: { index: 2, split: "down", of: "chart" },
            },
            v2: {
              pill: { index: 0, showTick: false },
            },
          },
          panes: {
            pill: {
              mount: heartbeatPill,
              state: { service: "edge-a", up: true, rps: 99.5 },
            },
            chart: {
              mount: chartLine,
              state: {
                title: "p95",
                unit: "ms",
                threshold: 25,
                points: [
                  { x: 1, y: 12 },
                  { x: 2, y: 28 },
                  { x: 3, y: 19 },
                ],
              },
            },
            promo: {
              mount: carouselPane({ interval: 500 }),
              state: {
                slides: [
                  { badge: "A", title: "Slide A", subtitle: "Sub A" },
                  { badge: "B", title: "Slide B", subtitle: "Sub B" },
                ],
              },
            },
          },
        },
        {},
        { view: "v1" },
      );
      stage.style.cssText = "width:640px;height:420px;display:block;";
      document.body.append(stage);

      const offHair = stage.use(wmTheme("hairline"));
      assertEq(stage.dataset.wmTheme, "hairline");
      assertEq(stage.style.getPropertyValue("--lay-sash-gap"), "0px");
      const offTango = stage.use(wmTheme("tango", { "--lay-sash-gap": "10px" }));
      assertEq(stage.style.getPropertyValue("--lay-sash-gap"), "10px");
      offTango();
      assertEq(stage.dataset.wmTheme, "hairline");
      offHair();
      assertEq(stage.dataset.wmTheme, undefined);

      const keyBus = new EventTarget();
      const offI3 = stage.use(
        wmKeys({
          preset: "i3",
          target: keyBus,
          onChord: (c) => chords.push(c.label),
        }),
      );
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "l", altKey: true }));
      keyBus.dispatchEvent(
        new KeyboardEvent("keydown", { key: "L", altKey: true, shiftKey: true }),
      );
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "e", altKey: true }));
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "p", altKey: true }));
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "f", altKey: true }));
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "f", altKey: true }));
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "2", altKey: true }));
      assertEq(stage.view, "v2", "Alt+2 switched to v2");
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "1", altKey: true }));
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "0", altKey: true }));
      offI3();

      const offTmux = stage.use(
        wmKeys({
          preset: "tmux",
          target: keyBus,
          onChord: (c) => chords.push(c.label),
          onSplit: () => {
            splits += 1;
          },
        }),
      );
      const sendTmux = (/** @type {string} */ k) => {
        keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "b", ctrlKey: true }));
        keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: k }));
      };
      sendTmux("l");
      sendTmux("H");
      sendTmux("%");
      sendTmux("}");
      sendTmux("=");
      sendTmux("z");
      sendTmux("z");
      sendTmux("u");
      sendTmux("r");
      sendTmux(" ");
      assertEq(splits, 1, "tmux Ctrl+B % triggered onSplit");
      offTmux();

      const offVs = stage.use(
        wmKeys({
          preset: "vscode",
          target: keyBus,
          onSplit: () => {
            splits += 1;
          },
        }),
      );
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", ctrlKey: true }));
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "z", altKey: true }));
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "z", altKey: true }));
      keyBus.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
      keyBus.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true }),
      );
      assertEq(splits, 2, "vscode Ctrl+\\ triggered onSplit");
      offVs();

      assertEq(chords.length > 6, true, "chords recorded");
      stage.dispose();
      stage.remove();
    },

    async carouselTapScrubSwipeAndCountdown() {
      /** @type {number[]} */
      const seen = [];
      const c = carousel(
        [
          { badge: "1", title: "One", subtitle: "S1" },
          { badge: "2", title: "Two", subtitle: "S2" },
          { badge: "3", title: "Three", subtitle: "S3" },
        ],
        {
          interval: 420,
          onChange: (idx) => seen.push(idx),
        },
      );
      c.style.cssText = "width:360px;height:200px;";
      document.body.append(c);
      assertEq(c.index, 0);
      assertEq(c.playing, true);

      const rect = c.getBoundingClientRect();
      c.dispatchEvent(
        new PointerEvent("pointerdown", {
          button: 0,
          clientX: rect.left + rect.width * 0.85,
          clientY: rect.top + 80,
          bubbles: true,
        }),
      );
      c.dispatchEvent(
        new PointerEvent("pointerup", {
          button: 0,
          clientX: rect.left + rect.width * 0.85,
          clientY: rect.top + 80,
          bubbles: true,
        }),
      );
      assertEq(c.index, 1, "right tap zone moved to slide 1");

      c.dispatchEvent(
        new PointerEvent("pointerdown", {
          button: 0,
          clientX: rect.left + rect.width * 0.1,
          clientY: rect.top + 80,
          bubbles: true,
        }),
      );
      c.dispatchEvent(
        new PointerEvent("pointerup", {
          button: 0,
          clientX: rect.left + rect.width * 0.1,
          clientY: rect.top + 80,
          bubbles: true,
        }),
      );
      assertEq(c.index, 0, "left tap zone moved back to slide 0");

      const scrub = /** @type {HTMLElement} */ (c.querySelector(".lmn-carousel-scrubber"));
      const sRect = scrub.getBoundingClientRect();
      scrub.dispatchEvent(
        new PointerEvent("pointerdown", { clientX: sRect.left + sRect.width * 0.9, bubbles: true }),
      );
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      assertEq(c.index, 2, "scrubber jumped to slide 2");

      c.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      assertEq(c.index, 0, "ArrowRight wrapped to 0");
      c.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
      assertEq(c.playing, false, "Space paused countdown");
      c.play();
      await wait(470);
      assertEq(c.index, 1, "Circular ring auto-advanced after 420ms");

      c.setSlides([{ title: "Replaced" }]);
      assertEq(c.index, 0);
      c.setSlides([]);
      assertEq(c.index, 0);
      c.dispose();
      c.remove();
      assertEq(seen.length >= 4, true);

      const cvs = /** @type {HTMLCanvasElement} */ (lmn("canvas", { width: 200, height: 140 }));
      const g = cvs.getContext("2d");
      if (g) {
        const underlay = createTileUnderlay({
          url: () => "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
        });
        underlay(g, {
          projection: "mercator",
          domainX: [106, 107],
          domainY: [-7, -6],
          scale: 40,
          offX: 10,
          offY: 10,
          pad: 8,
          width: 200,
          height: 140,
        });
      }
    },
  };
}

describe("extensions (unit + CDP)", () => {
  it("davis/csv & davis/sse: RFC 4180 quotes, preamble skip, maxRecordBytes, SSE map & malformed frames", async () => {
    const ac = new AbortController();
    async function* csvChunks() {
      yield "meta preamble\n";
      yield new TextEncoder().encode(
        'time (UTC),city,note\n2026-12-17,Jakarta,"quoted, ""ok"""\r\n',
      );
      yield "2026-12-18,Bandung,clear\n";
    }
    const rows = [];
    for await (const r of csvExt(csvChunks(), {
      signal: ac.signal,
      maxRecordBytes: 1024,
      params: { headerPrefix: "time", withSeq: true },
    })) {
      rows.push(r);
    }
    assert.equal(rows.length, 2);
    assert.equal(rows[0].city, "Jakarta");
    assert.equal(rows[0].note, 'quoted, "ok"');
    assert.equal(rows[0]._seq, 1);

    await assert.rejects(async () => {
      for await (const _ of csvExt(
        (async function* () {
          yield "x".repeat(64);
        })(),
        {
          signal: ac.signal,
          maxRecordBytes: 16,
        },
      )) {
        // unreachable
      }
    }, RangeError);

    async function* sseChunks() {
      yield ": keepalive\ndata: {bad json}\n";
      yield new TextEncoder().encode('data: {"v":42}\n\n');
    }
    const events = [];
    for await (const ev of sseExt(sseChunks(), {
      signal: ac.signal,
      params: {
        map: (/** @type {{ v: number }} */ raw, /** @type {number} */ seq) => ({
          val: raw.v * 2,
          seq,
        }),
      },
    })) {
      events.push(ev);
    }
    assert.deepEqual(events, [{ val: 84, seq: 0 }]);
  });

  it("davis/lgtm & davis/geo: Prometheus, Loki, Tempo, Pyroscope, Tile38 & camera sync", () => {
    const prom = normalizePrometheus({
      data: {
        result: [
          { metric: { __name__: "rps", env: "prod" }, values: [[1700000000000, "142.5"]] },
          { metric: { __name__: "up" }, value: [1700000000000, "1"] },
        ],
      },
    });
    assert.equal(prom.length, 2);
    assert.equal(prom[0].value, 142.5);

    const loki = normalizeLoki({
      data: { result: [{ stream: { app: "api" }, values: [["1700000000000000000", "24.5"]] }] },
    });
    assert.equal(loki.length, 1);
    assert.equal(loki[0].value, 24.5);

    const tempo = normalizeTempo({
      resourceSpans: [
        {
          resource: { attributes: [{ key: "service.name", value: { stringValue: "edge" } }] },
          scopeSpans: [
            {
              spans: [
                {
                  traceId: "t1",
                  spanId: "s1",
                  name: "GET /",
                  startTimeUnixNano: 1_700_000_000_000_000,
                  endTimeUnixNano: 1_700_000_000_025_000,
                },
              ],
            },
          ],
        },
      ],
    });
    assert.equal(tempo[0].service, "edge");
    assert.equal(tempo[0].durationMs, 25);

    const pyro = normalizePyroscope({
      flamebearer: {
        names: ["main", "work"],
        sampleRate: 100,
        levels: [[0, 20, 5, 0, 0, 10, 10, 1]],
      },
    });
    assert.equal(pyro.length, 2);
    assert.equal(pyro[1].name, "work");

    const geoPts = normalizeGeoStream({
      command: "set",
      ts: 100,
      objects: [{ id: "a", point: [106.8, -6.2], fields: { speed: 55 } }],
    });
    const singleGeo = normalizeGeoStream({
      id: "b",
      object: { type: "Point", coordinates: [103.8, 1.35] },
      value: 9,
    });
    assert.equal(geoPts[0].value, 55);
    assert.equal(singleGeo[0].value, 9);
    assert.equal(
      formatTileUrl("https://{s}.tile.osm.org/{z}/{x}/{y}.png", {
        z: 5.9,
        x: 12.2,
        y: 8.7,
        s: "b",
      }),
      "https://b.tile.osm.org/5/12/8.png",
    );

    /** @type {any} */
    let synced = null;
    /** @type {Record<string, () => void>} */
    const listeners = {};
    const stopCam = syncMapCamera(
      {
        viewport: (p) => {
          synced = p;
        },
      },
      {
        getBounds: () => ({
          getWest: () => 100,
          getEast: () => 110,
          getSouth: () => -8,
          getNorth: () => 2,
        }),
        on: (ev, cb) => {
          listeners[ev] = cb;
        },
        off: (ev) => {
          delete listeners[ev];
        },
      },
    );
    assert.deepEqual(synced, { domainX: [100, 110], domainY: [-8, 2] });
    stopCam();
    assert.equal(Object.keys(listeners).length, 0);
  });

  it("davis/media, davis/rum & layar/url: EQ chain, spectrum/waveform, seek cursor, RUM governor & URL sync", async () => {
    const mockCtx = /** @type {any} */ ({
      createBiquadFilter: () => ({
        type: "peaking",
        frequency: { value: 0 },
        Q: { value: 0 },
        gain: { value: 0 },
        connect() {},
        disconnect() {},
      }),
      createAnalyser: () => ({
        fftSize: 32,
        frequencyBinCount: 16,
        smoothingTimeConstant: 0.8,
        getByteFrequencyData(/** @type {Uint8Array} */ a) {
          for (let i = 0; i < a.length; i += 1) a[i] = 200;
        },
        getFloatTimeDomainData(/** @type {Float32Array} */ a) {
          for (let i = 0; i < a.length; i += 1) a[i] = 0.5;
        },
        disconnect() {},
      }),
    });
    const eq = createEqualizer(mockCtx, { frequencies: [100, 1000, 8000] });
    eq.setBandGain(1, 6);
    assert.equal(eq.filters[1].gain.value, 6);
    eq.resetGains();
    assert.equal(eq.filters[1].gain.value, 0);
    const spec = sampleSpectrum(eq.analyser, { bins: 4 });
    const wave = sampleWaveform(eq.analyser, { points: 8 });
    assert.equal(spec.mag.length, 4);
    assert.equal(wave.sample.length, 8);
    eq.disconnect();

    const media = { currentTime: 30, duration: 120 };
    const cur = Object.assign(new EventTarget(), { x: 0 });
    let seekedTo = -1;
    const bridge = bindMediaSeekCursor(media, cur, {
      spanX: 200,
      onSeek: (t) => {
        seekedTo = t;
      },
    });
    bridge.sync();
    assert.equal(cur.x, 50);
    cur.dispatchEvent(new CustomEvent("scrub", { detail: { x: 100 } }));
    assert.equal(media.currentTime, 60);
    assert.equal(seekedTo, 60);
    bridge.stop();

    /** @type {number[]} */
    const levels = [];
    const gov = governPressure({
      sample: 50,
      escalateAfter: 100,
      recoverAfter: 100,
      onPressureChange: (lvl) => levels.push(lvl),
    });
    gov.sample(28, 1000);
    gov.sample(28, 1150);
    assert.equal(gov.level(), 3);
    gov.sample(4, 2000);
    gov.sample(4, 2150);
    assert.equal(gov.level(), 2);
    gov.stop();
    assert.deepEqual(levels, [3, 2]);

    const rumAc = new AbortController();
    const rumIter = streamRum({
      sample: 50,
      inspectTargets: [{}, { inspect: () => ({ frameP95Ms: 5.5 }) }],
      signal: rumAc.signal,
    });
    const firstRum = await rumIter.next();
    rumAc.abort();
    await rumIter.return();
    assert.equal(firstRum.value?.metric, "frameP95Ms");

    assert.equal(normalizePrometheus({}).length, 0);
    assert.equal(normalizeLoki({}).length, 0);
    assert.equal(normalizeTempo({}).length, 0);
    assert.equal(normalizePyroscope({}).length, 0);

    const preAborted = new AbortController();
    preAborted.abort();
    const emptyRumIter = streamRum({
      sample: 50,
      inspectTargets: [],
      signal: preAborted.signal,
    });
    const emptyFirst = await emptyRumIter.next();
    assert.equal(emptyFirst.done, true);

    const emptyAsync = async function* () {};
    const preCsv = [];
    for await (const row of csvExt(emptyAsync(), {
      signal: preAborted.signal,
      maxRecordBytes: 1024,
    })) {
      preCsv.push(row);
    }
    const preSse = [];
    for await (const ev of sseExt(emptyAsync(), { signal: preAborted.signal })) preSse.push(ev);
    assert.deepEqual(preCsv, []);
    assert.deepEqual(preSse, []);

    assert.equal(WM_THEMES.gapped["--lay-sash-gap"], "6px");
    const scope = op.state(/** @type {Record<string, any>} */ ({}));
    const urlAc = new AbortController();
    urlExt(
      "/clusters/:id",
      { id: "jkt", limit: 4, live: false },
      {
        url: "http://localhost/clusters/sin?limit=12&live=1",
      },
    )({
      scope,
      bind: op.bind,
      computed: op.computed,
      signal: urlAc.signal,
    });
    assert.equal(scope.id, "sin");
    assert.equal(scope.limit, 12);
    assert.equal(scope.live, true);
    urlAc.abort();
  });

  it("browser extensions (CDP): layar/{chart-line,heartbeat-pill,wm}, lmnop/carousel & davis/geo tiles", async (t) => {
    const pages = {
      "/ext.html":
        '<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body><div id="app"></div></body></html>',
      "/__cdp/ext.mjs": cdpModule(extBrowserUnit, {
        "/src/layar/layar.js": ["lay"],
        "/src/lmn/lmn.js": ["lmn"],
        "/extensions/layar/wm.js": ["wmTheme", "wmKeys"],
        "/extensions/lmnop/carousel.js": ["carousel", "carouselPane"],
        "/extensions/davis/geo.js": ["createTileUnderlay"],
      }),
    };
    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/ext.html", { coverage: false });
      await runCdpUnits(t, tab, "/__cdp/ext.mjs", [
        ["positive: layar widgets & wmTheme/wmKeys presets", "layarWidgetsAndWmPresets"],
        [
          "positive: lmnop/carousel tap, IG scrubber, keyboard & SVG ring",
          "carouselTapScrubSwipeAndCountdown",
        ],
      ]);
      await tab.closeTab();
    });
  });
});
