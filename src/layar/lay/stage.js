// @ts-check

import { gesture } from "../../lmn/gesture.js";
import { features as hintsFeatures } from "../../lmn/hints.js";
import { lmn } from "../../lmn/lmn.js";
import { op } from "../../op/op.js";
import { frame as loopFrame, pressure as loopPressure, watch } from "../../op/scheduler.js";
import { createActions } from "./_actions.js";
import {
  applyOrder,
  cloneSeedState,
  collectHostInspectors,
  countPaneAnimations,
  getIcon,
  hasNativeLanes,
  isStageSpec,
  makeScopedBind,
  makeScopedComputed,
  mergeSpecs,
  ON_INSPECT,
  ON_REFRESH,
  ON_WAKE,
  packLanes,
  setPaneAnimations,
  UNSAFE_KEYS,
} from "./_helpers.js";
import { ensureLayarCss, LAY_EVT, setToken } from "./_shared.js";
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

lay.icon = getIcon;

export { ensureLayarCss, LAY_EVT, lay as stage, setToken };
