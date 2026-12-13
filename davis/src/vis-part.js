// @ts-check
import { lmn } from "../../src/dom.js";
import { fmtNum } from "./vis-store.js";

const TAU = Math.PI * 2;
const PALETTE = ["#38bdf8", "#34d399", "#fbbf24", "#f87171", "#a78bfa", "#fb923c", "#f472b6"];

/** @param {number} v @param {number} lo @param {number} hi */
function gridCellColor(v, lo, hi) {
  if (lo < 0 && hi > 0) {
    if (v < 0) {
      const t = Math.min(1, Math.abs(v) / Math.abs(lo || 1));
      return { fill: "#f87171", alpha: 0.12 + t * 0.82 };
    }
    const t = Math.min(1, v / (hi || 1));
    return { fill: "#38bdf8", alpha: 0.12 + t * 0.82 };
  }
  const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo || 1)));
  return { fill: "#38bdf8", alpha: 0.1 + t * 0.86 };
}

/** @param {number} r0 @param {number} r1 @param {number} a0 @param {number} a1 */
export function arcPath(r0, r1, a0, a1) {
  const f = (/** @type {number} */ v) => Number(v.toFixed(2));
  const delta = Math.min(TAU, Math.max(0, a1 - a0));
  if (delta <= 1e-5 || r1 <= 0) return "";
  if (delta >= TAU - 1e-4) {
    const out = `M0,${f(-r1)}A${f(r1)},${f(r1)} 0 1,1 0,${f(r1)}A${f(r1)},${f(r1)} 0 1,1 0,${f(-r1)}Z`;
    const hole =
      r0 > 0
        ? `M0,${f(-r0)}A${f(r0)},${f(r0)} 0 1,0 0,${f(r0)}A${f(r0)},${f(r0)} 0 1,0 0,${f(-r0)}Z`
        : "";
    return `${out}${hole}`;
  }
  const large = delta > Math.PI ? 1 : 0;
  const x01 = f(r1 * Math.sin(a0));
  const y01 = f(-r1 * Math.cos(a0));
  const x11 = f(r1 * Math.sin(a1));
  const y11 = f(-r1 * Math.cos(a1));
  if (r0 <= 0) return `M${x01},${y01}A${f(r1)},${f(r1)} 0 ${large},1 ${x11},${y11}L0,0Z`;
  const x10 = f(r0 * Math.sin(a1));
  const y10 = f(-r0 * Math.cos(a1));
  const x00 = f(r0 * Math.sin(a0));
  const y00 = f(-r0 * Math.cos(a0));
  return `M${x01},${y01}A${f(r1)},${f(r1)} 0 ${large},1 ${x11},${y11}L${x10},${y10}A${f(r0)},${f(r0)} 0 ${large},0 ${x00},${y00}Z`;
}

/** @param {any} g @returns {Element[]} */
export function buildPartSvg(g) {
  const th = g.theme ?? {};
  const accent = th.accent ?? "#38bdf8";
  const down = th.down ?? "#f87171";
  const scrub = th.scrub ?? "#fbbf24";
  const ink = th.ink ?? "#f8fafc";
  const muted = th.muted ?? "#64748b";
  const grid = th.grid ?? "rgba(148,163,184,0.15)";
  const bg = th.bg ?? "#090e1a";
  /** @type {Element[]} */
  const nodes = [];
  if (g.mode === "pie") {
    let total = 0;
    for (let i = 0; i < g.len; i += 1) total += Math.max(0, g.valAt(0, i));
    const rOut = Math.max(18, Math.min(g.cw, g.ch) * 0.42);
    const rIn = rOut * 0.54;
    let angle = 0;
    for (let i = 0; i < g.len; i += 1) {
      const w = Math.max(0, g.valAt(0, i));
      const span = (w / (total || 1)) * TAU;
      const pad = g.len > 1 ? Math.min(0.015, span * 0.2) : 0;
      const isHit = g.scrub?.idx === i;
      nodes.push(
        lmn("path", {
          d: arcPath(rIn, isHit ? rOut + 4 : rOut, angle + pad, angle + span - pad),
          fill: PALETTE[i % PALETTE.length],
          stroke: isHit ? ink : false,
          "stroke-width": isHit ? 1.5 : false,
          transform: `translate(${(g.cw / 2).toFixed(1)},${(g.ch / 2).toFixed(1)})`,
        }),
      );
      if (g.labels[i] && span > 0.28) {
        const mid = angle + span / 2;
        const rm = (rIn + rOut) * 0.5;
        nodes.push(
          lmn(
            "text",
            {
              x: (g.cw / 2 + rm * Math.sin(mid)).toFixed(1),
              y: (g.ch / 2 - rm * Math.cos(mid) + 3.5).toFixed(1),
              fill: "#f8fafc",
              "font-size": 10,
              "text-anchor": "middle",
            },
            g.labels[i],
          ),
        );
      }
      angle += span;
    }
  } else if (g.mode === "bins") {
    const bCount = 20;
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
  } else if (g.mode === "spans") {
    const lanes = Math.max(1, Math.round(g.maxY - g.minY) + 1);
    const lh = Math.max(4, Math.min(18, g.ph / lanes));
    /** @type {Element | null} */
    let hitNode = null;
    for (let i = 0; i < g.len; i += 1) {
      const st = g.valAt(0, i);
      const dur = Math.max(0, g.valAt(1, i));
      const lane = g.valAt(2, i);
      const err = g.valAt(3, i) >= 2;
      const isHit = g.scrub?.idx === i;
      const rectNode = lmn("rect", {
        x: g.sx(st).toFixed(1),
        y: (g.y0 + (lane - g.minY) * lh).toFixed(1),
        width: Math.max(2, (dur / (g.hiX - g.loX || 1)) * g.pw).toFixed(1),
        height: Math.max(3, lh - 1.5).toFixed(1),
        rx: 2,
        fill: err ? down : accent,
        stroke: isHit ? scrub : bg,
        "stroke-width": isHit ? 1.8 : 1.1,
      });
      if (isHit) hitNode = rectNode;
      else nodes.push(rectNode);
    }
    if (hitNode) nodes.push(hitNode);
  }
  return nodes;
}

/** @param {CanvasRenderingContext2D} c @param {any} g */
export function paintPartCanvas(c, g) {
  const th = g.theme ?? {};
  const accent = th.accent ?? "#38bdf8";
  const down = th.down ?? "#f87171";
  const scrub = th.scrub ?? "#fbbf24";
  const ink = th.ink ?? "#f8fafc";
  const muted = th.muted ?? "#64748b";
  const grid = th.grid ?? "rgba(148,163,184,0.15)";
  const bg = th.bg ?? "#090e1a";
  if (g.mode === "grid" && g.grid.rows > 0 && g.grid.cols > 0) {
    const { rows, cols, data, origin } = g.grid;
    const cwCell = g.pw / cols;
    const chCell = g.ph / rows;
    const activeRow = g.scrub?.row;
    const activeCol = g.scrub?.col;

    c.font = "9px ui-monospace, system-ui, sans-serif";
    const rStride = Math.max(1, Math.ceil(rows / 8));
    const cStride = Math.max(1, Math.ceil(cols / 10));
    c.textAlign = "right";
    for (let r = 0; r < rows; r += rStride) {
      c.fillStyle = activeRow === r ? scrub : muted;
      c.fillText(`r${r}`, g.x0 - 5, g.y0 + (r + 0.65) * chCell);
    }
    c.textAlign = "center";
    for (let col = 0; col < cols; col += cStride) {
      c.fillStyle = activeCol === col ? scrub : muted;
      c.fillText(`c${col}`, g.x0 + (col + 0.5) * cwCell, g.y1 + 12);
    }

    for (let r = 0; r < rows; r += 1) {
      for (let col = 0; col < cols; col += 1) {
        const v = origin + data[r * cols + col];
        const style = gridCellColor(v, g.minY, g.maxY);
        const inCrosshair = activeRow === r || activeCol === col;
        const dimmed = activeRow !== undefined && !inCrosshair;
        c.fillStyle = style.fill;
        c.globalAlpha = dimmed
          ? style.alpha * 0.42
          : Math.min(1, style.alpha + (inCrosshair ? 0.14 : 0));
        c.fillRect(
          g.x0 + col * cwCell + 0.5,
          g.y0 + r * chCell + 0.5,
          Math.max(1, cwCell - 1.2),
          Math.max(1, chCell - 1.2),
        );
      }
    }
    c.globalAlpha = 1;

    if (activeRow !== undefined && activeCol !== undefined) {
      const rx = g.x0 + activeCol * cwCell;
      const ry = g.y0 + activeRow * chCell;
      c.strokeStyle = "rgba(251,191,36,0.28)";
      c.lineWidth = 1;
      c.strokeRect(g.x0, ry, g.pw, chCell);
      c.strokeRect(rx, g.y0, cwCell, g.ph);
      c.strokeStyle = scrub;
      c.lineWidth = 2;
      c.strokeRect(rx - 0.5, ry - 0.5, cwCell + 1, chCell + 1);

      const valStr = fmtNum(origin + data[activeRow * cols + activeCol]);
      c.font = "bold 10px ui-monospace, system-ui, sans-serif";
      const pillW = Math.max(36, c.measureText(valStr).width + 10);
      const pillX = rx + cwCell + pillW + 6 <= g.x1 ? rx + cwCell + 4 : rx - pillW - 4;
      const pillY = Math.max(g.y0, Math.min(g.y1 - 16, ry + chCell * 0.5 - 8));
      c.fillStyle = bg;
      c.fillRect(pillX, pillY, pillW, 16);
      c.strokeStyle = scrub;
      c.lineWidth = 1;
      c.strokeRect(pillX, pillY, pillW, 16);
      c.fillStyle = ink;
      c.textAlign = "center";
      c.fillText(valStr, pillX + pillW / 2, pillY + 11.5);
    }
    return;
  }

  if (g.mode === "pie" && g.len > 0) {
    let total = 0;
    for (let i = 0; i < g.len; i += 1) total += Math.max(0, g.valAt(0, i));
    const rOut = Math.max(18, Math.min(g.cw, g.ch) * 0.42);
    const rIn = rOut * 0.54;
    let angle = 0;
    c.save();
    c.translate(g.cw / 2, g.ch / 2);
    for (let i = 0; i < g.len; i += 1) {
      const span = (Math.max(0, g.valAt(0, i)) / (total || 1)) * TAU;
      const pad = g.len > 1 ? Math.min(0.015, span * 0.2) : 0;
      const isHit = g.scrub?.idx === i;
      const p2d = new Path2D(
        arcPath(rIn, isHit ? rOut + 4 : rOut, angle + pad, angle + span - pad),
      );
      c.fillStyle = PALETTE[i % PALETTE.length];
      c.fill(p2d);
      if (isHit) {
        c.strokeStyle = ink;
        c.lineWidth = 1.5;
        c.stroke(p2d);
      }
      angle += span;
    }
    c.restore();
    return;
  }

  if (g.mode === "bins" && g.len > 0) {
    const bCount = 24;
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
    return;
  }

  if (g.mode === "spans" && g.len > 0) {
    const lanes = Math.max(1, Math.round(g.maxY - g.minY) + 1);
    const lh = Math.max(3, Math.min(18, g.ph / lanes));
    c.save();
    c.beginPath();
    c.rect(g.x0, g.y0, g.pw, g.ph);
    c.clip();
    for (let i = 0; i < g.len; i += 1) {
      const st = g.valAt(0, i);
      const dur = Math.max(0, g.valAt(1, i));
      if (st + dur < g.loX || st > g.hiX) continue;
      const px = g.sx(st);
      const w = Math.max(2, (dur / (g.hiX - g.loX || 1)) * g.pw);
      const py = g.y0 + (g.valAt(2, i) - g.minY) * lh;
      const hBar = Math.max(3, lh - 1.5);
      c.fillStyle = g.valAt(3, i) >= 2 ? down : accent;
      c.fillRect(px, py, w, hBar);
      c.strokeStyle = bg;
      c.lineWidth = 1.1;
      c.strokeRect(px, py, w, hBar);
    }
    if (g.scrub) {
      const i = g.scrub.idx;
      const px = g.sx(g.valAt(0, i));
      const w = Math.max(2, (Math.max(0, g.valAt(1, i)) / (g.hiX - g.loX || 1)) * g.pw);
      const py = g.y0 + (g.valAt(2, i) - g.minY) * lh;
      c.strokeStyle = scrub;
      c.lineWidth = 1.8;
      c.strokeRect(px, py, w, Math.max(3, lh - 1.5));
    }
    c.restore();
  }
}

/**
 * Hit-test partition / span / grid targets; returns `null` when mode is Cartesian XY/candle.
 * @param {any} h
 */
export function hitTestPart(h) {
  const {
    mode,
    mousePx,
    mousePy,
    pw,
    ph,
    plotBox,
    cw,
    ch,
    len,
    labels,
    minX,
    maxX,
    minY,
    maxY,
    grid,
    valAt,
    svgBinsCount,
  } = h;

  if (mode === "grid") {
    if (mousePx === undefined || mousePy === undefined || grid.rows === 0 || grid.cols === 0) {
      return { clear: false, scrub: null };
    }
    const col = Math.floor(((mousePx - plotBox.x0) / pw) * grid.cols);
    const row = Math.floor(((mousePy - plotBox.y0) / ph) * grid.rows);
    if (col < 0 || col >= grid.cols || row < 0 || row >= grid.rows) {
      return { clear: true, scrub: null };
    }
    const idx = row * grid.cols + col;
    return {
      clear: false,
      scrub: {
        idx,
        row,
        col,
        dataX: col,
        dataY: null,
        label: `[r${row}, c${col}] = ${fmtNum(grid.origin + grid.data[idx])}`,
      },
    };
  }

  if (mode === "pie") {
    if (mousePx === undefined || mousePy === undefined) return { clear: false, scrub: null };
    const dxp = mousePx - cw / 2;
    const dyp = mousePy - ch / 2;
    const dist = Math.hypot(dxp, dyp);
    const rOut = Math.max(18, Math.min(cw, ch) * 0.42);
    if (dist > rOut + 8 || dist < rOut * 0.35) return { clear: true, scrub: null };
    let theta = Math.atan2(dxp, -dyp);
    if (theta < 0) theta += TAU;
    let total = 0;
    for (let i = 0; i < len; i += 1) total += Math.max(0, valAt(0, i));
    let acc = 0;
    let hit = len - 1;
    for (let i = 0; i < len; i += 1) {
      const span = (Math.max(0, valAt(0, i)) / (total || 1)) * TAU;
      if (theta >= acc && theta <= acc + span) {
        hit = i;
        break;
      }
      acc += span;
    }
    const w = Math.max(0, valAt(0, hit));
    const pct = ((w / (total || 1)) * 100).toFixed(1);
    const name = labels[hit] ?? `slice#${hit}`;
    return {
      clear: false,
      scrub: { idx: hit, dataX: hit, dataY: null, label: `${name}=${fmtNum(w)} (${pct}%)` },
    };
  }

  if (mode === "bins") {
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

  if (mode === "spans") {
    const lanes = Math.max(1, Math.round(maxY - minY) + 1);
    const lh = Math.max(3, Math.min(18, ph / lanes));
    const targetLane =
      mousePy !== undefined ? Math.floor((mousePy - plotBox.y0) / lh) + minY : null;
    let bestDist = Number.POSITIVE_INFINITY;
    let idx = 0;
    for (let i = 0; i < len; i += 1) {
      const st = valAt(0, i);
      const end = st + Math.max(0, valAt(1, i));
      const lane = valAt(2, i);
      const lanePenalty = targetLane !== null && Math.round(lane) !== targetLane ? 1e6 : 0;
      const xDist =
        h.targetDataX >= st && h.targetDataX <= end
          ? 0
          : Math.min(Math.abs(h.targetDataX - st), Math.abs(h.targetDataX - end));
      const score = lanePenalty + xDist;
      if (score < bestDist) {
        bestDist = score;
        idx = i;
      }
    }
    const dx = valAt(0, idx);
    return {
      clear: false,
      scrub: {
        idx,
        dataX: dx,
        dataY: null,
        label: `x=${fmtNum(dx)} dur=${fmtNum(valAt(1, idx))} lane=${fmtNum(valAt(2, idx))}`,
      },
    };
  }

  return null;
}
