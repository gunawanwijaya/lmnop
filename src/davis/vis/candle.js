// @ts-check
import { lmn } from "../../lmn/lmn.js";
import { mountVis } from "./_mount.js";

/**
 * @param {any} g
 * @param {number} i
 * @param {any} th
 */
function candlePoint(g, i, th) {
  const q0 = g.valAt(1, i);
  const q1 = g.valAt(2, i);
  const q2 = g.valAt(3, i);
  const q3 = g.valAt(4, i);
  const q4 = g.valAt(5, i);
  const col = q3 >= q1 ? (th.up ?? "#34d399") : (th.down ?? "#f87171");
  const top = g.sy(Math.max(q1, q3));
  const bot = g.sy(Math.min(q1, q3));
  return { q0, q2, q4, col, top, bot };
}

/**
 * Compute X-coordinate-aligned stock candle pitch & body width (~82% of X-bin pitch).
 * @param {any} g
 */
function candleLayout(g) {
  let pitchX = 0;
  const end = Math.min(g.visEnd, g.visStart + 32);
  for (let i = g.visStart + 1; i <= end; i += 1) {
    const d = g.valAt(0, i) - g.valAt(0, i - 1);
    if (d > 0 && (pitchX === 0 || d < pitchX)) pitchX = d;
  }
  const spanX = Math.max(1e-9, g.hiX - g.loX);
  if (!(pitchX > 0)) {
    const count = Math.max(1, g.visEnd - g.visStart + 1);
    pitchX = spanX / Math.max(1, count);
  }
  const stepPx = (pitchX / spanX) * g.pw;
  const bw = Math.max(2.5, Math.min(28, stepPx * 0.82 - 1));
  return { stepPx, bw };
}

/**
 * Build SVG OHLC/box candlestick elements.
 * @param {any} g
 * @param {any} th
 * @param {string} ink
 * @returns {Element[]}
 */
export function buildCandleSvg(g, th, ink) {
  /** @type {Element[]} */
  const out = [];
  const { bw } = candleLayout(g);
  for (let i = g.visStart; i <= g.visEnd; i += 1) {
    const cx = g.sx(g.valAt(0, i));
    const { q0, q2, q4, col, top, bot } = candlePoint(g, i, th);
    out.push(
      lmn("line", {
        x1: cx.toFixed(1),
        y1: g.sy(q4).toFixed(1),
        x2: cx.toFixed(1),
        y2: g.sy(q0).toFixed(1),
        stroke: col,
      }),
      lmn("rect", {
        x: (cx - bw / 2).toFixed(1),
        y: top.toFixed(1),
        width: bw.toFixed(1),
        height: Math.max(1.5, bot - top).toFixed(1),
        fill: col,
      }),
      lmn("line", {
        x1: (cx - bw / 2).toFixed(1),
        y1: g.sy(q2).toFixed(1),
        x2: (cx + bw / 2).toFixed(1),
        y2: g.sy(q2).toFixed(1),
        stroke: ink,
      }),
    );
  }
  return out;
}

/**
 * Paint Canvas 2D OHLC/box candlesticks.
 * @param {CanvasRenderingContext2D} c
 * @param {any} g
 * @param {any} th
 * @param {string} ink
 * @param {number} stride
 */
export function paintCandleCanvas(c, g, th, ink, stride) {
  const { bw } = candleLayout(g);
  for (let i = g.visStart; i <= g.visEnd; i += stride) {
    const cx = Math.round(g.sx(g.valAt(0, i))) + 0.5;
    const { q0, q2, q4, col, top, bot } = candlePoint(g, i, th);
    c.strokeStyle = col;
    c.beginPath();
    c.moveTo(cx, g.sy(q4));
    c.lineTo(cx, g.sy(q0));
    c.stroke();
    c.fillStyle = col;
    c.fillRect(cx - bw / 2, top, bw, Math.max(1.5, bot - top));
    c.strokeStyle = ink;
    c.beginPath();
    c.moveTo(cx - bw / 2, g.sy(q2));
    c.lineTo(cx + bw / 2, g.sy(q2));
    c.stroke();
  }
}

const CANDLE_DRIVER = {
  candleSvg: buildCandleSvg,
  candleCanvas: paintCandleCanvas,
};

/**
 * Mount a `<da-vis>` OHLC candlestick visual.
 * @param {unknown} input
 * @param {import("./gov.d.ts").VisOptions} [opts]
 * @returns {import("../davis.d.ts").Visual}
 */
export function candle(input, opts = {}) {
  return mountVis("candle", input, opts, CANDLE_DRIVER);
}
