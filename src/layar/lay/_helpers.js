// @ts-check

import { features as hintsFeatures } from "../../lmn/hints.js";
import { lmn } from "../../lmn/lmn.js";
import { op } from "../../op/op.js";

export const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
export const ON_REFRESH = Symbol.for("layar.onRefresh");
export const ON_WAKE = Symbol.for("layar.wake");
export const ON_INSPECT = Symbol.for("lmnop.inspect");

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
export const isStageSpec = (v) =>
  typeof v === "object" && v !== null && "views" in v && "panes" in v;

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
export function cloneSeedState(src) {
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
export function makeScopedBind(signal) {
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
export function makeScopedComputed(signal) {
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
export function mergeSpecs(list) {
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

export function hasNativeLanes() {
  return hintsFeatures().lanes === "native";
}

/**
 * Batch-measure and write grid row spans for dirty lane panes in separate read/write phases.
 * @param {Set<Element>} panes
 */
export function packLanes(panes) {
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
export function applyOrder(host, idx) {
  if (typeof idx === "number") host.style.order = String(idx);
  else host.style.removeProperty("order");
}

/**
 * Pause or resume CSS/Web Animations and SVG SMIL animations inside a pane host.
 * @param {HTMLElement} host
 * @param {boolean} pause
 */
export function setPaneAnimations(host, pause) {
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
export function countPaneAnimations(host) {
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
export function collectHostInspectors(host, engines) {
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
 * Return a cloned 16x16 stroke `<svg class="lay-icon">` built once via `lmn`.
 * Pass `paths` to register or override an icon at runtime.
 * @param {string} name
 * @param {readonly string[]} [paths]
 * @returns {SVGSVGElement}
 */
export function getIcon(name, paths) {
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
}
