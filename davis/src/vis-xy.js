// @ts-check
import { lmn } from "../../src/dom.js";
import { bisectNearest, fmtTick, niceAxis } from "./vis-store.js";

const TAU = Math.PI * 2;
const SERIES_PALETTE = ["#38bdf8", "#34d399", "#f472b6", "#c084fc", "#fb923c", "#22d3ee"];

/**
 * Resolve CSS custom property or fallback for theme-aware chart strokes/text.
 * @param {Element | null | undefined} target
 * @param {string} prop
 * @param {string} fallback
 */
export function resolveVisThemeColor(target, prop, fallback) {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") {
    return fallback;
  }
  const el = target ?? document.documentElement;
  if (!el) return fallback;
  const val = getComputedStyle(el).getPropertyValue(prop).trim();
  return val || fallback;
}

/**
 * Compute active viewport window, visible slice, and Y axis scale for XY & candle modes.
 * @param {{
 *   mode: string,
 *   len: number,
 *   minX: number,
 *   maxX: number,
 *   minY: number,
 *   maxY: number,
 *   baseWindowX: number | null,
 *   zoomSpanX: number | null,
 *   followLive: boolean,
 *   pinnedLoX: number,
 *   valAt: (c: number, i: number) => number,
 *   xs: () => Float32Array,
 *   originX: () => number,
 * }} p
 */
export function computeXyViewport(p) {
  if (p.mode === "scatter") {
    const xb = niceAxis(p.minX, p.maxX);
    const yb = niceAxis(p.minY, p.maxY);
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
        const y = p.valAt(1, i);
        if (y < wLo) wLo = y;
        if (y > wHi) wHi = y;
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

  return {
    loX,
    hiX,
    yb: niceAxis(localMinY, localMaxY),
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
    nodes.push(lmn("path", { d: dots, fill: "#38bdf8", opacity: 0.75 }));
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
    const count = Math.max(1, g.visEnd - g.visStart + 1);
    const step = g.pw / count;
    const bw = Math.max(2, Math.min(16, step * 0.64));
    for (let i = g.visStart; i <= g.visEnd; i += 1) {
      const cx = g.x0 + (i - g.visStart + 0.5) * step;
      const q0 = g.valAt(1, i);
      const q1 = g.valAt(2, i);
      const q2 = g.valAt(3, i);
      const q3 = g.valAt(4, i);
      const q4 = g.valAt(5, i);
      const col = q3 >= q1 ? "#34d399" : "#f87171";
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
    const count = Math.max(1, g.visEnd - g.visStart + 1);
    const hxNum =
      g.mode === "candle"
        ? g.x0 + (g.scrub.idx - g.visStart + 0.5) * (g.pw / count)
        : g.sx(g.scrub.dataX);
    const hx = hxNum.toFixed(1);
    if (g.mode === "scatter" && g.scrub.dataY !== null) {
      const hy = g.sy(g.scrub.dataY).toFixed(1);
      nodes.push(
        lmn("line", {
          x1: hx,
          y1: g.y0,
          x2: hx,
          y2: g.y1,
          stroke: "#fbbf24",
          "stroke-width": 1,
          "stroke-dasharray": "3 3",
        }),
        lmn("line", {
          x1: g.x0,
          y1: hy,
          x2: g.x1,
          y2: hy,
          stroke: "#fbbf24",
          "stroke-width": 1,
          "stroke-dasharray": "3 3",
        }),
        lmn("circle", {
          cx: hx,
          cy: hy,
          r: 4.5,
          fill: "rgba(251,191,36,0.2)",
          stroke: "#fbbf24",
          "stroke-width": 1.6,
        }),
      );
    } else {
      nodes.push(
        lmn("line", { x1: hx, y1: g.y0, x2: hx, y2: g.y1, stroke: "#fbbf24", "stroke-width": 1 }),
      );
      if (g.scrub.dataY !== null && Number.isFinite(g.scrub.dataY)) {
        nodes.push(
          lmn("circle", {
            cx: hx,
            cy: g.sy(g.scrub.dataY).toFixed(1),
            r: 4,
            fill: "none",
            stroke: "#fbbf24",
            "stroke-width": 1.5,
          }),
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
    c.fillStyle = "#38bdf8";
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
    const count = Math.max(1, g.visEnd - g.visStart + 1);
    const step = g.pw / count;
    const bw = Math.max(2, Math.min(16, step * 0.64));
    for (let i = g.visStart; i <= g.visEnd; i += stride) {
      const cx = Math.round(g.x0 + (i - g.visStart + 0.5) * step) + 0.5;
      const q0 = g.valAt(1, i);
      const q1 = g.valAt(2, i);
      const q2 = g.valAt(3, i);
      const q3 = g.valAt(4, i);
      const q4 = g.valAt(5, i);
      const col = q3 >= q1 ? "#34d399" : "#f87171";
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
    const count = Math.max(1, g.visEnd - g.visStart + 1);
    const rawHx =
      g.mode === "candle"
        ? g.x0 + (g.scrub.idx - g.visStart + 0.5) * (g.pw / count)
        : g.sx(g.scrub.dataX);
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
      c.strokeStyle = "#fbbf24";
      c.lineWidth = 1.7;
      c.beginPath();
      c.arc(hx, hy, 4.8, 0, TAU);
      c.fill();
      c.stroke();
    } else if (hx >= g.x0 && hx <= g.x1) {
      c.strokeStyle = "#fbbf24";
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(hx, g.y0);
      c.lineTo(hx, g.y1);
      c.stroke();
      if (g.scrub.dataY !== null && Number.isFinite(g.scrub.dataY)) {
        c.lineWidth = 1.6;
        c.beginPath();
        c.arc(hx, g.sy(g.scrub.dataY), 4.2, 0, TAU);
        c.stroke();
      }
    }
  }

  c.restore();
}
