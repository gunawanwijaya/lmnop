// @ts-check

/** @returns {import("./hints.d.ts").HintFeatures} */
export function features() {
  const g = /** @type {any} */ (globalThis);
  const doc = g.document;
  const win = doc?.defaultView ?? g;
  const mq = (/** @type {string} */ q) =>
    typeof win.matchMedia === "function" ? Boolean(win.matchMedia(q)?.matches) : false;
  const cssSup =
    typeof g.CSS?.supports === "function"
      ? (/** @type {string} */ p, /** @type {string} */ v) => Boolean(g.CSS.supports(p, v))
      : () => false;
  const nativeLanes =
    cssSup("display", "grid-lanes") ||
    cssSup("grid-template-rows", "masonry") ||
    cssSup("display", "masonry");
  return Object.freeze({
    reducedMotion: mq("(prefers-reduced-motion: reduce)"),
    highContrast: mq("(prefers-contrast: more)"),
    forcedColors: mq("(forced-colors: active)"),
    coarsePointer: mq("(pointer: coarse)"),
    touch: Number(g.navigator?.maxTouchPoints ?? 0) > 0 || "ontouchstart" in g,
    lanes: nativeLanes ? "native" : "poly",
    viewTransitions: Boolean(doc && "startViewTransition" in doc),
    canvas2d: typeof g.HTMLCanvasElement === "function",
    offscreenCanvas: typeof g.OffscreenCanvas === "function",
    resizeObserver: typeof g.ResizeObserver === "function",
    intersectionObserver: typeof g.IntersectionObserver === "function",
    customElements: Boolean(g.customElements),
    urlPattern: typeof g.URLPattern === "function",
    sharedMemory: typeof g.SharedArrayBuffer === "function",
    bluetooth: Boolean(g.navigator?.bluetooth),
    usb: Boolean(g.navigator?.usb),
    serial: Boolean(g.navigator?.serial),
    hid: Boolean(g.navigator?.hid),
    wakeLock: Boolean(g.navigator?.wakeLock),
  });
}

/**
 * @param {import("./hints.d.ts").HintSupportKind} kind
 * @param {string} query
 * @returns {boolean}
 */
export function supports(kind, query) {
  if (typeof query !== "string" || !query) return false;
  const g = /** @type {any} */ (globalThis);
  if (kind === "css") {
    return typeof g.CSS?.supports === "function" ? Boolean(g.CSS.supports(query)) : false;
  }
  if (kind === "media") {
    const win = g.document?.defaultView ?? g;
    return typeof win.matchMedia === "function" ? Boolean(win.matchMedia(query)?.matches) : false;
  }
  if (kind === "js") {
    let cur = g;
    for (const part of query.split(".")) {
      if (!part || cur == null || (typeof cur !== "object" && typeof cur !== "function")) {
        return false;
      }
      cur = cur[part];
    }
    return cur !== undefined;
  }
  return false;
}

export const hints = /* @__PURE__ */ Object.freeze({
  features,
  supports,
});
