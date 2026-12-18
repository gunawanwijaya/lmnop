// @ts-check
import { da, vis } from "../../src/davis/davis.js";
import { lmn, op } from "../../src/lmnop.js";
import { segmented } from "../index.js";

/** @type {any} */
const SMALL_PLAN = {
  version: 1,
  params: { minHumidity: 50 },
  nodes: {
    raw: {
      op: "source",
      bind: "forecastHourly",
      schema: {
        idx: "f64",
        day: "utf8",
        temperature_2m: "fixed:2",
        apparent_temperature: "fixed:2",
        relative_humidity_2m: "f64",
      },
    },
    filtered: {
      op: "filter",
      from: "raw",
      where: ["gte", "$relative_humidity_2m", { $param: "minHumidity" }],
    },
    enriched: {
      op: "assign",
      from: "filtered",
      cols: {
        heatDelta: ["sub", "$apparent_temperature", "$temperature_2m"],
        tempF64: ["cast", "$temperature_2m", "f64"],
      },
    },
    advisories: {
      op: "source",
      bind: "advisoryLookup",
      schema: { day: "utf8", note: "utf8" },
    },
    by_day_raw: {
      op: "groupBy",
      from: "enriched",
      keys: ["day"],
      ordered: true,
      aggs: {
        hours: ["count", "$temperature_2m"],
        maxApparent: ["max", "$apparent_temperature"],
        avgHeatDelta: ["mean", "$heatDelta"],
      },
    },
    by_day: {
      op: "join",
      from: "by_day_raw",
      right: "advisories",
      on: "day",
      how: "left",
    },
    rolling: {
      op: "window",
      from: "enriched",
      size: 6,
      step: 1,
      cols: { lo: ["min", "$tempF64"], hi: ["max", "$tempF64"] },
    },
    packed: {
      op: "pack",
      from: "rolling",
      kind: "cols",
      cols: ["idx", "lo", "hi"],
      precision: "f32",
    },
  },
  outputs: {
    dailyTable: "by_day",
    corridorFrames: "packed",
  },
};

function buildSyntheticHourly() {
  return {
    time: Array.from(
      { length: 168 },
      (_, i) =>
        `2026-12-${String(18 + Math.floor(i / 24)).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00`,
    ),
    temperature_2m: Array.from({ length: 168 }, (_, i) =>
      Number((27.2 + Math.sin((i - 6) * 0.26) * 3.8 + ((i * 7) % 5) * 0.14).toFixed(2)),
    ),
    apparent_temperature: Array.from({ length: 168 }, (_, i) =>
      Number((30.6 + Math.sin((i - 6) * 0.26) * 4.4 + ((i * 11) % 5) * 0.18).toFixed(2)),
    ),
    relative_humidity_2m: Array.from({ length: 168 }, (_, i) =>
      Math.round(66 - Math.sin((i - 6) * 0.26) * 19),
    ),
  };
}

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  const hudEl = lmn("div", { class: "hud" });
  const statusEl = lmn("div", { class: "meta" }, "Initializing 168-row Jakarta DAG...");
  const spinner = lmn("span", { class: "spinner", hidden: true, "aria-hidden": "true" });
  const visHost = lmn("div");
  const tableHost = lmn("div");
  const slabPre = lmn("pre", null, "// Running SMALL_PLAN...");

  /** @type {"synthetic" | "live"} */
  let sourceMode = "synthetic";
  let minHumidity = 50;
  /** @type {any} */
  let activeVis = null;

  const refreshHud = () => {
    const s = da.inspect();
    lmn(
      hudEl,
      null,
      `[da.inspect] activePlans=${s.activePlans} | inflightChunks=${s.inflightChunks} | ` +
        `inflightPoints=${s.inflightPoints}/${s.maxInflightPoints} | retained=${s.retainedPoints} | stalls=${s.stalls}`,
    );
  };
  const iv = setInterval(refreshHud, 180);
  signal.addEventListener(
    "abort",
    () => {
      clearInterval(iv);
      activeVis?.dispose();
    },
    { once: true },
  );
  refreshHud();

  async function runPlan() {
    lmn(spinner, { hidden: false });
    try {
      await op({ key: "da-small-demo", signal }, async ({ signal: runSig }) => {
        const t0 = performance.now();
        /** @type {{ time: string[], temperature_2m: number[], apparent_temperature: number[], relative_humidity_2m: number[] }} */
        let h;
        let sourceLabel = "Synthetic 168h (deterministic offline)";

        if (sourceMode === "live") {
          lmn(statusEl, null, "Fetching Open-Meteo Jakarta 7-day forecast JSON (3.5s budget)...");
          const url =
            "https://api.open-meteo.com/v1/forecast?latitude=-6.1862&longitude=106.8294&hourly=temperature_2m,relative_humidity_2m,apparent_temperature&timezone=Asia%2FJakarta&forecast_days=7";
          try {
            const fetchSig = AbortSignal.any([runSig, AbortSignal.timeout(3500)]);
            const res = await fetch(url, { signal: fetchSig });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const json = await res.json();
            if (!Array.isArray(json?.hourly?.time)) throw new Error("Missing hourly array");
            h = json.hourly;
            sourceLabel = "Open-Meteo live";
          } catch (err) {
            if (runSig.aborted) return;
            sourceLabel = `Synthetic fallback (${err instanceof Error ? err.message : String(err)})`;
            h = buildSyntheticHourly();
          }
        } else {
          h = buildSyntheticHourly();
        }
        if (runSig.aborted) return;

        const forecastRows = h.time.map((t, i) => ({
          idx: i,
          day: String(t).slice(0, 10),
          temperature_2m: Number(h.temperature_2m[i]).toFixed(2),
          apparent_temperature: Number(h.apparent_temperature[i]).toFixed(2),
          relative_humidity_2m: Number(h.relative_humidity_2m[i]),
        }));
        const uniqueDays = [...new Set(forecastRows.map((r) => r.day))];
        const advisoryRows = uniqueDays.map((d, idx) => ({
          day: d,
          note: idx % 2 === 0 ? "Humid / Hydration Alert" : "Breezy Corridor",
        }));

        const handle = da(
          { ...SMALL_PLAN, params: { minHumidity } },
          { sources: { forecastHourly: forecastRows, advisoryLookup: advisoryRows } },
          { signal: runSig, batchRows: 64 },
        );

        const dailyRows = await handle.collect("dailyTable");
        if (runSig.aborted) return;

        activeVis?.dispose();
        activeVis = vis.area(null, {
          label: `Jakarta 7-Day Temp Corridor (°C · RH >= ${minHumidity}%)`,
          formatX: (idx) => {
            const raw = h.time[Math.max(0, Math.min(h.time.length - 1, Math.round(idx)))];
            return raw ? String(raw).slice(5, 16).replace("T", " ") : "";
          },
        });
        visHost.replaceChildren(activeVis);

        let ptCount = 0;
        /** @type {Record<string, unknown> | null} */
        let lastFrameInfo = null;
        for await (const frame of handle.stream("corridorFrames", { signal: runSig })) {
          const [, N] = frame.shape;
          ptCount += N;
          lastFrameInfo = {
            kind: frame.kind,
            shape: frame.shape,
            arrayType: frame.data.constructor.name,
            originsF64: Array.from(frame.origins ?? []),
            firstDeltaTriplet: [
              Number(frame.data[0]?.toFixed(3) ?? 0),
              Number(frame.data[N]?.toFixed(3) ?? 0),
              Number(frame.data[2 * N]?.toFixed(3) ?? 0),
            ],
            dagOrder: handle.report.order,
            planInspect: handle.inspect(),
          };
          activeVis.push(frame);
        }
        if (runSig.aborted) return;

        lmn(slabPre, null, JSON.stringify(lastFrameInfo, null, 2));
        tableHost.replaceChildren(
          lmn("table", null, [
            lmn("thead", null, [
              lmn("tr", null, [
                lmn("th", null, "Day (WIB)"),
                lmn("th", null, "Qualifying Hours"),
                lmn("th", null, "Max Apparent (fixed:2)"),
                lmn("th", null, "Avg Heat Delta (fixed:2)"),
                lmn("th", null, "Left-Joined Advisory"),
              ]),
            ]),
            lmn(
              "tbody",
              null,
              dailyRows.map((/** @type {any} */ r) =>
                lmn("tr", null, [
                  lmn("td", null, String(r.day)),
                  lmn("td", null, String(r.hours)),
                  lmn("td", null, `${r.maxApparent} °C`),
                  lmn("td", null, `+${r.avgHeatDelta} °C`),
                  lmn("td", null, String(r.note ?? "—")),
                ]),
              ),
            ),
          ]),
        );

        lmn(
          statusEl,
          null,
          `Executed in ${(performance.now() - t0).toFixed(1)} ms [${sourceLabel}] — 168 input rows -> ${dailyRows.length} fixed:2 daily groups + ${ptCount} packed VisFrame pts.`,
        );
        refreshHud();
      });
    } finally {
      lmn(spinner, { hidden: true });
    }
  }

  const sourceSeg = segmented({
    label: "Source",
    ariaLabel: "Forecast data source",
    value: /** @type {"synthetic" | "live"} */ ("synthetic"),
    options: [
      { value: "synthetic", label: "Synthetic 168h" },
      { value: "live", label: "Live Open-Meteo" },
    ],
    onChange: (v) => {
      sourceMode = v;
      void runPlan();
    },
    signal,
  });

  const humSeg = segmented({
    label: "Min RH",
    ariaLabel: "Minimum relative humidity filter",
    value: /** @type {"50" | "65" | "75"} */ ("50"),
    options: [
      { value: "50", label: "50%" },
      { value: "65", label: "65%" },
      { value: "75", label: "75%" },
    ],
    onChange: (v) => {
      minHumidity = Number(v);
      void runPlan();
    },
    signal,
  });

  host.append(
    hudEl,
    lmn("section", { class: "panel" }, [
      lmn("div", { class: "bar" }, [
        lmn("strong", null, "Declarative plan.json DAG (filter -> fixed:2 -> groupBy + left join)"),
        sourceSeg,
        humSeg,
        lmn(
          "button",
          {
            type: "button",
            class: "primary push-end",
            do: ({ on }) => {
              on("click", () => void runPlan(), { signal });
            },
          },
          [spinner, "Re-run Plan"],
        ),
      ]),
      statusEl,
      visHost,
      tableHost,
      slabPre,
    ]),
  );

  void runPlan();
}
