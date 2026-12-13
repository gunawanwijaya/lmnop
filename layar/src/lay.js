// @ts-check
import {
  announce as a11yAnnounce,
  features as a11yFeatures,
  frame as a11yFrame,
  gesture as a11yGesture,
  pressure as a11yPressure,
  defineElement,
  watch,
} from "../../src/a11y.js";
import { lmn } from "../../src/dom.js";
import { op } from "../../src/op.js";

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SPLIT_DIRS = new Set(["left", "right", "up", "down"]);
const ON_REFRESH = Symbol.for("layar.onRefresh");
const ON_WAKE = Symbol.for("layar.wake");
const ON_INSPECT = Symbol.for("lmnop.inspect");

/** @param {unknown} v @returns {v is import("./layar.d.ts").StageSpec} */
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
 * @returns {import("../../src/lmnop.d.ts").BindFn}
 */
function makeScopedBind(signal) {
  return /** @type {import("../../src/lmnop.d.ts").BindFn} */ (
    (
      /** @type {() => any} */ g,
      /** @type {any} */ a,
      /** @type {import("../../src/lmnop.d.ts").OpBindOptions | undefined} */ o,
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
   * @param {import("../../src/lmnop.d.ts").OpSignalOptions} [o]
   */
  return (g, o) => {
    const sig = o?.signal ? AbortSignal.any([signal, o.signal]) : signal;
    return op.computed(g, { signal: sig });
  };
}

/**
 * Synchronously merge one or more `StageSpec` overlays left-to-right.
 * @param {ReadonlyArray<import("./layar.d.ts").StageSpec>} list
 * @returns {import("./layar.d.ts").StageSpec}
 */
function mergeSpecs(list) {
  if (list.length === 0) {
    throw new TypeError("lay(sources): at least one StageSpec is required");
  }
  /** @type {import("./layar.d.ts").StageSpec} */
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
  return a11yFeatures().lanes === "native";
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
 *   min: number,
 *   primaryId: string,
 *   a: SplitNode,
 *   b: SplitNode,
 * }} SplitNode
 */

/** @param {number} v @param {number} lo @param {number} hi */
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** @param {number} n */
const fmtPct = (n) => `${Math.round(n * 10000) / 10000}%`;

/**
 * Insert `id` as a split of `anchor` in `dir`; returns `[tree, inserted]`.
 * @param {SplitNode} node
 * @param {string} anchor
 * @param {string} id
 * @param {import("./layar.d.ts").SplitDir} dir
 * @param {number} defRatio
 * @param {number} min
 * @param {string} key
 * @returns {[SplitNode, boolean]}
 */
function insertSplitLeaf(node, anchor, id, dir, defRatio, min, key) {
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
        primaryId: firstNew ? id : anchor,
        a: firstNew ? leaf : node,
        b: firstNew ? node : leaf,
      },
      true,
    ];
  }
  const [nextA, hitA] = insertSplitLeaf(node.a, anchor, id, dir, defRatio, min, key);
  if (hitA) return [{ ...node, a: nextA }, true];
  const [nextB, hitB] = insertSplitLeaf(node.b, anchor, id, dir, defRatio, min, key);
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
 * Promote `paneId` across the nearest adjacent perpendicular split in `dir`; returns `[tree, moved]`.
 * @param {SplitNode} node
 * @param {string} paneId
 * @param {import("./layar.d.ts").SplitDir} dir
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
 * @param {import("./layar.d.ts").StageSpec | ReadonlyArray<import("./layar.d.ts").StageSpec>} sources
 * @param {import("./layar.d.ts").StageWiring<TScope>} [wiring]
 * @param {import("./layar.d.ts").StageOptions<TScope> & {
 *   _parentScope?: import("../../src/lmnop.d.ts").Stateful<TScope>
 * }} [options]
 * @returns {import("./layar.d.ts").Stage<TScope>}
 */
export function lay(sources, wiring = {}, options = {}) {
  defineElement("lay-ar");
  const srcList = Array.isArray(sources) ? sources : [sources];
  let spec = mergeSpecs(srcList);

  const rootCtrl = new AbortController();
  if (options.signal) {
    if (options.signal.aborted) rootCtrl.abort();
    else {
      options.signal.addEventListener("abort", () => destroy(), {
        once: true,
        signal: rootCtrl.signal,
      });
    }
  }

  const root = /** @type {import("./layar.d.ts").Stage<TScope> & { _teardown?: () => void }} */ (
    document.createElement("lay-ar")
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
   *   viewProxy: import("../../src/lmnop.d.ts").Stateful<import("./layar.d.ts").PanePlacement>,
   *   visible: boolean,
   *   visState: import("../../src/lmnop.d.ts").Stateful<{ v: boolean }> | null,
   *   statusBag: import("../../src/lmnop.d.ts").Stateful<import("./layar.d.ts").JobStatus> | null,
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
   *   spanPct: number,
   * }} ActiveSash
   */

  /** @type {Map<string, SplitNode | null>} */
  const viewTrees = new Map();
  /** @type {Map<string, number>} */
  const savedRatios = new Map();
  /** @type {Map<string, ActiveSash>} */
  const sashes = new Map();

  /** @type {ResizeObserver | null} */
  let ro = null;
  /** @type {ResizeObserver | null} */
  let lanesRo = null;
  /** @type {ResizeObserver | null} */
  let fitRo = null;
  /** @type {Set<Element>} */
  const dirtyLanes = new Set();
  /** @type {(() => void) | null} */
  let cancelLanesFrame = null;

  if (options.lanes && !rootCtrl.signal.aborted) {
    const nativeLanes = hasNativeLanes();
    root.dataset.lanes = nativeLanes ? "native" : "poly";
    if (!nativeLanes && a11yFeatures().resizeObserver) {
      lanesRo = new ResizeObserver((entries) => {
        if (root.dataset.tiled === "true") return;
        for (let i = 0; i < entries.length; i += 1) dirtyLanes.add(entries[i].target);
        if (!cancelLanesFrame && dirtyLanes.size > 0) {
          cancelLanesFrame = a11yFrame(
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
  };

  /** @param {HTMLElement} host */
  const clearTiledStyles = (host) => {
    host.style.removeProperty("--lay-x");
    host.style.removeProperty("--lay-y");
    host.style.removeProperty("--lay-w");
    host.style.removeProperty("--lay-h");
  };

  /** @param {Extract<SplitNode, { kind: "split" }>} sNode */
  const getRatio = (sNode) => savedRatios.get(sNode.key) ?? sNode.initRatio;

  /**
   * Build initial binary split tree for `viewName` if any pane in `viewDef` declares `split`.
   * @param {string} viewName
   * @param {import("./layar.d.ts").ViewSpec} viewDef
   * @returns {SplitNode | null}
   */
  const buildDeclarativeTree = (viewName, viewDef) => {
    const entries = /** @type {Array<[string, import("./layar.d.ts").PanePlacement]>} */ (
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
          ? /** @type {import("./layar.d.ts").SplitDir} */ (p.split)
          : "right";
      const anchor = typeof p.of === "string" ? p.of : lastId;
      const key = `${viewName}:${anchor}:${id}:${dir}`;
      const defRatio = typeof p.ratio === "number" ? p.ratio : 0.5;
      const min = typeof p.min === "number" && p.min >= 0 ? p.min : 120;
      const [nextTree, hit] = insertSplitLeaf(tree, anchor, id, dir, defRatio, min, key);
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
    const rec = { el, ctrl, node: splitNode, spanPct: 100 };

    const spanPixels = () =>
      Math.max(
        1,
        (rec.node.axis === "x" ? root.clientWidth : root.clientHeight) * (rec.spanPct / 100),
      );

    /** @param {number} nextRatio */
    const commitRatio = (nextRatio) => {
      const minRatio = clamp(rec.node.min / spanPixels(), 0.08, 0.48);
      savedRatios.set(rec.node.key, clamp(nextRatio, minRatio, 1 - minRatio));
      renderTiling();
    };

    a11yGesture(
      el,
      {
        onPan({ dx, dy }) {
          const deltaPx = rec.node.axis === "x" ? dx : dy;
          commitRatio(getRatio(rec.node) + deltaPx / spanPixels());
        },
        onReset() {
          commitRatio(rec.node.initRatio);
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
   * Solve normalized `[0..100%]` bounds for active tiled leaves and position `<div data-lay-sash>` bars.
   */
  const renderTiling = () => {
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
    const solved = filterTree(rawTree, (id) => activeTiledIds.has(id));
    /** @type {Set<string>} */
    const liveSashKeys = new Set();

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
        }
        return;
      }

      liveSashKeys.add(node.key);
      const sash = ensureSash(node);
      const r = getRatio(node);

      if (node.axis === "x") {
        const wA = w * r;
        sash.spanPct = w;
        sash.el.style.left = fmtPct(x + wA);
        sash.el.style.top = fmtPct(y);
        sash.el.style.height = fmtPct(h);
        sash.el.style.removeProperty("width");
        sash.el.setAttribute("aria-valuenow", String(Math.round(r * 100)));
        walk(node.a, x, y, wA, h);
        walk(node.b, x + wA, y, w - wA, h);
      } else {
        const hA = h * r;
        sash.spanPct = h;
        sash.el.style.left = fmtPct(x);
        sash.el.style.top = fmtPct(y + hA);
        sash.el.style.width = fmtPct(w);
        sash.el.style.removeProperty("height");
        sash.el.setAttribute("aria-valuenow", String(Math.round(r * 100)));
        walk(node.a, x, y, w, hA);
        walk(node.b, x, y + hA, w, h - hA);
      }
    };

    walk(solved, 0, 0, 100, 100);

    for (const [k, s] of sashes.entries()) {
      if (!liveSashKeys.has(k)) {
        s.ctrl.abort();
        s.el.remove();
        sashes.delete(k);
      }
    }
  };

  /**
   * Imperatively split `targetId` in `dir` to dock `paneId` at `ratio`.
   * @param {string} targetId
   * @param {string} paneId
   * @param {import("./layar.d.ts").SplitDir} dir
   * @param {number} [ratio]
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
    const r = clamp(typeof ratio === "number" && Number.isFinite(ratio) ? ratio : 0.5, 0.1, 0.9);
    savedRatios.set(key, r);
    const min = typeof viewDef[paneId].min === "number" ? Number(viewDef[paneId].min) : 120;
    const [updated, hit] = insertSplitLeaf(base, targetId, paneId, dir, r, min, key);
    if (hit) {
      viewTrees.set(activeView, updated);
      renderTiling();
    }
  };

  /**
   * Promote `paneId` into adjacent space in `dir` by rotating the nearest perpendicular split.
   * @param {string} paneId
   * @param {import("./layar.d.ts").SplitDir} dir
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
    viewTrees.set(activeView, updated);
    renderTiling();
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
    viewTrees.set(activeView, swapSplitLeaves(tree, a, b));
    renderTiling();
    return true;
  };

  /** Reset custom sash ratios, expansions, and swaps for the active view. */
  const resetLayout = () => {
    if (rootCtrl.signal.aborted || !activeView) return;
    savedRatios.clear();
    viewTrees.delete(activeView);
    applyView(activeView);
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
    if (a11yFeatures().resizeObserver) {
      fitRo = new ResizeObserver(syncFit);
      const docEl = globalThis.document?.documentElement;
      if (docEl) fitRo.observe(docEl);
    }
    a11yFrame(syncFit, { priority: "high", signal: rootCtrl.signal });
  }

  const syncResizeObserver = () => {
    const multiView = Object.keys(spec.views).length > 1;
    if (multiView && !ro && a11yFeatures().resizeObserver) {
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
   * @param {import("./layar.d.ts").PanePlacement} viewOpts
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
    const view = op.state(/** @type {import("./layar.d.ts").PanePlacement} */ ({ ...viewOpts }), {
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
    if (a11yFeatures().intersectionObserver) ioActive = true;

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
        setPaneAnimations(entry.host, !nextVis || a11yPressure() >= 2);
        if (entry.wakeListeners) {
          for (const fn of entry.wakeListeners) fn(nextVis);
        }
      },
      { signal },
    );

    const bind = makeScopedBind(signal);
    const computed = makeScopedComputed(signal);

    /** @type {import("./layar.d.ts").PaneContext & {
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
            /** @type {import("./layar.d.ts").JobStatus} */ ({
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
      lmn,
      bind,
      computed,
      gesture: (handlers, gOpts) => {
        const sig = gOpts?.signal ? AbortSignal.any([signal, gOpts.signal]) : signal;
        return a11yGesture(host, handlers, { ...gOpts, signal: sig });
      },
      split: (dir, otherId, ratio) => splitPane(paneId, otherId, dir, ratio),
      expand: (dir) => expandPane(paneId, dir),
      swap: (otherId) => swapPanes(paneId, otherId),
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
        /** @type {import("./layar.d.ts").PaneTask} */ (list[i])(ctx);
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
      a11yAnnounce(`View: ${nextView}`);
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
        /** @type {import("./layar.d.ts").PanePlacement} */ (viewDef[id] ?? {}),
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
      !a11yFeatures().reducedMotion
    ) {
      doc.startViewTransition(() => applyView(nextView));
      return;
    }
    applyView(nextView);
  };

  /** @returns {import("./layar.d.ts").StageSnapshot} */
  const buildSnapshot = () => {
    /** @type {import("./layar.d.ts").PaneSnapshot[]} */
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
      pressure: a11yPressure(),
      panes,
    };
  };

  const destroy = () => {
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
    if (!rootCtrl.signal.aborted) rootCtrl.abort();
  };

  root._teardown = destroy;

  // Synchronous boot
  if (!rootCtrl.signal.aborted) {
    syncResizeObserver();
    const viewNames = Object.keys(spec.views);
    const firstView = activeView && spec.views[activeView] ? activeView : viewNames[0];
    if (firstView) applyView(firstView);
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
        /** @type {import("./layar.d.ts").StageSpec | ReadonlyArray<import("./layar.d.ts").StageSpec>} */ nextSources,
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
    layout: { value: renderTiling },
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
          a11yAnnounce(`Pane ${paneId} stopped: ${msg}`, { politeness: "assertive" });
        }
      },
    },
    [ON_INSPECT]: { value: () => buildSnapshot() },
    inspect: {
      value: (/** @type {import("./layar.d.ts").InspectOptions | undefined} */ opts) => {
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
    destroy: { value: destroy },
  });

  return root;
}
