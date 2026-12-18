// @ts-check
import {
  chartToSvgString,
  downloadBlob,
  frameToCsv,
  frameToJson,
} from "../../extensions/davis/export.js";
import {
  createTileUnderlay,
  greatCircleArc,
  greatCircleDistanceKm,
  greatCircleRoute,
} from "../../extensions/davis/geo.js";
import { da, vis } from "../../src/davis/davis.js";
import { projectGeo } from "../../src/davis/vis/_shared.js";
import { lmn } from "../../src/lmn/lmn.js";
import { segmented } from "../index.js";

/** @type {readonly { code: string, city: string, coords: readonly [number, number] }[]} */
const FLIGHT_STOPS = [
  { code: "CGK", city: "Jakarta (Soekarno-Hatta)", coords: [106.6559, -6.1256] },
  { code: "SIN", city: "Singapore (Changi)", coords: [103.9915, 1.3644] },
  { code: "LHR", city: "London (Heathrow, UK)", coords: [-0.4543, 51.47] },
  { code: "JFK", city: "New York (JFK, US)", coords: [-73.7787, 40.6398] },
];

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  vis.budget({
    maxTotalPoints: 10_000_000,
    maxInteractiveCharts: 12,
    maxInteractivePoints: 250_000,
    passivePoints: 2048,
    svgCeiling: 512,
    frameBudget: 8,
  });

  const hudEl = lmn("div", { class: "hud" });
  const updateHud = () => {
    const s = vis.inspect();
    hudEl.textContent =
      `[vis.inspect] mounted=${s.mounted} (interactive=${s.interactive}/${s.budget.maxInteractiveCharts}, passive=${s.passive}, hibernated=${s.hibernated}) | ` +
      `retained=${s.retainedPoints.toLocaleString()} pts (${(s.memoryBytes / 1024).toFixed(1)} KiB) | ` +
      `frame=${s.frameLastMs}ms (p95=${s.frameP95Ms}ms, pressure=${s.pressure})`;
  };
  vis.telemetry.addEventListener("sample", updateHud, { signal });

  // --- 1. Linked Timeline Trio (shared vis.cursor()) ---
  const sharedTimelineSync = vis.cursor();
  const seriesRows = Array.from({ length: 360 }, (_, i) => ({
    t: i,
    rps: 140 + Math.sin(i * 0.06) * 35 + Math.cos(i * 0.19) * 12,
  }));
  const linePlan = da(
    /** @type {any} */ ({
      version: 1,
      nodes: {
        s: { op: "source", bind: "rows" },
        p: { op: "pack", from: "s", cols: ["t", "rps"] },
      },
      outputs: { out: "p" },
    }),
    { sources: { rows: seriesRows } },
    { signal },
  );
  const areaPlan = da(
    /** @type {any} */ ({
      version: 1,
      nodes: {
        s: { op: "source", bind: "rows" },
        w: {
          op: "window",
          from: "s",
          size: 16,
          step: 1,
          cols: { lo: ["min", "$rps"], hi: ["max", "$rps"] },
        },
        p: { op: "pack", from: "w", cols: ["t", "lo", "hi"] },
      },
      outputs: { out: "p" },
    }),
    { sources: { rows: seriesRows } },
    { signal },
  );
  const candleRows = Array.from({ length: 48 }, (_, i) => {
    const base = 100 + Math.sin(i * 0.22) * 18;
    const drift = Math.cos(i * 0.5) * 6;
    const lo = base - 4;
    const hi = base + Math.abs(drift) + 4;
    return {
      t: i * 7.5,
      q0: base - 9,
      q1: drift >= 0 ? lo : hi,
      q2: base + drift * 0.4,
      q3: drift >= 0 ? hi : lo,
      q4: base + 11,
    };
  });
  const candlePlan = da(
    /** @type {any} */ ({
      version: 1,
      nodes: {
        s: { op: "source", bind: "ohlc" },
        p: { op: "pack", from: "s", cols: ["t", "q0", "q1", "q2", "q3", "q4"] },
      },
      outputs: { out: "p" },
    }),
    { sources: { ohlc: candleRows } },
    { signal },
  );

  const lineVis = vis(linePlan.stream("out", { signal }), {
    sync: sharedTimelineSync,
    label: "Line (synced cursor)",
  });
  const areaVis = vis(areaPlan.stream("out", { signal }), {
    sync: sharedTimelineSync,
    label: "Area Corridor (synced cursor)",
  });
  const candleVis = vis(candlePlan.stream("out", { signal }), {
    sync: sharedTimelineSync,
    label: "OHLC Candles (synced cursor)",
  });

  let nextTickT = 360;
  const pushLinkedSample = () => {
    const rps = 140 + Math.sin(nextTickT * 0.06) * 35 + (Math.random() - 0.5) * 14;
    lineVis.push(da.frame([[nextTickT], [rps]], { kind: "cols" }));
    areaVis.push(da.frame([[nextTickT], [rps - 14], [rps + 14]], { kind: "cols" }));
    const drift = (Math.random() - 0.48) * 12;
    const base = 100 + Math.sin(nextTickT * 0.04) * 16;
    candleVis.push(
      da.frame(
        [
          [nextTickT],
          [base - 10],
          [base - 3],
          [base + drift * 0.4],
          [base + Math.abs(drift) + 3],
          [base + 12],
        ],
        { kind: "cols" },
      ),
    );
    nextTickT += 5;
  };

  // --- 2. Remaining 5 Auto-Inferred Modes ---
  const latencyScalars = Array.from({ length: 320 }, (_, i) => ({
    ms: 18 + Math.sin(i * 0.3) * 6 + ((i * 17) % 19) * (i % 9 === 0 ? 2.1 : 0.6),
  }));
  const binsPlan = da(
    /** @type {any} */ ({
      version: 1,
      nodes: { s: { op: "source", bind: "lat" }, p: { op: "pack", from: "s", cols: ["ms"] } },
      outputs: { out: "p" },
    }),
    { sources: { lat: latencyScalars } },
    { signal },
  );
  const pieFrame = da.frame([[58, 21, 11, 6, 4]], { kind: "cols", cols: ["share"] });
  const pieWithLabels = { ...pieFrame, labels: ["QRIS", "VA", "Card", "Cash", "PayLater"] };

  const scatterRows = Array.from({ length: 2400 }, (_, i) => {
    const load = ((i * 73) % 100) + Math.sin(i) * 8;
    return { load, lat: 12 + load * 0.62 + Math.cos(i * 1.9) * 16 };
  });
  const scatterPlan = da(
    /** @type {any} */ ({
      version: 1,
      nodes: {
        s: { op: "source", bind: "rows" },
        p: { op: "pack", from: "s", cols: ["load", "lat"] },
      },
      outputs: { out: "p" },
    }),
    { sources: { rows: scatterRows } },
    { signal },
  );
  const traceSpans = Array.from({ length: 64 }, (_, i) => ({
    start: i * 5.2,
    dur: 12 + ((i * 19) % 45),
    lane: i % 8,
    status: i % 17 === 0 ? 2 : 0,
  }));
  const spansPlan = da(
    /** @type {any} */ ({
      version: 1,
      nodes: {
        s: { op: "source", bind: "spans" },
        p: { op: "pack", from: "s", cols: ["start", "dur", "lane", "status"] },
      },
      outputs: { out: "p" },
    }),
    { sources: { spans: traceSpans } },
    { signal },
  );
  const heatRows = Array.from({ length: 12 }, (_, r) => {
    /** @type {Record<string, number>} */
    const obj = {};
    for (let c = 0; c < 16; c += 1) {
      obj[`c${c}`] = Math.sin(r * 0.45) * Math.cos(c * 0.35) + (r === c ? 1.4 : 0);
    }
    return obj;
  });
  const gridPlan = da(
    /** @type {any} */ ({
      version: 1,
      nodes: {
        s: { op: "source", bind: "mat" },
        p: {
          op: "pack",
          from: "s",
          kind: "grid",
          cols: Array.from({ length: 16 }, (_, c) => `c${c}`),
        },
      },
      outputs: { out: "p" },
    }),
    { sources: { mat: heatRows } },
    { signal },
  );

  const matrixCharts = [
    vis(binsPlan.stream("out", { signal })),
    vis(pieWithLabels),
    vis(scatterPlan.stream("out", { signal })),
    vis(spansPlan.stream("out", { signal })),
    vis(gridPlan.stream("out", { signal })),
  ];

  // --- 3. Mercator Flight Route: CGK -> SIN -> LHR (UK) -> JFK (US) ---
  const waypointCoords = FLIGHT_STOPS.map((s) => s.coords);
  const geodesicCoords = greatCircleRoute(waypointCoords, 40);
  const legStats = FLIGHT_STOPS.slice(0, -1).map((from, idx) => {
    const to = FLIGHT_STOPS[idx + 1];
    const km = Math.round(greatCircleDistanceKm(from.coords, to.coords));
    const arc = greatCircleArc(from.coords, to.coords, 40);
    const maxLat = Math.max(...arc.map((p) => p[1]));
    return { from: from.code, to: to.code, km, maxLat };
  });
  const totalKm = legStats.reduce((sum, l) => sum + l.km, 0);

  const tileUnderlay = createTileUnderlay({ signal });
  /** @type {"both" | "geodesic" | "straight"} */
  let pathMode = "both";
  let flying = false;
  let flightStep = 0;
  /** @type {ReturnType<typeof setInterval> | null} */
  let flightTimer = null;
  /** @type {(() => void) | undefined} */
  let requestGeoPaint;
  /** @type {any} */
  let flightChart = null;

  const flightHost = lmn("div", { class: "flight-geo-wrap" });
  const flightStatus = lmn(
    "div",
    { class: "meta" },
    `Route: CGK → SIN → LHR → JFK (${totalKm.toLocaleString()} km geodesic) · Solid cyan = native vis.geo() LineString · Dashed amber = straight Mercator reference`,
  );

  /** @param {"both" | "geodesic" | "straight"} mode */
  const buildFlightGeoFrame = (mode) => {
    /** @type {any[]} */
    const features = [];
    if (mode === "both" || mode === "geodesic") {
      features.push({
        type: "Feature",
        properties: { name: "Great-Circle Path: CGK -> SIN -> LHR -> JFK", km: totalKm },
        geometry: { type: "LineString", coordinates: geodesicCoords },
      });
    }
    if (mode === "straight") {
      features.push({
        type: "Feature",
        properties: { name: "Straight Mercator Path: CGK -> SIN -> LHR -> JFK", km: totalKm },
        geometry: { type: "LineString", coordinates: waypointCoords },
      });
    }
    for (let i = 0; i < FLIGHT_STOPS.length; i += 1) {
      const st = FLIGHT_STOPS[i];
      features.push({
        type: "Feature",
        properties: { name: `${st.code} · ${st.city}`, km: 100 - i * 10 },
        geometry: { type: "Point", coordinates: st.coords },
      });
    }
    return da.geo({ type: "FeatureCollection", features }, { prop: "km", labelProp: "name" });
  };

  /** @param {CanvasRenderingContext2D} ctx @param {import("../../src/davis/davis.d.ts").GeoUnderlayView} view */
  const flightUnderlay = (ctx, view) => {
    requestGeoPaint = view.requestPaint;
    tileUnderlay(ctx, view);

    const toSx = (/** @type {number} */ px) => view.offX + (px - view.domainX[0]) * view.scale;
    const toSy = (/** @type {number} */ py) => view.offY + (view.domainY[1] - py) * view.scale;

    // Draw dashed straight Mercator reference when comparing Both
    if (pathMode === "both") {
      ctx.save();
      ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      waypointCoords.forEach(([lon, lat], i) => {
        const [px, py] = projectGeo(lon, lat, view.projection);
        if (i === 0) ctx.moveTo(toSx(px), toSy(py));
        else ctx.lineTo(toSx(px), toSy(py));
      });
      ctx.stroke();
      ctx.restore();
    }

    // Airport IATA tags
    ctx.save();
    ctx.font = "600 10.5px ui-monospace, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const stop of FLIGHT_STOPS) {
      const [px, py] = projectGeo(stop.coords[0], stop.coords[1], view.projection);
      const sx = toSx(px);
      const sy = toSy(py);
      const tw = Math.ceil(ctx.measureText(stop.code).width);
      ctx.fillStyle = "rgba(15, 23, 42, 0.84)";
      ctx.fillRect(sx + 7, sy - 11, tw + 10, 16);
      ctx.fillStyle = "#f8fafc";
      ctx.fillText(stop.code, sx + 12, sy - 3);
    }

    // Live animated aircraft beacon
    if (flying && geodesicCoords.length > 0) {
      const idx = flightStep % geodesicCoords.length;
      const [lon, lat] = geodesicCoords[idx];
      const [px, py] = projectGeo(lon, lat, view.projection);
      const sx = toSx(px);
      const sy = toSy(py);
      ctx.beginPath();
      ctx.arc(sx, sy, 8, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(249, 115, 22, 0.28)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = "#f97316";
      ctx.fill();
    }
    ctx.restore();
  };

  const mountFlightMap = () => {
    flightChart?.dispose();
    const frame = buildFlightGeoFrame(pathMode);
    const labelMap = {
      both: "Mercator: Great-Circle (solid) vs Straight Rhumb (dashed) — CGK → SIN → LHR → JFK",
      geodesic: "Mercator: Great-Circle Geodesic Path — CGK → SIN → LHR → JFK",
      straight: "Mercator: Straight Projected Path — CGK → SIN → LHR → JFK",
    };
    flightChart = vis.geo(frame, {
      projection: "mercator",
      domainX: [-86, 126],
      domainY: [-16, 66],
      label: labelMap[pathMode],
      underlay: flightUnderlay,
    });
    flightHost.replaceChildren(flightChart);
  };

  const flyBtn = /** @type {HTMLButtonElement} */ (
    lmn("button", { type: "button" }, "✈ Fly Route")
  );
  flyBtn.addEventListener(
    "click",
    () => {
      flying = !flying;
      flyBtn.textContent = flying ? "⏸ Pause Flight" : "✈ Fly Route";
      if (flying) {
        if (!flightTimer) {
          flightTimer = setInterval(() => {
            flightStep = (flightStep + 1) % geodesicCoords.length;
            const [lon, lat] = geodesicCoords[flightStep];
            const legIdx = Math.min(2, Math.floor((flightStep / geodesicCoords.length) * 3));
            const leg = legStats[legIdx];
            flightStatus.textContent = `✈ In flight: ${leg.from} → ${leg.to} · pos=(${lat.toFixed(1)}°, ${lon.toFixed(1)}°) · step ${flightStep + 1}/${geodesicCoords.length}`;
            requestGeoPaint?.();
          }, 70);
        }
      } else if (flightTimer) {
        clearInterval(flightTimer);
        flightTimer = null;
        requestGeoPaint?.();
      }
    },
    { signal },
  );

  const pathSel = segmented({
    label: "Path",
    ariaLabel: "Flight path mode",
    value: /** @type {"both" | "geodesic" | "straight"} */ ("both"),
    options: [
      { value: "both", label: "Compare Both" },
      { value: "geodesic", label: "Great-Circle" },
      { value: "straight", label: "Straight Mercator" },
    ],
    onChange: (val) => {
      pathMode = val;
      mountFlightMap();
    },
    signal,
  });

  mountFlightMap();

  signal.addEventListener(
    "abort",
    () => {
      if (flightTimer) clearInterval(flightTimer);
      flightChart?.dispose();
      lineVis.dispose();
      areaVis.dispose();
      candleVis.dispose();
      for (const c of matrixCharts) c.dispose();
    },
    { once: true },
  );

  host.append(
    hudEl,
    lmn("section", { class: "panel" }, [
      lmn("div", { class: "bar" }, [
        lmn(
          "strong",
          null,
          "1. Linked Timeline Showcase (Shared vis.cursor() Across Line, Area & Candles)",
        ),
        lmn(
          "button",
          {
            type: "button",
            class: "primary push-end",
            do: ({ on }) => {
              on("click", pushLinkedSample, { signal });
            },
          },
          "+ Push Live Sample",
        ),
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  const svg = chartToSvgString(lineVis);
                  if (svg) downloadBlob(svg, "davis-line.svg", "image/svg+xml;charset=utf-8");
                },
                { signal },
              );
            },
          },
          "Export SVG",
        ),
      ]),
      lmn(
        "div",
        { class: "meta" },
        "Scrub or hover any of the 3 charts below — the vertical crosshair stays locked across all three.",
      ),
      lmn("div", { class: "sync-strip" }, [lineVis, areaVis, candleVis]),
    ]),
    lmn("section", { class: "panel" }, [
      lmn("div", { class: "bar" }, [
        lmn("strong", null, "2. Mercator Flight Route: CGK → SIN → LHR (UK) → JFK (US)"),
        pathSel,
        flyBtn,
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  const csv = frameToCsv(buildFlightGeoFrame(pathMode), { precision: 4 });
                  downloadBlob(csv, "flight-cgk-sin-lhr-jfk.csv", "text/csv;charset=utf-8");
                  flightStatus.textContent = `Exported CSV (${csv.length.toLocaleString()} bytes) via extensions/davis/export.js`;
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
                  const json = frameToJson(buildFlightGeoFrame(pathMode), {
                    precision: 4,
                    indent: 2,
                  });
                  downloadBlob(
                    json,
                    "flight-cgk-sin-lhr-jfk.json",
                    "application/json;charset=utf-8",
                  );
                  flightStatus.textContent = `Exported JSON (${json.length.toLocaleString()} bytes) via extensions/davis/export.js`;
                },
                { signal },
              );
            },
          },
          "Export JSON",
        ),
        lmn(
          "button",
          {
            type: "button",
            class: "push-end",
            do: ({ on }) => {
              on("click", mountFlightMap, { signal });
            },
          },
          "Reset Fit",
        ),
      ]),
      flightHost,
      flightStatus,
      lmn(
        "div",
        { class: "flight-legs" },
        legStats.map((l) =>
          lmn("div", { class: "flight-leg" }, [
            lmn("strong", null, `${l.from} → ${l.to}`),
            lmn(
              "span",
              { class: "meta" },
              `${l.km.toLocaleString()} km · apex ${l.maxLat.toFixed(1)}°N`,
            ),
          ]),
        ),
      ),
    ]),
    lmn("section", { class: "panel" }, [
      lmn(
        "strong",
        null,
        "3. Remaining Auto-Inferred Modes (Bins, Donut Pie, 2.4k Scatter, Spans & Grid)",
      ),
      lmn("div", { class: "grid-gallery" }, matrixCharts),
    ]),
  );
  updateHud();
}
