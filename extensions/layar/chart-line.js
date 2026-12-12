// @ts-check
const W = 480;
const H = 160;
const PAD = 16;
let chartUid = 0;

/**
 * @param {import("../../layar/src/layar.d.ts").PaneContext<
 *   {
 *     title: string;
 *     unit?: string;
 *     min?: number;
 *     max?: number;
 *     threshold?: number;
 *     points: ReadonlyArray<{ x: number; y: number }>;
 *   },
 *   Record<string, unknown>,
 *   { index?: number; compact?: boolean; showThreshold?: boolean }
 * >} ctx
 * @returns {Element}
 */
export default function chartLine({ id, lmn, bind, state, view, status, refresh, signal }) {
  chartUid += 1;
  const gradId = `lay-grad-${id}-${chartUid}`;
  const glowId = `lay-glow-${id}-${chartUid}`;

  /** @param {number} val @param {number} lo @param {number} hi */
  const toY = (val, lo, hi) => {
    const span = hi - lo || 1;
    const clamped = Math.min(hi, Math.max(lo, val));
    return H - PAD - ((clamped - lo) / span) * (H - PAD * 2);
  };

  const areaPath = lmn("path", { fill: `url(#${gradId})` });
  const strokePath = lmn("path", {
    fill: "none",
    stroke: "currentColor",
    "stroke-width": 2,
    "stroke-linejoin": "round",
    "stroke-linecap": "round",
    filter: `url(#${glowId})`,
  });
  const thresholdLine = lmn("line", {
    x1: PAD,
    x2: W - PAD,
    "stroke-dasharray": "4 4",
    stroke: "var(--lay-warn, #f59e0b)",
    "stroke-width": 1,
  });
  const headDot = lmn("circle", { r: 3.5, fill: "currentColor", hidden: true }, [
    lmn("animate", {
      attributeName: "r",
      values: "3;6;3",
      dur: "1.6s",
      repeatCount: "indefinite",
    }),
  ]);

  bind(() => {
    const pts = state.points;
    const n = pts.length;
    let lo = state.min ?? Number.POSITIVE_INFINITY;
    let hi = state.max ?? Number.NEGATIVE_INFINITY;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      for (let i = 0; i < n; i += 1) {
        if (pts[i].y < lo) lo = pts[i].y;
        if (pts[i].y > hi) hi = pts[i].y;
      }
      if (!Number.isFinite(lo)) {
        lo = 0;
        hi = 1;
      }
    }

    if (typeof state.threshold === "number" && view.showThreshold !== false) {
      const ty = toY(state.threshold, lo, hi).toFixed(1);
      thresholdLine.setAttribute("y1", ty);
      thresholdLine.setAttribute("y2", ty);
      thresholdLine.removeAttribute("hidden");
    } else {
      thresholdLine.setAttribute("hidden", "");
    }

    if (n === 0) {
      areaPath.setAttribute("d", "");
      strokePath.setAttribute("d", "");
      headDot.setAttribute("hidden", "");
      return;
    }

    const innerW = W - PAD * 2;
    const step = n > 1 ? innerW / (n - 1) : 0;
    let lineD = "";
    let lastX = PAD;
    let lastY = toY(pts[0].y, lo, hi);

    for (let i = 0; i < n; i += 1) {
      lastX = n > 1 ? PAD + i * step : W / 2;
      lastY = toY(pts[i].y, lo, hi);
      lineD += `${i === 0 ? "M" : "L"}${lastX.toFixed(1)},${lastY.toFixed(1)} `;
    }

    const baseY = (H - PAD).toFixed(1);
    strokePath.setAttribute("d", lineD.trim());
    areaPath.setAttribute("d", `${lineD}L${lastX.toFixed(1)},${baseY} L${PAD},${baseY} Z`);
    headDot.setAttribute("cx", lastX.toFixed(1));
    headDot.setAttribute("cy", lastY.toFixed(1));
    headDot.removeAttribute("hidden");
  });

  return lmn(
    "figure",
    {
      class: "lay-chart",
      do: (/** @type {Element} */ el) =>
        bind(() => {
          const node = /** @type {HTMLElement} */ (el);
          node.dataset.phase = status.phase;
          node.dataset.inflight = String(status.inflight);
          node.dataset.compact = String(Boolean(view.compact));
        }),
    },
    [
      lmn("figcaption", { class: "lay-chart-head" }, [
        lmn("span", {
          do: (/** @type {Element} */ el) =>
            bind(() => {
              el.textContent = state.title;
            }),
        }),
        lmn("button", {
          type: "button",
          class: "lay-chart-meta",
          do: (/** @type {Element} */ btn) => {
            btn.addEventListener("click", () => void refresh(), { signal });
            bind(() => {
              const latest = state.points.at(-1)?.y;
              const valText =
                latest !== undefined ? `${latest.toFixed(3)}${state.unit ?? ""}` : "—";
              btn.textContent =
                status.phase === "error"
                  ? `${valText} (stale · retry)`
                  : view.compact
                    ? valText
                    : `${valText} · ${status.latencyMs}ms`;
            });
          },
        }),
      ]),
      lmn("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": state.title }, [
        lmn("defs", null, [
          lmn("linearGradient", { id: gradId, x1: "0", y1: "0", x2: "0", y2: "1" }, [
            lmn("stop", { offset: "0%", "stop-color": "currentColor", "stop-opacity": "0.28" }),
            lmn("stop", { offset: "100%", "stop-color": "currentColor", "stop-opacity": "0.0" }),
          ]),
          lmn("filter", { id: glowId, x: "-10%", y: "-10%", width: "120%", height: "120%" }, [
            lmn("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "1.2", result: "blur" }),
            lmn("feMerge", null, [
              lmn("feMergeNode", { in: "blur" }),
              lmn("feMergeNode", { in: "SourceGraphic" }),
            ]),
          ]),
        ]),
        areaPath,
        thresholdLine,
        strokePath,
        headDot,
      ]),
    ],
  );
}
