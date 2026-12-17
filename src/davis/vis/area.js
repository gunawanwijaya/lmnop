// @ts-check
import { lmn } from "../../lmn/lmn.js";
import { mountVisMode } from "./_shared.js";
import { buildLineSvg, paintLineCanvas } from "./line.js";

/**
 * Build SVG shaded area polygon + midline stroke.
 * @param {any} g
 * @param {string} accent
 * @returns {Element[]}
 */
export function buildAreaSvg(g, accent) {
  let areaD = "";
  for (let i = g.visStart; i <= g.visEnd; i += 1) {
    areaD += `${i === g.visStart ? "M" : "L"}${g.sx(g.valAt(0, i)).toFixed(1)},${g.sy(g.valAt(2, i)).toFixed(1)}`;
  }
  for (let i = g.visEnd; i >= g.visStart; i -= 1) {
    areaD += `L${g.sx(g.valAt(0, i)).toFixed(1)},${g.sy(g.valAt(1, i)).toFixed(1)}`;
  }
  return [lmn("path", { d: `${areaD}Z`, fill: accent, opacity: 0.22 }), ...buildLineSvg(g, accent)];
}

/**
 * Paint Canvas 2D shaded area polygon + midline stroke.
 * @param {CanvasRenderingContext2D} c
 * @param {any} g
 * @param {string} accent
 * @param {number} stride
 */
export function paintAreaCanvas(c, g, accent, stride) {
  c.fillStyle = accent;
  c.globalAlpha = 0.22;
  c.beginPath();
  let lastVisited = g.visStart;
  for (let i = g.visStart; i <= g.visEnd; i += stride) {
    lastVisited = i;
    const px = g.sx(g.valAt(0, i));
    const py = g.sy(g.valAt(2, i));
    if (i === g.visStart) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  for (let i = lastVisited; i >= g.visStart; i -= stride) {
    c.lineTo(g.sx(g.valAt(0, i)), g.sy(g.valAt(1, i)));
  }
  c.closePath();
  c.fill();
  c.globalAlpha = 1;
  paintLineCanvas(c, g, accent, stride);
}

/**
 * Mount a `<da-vis>` shaded area / band visual.
 * @param {unknown} input
 * @param {import("./gov.d.ts").VisOptions} [opts]
 * @returns {import("../davis.d.ts").Visual}
 */
export function area(input, opts = {}) {
  return mountVisMode("area", input, opts);
}
