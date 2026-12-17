// @ts-check
import { lmn } from "../../lmn/lmn.js";
import { mountVisMode } from "./_shared.js";

export const SERIES_PALETTE = ["#38bdf8", "#34d399", "#f472b6", "#c084fc", "#fb923c", "#22d3ee"];

/**
 * Build SVG `<path>` strokes for 1..N line series (or midline of an area band).
 * @param {any} g
 * @param {string} accent
 * @returns {Element[]}
 */
export function buildLineSvg(g, accent) {
  /** @type {Element[]} */
  const out = [];
  const seriesCount = g.mode === "line" && (g.dims ?? 2) > 2 ? g.dims - 1 : 1;
  for (let sIdx = 0; sIdx < seriesCount; sIdx += 1) {
    const colIdx = sIdx + 1;
    const strokeCol = sIdx === 0 ? accent : SERIES_PALETTE[sIdx % SERIES_PALETTE.length];
    let lineD = "";
    let penDown = false;
    for (let i = g.visStart; i <= g.visEnd; i += 1) {
      const xv = g.valAt(0, i);
      const yv = g.mode === "area" ? (g.valAt(1, i) + g.valAt(2, i)) * 0.5 : g.valAt(colIdx, i);
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) {
        penDown = false;
        continue;
      }
      lineD += `${penDown ? "L" : "M"}${g.sx(xv).toFixed(1)},${g.sy(yv).toFixed(1)}`;
      penDown = true;
    }
    out.push(
      lmn("path", {
        d: lineD,
        fill: "none",
        stroke: strokeCol,
        "stroke-width": 1.8,
        "stroke-linejoin": "round",
      }),
    );
  }
  return out;
}

/**
 * Paint Canvas 2D polyline strokes for 1..N line series (or midline of an area band).
 * @param {CanvasRenderingContext2D} c
 * @param {any} g
 * @param {string} accent
 * @param {number} stride
 */
export function paintLineCanvas(c, g, accent, stride) {
  const seriesCount = g.mode === "line" && (g.dims ?? 2) > 2 ? g.dims - 1 : 1;
  for (let sIdx = 0; sIdx < seriesCount; sIdx += 1) {
    const colIdx = sIdx + 1;
    c.strokeStyle = sIdx === 0 ? accent : SERIES_PALETTE[sIdx % SERIES_PALETTE.length];
    c.lineWidth = 1.65;
    c.beginPath();
    let penDown = false;
    for (let i = g.visStart; i <= g.visEnd; i += stride) {
      const xv = g.valAt(0, i);
      const yv = g.mode === "area" ? (g.valAt(1, i) + g.valAt(2, i)) * 0.5 : g.valAt(colIdx, i);
      if (!Number.isFinite(xv) || !Number.isFinite(yv)) {
        penDown = false;
        continue;
      }
      const px = g.sx(xv);
      const py = g.sy(yv);
      if (!penDown) c.moveTo(px, py);
      else c.lineTo(px, py);
      penDown = true;
    }
    c.stroke();
  }
}

/**
 * Mount a `<da-vis>` XY line visual.
 * @param {unknown} input
 * @param {import("./gov.d.ts").VisOptions} [opts]
 * @returns {import("../davis.d.ts").Visual}
 */
export function line(input, opts = {}) {
  return mountVisMode("line", input, opts);
}
