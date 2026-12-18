// @ts-check
import { lmn } from "../../lmn/lmn.js";
import { resize } from "../../lmn/resize.js";
import { template } from "../../lmn/template.js";
import { mutate } from "../../op/scheduler.js";
import { topology } from "../da/topology.js";
import { ensureDavisCss, VIS_EVT } from "./_shared.js";

const INTERACTIVE_SEL = "button, a, input, select, textarea, [data-no-pan]";
const TEXT_INPUT_SEL = "input, select, textarea";
const BLOCKED_ATTR_RE =
  /^(?:style|on|id$|class$|role$|tabindex$|d$|transform$|data-(?:davis|node-id|from|to|back|dim|active|selected)$)/i;
const SLOP_PX = 4;
let activeSeq = 0;

/** @typedef {{ minX: number, minY: number, maxX: number, maxY: number }} WorldRect */
/** @typedef {{ bg: string, surface: string, edge: string, ink: string, accent: string }} CanvasTheme */
/** @typedef {{ bg: string, border: string, borderW: number, topBarW: number, topBarColor: string, ink: string }} NodeStyle */
/** @typedef {{ stroke: string, dash: number[] }} EdgeStyle */
/** @typedef {Readonly<Record<string, string | number | boolean | null>> | undefined} AttrMap */
/** @typedef {readonly (readonly [number, number])[]} PtList */
/** @typedef {import("../da/topology.d.ts").PositionedNode} PosNode */
/** @typedef {import("../da/topology.d.ts").RoutedEdge} RoutedEdge */

/** @param {string | undefined} r */
const splitCls = (r) => (r ? r.trim().split(/\s+/).filter(Boolean) : []);
/** @param {string} c */
const isOpaque = (c) =>
  Boolean(c && c !== "transparent" && c !== "none" && c !== "rgba(0, 0, 0, 0)");

/** @param {string} raw @returns {number[]} */
const parseDash = (raw) =>
  raw && raw !== "none"
    ? raw
        .split(/[\s,]+/)
        .map((s) => Number.parseFloat(s))
        .filter((v) => Number.isFinite(v) && v >= 0)
    : [];

/** @param {AttrMap} attrs @returns {Record<string, string | number | boolean | null>} */
function safeAttrs(attrs) {
  /** @type {Record<string, string | number | boolean | null>} */
  const out = {};
  if (!attrs) return out;
  for (const [k, v] of Object.entries(attrs)) {
    if (!BLOCKED_ATTR_RE.test(k) && v !== undefined) out[k] = v;
  }
  return out;
}

/** @param {string | undefined} cls @param {AttrMap} attrs */
const styleKey = (cls, attrs) =>
  attrs ? `${cls ?? ""}|${Object.entries(safeAttrs(attrs)).join(";")}` : (cls ?? "");

/** @param {PtList} pts @param {"LR" | "TB"} dir @param {CanvasRenderingContext2D | null} ctx */
function traceEdge(pts, dir, ctx) {
  if (pts.length === 0) return "";
  let d = ctx ? "" : `M${pts[0][0]},${pts[0][1]}`;
  if (ctx) ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 1) return d;
  if (pts.length === 2) {
    const [a, b] = pts;
    const isLr = dir === "LR";
    const c1x = isLr ? a[0] + (b[0] - a[0]) * 0.5 : a[0];
    const c1y = isLr ? a[1] : a[1] + (b[1] - a[1]) * 0.5;
    const c2x = isLr ? b[0] - (b[0] - a[0]) * 0.5 : b[0];
    const c2y = isLr ? b[1] : b[1] - (b[1] - a[1]) * 0.5;
    if (ctx) ctx.bezierCurveTo(c1x, c1y, c2x, c2y, b[0], b[1]);
    else d += ` C${c1x},${c1y} ${c2x},${c2y} ${b[0]},${b[1]}`;
    return d;
  }
  for (let i = 1; i < pts.length - 1; i += 1) {
    const [p, c, n] = [pts[i - 1], pts[i], pts[i + 1]];
    const d1 = Math.hypot(c[0] - p[0], c[1] - p[1]);
    const d2 = Math.hypot(n[0] - c[0], n[1] - c[1]);
    const r = d1 > 0.5 && d2 > 0.5 ? Math.min(12, d1 * 0.45, d2 * 0.45) : 0;
    if (r <= 0.1) {
      if (ctx) ctx.lineTo(c[0], c[1]);
      else d += ` L${c[0]},${c[1]}`;
    } else {
      const ax = c[0] - ((c[0] - p[0]) / d1) * r;
      const ay = c[1] - ((c[1] - p[1]) / d1) * r;
      const bx = c[0] + ((n[0] - c[0]) / d2) * r;
      const by = c[1] + ((n[1] - c[1]) / d2) * r;
      if (ctx) {
        ctx.lineTo(ax, ay);
        ctx.quadraticCurveTo(c[0], c[1], bx, by);
      } else d += ` L${ax},${ay} Q${c[0]},${c[1]} ${bx},${by}`;
    }
  }
  const last = pts[pts.length - 1];
  if (ctx) ctx.lineTo(last[0], last[1]);
  else d += ` L${last[0]},${last[1]}`;
  return d;
}

/** @param {PtList} pts @param {string} label @param {boolean} selfLoop */
function edgeLabelPos(pts, label, selfLoop) {
  const mid = pts.length >> 1;
  const [lx, ly] =
    pts.length % 2 === 1
      ? pts[mid]
      : [(pts[mid - 1][0] + pts[mid][0]) * 0.5, (pts[mid - 1][1] + pts[mid][1]) * 0.5];
  const [a, b] = [pts[Math.max(0, mid - 1)], pts[Math.min(pts.length - 1, (pts.length + 1) >> 1)]];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len = Math.max(1e-9, Math.hypot(dx, dy));
  const x = lx + Number(Boolean(selfLoop)) * (dy / len) * (8 + label.length * 3.3);
  const y = ly + 3.5 - (Math.abs(dx) / len) * 9.5;
  return /** @type {const} */ ([Number(x.toFixed(1)), Number(y.toFixed(1))]);
}

/** @param {readonly [number, number]} prev @param {readonly [number, number]} tip @param {number} size */
function arrowWings(prev, tip, size) {
  const ang = Math.atan2(tip[1] - prev[1], tip[0] - prev[0]);
  return /** @type {const} */ ([
    tip[0] - size * Math.cos(ang - 0.45),
    tip[1] - size * Math.sin(ang - 0.45),
    tip[0] - size * Math.cos(ang + 0.45),
    tip[1] - size * Math.sin(ang + 0.45),
  ]);
}

/** @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {WorldRect} v */
const inView = (x0, y0, x1, y1, v) => x1 >= v.minX && x0 <= v.maxX && y1 >= v.minY && y0 <= v.maxY;

/** @param {PtList} pts @param {WorldRect} v */
function edgeInView(pts, v) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of pts) {
    [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  }
  return inView(x0, y0, x1, y1, v);
}

/** @param {Element} root @param {HTMLElement} nodeLayer @param {SVGElement} edgeGroup @returns {CanvasTheme} */
function readCanvasTheme(root, nodeLayer, edgeGroup) {
  const rc = getComputedStyle(root);
  const np = /** @type {Element} */ (lmn("div", { "data-davis": "node", "data-active": "true" }));
  nodeLayer.appendChild(np);
  const ncs = getComputedStyle(np);
  const surface = ncs.backgroundColor;
  const accent = ncs.outlineColor;
  np.remove();
  const ep = /** @type {Element} */ (
    lmn("g", { "data-davis": "edge" }, [lmn("path", { "data-davis": "edge-line" })])
  );
  edgeGroup.appendChild(ep);
  const edge = getComputedStyle(/** @type {Element} */ (ep.firstChild)).stroke;
  ep.remove();
  return { bg: rc.backgroundColor, ink: rc.color, surface, edge, accent };
}

/** @param {HTMLElement} host @param {PosNode} n @param {CanvasTheme} theme @param {Map<string, NodeStyle>} cache */
function probeNodeStyle(host, n, theme, cache) {
  const key = styleKey(n.class, n.attrs);
  const hit = cache.get(key);
  if (hit) return hit;
  const el = /** @type {HTMLElement} */ (
    lmn("div", { "data-davis": "node", ...safeAttrs(n.attrs) })
  );
  const cls = splitCls(n.class);
  if (cls.length) el.classList.add(...cls);
  host.appendChild(el);
  const cs = getComputedStyle(el);
  const topW = Number.parseFloat(cs.borderTopWidth) || 0;
  const bW = Number.parseFloat(cs.borderRightWidth) || 0;
  const st = {
    bg: isOpaque(cs.backgroundColor) ? cs.backgroundColor : theme.surface,
    border: bW > 0 && isOpaque(cs.borderRightColor) ? cs.borderRightColor : theme.edge,
    borderW: Math.min(2, Math.max(1, bW)),
    topBarW: topW >= 2.5 ? Math.min(6, topW) : 0,
    topBarColor: isOpaque(cs.borderTopColor) ? cs.borderTopColor : theme.accent,
    ink: isOpaque(cs.color) ? cs.color : theme.ink,
  };
  el.remove();
  cache.set(key, st);
  return st;
}

/** @param {SVGElement} host @param {RoutedEdge} e @param {CanvasTheme} theme @param {Map<string, EdgeStyle>} cache */
function probeEdgeStyle(host, e, theme, cache) {
  const key = `${styleKey(e.class, e.attrs)}|${e.backEdge ? 1 : 0}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const line = /** @type {SVGElement} */ (
    lmn("path", { "data-davis": "edge-line", "data-back": e.backEdge ? "true" : null })
  );
  const grp = /** @type {SVGElement} */ (
    lmn("g", { "data-davis": "edge", ...safeAttrs(e.attrs) }, [line])
  );
  const cls = splitCls(e.class);
  if (cls.length) grp.classList.add(...cls);
  host.appendChild(grp);
  const cs = getComputedStyle(line);
  const st = {
    stroke: isOpaque(cs.stroke) ? cs.stroke : theme.edge,
    dash: parseDash(cs.strokeDasharray),
  };
  grp.remove();
  cache.set(key, st);
  return st;
}

/** @param {CanvasRenderingContext2D} ctx @param {readonly [number, number]} prev @param {readonly [number, number]} tip @param {number} size */
function drawArrow(ctx, prev, tip, size) {
  const [x1, y1, x2, y2] = arrowWings(prev, tip, size);
  ctx.beginPath();
  ctx.moveTo(tip[0], tip[1]);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.closePath();
  ctx.fill();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {import("../da/topology.d.ts").TopologyLayout} layout
 * @param {WorldRect} view
 * @param {readonly ["LR" | "TB", number, number, number, number, number, number, string | null, string | null, string | null]} cfg
 * @param {readonly [CanvasTheme, Map<string, EdgeStyle>, Map<string, NodeStyle>, HTMLElement, SVGElement]} dom
 */
function drawLodCanvas(ctx, layout, view, cfg, dom) {
  const [dir, width, height, tx, ty, scale, dpr, focusId, activeId, selectedId] = cfg;
  const [theme, edgeCache, nodeCache, nodeLayer, edgeGroup] = dom;
  const sw = Math.min(1 / Math.max(scale, 0.25), 2);
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.translate(tx, ty);
  ctx.scale(scale, scale);
  ctx.lineWidth = 1.5 * sw;
  for (const e of layout.edges) {
    if (e.points.length < 2 || !edgeInView(e.points, view)) continue;
    const [arrow, es] = [e.arrow ?? "forward", probeEdgeStyle(edgeGroup, e, theme, edgeCache)];
    [ctx.strokeStyle, ctx.fillStyle] = [es.stroke, es.stroke];
    ctx.globalAlpha = !focusId || e.from === focusId || e.to === focusId ? 1 : 0.2;
    ctx.setLineDash(es.dash);
    ctx.beginPath();
    traceEdge(e.points, dir, ctx);
    ctx.stroke();
    if (scale >= 0.2 && arrow !== "none") {
      ctx.setLineDash([]);
      if (arrow !== "reverse") {
        drawArrow(ctx, e.points[e.points.length - 2], e.points[e.points.length - 1], 7 * sw);
      }
      if (arrow !== "forward") drawArrow(ctx, e.points[1], e.points[0], 7 * sw);
    }
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  [ctx.font, ctx.textAlign, ctx.textBaseline] = ["12px system-ui, sans-serif", "center", "middle"];
  let culled = 0;
  for (const n of layout.nodes) {
    if (!inView(n.x, n.y, n.x + n.width, n.y + n.height, view)) {
      culled += 1;
      continue;
    }
    const ns = probeNodeStyle(nodeLayer, n, theme, nodeCache);
    const isFocus = n.id === activeId || n.id === selectedId;
    ctx.fillStyle = ns.bg;
    ctx.fillRect(n.x, n.y, n.width, n.height);
    if (ns.topBarW > 0) {
      ctx.fillStyle = ns.topBarColor;
      ctx.fillRect(n.x, n.y, n.width, Math.min(ns.topBarW, n.height));
    }
    ctx.strokeStyle = isFocus ? theme.accent : ns.border;
    ctx.lineWidth = (isFocus ? 2 : ns.borderW) * sw;
    ctx.strokeRect(n.x, n.y, n.width, n.height);
    if (n.height * scale >= 12) {
      ctx.fillStyle = ns.ink;
      ctx.fillText(
        n.label ?? n.id,
        n.x + n.width * 0.5,
        n.y + n.height * 0.5,
        Math.max(1, n.width - 12),
      );
    }
  }
  ctx.restore();
  return culled;
}

/** @param {readonly PosNode[]} nodes @param {PosNode} cur @param {string} key */
function pickSpatialNode(nodes, cur, key) {
  const [cx, cy] = [cur.x + cur.width * 0.5, cur.y + cur.height * 0.5];
  /** @type {PosNode | null} */
  let best = null;
  let bestScore = Infinity;
  for (const n of nodes) {
    if (n.id === cur.id) continue;
    const dx = n.x + n.width * 0.5 - cx;
    const dy = n.y + n.height * 0.5 - cy;
    const primary =
      key === "ArrowRight" ? dx : key === "ArrowLeft" ? -dx : key === "ArrowDown" ? dy : -dy;
    if (primary <= 1) continue;
    const score =
      primary + (key === "ArrowRight" || key === "ArrowLeft" ? Math.abs(dy) : Math.abs(dx)) * 2.2;
    if (score < bestScore) [bestScore, best] = [score, n];
  }
  return best;
}

/** @param {import("./graph.d.ts").GraphInput} input @param {import("./graph.d.ts").GraphOptions} opts */
const resolveLayout = (input, opts) =>
  input && typeof input === "object" && "hitGrid" in input && "bounds" in input
    ? /** @type {import("../da/topology.d.ts").TopologyLayout} */ (input)
    : topology(input, opts);

/** @param {import("./graph.d.ts").GraphInput} input @param {import("./graph.d.ts").GraphOptions} [opts] @returns {import("./graph.d.ts").VisGraphElement} */
export function graph(input, opts = {}) {
  const doc = globalThis.document;
  if (!doc) throw new Error("vis.graph(): requires a browser Document");
  ensureDavisCss(doc);
  const {
    lodScale = 0.35,
    maxDomNodes = 300,
    minScale = 0.1,
    maxScale = 4,
    cullMargin = 64,
  } = opts;
  if (
    (opts.direction !== undefined && opts.direction !== "LR" && opts.direction !== "TB") ||
    !(maxDomNodes >= 0 && minScale > 0 && maxScale >= minScale && cullMargin >= 0) ||
    !Number.isFinite(lodScale + maxDomNodes + maxScale + cullMargin)
  ) {
    throw new RangeError("vis.graph: invalid direction or scale/LOD bounds");
  }
  const ctrl = new AbortController();
  const sig = opts.signal ? AbortSignal.any([ctrl.signal, opts.signal]) : ctrl.signal;
  const activeElId = `davis-g-${++activeSeq}-act`;
  const [edgeGroup, labelGroup] = [
    /** @type {SVGElement} */ (lmn("g")),
    /** @type {SVGElement} */ (lmn("g")),
  ];
  const edgeSvg = /** @type {SVGSVGElement} */ (
    lmn("svg", { "data-davis": "layer edges" }, [edgeGroup])
  );
  const labelSvg = /** @type {SVGSVGElement} */ (
    lmn("svg", { "data-davis": "layer labels", "aria-hidden": "true" }, [labelGroup])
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
        "data-selectable": String(Boolean(opts.selectable)),
        role: "region",
        "aria-roledescription": "interactive graph",
        "aria-label": opts.ariaLabel ?? "Graph",
        tabindex: 0,
      },
      [edgeSvg, lodCanvas, nodeLayer, labelSvg, liveEl],
    )
  );

  /** @type {WeakMap<Element, string[]>} */
  const nodeClsMap = new WeakMap();
  /** @type {WeakMap<Element, string[]>} */
  const nodeAttrMap = new WeakMap();
  /** @param {Element} el @param {PosNode} n */
  const syncCustomNode = (el, n) => {
    const prevCls = nodeClsMap.get(el);
    if (prevCls?.length) el.classList.remove(...prevCls);
    const nextCls = splitCls(n.class);
    if (nextCls.length) {
      el.classList.add(...nextCls);
      nodeClsMap.set(el, nextCls);
    } else nodeClsMap.delete(el);
    /** @type {Record<string, string | number | boolean | null>} */
    const patch = {};
    for (const k of nodeAttrMap.get(el) ?? []) patch[k] = null;
    const nextAttrs = safeAttrs(n.attrs);
    const nextKeys = Object.keys(nextAttrs);
    for (const k of nextKeys) patch[k] = nextAttrs[k];
    if (Object.keys(patch).length > 0) lmn(el, patch);
    if (nextKeys.length > 0) nodeAttrMap.set(el, nextKeys);
    else nodeAttrMap.delete(el);
  };

  const pool = template(
    opts.nodeTemplate ?? (() => /** @type {HTMLElement} */ (lmn("div", { "data-davis": "node" }))),
    { maxIdle: Math.min(maxDomNodes, 256) },
  );

  let layout = resolveLayout(input, opts);
  let [width, height, tx, ty, scale, lastCulled] = [640, 360, 0, 0, 1, 0];
  /** @type {["dom" | "canvas", string | null, string | null, string | null]} */
  let [lodMode, hoveredId, activeId, selectedId] = ["dom", null, null, null];
  let [dirty, disposed, suppressNextClick, edgesDirty] = [false, false, false, true];
  /** @type {{ id: number, sx: number, sy: number, lx: number, ly: number, captured: boolean } | null} */
  let drag = null;
  /** @type {CanvasTheme | null} */
  let canvasTheme = null;
  const edgeCache = /** @type {Map<string, EdgeStyle>} */ (new Map());
  const nodeCache = /** @type {Map<string, NodeStyle>} */ (new Map());
  const clearStyleCache = () => {
    canvasTheme = null;
    edgeCache.clear();
    nodeCache.clear();
  };

  const layoutDir = () => layout.direction ?? (opts.direction === "TB" ? "TB" : "LR");
  const focusTarget = () => hoveredId ?? activeId ?? selectedId;
  /** @param {string} id */
  const describeNode = (id) => {
    const n = layout.nodes.find((item) => item.id === id);
    if (!n) return "";
    let [incoming, outgoing] = [0, 0];
    for (const e of layout.edges) {
      if (e.from === id) outgoing += 1;
      if (e.to === id) incoming += 1;
    }
    return `${n.label ?? n.id}, ${incoming} in, ${outgoing} out`;
  };
  /** @param {HTMLElement} el @param {string} id @param {string} label */
  const syncNodeState = (el, id, label) => {
    const [isActive, isSelected] = [id === activeId, id === selectedId];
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
    for (const grp of [edgeGroup, labelGroup]) {
      for (const g of grp.children) {
        const match =
          !target || g.getAttribute("data-from") === target || g.getAttribute("data-to") === target;
        lmn(g, { "data-dim": match ? null : "true" });
      }
    }
    let mountedActive = false;
    if (lodMode === "dom") {
      for (const child of nodeLayer.children) {
        const el = /** @type {HTMLElement} */ (child);
        const id = el.getAttribute("data-node-id") ?? "";
        if (syncNodeState(el, id, el.getAttribute("aria-label") ?? id)) mountedActive = true;
      }
    }
    lmn(root, { "aria-activedescendant": mountedActive ? activeElId : null });
  };
  const rebuildEdges = () => {
    edgesDirty = false;
    const dir = layoutDir();
    /** @type {Element[]} */
    const labelEls = [];
    const edgeEls = layout.edges.map((e) => {
      const d = traceEdge(e.points, dir, null);
      const arrow = e.arrow ?? "forward";
      /** @type {Element[]} */
      const kids = [
        /** @type {Element} */ (lmn("path", { d, "data-davis": "edge-halo" })),
        /** @type {Element} */ (
          lmn("path", { d, "data-davis": "edge-line", "data-back": e.backEdge ? "true" : null })
        ),
      ];
      /** @param {readonly [number, number]} a @param {readonly [number, number]} b */
      const pushArr = (a, b) => {
        const [x1, y1, x2, y2] = arrowWings(a, b, 8);
        const ad = `M${b[0]},${b[1]} L${x1.toFixed(2)},${y1.toFixed(2)} L${x2.toFixed(2)},${y2.toFixed(2)} Z`;
        kids.push(/** @type {Element} */ (lmn("path", { "data-davis": "edge-arrow", d: ad })));
      };
      if (arrow !== "none" && e.points.length >= 2) {
        if (arrow === "forward" || arrow === "both")
          pushArr(e.points[e.points.length - 2], e.points[e.points.length - 1]);
        if (arrow === "reverse" || arrow === "both") pushArr(e.points[1], e.points[0]);
      }
      if (e.label && e.points.length > 0) {
        const [lx, ly] = edgeLabelPos(e.points, e.label, e.selfLoop);
        labelEls.push(
          /** @type {Element} */ (
            lmn(
              "text",
              { "data-davis": "edge-label", "data-from": e.from, "data-to": e.to, x: lx, y: ly },
              e.label,
            )
          ),
        );
      }
      const g = /** @type {SVGElement} */ (
        lmn(
          "g",
          { "data-davis": "edge", "data-from": e.from, "data-to": e.to, ...safeAttrs(e.attrs) },
          kids,
        )
      );
      const cls = splitCls(e.class);
      if (cls.length) g.classList.add(...cls);
      return g;
    });
    edgeGroup.replaceChildren(...edgeEls);
    labelGroup.replaceChildren(...labelEls);
    applyFocusHighlight();
  };

  const paint = () => {
    dirty = false;
    if (disposed) return;
    const m = cullMargin / scale;
    const view = {
      minX: -tx / scale - m,
      minY: -ty / scale - m,
      maxX: (width - tx) / scale + m,
      maxY: (height - ty) / scale + m,
    };
    const useCanvas = scale < lodScale || layout.nodes.length > maxDomNodes;
    lodMode = useCanvas ? "canvas" : "dom";
    const svgXf = `translate(${tx},${ty}) scale(${scale})`;
    lmn(edgeGroup, { transform: svgXf });
    lmn(labelGroup, { transform: svgXf });
    lmn(edgeSvg, { "aria-hidden": useCanvas ? "true" : null });
    lmn(nodeLayer, { hidden: useCanvas });
    lmn(lodCanvas, { hidden: !useCanvas });
    if (useCanvas) {
      pool.retain([]);
      lmn(root, { "data-lod": "canvas", "aria-activedescendant": null });
      const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
      const [cw, ch] = [
        Math.max(1, Math.round(width * dpr)),
        Math.max(1, Math.round(height * dpr)),
      ];
      if (lodCanvas.width !== cw || lodCanvas.height !== ch)
        [lodCanvas.width, lodCanvas.height] = [cw, ch];
      const ctx = lodCanvas.getContext?.("2d");
      if (ctx) {
        canvasTheme ??= readCanvasTheme(root, nodeLayer, edgeGroup);
        lastCulled = drawLodCanvas(
          ctx,
          layout,
          view,
          [layoutDir(), width, height, tx, ty, scale, dpr, focusTarget(), activeId, selectedId],
          [canvasTheme, edgeCache, nodeCache, nodeLayer, edgeGroup],
        );
      }
      return;
    }
    if (edgesDirty) rebuildEdges();
    nodeLayer.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
    /** @type {Set<string>} */
    const visKeys = new Set();
    let mountedActive = false;
    for (const n of layout.nodes) {
      if (!inView(n.x, n.y, n.x + n.width, n.y + n.height, view)) continue;
      visKeys.add(n.id);
      const el = pool.acquire(n.id);
      lmn(el, { "data-davis": "node", "data-node-id": n.id });
      syncCustomNode(el, n);
      [el.style.transform, el.style.width, el.style.height] = [
        `translate3d(${n.x}px, ${n.y}px, 0)`,
        `${n.width}px`,
        `${n.height}px`,
      ];
      const text = n.label ?? n.id;
      if (opts.patchNode) opts.patchNode(el, n);
      else if (el.textContent !== text) el.textContent = text;
      if (syncNodeState(el, n.id, text)) mountedActive = true;
      if (el.parentNode !== nodeLayer) nodeLayer.appendChild(el);
    }
    pool.retain(visKeys);
    lastCulled = layout.nodes.length - visKeys.size;
    lmn(root, { "data-lod": "dom", "aria-activedescendant": mountedActive ? activeElId : null });
  };

  const schedulePaint = () => {
    if (dirty || disposed) return;
    dirty = true;
    mutate(paint, { priority: "normal", signal: sig });
  };
  const fit = () => {
    if (root.clientWidth > 0) width = root.clientWidth;
    if (root.clientHeight > 0) height = root.clientHeight;
    const [bw, bh, pad] = [Math.max(1, layout.bounds.width), Math.max(1, layout.bounds.height), 24];
    scale = Math.max(
      minScale,
      Math.min(
        maxScale,
        Math.min(Math.max(1, width - pad * 2) / bw, Math.max(1, height - pad * 2) / bh, 1),
      ),
    );
    [tx, ty] = [(width - bw * scale) * 0.5, (height - bh * scale) * 0.5];
    schedulePaint();
  };
  /** @param {string} nodeId */
  const focus = (nodeId) => {
    const hit = layout.nodes.find((n) => n.id === nodeId);
    if (!hit) return false;
    [tx, ty] = [
      width * 0.5 - (hit.x + hit.width * 0.5) * scale,
      height * 0.5 - (hit.y + hit.height * 0.5) * scale,
    ];
    schedulePaint();
    return true;
  };
  /** @param {PosNode} node */
  const setActive = (node) => {
    activeId = node.id;
    const [sx, sy, pad] = [node.x * scale + tx, node.y * scale + ty, 24];
    if (sx < pad || sx + node.width * scale > width - pad)
      tx = width * 0.5 - (node.x + node.width * 0.5) * scale;
    if (sy < pad || sy + node.height * scale > height - pad)
      ty = height * 0.5 - (node.y + node.height * 0.5) * scale;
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

  /** @param {EventTarget} t @param {string} evt @param {EventListener} fn @param {AddEventListenerOptions} [extra] */
  const listen = (t, evt, fn, extra) =>
    t.addEventListener(evt, fn, extra ? { ...extra, signal: sig } : { signal: sig });

  listen(nodeLayer, "pointerover", (ev) => {
    const id = /** @type {Element | null} */ (ev.target)
      ?.closest?.('[data-davis~="node"]')
      ?.getAttribute("data-node-id");
    if (id) {
      hoveredId = id;
      applyFocusHighlight();
    }
  });
  listen(nodeLayer, "pointerleave", () => {
    hoveredId = null;
    applyFocusHighlight();
  });
  listen(root, "keydown", (e) => {
    const ev = /** @type {KeyboardEvent} */ (e);
    if (
      ev.ctrlKey ||
      ev.metaKey ||
      ev.altKey ||
      /** @type {Element | null} */ (ev.target)?.closest?.(TEXT_INPUT_SEL)
    )
      return;
    if (ev.key === "0" || ev.key === "f") {
      ev.preventDefault();
      fit();
    } else if (ev.key === "Escape") {
      activeId = null;
      selectedId = null;
      liveEl.textContent = "";
      applyFocusHighlight();
      schedulePaint();
    } else if (ev.key === "Enter" || ev.key === " ") {
      if (activeId) {
        ev.preventDefault();
        selectNode(activeId);
      }
    } else if (layout.nodes.length > 0 && (ev.key === "Home" || ev.key === "End")) {
      ev.preventDefault();
      ev.stopPropagation();
      setActive(ev.key === "Home" ? layout.nodes[0] : layout.nodes[layout.nodes.length - 1]);
    } else if (
      layout.nodes.length > 0 &&
      ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp"].includes(ev.key)
    ) {
      ev.preventDefault();
      ev.stopPropagation();
      const cur = layout.nodes.find((n) => n.id === activeId);
      const next = cur ? pickSpatialNode(layout.nodes, cur, ev.key) : layout.nodes[0];
      if (next) setActive(next);
    }
  });
  listen(
    root,
    "click",
    (ev) => {
      if (suppressNextClick) {
        suppressNextClick = false;
        ev.preventDefault();
        ev.stopImmediatePropagation();
      }
    },
    { capture: true },
  );
  listen(root, "pointerdown", (e) => {
    const ev = /** @type {PointerEvent} */ (e);
    if (ev.button !== 1 && /** @type {Element | null} */ (ev.target)?.closest?.(INTERACTIVE_SEL))
      return;
    drag = {
      id: ev.pointerId,
      sx: ev.clientX,
      sy: ev.clientY,
      lx: ev.clientX,
      ly: ev.clientY,
      captured: false,
    };
  });
  listen(root, "pointermove", (e) => {
    const ev = /** @type {PointerEvent} */ (e);
    if (!drag || drag.id !== ev.pointerId) return;
    if (!drag.captured) {
      if (Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) <= SLOP_PX) return;
      drag.captured = true;
      try {
        root.setPointerCapture?.(ev.pointerId);
      } catch {}
    }
    ev.stopPropagation();
    tx += ev.clientX - drag.lx;
    ty += ev.clientY - drag.ly;
    [drag.lx, drag.ly] = [ev.clientX, ev.clientY];
    schedulePaint();
  });
  listen(root, "pointerup", (e) => {
    const ev = /** @type {PointerEvent} */ (e);
    if (!drag || drag.id !== ev.pointerId) return;
    const wasCaptured = drag.captured;
    drag = null;
    if (wasCaptured) {
      suppressNextClick = true;
      try {
        root.releasePointerCapture?.(ev.pointerId);
      } catch {}
      return;
    }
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
  });
  listen(root, "pointercancel", () => {
    drag = null;
  });
  listen(
    root,
    "wheel",
    (e) => {
      const ev = /** @type {WheelEvent} */ (e);
      ev.preventDefault();
      ev.stopPropagation();
      const rect = root.getBoundingClientRect?.() ?? { left: 0, top: 0 };
      const [mx, my] = [ev.clientX - rect.left, ev.clientY - rect.top];
      const nextScale = Math.max(
        minScale,
        Math.min(maxScale, scale * Math.exp(-ev.deltaY * 0.0015)),
      );
      if (nextScale === scale) return;
      const ratio = nextScale / scale;
      [tx, ty, scale] = [mx - (mx - tx) * ratio, my - (my - ty) * ratio, nextScale];
      schedulePaint();
    },
    { passive: false },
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

  const themeMo = new MutationObserver(() => {
    clearStyleCache();
    schedulePaint();
  });
  themeMo.observe(doc.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class"],
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    themeMo.disconnect();
    stopResize();
    pool.clear();
    clearStyleCache();
    if (!ctrl.signal.aborted) ctrl.abort();
  };

  paint();

  Object.defineProperty(root, "data", {
    get: () => layout,
    set: (next) => {
      layout = resolveLayout(next, opts);
      if (hoveredId && !layout.nodes.some((n) => n.id === hoveredId)) hoveredId = null;
      if (activeId && !layout.nodes.some((n) => n.id === activeId)) activeId = null;
      if (selectedId && !layout.nodes.some((n) => n.id === selectedId)) selectedId = null;
      clearStyleCache();
      edgesDirty = true;
      schedulePaint();
    },
    enumerable: true,
  });
  Object.assign(root, {
    fit,
    focus,
    dispose,
    [Symbol.dispose]: dispose,
    inspect: () =>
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
  });
  return root;
}
