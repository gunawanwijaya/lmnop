// @ts-check
import { lmn } from "../../lmn/lmn.js";
import { mountVis } from "./_mount.js";
import { fmtNum } from "./store.js";

/**
 * @param {any} g
 * @param {number} bCount
 */
function computeBins(g, bCount) {
  const bins = new Uint32Array(bCount);
  let peak = 1;
  for (let i = 0; i < g.len; i += 1) {
    const bi = Math.min(
      bCount - 1,
      Math.max(0, Math.floor(((g.valAt(0, i) - g.minX) / (g.maxX - g.minX || 1)) * bCount)),
    );
    bins[bi] += 1;
    if (bins[bi] > peak) peak = bins[bi];
  }
  return { bins, peak };
}

/**
 * Build SVG binned bar/histogram elements.
 * @param {any} g
 * @param {{ accent: string, scrub: string, muted: string, grid: string }} colors
 * @returns {Element[]}
 */
export function buildBinsSvg(g, { accent, scrub, muted, grid }) {
  /** @type {Element[]} */
  const nodes = [];
  const bCount = 20;
  const { bins, peak } = computeBins(g, bCount);
  for (const frac of [0, 0.5, 1]) {
    const py = Number((g.y1 - frac * g.ph).toFixed(1));
    nodes.push(
      lmn("line", { x1: g.x0, y1: py, x2: g.x1, y2: py, stroke: grid }),
      lmn(
        "text",
        { x: g.x0 - 5, y: py + 3.5, fill: muted, "font-size": 10, "text-anchor": "end" },
        String(Math.round(peak * frac)),
      ),
    );
  }
  const step = g.pw / bCount;
  for (let i = 0; i < bCount; i += 1) {
    const bh = (bins[i] / peak) * g.ph;
    const isHit = g.scrub?.idx === i;
    nodes.push(
      lmn("rect", {
        x: (g.x0 + i * step + 1).toFixed(1),
        y: (g.y1 - bh).toFixed(1),
        width: Math.max(1, step - 2).toFixed(1),
        height: bh.toFixed(1),
        fill: isHit ? scrub : accent,
        opacity: isHit ? 1 : 0.82,
      }),
    );
  }
  if (Number.isFinite(g.minX) && Number.isFinite(g.maxX)) {
    nodes.push(
      lmn(
        "text",
        { x: g.x0, y: g.y1 + 12, fill: muted, "font-size": 10, "text-anchor": "start" },
        fmtNum(g.minX),
      ),
      lmn(
        "text",
        {
          x: ((g.x0 + g.x1) * 0.5).toFixed(1),
          y: g.y1 + 12,
          fill: muted,
          "font-size": 10,
          "text-anchor": "middle",
        },
        fmtNum((g.minX + g.maxX) * 0.5),
      ),
      lmn(
        "text",
        { x: g.x1, y: g.y1 + 12, fill: muted, "font-size": 10, "text-anchor": "end" },
        fmtNum(g.maxX),
      ),
    );
  }
  if (g.scrub) {
    const hx = (g.x0 + (g.scrub.idx + 0.5) * step).toFixed(1);
    nodes.push(
      lmn("line", { x1: hx, y1: g.y0, x2: hx, y2: g.y1, stroke: scrub, "stroke-width": 1 }),
    );
  }
  return nodes;
}

/**
 * Paint Canvas 2D binned bar/histogram elements.
 * @param {CanvasRenderingContext2D} c
 * @param {any} g
 * @param {{ accent: string, scrub: string, muted: string, grid: string }} colors
 */
export function paintBinsCanvas(c, g, { accent, scrub, muted, grid }) {
  const bCount = 24;
  const { bins, peak } = computeBins(g, bCount);
  c.font = "10px ui-monospace, system-ui, sans-serif";
  c.textAlign = "right";
  for (const frac of [0, 0.5, 1]) {
    const py = Math.round(g.y1 - frac * g.ph) + 0.5;
    c.strokeStyle = grid;
    c.beginPath();
    c.moveTo(g.x0, py);
    c.lineTo(g.x1, py);
    c.stroke();
    c.fillStyle = muted;
    c.fillText(String(Math.round(peak * frac)), g.x0 - 5, py + 3.5);
  }
  const step = g.pw / bCount;
  for (let i = 0; i < bCount; i += 1) {
    const bh = (bins[i] / peak) * g.ph;
    c.fillStyle = g.scrub?.idx === i ? scrub : accent;
    c.fillRect(g.x0 + i * step + 1, g.y1 - bh, Math.max(1, step - 2), bh);
  }
  if (Number.isFinite(g.minX) && Number.isFinite(g.maxX)) {
    c.fillStyle = muted;
    c.textAlign = "left";
    c.fillText(fmtNum(g.minX), g.x0, g.y1 + 12);
    c.textAlign = "center";
    c.fillText(fmtNum((g.minX + g.maxX) * 0.5), (g.x0 + g.x1) * 0.5, g.y1 + 12);
    c.textAlign = "right";
    c.fillText(fmtNum(g.maxX), g.x1, g.y1 + 12);
  }
  if (g.scrub) {
    const hx = Math.round(g.x0 + (g.scrub.idx + 0.5) * step) + 0.5;
    c.strokeStyle = scrub;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(hx, g.y0);
    c.lineTo(hx, g.y1);
    c.stroke();
  }
}

/**
 * Hit-test a binned bar chart at `mousePx`.
 * @param {any} h
 */
export function hitTestBins(h) {
  const { mousePx, pw, plotBox, len, minX, maxX, valAt, svgBinsCount } = h;
  if (mousePx === undefined) return { clear: false, scrub: null };
  const bCount = svgBinsCount ?? 24;
  const bi = Math.floor(((mousePx - plotBox.x0) / pw) * bCount);
  if (bi < 0 || bi >= bCount) return { clear: true, scrub: null };
  const spanV = maxX - minX || 1;
  const stepV = spanV / bCount;
  let cnt = 0;
  for (let i = 0; i < len; i += 1) {
    const k = Math.min(
      bCount - 1,
      Math.max(0, Math.floor(((valAt(0, i) - minX) / spanV) * bCount)),
    );
    if (k === bi) cnt += 1;
  }
  const loB = minX + bi * stepV;
  return {
    clear: false,
    scrub: {
      idx: bi,
      dataX: loB,
      dataY: null,
      label: `[${fmtNum(loB)}..${fmtNum(loB + stepV)}]: ${cnt} (${((cnt / len) * 100).toFixed(1)}%)`,
    },
  };
}

const BAR_DRIVER = {
  binsSvg: buildBinsSvg,
  binsCanvas: paintBinsCanvas,
  binsHit: hitTestBins,
};

/**
 * Mount a `<da-vis>` binned bar / histogram visual.
 * @param {unknown} input
 * @param {import("./gov.d.ts").VisOptions} [opts]
 * @returns {import("../davis.d.ts").Visual}
 */
export function bar(input, opts = {}) {
  return mountVis("bins", input, opts, BAR_DRIVER);
}
