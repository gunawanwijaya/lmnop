// @ts-check
import { da, vis } from "../../src/davis/davis.js";
import { lmn } from "../../src/lmn/lmn.js";

/** @param {number} seed @param {number} totalRows @param {AbortSignal} signal */
async function* makeSyntheticMetricStream(seed, totalRows, signal, chunkRows = 2048) {
  let emitted = 0;
  while (emitted < totalRows && !signal.aborted) {
    const take = Math.min(chunkRows, totalRows - emitted);
    const batch = new Array(take);
    for (let i = 0; i < take; i += 1) {
      const idx = emitted + i;
      batch[i] = {
        t: idx,
        v: 50 + Math.sin((idx + seed * 40) * 0.015) * 25 + ((idx * (seed + 3)) % 17),
      };
    }
    emitted += take;
    yield batch;
    await new Promise((r) => setTimeout(r, 8));
  }
}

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
      `retained=${s.retainedPoints.toLocaleString()}/${s.budget.maxTotalPoints.toLocaleString()} pts (${(s.memoryBytes / 1024).toFixed(1)} KiB) | ` +
      `compactions=${s.compactions} | LRU=${s.promotions}/${s.demotions} | frame=${s.frameLastMs}ms (p95=${s.frameP95Ms}ms)`;
  };
  vis.telemetry.addEventListener("sample", updateHud, { signal });

  const metaPointsChart = vis.line(vis.stream({ metric: "points", signal }), {
    label: "OTel Self-Gauge: vis_points_retained",
    windowX: 30,
  });
  const metaFrameChart = vis.line(vis.stream({ metric: "frameMs", signal }), {
    label: "OTel Self-Gauge: vis_frame_last_ms",
    windowX: 30,
  });

  const wallHost = lmn("div", { class: "grid-gallery" });
  /** @type {any[]} */
  let wallCharts = [];
  /** @type {AbortController | null} */
  let wallCtrl = null;

  const clearWall = () => {
    wallCtrl?.abort();
    wallCtrl = null;
    for (const c of wallCharts) c.dispose();
    wallCharts = [];
    wallHost.replaceChildren();
  };

  /** @param {number} rowsPerChart */
  const mountWall = (rowsPerChart) => {
    clearWall();
    wallCtrl = new AbortController();
    const wallSig = AbortSignal.any([signal, wallCtrl.signal]);
    const wallSync = vis.cursor();
    for (let k = 0; k < 16; k += 1) {
      const plan = da(
        /** @type {any} */ ({
          version: 1,
          nodes: {
            s: { op: "source", bind: "feed", schema: { t: "f32", v: "f32" } },
            p: { op: "pack", from: "s", cols: ["t", "v"], precision: "f32" },
          },
          outputs: { out: "p" },
        }),
        { sources: { feed: () => makeSyntheticMetricStream(k + 1, rowsPerChart, wallSig) } },
        { batchRows: 2048, signal: wallSig },
      );
      wallCharts.push(
        vis.line(plan.stream("out", { signal: wallSig }), {
          sync: wallSync,
          label: `svc-${k + 1}`,
        }),
      );
    }
    wallHost.replaceChildren(...wallCharts);
  };

  signal.addEventListener(
    "abort",
    () => {
      clearWall();
      metaPointsChart.dispose();
      metaFrameChart.dispose();
    },
    { once: true },
  );

  host.append(
    hudEl,
    lmn("section", { class: "panel" }, [
      lmn("strong", null, "1. Live Self-Observability (vis.line plotting vis.stream)"),
      lmn("div", { class: "grid-2" }, [metaPointsChart, metaFrameChart]),
    ]),
    lmn("section", { class: "panel" }, [
      lmn("div", { class: "bar" }, [
        lmn("strong", null, "2. 16-Chart OTel Wallboard Stress Test (Exceeds 12-Interactive Cap)"),
        lmn(
          "button",
          {
            type: "button",
            class: "primary",
            do: ({ on }) => {
              on("click", () => mountWall(16_000), { signal });
            },
          },
          "Mount 16 Charts (256k pts)",
        ),
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on("click", () => mountWall(80_000), { signal });
            },
          },
          "Heavy Burst (1.28M pts)",
        ),
        lmn(
          "button",
          {
            type: "button",
            class: "danger",
            do: ({ on }) => {
              on("click", clearWall, { signal });
            },
          },
          "Destroy Wallboard (0 Leaked Quota)",
        ),
      ]),
      wallHost,
    ]),
  );
  updateHud();
}
