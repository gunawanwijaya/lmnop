// @ts-check
import { lmn } from "../../src/dom.js";
import { bisectNearest, fmtNum, fmtTick, niceAxis } from "./vis-store.js";

const TAU = Math.PI * 2;
const SERIES_PALETTE = ["#38bdf8", "#34d399", "#f472b6", "#c084fc", "#fb923c", "#22d3ee"];

/**
 * Compute width-aware horizontal axis ticks inside [loX, hiX].
 * @param {number} loX
 * @param {number} hiX
 * @param {number} pw
 */
function computeXTicks(loX, hiX, pw) {
  if (!Number.isFinite(loX) || !Number.isFinite(hiX)) return { step: 1, ticks: [] };
  const span = hiX - loX;
  if (!(span > 0)) return { step: 1, ticks: [loX] };
  const count = Math.max(2, Math.min(5, Math.floor(pw / 88) + 1));
  const step = span / (count - 1);
  /** @type {number[]} */
  const ticks = [];
  for (let i = 0; i < count; i += 1) ticks.push(loX + i * step);
  return { step, ticks };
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
 * Build non-overlapping scrub tooltips:
 * - area / candle: 3 stacked pills (H, M, L)
 * - multi-series line (2..4): color-coded stacked pills
 * - multi-series line (>4): single grouped tooltip card (top 6 by Y + overflow)
 * - single line / scatter: 1 pill
 * @param {any} g
 * @param {string} accent
 * @param {string} scrubStroke
 */
function layoutScrubOverlay(g, accent, scrubStroke) {
  const s = g.scrub;
  if (!s) return { dots: [], pills: [], card: null };
  /** @type {Array<{ y: number, py: number, text: string, color: string }>} */
  const raw = [];
  const rawDims = g.dims ?? (typeof g.seriesCount === "number" ? g.seriesCount + 1 : 2);
  const seriesCount = g.mode === "line" && rawDims > 2 ? rawDims - 1 : 1;

  if (g.mode === "area") {
    const lo = g.valAt(1, s.idx);
    const hi = g.valAt(2, s.idx);
    const mid = (lo + hi) * 0.5;
    if (Number.isFinite(hi))
      raw.push({ y: hi, py: g.sy(hi), text: `H ${fmtNum(hi)}`, color: scrubStroke });
    if (Number.isFinite(mid))
      raw.push({ y: mid, py: g.sy(mid), text: `M ${fmtNum(mid)}`, color: scrubStroke });
    if (Number.isFinite(lo))
      raw.push({ y: lo, py: g.sy(lo), text: `L ${fmtNum(lo)}`, color: scrubStroke });
  } else if (g.mode === "candle") {
    const lo = g.valAt(1, s.idx);
    const open = g.valAt(2, s.idx);
    const close = g.valAt(4, s.idx);
    const hi = g.valAt(5, s.idx);
    const dirCol = close >= open ? (g.theme?.up ?? "#34d399") : (g.theme?.down ?? "#f87171");
    if (Number.isFinite(hi))
      raw.push({ y: hi, py: g.sy(hi), text: `H ${fmtNum(hi)}`, color: scrubStroke });
    if (Number.isFinite(open))
      raw.push({ y: open, py: g.sy(open), text: `O ${fmtNum(open)}`, color: dirCol });
    if (Number.isFinite(close))
      raw.push({ y: close, py: g.sy(close), text: `C ${fmtNum(close)}`, color: dirCol });
    if (Number.isFinite(lo))
      raw.push({ y: lo, py: g.sy(lo), text: `L ${fmtNum(lo)}`, color: scrubStroke });
  } else if (g.mode === "line" && seriesCount > 1) {
    for (let sIdx = 0; sIdx < seriesCount; sIdx += 1) {
      const y = g.valAt(sIdx + 1, s.idx);
      if (!Number.isFinite(y)) continue;
      const color = sIdx === 0 ? accent : SERIES_PALETTE[sIdx % SERIES_PALETTE.length];
      raw.push({ y, py: g.sy(y), text: `S${sIdx + 1} ${fmtNum(y)}`, color });
    }
  } else if (s.dataY !== null && Number.isFinite(s.dataY)) {
    const text = g.mode === "scatter" ? `${fmtNum(s.dataX)}, ${fmtNum(s.dataY)}` : fmtNum(s.dataY);
    raw.push({ y: s.dataY, py: g.sy(s.dataY), text, color: scrubStroke });
  }

  if (raw.length === 0) return { dots: [], pills: [], card: null };
  raw.sort((a, b) => a.py - b.py);
  const dots = raw.map((it, i) => ({
    y: it.py,
    color: it.color,
    r: raw.length === 1 || (raw.length === 3 && i === 1) ? 3.8 : 2.8,
  }));

  if (g.mode === "line" && raw.length > 4) {
    const maxRows = 6;
    const rows = raw.slice(0, maxRows).map((it) => ({ text: it.text, color: it.color }));
    if (raw.length > maxRows)
      rows.push({ text: `+${raw.length - maxRows} more`, color: scrubStroke });
    return { dots, pills: [], card: { rows } };
  }

  const pillH = 14;
  const gap = 2;
  const minY = g.y0 + pillH * 0.5;
  const maxY = g.y1 - pillH * 0.5;
  const ys = raw.map((it) => Math.max(minY, Math.min(maxY, it.py)));
  for (let i = 1; i < ys.length; i += 1) {
    if (ys[i] - ys[i - 1] < pillH + gap) ys[i] = ys[i - 1] + pillH + gap;
  }
  const over = ys[ys.length - 1] - maxY;
  if (over > 0) {
    for (let i = ys.length - 1; i >= 0; i -= 1) {
      ys[i] = Math.max(minY, ys[i] - over);
      if (i < ys.length - 1 && ys[i + 1] - ys[i] < pillH + gap) {
        ys[i] = Math.max(minY, ys[i + 1] - (pillH + gap));
      }
    }
  }
  return {
    dots,
    pills: raw.map((it, i) => ({ pillY: ys[i], text: it.text, color: it.color })),
    card: null,
  };
}

/** @type {HTMLSpanElement | null} */
let colorProbe = null;

/**
 * Resolve CSS custom property or fallback for theme-aware chart strokes/text.
 * @param {Element | null | undefined} target
 * @param {string} prop
 * @param {string} fallback
 */
export function resolveVisThemeColor(target, prop, fallback) {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") return fallback;
  const cs = getComputedStyle(target ?? document.documentElement);
  const val = cs.getPropertyValue(prop).trim();
  if (!val) return fallback;
  if (!val.includes("light-dark(") && !val.includes("var(")) return val;
  if (!colorProbe && document.body) {
    colorProbe = document.createElement("span");
    colorProbe.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;";
    document.body.append(colorProbe);
  }
  if (!colorProbe) return fallback;
  colorProbe.style.colorScheme = cs.colorScheme;
  colorProbe.style.color = val;
  return getComputedStyle(colorProbe).color || fallback;
}

/**
 * Compute active viewport window, visible slice, and Y axis scale for XY & candle modes.
 * @param {{
 *   mode: string,
 *   len: number,
 *   dims?: number,
 *   minX: number,
 *   maxX: number,
 *   minY: number,
 *   maxY: number,
 *   baseWindowX: number | null,
 *   zoomSpanX: number | null,
 *   followLive: boolean,
 *   pinnedLoX: number,
 *   customDomainX?: readonly [number, number] | null,
 *   customDomainY?: readonly [number, number] | null,
 *   valAt: (c: number, i: number) => number,
 *   xs: () => Float32Array,
 *   originX: () => number,
 * }} p
 */
export function computeXyViewport(p) {
  if (p.mode === "scatter") {
    const xb = p.customDomainX
      ? { lo: p.customDomainX[0], hi: p.customDomainX[1] }
      : niceAxis(p.minX, p.maxX);
    const yb = p.customDomainY
      ? niceAxis(p.customDomainY[0], p.customDomainY[1])
      : niceAxis(p.minY, p.maxY);
    return {
      loX: xb.lo,
      hiX: xb.hi,
      yb,
      visStart: 0,
      visEnd: Math.max(0, p.len - 1),
      windowed: false,
      nextPinnedLoX: p.pinnedLoX,
    };
  }

  const scrollable =
    p.mode === "line" || p.mode === "area" || p.mode === "candle" || p.mode === "spans";
  if (!scrollable || !Number.isFinite(p.minX) || !Number.isFinite(p.maxX)) {
    return {
      loX: p.minX,
      hiX: p.maxX,
      yb: niceAxis(p.minY, p.maxY),
      visStart: 0,
      visEnd: Math.max(0, p.len - 1),
      windowed: false,
      nextPinnedLoX: p.pinnedLoX,
    };
  }

  const fullSpan = Math.max(1e-9, p.maxX - p.minX);
  let loX = p.minX;
  let hiX = p.maxX;
  let windowed = false;
  let nextPinnedLoX = p.pinnedLoX;

  if (p.zoomSpanX !== null && p.zoomSpanX > 0) {
    if (p.baseWindowX !== null && fullSpan <= p.zoomSpanX) {
      loX = p.minX;
      hiX = p.minX + p.zoomSpanX;
      windowed = true;
    } else if (p.zoomSpanX < fullSpan) {
      windowed = true;
      if (p.followLive) {
        hiX = p.maxX;
        loX = p.maxX - p.zoomSpanX;
        nextPinnedLoX = loX;
      } else {
        loX = Math.max(p.minX, Math.min(p.maxX - p.zoomSpanX, p.pinnedLoX));
        hiX = loX + p.zoomSpanX;
        nextPinnedLoX = loX;
      }
    }
  }

  let visStart = 0;
  let visEnd = Math.max(0, p.len - 1);
  let localMinY = p.minY;
  let localMaxY = p.maxY;

  if (windowed && p.len > 0 && (p.mode === "line" || p.mode === "area" || p.mode === "candle")) {
    visStart = Math.max(0, bisectNearest(p.xs(), p.originX(), p.len, loX) - 1);
    visEnd = Math.min(p.len - 1, bisectNearest(p.xs(), p.originX(), p.len, hiX) + 1);
    let wLo = Number.POSITIVE_INFINITY;
    let wHi = Number.NEGATIVE_INFINITY;
    for (let i = visStart; i <= visEnd; i += 1) {
      if (p.mode === "line") {
        const cols = Math.max(2, p.dims ?? 2);
        for (let c = 1; c < cols; c += 1) {
          const y = p.valAt(c, i);
          if (y < wLo) wLo = y;
          if (y > wHi) wHi = y;
        }
      } else if (p.mode === "area") {
        const a = p.valAt(1, i);
        const b = p.valAt(2, i);
        if (Math.min(a, b) < wLo) wLo = Math.min(a, b);
        if (Math.max(a, b) > wHi) wHi = Math.max(a, b);
      } else {
        if (p.valAt(1, i) < wLo) wLo = p.valAt(1, i);
        if (p.valAt(5, i) > wHi) wHi = p.valAt(5, i);
      }
    }
    if (Number.isFinite(wLo) && Number.isFinite(wHi)) {
      localMinY = wLo;
      localMaxY = wHi;
    }
  }

  if (p.mode === "candle" && p.len > 0) {
    let pitchX = p.len > 1 ? Math.abs(p.valAt(0, p.len - 1) - p.valAt(0, p.len - 2)) : 0;
    if (!(pitchX > 0)) pitchX = Math.max(1, (hiX - loX) / 24);
    const padX = pitchX * 0.6;
    if (!windowed) {
      loX -= padX;
      hiX += padX;
    } else if (p.followLive && p.baseWindowX !== null && fullSpan > (p.zoomSpanX ?? fullSpan)) {
      loX += padX;
      hiX += padX;
    } else {
      loX -= padX;
      hiX += padX;
    }
  }

  const finalLoX = p.customDomainX ? p.customDomainX[0] : loX;
  const finalHiX = p.customDomainX ? p.customDomainX[1] : hiX;
  const yb = p.customDomainY
    ? niceAxis(p.customDomainY[0], p.customDomainY[1])
    : niceAxis(localMinY, localMaxY);

  return {
    loX: finalLoX,
    hiX: finalHiX,
    yb,
    visStart,
    visEnd,
    windowed,
    nextPinnedLoX,
  };
}

/** @param {any} g @returns {Element[]} */
export function buildXySvg(g) {
  const th = g.theme ?? {};
  const gridStroke = th.grid ?? "rgba(148,163,184,0.15)";
  const axisFill = th.muted ?? "#94a3b8";
  const accent = th.accent ?? "#38bdf8";
  const ink = th.ink ?? "#f8fafc";
  const bg = th.bg ?? "#090e1a";
  const scrubStroke = th.scrub ?? "#fbbf24";

  /** @type {Element[]} */
  const nodes = [];
  for (const tv of g.yb.ticks) {
    const py = Number(g.sy(tv).toFixed(1));
    nodes.push(
      lmn("line", { x1: g.x0, y1: py, x2: g.x1, y2: py, stroke: gridStroke }),
      lmn(
        "text",
        { x: g.x0 - 5, y: py + 3.5, fill: axisFill, "font-size": 10, "text-anchor": "end" },
        fmtTick(tv, g.yb.step),
      ),
    );
  }
  const xAxisSvg = computeXTicks(g.loX, g.hiX, g.pw);
  for (let i = 0; i < xAxisSvg.ticks.length; i += 1) {
    const xv = xAxisSvg.ticks[i];
    const px = Number(g.sx(xv).toFixed(1));
    const anchor = i === 0 ? "start" : i === xAxisSvg.ticks.length - 1 ? "end" : "middle";
    const lbl = g.formatX ? g.formatX(xv, xAxisSvg.step) : fmtTick(xv, xAxisSvg.step);
    nodes.push(
      lmn("line", {
        x1: px,
        y1: g.y0,
        x2: px,
        y2: g.y1,
        stroke: gridStroke,
        "stroke-opacity": 0.6,
      }),
      lmn(
        "text",
        { x: px, y: g.y1 + 12, fill: axisFill, "font-size": 10, "text-anchor": anchor },
        lbl,
      ),
    );
  }

  if (g.mode === "line" || g.mode === "area") {
    if (g.mode === "area") {
      let areaD = "";
      for (let i = g.visStart; i <= g.visEnd; i += 1) {
        areaD += `${i === g.visStart ? "M" : "L"}${g.sx(g.valAt(0, i)).toFixed(1)},${g.sy(g.valAt(2, i)).toFixed(1)}`;
      }
      for (let i = g.visEnd; i >= g.visStart; i -= 1) {
        areaD += `L${g.sx(g.valAt(0, i)).toFixed(1)},${g.sy(g.valAt(1, i)).toFixed(1)}`;
      }
      nodes.push(lmn("path", { d: `${areaD}Z`, fill: accent, opacity: 0.22 }));
    }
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
      nodes.push(
        lmn("path", {
          d: lineD,
          fill: "none",
          stroke: strokeCol,
          "stroke-width": 1.8,
          "stroke-linejoin": "round",
        }),
      );
    }
  } else if (g.mode === "scatter") {
    let dots = "";
    for (let i = 0; i < g.len; i += 1) {
      const px = g.sx(g.valAt(0, i)).toFixed(1);
      const py = g.sy(g.valAt(1, i)).toFixed(1);
      dots += `M${Number(px) - 2.4},${py}a2.4,2.4 0 1,0 4.8,0a2.4,2.4 0 1,0 -4.8,0`;
    }
    nodes.push(lmn("path", { d: dots, fill: accent, opacity: 0.75 }));
    const { m2x, m2y, cxy, meanX, meanY } = g.ols;
    const r2 = m2x > 0 && m2y > 0 ? (cxy * cxy) / (m2x * m2y) : 0;
    if (r2 >= 0.12) {
      const slope = cxy / m2x;
      const ic = meanY - slope * meanX;
      nodes.push(
        lmn("line", {
          x1: g.sx(g.loX).toFixed(1),
          y1: g.sy(slope * g.loX + ic).toFixed(1),
          x2: g.sx(g.hiX).toFixed(1),
          y2: g.sy(slope * g.hiX + ic).toFixed(1),
          stroke: scrubStroke,
          "stroke-width": 1.6,
          "stroke-dasharray": "5 4",
        }),
      );
    }
  } else if (g.mode === "candle") {
    const { bw } = candleLayout(g);
    for (let i = g.visStart; i <= g.visEnd; i += 1) {
      const cx = g.sx(g.valAt(0, i));
      const q0 = g.valAt(1, i);
      const q1 = g.valAt(2, i);
      const q2 = g.valAt(3, i);
      const q3 = g.valAt(4, i);
      const q4 = g.valAt(5, i);
      const col = q3 >= q1 ? (th.up ?? "#34d399") : (th.down ?? "#f87171");
      const top = g.sy(Math.max(q1, q3));
      const bot = g.sy(Math.min(q1, q3));
      nodes.push(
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
  }

  if (g.scrub) {
    const hxNum = g.sx(g.scrub.dataX);
    const hx = hxNum.toFixed(1);
    if (g.mode === "scatter" && g.scrub.dataY !== null) {
      const hy = g.sy(g.scrub.dataY).toFixed(1);
      nodes.push(
        lmn("line", {
          x1: hx,
          y1: g.y0,
          x2: hx,
          y2: g.y1,
          stroke: scrubStroke,
          "stroke-width": 1,
          "stroke-dasharray": "3 3",
        }),
        lmn("line", {
          x1: g.x0,
          y1: hy,
          x2: g.x1,
          y2: hy,
          stroke: scrubStroke,
          "stroke-width": 1,
          "stroke-dasharray": "3 3",
        }),
        lmn("circle", {
          cx: hx,
          cy: hy,
          r: 4.5,
          fill: "rgba(251,191,36,0.2)",
          stroke: scrubStroke,
          "stroke-width": 1.6,
        }),
      );
    } else {
      nodes.push(
        lmn("line", { x1: hx, y1: g.y0, x2: hx, y2: g.y1, stroke: scrubStroke, "stroke-width": 1 }),
      );
    }
    const ov = layoutScrubOverlay(g, accent, scrubStroke);
    if (g.mode !== "scatter") {
      for (let i = 0; i < ov.dots.length; i += 1) {
        const d = ov.dots[i];
        nodes.push(
          lmn("circle", {
            cx: hx,
            cy: d.y.toFixed(1),
            r: d.r,
            fill: bg,
            stroke: d.color,
            "stroke-width": 1.5,
          }),
        );
      }
    }
    if (ov.card) {
      const rowH = 13;
      const maxLen = ov.card.rows.reduce((m, r) => Math.max(m, r.text.length), 6);
      const cwCard = Math.max(54, maxLen * 6 + 18);
      const chCard = ov.card.rows.length * rowH + 6;
      const cxCard = hxNum + cwCard + 8 <= g.x1 ? hxNum + 6 : Math.max(g.x0, hxNum - cwCard - 6);
      const cyCard = g.y0 + 2;
      nodes.push(
        lmn("rect", {
          x: cxCard.toFixed(1),
          y: cyCard.toFixed(1),
          width: cwCard.toFixed(1),
          height: chCard,
          rx: 4,
          fill: bg,
          "fill-opacity": 0.88,
          stroke: scrubStroke,
          "stroke-width": 1,
        }),
      );
      for (let i = 0; i < ov.card.rows.length; i += 1) {
        const r = ov.card.rows[i];
        const ry = cyCard + 4 + i * rowH;
        nodes.push(
          lmn("circle", {
            cx: (cxCard + 7).toFixed(1),
            cy: (ry + 5.5).toFixed(1),
            r: 2.5,
            fill: r.color,
          }),
          lmn(
            "text",
            {
              x: (cxCard + 13).toFixed(1),
              y: (ry + 9).toFixed(1),
              fill: ink,
              "font-size": 9.5,
              "font-family": "ui-monospace, system-ui, sans-serif",
            },
            r.text,
          ),
        );
      }
    } else {
      for (let i = 0; i < ov.pills.length; i += 1) {
        const p = ov.pills[i];
        const pwPill = Math.max(32, p.text.length * 6.2 + 8);
        const pxPill = hxNum + pwPill + 8 <= g.x1 ? hxNum + 6 : Math.max(g.x0, hxNum - pwPill - 6);
        const pyPill = p.pillY - 7;
        nodes.push(
          lmn("rect", {
            x: pxPill.toFixed(1),
            y: pyPill.toFixed(1),
            width: pwPill.toFixed(1),
            height: 14,
            rx: 3,
            fill: bg,
            "fill-opacity": 0.88,
            stroke: p.color,
            "stroke-width": 1,
          }),
          lmn(
            "text",
            {
              x: (pxPill + pwPill * 0.5).toFixed(1),
              y: (pyPill + 10.2).toFixed(1),
              fill: ink,
              "font-size": 9.5,
              "font-family": "ui-monospace, system-ui, sans-serif",
              "text-anchor": "middle",
            },
            p.text,
          ),
        );
      }
    }
  }

  return nodes;
}

/** @param {CanvasRenderingContext2D} c @param {any} g */
export function paintXyCanvas(c, g) {
  const th = g.theme ?? {};
  const gridStroke = th.grid ?? "rgba(148,163,184,0.14)";
  const axisFill = th.muted ?? "#94a3b8";
  const accent = th.accent ?? "#38bdf8";
  const ink = th.ink ?? "#f8fafc";
  const bg = th.bg ?? "#090e1a";
  const scrubStroke = th.scrub ?? "#fbbf24";

  c.font = "10px ui-monospace, system-ui, sans-serif";
  c.textAlign = "right";
  for (const tv of g.yb.ticks) {
    const py = Math.round(g.sy(tv)) + 0.5;
    c.strokeStyle = gridStroke;
    c.beginPath();
    c.moveTo(g.x0, py);
    c.lineTo(g.x1, py);
    c.stroke();
    c.fillStyle = axisFill;
    c.fillText(fmtTick(tv, g.yb.step), g.x0 - 5, py + 3.5);
  }
  const xAxisCvs = computeXTicks(g.loX, g.hiX, g.pw);
  for (let i = 0; i < xAxisCvs.ticks.length; i += 1) {
    const xv = xAxisCvs.ticks[i];
    const px = Math.round(g.sx(xv)) + 0.5;
    c.strokeStyle = gridStroke;
    c.globalAlpha = 0.6;
    c.beginPath();
    c.moveTo(px, g.y0);
    c.lineTo(px, g.y1);
    c.stroke();
    c.globalAlpha = 1;
    c.fillStyle = axisFill;
    c.textAlign = i === 0 ? "left" : i === xAxisCvs.ticks.length - 1 ? "right" : "center";
    const lbl = g.formatX ? g.formatX(xv, xAxisCvs.step) : fmtTick(xv, xAxisCvs.step);
    c.fillText(lbl, px, g.y1 + 12);
  }

  const visiblePts = Math.max(1, g.visEnd - g.visStart + 1);
  const stride = Math.max(1, Math.floor(visiblePts / (g.pw * 2)));

  c.save();
  c.beginPath();
  c.rect(g.x0, g.y0, g.pw, g.ph);
  c.clip();

  if ((g.mode === "line" || g.mode === "area") && g.len > 0) {
    if (g.mode === "area") {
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
    }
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
  } else if (g.mode === "scatter" && g.len > 0) {
    const sStride = Math.max(1, Math.floor(g.len / 3500));
    c.fillStyle = accent;
    c.globalAlpha = 0.66;
    c.beginPath();
    for (let i = 0; i < g.len; i += sStride) {
      const px = g.sx(g.valAt(0, i));
      const py = g.sy(g.valAt(1, i));
      c.moveTo(px + 2, py);
      c.arc(px, py, 2, 0, TAU);
    }
    c.fill();
    c.globalAlpha = 1;

    const { m2x, m2y, cxy, meanX, meanY } = g.ols;
    const r2 = m2x > 0 && m2y > 0 ? (cxy * cxy) / (m2x * m2y) : 0;
    if (r2 >= 0.12) {
      const slope = cxy / m2x;
      const ic = meanY - slope * meanX;
      c.strokeStyle = scrubStroke;
      c.lineWidth = 1.6;
      c.setLineDash([5, 4]);
      c.beginPath();
      c.moveTo(g.sx(g.loX), g.sy(slope * g.loX + ic));
      c.lineTo(g.sx(g.hiX), g.sy(slope * g.hiX + ic));
      c.stroke();
      c.setLineDash([]);
    }
  } else if (g.mode === "candle" && g.len > 0) {
    const { bw } = candleLayout(g);
    for (let i = g.visStart; i <= g.visEnd; i += stride) {
      const cx = Math.round(g.sx(g.valAt(0, i))) + 0.5;
      const q0 = g.valAt(1, i);
      const q1 = g.valAt(2, i);
      const q2 = g.valAt(3, i);
      const q3 = g.valAt(4, i);
      const q4 = g.valAt(5, i);
      const col = q3 >= q1 ? (th.up ?? "#34d399") : (th.down ?? "#f87171");
      const top = g.sy(Math.max(q1, q3));
      const bot = g.sy(Math.min(q1, q3));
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

  if (g.scrub) {
    const rawHx = g.sx(g.scrub.dataX);
    const hx = Math.round(rawHx) + 0.5;
    if (g.mode === "scatter" && g.scrub.dataY !== null) {
      const hy = Math.round(g.sy(g.scrub.dataY)) + 0.5;
      c.strokeStyle = "rgba(251,191,36,0.65)";
      c.lineWidth = 1;
      c.setLineDash([4, 3]);
      c.beginPath();
      c.moveTo(hx, g.y0);
      c.lineTo(hx, g.y1);
      c.moveTo(g.x0, hy);
      c.lineTo(g.x1, hy);
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = "rgba(251,191,36,0.22)";
      c.strokeStyle = scrubStroke;
      c.lineWidth = 1.7;
      c.beginPath();
      c.arc(hx, hy, 4.8, 0, TAU);
      c.fill();
      c.stroke();
    } else if (hx >= g.x0 && hx <= g.x1) {
      c.strokeStyle = scrubStroke;
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(hx, g.y0);
      c.lineTo(hx, g.y1);
      c.stroke();
    }
    if (hx >= g.x0 && hx <= g.x1) {
      const ov = layoutScrubOverlay(g, accent, scrubStroke);
      if (g.mode !== "scatter") {
        for (let i = 0; i < ov.dots.length; i += 1) {
          const d = ov.dots[i];
          c.fillStyle = bg;
          c.strokeStyle = d.color;
          c.lineWidth = 1.5;
          c.beginPath();
          c.arc(hx, d.y, d.r, 0, TAU);
          c.fill();
          c.stroke();
        }
      }
      c.font = "9.5px ui-monospace, system-ui, sans-serif";
      if (ov.card) {
        const rowH = 13;
        let maxW = 36;
        for (let i = 0; i < ov.card.rows.length; i += 1) {
          maxW = Math.max(maxW, c.measureText(ov.card.rows[i].text).width);
        }
        const cwCard = maxW + 18;
        const chCard = ov.card.rows.length * rowH + 6;
        const cxCard = hx + cwCard + 8 <= g.x1 ? hx + 6 : Math.max(g.x0, hx - cwCard - 6);
        const cyCard = g.y0 + 2;
        c.globalAlpha = 0.88;
        c.fillStyle = bg;
        c.fillRect(cxCard, cyCard, cwCard, chCard);
        c.globalAlpha = 1;
        c.strokeStyle = scrubStroke;
        c.lineWidth = 1;
        c.strokeRect(cxCard, cyCard, cwCard, chCard);
        c.textAlign = "left";
        for (let i = 0; i < ov.card.rows.length; i += 1) {
          const r = ov.card.rows[i];
          const ry = cyCard + 4 + i * rowH;
          c.fillStyle = r.color;
          c.beginPath();
          c.arc(cxCard + 7, ry + 5.5, 2.5, 0, TAU);
          c.fill();
          c.fillStyle = ink;
          c.fillText(r.text, cxCard + 13, ry + 9);
        }
      } else {
        c.textAlign = "center";
        for (let i = 0; i < ov.pills.length; i += 1) {
          const p = ov.pills[i];
          const pwPill = Math.max(32, c.measureText(p.text).width + 8);
          const pxPill = hx + pwPill + 8 <= g.x1 ? hx + 6 : Math.max(g.x0, hx - pwPill - 6);
          const pyPill = Math.round(p.pillY - 7) + 0.5;
          c.globalAlpha = 0.88;
          c.fillStyle = bg;
          c.fillRect(pxPill, pyPill, pwPill, 14);
          c.globalAlpha = 1;
          c.strokeStyle = p.color;
          c.lineWidth = 1;
          c.strokeRect(pxPill, pyPill, pwPill, 14);
          c.fillStyle = ink;
          c.fillText(p.text, pxPill + pwPill * 0.5, pyPill + 10.2);
        }
      }
    }
  }

  c.restore();
}
