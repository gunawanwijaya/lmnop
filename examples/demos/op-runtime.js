// @ts-check
import { lmn } from "../../src/lmn/lmn.js";
import { op } from "../../src/op/op.js";
import { scheduler } from "../../src/op/scheduler.js";
import { stream } from "../../src/op/stream.js";
import { segmented } from "../index.js";

/**
 * @typedef {{
 *   id: string,
 *   title: string,
 *   staleAfter: number,
 *   everyMs: number,
 *   unit: string,
 *   base: number,
 * }} FeedSpec
 */

/** @type {readonly FeedSpec[]} */
const FEED_SPECS = Object.freeze([
  {
    id: "qris",
    title: "QRIS Settlement Switch",
    staleAfter: 1300,
    everyMs: 460,
    unit: "tps",
    base: 142,
  },
  {
    id: "idx",
    title: "IDX Orderbook L2 Delta",
    staleAfter: 1100,
    everyMs: 360,
    unit: "msg/s",
    base: 880,
  },
  {
    id: "edge",
    title: "Jakarta POP Heartbeat",
    staleAfter: 1600,
    everyMs: 580,
    unit: "ms",
    base: 14,
  },
]);

const PRIORITIES = /** @type {const} */ (["high", "normal", "low"]);
const CELLS_PER_ROW = 12;

/**
 * @param {FeedSpec} spec
 * @param {AbortSignal} signal
 * @param {() => void} onHealthChange
 */
function mountFeedCard(spec, signal, onHealthChange) {
  const badge = lmn("strong", { class: "op-health-badge", "data-health": "live" }, "LIVE");
  const metaEl = lmn("span", { class: "meta" }, `SLA staleAfter=${spec.staleAfter}ms`);
  const bars = Array.from(
    { length: 14 },
    () => /** @type {HTMLElement} */ (lmn("span", { class: "op-spark-bar", style: "height:24%" })),
  );
  const sparkWrap = lmn("div", { class: "op-spark-strip" }, bars);

  /** @type {number[]} */
  const history = Array.from({ length: 14 }, (_, i) => 22 + ((i * 13) % 55));
  let pushes = 0;
  let paused = false;
  /** @type {import("../../src/op/stream.d.ts").StreamHandle<number>} */
  let handle = stream(null, { staleAfter: spec.staleAfter, signal });

  const syncCard = () => {
    const h = handle.health;
    lmn(badge, { "data-health": h }, h.toUpperCase());
    lmn(
      metaEl,
      null,
      `SLA ${spec.staleAfter}ms · packets=${pushes} · upstream=${paused ? "STARVED" : "flowing"}`,
    );
    for (let i = 0; i < bars.length; i += 1) {
      const pct = history[i] ?? 20;
      lmn(bars[i], { style: `height:${pct}%`, "data-health": h });
    }
    onHealthChange();
  };

  const attachPipe = () => {
    handle.pipe(
      (val) => {
        pushes += 1;
        history.shift();
        history.push(Math.max(14, Math.min(98, Math.round(val))));
        syncCard();
      },
      {
        onStale: syncCard,
        onGap: syncCard,
        onClose: syncCard,
      },
    );
  };
  attachPipe();

  const iv = setInterval(() => {
    if (paused || handle.health === "closed" || signal.aborted) return;
    const wave = 34 + Math.sin(pushes * 0.55 + spec.base) * 28 + ((pushes * 17) % 27);
    handle.push(wave);
  }, spec.everyMs);

  signal.addEventListener(
    "abort",
    () => {
      clearInterval(iv);
      handle.close();
    },
    { once: true },
  );

  const pauseBtn = /** @type {HTMLButtonElement} */ (
    lmn(
      "button",
      {
        type: "button",
        do: ({ el, on }) => {
          on(
            "click",
            () => {
              paused = !paused;
              lmn(el, null, paused ? "Resume Upstream" : "Starve (Test Stale)");
              if (!paused && handle.health !== "closed") handle.push(72);
              syncCard();
            },
            { signal },
          );
        },
      },
      "Starve (Test Stale)",
    )
  );

  const card = lmn("article", { class: "op-feed-card" }, [
    lmn("div", { class: "op-feed-head" }, [lmn("strong", null, spec.title), badge]),
    metaEl,
    sparkWrap,
    lmn("div", { class: "bar" }, [
      pauseBtn,
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on(
              "click",
              () => {
                if (handle.health === "closed") {
                  handle = stream(null, { staleAfter: spec.staleAfter, signal });
                  attachPipe();
                }
                handle.push(86);
              },
              { signal },
            );
          },
        },
        "Push Tick",
      ),
      lmn(
        "button",
        {
          type: "button",
          do: ({ on }) => {
            on(
              "click",
              () => {
                paused = true;
                lmn(pauseBtn, null, "Resume Upstream");
                handle.markGap();
              },
              { signal },
            );
          },
        },
        "Inject Gap",
      ),
      lmn(
        "button",
        {
          type: "button",
          class: "danger push-end",
          do: ({ on }) => {
            on(
              "click",
              () => {
                handle.close();
                syncCard();
              },
              { signal },
            );
          },
        },
        "Close",
      ),
    ]),
  ]);

  return { card, getHealth: () => handle.health };
}

/**
 * Visual 60fps time-sliced priority matrix (`op/scheduler`) + multi-feed SLA watchdog (`op/stream`).
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  const hudEl = lmn("div", { class: "hud" });
  const budgetFill = lmn("div", { class: "op-budget-fill" });
  const budgetMeta = lmn("div", { class: "meta" });
  const watchTarget = lmn(
    "div",
    { class: "op-watch-probe" },
    "IntersectionObserver + visibilityState probe",
  );

  /** @type {Record<"high" | "normal" | "low", { cells: HTMLElement[], countEl: HTMLElement, rowEl: HTMLElement, ticks: number, cancel: (() => void) | null }>} */
  const lanes = {
    high: {
      cells: [],
      countEl: lmn("span", { class: "meta" }, "0 frames"),
      rowEl: lmn("div"),
      ticks: 0,
      cancel: null,
    },
    normal: {
      cells: [],
      countEl: lmn("span", { class: "meta" }, "0 frames"),
      rowEl: lmn("div"),
      ticks: 0,
      cancel: null,
    },
    low: {
      cells: [],
      countEl: lmn("span", { class: "meta" }, "0 frames"),
      rowEl: lmn("div"),
      ticks: 0,
      cancel: null,
    },
  };

  for (const prio of PRIORITIES) {
    const cells = Array.from(
      { length: CELLS_PER_ROW },
      () =>
        /** @type {HTMLElement} */ (
          lmn("div", { class: "op-matrix-cell", "data-prio": prio }, [
            lmn("span", { class: "op-cell-bar", style: "height:30%" }),
          ])
        ),
    );
    lanes[prio].cells = cells;
    lanes[prio].rowEl = lmn("div", { class: "op-matrix-row", "data-prio": prio }, [
      lmn("div", { class: "op-matrix-head" }, [
        lmn("code", null, `priority="${prio}"`),
        lanes[prio].countEl,
      ]),
      lmn("div", { class: "op-matrix-track" }, cells),
    ]);
  }

  /** @type {"continuous" | "heavy" | "paused"} */
  let workload = "continuous";
  let watchText = "active=true (visible=true, tab=true)";
  let watchHibernatedTicks = 0;
  let watchActive = true;
  let rafDriver = 0;

  const initPressure = /** @type {"0" | "1" | "2" | "3"} */ (String(scheduler.pressure()));
  const pressSeg = segmented({
    label: "Pressure",
    ariaLabel: "Global scheduler pressure tier",
    value: initPressure,
    options: [
      { value: "0", label: "P0 Nominal" },
      { value: "1", label: "P1 DPR=1" },
      { value: "2", label: "P2 30fps" },
      { value: "3", label: "P3 Shed Low" },
    ],
    onChange: (v) => {
      scheduler.pressure(/** @type {0 | 1 | 2 | 3} */ (Number(v)));
      syncHud();
    },
    signal,
  });

  const loadSeg = segmented({
    label: "Workload",
    ariaLabel: "Frame matrix workload",
    value: /** @type {"continuous" | "heavy" | "paused"} */ ("continuous"),
    options: [
      { value: "continuous", label: "60fps Stream" },
      { value: "heavy", label: "Heavy Slice (>6ms)" },
      { value: "paused", label: "Paused" },
    ],
    onChange: (v) => {
      workload = v;
      if (v !== "paused" && !rafDriver) rafDriver = requestAnimationFrame(driveMatrix);
    },
    signal,
  });

  /** @type {Array<{ card: HTMLElement, getHealth: () => string }>} */
  const feeds = [];
  const syncHud = () => {
    const snap = scheduler.inspect();
    const pStr = /** @type {"0" | "1" | "2" | "3"} */ (String(snap.pressure));
    if (pressSeg.getValue() !== pStr) pressSeg.setValue(pStr);

    lmn(lanes.low.rowEl, { "data-shed": snap.pressure === 3 ? "true" : "false" });
    const pct = Math.min(100, Math.round((snap.frameP95Ms / 6) * 100));
    lmn(budgetFill, {
      style: `width:${Math.max(4, pct)}%`,
      "data-over": snap.frameP95Ms >= 6 ? "true" : "false",
    });
    lmn(
      budgetMeta,
      null,
      `Frame slice: last=${snap.frameLastMs}ms · p95=${snap.frameP95Ms}ms / 6.0ms budget · deferred=${snap.frameDeferred} · watched=${snap.watchedElements}`,
    );

    const feedSummary = feeds.map((f, idx) => `${FEED_SPECS[idx].id}=${f.getHealth()}`).join(" · ");
    lmn(
      hudEl,
      null,
      `[op/scheduler] pressure=P${snap.pressure} · p95=${snap.frameP95Ms}ms · deferred=${snap.frameDeferred} | [op/stream] ${feedSummary}`,
    );
  };

  for (const spec of FEED_SPECS) {
    feeds.push(mountFeedCard(spec, signal, syncHud));
  }

  const unwatch = scheduler.watch(
    watchTarget,
    (st) => {
      watchActive = st.active;
      watchText = `active=${st.active} (visible=${st.visible}, tabVisible=${st.tabVisible})`;
      lmn(
        watchTarget,
        { "data-active": String(st.active) },
        `[scheduler.watch] ${watchText} · active updates=${watchHibernatedTicks}`,
      );
      syncHud();
    },
    { signal },
  );

  let heavyOddFrame = false;
  const paintPriorityRow = (/** @type {"high" | "normal" | "low"} */ prio) => {
    const lane = lanes[prio];
    lane.ticks += 1;
    if (workload === "heavy" && (prio === "high" || prio === "normal")) {
      const sliceMs = heavyOddFrame ? 0.6 : 3.1;
      const until = performance.now() + sliceMs;
      while (performance.now() < until) {
        // Alternate 6.2ms / 1.2ms high+normal slices so low visibly defers every 2nd frame without starving
      }
    }
    for (let i = 0; i < lane.cells.length; i += 1) {
      const h = Math.round(22 + Math.sin(lane.ticks * 0.16 + i * 0.55) * 34 + 36);
      const bar = /** @type {HTMLElement | null} */ (lane.cells[i].firstElementChild);
      if (bar) lmn(bar, { style: `height:${h}%` });
    }
    lmn(
      lane.countEl,
      null,
      prio === "low" && scheduler.pressure() === 3
        ? `DEFERRED BY P3 (${lane.ticks} ticks)`
        : `${lane.ticks} ticks`,
    );
  };

  let measuredWidth = 0;
  /** @type {(() => void) | null} */
  let measureCancel = null;

  function driveMatrix() {
    rafDriver = 0;
    if (signal.aborted || workload === "paused") return;
    heavyOddFrame = !heavyOddFrame;

    if (!measureCancel) {
      measureCancel = scheduler.measure(
        () => {
          measureCancel = null;
          measuredWidth = host.clientWidth;
        },
        { priority: "high", signal },
      );
    }

    for (const prio of PRIORITIES) {
      if (scheduler.pressure() === 3 && prio === "low") {
        lmn(lanes.low.countEl, null, `DEFERRED BY P3 (${lanes.low.ticks} ticks)`);
      }
      if (!lanes[prio].cancel) {
        lanes[prio].cancel = scheduler.mutate(
          () => {
            lanes[prio].cancel = null;
            if (measuredWidth >= 0) paintPriorityRow(prio);
          },
          { priority: prio, signal },
        );
      }
    }

    if (watchActive) {
      watchHibernatedTicks += 1;
      if (watchHibernatedTicks % 6 === 0) {
        lmn(
          watchTarget,
          { "data-active": "true" },
          `[scheduler.watch] ${watchText} · active updates=${watchHibernatedTicks}`,
        );
      }
    }

    rafDriver = requestAnimationFrame(driveMatrix);
  }

  const hudIv = setInterval(syncHud, 220);
  signal.addEventListener(
    "abort",
    () => {
      if (rafDriver) cancelAnimationFrame(rafDriver);
      rafDriver = 0;
      clearInterval(hudIv);
      measureCancel?.();
      measureCancel = null;
      for (const prio of PRIORITIES) {
        lanes[prio].cancel?.();
        lanes[prio].cancel = null;
      }
      unwatch();
      scheduler.pressure(0);
    },
    { once: true },
  );

  op({ key: "op-runtime-boot", signal }, () => {
    host.append(
      hudEl,
      lmn("div", { class: "grid-2" }, [
        lmn("section", { class: "panel" }, [
          lmn("div", { class: "bar" }, [
            lmn("strong", null, "1. 6ms Time-Sliced Priority Matrix (op/scheduler)"),
          ]),
          lmn("div", { class: "bar" }, [pressSeg, loadSeg]),
          budgetMeta,
          lmn("div", { class: "op-budget-track" }, [budgetFill]),
          lanes.high.rowEl,
          lanes.normal.rowEl,
          lanes.low.rowEl,
          lmn("details", { class: "ext-details", open: true }, [
            lmn("summary", null, "Collapse to hibernate off-screen work via scheduler.watch()"),
            watchTarget,
          ]),
        ]),
        lmn("section", { class: "panel" }, [
          lmn(
            "strong",
            null,
            "2. Multi-Feed SLA Watchdog (op/stream: live | stale | gap | closed)",
          ),
          lmn(
            "div",
            { class: "meta" },
            "Starve any upstream feed to watch its staleAfter timer trip LIVE -> STALE automatically; push or resume to heal.",
          ),
          ...feeds.map((f) => f.card),
        ]),
      ]),
    );
  });

  syncHud();
  rafDriver = requestAnimationFrame(driveMatrix);
}
