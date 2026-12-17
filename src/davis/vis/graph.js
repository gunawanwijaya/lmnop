// @ts-check
import { lmn } from "../../lmn/lmn.js";
import { resize } from "../../lmn/resize.js";
import { template } from "../../lmn/template.js";
import { mutate } from "../../op/scheduler.js";
import { topology } from "../da/topology.js";
import { ensureDavisCss, VIS_EVT } from "./_shared.js";

const INTERACTIVE_SEL = "button, a, input, select, textarea, [data-no-pan]";
const TEXT_INPUT_SEL = "input, select, textarea";
const SLOP_PX = 4;
let markerSeq = 0;

/** @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} WorldRect */
/** @typedef {{ bg: string, surface: string, edge: string, ink: string, accent: string }} CanvasTheme */
/** @typedef {{ layout: import("../da/topology.d.ts").TopologyLayout, dir: "LR" | "TB", width: number, height: number, tx: number, ty: number, scale: number, dpr: number, view: WorldRect, theme: CanvasTheme, focusTarget: string | null, activeId: string | null, selectedId: string | null }} LodDrawState */

/** @param {readonly (readonly [number, number])[]} pts @param {"LR" | "TB"} dir */
function smoothEdgePath(pts, dir) {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]}`;
  if (pts.length === 2) {
    const [a, b] = pts;
    const dx = (b[0] - a[0]) * 0.5;
    const dy = (b[1] - a[1]) * 0.5;
    return dir === "LR"
      ? `M${a[0]},${a[1]} C${a[0] + dx},${a[1]} ${b[0] - dx},${b[1]} ${b[0]},${b[1]}`
      : `M${a[0]},${a[1]} C${a[0]},${a[1] + dy} ${b[0]},${b[1] - dy} ${b[0]},${b[1]}`;
  }
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    d += ` Q${p0[0]},${p0[1]} ${(p0[0] + p1[0]) * 0.5},${(p0[1] + p1[1]) * 0.5}`;
  }
  const last = pts[pts.length - 1];
  return `${d} T${last[0]},${last[1]}`;
}

/** @param {readonly (readonly [number, number])[]} pts */
function edgeLabelPos(pts) {
  const mid = pts.length >> 1;
  if (pts.length % 2 === 1) return pts[mid];
  const a = pts[mid - 1];
  const b = pts[mid];
  return /** @type {const} */ ([(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5]);
}

/**
 * Visible world-space bounds plus screen-space overscan.
 * @param {number} width @param {number} height @param {number} tx @param {number} ty
 * @param {number} scale @param {number} marginPx
 * @returns {WorldRect}
 */
function viewportWorldBounds(width, height, tx, ty, scale, marginPx) {
  const m = marginPx / scale;
  return {
    minX: -tx / scale - m,
    minY: -ty / scale - m,
    maxX: (width - tx) / scale + m,
    maxY: (height - ty) / scale + m,
  };
}

/** @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {WorldRect} view */
function rectInView(x0, y0, x1, y1, view) {
  return x1 >= view.minX && x0 <= view.maxX && y1 >= view.minY && y0 <= view.maxY;
}

/** @param {readonly (readonly [number, number])[]} pts @param {WorldRect} view */
function edgeInView(pts, view) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const [px, py] = pts[i];
    if (px < x0) x0 = px;
    if (py < y0) y0 = py;
    if (px > x1) x1 = px;
    if (py > y1) y1 = py;
  }
  return rectInView(x0, y0, x1, y1, view);
}

/** @param {Element} root @returns {CanvasTheme} */
function readCanvasTheme(root) {
  const cs = getComputedStyle(root);
  /** @param {string} name @param {string} fallback */
  const tok = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    bg: tok("--davis-bg", "#0b0f17"),
    surface: tok("--davis-surface", "#1e293b"),
    edge: tok("--davis-edge", "#64748b"),
    ink: tok("--davis-ink", "#cbd5e1"),
    accent: tok("--davis-accent", "#38bdf8"),
  };
}

/** @param {CanvasRenderingContext2D} ctx @param {readonly (readonly [number, number])[]} pts @param {"LR" | "TB"} dir */
function traceCanvasEdge(ctx, pts, dir) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 2) {
    const [a, b] = pts;
    const dx = (b[0] - a[0]) * 0.5;
    const dy = (b[1] - a[1]) * 0.5;
    if (dir === "LR") ctx.bezierCurveTo(a[0] + dx, a[1], b[0] - dx, b[1], b[0], b[1]);
    else ctx.bezierCurveTo(a[0], a[1] + dy, b[0], b[1] - dy, b[0], b[1]);
    return;
  }
  for (let i = 1; i < pts.length - 1; i += 1) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    ctx.quadraticCurveTo(p0[0], p0[1], (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last[0], last[1]);
}

/** @param {CanvasRenderingContext2D} ctx @param {readonly (readonly [number, number])[]} pts @param {number} size */
function drawCanvasArrow(ctx, pts, size) {
  const prev = pts[pts.length - 2];
  const last = pts[pts.length - 1];
  const ang = Math.atan2(last[1] - prev[1], last[0] - prev[0]);
  ctx.beginPath();
  ctx.moveTo(last[0], last[1]);
  ctx.lineTo(last[0] - size * Math.cos(ang - 0.45), last[1] - size * Math.sin(ang - 0.45));
  ctx.lineTo(last[0] - size * Math.cos(ang + 0.45), last[1] - size * Math.sin(ang + 0.45));
  ctx.closePath();
  ctx.fill();
}

/** @param {CanvasRenderingContext2D} ctx @param {LodDrawState} state */
function drawLodCanvas(ctx, state) {
  const { layout, dir, width, height, tx, ty, scale, dpr, view, theme, focusTarget } = state;
  const strokeScale = Math.min(1 / Math.max(scale, 0.25), 2);
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.translate(tx, ty);
  ctx.scale(scale, scale);

  ctx.strokeStyle = theme.edge;
  ctx.fillStyle = theme.edge;
  ctx.lineWidth = 1.5 * strokeScale;
  for (let i = 0; i < layout.edges.length; i += 1) {
    const e = layout.edges[i];
    if (e.points.length < 2 || !edgeInView(e.points, view)) continue;
    const match = !focusTarget || e.from === focusTarget || e.to === focusTarget;
    ctx.globalAlpha = match ? 1 : 0.2;
    ctx.setLineDash(e.backEdge ? [4, 3] : []);
    traceCanvasEdge(ctx, e.points, dir);
    ctx.stroke();
    if (scale >= 0.2) {
      ctx.setLineDash([]);
      drawCanvasArrow(ctx, e.points, 7 * strokeScale);
    }
  }

  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let culled = 0;
  for (let i = 0; i < layout.nodes.length; i += 1) {
    const n = layout.nodes[i];
    if (!rectInView(n.x, n.y, n.x + n.width, n.y + n.height, view)) {
      culled += 1;
      continue;
    }
    const isFocus = n.id === state.activeId || n.id === state.selectedId;
    ctx.fillStyle = theme.surface;
    ctx.fillRect(n.x, n.y, n.width, n.height);
    ctx.strokeStyle = isFocus ? theme.accent : theme.edge;
    ctx.lineWidth = (isFocus ? 2 : 1) * strokeScale;
    ctx.strokeRect(n.x, n.y, n.width, n.height);
    if (n.height * scale >= 12) {
      ctx.fillStyle = theme.ink;
      const maxW = Math.max(1, n.width - 12);
      ctx.fillText(n.label ?? n.id, n.x + n.width * 0.5, n.y + n.height * 0.5, maxW);
    }
  }
  ctx.restore();
  return culled;
}

/**
 * Pick the nearest node strictly in the pressed cardinal direction from `current`.
 * @param {readonly import("../da/topology.d.ts").PositionedNode[]} nodes
 * @param {import("../da/topology.d.ts").PositionedNode} current
 * @param {string} key
 */
function pickSpatialNode(nodes, current, key) {
  const cx = current.x + current.width * 0.5;
  const cy = current.y + current.height * 0.5;
  /** @type {import("../da/topology.d.ts").PositionedNode | null} */
  let best = null;
  let bestScore = Infinity;
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (n.id === current.id) continue;
    const dx = n.x + n.width * 0.5 - cx;
    const dy = n.y + n.height * 0.5 - cy;
    const primary =
      key === "ArrowRight" ? dx : key === "ArrowLeft" ? -dx : key === "ArrowDown" ? dy : -dy;
    if (primary <= 1) continue;
    const perp = key === "ArrowRight" || key === "ArrowLeft" ? Math.abs(dy) : Math.abs(dx);
    const score = primary + perp * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return best;
}

/** @param {import("./graph.d.ts").GraphInput} input @param {import("./graph.d.ts").GraphOptions} opts */
function resolveLayout(input, opts) {
  if (input && typeof input === "object" && "hitGrid" in input && "bounds" in input) {
    return /** @type {import("../da/topology.d.ts").TopologyLayout} */ (input);
  }
  return topology(input, opts);
}

/**
 * Create a hybrid SVG/Canvas + `lmn/template` pooled-DOM graph with the 5-rule event-arbitration guard.
 * @param {import("./graph.d.ts").GraphInput} input
 * @param {import("./graph.d.ts").GraphOptions} [opts]
 * @returns {import("./graph.d.ts").VisGraphElement}
 */
export function graph(input, opts = {}) {
  const doc = globalThis.document;
  if (!doc) throw new Error("vis.graph(): requires a browser Document");
  ensureDavisCss(doc);

  const ctrl = new AbortController();
  const sig = opts.signal ? AbortSignal.any([ctrl.signal, opts.signal]) : ctrl.signal;
  const lodScale = typeof opts.lodScale === "number" ? opts.lodScale : 0.35;
  const maxDomNodes = typeof opts.maxDomNodes === "number" ? opts.maxDomNodes : 300;
  const minScale = typeof opts.minScale === "number" ? opts.minScale : 0.1;
  const maxScale = typeof opts.maxScale === "number" ? opts.maxScale : 4;
  const cullMargin =
    typeof opts.cullMargin === "number" && opts.cullMargin >= 0 ? opts.cullMargin : 64;

  const markerId = `davis-arr-${++markerSeq}`;
  const activeElId = `${markerId}-act`;
  const arrowPoly = /** @type {Element} */ (
    lmn("path", { d: "M0,1 L7,4 L0,7 Z", "data-davis": "edge-arrow" })
  );
  const marker = /** @type {Element} */ (
    lmn(
      "marker",
      {
        id: markerId,
        viewBox: "0 0 8 8",
        refX: 7,
        refY: 4,
        markerWidth: 6,
        markerHeight: 6,
        orient: "auto",
      },
      [arrowPoly],
    )
  );
  const edgeGroup = /** @type {SVGElement} */ (lmn("g"));
  const edgeSvg = /** @type {SVGSVGElement} */ (
    lmn("svg", { "data-davis": "layer edges" }, [
      /** @type {Element} */ (lmn("defs", {}, [marker])),
      edgeGroup,
    ])
  );
  const lodCanvas = /** @type {HTMLCanvasElement} */ (
    lmn("canvas", { "data-davis": "layer lod", hidden: true })
  );
  const nodeLayer = /** @type {HTMLElement} */ (lmn("div", { "data-davis": "layer nodes" }));
  const liveEl = /** @type {HTMLElement} */ (
    lmn("div", {
      "data-davis": "sr-only",
      role: "status",
      "aria-live": "polite",
      "aria-atomic": "true",
    })
  );
  const root = /** @type {import("./graph.d.ts").VisGraphElement} */ (
    lmn(
      "div",
      {
        "data-davis": "chart graph",
        "data-lod": "dom",
        role: "region",
        "aria-roledescription": "interactive graph",
        "aria-label": opts.ariaLabel ?? "Graph",
        tabindex: 0,
      },
      [edgeSvg, lodCanvas, nodeLayer, liveEl],
    )
  );

  const pool = template(
    opts.nodeTemplate ?? (() => /** @type {HTMLElement} */ (lmn("div", { "data-davis": "node" }))),
    { maxIdle: Math.min(maxDomNodes, 256) },
  );

  let layout = resolveLayout(input, opts);
  let width = 640;
  let height = 360;
  let tx = 0;
  let ty = 0;
  let scale = 1;
  /** @type {"dom" | "canvas"} */
  let lodMode = "dom";
  let lastCulled = 0;
  /** @type {string | null} */
  let hoveredId = null;
  /** @type {string | null} */
  let activeId = null;
  /** @type {string | null} */
  let selectedId = null;
  let dirty = false;
  let disposed = false;

  const layoutDir = () => layout.direction ?? (opts.direction === "TB" ? "TB" : "LR");
  const focusTarget = () => hoveredId ?? activeId ?? selectedId;

  /** @param {string} id */
  const describeNode = (id) => {
    const n = layout.nodes.find((item) => item.id === id);
    if (!n) return "";
    let incoming = 0;
    let outgoing = 0;
    for (let i = 0; i < layout.edges.length; i += 1) {
      const e = layout.edges[i];
      if (e.from === id) outgoing += 1;
      if (e.to === id) incoming += 1;
    }
    return `${n.label ?? n.id}, ${incoming} in, ${outgoing} out`;
  };

  /** @param {HTMLElement} el @param {string} id @param {string} label */
  const syncNodeState = (el, id, label) => {
    const isActive = id === activeId;
    const isSelected = id === selectedId;
    lmn(el, {
      ...(isActive ? { id: activeElId } : el.id === activeElId ? { id: null } : {}),
      "data-active": isActive ? "true" : null,
      "data-selected": isSelected ? "true" : null,
      role: "button",
      "aria-label": label,
      "aria-pressed": isSelected ? "true" : "false",
      tabindex: -1,
    });
    return isActive;
  };

  const applyFocusHighlight = () => {
    const target = focusTarget();
    for (let i = 0; i < edgeGroup.children.length; i += 1) {
      const g = /** @type {SVGElement} */ (edgeGroup.children[i]);
      const match =
        !target || g.getAttribute("data-from") === target || g.getAttribute("data-to") === target;
      lmn(g, { "data-dim": match ? null : "true" });
    }
    let mountedActive = false;
    if (lodMode === "dom") {
      for (let i = 0; i < nodeLayer.children.length; i += 1) {
        const el = /** @type {HTMLElement} */ (nodeLayer.children[i]);
        const id = el.getAttribute("data-node-id") ?? "";
        if (syncNodeState(el, id, el.getAttribute("aria-label") ?? id)) mountedActive = true;
      }
    }
    lmn(root, { "aria-activedescendant": mountedActive ? activeElId : null });
  };

  const rebuildEdges = () => {
    const dir = layoutDir();
    /** @type {Element[]} */
    const edgeEls = [];
    for (let i = 0; i < layout.edges.length; i += 1) {
      const e = layout.edges[i];
      const d = smoothEdgePath(e.points, dir);
      /** @type {Element[]} */
      const kids = [
        /** @type {Element} */ (lmn("path", { d, "data-davis": "edge-halo" })),
        /** @type {Element} */ (
          lmn("path", {
            d,
            "data-davis": "edge-line",
            "data-back": e.backEdge ? "true" : null,
            "marker-end": `url(#${markerId})`,
          })
        ),
      ];
      if (e.label && e.points.length > 0) {
        const [lx, ly] = edgeLabelPos(e.points);
        kids.push(
          /** @type {Element} */ (
            lmn("text", { "data-davis": "edge-label", x: lx, y: ly - 4 }, e.label)
          ),
        );
      }
      edgeEls.push(
        /** @type {Element} */ (lmn("g", { "data-from": e.from, "data-to": e.to }, kids)),
      );
    }
    edgeGroup.replaceChildren(...edgeEls);
    applyFocusHighlight();
  };

  nodeLayer.addEventListener(
    "pointerover",
    (ev) => {
      const id = /** @type {Element | null} */ (ev.target)
        ?.closest?.('[data-davis~="node"]')
        ?.getAttribute("data-node-id");
      if (id) {
        hoveredId = id;
        applyFocusHighlight();
      }
    },
    { signal: sig },
  );
  nodeLayer.addEventListener(
    "pointerleave",
    () => {
      hoveredId = null;
      applyFocusHighlight();
    },
    { signal: sig },
  );

  const paint = () => {
    dirty = false;
    if (disposed) return;

    const view = viewportWorldBounds(width, height, tx, ty, scale, cullMargin);
    const useCanvasLod = scale < lodScale || layout.nodes.length > maxDomNodes;
    lodMode = useCanvasLod ? "canvas" : "dom";

    lmn(edgeGroup, { transform: `translate(${tx},${ty}) scale(${scale})` });
    lmn(edgeSvg, { "aria-hidden": useCanvasLod ? "true" : null });
    lmn(nodeLayer, { hidden: useCanvasLod });
    lmn(lodCanvas, { hidden: !useCanvasLod });

    if (useCanvasLod) {
      pool.retain([]);
      lmn(root, { "data-lod": "canvas", "aria-activedescendant": null });
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      const cw = Math.max(1, Math.round(width * dpr));
      const ch = Math.max(1, Math.round(height * dpr));
      if (lodCanvas.width !== cw || lodCanvas.height !== ch) {
        lodCanvas.width = cw;
        lodCanvas.height = ch;
      }
      const ctx = lodCanvas.getContext?.("2d");
      if (ctx) {
        lastCulled = drawLodCanvas(ctx, {
          layout,
          dir: layoutDir(),
          width,
          height,
          tx,
          ty,
          scale,
          dpr,
          view,
          theme: readCanvasTheme(root),
          focusTarget: focusTarget(),
          activeId,
          selectedId,
        });
      }
      return;
    }

    nodeLayer.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
    /** @type {Set<string>} */
    const visibleKeys = new Set();
    let mountedActive = false;
    for (let i = 0; i < layout.nodes.length; i += 1) {
      const n = layout.nodes[i];
      if (!rectInView(n.x, n.y, n.x + n.width, n.y + n.height, view)) continue;
      visibleKeys.add(n.id);
      const el = pool.acquire(n.id);
      lmn(el, { "data-davis": "node", "data-node-id": n.id });
      el.style.transform = `translate3d(${n.x}px, ${n.y}px, 0)`;
      el.style.width = `${n.width}px`;
      el.style.height = `${n.height}px`;
      const text = n.label ?? n.id;
      if (opts.patchNode) opts.patchNode(el, n);
      else if (el.textContent !== text) el.textContent = text;
      if (syncNodeState(el, n.id, text)) mountedActive = true;
      if (el.parentNode !== nodeLayer) nodeLayer.appendChild(el);
    }
    pool.retain(visibleKeys);
    lastCulled = layout.nodes.length - visibleKeys.size;
    lmn(root, { "data-lod": "dom", "aria-activedescendant": mountedActive ? activeElId : null });
  };

  const schedulePaint = () => {
    if (dirty || disposed) return;
    dirty = true;
    mutate(paint, { priority: "normal", signal: sig });
  };

  const fit = () => {
    const bw = Math.max(1, layout.bounds.width);
    const bh = Math.max(1, layout.bounds.height);
    const pad = 24;
    const availW = Math.max(1, width - pad * 2);
    const availH = Math.max(1, height - pad * 2);
    scale = Math.max(minScale, Math.min(maxScale, Math.min(availW / bw, availH / bh, 1)));
    tx = (width - bw * scale) * 0.5;
    ty = (height - bh * scale) * 0.5;
    schedulePaint();
  };

  /** @param {string} nodeId */
  const focus = (nodeId) => {
    const hit = layout.nodes.find((n) => n.id === nodeId);
    if (!hit) return false;
    tx = width * 0.5 - (hit.x + hit.width * 0.5) * scale;
    ty = height * 0.5 - (hit.y + hit.height * 0.5) * scale;
    schedulePaint();
    return true;
  };

  /** @param {import("../da/topology.d.ts").PositionedNode} node */
  const ensureVisible = (node) => {
    const pad = 24;
    const sx = node.x * scale + tx;
    const sy = node.y * scale + ty;
    if (sx < pad || sx + node.width * scale > width - pad) {
      tx = width * 0.5 - (node.x + node.width * 0.5) * scale;
    }
    if (sy < pad || sy + node.height * scale > height - pad) {
      ty = height * 0.5 - (node.y + node.height * 0.5) * scale;
    }
  };

  /** @param {import("../da/topology.d.ts").PositionedNode} node */
  const setActive = (node) => {
    activeId = node.id;
    ensureVisible(node);
    liveEl.textContent = describeNode(node.id);
    applyFocusHighlight();
    schedulePaint();
  };

  /** @param {string} id */
  const selectNode = (id) => {
    selectedId = id;
    activeId = id;
    liveEl.textContent = describeNode(id);
    applyFocusHighlight();
    schedulePaint();
    root.dispatchEvent(new CustomEvent(VIS_EVT.SELECT, { bubbles: true, detail: { id } }));
  };

  root.addEventListener(
    "keydown",
    (ev) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (/** @type {Element | null} */ (ev.target)?.closest?.(TEXT_INPUT_SEL)) return;

      if (ev.key === "0" || ev.key === "f") {
        ev.preventDefault();
        fit();
        return;
      }
      if (ev.key === "Escape") {
        activeId = null;
        selectedId = null;
        liveEl.textContent = "";
        applyFocusHighlight();
        schedulePaint();
        return;
      }
      if (ev.key === "Enter" || ev.key === " ") {
        if (activeId) {
          ev.preventDefault();
          selectNode(activeId);
        }
        return;
      }
      if (layout.nodes.length === 0) return;

      if (ev.key === "Home" || ev.key === "End") {
        ev.preventDefault();
        ev.stopPropagation();
        setActive(ev.key === "Home" ? layout.nodes[0] : layout.nodes[layout.nodes.length - 1]);
        return;
      }
      if (
        ev.key === "ArrowRight" ||
        ev.key === "ArrowLeft" ||
        ev.key === "ArrowDown" ||
        ev.key === "ArrowUp"
      ) {
        ev.preventDefault();
        ev.stopPropagation();
        const cur = layout.nodes.find((n) => n.id === activeId);
        const next = cur ? pickSpatialNode(layout.nodes, cur, ev.key) : layout.nodes[0];
        if (next) setActive(next);
      }
    },
    { signal: sig },
  );

  // Five-rule graph event-arbitration guard
  /** @type {{ id: number, sx: number, sy: number, lx: number, ly: number, captured: boolean } | null} */
  let drag = null;
  let suppressNextClick = false;

  root.addEventListener(
    "click",
    (ev) => {
      if (suppressNextClick) {
        suppressNextClick = false;
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    },
    { capture: true, signal: sig },
  );

  root.addEventListener(
    "pointerdown",
    (ev) => {
      const target = /** @type {Element | null} */ (ev.target);
      // Rule 1: Skip pan initiation on interactive controls unless middle-button
      if (ev.button !== 1 && target?.closest?.(INTERACTIVE_SEL)) return;
      drag = {
        id: ev.pointerId,
        sx: ev.clientX,
        sy: ev.clientY,
        lx: ev.clientX,
        ly: ev.clientY,
        captured: false,
      };
    },
    { signal: sig },
  );

  root.addEventListener(
    "pointermove",
    (ev) => {
      if (!drag || drag.id !== ev.pointerId) return;
      const dist = Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy);
      if (!drag.captured) {
        if (dist <= SLOP_PX) return;
        drag.captured = true;
        try {
          root.setPointerCapture?.(ev.pointerId);
        } catch {
          // Ignore synthetic or inactive pointers
        }
      }
      // Rule 4: Stop pointer propagation during active pan
      ev.stopPropagation();
      tx += ev.clientX - drag.lx;
      ty += ev.clientY - drag.ly;
      drag.lx = ev.clientX;
      drag.ly = ev.clientY;
      schedulePaint();
    },
    { signal: sig },
  );

  /** @param {PointerEvent} ev */
  const onPointerUp = (ev) => {
    if (!drag || drag.id !== ev.pointerId) return;
    const wasCaptured = drag.captured;
    drag = null;
    if (wasCaptured) {
      // Rule 2: Suppress synthesized release click in capture phase
      suppressNextClick = true;
      try {
        root.releasePointerCapture?.(ev.pointerId);
      } catch {
        // Ignore if not captured
      }
      return;
    }

    // Rule 5: DOM-first hit resolution -> HitGrid fallback -> emit vis:select once
    const domId = /** @type {Element | null} */ (ev.target)
      ?.closest?.('[data-davis~="node"]')
      ?.getAttribute("data-node-id");
    if (domId) {
      selectNode(domId);
      return;
    }
    const rect = root.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    const hit = layout.hitGrid.query(
      (ev.clientX - rect.left - tx) / scale,
      (ev.clientY - rect.top - ty) / scale,
    );
    if (hit) selectNode(hit.id);
  };

  root.addEventListener("pointerup", onPointerUp, { signal: sig });
  root.addEventListener(
    "pointercancel",
    () => {
      drag = null;
    },
    { signal: sig },
  );

  // Rule 3: Non-passive wheel zoom stops propagation and prevents parent pane scroll
  root.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const rect = root.getBoundingClientRect?.() ?? { left: 0, top: 0 };
      const mx = ev.clientX - rect.left;
      const my = ev.clientY - rect.top;
      const nextScale = Math.max(
        minScale,
        Math.min(maxScale, scale * Math.exp(-ev.deltaY * 0.0015)),
      );
      if (nextScale === scale) return;
      const ratio = nextScale / scale;
      tx = mx - (mx - tx) * ratio;
      ty = my - (my - ty) * ratio;
      scale = nextScale;
      schedulePaint();
    },
    { passive: false, signal: sig },
  );

  const stopResize = resize(
    root,
    (box) => {
      if (box.width > 0) width = box.width;
      if (box.height > 0) height = box.height;
      schedulePaint();
    },
    { signal: sig },
  );

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopResize();
    pool.clear();
    if (!ctrl.signal.aborted) ctrl.abort();
  };

  rebuildEdges();
  paint();

  Object.defineProperties(root, {
    data: {
      get: () => layout,
      set: (next) => {
        layout = resolveLayout(next, opts);
        if (hoveredId && !layout.nodes.some((n) => n.id === hoveredId)) hoveredId = null;
        if (activeId && !layout.nodes.some((n) => n.id === activeId)) activeId = null;
        if (selectedId && !layout.nodes.some((n) => n.id === selectedId)) selectedId = null;
        rebuildEdges();
        schedulePaint();
      },
      enumerable: true,
    },
    fit: { value: fit },
    focus: { value: focus },
    inspect: {
      value: () =>
        Object.freeze({
          nodes: layout.nodes.length,
          edges: layout.edges.length,
          scale: Number(scale.toFixed(3)),
          tx: Math.round(tx),
          ty: Math.round(ty),
          lod: lodMode,
          activeDomNodes: pool.active,
          culled: lastCulled,
          activeId,
          selectedId,
        }),
    },
    dispose: { value: dispose },
    [Symbol.dispose]: { value: dispose },
  });

  return root;
}
