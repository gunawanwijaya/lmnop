// @ts-check
import chartLine from "../../extensions/layar/chart-line.js";
import heartbeatPill from "../../extensions/layar/heartbeat-pill.js";
import { ar, lay } from "../../src/layar/layar.js";
import { lmn } from "../../src/lmn/lmn.js";
import { op } from "../../src/op/op.js";
import { scheduler } from "../../src/op/scheduler.js";
import { segmented } from "../index.js";

const TILE_IDS = Array.from({ length: 16 }, (_, i) => `node-${String(i + 1).padStart(2, "0")}`);

/** @param {import("../../src/layar/layar.d.ts").PaneContext} ctx */
function computeTile({ id, state, status, bind, refresh, signal }) {
  const cvs = /** @type {HTMLCanvasElement} */ (
    lmn("canvas", { class: "tile-canvas", width: 160, height: 64 })
  );
  const g = cvs.getContext("2d");

  bind(() => {
    if (!g || !state.band) return;
    const { row, rows, hue, seed } = state.band;
    if (row === 0) g.clearRect(0, 0, 160, 64);
    const bandH = Math.ceil(64 / rows);
    for (let x = 0; x < 160; x += 4) {
      let acc = 0;
      for (let k = 0; k < 120; k += 1) {
        acc = (acc + Math.sin((x + k) * 0.07 + seed + row * 0.3)) * 0.5;
      }
      const light = 28 + Math.abs(Math.floor(acc * 55));
      g.fillStyle = `hsl(${(hue + x * 0.4) % 360} 78% ${light}%)`;
      g.fillRect(x, row * bandH, 4, bandH);
    }
  });

  return lmn(
    "div",
    {
      class: "tile-card",
      do: ({ el }) => {
        bind(() => {
          el.dataset.phase = status.phase;
          el.dataset.busy = String(status.busy);
        });
      },
    },
    [
      lmn("div", { class: "tile-head" }, [
        lmn("strong", null, id),
        lmn("span", {
          class: "meta",
          do: ({ el }) => {
            bind(() => {
              lmn(
                el,
                null,
                status.busy
                  ? `scan ${state.progress}%`
                  : status.phase === "error"
                    ? `ERR (retry #${status.retries})`
                    : `${status.phase} · #${status.tick}`,
              );
            });
          },
        }),
      ]),
      cvs,
      lmn("div", { class: "tile-foot" }, [
        lmn("span", {
          class: "meta",
          do: ({ el }) => {
            bind(() => lmn(el, null, `seed=${state.seedLabel || "—"}`));
          },
        }),
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on("click", () => void refresh(), { signal });
            },
          },
          "Reload",
        ),
      ]),
    ],
  );
}

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  const seedPoints = Array.from({ length: 18 }, (_, i) => ({
    x: Date.now() - (18 - i) * 2000,
    y: Number((0.04 + Math.random() * 0.08).toFixed(3)),
  }));

  /** @type {Record<string, any>} */
  const panes = {
    pill: { mount: heartbeatPill, state: { service: "jkt-edge", up: true, rps: 128.4 } },
    chart: {
      mount: chartLine,
      state: { title: "jkt-edge p95", unit: "s", threshold: 0.11, points: seedPoints },
    },
  };
  /** @type {Record<string, any>} */
  const fleetView = {
    pill: { index: 0, showTick: true },
    chart: { index: 1, compact: false, showThreshold: true },
  };
  /** @type {Record<string, any>} */
  const triageView = {
    pill: { index: 0, showTick: true },
    chart: { index: 1, compact: true, showThreshold: true },
  };
  /** @type {Record<string, any>} */
  const wiring = {
    pill: ar(
      async ({ scope }) => {
        await new Promise((r) => setTimeout(r, 70));
        return {
          service: `${scope.cluster} (lim=${scope.limit})`,
          up: !scope.chaos,
          rps: 110 + Math.random() * 45,
        };
      },
      { every: 2200, debounce: 120, jitter: 0.1 },
    ),
    chart: ar(
      async ({ scope }) => {
        await new Promise((r) => setTimeout(r, 90));
        return {
          title: `${scope.cluster} frame p95`,
          y: Number((0.04 + (scope.chaos ? 0.09 : 0.04) * Math.random()).toFixed(3)),
        };
      },
      {
        every: 2200,
        debounce: 120,
        reduce(state, raw) {
          state.title = raw.title;
          state.points = [...state.points.slice(-17), { x: Date.now(), y: raw.y }];
        },
      },
    ),
  };

  TILE_IDS.forEach((id, idx) => {
    panes[id] = { mount: computeTile, state: { progress: 0, band: null, seedLabel: "" } };
    fleetView[id] = { index: idx + 2 };
    if (idx < 4) triageView[id] = { index: idx + 2 };

    wiring[id] = ar(
      async function* ({ scope, signal: s }) {
        const label = `${scope.cluster}@${scope.epoch}`;
        const chaosHit = Boolean(scope.chaos) && (idx + Number(scope.epoch)) % 4 === 0;
        const rows = 8;
        let hash = idx * 17 + Number(scope.epoch) * 31;
        for (let c = 0; c < label.length; c += 1) hash += label.charCodeAt(c);

        for (let row = 0; row < rows; row += 1) {
          if (s.aborted) return;
          await new Promise((r) => setTimeout(r, chaosHit && row === 3 ? 650 : 38));
          if (chaosHit && row === 2) throw new Error("503 upstream overloaded");
          yield {
            row,
            rows,
            hue: (idx * 22 + hash) % 360,
            seed: hash * 0.13,
            progress: Math.round(((row + 1) / rows) * 100),
            label,
          };
        }
      },
      {
        every: 6000,
        timeout: 450,
        backoff: 4,
        debounce: 90,
        onError: (_err, { attempt }) => (attempt >= 4 ? false : 900 * attempt),
        reduce(state, chunk) {
          state.progress = chunk.progress;
          state.seedLabel = chunk.label;
          state.band = chunk;
        },
      },
    );
  });

  const stage = lay({ views: { fleet: fleetView, triage: triageView }, panes }, wiring, {
    view: "fleet",
    scope: { cluster: "jkt-edge", limit: 3, chaos: false, epoch: 1 },
    lanes: true,
    transitions: true,
    announce: true,
    signal,
  });
  ar.limit(3);

  const hudEl = lmn("div", { class: "hud" });
  const lblLimit = lmn("strong", null, "3");
  /** @type {ReturnType<typeof setInterval> | null} */
  let stormIv = null;
  signal.addEventListener(
    "abort",
    () => {
      if (stormIv) clearInterval(stormIv);
    },
    { once: true },
  );

  const bar = lmn("div", { class: "bar panel" }, [
    lmn("input", {
      class: "svc-input",
      value: "jkt-edge",
      placeholder: "Cluster",
      "aria-label": "Cluster name",
      do: ({ on }) => {
        on(
          "input",
          (e) => {
            stage.scope.cluster = /** @type {HTMLInputElement} */ (e.target).value || "jkt-edge";
          },
          { signal },
        );
      },
    }),
    lmn("label", { class: "inline-ctrl" }, [
      "ar.limit:",
      lmn("input", {
        class: "limit-range",
        type: "range",
        min: "1",
        max: "16",
        value: "3",
        do: ({ on }) => {
          on(
            "input",
            (e) => {
              const lim = Number(/** @type {HTMLInputElement} */ (e.target).value);
              stage.scope.limit = lim;
              lblLimit.textContent = String(lim);
              ar.limit(lim);
            },
            { signal },
          );
        },
      }),
      lblLimit,
    ]),
    lmn("label", { class: "inline-ctrl" }, [
      lmn("input", {
        type: "checkbox",
        do: ({ on }) => {
          on(
            "change",
            (e) => {
              stage.scope.chaos = /** @type {HTMLInputElement} */ (e.target).checked;
            },
            { signal },
          );
        },
      }),
      "Chaos (503 / Timeout)",
    ]),
    lmn(
      "button",
      {
        type: "button",
        class: "primary",
        do: ({ on }) => {
          on(
            "click",
            () => {
              if (stormIv) clearInterval(stormIv);
              let n = 0;
              stormIv = setInterval(() => {
                stage.scope.epoch = Number(stage.scope.epoch || 1) + 1;
                n += 1;
                if (n >= 5 && stormIv) {
                  clearInterval(stormIv);
                  stormIv = null;
                }
              }, 45);
            },
            { signal },
          );
        },
      },
      "⚡ Preempt Storm",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: ({ on }) => {
          on(
            "click",
            () => {
              const liveTiles = TILE_IDS.filter((id) => stage.querySelector(`[data-pane="${id}"]`));
              void stage.refresh("pill", "chart", ...liveTiles);
            },
            { signal },
          );
        },
      },
      "↻ Reload All",
    ),
    segmented({
      label: "Pressure",
      ariaLabel: "Loop Pressure",
      value: /** @type {"0" | "1" | "2" | "3"} */ ("0"),
      options: [
        { value: "0", label: "P0" },
        { value: "1", label: "P1" },
        { value: "2", label: "P2" },
        { value: "3", label: "P3" },
      ],
      onChange: (v) => scheduler.pressure(/** @type {0 | 1 | 2 | 3} */ (Number(v))),
      signal,
    }),
    segmented({
      label: "View",
      ariaLabel: "Stage View",
      value: /** @type {"fleet" | "triage"} */ ("fleet"),
      options: [
        { value: "fleet", label: "Fleet (16)" },
        { value: "triage", label: "Triage (4)" },
      ],
      onChange: (v) => {
        stage.view = v;
      },
      signal,
    }),
  ]);

  host.append(hudEl, bar, stage);

  const snap = stage.inspect({ every: 120, signal });
  op({ key: "ar-pool-hud", signal }, ({ bind }) => {
    bind(() => {
      const c = snap.counts;
      const pool = ar.inspect();
      const errs = snap.panes.filter((p) => p.phase === "error").length;
      hudEl.textContent =
        `[ar.inspect] pool=${pool.active}/${pool.limit} active · queued=${pool.queued} | ` +
        `[stage.inspect] view=${snap.view} · pressure=${snap.pressure} · mounted=${c.mounted} (vis=${c.visible}, hib=${c.hibernated}, err=${errs})`;
    });
  });
}
