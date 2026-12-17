// @ts-check

import { lmn } from "../../lmn/lmn.js";
import {
  clamp,
  collectLeaves,
  decodeSplitTree,
  encodeSplitTree,
  expandSplitLeaf,
  filterTree,
  findOwnerSplit,
  hasLeaf,
  insertSplitLeaf,
  parseUnitPx,
  setTreeRatios,
  swapSplitLeaves,
} from "./_tree.js";

/** @typedef {import("./_tree.js").SplitNode} SplitNode */

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SPLIT_DIRS = new Set(["left", "right", "up", "down"]);

/**
 * Create layout manipulation, navigation, history, and serialization actions for a stage.
 * @param {{
 *   root: HTMLElement,
 *   rootCtrl: AbortController,
 *   mounted: Map<string, { host: HTMLElement }>,
 *   viewTrees: Map<string, SplitNode | null>,
 *   savedRatios: Map<string, number>,
 *   savedFixed: Map<string, { side: "a" | "b", size: string } | null>,
 *   leafRects: Map<string, { x: number, y: number, w: number, h: number }>,
 *   getSpec: () => import("../layar.d.ts").StageSpec,
 *   getActiveView: () => string,
 *   getBooted: () => boolean,
 *   getZoomedPane: () => string | null,
 *   setZoomedPane: (id: string | null) => void,
 *   getRatio: (s: Extract<SplitNode, { kind: "split" }>) => number,
 *   getFixed: (s: Extract<SplitNode, { kind: "split" }>) => { side: "a" | "b", size: string } | null,
 *   resolveRatio: (s: Extract<SplitNode, { kind: "split" }>, spanPx: number) => number,
 *   renderTiling: () => void,
 *   mountPane: (
 *     paneId: string,
 *     viewOpts: import("../layar.d.ts").PanePlacement,
 *     existingHosts: Map<string, HTMLElement> | null,
 *     batchFrag: DocumentFragment | null,
 *   ) => void,
 *   applyView: (nextView: string) => void,
 *   emitLayout: () => void,
 * }} ctx
 */
export function createActions(ctx) {
  const {
    root,
    rootCtrl,
    mounted,
    viewTrees,
    savedRatios,
    savedFixed,
    leafRects,
    getSpec,
    getActiveView,
    getBooted,
    getZoomedPane,
    setZoomedPane,
    getRatio,
    getFixed,
    resolveRatio,
    renderTiling,
    mountPane,
    applyView,
    emitLayout,
  } = ctx;

  /** @type {import("../layar.d.ts").LayoutSnapshot[]} */
  const undoStack = [];
  /** @type {import("../layar.d.ts").LayoutSnapshot[]} */
  const redoStack = [];
  let historyLocked = false;
  /** @type {HTMLDivElement | null} */
  let dropGhost = null;

  const pushHistory = () => {
    if (historyLocked || !getBooted() || !getActiveView()) return;
    undoStack.push(serializeLayout());
    if (undoStack.length > 20) undoStack.shift();
    redoStack.length = 0;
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
    if (rootCtrl.signal.aborted || !getActiveView()) return;

    const viewDef = getSpec().views[getActiveView()];
    if (!viewDef[paneId]) {
      viewDef[paneId] = { index: Object.keys(viewDef).length };
      mountPane(paneId, viewDef[paneId], null, null);
    }

    let base = viewTrees.get(getActiveView()) ?? null;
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
          `${getActiveView()}:auto:${ids[i - 1]}:${ids[i]}`,
        );
      }
    } else {
      base = filterTree(base, (id) => id !== paneId) ?? { kind: "leaf", id: targetId };
    }

    const key = `${getActiveView()}:${targetId}:${paneId}:${dir}`;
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
      viewTrees.set(getActiveView(), updated);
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
    if (rootCtrl.signal.aborted || !getActiveView()) return false;
    const tree = viewTrees.get(getActiveView());
    if (!tree) return false;
    const [updated, moved] = expandSplitLeaf(tree, paneId, dir);
    if (!moved) return false;
    pushHistory();
    viewTrees.set(getActiveView(), updated);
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
    if (rootCtrl.signal.aborted || !getActiveView() || a === b) return false;
    const tree = viewTrees.get(getActiveView());
    if (!tree || !hasLeaf(tree, a) || !hasLeaf(tree, b)) return false;
    pushHistory();
    viewTrees.set(getActiveView(), swapSplitLeaves(tree, a, b));
    renderTiling();
    emitLayout();
    return true;
  };

  /** Reset custom sash ratios, expansions, and swaps for the active view. */
  const resetLayout = () => {
    if (rootCtrl.signal.aborted || !getActiveView()) return;
    pushHistory();
    setZoomedPane(null);
    savedFixed.clear();
    savedRatios.clear();
    leafRects.clear();
    undoStack.length = 0;
    redoStack.length = 0;
    setZoomedPane(null);
    savedFixed.clear();
    viewTrees.delete(getActiveView());
    applyView(getActiveView());
    emitLayout();
  };

  /** Equalize all split ratios in the active view to 0.5 without changing topology. */
  const equalizeLayout = () => {
    if (rootCtrl.signal.aborted || !getActiveView()) return;
    const tree = viewTrees.get(getActiveView());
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
    if (rootCtrl.signal.aborted || !getActiveView()) return false;
    const tree = viewTrees.get(getActiveView());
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
    if (rootCtrl.signal.aborted || !getActiveView()) return null;
    const next =
      !paneId || getZoomedPane() === paneId ? null : mounted.has(paneId) ? paneId : getZoomedPane();
    if (next === getZoomedPane()) return getZoomedPane();
    pushHistory();
    setZoomedPane(next);
    renderTiling();
    emitLayout();
    return getZoomedPane();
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
      view: getActiveView(),
      trees,
      ...(Object.keys(free).length > 0 ? { free } : {}),
      ...(minimized.length > 0 ? { minimized } : {}),
      ...(getZoomedPane() ? { zoomed: getZoomedPane() } : {}),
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
      if (UNSAFE_KEYS.has(vName) || !getSpec().views[vName]) continue;
      const viewDef = getSpec().views[vName];
      let decoded = decodeSplitTree(rawTree, vName, viewDef, "0");
      if (!decoded) continue;

      // Reconcile newly added panes present in getSpec().views[vName] but absent in saved tree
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

    const viewNames = Object.keys(getSpec().views);
    const targetView =
      typeof snap.view === "string" && getSpec().views[snap.view]
        ? snap.view
        : getActiveView() && getSpec().views[getActiveView()]
          ? getActiveView()
          : viewNames[0];

    setZoomedPane(
      typeof snap.zoomed === "string" && !UNSAFE_KEYS.has(snap.zoomed) ? snap.zoomed : null,
    );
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

    const zoomed = getZoomedPane();
    if (zoomed && !mounted.has(zoomed)) setZoomedPane(null);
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

  const disposeActions = () => {
    if (dropGhost) {
      dropGhost.remove();
      dropGhost = null;
    }
  };

  return {
    splitPane,
    expandPane,
    swapPanes,
    resetLayout,
    equalizeLayout,
    dockPane,
    pinPane,
    zoomPane,
    focusDir,
    hitTest,
    serializeLayout,
    restoreLayout,
    undoLayout,
    redoLayout,
    disposeActions,
  };
}
