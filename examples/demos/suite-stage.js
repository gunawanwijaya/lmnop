// @ts-check
import { createTileUnderlay } from "../../extensions/davis/geo.js";
import { governPressure } from "../../extensions/davis/rum.js";
import heartbeatPill from "../../extensions/layar/heartbeat-pill.js";
import urlSync from "../../extensions/layar/url.js";
import { da } from "../../src/davis/da/da.js";
import { vis } from "../../src/davis/vis/vis.js";
import { ar } from "../../src/layar/ar/ar.js";
import { lay } from "../../src/layar/lay/lay.js";
import { hints } from "../../src/lmn/hints.js";
import { lmn } from "../../src/lmn/lmn.js";
import { ssr } from "../../src/lmn/ssr.js";
import { op } from "../../src/op/op.js";
import { scheduler } from "../../src/op/scheduler.js";
import { segmented } from "../index.js";

/** @type {Record<string, { name: string, domainX: [number, number], domainY: [number, number], baseLat: number, slaFixed: string, shares: number[] }>} */
const REGIONS = {
  "id-jkt": {
    name: "Jakarta Edge",
    domainX: [94, 120],
    domainY: [-11, 7],
    baseLat: 14.2,
    slaFixed: "18.50",
    shares: [62, 18, 11, 5, 4],
  },
  "sg-sin": {
    name: "Singapore Core",
    domainX: [95, 115],
    domainY: [-7, 9],
    baseLat: 9.6,
    slaFixed: "12.00",
    shares: [48, 26, 16, 6, 4],
  },
  "us-sjc": {
    name: "San Jose West",
    domainX: [-132, -110],
    domainY: [30, 45],
    baseLat: 21.4,
    slaFixed: "25.00",
    shares: [34, 38, 19, 5, 4],
  },
};

const GEO_FEATURES = da.geo(
  {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { name: "SE Asia Mesh Corridor", load: 91 },
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [98.5, 4.2],
              [114.2, -5.5],
              [113.8, -8.7],
              [98.2, 1.4],
              [98.5, 4.2],
            ],
          ],
        },
      },
      {
        type: "Feature",
        properties: { name: "id-jkt · Jakarta POP", load: 96 },
        geometry: { type: "Point", coordinates: [106.8294, -6.1862] },
      },
      {
        type: "Feature",
        properties: { name: "sg-sin · Singapore POP", load: 84 },
        geometry: { type: "Point", coordinates: [103.8198, 1.3521] },
      },
      {
        type: "Feature",
        properties: { name: "us-sjc · San Jose POP", load: 78 },
        geometry: { type: "Point", coordinates: [-121.8863, 37.3382] },
      },
    ],
  },
  { prop: "load", labelProp: "name" },
);

/** @type {any} */
const CORRIDOR_PLAN = {
  version: 1,
  params: { floorMs: 2 },
  nodes: {
    raw: {
      op: "source",
      bind: "samples",
      schema: { t: "f64", bucket: "utf8", ms: "fixed:2", fMs: "f64" },
    },
    targets: {
      op: "source",
      bind: "slaTargets",
      schema: { bucket: "utf8", sla: "fixed:2", tier: "utf8" },
    },
    clean: { op: "filter", from: "raw", where: ["gte", "$fMs", { $param: "floorMs" }] },
    rolling: {
      op: "window",
      from: "clean",
      size: 10,
      step: 1,
      cols: { lo: ["min", "$fMs"], hi: ["max", "$fMs"] },
    },
    packed: { op: "pack", from: "rolling", cols: ["t", "lo", "hi"], precision: "f32" },
    grouped: {
      op: "groupBy",
      from: "clean",
      keys: ["bucket"],
      ordered: true,
      aggs: { n: ["count", "$ms"], pMax: ["max", "$ms"], pMean: ["mean", "$ms"] },
    },
    joined: { op: "join", from: "grouped", right: "targets", on: "bucket", how: "left" },
  },
  outputs: { corridor: "packed", summary: "joined" },
};

/** @param {import("../../src/layar/layar.d.ts").PaneContext} ctx @param {string} title */
const makePaneHeader = ({ dock, signal, pin, zoom }, title) =>
  lmn("div", { class: "pane-head" }, [
    lmn("strong", null, [lmn("#icon-pulse", { width: 13, height: 13 }), " ", title]),
    lmn("div", { class: "pane-tools" }, [
      lmn(
        "button",
        {
          type: "button",
          "data-lay-action": "dock",
          title: "Drag onto another pane edge to split or center to swap (workbench view)",
          do: ({ on }) => {
            on("pointerdown", (ev) => dock(/** @type {PointerEvent} */ (ev)), { signal });
          },
        },
        [lay.icon("dock")],
      ),
      lmn(
        "button",
        {
          type: "button",
          "data-lay-action": "pin",
          title: "Pin / unpin fixed track size",
          do: ({ on }) => {
            on("click", () => pin(), { signal });
          },
        },
        [lay.icon("pin")],
      ),
      lmn(
        "button",
        {
          type: "button",
          title: "Toggle pane zoom",
          do: ({ on }) => {
            on("click", () => zoom(), { signal });
          },
        },
        [lay.icon("zoom")],
      ),
    ]),
  ]);

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  ssr.tpl(
    "suite-ssr-banner",
    '<template><div class="event-row"><span data-lmn="title"></span><strong data-lmn="region"></strong></div></template>',
  );
  const ssrBannerHtml = String(
    ssr(
      "#suite-ssr-banner",
      { id: "suite-hydrated-banner", "data-ssr": true },
      { title: "0-JSON SSR Hydrated Banner <img src=x onerror=alert(1)>", region: "id-jkt" },
    ),
  );

  const timelineCursor = vis.cursor();
  vis.budget({
    maxTotalPoints: 10_000_000,
    maxInteractiveCharts: 12,
    maxInteractivePoints: 512,
    passivePoints: 256,
    svgCeiling: 512,
    frameBudget: 8,
  });

  /** @type {{ stop: () => void } | null} */
  let rumGov = null;
  signal.addEventListener(
    "abort",
    () => {
      rumGov?.stop();
      rumGov = null;
    },
    { once: true },
  );

  const stage = lay(
    /** @type {any} */ ({
      views: {
        lanes: {
          gateway: { index: 0, showTick: true },
          corridor: { index: 1 },
          candles: { index: 2 },
          geoRadar: { index: 3 },
          mixAndGrid: { index: 4 },
          governor: { index: 5 },
        },
        workbench: {
          gateway: { index: 0, size: "290px", showTick: true },
          corridor: { index: 1, split: "right", of: "gateway", ratio: 0.26, min: 220 },
          candles: { index: 2, split: "right", of: "corridor", ratio: 0.5, min: 220 },
          geoRadar: { index: 3, split: "down", of: "corridor", ratio: 0.5, min: 190 },
          mixAndGrid: { index: 4, split: "down", of: "candles", ratio: 0.5, min: 190 },
          governor: { index: 5, split: "down", of: "gateway", ratio: 0.52, min: 190 },
        },
        executive: {
          gateway: { index: 0, size: "300px", showTick: false },
          geoRadar: { index: 1, split: "right", of: "gateway", ratio: 0.28, min: 260 },
          corridor: { index: 2, split: "down", of: "geoRadar", ratio: 0.52, min: 190 },
        },
      },
      panes: {
        gateway: {
          state: {
            service: "id-jkt",
            up: true,
            rps: 142.8,
            events: [
              { id: 3, msg: "id-jkt · TLS 1.3 edge handshake", val: "14.2 ms" },
              { id: 2, msg: "id-jkt · QRIS settlement batch", val: "Rp 18.4M" },
              { id: 1, msg: "id-jkt · cold boot hydrated", val: "0 leaks" },
            ],
          },
          mount: (/** @type {import("../../src/layar/layar.d.ts").PaneContext} */ ctx) => {
            const { state, scope, status, bind, signal: pSig } = ctx;
            const pillEl = heartbeatPill(/** @type {any} */ (ctx));
            const hydratedBanner = lmn(ssrBannerHtml);
            lmn(hydratedBanner, {
              "data-hydrated": true,
              do({ slots: { title, region } }) {
                lmn(title, null, "SSR -> lmn() Hydrated Slot");
                bind(
                  () => scope.region,
                  (r) => {
                    const info = REGIONS[String(r)] ?? REGIONS["id-jkt"];
                    lmn(region, null, `${r} (${info.name})`);
                  },
                );
              },
            });

            const streamPre = lmn("pre", null, `SSR source: ${ssrBannerHtml}`);
            const eventList = lmn("ul", { class: "event-list" });
            bind(() => {
              lmn.list(
                eventList,
                /** @type {Array<{ id: number, msg: string, val: string }>} */ (state.events),
                (ev) => ev.id,
                (ev) =>
                  lmn("li", { class: "event-row" }, [
                    lmn("span", null, ev.msg),
                    lmn("strong", null, ev.val),
                  ]),
                (row, ev) => {
                  const strong = row.querySelector("strong");
                  if (strong) strong.textContent = ev.val;
                },
              );
            });

            return lmn("div", { class: "pane-content" }, [
              makePaneHeader(ctx, "1. Edge Gateway (ar + ssr + lmn.list)"),
              pillEl,
              hydratedBanner,
              eventList,
              lmn("div", { class: "bar" }, [
                lmn(
                  "button",
                  {
                    type: "button",
                    do: ({ on }) => {
                      on(
                        "click",
                        () => {
                          state.events = [.../** @type {any[]} */ (state.events)].reverse();
                        },
                        { signal: pSig },
                      );
                    },
                  },
                  "Reverse (LIS)",
                ),
                lmn(
                  "button",
                  {
                    type: "button",
                    do: ({ on }) => {
                      on(
                        "click",
                        async () => {
                          await op({ key: "suite-ssr-stream", signal: pSig }, async () => {
                            let buf = "";
                            for await (const chunk of ssr.stream(
                              (async function* () {
                                yield ssr("span", { class: "tag" }, `[${scope.region}]`);
                                await new Promise((r) => setTimeout(r, 40));
                                yield ssr("em", null, ` tick #${status.tick} streamed`);
                              })(),
                            )) {
                              buf += chunk;
                            }
                            streamPre.textContent = `ssr.stream() -> ${buf}`;
                          });
                        },
                        { signal: pSig },
                      );
                    },
                  },
                  "Run ssr.stream()",
                ),
              ]),
              streamPre,
            ]);
          },
        },

        corridor: {
          mount: (/** @type {import("../../src/layar/layar.d.ts").PaneContext} */ ctx) => {
            const { scope, bind, signal: pSig } = ctx;
            const chartHost = lmn("div");
            const tableHost = lmn("div");
            /** @type {any} */
            let activeChart = null;

            /** @param {string} regKey @param {number} burstEpoch */
            const rebuildCorridor = async (regKey, burstEpoch) => {
              await op({ key: "corridor-dag", signal: pSig }, async ({ signal: runSig }) => {
                const cfg = REGIONS[regKey] ?? REGIONS["id-jkt"];
                const count = 180 + (burstEpoch % 5) * 40;
                const samples = Array.from({ length: count }, (_, i) => {
                  const wave =
                    cfg.baseLat + Math.sin(i * 0.11 + burstEpoch) * 4.4 + ((i * 13) % 7) * 0.45;
                  const fixedStr = wave.toFixed(2);
                  return {
                    t: i,
                    bucket: i < count / 2 ? "ingress-a" : "ingress-b",
                    ms: fixedStr,
                    fMs: Number(fixedStr),
                  };
                });
                const slaTargets = [
                  { bucket: "ingress-a", sla: cfg.slaFixed, tier: "Tier-0" },
                  { bucket: "ingress-b", sla: cfg.slaFixed, tier: "Tier-1" },
                ];
                const plan = da(
                  CORRIDOR_PLAN,
                  { sources: { samples, slaTargets } },
                  { signal: runSig, batchRows: 64 },
                );
                const [rows] = await Promise.all([
                  plan.collect("summary"),
                  (async () => {
                    activeChart?.dispose();
                    activeChart = vis.area(plan.stream("corridor", { signal: runSig }), {
                      sync: timelineCursor,
                      label: `${regKey} Latency Corridor (ms · synced cursor)`,
                    });
                    chartHost.replaceChildren(activeChart);
                    await activeChart.done;
                  })(),
                ]);
                if (runSig.aborted) return;

                tableHost.replaceChildren(
                  lmn("table", null, [
                    lmn("thead", null, [
                      lmn("tr", null, [
                        lmn("th", null, "Shard"),
                        lmn("th", null, "Tier"),
                        lmn("th", null, "Mean (fixed:2)"),
                        lmn("th", null, "Max / SLA"),
                      ]),
                    ]),
                    lmn(
                      "tbody",
                      null,
                      rows.map((/** @type {any} */ r) =>
                        lmn("tr", null, [
                          lmn("td", null, String(r.bucket)),
                          lmn("td", null, String(r.tier ?? "—")),
                          lmn("td", null, `${r.pMean} ms`),
                          lmn("td", null, `${r.pMax} / ${r.sla} ms`),
                        ]),
                      ),
                    ),
                  ]),
                );
              });
            };

            bind(
              () => `${scope.region}:${scope.burst}`,
              () => {
                void rebuildCorridor(String(scope.region || "id-jkt"), Number(scope.burst || 0));
              },
            );
            pSig.addEventListener("abort", () => activeChart?.dispose(), { once: true });

            return lmn("div", { class: "pane-content" }, [
              makePaneHeader(ctx, "2. Columnar DAG + Left Join (da -> vis.area)"),
              chartHost,
              tableHost,
            ]);
          },
        },

        candles: {
          state: { t: 0, lastClose: 120 },
          mount: (/** @type {import("../../src/layar/layar.d.ts").PaneContext} */ ctx) => {
            const { state, scope, bind, signal: pSig } = ctx;
            const seed = Array.from({ length: 36 }, (_, i) => {
              const base = 115 + Math.sin(i * 0.25) * 14;
              const d = Math.cos(i * 0.5) * 5;
              const lo = base - 3;
              const hi = base + Math.abs(d) + 3;
              return [i, base - 7, d >= 0 ? lo : hi, base, d >= 0 ? hi : lo, base + 8];
            });
            const cols = [0, 1, 2, 3, 4, 5].map((c) => seed.map((r) => r[c]));
            state.t = 36;

            const candleVis = vis.candle(da.frame(cols, { kind: "cols" }), {
              windowX: 28,
              sync: timelineCursor,
              label: "Edge RPS Quartile Candles (drag/wheel/pinch · ● LIVE)",
            });
            pSig.addEventListener("abort", () => candleVis.dispose(), { once: true });

            bind(
              () => state.candleSlab,
              (slab) => {
                if (slab) candleVis.push(/** @type {any} */ (slab));
              },
            );

            const meta = lmn("div", { class: "meta" });
            bind(() => {
              lmn(
                meta,
                null,
                `Hover/scrub syncs with Pane 2 · region=${scope.region} · pan left for ⏭ GO LIVE`,
              );
            });

            return lmn("div", { class: "pane-content" }, [
              makePaneHeader(ctx, "3. Sliding OHLC Stream (ar -> vis.candle)"),
              candleVis,
              meta,
            ]);
          },
        },

        geoRadar: {
          mount: (/** @type {import("../../src/layar/layar.d.ts").PaneContext} */ ctx) => {
            const { scope, bind, signal: pSig } = ctx;
            const cfg0 = REGIONS[String(scope.region)] ?? REGIONS["id-jkt"];
            const mapVis = vis.geo(GEO_FEATURES, {
              projection: "mercator",
              domainX: cfg0.domainX,
              domainY: cfg0.domainY,
              label: "Mercator Edge Mesh (360° pan · pinch / Ctrl+wheel zoom)",
              underlay: createTileUnderlay({ signal: pSig }),
            });
            pSig.addEventListener("abort", () => mapVis.dispose(), { once: true });

            bind(
              () => scope.region,
              (r) => {
                const cfg = REGIONS[String(r)] ?? REGIONS["id-jkt"];
                mapVis.viewport({ domainX: cfg.domainX, domainY: cfg.domainY });
              },
            );

            return lmn("div", { class: "pane-content" }, [
              makePaneHeader(ctx, "4. Geospatial Mesh (da.geo + vis.geo + tiles)"),
              mapVis,
              lmn(
                "div",
                { class: "bar" },
                Object.entries(REGIONS).map(([key, info]) =>
                  lmn(
                    "button",
                    {
                      type: "button",
                      do: ({ on }) => {
                        on(
                          "click",
                          () => {
                            scope.region = key;
                          },
                          { signal: pSig },
                        );
                      },
                    },
                    `Fly -> ${info.name}`,
                  ),
                ),
              ),
            ]);
          },
        },

        mixAndGrid: {
          mount: (/** @type {import("../../src/layar/layar.d.ts").PaneContext} */ ctx) => {
            const { scope, bind, signal: pSig } = ctx;
            const duoHost = lmn("div", { class: "duo-vis" });
            /** @type {any[]} */
            let liveCharts = [];

            /** @param {string} regKey @param {number} burst */
            const mountPair = (regKey, burst) => {
              for (const c of liveCharts) c.dispose();
              const cfg = REGIONS[regKey] ?? REGIONS["id-jkt"];
              const pieBase = da.frame([cfg.shares], { kind: "cols", cols: ["share"] });
              const pieChart = vis(
                { ...pieBase, labels: ["QRIS", "BI-FAST", "Card", "VA", "Cash"] },
                { label: `${regKey} Payment Mix (SVG Donut)` },
              );
              const rows = Array.from({ length: 8 }, (_, r) =>
                Array.from({ length: 10 }, (_, c) =>
                  Number(
                    (
                      Math.sin((r + burst) * 0.55) * Math.cos(c * 0.45) +
                      (r === c % 8 ? 1.35 : 0.2)
                    ).toFixed(3),
                  ),
                ),
              );
              const gridChart = vis.grid(da.frame(rows, { kind: "grid" }), {
                label: "Shard Saturation (Arrow keys)",
              });
              liveCharts = [pieChart, gridChart];
              duoHost.replaceChildren(pieChart, gridChart);
            };

            bind(
              () => `${scope.region}:${scope.burst}`,
              () => mountPair(String(scope.region || "id-jkt"), Number(scope.burst || 0)),
            );
            pSig.addEventListener(
              "abort",
              () => {
                for (const c of liveCharts) c.dispose();
              },
              { once: true },
            );

            return lmn("div", { class: "pane-content" }, [
              makePaneHeader(ctx, "5. Auto-Inferred SVG Pie & 2D Heatmap (vis)"),
              duoHost,
            ]);
          },
        },

        governor: {
          mount: (/** @type {import("../../src/layar/layar.d.ts").PaneContext} */ ctx) => {
            const { bind, computed, signal: pSig } = ctx;
            const ptsSelf = vis.line(vis.stream({ metric: "points", signal: pSig }), {
              windowX: 25,
              domainY: [0, 1000],
              label: "vis.stream: retainedPoints",
            });
            const msSelf = vis.line(vis.stream({ metric: "frameMs", signal: pSig }), {
              windowX: 25,
              label: "vis.stream: frameLastMs (8ms budget)",
            });
            pSig.addEventListener(
              "abort",
              () => {
                ptsSelf.dispose();
                msSelf.dispose();
              },
              { once: true },
            );

            const feat = hints.features();
            const chips = lmn("div", { class: "chip-row" }, [
              lmn(
                "span",
                { class: "chip", "data-ok": String(feat.lanes === "native") },
                `lanes:${feat.lanes}`,
              ),
              lmn(
                "span",
                { class: "chip", "data-ok": String(feat.canvas2d) },
                `canvas2d:${feat.canvas2d}`,
              ),
              lmn(
                "span",
                { class: "chip", "data-ok": String(feat.offscreenCanvas) },
                `offscreen:${feat.offscreenCanvas}`,
              ),
              lmn(
                "span",
                { class: "chip", "data-ok": String(feat.sharedMemory) },
                `SAB:${feat.sharedMemory}`,
              ),
              lmn(
                "span",
                { class: "chip", "data-ok": String(hints.supports("css", "selector(:has(*))")) },
                `:has():${hints.supports("css", "selector(:has(*))")}`,
              ),
            ]);

            const rumState = op.state({ auto: false }, { signal: pSig });
            const rumLabel = computed(
              () => (rumState.auto ? "RUM Auto-Pressure: ON" : "RUM Auto-Pressure: OFF"),
              { signal: pSig },
            );

            return lmn("div", { class: "pane-content" }, [
              makePaneHeader(ctx, "6. Governor, Capabilities & RUM Loop"),
              lmn("div", { class: "duo-vis" }, [ptsSelf, msSelf]),
              chips,
              lmn("div", { class: "bar" }, [
                lmn(
                  "button",
                  {
                    type: "button",
                    do: [
                      ({ on }) => {
                        on(
                          "click",
                          () => {
                            if (rumGov) {
                              rumGov.stop();
                              rumGov = null;
                              rumState.auto = false;
                            } else {
                              rumGov = governPressure({
                                inspectTargets: [/** @type {any} */ (vis)],
                                sample: 350,
                                signal: pSig,
                              });
                              rumState.auto = true;
                            }
                          },
                          { signal: pSig },
                        );
                      },
                      ({ el }) => {
                        bind(() => {
                          el.textContent = rumLabel();
                        });
                      },
                    ],
                  },
                  "RUM Auto-Pressure: OFF",
                ),
              ]),
            ]);
          },
        },
      },
    }),
    {
      $scope: urlSync(undefined, { region: "id-jkt", view: "lanes", limit: 4, burst: 1 }),
      gateway: ar(
        async ({ scope, state, status }) => {
          const cfg = REGIONS[String(scope.region)] ?? REGIONS["id-jkt"];
          const rps = Number((115 + Math.random() * 65 + Number(scope.burst) * 4).toFixed(1));
          const ms = (cfg.baseLat + (Math.random() - 0.35) * 4.2).toFixed(1);
          const evs = /** @type {Array<{ id: number, msg: string, val: string }>} */ (state.events);
          return {
            service: `${scope.region} (${cfg.name})`,
            up: true,
            rps,
            events: [
              {
                id: (evs[0]?.id ?? 0) + 1,
                msg: `${scope.region} · beat #${status.tick + 1} committed`,
                val: `${ms} ms · ${rps} rps`,
              },
              ...evs.slice(0, 3),
            ],
          };
        },
        { every: 2400, debounce: 80, jitter: 0.12 },
      ),
      candles: ar(
        async function* ({ scope, state, signal: cSig }) {
          while (!cSig.aborted) {
            await new Promise((r) => setTimeout(r, 1100));
            if (cSig.aborted) return;
            const nextT = (Number(state.t) || 36) + 1;
            const prev = Number(state.lastClose) || 120;
            const close = Math.max(
              60,
              prev + (Math.random() - 0.48) * (8 + (Number(scope.burst) % 4) * 2),
            );
            const lo = Math.min(prev, close) - Math.random() * 4;
            const hi = Math.max(prev, close) + Math.random() * 4;
            yield {
              t: nextT,
              lastClose: close,
              candleSlab: da.frame(
                [[nextT], [lo - 2], [prev], [(prev + close) * 0.5], [close], [hi + 2]],
                { kind: "cols" },
              ),
            };
          }
        },
        { background: false },
      ),
    },
    {
      view: "lanes",
      scope: { region: "id-jkt", view: "lanes", limit: 4, burst: 1 },
      lanes: true,
      transitions: true,
      announce: true,
      signal,
    },
  );

  if (stage.scope.view && ["lanes", "workbench", "executive"].includes(String(stage.scope.view))) {
    stage.view = String(stage.scope.view);
  }
  ar.limit(Math.max(1, Math.min(8, Number(stage.scope.limit) || 4)));

  const hudEl = lmn("div", { class: "hud" });
  const lblLimit = lmn("strong", null, "4");
  const rawView = String(stage.scope.view || "lanes");
  const initView = rawView === "workbench" || rawView === "executive" ? rawView : "lanes";
  const viewSeg = segmented({
    label: "View",
    ariaLabel: "Stage View",
    value: initView,
    options: [
      { value: "lanes", label: "Lanes" },
      { value: "workbench", label: "Workbench" },
      { value: "executive", label: "Executive" },
    ],
    onChange: (v) => {
      stage.view = v;
      stage.scope.view = v;
    },
    signal,
  });
  op({ key: "suite-view-sync", signal }, ({ bind }) => {
    bind(() => {
      const v = String(stage.scope.view || stage.view);
      if (v === "lanes" || v === "workbench" || v === "executive") {
        viewSeg.setValue(v);
        if (stage.view !== v) stage.view = v;
      }
    });
  });

  const rawReg = String(stage.scope.region || "id-jkt");
  const initReg = rawReg === "sg-sin" || rawReg === "us-sjc" ? rawReg : "id-jkt";
  const regSeg = segmented({
    label: "Region",
    ariaLabel: "Active Region",
    value: initReg,
    options: [
      { value: "id-jkt", label: "id-jkt" },
      { value: "sg-sin", label: "sg-sin" },
      { value: "us-sjc", label: "us-sjc" },
    ],
    onChange: (v) => {
      stage.scope.region = v;
    },
    signal,
  });
  op({ key: "suite-reg-sync", signal }, ({ bind }) => {
    bind(() => {
      const r = String(stage.scope.region || "id-jkt");
      if (r === "id-jkt" || r === "sg-sin" || r === "us-sjc") regSeg.setValue(r);
    });
  });

  const pressSeg = segmented({
    label: "Pressure",
    ariaLabel: "Adaptive Pressure Tier",
    value: /** @type {"0" | "1" | "2" | "3"} */ ("0"),
    options: [
      { value: "0", label: "P0", title: "Nominal" },
      { value: "1", label: "P1", title: "DPR=1" },
      { value: "2", label: "P2", title: "30fps" },
      { value: "3", label: "P3", title: "Defer" },
    ],
    onChange: (v) => scheduler.pressure(/** @type {0 | 1 | 2 | 3} */ (Number(v))),
    signal,
  });

  const toolbar = lmn("div", { class: "bar suite-toolbar" }, [
    viewSeg,
    regSeg,
    lmn("label", { class: "suite-ctrl" }, [
      "ar.limit",
      lmn("input", {
        type: "range",
        min: "1",
        max: "8",
        value: "4",
        do: [
          ({ on }) => {
            on(
              "input",
              (e) => {
                stage.scope.limit = Number(/** @type {HTMLInputElement} */ (e.target).value);
              },
              { signal },
            );
          },
          ({ el }) => {
            const rng = /** @type {HTMLInputElement} */ (el);
            op({ key: "suite-lim-sync", signal }, ({ bind }) => {
              bind(() => {
                const lim = Math.max(1, Math.min(8, Number(stage.scope.limit) || 4));
                rng.value = String(lim);
                lblLimit.textContent = String(lim);
                ar.limit(lim);
              });
            });
          },
        ],
      }),
      lblLimit,
    ]),
    pressSeg,
    lmn(
      "button",
      {
        type: "button",
        class: "primary",
        do: ({ on }) => {
          on(
            "click",
            () => {
              stage.scope.burst = Number(stage.scope.burst || 1) + 1;
            },
            { signal },
          );
        },
      },
      "⚡ Burst Stream",
    ),
    lmn(
      "button",
      {
        type: "button",
        title: "Undo split layout",
        do: ({ on }) => {
          on("click", () => stage.undo(), { signal });
        },
      },
      "↶",
    ),
    lmn(
      "button",
      {
        type: "button",
        title: "Redo split layout",
        do: ({ on }) => {
          on("click", () => stage.redo(), { signal });
        },
      },
      "↷",
    ),
    lmn(
      "button",
      {
        type: "button",
        title: "Reset split ratios",
        do: ({ on }) => {
          on("click", () => stage.reset(), { signal });
        },
      },
      "↺",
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
              void stage.refresh("gateway", "candles");
              stage.scope.burst = Number(stage.scope.burst || 1) + 1;
            },
            { signal },
          );
        },
      },
      "↻ Refresh All",
    ),
  ]);

  host.append(hudEl, toolbar, stage);

  const stageSnap = stage.inspect({ every: 250, signal });
  const updateSuiteHud = () => {
    const pool = ar.inspect();
    const daSnap = da.inspect();
    const visSnap = vis.inspect();
    const lp = scheduler.inspect();
    const c = stageSnap.counts;
    const pStr = /** @type {"0" | "1" | "2" | "3"} */ (String(lp.pressure));
    if (pressSeg.getValue() !== pStr) pressSeg.setValue(pStr);
    hudEl.textContent =
      `[lay] view=${stageSnap.view} · panes=${c.mounted} (vis=${c.visible}, hib=${c.hibernated}) | ` +
      `[ar] pool=${pool.active}/${pool.limit} (q=${pool.queued}) | ` +
      `[da] plans=${daSnap.activePlans} · inflight=${daSnap.inflightPoints} | ` +
      `[vis] charts=${visSnap.interactive}/${visSnap.mounted} · pts=${visSnap.retainedPoints.toLocaleString()} (${(visSnap.memoryBytes / 1024).toFixed(1)} KiB) | ` +
      `[scheduler] pressure=${lp.pressure} · frame=${lp.frameLastMs}ms (p95=${lp.frameP95Ms}ms)`;
  };
  op({ key: "suite-hud-bind", signal }, ({ bind }) => bind(updateSuiteHud));
  vis.telemetry.addEventListener("sample", updateSuiteHud, { signal });
}
