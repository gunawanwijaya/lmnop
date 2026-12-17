// @ts-check

import { gesture } from "../../lmn/gesture.js";
import { features as hintsFeatures } from "../../lmn/hints.js";
import { lmn } from "../../lmn/lmn.js";
import { op } from "../../op/op.js";
import { frame as loopFrame, pressure as loopPressure, watch } from "../../op/scheduler.js";
import { findJunctions, solve1d, solveJunction } from "../ar/model.js";
import { isValidCssSize } from "../ar/snapshot.js";
import { ensureLayarCss, LAY_EVT, setToken } from "./_shared.js";

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SPLIT_DIRS = new Set(["left", "right", "up", "down"]);
const ON_REFRESH = Symbol.for("layar.onRefresh");
const ON_WAKE = Symbol.for("layar.wake");
const ON_INSPECT = Symbol.for("lmnop.inspect");

/** @type {Record<string, readonly string[]>} */
const ICON_PATHS = {
  dock: ["M5.5 4h.01", "M10.5 4h.01", "M5.5 8h.01", "M10.5 8h.01", "M5.5 12h.01", "M10.5 12h.01"],
  pin: ["M9.5 2.5 13.5 6.5 10 10 8.5 11.5 4.5 7.5 6 6Z", "M6.5 9.5 2.5 13.5"],
  zoom: ["M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10"],
  unzoom: ["M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5"],
  minimize: ["M3 11.5h10"],
  expand: ["M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9"],
  swap: ["M2.5 5.5h11m-3-3 3 3-3 3M13.5 10.5h-11m3-3-3 3 3 3"],
  equalize: [
    "M3.5 3h9A1 1 0 0 1 13.5 4v8a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z",
    "M8 3v10",
  ],
  undo: ["M5.5 4.5 2.5 7.5l3 3", "M2.5 7.5h7a3.5 3.5 0 1 1 0 7H7"],
  redo: ["M10.5 4.5 13.5 7.5l-3 3", "M13.5 7.5h-7a3.5 3.5 0 1 0 0 7H9"],
  reset: ["M3 8a5 5 0 1 0 1.5-3.5L3 6", "M3 2.5V6h3.5"],
  copy: [
    "M6.5 5.5h6a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-6a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1Z",
    "M10.5 5.5V3.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2",
  ],
};

/** @type {Map<string, SVGSVGElement>} */
const iconCache = new Map();

/** @param {unknown} v @returns {v is import("../layar.d.ts").StageSpec} */
const isStageSpec = (v) => typeof v === "object" && v !== null && "views" in v && "panes" in v;

/** @param {Record<string, any> | undefined} src */
function pickSafe(src) {
  /** @type {Record<string, any>} */
  const out = {};
  if (!src) return out;
  for (const [k, v] of Object.entries(src)) {
    if (!UNSAFE_KEYS.has(k)) out[k] = v;
  }
  return out;
}

/**
 * Fast shallow copy for flat primitive seed state; falls back to `structuredClone` for nested values.
 * @param {Record<string, any> | undefined} src
 * @returns {Record<string, any>}
 */
function cloneSeedState(src) {
  if (!src) return {};
  /** @type {Record<string, any>} */
  const out = {};
  for (const key in src) {
    if (!Object.hasOwn(src, key)) continue;
    const val = src[key];
    if (val !== null && typeof val === "object") return structuredClone(src);
    out[key] = val;
  }
  return out;
}

/**
 * Create a scoped `bind` helper bound to `signal`.
 * @param {AbortSignal} signal
 * @returns {import("../../lmnop.d.ts").BindFn}
 */
function makeScopedBind(signal) {
  return /** @type {import("../../lmnop.d.ts").BindFn} */ (
    (
      /** @type {() => any} */ g,
      /** @type {any} */ a,
      /** @type {import("../../lmnop.d.ts").OpBindOptions | undefined} */ o,
    ) => {
      if (typeof a === "function") {
        const sig = o?.signal ? AbortSignal.any([signal, o.signal]) : signal;
        return op.bind(g, a, { ...o, signal: sig });
      }
      const sig = a?.signal ? AbortSignal.any([signal, a.signal]) : signal;
      return op.bind(g, { ...a, signal: sig });
    }
  );
}

/**
 * Create a scoped `computed` helper bound to `signal`.
 * @param {AbortSignal} signal
 */
function makeScopedComputed(signal) {
  /**
   * @template TVal
   * @param {() => TVal} g
   * @param {import("../../lmnop.d.ts").OpSignalOptions} [o]
   */
  return (g, o) => {
    const sig = o?.signal ? AbortSignal.any([signal, o.signal]) : signal;
    return op.computed(g, { signal: sig });
  };
}

/**
 * Synchronously merge one or more `StageSpec` overlays left-to-right.
 * @param {ReadonlyArray<import("../layar.d.ts").StageSpec>} list
 * @returns {import("../layar.d.ts").StageSpec}
 */
function mergeSpecs(list) {
  if (list.length === 0) {
    throw new TypeError("lay(sources): at least one StageSpec is required");
  }
  /** @type {import("../layar.d.ts").StageSpec} */
  const merged = { views: {}, panes: {} };
  for (let i = 0; i < list.length; i += 1) {
    const spec = list[i];
    if (!spec || typeof spec !== "object") {
      throw new TypeError("lay(sources): each source must be a StageSpec object");
    }
    for (const [vName, vDef] of Object.entries(spec.views ?? {})) {
      if (UNSAFE_KEYS.has(vName)) continue;
      merged.views[vName] = { ...merged.views[vName], ...pickSafe(vDef) };
    }
    for (const [pName, pDef] of Object.entries(spec.panes ?? {})) {
      if (UNSAFE_KEYS.has(pName)) continue;
      const prevState = merged.panes[pName]?.state;
      const nextState = pDef?.state ? pickSafe(pDef.state) : undefined;
      merged.panes[pName] = {
        ...merged.panes[pName],
        ...pickSafe(pDef),
        ...(prevState || nextState ? { state: { ...prevState, ...nextState } } : {}),
      };
    }
  }
  return merged;
}

function hasNativeLanes() {
  return hintsFeatures().lanes === "native";
}

/**
 * Batch-measure and write grid row spans for dirty lane panes in separate read/write phases.
 * @param {Set<Element>} panes
 */
function packLanes(panes) {
  /** @type {Array<[HTMLElement, number]>} */
  const spans = [];
  for (const pane of panes) {
    const h = pane.getBoundingClientRect().height;
    if (h > 0) {
      spans.push([/** @type {HTMLElement} */ (pane), Math.max(1, Math.ceil((h + 16) / 8))]);
    }
  }
  for (let i = 0; i < spans.length; i += 1) {
    spans[i][0].style.gridRowEnd = `span ${spans[i][1]}`;
  }
}

/** @param {HTMLElement} host @param {number | undefined} idx */
function applyOrder(host, idx) {
  if (typeof idx === "number") host.style.order = String(idx);
  else host.style.removeProperty("order");
}

/**
 * Pause or resume CSS/Web Animations and SVG SMIL animations inside a pane host.
 * @param {HTMLElement} host
 * @param {boolean} pause
 */
function setPaneAnimations(host, pause) {
  if (typeof host.getAnimations === "function") {
    const anims = host.getAnimations({ subtree: true });
    for (let i = 0; i < anims.length; i += 1) {
      if (pause) anims[i].pause();
      else anims[i].play();
    }
  }
  const svgs = host.querySelectorAll("svg");
  for (let i = 0; i < svgs.length; i += 1) {
    const svg = /** @type {SVGSVGElement} */ (svgs[i]);
    if (pause) svg.pauseAnimations?.();
    else svg.unpauseAnimations?.();
  }
}

/** @param {HTMLElement} host */
function countPaneAnimations(host) {
  let total = 0;
  let paused = 0;
  if (typeof host.getAnimations === "function") {
    const anims = host.getAnimations({ subtree: true });
    total += anims.length;
    for (let i = 0; i < anims.length; i += 1) {
      if (anims[i].playState === "paused") paused += 1;
    }
  }
  const svgs = host.querySelectorAll("svg");
  for (let i = 0; i < svgs.length; i += 1) {
    const svg = /** @type {SVGSVGElement} */ (svgs[i]);
    if (
      typeof svg.animationsPaused === "function" &&
      svg.querySelector("animate,animateTransform,animateMotion")
    ) {
      total += 1;
      if (svg.animationsPaused()) paused += 1;
    }
  }
  return { total, paused };
}

/**
 * Collect child elements inside a pane host that implement `[Symbol.for("lmnop.inspect")]`.
 * @param {HTMLElement} host
 * @param {Record<string, unknown>} engines
 */
function collectHostInspectors(host, engines) {
  const candidates = host.querySelectorAll("*");
  let visIdx = 0;
  for (let i = 0; i < candidates.length; i += 1) {
    const fn = /** @type {Record<symbol, unknown>} */ (/** @type {unknown} */ (candidates[i]))[
      ON_INSPECT
    ];
    if (typeof fn === "function") {
      const key =
        candidates[i].tagName.toLowerCase() === "da-vis"
          ? visIdx === 0
            ? "vis"
            : `vis#${visIdx}`
          : `${candidates[i].tagName.toLowerCase()}#${i}`;
      if (candidates[i].tagName.toLowerCase() === "da-vis") visIdx += 1;
      engines[key] = fn();
    }
  }
}

/**
 * @typedef {{ kind: "leaf", id: string } | {
 *   kind: "split",
 *   key: string,
 *   axis: "x" | "y",
 *   initRatio: number,
 *   fixed?: { side: "a" | "b", size: string } | null,
 *   min: number,
 *   primaryId: string,
 *   a: SplitNode,
 *   b: SplitNode,
 * }} SplitNode
 */

/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** @param {number} n */
const fmtNum = (n) => String(Math.round(n * 10000) / 10000);
/** @param {number} n */
const fmtPct = (n) => `${fmtNum(n)}%`;

/**
 * Parse a positive CSS `px` or `rem` length into pixels, or `null` if invalid.
 * @param {unknown} raw
 * @returns {number | null}
 */
function parseUnitPx(raw) {
  if (!isValidCssSize(raw)) return null;
  const s = /** @type {string} */ (raw).trim();
  const val = Number.parseFloat(s);
  if (s.endsWith("px")) return val;
  const docEl = globalThis.document?.documentElement;
  const rootFs = docEl ? Number.parseFloat(getComputedStyle(docEl).fontSize) : 16;
  return val * (Number.isFinite(rootFs) && rootFs > 0 ? rootFs : 16);
}

/**
 * Find the innermost split node directly owning `paneId` on side `"a"` or `"b"`.
 * @param {SplitNode} node
 * @param {string} paneId
 * @returns {{ node: Extract<SplitNode, { kind: "split" }>, side: "a" | "b" } | null}
 */
function findOwnerSplit(node, paneId) {
  if (node.kind === "leaf") return null;
  if (node.a.kind === "leaf" && node.a.id === paneId) return { node, side: "a" };
  if (node.b.kind === "leaf" && node.b.id === paneId) return { node, side: "b" };
  return findOwnerSplit(node.a, paneId) ?? findOwnerSplit(node.b, paneId);
}

/**
 * Insert `id` as a split of `anchor` in `dir`; returns `[tree, inserted]`.
 * @param {SplitNode} node
 * @param {string} anchor
 * @param {string} id
 * @param {import("../layar.d.ts").SplitDir} dir
 * @param {number} defRatio
 * @param {number} min
 * @param {string} key
 * @param {{ side: "a" | "b", size: string } | null} [fixed]
 * @returns {[SplitNode, boolean]}
 */
function insertSplitLeaf(node, anchor, id, dir, defRatio, min, key, fixed = null) {
  if (node.kind === "leaf") {
    if (node.id !== anchor) return [node, false];
    const firstNew = dir === "left" || dir === "up";
    const leaf = /** @type {SplitNode} */ ({ kind: "leaf", id });
    return [
      {
        kind: "split",
        key,
        axis: dir === "left" || dir === "right" ? "x" : "y",
        initRatio: clamp(defRatio, 0.1, 0.9),
        min,
        fixed,
        primaryId: firstNew ? id : anchor,
        a: firstNew ? leaf : node,
        b: firstNew ? node : leaf,
      },
      true,
    ];
  }
  const [nextA, hitA] = insertSplitLeaf(node.a, anchor, id, dir, defRatio, min, key, fixed);
  if (hitA) return [{ ...node, a: nextA }, true];
  const [nextB, hitB] = insertSplitLeaf(node.b, anchor, id, dir, defRatio, min, key, fixed);
  if (hitB) return [{ ...node, b: nextB }, true];
  return [node, false];
}

/**
 * Prune leaves not matching `keep`, collapsing single-child splits.
 * @param {SplitNode} node
 * @param {(id: string) => boolean} keep
 * @returns {SplitNode | null}
 */
function filterTree(node, keep) {
  if (node.kind === "leaf") return keep(node.id) ? node : null;
  const a = filterTree(node.a, keep);
  const b = filterTree(node.b, keep);
  if (!a || !b) return a ?? b;
  return a === node.a && b === node.b ? node : { ...node, a, b };
}

/** @param {SplitNode} node @param {string} id @returns {boolean} */
function hasLeaf(node, id) {
  return node.kind === "leaf" ? node.id === id : hasLeaf(node.a, id) || hasLeaf(node.b, id);
}

/**
 * Swap leaf IDs `a` and `b` anywhere in a split tree without remounting DOM nodes.
 * @param {SplitNode} node
 * @param {string} a
 * @param {string} b
 * @returns {SplitNode}
 */
function swapSplitLeaves(node, a, b) {
  if (node.kind === "leaf") {
    if (node.id === a) return { ...node, id: b };
    if (node.id === b) return { ...node, id: a };
    return node;
  }
  const nextA = swapSplitLeaves(node.a, a, b);
  const nextB = swapSplitLeaves(node.b, a, b);
  return nextA === node.a && nextB === node.b ? node : { ...node, a: nextA, b: nextB };
}

/**
 * Encode a SplitNode into a compact, versioned JSON tuple.
 * @param {SplitNode} node
 * @param {(s: Extract<SplitNode, { kind: "split" }>) => number} readRatio
 * @param {(s: Extract<SplitNode, { kind: "split" }>) => { side: "a" | "b", size: string } | null} readFixed
 * @returns {import("../layar.d.ts").SerializedSplitNode}
 */
function encodeSplitTree(node, readRatio, readFixed) {
  if (node.kind === "leaf") return node.id;
  const fixed = readFixed(node);
  const weight = fixed
    ? fixed.side === "a"
      ? fixed.size
      : `-${fixed.size}`
    : Math.round(readRatio(node) * 10000) / 10000;
  return [
    node.axis,
    weight,
    encodeSplitTree(node.a, readRatio, readFixed),
    encodeSplitTree(node.b, readRatio, readFixed),
  ];
}

/**
 * Validate and decode a serialized split tuple into a SplitNode.
 * @param {unknown} raw
 * @param {string} viewName
 * @param {import("../layar.d.ts").ViewSpec} viewDef
 * @param {string} path
 * @returns {SplitNode | null}
 */
function decodeSplitTree(raw, viewName, viewDef, path) {
  if (typeof raw === "string") {
    if (!raw || UNSAFE_KEYS.has(raw) || !(raw in viewDef)) return null;
    return { kind: "leaf", id: raw };
  }
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const [axis, ratio, rawA, rawB] = raw;
  if (axis !== "x" && axis !== "y") return null;
  /** @type {{ side: "a" | "b", size: string } | null} */
  let fixed = null;
  let initRatio = 0.5;
  if (typeof ratio === "number") {
    if (!Number.isFinite(ratio)) return null;
    initRatio = clamp(ratio, 0.1, 0.9);
  } else if (typeof ratio === "string") {
    const trailing = ratio.startsWith("-");
    const rawSize = trailing ? ratio.slice(1) : ratio;
    if (parseUnitPx(rawSize) === null) return null;
    fixed = { side: trailing ? "b" : "a", size: rawSize };
  } else {
    return null;
  }
  const a = decodeSplitTree(rawA, viewName, viewDef, `${path}0`);
  const b = decodeSplitTree(rawB, viewName, viewDef, `${path}1`);
  if (!a || !b) return a ?? b;
  const primaryId = a.kind === "leaf" ? a.id : b.kind === "leaf" ? b.id : viewName;
  const minRaw = a.kind === "leaf" ? viewDef[a.id]?.min : undefined;
  return {
    kind: "split",
    key: `${viewName}:r:${path}`,
    axis,
    initRatio,
    min: typeof minRaw === "number" && minRaw >= 0 ? minRaw : 120,
    fixed,
    primaryId,
    a,
    b,
  };
}

/**
 * Collect all leaf IDs in a split tree.
 * @param {SplitNode} node
 * @param {Set<string>} out
 */
function collectLeaves(node, out) {
  if (node.kind === "leaf") out.add(node.id);
  else {
    collectLeaves(node.a, out);
    collectLeaves(node.b, out);
  }
}

/**
 * Set every non-pinned split node's ratio in `node` to `ratio`.
 * @param {SplitNode} node
 * @param {Map<string, number>} ratios
 * @param {number} ratio
 * @param {(s: Extract<SplitNode, { kind: "split" }>) => { side: "a" | "b", size: string } | null} readFixed
 */
function setTreeRatios(node, ratios, ratio, readFixed) {
  if (node.kind === "leaf") return;
  if (!readFixed(node)) ratios.set(node.key, ratio);
  setTreeRatios(node.a, ratios, ratio, readFixed);
  setTreeRatios(node.b, ratios, ratio, readFixed);
}

/**
 * Promote `paneId` across the nearest adjacent perpendicular split in `dir`; returns `[tree, moved]`.
 * @param {SplitNode} node
 * @param {string} paneId
 * @param {import("../layar.d.ts").SplitDir} dir
 * @returns {[SplitNode, boolean]}
 */
function expandSplitLeaf(node, paneId, dir) {
  if (node.kind === "leaf") return [node, false];
  const [nextA, hitA] = expandSplitLeaf(node.a, paneId, dir);
  if (hitA) return [{ ...node, a: nextA }, true];
  const [nextB, hitB] = expandSplitLeaf(node.b, paneId, dir);
  if (hitB) return [{ ...node, b: nextB }, true];

  const axis = dir === "left" || dir === "right" ? "x" : "y";
  if (node.axis !== axis) return [node, false];
  const fromB = dir === "left" || dir === "up";
  const sub = fromB ? node.b : node.a;
  const other = fromB ? node.a : node.b;
  if (sub.kind !== "split" || sub.axis === axis || !hasLeaf(sub, paneId)) return [node, false];

  const inSubA = hasLeaf(sub.a, paneId);
  const keep = inSubA ? sub.a : sub.b;
  const sibling = inSubA ? sub.b : sub.a;
  const merged = fromB ? { ...node, a: other, b: sibling } : { ...node, a: sibling, b: other };
  return [inSubA ? { ...sub, a: keep, b: merged } : { ...sub, a: merged, b: keep }, true];
}

/**
 * @template {Record<string, any>} [TScope=Record<string, any>]
 * @param {import("../layar.d.ts").StageSpec | ReadonlyArray<import("../layar.d.ts").StageSpec>} sources
 * @param {import("../layar.d.ts").StageWiring<TScope>} [wiring]
 * @param {import("../layar.d.ts").StageOptions<TScope> & {
 *   _parentScope?: import("../../lmnop.d.ts").Stateful<TScope>
 * }} [options]
 * @returns {import("../layar.d.ts").Stage<TScope>}
 */
export function lay(sources, wiring = {}, options = {}) {
  lmn.define("lay-ar");
  const srcList = Array.isArray(sources) ? sources : [sources];
  let spec = mergeSpecs(srcList);

  const rootCtrl = new AbortController();
  if (options.signal) {
    if (options.signal.aborted) rootCtrl.abort();
    else {
      options.signal.addEventListener("abort", () => dispose(), {
        once: true,
        signal: rootCtrl.signal,
      });
    }
  }

  const root = /** @type {import("../layar.d.ts").Stage<TScope> & { _teardown?: () => void }} */ (
    /** @type {unknown} */ (document.createElement("lay-ar"))
  );

  const scope =
    options._parentScope ??
    op.state(/** @type {TScope} */ ({ ...options.scope }), { signal: rootCtrl.signal });
  const rootBind = makeScopedBind(rootCtrl.signal);
  const rootComputed = makeScopedComputed(rootCtrl.signal);

  if (wiring.$scope) {
    const scopeHandlers = Array.isArray(wiring.$scope) ? wiring.$scope : [wiring.$scope];
    const sCtx = { scope, bind: rootBind, computed: rootComputed, signal: rootCtrl.signal };
    for (let i = 0; i < scopeHandlers.length; i += 1) scopeHandlers[i](sCtx);
  }

  let activeView = options.view ?? "";
  let booted = false;
  let visibleCount = 0;
  let hibernatedCount = 0;
  let killedCount = 0;
  let ioActive = false;

  /**
   * @typedef {{
   *   id: string,
   *   ctrl: AbortController,
   *   host: HTMLElement,
   *   mountRef: unknown,
   *   viewProxy: import("../../lmnop.d.ts").Stateful<import("../layar.d.ts").PanePlacement>,
   *   visible: boolean,
   *   visState: import("../../lmnop.d.ts").Stateful<{ v: boolean }> | null,
   *   statusBag: import("../../lmnop.d.ts").Stateful<import("../layar.d.ts").JobStatus> | null,
   *   killed: boolean,
   *   killReason: string | null,
   *   refreshers: Set<() => Promise<void>> | null,
   *   wakeListeners: Set<(visible: boolean) => void> | null,
   *   inspectors: Map<string, () => unknown> | null,
   *   unwatch: (() => void) | null,
   *   refresh: () => Promise<void>,
   * }} MountedPane
   */

  /** @type {Map<string, MountedPane>} */
  const mounted = new Map();

  /**
   * @typedef {{
   *   el: HTMLElement,
   *   ctrl: AbortController,
   *   node: Extract<SplitNode, { kind: "split" }>,
   *   originPct: number,
   *   spanPct: number,
   *   posPct: number,
   *   startPct: number,
   *   endPct: number,
   * }} ActiveSash
   * @typedef {{
   *   el: HTMLElement,
   *   ctrl: AbortController,
   *   cluster: import("../ar/model.d.ts").JunctionCluster,
   * }} ActiveJunction
   */

  /** @type {Map<string, SplitNode | null>} */
  const viewTrees = new Map();
  /** @type {Map<string, number>} */
  const savedRatios = new Map();
  /** @type {Map<string, { side: "a" | "b", size: string } | null>} */
  const savedFixed = new Map();
  /** @type {Map<string, ActiveSash>} */
  const sashes = new Map();
  /** @type {Map<string, ActiveJunction>} */
  const junctions = new Map();
  /** @type {Map<string, { x: number, y: number, w: number, h: number }>} */
  const leafRects = new Map();
  /** @type {string | null} */
  let zoomedPane = null;
  /** @type {import("../layar.d.ts").LayoutSnapshot[]} */
  const undoStack = [];
  /** @type {import("../layar.d.ts").LayoutSnapshot[]} */
  const redoStack = [];
  let historyLocked = false;
  let layoutQueued = false;
  const sashCfg = {
    snap: typeof options.sash?.snap === "number" ? Math.max(0, options.sash.snap) : 6,
    gripIdleMs:
      options.sash?.grips === false
        ? 0
        : typeof options.sash?.grips === "number"
          ? Math.max(0, options.sash.grips)
          : 1400,
    junctions: options.sash?.junctions !== false,
    resetOnDblClick: options.sash?.resetOnDblClick !== false,
  };
  if (options.tokens) {
    for (const [k, v] of Object.entries(options.tokens)) {
      if (k.startsWith("--")) root.style.setProperty(k, String(v));
    }
  }
  /** @type {ReturnType<typeof setTimeout> | null} */
  let pointerIdleTimer = null;

  const clearPointerGrips = () => {
    if (pointerIdleTimer !== null) {
      clearTimeout(pointerIdleTimer);
      pointerIdleTimer = null;
    }
    delete root.dataset.pointer;
  };

  if (sashCfg.gripIdleMs > 0) {
    const wakePointerGrips = () => {
      root.dataset.pointer = "true";
      if (pointerIdleTimer !== null) clearTimeout(pointerIdleTimer);
      pointerIdleTimer = setTimeout(clearPointerGrips, sashCfg.gripIdleMs);
    };
    root.addEventListener("pointermove", wakePointerGrips, {
      passive: true,
      signal: rootCtrl.signal,
    });
    root.addEventListener("pointerleave", clearPointerGrips, {
      passive: true,
      signal: rootCtrl.signal,
    });
  }

  const emitLayout = () => {
    if (layoutQueued || rootCtrl.signal.aborted || !booted) return;
    layoutQueued = true;
    queueMicrotask(() => {
      layoutQueued = false;
      if (rootCtrl.signal.aborted) return;
      root.dispatchEvent(new CustomEvent("lay:layout", { detail: serializeLayout() }));
    });
  };

  const pushHistory = () => {
    if (historyLocked || !booted || !activeView) return;
    undoStack.push(serializeLayout());
    if (undoStack.length > 20) undoStack.shift();
    redoStack.length = 0;
  };

  /** @type {ResizeObserver | null} */
  let ro = null;
  /** @type {ResizeObserver | null} */
  let lanesRo = null;
  /** @type {ResizeObserver | null} */
  let fitRo = null;
  /** @type {ResizeObserver | null} */
  let fixedRo = null;
  /** @type {HTMLDivElement | null} */
  let dropGhost = null;
  /** @type {Set<Element>} */
  const dirtyLanes = new Set();
  /** @type {(() => void) | null} */
  let cancelLanesFrame = null;

  if (options.lanes && !rootCtrl.signal.aborted) {
    const nativeLanes = hasNativeLanes();
    root.dataset.lanes = nativeLanes ? "native" : "poly";
    if (!nativeLanes && hintsFeatures().resizeObserver) {
      lanesRo = new ResizeObserver((entries) => {
        if (root.dataset.tiled === "true") return;
        for (let i = 0; i < entries.length; i += 1) dirtyLanes.add(entries[i].target);
        if (!cancelLanesFrame && dirtyLanes.size > 0) {
          cancelLanesFrame = loopFrame(
            () => {
              cancelLanesFrame = null;
              packLanes(dirtyLanes);
              dirtyLanes.clear();
            },
            { priority: "normal", signal: rootCtrl.signal },
          );
        }
      });
    }
  }

  const clearSashes = () => {
    for (const s of sashes.values()) {
      s.ctrl.abort();
      s.el.remove();
    }
    sashes.clear();
    for (const j of junctions.values()) {
      j.ctrl.abort();
      j.el.remove();
    }
    junctions.clear();
  };

  /** @param {HTMLElement} host */
  const clearTiledStyles = (host) => {
    for (const prop of [
      "--lay-x",
      "--lay-y",
      "--lay-w",
      "--lay-h",
      "--lay-xp",
      "--lay-yp",
      "--lay-wp",
      "--lay-hp",
    ]) {
      host.style.removeProperty(prop);
    }
  };

  /** @param {Extract<SplitNode, { kind: "split" }>} sNode */
  const getRatio = (sNode) => savedRatios.get(sNode.key) ?? sNode.initRatio;

  /** @param {Extract<SplitNode, { kind: "split" }>} sNode */
  const getFixed = (sNode) =>
    savedFixed.has(sNode.key) ? (savedFixed.get(sNode.key) ?? null) : (sNode.fixed ?? null);

  /**
   * Resolve effective split ratio for `sNode` within `spanPx`, honoring fixed-unit pins.
   * @param {Extract<SplitNode, { kind: "split" }>} sNode
   * @param {number} spanPx
   * @returns {number}
   */
  const resolveRatio = (sNode, spanPx) => {
    const fixed = getFixed(sNode);
    if (!fixed || spanPx <= 0) return getRatio(sNode);
    const px = parseUnitPx(fixed.size);
    if (px === null) return getRatio(sNode);
    const minRatio = clamp(sNode.min / spanPx, 0.08, 0.48);
    const frac = clamp(px / spanPx, minRatio, 1 - minRatio);
    return fixed.side === "a" ? frac : 1 - frac;
  };

  /**
   * Build initial binary split tree for `viewName` if any pane in `viewDef` declares `split`.
   * @param {string} viewName
   * @param {import("../layar.d.ts").ViewSpec} viewDef
   * @returns {SplitNode | null}
   */
  const buildDeclarativeTree = (viewName, viewDef) => {
    const entries = /** @type {Array<[string, import("../layar.d.ts").PanePlacement]>} */ (
      Object.entries(viewDef).filter(([k, v]) => !UNSAFE_KEYS.has(k) && v !== undefined)
    ).sort((a, b) => (a[1].index ?? 9999) - (b[1].index ?? 9999));

    if (!entries.some(([, v]) => typeof v.split === "string" && SPLIT_DIRS.has(v.split))) {
      return null;
    }

    /** @type {SplitNode} */
    let tree = { kind: "leaf", id: entries[0][0] };
    let lastId = entries[0][0];

    for (let i = 1; i < entries.length; i += 1) {
      const [id, p] = entries[i];
      const dir =
        typeof p.split === "string" && SPLIT_DIRS.has(p.split)
          ? /** @type {import("../layar.d.ts").SplitDir} */ (p.split)
          : "right";
      const anchor = typeof p.of === "string" ? p.of : lastId;
      const key = `${viewName}:${anchor}:${id}:${dir}`;
      const defRatio = typeof p.ratio === "number" ? p.ratio : 0.5;
      const min = typeof p.min === "number" && p.min >= 0 ? p.min : 120;
      const firstNew = dir === "left" || dir === "up";
      const anchorSpec = viewDef[anchor];
      /** @type {{ side: "a" | "b", size: string } | null} */
      const fixed =
        typeof p.size === "string" && parseUnitPx(p.size) !== null
          ? { side: firstNew ? "a" : "b", size: p.size }
          : typeof anchorSpec?.size === "string" && parseUnitPx(anchorSpec.size) !== null
            ? { side: firstNew ? "b" : "a", size: anchorSpec.size }
            : null;
      const [nextTree, hit] = insertSplitLeaf(tree, anchor, id, dir, defRatio, min, key, fixed);
      if (hit) {
        tree = nextTree;
      } else {
        const firstNew = dir === "left" || dir === "up";
        const leaf = /** @type {SplitNode} */ ({ kind: "leaf", id });
        tree = {
          kind: "split",
          key,
          axis: dir === "left" || dir === "right" ? "x" : "y",
          initRatio: clamp(defRatio, 0.1, 0.9),
          min,
          primaryId: firstNew ? id : lastId,
          a: firstNew ? leaf : tree,
          b: firstNew ? tree : leaf,
        };
      }
      lastId = id;
    }
    return tree;
  };

  /**
   * Ensure a flat `<div role="separator" data-lay-sash>` exists for `splitNode`.
   * @param {Extract<SplitNode, { kind: "split" }>} splitNode
   * @returns {ActiveSash}
   */
  const ensureSash = (splitNode) => {
    const existing = sashes.get(splitNode.key);
    if (existing) {
      existing.node = splitNode;
      return existing;
    }

    const ctrl = new AbortController();
    const sig = AbortSignal.any([rootCtrl.signal, ctrl.signal]);
    const isX = splitNode.axis === "x";
    const el = /** @type {HTMLElement} */ (
      lmn("div", {
        role: "separator",
        tabindex: "0",
        "data-lay-sash": splitNode.axis,
        "aria-orientation": isX ? "vertical" : "horizontal",
        "aria-valuemin": "0",
        "aria-valuemax": "100",
        "aria-valuenow": String(Math.round(getRatio(splitNode) * 100)),
        "aria-controls": splitNode.primaryId,
        "aria-label": isX ? "Resize columns" : "Resize rows",
      })
    );

    /** @type {ActiveSash} */
    const rec = {
      el,
      ctrl,
      node: splitNode,
      originPct: 0,
      spanPct: 100,
      posPct: 50,
      startPct: 0,
      endPct: 100,
    };

    const spanPixels = () =>
      Math.max(
        1,
        (rec.node.axis === "x" ? root.clientWidth : root.clientHeight) * (rec.spanPct / 100),
      );

    /** @param {number} nextRatio */
    const commitRatio = (nextRatio) => {
      const sp = spanPixels();
      const minRatio = clamp(rec.node.min / sp, 0.08, 0.48);
      const clamped = clamp(nextRatio, minRatio, 1 - minRatio);
      const fixed = getFixed(rec.node);
      if (fixed) {
        const px = Math.max(1, Math.round((fixed.side === "a" ? clamped : 1 - clamped) * sp));
        savedFixed.set(rec.node.key, { side: fixed.side, size: `${px}px` });
      } else {
        savedRatios.set(rec.node.key, clamped);
      }
      renderTiling();
      emitLayout();
    };

    let altHeld = false;
    /** @type {import("../ar/model.d.ts").SashDescriptor | null} */
    let baseDesc = null;
    /** @type {number[]} */
    let snapTargets = [];
    let accDelta = 0;

    el.addEventListener(
      "pointermove",
      (ev) => {
        altHeld = ev.altKey;
      },
      { passive: true, signal: sig },
    );

    gesture(
      el,
      {
        onActivate() {
          const rw = Math.max(1, root.clientWidth);
          const rh = Math.max(1, root.clientHeight);
          baseDesc = toSashDesc(rec.node.key, rec, rw, rh);
          accDelta = 0;
          snapTargets = [];
          for (const [k, other] of sashes.entries()) {
            if (k !== rec.node.key && other.node.axis === rec.node.axis) {
              snapTargets.push((other.posPct / 100) * (rec.node.axis === "x" ? rw : rh));
            }
          }
        },
        onPan({ dx, dy }) {
          const rw = Math.max(1, root.clientWidth);
          const rh = Math.max(1, root.clientHeight);
          const startDesc = baseDesc ?? toSashDesc(rec.node.key, rec, rw, rh);
          accDelta += rec.node.axis === "x" ? dx : dy;
          const solved1d = solve1d(startDesc, accDelta, {
            snapTargets,
            snapPx: sashCfg.snap,
            altKey: altHeld,
          });
          applySashPosPx(rec, solved1d.pos, rw, rh);
          renderTiling();
          emitLayout();
        },
        onReset() {
          if (!sashCfg.resetOnDblClick) return;
          savedFixed.delete(rec.node.key);
          savedRatios.delete(rec.node.key);
          renderTiling();
          emitLayout();
        },
      },
      { signal: sig, deadzone: 1, stopPropagation: true },
    );

    el.addEventListener(
      "keydown",
      (ev) => {
        const step = ev.shiftKey ? 0.1 : 0.02;
        const horiz = rec.node.axis === "x";
        if ((horiz && ev.key === "ArrowLeft") || (!horiz && ev.key === "ArrowUp")) {
          ev.preventDefault();
          commitRatio(getRatio(rec.node) - step);
        } else if ((horiz && ev.key === "ArrowRight") || (!horiz && ev.key === "ArrowDown")) {
          ev.preventDefault();
          commitRatio(getRatio(rec.node) + step);
        } else if (ev.key === "Home") {
          ev.preventDefault();
          commitRatio(0);
        } else if (ev.key === "End") {
          ev.preventDefault();
          commitRatio(1);
        } else if (ev.key === "Enter") {
          ev.preventDefault();
          commitRatio(rec.node.initRatio);
        }
      },
      { signal: sig },
    );

    root.append(el);
    sashes.set(splitNode.key, rec);
    return rec;
  };

  /**
   * @param {string} key
   * @param {ActiveSash} s
   * @param {number} rw
   * @param {number} rh
   * @returns {import("../ar/model.d.ts").SashDescriptor}
   */
  const toSashDesc = (key, s, rw, rh) => {
    const isX = s.node.axis === "x";
    const dim = isX ? rw : rh;
    const cross = isX ? rh : rw;
    const originPx = (s.originPct / 100) * dim;
    const spanPx = Math.max(1, (s.spanPct / 100) * dim);
    const minRatio = clamp(s.node.min / spanPx, 0.08, 0.48);
    return {
      id: key,
      axis: s.node.axis,
      pos: (s.posPct / 100) * dim,
      start: (s.startPct / 100) * cross,
      end: (s.endPct / 100) * cross,
      minPos: originPx + minRatio * spanPx,
      maxPos: originPx + (1 - minRatio) * spanPx,
    };
  };

  /**
   * @param {ActiveSash} sRec
   * @param {number} nextPosPx
   * @param {number} rw
   * @param {number} rh
   */
  const applySashPosPx = (sRec, nextPosPx, rw, rh) => {
    const dim = sRec.node.axis === "x" ? rw : rh;
    const originPx = (sRec.originPct / 100) * dim;
    const sp = Math.max(1, (sRec.spanPct / 100) * dim);
    const minRatio = clamp(sRec.node.min / sp, 0.08, 0.48);
    const clamped = clamp((nextPosPx - originPx) / sp, minRatio, 1 - minRatio);
    const fixed = getFixed(sRec.node);
    if (fixed) {
      const px = Math.max(
        1,
        Math.round((fixed.side === "a" ? clamped : 1 - clamped) * sp * 10) / 10,
      );
      savedFixed.set(sRec.node.key, { side: fixed.side, size: `${px}px` });
    } else {
      savedRatios.set(sRec.node.key, clamped);
    }
  };

  /**
   * Ensure a flat `<div data-lay-junction="T|X">` 2D drag handle exists for `cluster`.
   * @param {string} keyId
   * @param {import("../ar/model.d.ts").JunctionCluster} cluster
   * @returns {ActiveJunction}
   */
  const ensureJunction = (keyId, cluster) => {
    const existing = junctions.get(keyId);
    if (existing) {
      existing.cluster = cluster;
      existing.el.dataset.layJunction = cluster.kind;
      return existing;
    }

    const ctrl = new AbortController();
    const sig = AbortSignal.any([rootCtrl.signal, ctrl.signal]);
    const el = /** @type {HTMLElement} */ (
      lmn("div", {
        role: "separator",
        "data-lay-junction": cluster.kind,
        "aria-label": `Resize ${cluster.kind}-junction`,
      })
    );

    /** @type {ActiveJunction} */
    const rec = { el, ctrl, cluster };
    let draggingJunction = false;
    let baseCluster = cluster;
    let accDx = 0;
    let accDy = 0;

    /** @param {boolean} on */
    const setCoupledActive = (on) => {
      for (const s of [...rec.cluster.xSashes, ...rec.cluster.ySashes]) {
        const sRec = sashes.get(s.id);
        if (sRec) {
          if (on) sRec.el.dataset.active = "true";
          else delete sRec.el.dataset.active;
        }
      }
    };

    const endJunctionDrag = () => {
      draggingJunction = false;
      globalThis.removeEventListener?.("pointerup", endJunctionDrag);
      globalThis.removeEventListener?.("pointercancel", endJunctionDrag);
      setCoupledActive(el.matches(":hover"));
    };

    el.addEventListener("pointerenter", () => setCoupledActive(true), { signal: sig });
    el.addEventListener(
      "pointerleave",
      () => {
        if (!draggingJunction) setCoupledActive(false);
      },
      { signal: sig },
    );

    gesture(
      el,
      {
        onActivate() {
          draggingJunction = true;
          baseCluster = rec.cluster;
          accDx = 0;
          accDy = 0;
          setCoupledActive(true);
          globalThis.addEventListener?.("pointerup", endJunctionDrag, { signal: sig });
          globalThis.addEventListener?.("pointercancel", endJunctionDrag, { signal: sig });
        },
        onPan({ dx, dy }) {
          const rw = Math.max(1, root.clientWidth);
          const rh = Math.max(1, root.clientHeight);
          accDx += dx;
          accDy += dy;
          const res = solveJunction(baseCluster, accDx, accDy);
          for (const [key, nextPosPx] of Object.entries(res.positions)) {
            const sRec = sashes.get(key);
            if (sRec) applySashPosPx(sRec, nextPosPx, rw, rh);
          }
          renderTiling();
          emitLayout();
        },
        onReset() {
          if (!sashCfg.resetOnDblClick) return;
          for (const s of [...rec.cluster.xSashes, ...rec.cluster.ySashes]) {
            savedFixed.delete(s.id);
            savedRatios.delete(s.id);
          }
          renderTiling();
          emitLayout();
        },
      },
      { signal: sig, deadzone: 0, stopPropagation: true },
    );

    root.append(el);
    junctions.set(keyId, rec);
    return rec;
  };

  /**
   * Solve normalized `[0..100%]` bounds for active tiled leaves and position `<div data-lay-sash>` bars.
   */
  const renderTiling = () => {
    leafRects.clear();
    const rawTree = viewTrees.get(activeView);
    if (!rawTree) {
      delete root.dataset.tiled;
      clearSashes();
      for (const entry of mounted.values()) clearTiledStyles(entry.host);
      return;
    }

    /** @type {Set<string>} */
    const activeTiledIds = new Set();
    for (const [id, entry] of mounted.entries()) {
      const ds = entry.host.dataset;
      if (ds.minimized !== "true" && ds.tabHidden !== "true" && ds.free !== "true") {
        activeTiledIds.add(id);
      } else if (ds.free !== "true") {
        clearTiledStyles(entry.host);
      }
    }

    root.dataset.tiled = "true";
    if (zoomedPane && mounted.has(zoomedPane)) {
      root.dataset.zoomed = zoomedPane;
      clearSashes();
      for (const [id, entry] of mounted.entries()) {
        if (id === zoomedPane) {
          entry.host.dataset.zoomed = "true";
          const st = entry.host.style;
          st.setProperty("--lay-x", "0%");
          st.setProperty("--lay-y", "0%");
          st.setProperty("--lay-w", "100%");
          st.setProperty("--lay-h", "100%");
          leafRects.set(id, { x: 0, y: 0, w: 100, h: 100 });
        } else {
          delete entry.host.dataset.zoomed;
        }
      }
      return;
    }
    delete root.dataset.zoomed;
    for (const entry of mounted.values()) delete entry.host.dataset.zoomed;
    const solved = filterTree(rawTree, (id) => activeTiledIds.has(id));
    /** @type {Set<string>} */
    const liveSashKeys = new Set();
    let hasFixed = false;
    /** @type {Set<string>} */
    const pinnedIds = new Set();

    /**
     * @param {SplitNode | null} node
     * @param {number} x
     * @param {number} y
     * @param {number} w
     * @param {number} h
     */
    const walk = (node, x, y, w, h) => {
      if (!node) return;
      if (node.kind === "leaf") {
        const entry = mounted.get(node.id);
        if (entry) {
          const st = entry.host.style;
          st.setProperty("--lay-x", fmtPct(x));
          st.setProperty("--lay-y", fmtPct(y));
          st.setProperty("--lay-w", fmtPct(w));
          st.setProperty("--lay-h", fmtPct(h));
          st.setProperty("--lay-xp", fmtNum(x));
          st.setProperty("--lay-yp", fmtNum(y));
          st.setProperty("--lay-wp", fmtNum(w));
          st.setProperty("--lay-hp", fmtNum(h));
          leafRects.set(node.id, { x, y, w, h });
        }
        return;
      }

      liveSashKeys.add(node.key);
      const sash = ensureSash(node);
      const fixed = getFixed(node);
      if (fixed) {
        hasFixed = true;
        const pinnedChild = fixed.side === "a" ? node.a : node.b;
        if (pinnedChild.kind === "leaf") pinnedIds.add(pinnedChild.id);
      }
      const spanPx = Math.max(
        1,
        (node.axis === "x" ? root.clientWidth : root.clientHeight) *
          ((node.axis === "x" ? w : h) / 100),
      );
      const r = resolveRatio(node, spanPx);

      if (node.axis === "x") {
        const wA = w * r;
        sash.originPct = x;
        sash.spanPct = w;
        sash.posPct = x + wA;
        sash.startPct = y;
        sash.endPct = y + h;
        sash.el.style.setProperty("--lay-sp", fmtNum(x + wA));
        sash.el.style.setProperty("--lay-ss", fmtNum(y));
        sash.el.style.setProperty("--lay-sl", fmtNum(h));
        sash.el.setAttribute("aria-valuenow", String(Math.round(r * 100)));
        walk(node.a, x, y, wA, h);
        walk(node.b, x + wA, y, w - wA, h);
      } else {
        const hA = h * r;
        sash.originPct = y;
        sash.spanPct = h;
        sash.posPct = y + hA;
        sash.startPct = x;
        sash.endPct = x + w;
        sash.el.style.setProperty("--lay-sp", fmtNum(y + hA));
        sash.el.style.setProperty("--lay-ss", fmtNum(x));
        sash.el.style.setProperty("--lay-sl", fmtNum(w));
        sash.el.setAttribute("aria-valuenow", String(Math.round(r * 100)));
        walk(node.a, x, y, w, hA);
        walk(node.b, x, y + hA, w, h - hA);
      }
    };

    walk(solved, 0, 0, 100, 100);
    for (const [id, entry] of mounted.entries()) {
      if (pinnedIds.has(id)) entry.host.dataset.pinned = "true";
      else delete entry.host.dataset.pinned;
    }

    for (const [k, s] of sashes.entries()) {
      if (!liveSashKeys.has(k)) {
        s.ctrl.abort();
        s.el.remove();
        sashes.delete(k);
      }
    }

    const rootW = Math.max(1, root.clientWidth);
    const rootH = Math.max(1, root.clientHeight);
    /** @type {import("../ar/model.d.ts").SashDescriptor[]} */
    const sashDescs = [];
    for (const [k, s] of sashes.entries()) {
      sashDescs.push(toSashDesc(k, s, rootW, rootH));
    }
    const foundJunctions = sashCfg.junctions ? findJunctions(sashDescs, 2) : [];
    /** @type {Set<string>} */
    const liveJunctionIds = new Set();
    for (let i = 0; i < foundJunctions.length; i += 1) {
      const c = foundJunctions[i];
      const keyId = [...c.xSashes, ...c.ySashes]
        .map((s) => s.id)
        .sort()
        .join("|");
      liveJunctionIds.add(keyId);
      const j = ensureJunction(keyId, c);
      j.el.style.setProperty("--lay-jx", fmtNum((c.x / rootW) * 100));
      j.el.style.setProperty("--lay-jy", fmtNum((c.y / rootH) * 100));
    }
    for (const [id, j] of junctions.entries()) {
      if (!liveJunctionIds.has(id)) {
        j.ctrl.abort();
        j.el.remove();
        junctions.delete(id);
      }
    }
    if (hasFixed && !fixedRo && hintsFeatures().resizeObserver && !rootCtrl.signal.aborted) {
      fixedRo = new ResizeObserver(() => renderTiling());
      fixedRo.observe(root);
    } else if (!hasFixed && fixedRo) {
      fixedRo.disconnect();
      fixedRo = null;
    }
  };

  /**
   * Imperatively split `targetId` in `dir` to dock `paneId` at `ratio`.
   * @param {string} targetId
   * @param {string} paneId
   * @param {import("../layar.d.ts").SplitDir} dir
   * @param {number | string} [ratio]
   */
  const splitPane = (targetId, paneId, dir, ratio) => {
    if (!SPLIT_DIRS.has(dir)) {
      throw new TypeError(`lay: stage.split() invalid direction "${String(dir)}"`);
    }
    if (!targetId || !paneId || targetId === paneId) {
      throw new TypeError("lay: stage.split(targetId, paneId, dir) requires two distinct pane IDs");
    }
    if (rootCtrl.signal.aborted || !activeView) return;

    const viewDef = spec.views[activeView];
    if (!viewDef[paneId]) {
      viewDef[paneId] = { index: Object.keys(viewDef).length };
      mountPane(paneId, viewDef[paneId], null, null);
    }

    let base = viewTrees.get(activeView) ?? null;
    if (!base) {
      const ids = [...mounted.keys()].filter((id) => id !== paneId);
      base = { kind: "leaf", id: ids[0] };
      for (let i = 1; i < ids.length; i += 1) {
        [base] = insertSplitLeaf(
          base,
          ids[i - 1],
          ids[i],
          "right",
          0.5,
          120,
          `${activeView}:auto:${ids[i - 1]}:${ids[i]}`,
        );
      }
    } else {
      base = filterTree(base, (id) => id !== paneId) ?? { kind: "leaf", id: targetId };
    }

    const key = `${activeView}:${targetId}:${paneId}:${dir}`;
    const firstNew = dir === "left" || dir === "up";
    const fixed =
      typeof ratio === "string" && parseUnitPx(ratio) !== null
        ? /** @type {{ side: "a" | "b", size: string }} */ ({
            side: firstNew ? "a" : "b",
            size: ratio,
          })
        : null;
    const r = clamp(typeof ratio === "number" && Number.isFinite(ratio) ? ratio : 0.5, 0.1, 0.9);
    if (fixed) savedFixed.set(key, fixed);
    else {
      savedFixed.delete(key);
      savedRatios.set(key, r);
    }
    const min = typeof viewDef[paneId].min === "number" ? Number(viewDef[paneId].min) : 120;
    const [updated, hit] = insertSplitLeaf(base, targetId, paneId, dir, r, min, key, fixed);
    if (hit) {
      pushHistory();
      viewTrees.set(activeView, updated);
      renderTiling();
      emitLayout();
    }
  };

  /**
   * Promote `paneId` into adjacent space in `dir` by rotating the nearest perpendicular split.
   * @param {string} paneId
   * @param {import("../layar.d.ts").SplitDir} dir
   * @returns {boolean}
   */
  const expandPane = (paneId, dir) => {
    if (!SPLIT_DIRS.has(dir)) {
      throw new TypeError(`lay: stage.expand() invalid direction "${String(dir)}"`);
    }
    if (rootCtrl.signal.aborted || !activeView) return false;
    const tree = viewTrees.get(activeView);
    if (!tree) return false;
    const [updated, moved] = expandSplitLeaf(tree, paneId, dir);
    if (!moved) return false;
    pushHistory();
    viewTrees.set(activeView, updated);
    renderTiling();
    emitLayout();
    return true;
  };

  /**
   * Swap two panes' positions in the active split tree without remounting.
   * @param {string} a
   * @param {string} b
   * @returns {boolean}
   */
  const swapPanes = (a, b) => {
    if (rootCtrl.signal.aborted || !activeView || a === b) return false;
    const tree = viewTrees.get(activeView);
    if (!tree || !hasLeaf(tree, a) || !hasLeaf(tree, b)) return false;
    pushHistory();
    viewTrees.set(activeView, swapSplitLeaves(tree, a, b));
    renderTiling();
    emitLayout();
    return true;
  };

  /** Reset custom sash ratios, expansions, and swaps for the active view. */
  const resetLayout = () => {
    if (rootCtrl.signal.aborted || !activeView) return;
    pushHistory();
    zoomedPane = null;
    savedFixed.clear();
    savedRatios.clear();
    leafRects.clear();
    undoStack.length = 0;
    redoStack.length = 0;
    zoomedPane = null;
    savedFixed.clear();
    viewTrees.delete(activeView);
    applyView(activeView);
    emitLayout();
  };

  /** Equalize all split ratios in the active view to 0.5 without changing topology. */
  const equalizeLayout = () => {
    if (rootCtrl.signal.aborted || !activeView) return;
    const tree = viewTrees.get(activeView);
    if (!tree) return;
    pushHistory();
    setTreeRatios(tree, savedRatios, 0.5, getFixed);
    renderTiling();
    emitLayout();
  };

  /**
   * Start a magnetic drag-to-dock session for `paneId` from a `pointerdown` event.
   * @param {string} paneId
   * @param {PointerEvent} startEv
   */
  const dockPane = (paneId, startEv) => {
    if (rootCtrl.signal.aborted || !startEv || startEv.button !== 0) return;
    startEv.preventDefault();
    if (!dropGhost)
      dropGhost = /** @type {HTMLDivElement} */ (lmn("div", { class: "lay-drop-ghost" }));
    if (!dropGhost.parentElement) root.append(dropGhost);
    /** @type {import("../layar.d.ts").HitTestResult | null} */
    let lastHit = null;
    const dragCtrl = new AbortController();
    const onAbort = () => {
      dragCtrl.abort();
      if (dropGhost) dropGhost.style.display = "none";
    };
    rootCtrl.signal.addEventListener("abort", onAbort, { once: true });

    const onMove = (/** @type {PointerEvent} */ ev) => {
      const hit = hitTest(ev.clientX, ev.clientY);
      if (!hit || hit.paneId === paneId) {
        lastHit = null;
        if (dropGhost) dropGhost.style.display = "none";
        return;
      }
      lastHit = hit;
      const { x, y, w, h } = hit.rect;
      const gx = hit.zone === "right" ? x + w * 0.5 : x;
      const gy = hit.zone === "down" ? y + h * 0.5 : y;
      const gw = hit.zone === "left" || hit.zone === "right" ? w * 0.5 : w;
      const gh = hit.zone === "up" || hit.zone === "down" ? h * 0.5 : h;
      if (dropGhost) {
        dropGhost.style.display = "block";
        dropGhost.style.left = `${gx}%`;
        dropGhost.style.top = `${gy}%`;
        dropGhost.style.width = `${gw}%`;
        dropGhost.style.height = `${gh}%`;
      }
    };

    const onUp = () => {
      rootCtrl.signal.removeEventListener("abort", onAbort);
      dragCtrl.abort();
      if (dropGhost) dropGhost.style.display = "none";
      if (!lastHit || lastHit.paneId === paneId) return;
      if (lastHit.zone === "center") swapPanes(paneId, lastHit.paneId);
      else splitPane(lastHit.paneId, paneId, lastHit.zone, 0.5);
    };

    window.addEventListener("pointermove", onMove, { signal: dragCtrl.signal });
    window.addEventListener("pointerup", onUp, { signal: dragCtrl.signal, once: true });
  };

  /**
   * Pin `paneId` to a fixed CSS length (`"220px"` / `"16rem"`), toggle current size, or unpin with `null`.
   * @param {string} paneId
   * @param {string | null} [size]
   * @returns {boolean}
   */
  const pinPane = (paneId, size) => {
    if (rootCtrl.signal.aborted || !activeView) return false;
    const tree = viewTrees.get(activeView);
    if (!tree) return false;
    const owner = findOwnerSplit(tree, paneId);
    if (!owner) return false;
    const curFixed = getFixed(owner.node);
    const shouldUnpin = size === null || (size === undefined && curFixed?.side === owner.side);
    if (shouldUnpin) {
      pushHistory();
      const box = root.getBoundingClientRect();
      const spanPx = owner.node.axis === "x" ? box.width : box.height;
      savedRatios.set(owner.node.key, resolveRatio(owner.node, spanPx));
      savedFixed.set(owner.node.key, null);
      renderTiling();
      emitLayout();
      return true;
    }
    let nextSize = size;
    if (nextSize === undefined) {
      const host = mounted.get(paneId)?.host;
      if (!host) return false;
      const px = Math.max(
        owner.node.min,
        Math.round(owner.node.axis === "x" ? host.clientWidth : host.clientHeight),
      );
      nextSize = `${px}px`;
    }
    if (parseUnitPx(nextSize) === null) return false;
    pushHistory();
    savedFixed.set(owner.node.key, { side: owner.side, size: nextSize });
    renderTiling();
    emitLayout();
    return true;
  };

  /**
   * Toggle zoom/maximize on `paneId` (or unzoom when omitted/matching).
   * @param {string | null} [paneId]
   * @returns {string | null}
   */
  const zoomPane = (paneId) => {
    if (rootCtrl.signal.aborted || !activeView) return null;
    const next =
      !paneId || zoomedPane === paneId ? null : mounted.has(paneId) ? paneId : zoomedPane;
    if (next === zoomedPane) return zoomedPane;
    pushHistory();
    zoomedPane = next;
    renderTiling();
    emitLayout();
    return zoomedPane;
  };

  /**
   * Move focus to the nearest adjacent tiled pane in `dir`.
   * @param {import("../layar.d.ts").SplitDir} dir
   * @param {string} [fromId]
   * @returns {string | null}
   */
  const focusDir = (dir, fromId) => {
    if (!SPLIT_DIRS.has(dir)) {
      throw new TypeError(`lay: stage.focus() invalid direction "${String(dir)}"`);
    }
    if (rootCtrl.signal.aborted || leafRects.size === 0) return null;
    let srcId = fromId && leafRects.has(fromId) ? fromId : null;
    if (!srcId) {
      const ae = globalThis.document?.activeElement;
      const host = ae instanceof Element ? ae.closest("section[data-pane]") : null;
      const hid = host instanceof HTMLElement ? host.dataset.pane : undefined;
      if (hid && leafRects.has(hid)) srcId = hid;
    }
    if (!srcId) srcId = leafRects.keys().next().value ?? null;
    if (!srcId) return null;
    const src = leafRects.get(srcId);
    if (!src) return null;

    const scx = src.x + src.w / 2;
    const scy = src.y + src.h / 2;
    let bestId = /** @type {string | null} */ (null);
    let bestScore = Number.POSITIVE_INFINITY;

    for (const [id, r] of leafRects.entries()) {
      if (id === srcId) continue;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      let primary = -1;
      let secondary = 0;
      if (dir === "right" && r.x >= src.x + src.w - 0.5) {
        primary = Math.max(0, r.x - (src.x + src.w));
        secondary = Math.abs(cy - scy);
      } else if (dir === "left" && r.x + r.w <= src.x + 0.5) {
        primary = Math.max(0, src.x - (r.x + r.w));
        secondary = Math.abs(cy - scy);
      } else if (dir === "down" && r.y >= src.y + src.h - 0.5) {
        primary = Math.max(0, r.y - (src.y + src.h));
        secondary = Math.abs(cx - scx);
      } else if (dir === "up" && r.y + r.h <= src.y + 0.5) {
        primary = Math.max(0, src.y - (r.y + r.h));
        secondary = Math.abs(cx - scx);
      }
      if (primary < 0) continue;
      const score = primary * 10 + secondary;
      if (score < bestScore) {
        bestScore = score;
        bestId = id;
      }
    }

    if (!bestId) return null;
    const target = mounted.get(bestId)?.host;
    if (target) {
      if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
      root.dataset.focused = bestId;
    }
    return bestId;
  };

  /**
   * Map viewport coordinates to a tiled pane and magnetic drop zone.
   * @param {number} clientX
   * @param {number} clientY
   * @returns {import("../layar.d.ts").HitTestResult | null}
   */
  const hitTest = (clientX, clientY) => {
    if (rootCtrl.signal.aborted || leafRects.size === 0) return null;
    const box = root.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return null;
    const px = ((clientX - box.left) / box.width) * 100;
    const py = ((clientY - box.top) / box.height) * 100;
    if (px < 0 || px > 100 || py < 0 || py > 100) return null;

    for (const [paneId, r] of leafRects.entries()) {
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
        const lx = r.w > 0 ? (px - r.x) / r.w : 0.5;
        const ly = r.h > 0 ? (py - r.y) / r.h : 0.5;
        const edges = /** @type {Array<[import("../layar.d.ts").SplitDir, number]>} */ ([
          ["left", lx],
          ["right", 1 - lx],
          ["up", ly],
          ["down", 1 - ly],
        ]);
        edges.sort((a, b) => a[1] - b[1]);
        const zone = edges[0][1] < 0.25 ? edges[0][0] : "center";
        return { paneId, zone, rect: { ...r } };
      }
    }
    return null;
  };

  /** @returns {import("../layar.d.ts").LayoutSnapshot} */
  const serializeLayout = () => {
    /** @type {Record<string, import("../layar.d.ts").SerializedSplitNode>} */
    const trees = {};
    for (const [vName, tree] of viewTrees.entries()) {
      if (tree) trees[vName] = encodeSplitTree(tree, getRatio, getFixed);
    }
    /** @type {Record<string, { x?: string, y?: string, w?: string, h?: string }>} */
    const free = {};
    /** @type {string[]} */
    const minimized = [];
    for (const [id, entry] of mounted.entries()) {
      const ds = entry.host.dataset;
      if (ds.free === "true") {
        const st = entry.host.style;
        free[id] = {
          x: st.getPropertyValue("--lay-x").trim() || undefined,
          y: st.getPropertyValue("--lay-y").trim() || undefined,
          w: st.getPropertyValue("--lay-w").trim() || undefined,
          h: st.getPropertyValue("--lay-h").trim() || undefined,
        };
      }
      if (ds.minimized === "true") minimized.push(id);
    }
    return {
      v: 1,
      view: activeView,
      trees,
      ...(Object.keys(free).length > 0 ? { free } : {}),
      ...(minimized.length > 0 ? { minimized } : {}),
      ...(zoomedPane ? { zoomed: zoomedPane } : {}),
    };
  };

  /**
   * Validate, reconcile, and apply a serialized layout snapshot.
   * @param {import("../layar.d.ts").LayoutSnapshot} snap
   * @returns {boolean}
   */
  const restoreLayout = (snap) => {
    if (
      rootCtrl.signal.aborted ||
      !snap ||
      typeof snap !== "object" ||
      snap.v !== 1 ||
      !snap.trees ||
      typeof snap.trees !== "object"
    ) {
      return false;
    }

    savedFixed.clear();
    savedRatios.clear();
    viewTrees.clear();

    for (const [vName, rawTree] of Object.entries(snap.trees)) {
      if (UNSAFE_KEYS.has(vName) || !spec.views[vName]) continue;
      const viewDef = spec.views[vName];
      let decoded = decodeSplitTree(rawTree, vName, viewDef, "0");
      if (!decoded) continue;

      // Reconcile newly added panes present in spec.views[vName] but absent in saved tree
      const present = new Set();
      collectLeaves(decoded, present);
      const declared = /** @type {Array<[string, import("../layar.d.ts").PanePlacement]>} */ (
        Object.entries(viewDef).filter(
          ([k, v]) => !UNSAFE_KEYS.has(k) && v !== undefined && !present.has(k),
        )
      ).sort((a, b) => (a[1].index ?? 9999) - (b[1].index ?? 9999));

      for (const [id, p] of declared) {
        const dir =
          typeof p.split === "string" && SPLIT_DIRS.has(p.split)
            ? /** @type {import("../layar.d.ts").SplitDir} */ (p.split)
            : "right";
        const anchor =
          typeof p.of === "string" && present.has(p.of)
            ? p.of
            : ([...present][present.size - 1] ?? id);
        const defRatio = typeof p.ratio === "number" ? p.ratio : 0.5;
        const min = typeof p.min === "number" && p.min >= 0 ? p.min : 120;
        const [nextTree, hit] = insertSplitLeaf(
          decoded,
          anchor,
          id,
          dir,
          defRatio,
          min,
          `${vName}:adopt:${id}`,
        );
        if (hit) {
          decoded = nextTree;
          present.add(id);
        }
      }
      viewTrees.set(vName, decoded);
    }

    const viewNames = Object.keys(spec.views);
    const targetView =
      typeof snap.view === "string" && spec.views[snap.view]
        ? snap.view
        : activeView && spec.views[activeView]
          ? activeView
          : viewNames[0];

    zoomedPane =
      typeof snap.zoomed === "string" && !UNSAFE_KEYS.has(snap.zoomed) ? snap.zoomed : null;
    if (targetView) applyView(targetView);

    const freeMap = snap.free && typeof snap.free === "object" ? snap.free : {};
    const minSet = new Set(Array.isArray(snap.minimized) ? snap.minimized : []);
    for (const [id, entry] of mounted.entries()) {
      const f = !UNSAFE_KEYS.has(id) ? freeMap[id] : undefined;
      if (f && typeof f === "object") {
        entry.host.dataset.free = "true";
        if (typeof f.x === "string") entry.host.style.setProperty("--lay-x", f.x);
        if (typeof f.y === "string") entry.host.style.setProperty("--lay-y", f.y);
        if (typeof f.w === "string") entry.host.style.setProperty("--lay-w", f.w);
        if (typeof f.h === "string") entry.host.style.setProperty("--lay-h", f.h);
      } else {
        delete entry.host.dataset.free;
      }
      if (minSet.has(id)) entry.host.dataset.minimized = "true";
      else delete entry.host.dataset.minimized;
    }

    if (zoomedPane && !mounted.has(zoomedPane)) zoomedPane = null;
    renderTiling();
    emitLayout();
    return true;
  };

  /** @returns {boolean} */
  const undoLayout = () => {
    if (rootCtrl.signal.aborted || undoStack.length === 0) return false;
    const prev = undoStack.pop();
    if (!prev) return false;
    redoStack.push(serializeLayout());
    historyLocked = true;
    const ok = restoreLayout(prev);
    historyLocked = false;
    return ok;
  };

  /** @returns {boolean} */
  const redoLayout = () => {
    if (rootCtrl.signal.aborted || redoStack.length === 0) return false;
    const next = redoStack.pop();
    if (!next) return false;
    undoStack.push(serializeLayout());
    historyLocked = true;
    const ok = restoreLayout(next);
    historyLocked = false;
    return ok;
  };

  const fitOpt = options.fit;
  const syncFit = () => {
    if (!fitOpt || fitOpt === "contain" || rootCtrl.signal.aborted) return;
    const rect = root.getBoundingClientRect();
    const top = Math.max(0, Math.round(rect.top + (globalThis.scrollY || 0)));
    const left = Math.max(0, Math.round(rect.left));
    const delta = typeof fitOpt === "function" ? fitOpt({ top, left }) : undefined;
    const dw = typeof delta?.w === "number" && Number.isFinite(delta.w) ? Math.round(delta.w) : 0;
    const dh = typeof delta?.h === "number" && Number.isFinite(delta.h) ? Math.round(delta.h) : 0;
    root.dataset.fit = "viewport";
    root.style.setProperty("--lay-top", `${top}px`);
    root.style.setProperty("--lay-fit-w", `${dw}px`);
    root.style.setProperty("--lay-fit-h", `${dh}px`);
  };

  if (fitOpt && fitOpt !== "contain" && !rootCtrl.signal.aborted) {
    root.dataset.fit = "viewport";
    globalThis.addEventListener?.("resize", syncFit, { passive: true, signal: rootCtrl.signal });
    if (hintsFeatures().resizeObserver) {
      fitRo = new ResizeObserver(syncFit);
      const docEl = globalThis.document?.documentElement;
      if (docEl) fitRo.observe(docEl);
    }
    loopFrame(syncFit, { priority: "high", signal: rootCtrl.signal });
  }

  const syncResizeObserver = () => {
    const multiView = Object.keys(spec.views).length > 1;
    if (multiView && !ro && hintsFeatures().resizeObserver) {
      ro = new ResizeObserver(() => {
        const cssView = getComputedStyle(root).getPropertyValue("--lay-view").trim();
        if (cssView && cssView !== activeView && spec.views[cssView]) {
          transitionView(cssView);
        }
      });
      ro.observe(root);
    } else if (!multiView && ro) {
      ro.disconnect();
      ro = null;
    }
  };

  /** @param {MountedPane} entry */
  const teardownEntry = (entry) => {
    lanesRo?.unobserve(entry.host);
    dirtyLanes.delete(entry.host);
    entry.unwatch?.();
    entry.unwatch = null;
    if (entry.killed) killedCount = Math.max(0, killedCount - 1);
    else if (entry.visible) visibleCount = Math.max(0, visibleCount - 1);
    else hibernatedCount = Math.max(0, hibernatedCount - 1);
    entry.ctrl.abort();
    entry.refreshers?.clear();
    entry.wakeListeners?.clear();
    entry.inspectors?.clear();
  };

  /**
   * @param {string} paneId
   * @param {import("../layar.d.ts").PanePlacement} viewOpts
   * @param {Map<string, HTMLElement> | null} existingHosts
   * @param {DocumentFragment | null} batchFrag
   */
  const mountPane = (paneId, viewOpts, existingHosts, batchFrag) => {
    if (rootCtrl.signal.aborted) return;
    const paneSpec = spec.panes[paneId] ?? {};
    const mountTarget = paneSpec.mount;
    const existing = mounted.get(paneId);

    if (existing && !existing.killed && existing.mountRef === mountTarget) {
      for (const k of Object.keys(existing.viewProxy)) {
        if (!(k in viewOpts)) delete existing.viewProxy[k];
      }
      Object.assign(existing.viewProxy, viewOpts);
      applyOrder(existing.host, viewOpts.index);
      return;
    }

    const host =
      existing?.host ??
      existingHosts?.get(paneId) ??
      /** @type {HTMLElement} */ (lmn("section", { "data-pane": paneId }));

    if (existing) {
      teardownEntry(existing);
      host.replaceChildren();
      mounted.delete(paneId);
    }

    applyOrder(host, viewOpts.index);
    host.dataset.visible = "true";
    delete host.dataset.phase;
    if (!host.parentElement) {
      if (batchFrag) batchFrag.append(host);
      else root.append(host);
    }

    const paneCtrl = new AbortController();
    const signal = paneCtrl.signal;

    const state = op.state(cloneSeedState(paneSpec.state), { signal });
    const view = op.state(/** @type {import("../layar.d.ts").PanePlacement} */ ({ ...viewOpts }), {
      signal,
    });

    /** @type {MountedPane} */
    const entry = {
      id: paneId,
      ctrl: paneCtrl,
      host,
      mountRef: mountTarget,
      viewProxy: view,
      visible: true,
      visState: null,
      statusBag: null,
      killed: false,
      killReason: null,
      refreshers: null,
      wakeListeners: null,
      inspectors: null,
      unwatch: null,
      refresh: async () => {
        if (!entry.refreshers || entry.refreshers.size === 0) return;
        await Promise.all([...entry.refreshers].map((fn) => fn()));
      },
    };

    mounted.set(paneId, entry);
    lanesRo?.observe(host);
    visibleCount += 1;
    if (hintsFeatures().intersectionObserver) ioActive = true;

    let firstWatch = true;
    entry.unwatch = watch(
      host,
      ({ visible: nextVis }) => {
        if (firstWatch) {
          firstWatch = false;
          return;
        }
        if (entry.killed || entry.ctrl.signal.aborted || nextVis === entry.visible) return;
        entry.visible = nextVis;
        if (nextVis) {
          visibleCount += 1;
          hibernatedCount = Math.max(0, hibernatedCount - 1);
        } else {
          visibleCount = Math.max(0, visibleCount - 1);
          hibernatedCount += 1;
        }
        entry.host.dataset.visible = String(nextVis);
        if (entry.visState) entry.visState.v = nextVis;
        setPaneAnimations(entry.host, !nextVis || loopPressure() >= 2);
        if (entry.wakeListeners) {
          for (const fn of entry.wakeListeners) fn(nextVis);
        }
      },
      { signal },
    );

    const bind = makeScopedBind(signal);
    const computed = makeScopedComputed(signal);

    /** @type {import("../layar.d.ts").PaneContext & {
     *   [ON_REFRESH]: (fn: () => Promise<void>) => void,
     *   [ON_WAKE]: (fn: (visible: boolean) => void) => void,
     *   [ON_INSPECT]: (name: string, fn: () => unknown) => void,
     * }} */
    const ctx = {
      id: paneId,
      host,
      state,
      scope,
      view,
      get visible() {
        if (!entry.visState) entry.visState = op.state({ v: entry.visible }, { signal });
        return entry.visState.v;
      },
      get status() {
        if (!entry.statusBag) {
          entry.statusBag = op.state(
            /** @type {import("../layar.d.ts").JobStatus} */ ({
              phase: "idle",
              busy: false,
              tick: 0,
              retries: 0,
              error: null,
            }),
            { signal },
          );
        }
        return entry.statusBag;
      },
      bind,
      computed,
      gesture: (handlers, gOpts) => {
        const sig = gOpts?.signal ? AbortSignal.any([signal, gOpts.signal]) : signal;
        return gesture(host, handlers, { ...gOpts, signal: sig });
      },
      split: (dir, otherId, ratio) => splitPane(paneId, otherId, dir, ratio),
      expand: (dir) => expandPane(paneId, dir),
      swap: (otherId) => swapPanes(paneId, otherId),
      zoom: () => zoomPane(paneId),
      pin: (size) => pinPane(paneId, size),
      dock: (ev) => dockPane(paneId, ev),
      focus: (dir) => focusDir(dir, paneId),
      signal,
      refresh: entry.refresh,
      [ON_REFRESH]: (fn) => {
        if (!entry.refreshers) entry.refreshers = new Set();
        entry.refreshers.add(fn);
      },
      [ON_WAKE]: (fn) => {
        if (!entry.wakeListeners) entry.wakeListeners = new Set();
        entry.wakeListeners.add(fn);
      },
      [ON_INSPECT]: (name, fn) => {
        if (!entry.inspectors) entry.inspectors = new Map();
        entry.inspectors.set(name, fn);
      },
    };

    const rawHandlers = wiring[paneId];
    if (rawHandlers && paneId !== "$scope") {
      const list = Array.isArray(rawHandlers) ? rawHandlers : [rawHandlers];
      for (let i = 0; i < list.length; i += 1) {
        /** @type {import("../layar.d.ts").PaneTask} */ (list[i])(ctx);
      }
    }

    if (!mountTarget || signal.aborted) return;

    if (isStageSpec(mountTarget)) {
      const nested = lay(mountTarget, undefined, { signal, _parentScope: scope });
      host.replaceChildren(nested);
    } else if (typeof mountTarget === "function") {
      const out = mountTarget(ctx);
      if (out instanceof Element) host.replaceChildren(out);
      else if (typeof out === "function") {
        signal.addEventListener("abort", () => out(), { once: true });
      }
    }
  };

  /** @param {string} nextView */
  const applyView = (nextView) => {
    const viewDef = spec.views[nextView];
    if (!viewDef || rootCtrl.signal.aborted) return;
    const prevView = activeView;
    activeView = nextView;
    root.dataset.view = nextView;
    if (booted && options.announce && nextView !== prevView) {
      lmn.announce(`View: ${nextView}`);
    }

    const activePaneIds = new Set(Object.keys(viewDef).filter((k) => !UNSAFE_KEYS.has(k)));

    for (const [id, entry] of mounted.entries()) {
      if (!activePaneIds.has(id)) {
        teardownEntry(entry);
        entry.host.remove();
        mounted.delete(id);
      }
    }

    /** @type {Map<string, HTMLElement>} */
    const existingHosts = new Map();
    for (let i = 0; i < root.children.length; i += 1) {
      const ch = /** @type {HTMLElement} */ (root.children[i]);
      if (ch.dataset?.pane) existingHosts.set(ch.dataset.pane, ch);
    }

    const batchFrag = document.createDocumentFragment();
    for (const id of activePaneIds) {
      mountPane(
        id,
        /** @type {import("../layar.d.ts").PanePlacement} */ (viewDef[id] ?? {}),
        existingHosts,
        batchFrag,
      );
    }
    if (batchFrag.childNodes.length > 0) root.append(batchFrag);

    if (!viewTrees.has(nextView)) {
      viewTrees.set(nextView, buildDeclarativeTree(nextView, viewDef));
    }
    syncFit();
    renderTiling();
  };

  /** @param {string} nextView */
  const transitionView = (nextView) => {
    const doc = /** @type {Document & { startViewTransition?: (cb: () => void) => unknown }} */ (
      globalThis.document
    );
    if (
      options.transitions &&
      typeof doc?.startViewTransition === "function" &&
      !hintsFeatures().reducedMotion
    ) {
      doc.startViewTransition(() => applyView(nextView));
      return;
    }
    applyView(nextView);
  };

  /** @returns {import("../layar.d.ts").StageSnapshot} */
  const buildSnapshot = () => {
    /** @type {import("../layar.d.ts").PaneSnapshot[]} */
    const panes = [];
    for (const entry of mounted.values()) {
      /** @type {Record<string, unknown>} */
      const engines = {};
      if (entry.inspectors) {
        for (const [name, fn] of entry.inspectors) engines[name] = fn();
      }
      collectHostInspectors(entry.host, engines);
      panes.push({
        id: entry.id,
        phase: entry.killed ? "killed" : (entry.statusBag?.phase ?? "idle"),
        visible: entry.visible,
        killed: entry.killed,
        killReason: entry.killReason,
        animations: countPaneAnimations(entry.host),
        engines,
      });
    }
    const views = Object.keys(spec.views);
    return {
      view: activeView,
      views,
      counts: {
        total: Object.keys(spec.panes).length,
        mounted: mounted.size,
        visible: visibleCount,
        hibernated: hibernatedCount,
        killed: killedCount,
      },
      observers: {
        resize: ro !== null,
        intersection: ioActive,
      },
      pressure: loopPressure(),
      panes,
    };
  };

  const dispose = () => {
    if (ro) {
      ro.disconnect();
      ro = null;
    }
    if (lanesRo) {
      lanesRo.disconnect();
      lanesRo = null;
    }
    if (fitRo) {
      fitRo.disconnect();
      fitRo = null;
    }
    if (fixedRo) {
      fixedRo.disconnect();
      fixedRo = null;
    }
    if (dropGhost) {
      dropGhost.remove();
      dropGhost = null;
    }
    clearPointerGrips();
    cancelLanesFrame?.();
    cancelLanesFrame = null;
    dirtyLanes.clear();
    clearSashes();
    viewTrees.clear();
    savedRatios.clear();
    for (const entry of mounted.values()) {
      teardownEntry(entry);
      entry.host.remove();
    }
    mounted.clear();
    visibleCount = 0;
    hibernatedCount = 0;
    killedCount = 0;
    for (const off of [...pluginCleanups]) off();
    if (!rootCtrl.signal.aborted) rootCtrl.abort();
  };

  /** @type {Set<() => void>} */
  const pluginCleanups = new Set();

  /**
   * @param {import("../layar.d.ts").StagePlugin<TScope>} plugin
   * @returns {() => void}
   */
  const usePlugin = (plugin) => {
    if (rootCtrl.signal.aborted) return () => {};
    const cleanup = plugin(root);
    if (typeof cleanup !== "function") return () => {};
    let done = false;
    const off = () => {
      if (done) return;
      done = true;
      pluginCleanups.delete(off);
      cleanup();
    };
    pluginCleanups.add(off);
    return off;
  };

  root._teardown = dispose;

  // Synchronous boot
  if (!rootCtrl.signal.aborted) {
    syncResizeObserver();
    const viewNames = Object.keys(spec.views);
    const firstView = activeView && spec.views[activeView] ? activeView : viewNames[0];
    if (!options.layout || !restoreLayout(options.layout)) {
      if (firstView) applyView(firstView);
    }
    booted = true;
  }

  Object.defineProperties(root, {
    scope: { get: () => scope, enumerable: true },
    view: {
      get: () => activeView,
      set: (v) => {
        transitionView(String(v));
      },
      enumerable: true,
    },
    morph: {
      value: (
        /** @type {import("../layar.d.ts").StageSpec | ReadonlyArray<import("../layar.d.ts").StageSpec>} */ nextSources,
      ) => {
        if (rootCtrl.signal.aborted) return;
        const list = Array.isArray(nextSources) ? nextSources : [nextSources];
        spec = mergeSpecs(list);
        viewTrees.clear();
        syncResizeObserver();
        const viewNames = Object.keys(spec.views);
        const targetView = activeView && spec.views[activeView] ? activeView : viewNames[0];
        if (targetView) transitionView(targetView);
        else {
          clearSashes();
          delete root.dataset.tiled;
          for (const entry of mounted.values()) {
            teardownEntry(entry);
            entry.host.remove();
          }
          mounted.clear();
          activeView = "";
          delete root.dataset.view;
        }
      },
    },
    split: { value: splitPane },
    expand: { value: expandPane },
    swap: { value: swapPanes },
    reset: { value: resetLayout },
    equalize: { value: equalizeLayout },
    pin: { value: pinPane },
    dock: { value: dockPane },
    zoom: { value: zoomPane },
    focus: { value: focusDir },
    hitTest: { value: hitTest },
    serialize: { value: serializeLayout },
    restore: { value: restoreLayout },
    undo: { value: undoLayout },
    redo: { value: redoLayout },
    layout: { value: renderTiling },
    use: { value: usePlugin },
    refresh: {
      value: async (/** @type {string[]} */ ...paneIds) => {
        if (paneIds.length === 0) {
          throw new TypeError("lay: stage.refresh(...paneIds) requires at least one paneId");
        }
        await Promise.all(paneIds.map((id) => mounted.get(id)?.refresh()));
      },
    },
    kill: {
      value: (/** @type {string} */ paneId, /** @type {string | Error} */ reason) => {
        const msg =
          reason instanceof Error
            ? reason.message || reason.name
            : typeof reason === "string"
              ? reason.trim()
              : "";
        if (!msg) {
          throw new TypeError(
            "lay: stage.kill(paneId, reason) requires a non-empty string or Error",
          );
        }
        const entry = mounted.get(paneId);
        if (!entry || entry.killed) return;
        if (entry.visible) visibleCount = Math.max(0, visibleCount - 1);
        else hibernatedCount = Math.max(0, hibernatedCount - 1);
        entry.killed = true;
        entry.killReason = msg;
        killedCount += 1;
        entry.host.dataset.phase = "killed";
        setPaneAnimations(entry.host, true);
        if (entry.statusBag) {
          entry.statusBag.phase = "killed";
          entry.statusBag.busy = false;
          entry.statusBag.error = reason;
        }
        entry.ctrl.abort(reason instanceof Error ? reason : new Error(msg));
        entry.refreshers?.clear();
        entry.wakeListeners?.clear();
        if (options.announce) {
          lmn.announce(`Pane ${paneId} stopped: ${msg}`, { politeness: "assertive" });
        }
      },
    },
    [ON_INSPECT]: { value: () => buildSnapshot() },
    inspect: {
      value: (/** @type {import("../layar.d.ts").InspectOptions | undefined} */ opts) => {
        if (!opts) return buildSnapshot();
        const sig = opts.signal ? AbortSignal.any([rootCtrl.signal, opts.signal]) : rootCtrl.signal;
        const snap = op.state(buildSnapshot(), { signal: sig });
        const every = typeof opts.every === "number" && opts.every > 0 ? opts.every : 250;
        const maxTicks =
          typeof opts.maxTicks === "number" && opts.maxTicks >= 0
            ? opts.maxTicks
            : Number.POSITIVE_INFINITY;
        if (sig.aborted || maxTicks === 0) return snap;
        let ticks = 0;
        const iv = setInterval(() => {
          if (sig.aborted) {
            clearInterval(iv);
            return;
          }
          ticks += 1;
          Object.assign(snap, buildSnapshot());
          if (ticks >= maxTicks) clearInterval(iv);
        }, every);
        sig.addEventListener("abort", () => clearInterval(iv), { once: true });
        return snap;
      },
    },
    dispose: { value: dispose },
    [Symbol.dispose]: { value: dispose },
  });

  if (options.use && !rootCtrl.signal.aborted) {
    for (let i = 0; i < options.use.length; i += 1) usePlugin(options.use[i]);
  }

  return root;
}

/**
 * Return a cloned 16x16 stroke `<svg class="lay-icon">` built once via `lmn`.
 * Pass `paths` to register or override an icon at runtime.
 * @param {string} name
 * @param {readonly string[]} [paths]
 * @returns {SVGSVGElement}
 */
lay.icon = (name, paths) => {
  if (Array.isArray(paths)) {
    ICON_PATHS[name] = paths;
    iconCache.delete(name);
  }
  let tpl = iconCache.get(name);
  if (!tpl) {
    const list = ICON_PATHS[name] ?? [];
    tpl = /** @type {SVGSVGElement} */ (
      lmn(
        "svg",
        {
          class: "lay-icon",
          "aria-hidden": "true",
          viewBox: "0 0 16 16",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "1.5",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        },
        list.map((d) => lmn("path", { d })),
      )
    );
    iconCache.set(name, tpl);
  }
  return /** @type {SVGSVGElement} */ (tpl.cloneNode(true));
};

export { ensureLayarCss, LAY_EVT, lay as stage, setToken };
