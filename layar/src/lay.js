// @ts-check
import { lmn } from "../../src/lmn.js";
import { op } from "../../src/op.js";

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const ON_REFRESH = Symbol.for("layar.onRefresh");
const BLOCKED_PROTO = /^(?:javascript|data|blob):/i;
const MAX_MODULE_CACHE = 128;

/** @type {Map<string, Promise<any>>} */
const moduleCache = new Map();

/**
 * @param {string} rawUrl
 * @param {"spec" | "widget"} kind
 * @param {((url: string, kind: "spec" | "widget") => string) | undefined} resolveUrl
 */
function loadRemote(rawUrl, kind, resolveUrl) {
  const url = resolveUrl ? resolveUrl(rawUrl, kind) : rawUrl;
  const parsed = new URL(url, globalThis.location?.href ?? "http://localhost");
  if (BLOCKED_PROTO.test(parsed.protocol)) {
    throw new TypeError(`lay: blocked unsafe ${kind} URL "${url}"`);
  }
  let hit = moduleCache.get(url);
  if (!hit) {
    const job = parsed.pathname.endsWith(".json")
      ? fetch(url).then((r) => {
          if (!r.ok) throw new Error(`lay fetch ${r.status}: ${url}`);
          return r.json();
        })
      : import(/* @vite-ignore */ url).then((m) => m.default ?? m);
    hit = job.catch((err) => {
      moduleCache.delete(url);
      throw err;
    });
    if (moduleCache.size >= MAX_MODULE_CACHE) {
      const oldest = moduleCache.keys().next().value;
      if (oldest !== undefined) moduleCache.delete(oldest);
    }
    moduleCache.set(url, hit);
  }
  return hit;
}

/** @param {unknown} v @returns {v is import("./layar.d.ts").LaySpec} */
const isLaySpec = (v) => typeof v === "object" && v !== null && "views" in v && "panes" in v;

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
 * Create a scoped `bind` helper bound to `signal` (cascading caller options such as `debounce` & `schedule`).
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
 * @param {ReadonlyArray<string | import("./layar.d.ts").LaySpec>} list
 * @param {((url: string, kind: "spec" | "widget") => string) | undefined} resolveUrl
 * @returns {Promise<import("./layar.d.ts").LaySpec>}
 */
async function resolveSpecs(list, resolveUrl) {
  /** @type {import("./layar.d.ts").LaySpec} */
  const merged = { views: {}, panes: {} };
  const loaded = await Promise.all(
    list.map((s) => (typeof s === "string" ? loadRemote(s, "spec", resolveUrl) : s)),
  );
  for (const spec of loaded) {
    for (const [vName, vDef] of Object.entries(spec?.views ?? {})) {
      if (UNSAFE_KEYS.has(vName)) continue;
      merged.views[vName] = { ...merged.views[vName], ...pickSafe(vDef) };
    }
    for (const [pName, pDef] of Object.entries(spec?.panes ?? {})) {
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

function ensureCustomElement() {
  if (globalThis.customElements.get("lay-ar")) return;
  class LayArElement extends HTMLElement {
    /** @type {(() => void) | null} */
    _teardown = null;
    _detaching = false;

    connectedCallback() {
      this._detaching = false;
    }

    disconnectedCallback() {
      this._detaching = true;
      queueMicrotask(() => {
        if (this._detaching && !this.isConnected) {
          this._teardown?.();
        }
      });
    }
  }
  globalThis.customElements.define("lay-ar", LayArElement);
}

/** @param {HTMLElement} host @param {number | undefined} idx */
function applyOrder(host, idx) {
  if (typeof idx === "number") host.style.order = String(idx);
  else host.style.removeProperty("order");
}

/**
 * @template {Record<string, any>} [TScope=Record<string, any>]
 * @param {string | import("./layar.d.ts").LaySpec | ReadonlyArray<string | import("./layar.d.ts").LaySpec>} sources
 * @param {import("./layar.d.ts").LayWiring<TScope>} [wiring]
 * @param {import("./layar.d.ts").LayOptions<TScope> & {
 *   _parentScope?: import("../../src/lmnop.d.ts").Stateful<TScope>
 * }} [options]
 * @returns {import("./layar.d.ts").LayElement<TScope>}
 */
export function lay(sources, wiring = {}, options = {}) {
  ensureCustomElement();
  const srcList = Array.isArray(sources) ? sources : [sources];
  if (srcList.length === 0) {
    throw new TypeError("lay(sources): at least one source is required");
  }

  const resolveUrl = options.resolve;
  const rootCtrl = new AbortController();
  if (options.signal) {
    if (options.signal.aborted) rootCtrl.abort();
    else {
      options.signal.addEventListener("abort", () => rootCtrl.abort(), {
        once: true,
        signal: rootCtrl.signal,
      });
    }
  }

  const root =
    /** @type {import("./layar.d.ts").LayElement<TScope> & { _teardown?: () => void }} */ (
      document.createElement("lay-ar")
    );

  const scope =
    options._parentScope ??
    op.state(/** @type {TScope} */ ({ ...options.scope }), { signal: rootCtrl.signal });
  const rootBind = makeScopedBind(rootCtrl.signal);

  if (wiring.$scope) {
    const scopeHandlers = Array.isArray(wiring.$scope) ? wiring.$scope : [wiring.$scope];
    const sCtx = { scope, bind: rootBind, signal: rootCtrl.signal };
    for (const sh of scopeHandlers) sh(sCtx);
  }

  /** @type {import("./layar.d.ts").LaySpec} */
  let spec = { views: {}, panes: {} };
  let specLoaded = false;
  let activeView = options.view ?? "";
  let viewEpoch = 0;

  /**
   * @type {Map<string, {
   *   ctrl: AbortController,
   *   host: HTMLElement,
   *   viewProxy: import("../../src/lmnop.d.ts").Stateful<import("./layar.d.ts").ViewPaneOptions>,
   *   refresh: () => Promise<void>
   * }>}
   */
  const mounted = new Map();

  /**
   * @param {string} paneId
   * @param {import("./layar.d.ts").ViewPaneOptions} viewOpts
   * @param {number} epoch
   * @param {Map<string, HTMLElement> | null} existingHosts
   * @param {DocumentFragment | null} batchFrag
   * @param {unknown} [overrideUse]
   */
  const mountPane = async (paneId, viewOpts, epoch, existingHosts, batchFrag, overrideUse) => {
    if (rootCtrl.signal.aborted || epoch !== viewEpoch) return;
    const paneSpec = spec.panes[paneId] ?? {};
    const useTarget = overrideUse !== undefined ? overrideUse : paneSpec.use;
    const existing = mounted.get(paneId);

    if (existing && overrideUse === undefined) {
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
      existing.ctrl.abort();
      host.replaceChildren();
      mounted.delete(paneId);
    }

    applyOrder(host, viewOpts.index);
    if (!host.parentElement) {
      if (batchFrag) batchFrag.append(host);
      else root.append(host);
    }

    const paneCtrl = new AbortController();
    const signal = paneCtrl.signal;
    rootCtrl.signal.addEventListener("abort", () => paneCtrl.abort(), { once: true, signal });

    const state = op.state(
      /** @type {Record<string, any>} */ (paneSpec.state ? structuredClone(paneSpec.state) : {}),
      { signal },
    );
    const view = op.state(/** @type {import("./layar.d.ts").ViewPaneOptions} */ ({ ...viewOpts }), {
      signal,
    });
    /** @type {import("../../src/lmnop.d.ts").Stateful<import("./layar.d.ts").PaneStatus> | null} */
    let statusBag = null;

    /** @type {Set<() => Promise<void>>} */
    const refreshers = new Set();
    const runRefresh = async () => {
      await Promise.all([...refreshers].map((fn) => fn()));
    };
    signal.addEventListener("abort", () => refreshers.clear(), { once: true });

    mounted.set(paneId, {
      ctrl: paneCtrl,
      host,
      viewProxy: view,
      refresh: runRefresh,
    });

    const bind = makeScopedBind(signal);

    /** @type {import("./layar.d.ts").PaneContext & {
     *   [ON_REFRESH]: (fn: () => Promise<void>) => void
     * }} */
    const ctx = {
      id: paneId,
      host,
      state,
      scope,
      view,
      get status() {
        if (!statusBag) {
          statusBag = op.state(
            /** @type {import("./layar.d.ts").PaneStatus} */ ({
              phase: "idle",
              inflight: false,
              tick: 0,
              errors: 0,
              latencyMs: 0,
              updatedAt: 0,
              error: null,
            }),
            { signal },
          );
        }
        return statusBag;
      },
      lmn,
      bind,
      signal,
      refresh: runRefresh,
      [ON_REFRESH]: (fn) => {
        refreshers.add(fn);
      },
      emit(type, detail) {
        host.dispatchEvent(new CustomEvent(`lay:${type}`, { detail }));
      },
      on(type, handler) {
        host.addEventListener(
          `lay:${type}`,
          (ev) => handler(/** @type {CustomEvent} */ (ev).detail),
          { signal },
        );
      },
    };

    const rawHandlers = wiring[paneId];
    if (rawHandlers && paneId !== "$scope") {
      const list = Array.isArray(rawHandlers) ? rawHandlers : [rawHandlers];
      for (const h of list) {
        /** @type {import("./layar.d.ts").PaneHandler} */ (h)(ctx);
      }
    }

    if (!useTarget) return;
    const resolved =
      typeof useTarget === "string" ? await loadRemote(useTarget, "widget", resolveUrl) : useTarget;
    if (signal.aborted || epoch !== viewEpoch) return;

    if (isLaySpec(resolved)) {
      const nested = lay(resolved, undefined, { signal, resolve: resolveUrl, _parentScope: scope });
      host.replaceChildren(nested);
      await nested.ready;
    } else {
      const out = /** @type {import("./layar.d.ts").LayarWidget} */ (resolved)(ctx);
      if (out instanceof Element) host.replaceChildren(out);
      else if (typeof out === "function") {
        signal.addEventListener("abort", () => out(), { once: true });
      }
    }
  };

  /** @param {string} nextView */
  const applyView = async (nextView) => {
    const viewDef = spec.views[nextView];
    if (!viewDef || rootCtrl.signal.aborted) return;
    viewEpoch += 1;
    const epoch = viewEpoch;
    activeView = nextView;
    root.dataset.view = nextView;
    root.dataset.display = String(viewDef.$display ?? "grid");

    const activePaneIds = new Set(
      Object.keys(viewDef).filter((k) => !k.startsWith("$") && !UNSAFE_KEYS.has(k)),
    );

    for (const [id, entry] of mounted.entries()) {
      if (!activePaneIds.has(id)) {
        entry.ctrl.abort();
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
    const tasks = [...activePaneIds].map((id) =>
      mountPane(
        id,
        /** @type {import("./layar.d.ts").ViewPaneOptions} */ (viewDef[id] ?? {}),
        epoch,
        existingHosts,
        batchFrag,
      ),
    );
    if (batchFrag.childNodes.length > 0) root.append(batchFrag);
    await Promise.all(tasks);
  };

  const ready = (async () => {
    spec = await resolveSpecs(srcList, resolveUrl);
    specLoaded = true;
    if (rootCtrl.signal.aborted) return;

    const viewNames = Object.keys(spec.views);
    if (viewNames.length > 1) {
      const ro = new ResizeObserver(() => {
        const cssView = getComputedStyle(root).getPropertyValue("--lay-view").trim();
        if (cssView && cssView !== activeView && spec.views[cssView]) {
          void applyView(cssView);
        }
      });
      ro.observe(root);
      rootCtrl.signal.addEventListener("abort", () => ro.disconnect(), { once: true });
    }

    const firstView = activeView && spec.views[activeView] ? activeView : viewNames[0];
    if (firstView) await applyView(firstView);
  })();
  ready.catch(() => {});

  const destroy = () => {
    viewEpoch += 1;
    for (const entry of mounted.values()) {
      entry.ctrl.abort();
      entry.host.remove();
    }
    mounted.clear();
    rootCtrl.abort();
  };

  root._teardown = destroy;

  Object.defineProperties(root, {
    scope: { get: () => scope, enumerable: true },
    view: {
      get: () => activeView,
      set: (v) => {
        const next = String(v);
        if (!specLoaded) {
          activeView = next;
          return;
        }
        void applyView(next);
      },
      enumerable: true,
    },
    ready: { value: ready, enumerable: true },
    refresh: {
      value: async (/** @type {string | undefined} */ paneId) => {
        await ready;
        if (paneId !== undefined) {
          await mounted.get(paneId)?.refresh();
          return;
        }
        await Promise.all([...mounted.values()].map((m) => m.refresh()));
      },
    },
    swap: {
      value: async (/** @type {string} */ paneId, /** @type {any} */ nextUse) => {
        await ready;
        if (UNSAFE_KEYS.has(paneId)) return;
        spec.panes[paneId] = { ...spec.panes[paneId], use: nextUse };
        const vDef = spec.views[activeView];
        if (vDef && Object.hasOwn(vDef, paneId)) {
          await mountPane(
            paneId,
            /** @type {import("./layar.d.ts").ViewPaneOptions} */ (vDef[paneId] ?? {}),
            viewEpoch,
            null,
            null,
            nextUse,
          );
        }
      },
    },
    destroy: { value: destroy },
  });

  return root;
}
