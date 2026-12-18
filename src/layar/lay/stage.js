// @ts-check

import { features as hintsFeatures } from "../../lmn/hints.js";
import { lmn } from "../../lmn/lmn.js";
import { op } from "../../op/op.js";
import { frame as loopFrame, pressure as loopPressure } from "../../op/scheduler.js";
import { createActions } from "./_actions.js";
import {
  collectHostInspectors,
  countPaneAnimations,
  getIcon,
  hasNativeLanes,
  makeScopedBind,
  makeScopedComputed,
  mergeSpecs,
  ON_INSPECT,
  packLanes,
  setPaneAnimations,
  UNSAFE_KEYS,
} from "./_helpers.js";
import { createMountPane } from "./_mount.js";
import { createTiling } from "./_tiling.js";

/** @typedef {import("./_tree.js").SplitNode} SplitNode */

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
  const stats = { visible: 0, hibernated: 0, io: false };
  let killedCount = 0;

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

  /** @type {Map<string, SplitNode | null>} */
  const viewTrees = new Map();
  /** @type {Map<string, number>} */
  const savedRatios = new Map();
  /** @type {Map<string, { side: "a" | "b", size: string } | null>} */
  const savedFixed = new Map();
  /** @type {Map<string, { x: number, y: number, w: number, h: number }>} */
  const leafRects = new Map();
  /** @type {string | null} */
  let zoomedPane = null;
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

  const {
    clearSashes,
    getRatio,
    getFixed,
    resolveRatio,
    buildDeclarativeTree,
    renderTiling,
    disposeTiling,
  } = createTiling({
    root: /** @type {HTMLElement} */ (/** @type {unknown} */ (root)),
    rootCtrl,
    mounted,
    viewTrees,
    savedRatios,
    savedFixed,
    leafRects,
    sashCfg,
    getActiveView: () => activeView,
    getZoomedPane: () => zoomedPane,
    emitLayout,
  });
  const {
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
  } = createActions({
    root: /** @type {HTMLElement} */ (/** @type {unknown} */ (root)),
    rootCtrl,
    mounted,
    viewTrees,
    savedRatios,
    savedFixed,
    leafRects,
    getSpec: () => spec,
    getActiveView: () => activeView,
    getBooted: () => booted,
    getZoomedPane: () => zoomedPane,
    setZoomedPane: (id) => {
      zoomedPane = id;
    },
    getRatio,
    getFixed,
    resolveRatio,
    renderTiling,
    mountPane: (id, viewOpts, existingHosts, batchFrag) =>
      mountPane(id, viewOpts, existingHosts, batchFrag),
    applyView: (nextView) => applyView(nextView),
    emitLayout,
  });
  const fitOpt = options.fit;
  let lastFitKey = "";
  const syncFit = () => {
    if (!fitOpt || fitOpt === "contain" || rootCtrl.signal.aborted) return;
    const rect = root.getBoundingClientRect();
    const top = Math.max(0, Math.round(rect.top + (globalThis.scrollY || 0)));
    const left = Math.max(0, Math.round(rect.left));
    const delta = typeof fitOpt === "function" ? fitOpt({ top, left }) : undefined;
    const dw = typeof delta?.w === "number" && Number.isFinite(delta.w) ? Math.round(delta.w) : 0;
    const dh = typeof delta?.h === "number" && Number.isFinite(delta.h) ? Math.round(delta.h) : 0;
    const fitKey = `${top}:${dw}:${dh}`;
    if (fitKey === lastFitKey) return;
    lastFitKey = fitKey;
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
    else if (entry.visible) stats.visible = Math.max(0, stats.visible - 1);
    else stats.hibernated = Math.max(0, stats.hibernated - 1);
    entry.ctrl.abort();
    entry.refreshers?.clear();
    entry.wakeListeners?.clear();
    entry.inspectors?.clear();
  };

  const mountPane = createMountPane({
    getSpec: () => spec,
    rootCtrl,
    root,
    scope,
    mounted,
    getLanesRo: () => lanesRo,
    teardownEntry,
    stats,
    createStage: lay,
    wiring,
    splitPane,
    expandPane,
    swapPanes,
    zoomPane,
    pinPane,
    dockPane,
    focusDir,
  });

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
    const doc =
      /** @type {Document & { startViewTransition?: (cb: () => void) => { ready?: Promise<unknown>, finished?: Promise<unknown> } }} */ (
        globalThis.document
      );
    if (
      options.transitions &&
      typeof doc?.startViewTransition === "function" &&
      !hintsFeatures().reducedMotion
    ) {
      const vt = doc.startViewTransition(() => applyView(nextView));
      const onSkip = () => {};
      Promise.resolve(vt.ready).catch(onSkip);
      Promise.resolve(vt.finished).catch(onSkip);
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
        visible: stats.visible,
        hibernated: stats.hibernated,
        killed: killedCount,
      },
      observers: {
        resize: ro !== null,
        intersection: stats.io,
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
    disposeActions();
    clearPointerGrips();
    cancelLanesFrame?.();
    cancelLanesFrame = null;
    dirtyLanes.clear();
    disposeTiling();
    viewTrees.clear();
    savedRatios.clear();
    for (const entry of mounted.values()) {
      teardownEntry(entry);
      entry.host.remove();
    }
    mounted.clear();
    stats.visible = 0;
    stats.hibernated = 0;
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

  if (activeView && !spec.views[activeView]) {
    throw new RangeError(`lay: unknown view "${activeView}"`);
  }

  // Synchronous boot
  if (!rootCtrl.signal.aborted) {
    syncResizeObserver();
    const viewNames = Object.keys(spec.views);
    const firstView = activeView || viewNames[0];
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
        const next = String(v);
        if (!spec.views[next]) throw new RangeError(`lay: unknown view "${next}"`);
        if (next !== activeView) transitionView(next);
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
        if (entry.visible) stats.visible = Math.max(0, stats.visible - 1);
        else stats.hibernated = Math.max(0, stats.hibernated - 1);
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

lay.icon = getIcon;

export { lay as stage };
