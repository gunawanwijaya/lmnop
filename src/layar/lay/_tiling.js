// @ts-check

import { gesture } from "../../lmn/gesture.js";
import { features as hintsFeatures } from "../../lmn/hints.js";
import { lmn } from "../../lmn/lmn.js";
import { findJunctions, solve1d, solveJunction } from "../ar/model.js";
import { clamp, filterTree, fmtNum, fmtPct, insertSplitLeaf, parseUnitPx } from "./_tree.js";

/** @typedef {import("./_tree.js").SplitNode} SplitNode */

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SPLIT_DIRS = new Set(["left", "right", "up", "down"]);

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

/**
 * Create the tiling layout, sash, and 2D junction controller for a stage.
 * @param {{
 *   root: HTMLElement,
 *   rootCtrl: AbortController,
 *   mounted: Map<string, { host: HTMLElement }>,
 *   viewTrees: Map<string, SplitNode | null>,
 *   savedRatios: Map<string, number>,
 *   savedFixed: Map<string, { side: "a" | "b", size: string } | null>,
 *   leafRects: Map<string, { x: number, y: number, w: number, h: number }>,
 *   sashCfg: { snap: number, gripIdleMs: number, junctions: boolean, resetOnDblClick: boolean },
 *   getActiveView: () => string,
 *   getZoomedPane: () => string | null,
 *   emitLayout: () => void,
 * }} ctx
 */
export function createTiling(ctx) {
  const {
    root,
    rootCtrl,
    mounted,
    viewTrees,
    savedRatios,
    savedFixed,
    leafRects,
    sashCfg,
    getActiveView,
    getZoomedPane,
    emitLayout,
  } = ctx;

  /** @type {Map<string, ActiveSash>} */
  const sashes = new Map();
  /** @type {Map<string, ActiveJunction>} */
  const junctions = new Map();
  /** @type {ResizeObserver | null} */
  let fixedRo = null;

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

    for (const [id, p] of entries) {
      if (p.split !== undefined && (typeof p.split !== "string" || !SPLIT_DIRS.has(p.split))) {
        throw new TypeError(`lay: invalid split direction "${String(p.split)}" on pane "${id}"`);
      }
      if (
        p.ratio !== undefined &&
        (typeof p.ratio !== "number" || !Number.isFinite(p.ratio) || p.ratio <= 0 || p.ratio >= 1)
      ) {
        throw new RangeError(`lay: split ratio on pane "${id}" must be between 0 and 1`);
      }
      if (
        p.min !== undefined &&
        (typeof p.min !== "number" || !Number.isFinite(p.min) || p.min < 0)
      ) {
        throw new RangeError(`lay: min size on pane "${id}" must be >= 0`);
      }
    }

    if (!entries.some(([, v]) => v.split !== undefined)) {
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
    const zoomed = getZoomedPane();
    const rawTree = viewTrees.get(getActiveView());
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
    if (zoomed && mounted.has(zoomed)) {
      root.dataset.zoomed = zoomed;
      clearSashes();
      for (const [id, entry] of mounted.entries()) {
        if (id === zoomed) {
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
    const rootW = Math.max(1, root.clientWidth);
    const rootH = Math.max(1, root.clientHeight);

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
        (node.axis === "x" ? rootW : rootH) * ((node.axis === "x" ? w : h) / 100),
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

  const disposeTiling = () => {
    if (fixedRo) {
      fixedRo.disconnect();
      fixedRo = null;
    }
    clearSashes();
  };

  return {
    clearSashes,
    getRatio,
    getFixed,
    resolveRatio,
    buildDeclarativeTree,
    renderTiling,
    disposeTiling,
  };
}
