// @ts-check
import { resize } from "../../lmn/resize.js";
import { template } from "../../lmn/template.js";
import { mutate } from "../../op/scheduler.js";
import { topology } from "../da/topology.js";
import { ensureDavisCss, setToken, VIS_EVT } from "./_shared.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const INTERACTIVE_SEL = "button, a, input, select, textarea, [data-no-pan]";
const SLOP_PX = 4;
let markerSeq = 0;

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
    const mx = (p0[0] + p1[0]) * 0.5;
    const my = (p0[1] + p1[1]) * 0.5;
    d += ` Q${p0[0]},${p0[1]} ${mx},${my}`;
  }
  const last = pts[pts.length - 1];
  d += ` T${last[0]},${last[1]}`;
  return d;
}

/** @param {readonly (readonly [number, number])[]} pts */
function edgeLabelPos(pts) {
  const mid = pts.length >> 1;
  if (pts.length % 2 === 1) return pts[mid];
  const a = pts[mid - 1];
  const b = pts[mid];
  return /** @type {const} */ ([(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5]);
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

  const root = /** @type {import("./graph.d.ts").VisGraphElement} */ (doc.createElement("div"));
  setToken(root, "data-davis", "chart", true);
  setToken(root, "data-davis", "graph", true);

  const markerId = `davis-arr-${++markerSeq}`;
  const edgeSvg = doc.createElementNS(SVG_NS, "svg");
  edgeSvg.setAttribute("data-davis", "layer edges");
  const defs = doc.createElementNS(SVG_NS, "defs");
  const marker = doc.createElementNS(SVG_NS, "marker");
  marker.setAttribute("id", markerId);
  marker.setAttribute("viewBox", "0 0 8 8");
  marker.setAttribute("refX", "7");
  marker.setAttribute("refY", "4");
  marker.setAttribute("markerWidth", "6");
  marker.setAttribute("markerHeight", "6");
  marker.setAttribute("orient", "auto");
  const arrowPoly = doc.createElementNS(SVG_NS, "path");
  arrowPoly.setAttribute("d", "M0,1 L7,4 L0,7 Z");
  arrowPoly.setAttribute("fill", "var(--davis-edge, #64748b)");
  marker.appendChild(arrowPoly);
  defs.appendChild(marker);
  edgeSvg.appendChild(defs);
  const edgeGroup = doc.createElementNS(SVG_NS, "g");
  edgeSvg.appendChild(edgeGroup);

  const lodCanvas = doc.createElement("canvas");
  lodCanvas.setAttribute("data-davis", "layer lod");
  lodCanvas.hidden = true;

  const nodeLayer = doc.createElement("div");
  nodeLayer.setAttribute("data-davis", "layer nodes");
  nodeLayer.style.transformOrigin = "0 0";

  root.append(edgeSvg, lodCanvas, nodeLayer);

  const pool = template(
    opts.nodeTemplate ??
      (() => {
        const el = doc.createElement("div");
        el.setAttribute("data-davis", "node");
        return el;
      }),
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
  let dirty = false;
  let disposed = false;

  const layoutDir = () => layout.direction ?? (opts.direction === "TB" ? "TB" : "LR");
  const rebuildEdges = () => {
    const dir = layoutDir();
    while (edgeGroup.firstChild) edgeGroup.removeChild(edgeGroup.firstChild);
    for (let i = 0; i < layout.edges.length; i += 1) {
      const e = layout.edges[i];
      const d = smoothEdgePath(e.points, dir);
      const g = doc.createElementNS(SVG_NS, "g");
      g.setAttribute("data-from", e.from);
      g.setAttribute("data-to", e.to);

      const halo = doc.createElementNS(SVG_NS, "path");
      halo.setAttribute("d", d);
      halo.setAttribute("fill", "none");
      halo.setAttribute("stroke", "var(--davis-bg, #0b0f17)");
      halo.setAttribute("stroke-width", "4.5");
      halo.setAttribute("stroke-linecap", "round");

      const path = doc.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "var(--davis-edge, #64748b)");
      path.setAttribute("stroke-width", "1.5");
      path.setAttribute("marker-end", `url(#${markerId})`);
      if (e.backEdge) path.setAttribute("stroke-dasharray", "4 3");

      g.appendChild(halo);
      g.appendChild(path);
      if (e.label && e.points.length > 0) {
        const [lx, ly] = edgeLabelPos(e.points);
        const lbl = doc.createElementNS(SVG_NS, "text");
        lbl.setAttribute("data-davis", "edge-label");
        lbl.setAttribute("x", String(lx));
        lbl.setAttribute("y", String(ly - 4));
        lbl.setAttribute("text-anchor", "middle");
        lbl.setAttribute("font-size", "11");
        lbl.setAttribute("fill", "var(--davis-ink, #cbd5e1)");
        lbl.setAttribute("stroke", "var(--davis-bg, #0b0f17)");
        lbl.setAttribute("stroke-width", "3");
        lbl.setAttribute("paint-order", "stroke");
        lbl.textContent = e.label;
        g.appendChild(lbl);
      }
      edgeGroup.appendChild(g);
    }
  };

  /** @param {string | null} activeId */
  const applyHoverFocus = (activeId) => {
    for (let i = 0; i < edgeGroup.children.length; i += 1) {
      const g = /** @type {SVGElement} */ (edgeGroup.children[i]);
      const match =
        !activeId ||
        g.getAttribute("data-from") === activeId ||
        g.getAttribute("data-to") === activeId;
      g.style.opacity = match ? "1" : "0.18";
    }
  };

  nodeLayer.addEventListener(
    "pointerover",
    (ev) => {
      const id = /** @type {Element | null} */ (ev.target)
        ?.closest?.('[data-davis~="node"]')
        ?.getAttribute("data-node-id");
      if (id) applyHoverFocus(id);
    },
    { signal: sig },
  );
  nodeLayer.addEventListener("pointerleave", () => applyHoverFocus(null), { signal: sig });

  const paint = () => {
    dirty = false;
    if (disposed) return;

    const useCanvasLod = scale < lodScale || layout.nodes.length > maxDomNodes;
    lodMode = useCanvasLod ? "canvas" : "dom";

    edgeGroup.setAttribute("transform", `translate(${tx},${ty}) scale(${scale})`);

    if (useCanvasLod) {
      pool.retain([]);
      nodeLayer.hidden = true;
      lodCanvas.hidden = false;
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      const cw = Math.max(1, Math.round(width * dpr));
      const ch = Math.max(1, Math.round(height * dpr));
      if (lodCanvas.width !== cw || lodCanvas.height !== ch) {
        lodCanvas.width = cw;
        lodCanvas.height = ch;
      }
      const ctx = lodCanvas.getContext?.("2d");
      if (ctx) {
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);
        ctx.translate(tx, ty);
        ctx.scale(scale, scale);
        ctx.fillStyle = "#38bdf8";
        for (let i = 0; i < layout.nodes.length; i += 1) {
          const n = layout.nodes[i];
          ctx.fillRect(n.x, n.y, n.width, n.height);
        }
        ctx.restore();
      }
      return;
    }

    lodCanvas.hidden = true;
    nodeLayer.hidden = false;
    nodeLayer.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;

    /** @type {Set<string>} */
    const visibleKeys = new Set();
    for (let i = 0; i < layout.nodes.length; i += 1) {
      const n = layout.nodes[i];
      visibleKeys.add(n.id);
      const el = pool.acquire(n.id);
      el.setAttribute("data-davis", "node");
      el.setAttribute("data-node-id", n.id);
      el.style.transform = `translate3d(${n.x}px, ${n.y}px, 0)`;
      el.style.width = `${n.width}px`;
      el.style.height = `${n.height}px`;
      if (opts.patchNode) opts.patchNode(el, n);
      else {
        const text = n.label ?? n.id;
        if (el.textContent !== text) el.textContent = text;
      }
      if (el.parentNode !== nodeLayer) nodeLayer.appendChild(el);
    }
    pool.retain(visibleKeys);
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
    const target = /** @type {Element | null} */ (ev.target);
    const domNode = target?.closest?.('[data-davis~="node"]');
    const domId = domNode?.getAttribute("data-node-id");
    if (domId) {
      root.dispatchEvent(new CustomEvent(VIS_EVT.SELECT, { bubbles: true, detail: { id: domId } }));
      return;
    }
    const rect = root.getBoundingClientRect?.() ?? { left: 0, top: 0 };
    const gx = (ev.clientX - rect.left - tx) / scale;
    const gy = (ev.clientY - rect.top - ty) / scale;
    const hit = layout.hitGrid.query(gx, gy);
    if (hit) {
      root.dispatchEvent(
        new CustomEvent(VIS_EVT.SELECT, { bubbles: true, detail: { id: hit.id } }),
      );
    }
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
      const factor = Math.exp(-ev.deltaY * 0.0015);
      const nextScale = Math.max(minScale, Math.min(maxScale, scale * factor));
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
        }),
    },
    dispose: { value: dispose },
    [Symbol.dispose]: { value: dispose },
  });

  return root;
}
