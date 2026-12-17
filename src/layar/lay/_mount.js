// @ts-check

import { gesture } from "../../lmn/gesture.js";
import { features as hintsFeatures } from "../../lmn/hints.js";
import { lmn } from "../../lmn/lmn.js";
import { op } from "../../op/op.js";
import { pressure as loopPressure, watch } from "../../op/scheduler.js";
import {
  applyOrder,
  cloneSeedState,
  isStageSpec,
  makeScopedBind,
  makeScopedComputed,
  ON_INSPECT,
  ON_REFRESH,
  ON_WAKE,
  setPaneAnimations,
} from "./_helpers.js";

/**
 * Create the pane lifecycle mounter extracted from `stage.js`.
 * @param {{
 *   getSpec: () => import("../layar.d.ts").StageSpec,
 *   rootCtrl: AbortController,
 *   root: any,
 *   scope: import("../../lmnop.d.ts").Stateful<any>,
 *   mounted: Map<string, any>,
 *   getLanesRo: () => ResizeObserver | null | undefined,
 *   teardownEntry: (...args: any[]) => any,
 *   stats: { visible: number, hibernated: number, io: boolean },
 *   createStage: (sources: any, wiring?: any, options?: any) => any,
 *   wiring: import("../layar.d.ts").StageWiring<any>,
 *   splitPane: (...args: any[]) => any,
 *   expandPane: (...args: any[]) => any,
 *   swapPanes: (...args: any[]) => any,
 *   zoomPane: (...args: any[]) => any,
 *   pinPane: (...args: any[]) => any,
 *   dockPane: (...args: any[]) => any,
 *   focusDir: (...args: any[]) => any,
 * }} ctx
 */
export function createMountPane(ctx) {
  const {
    getSpec,
    rootCtrl,
    root,
    scope,
    mounted,
    getLanesRo,
    teardownEntry,
    stats,
    createStage,
    wiring,
    splitPane,
    expandPane,
    swapPanes,
    zoomPane,
    pinPane,
    dockPane,
    focusDir,
  } = ctx;

  /**
   * @param {string} paneId
   * @param {import("../layar.d.ts").PanePlacement} viewOpts
   * @param {Map<string, HTMLElement> | null} existingHosts
   * @param {DocumentFragment | null} batchFrag
   */
  const mountPane = (paneId, viewOpts, existingHosts, batchFrag) => {
    const spec = getSpec();
    const lanesRo = getLanesRo();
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

    /** @type {any} */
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
    stats.visible += 1;
    if (hintsFeatures().intersectionObserver) stats.io = true;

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
          stats.visible += 1;
          stats.hibernated = Math.max(0, stats.hibernated - 1);
        } else {
          stats.visible = Math.max(0, stats.visible - 1);
          stats.hibernated += 1;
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
      const nested = createStage(mountTarget, undefined, { signal, _parentScope: scope });
      host.replaceChildren(nested);
    } else if (typeof mountTarget === "function") {
      const out = mountTarget(ctx);
      if (out instanceof Element) host.replaceChildren(out);
      else if (typeof out === "function") {
        signal.addEventListener("abort", () => out(), { once: true });
      }
    }
  };

  return mountPane;
}
