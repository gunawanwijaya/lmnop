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

/**
 * Compute viewport-clamped tooltip coordinates with mobile thumb-scrub clearance.
 * For `pointerType === "touch"`, elevates by `touchOffsetPx` (52px) above the contact point
 * and suppresses downward flipping when top headroom < `touchHeadroomPx` (64px) by shifting laterally.
 * @param {import("./hints.d.ts").FloatOptions} opts
 * @returns {import("./hints.d.ts").FloatPosition}
 */
export function float(opts) {
  const pad = 4;
  const bw = Math.max(1, opts.bounds.width);
  const bh = Math.max(1, opts.bounds.height);
  const w = Math.max(0, opts.width);
  const h = Math.max(0, opts.height);
  const clampX = (/** @type {number} */ v) => Math.max(pad, Math.min(bw - w - pad, v));
  const clampY = (/** @type {number} */ v) => Math.max(pad, Math.min(bh - h - pad, v));

  if (opts.pointerType === "touch") {
    const touchOff = typeof opts.touchOffsetPx === "number" ? opts.touchOffsetPx : 52;
    const headroom = typeof opts.touchHeadroomPx === "number" ? opts.touchHeadroomPx : 64;
    if (opts.y < headroom) {
      const towardCenter = opts.x < bw * 0.5 ? 56 : -56 - w;
      return {
        x: clampX(opts.x + towardCenter),
        y: pad,
        placement: opts.x < bw * 0.5 ? "right" : "left",
      };
    }
    return {
      x: clampX(opts.x - w * 0.5),
      y: clampY(opts.y - touchOff - h),
      placement: "top",
    };
  }

  const off = typeof opts.offsetPx === "number" ? opts.offsetPx : 12;
  const fitsRight = opts.x + off + w + pad <= bw;
  const fitsTop = opts.y - off - h >= pad;
  const x = fitsRight ? clampX(opts.x + off) : clampX(opts.x - off - w);
  const y = fitsTop ? clampY(opts.y - off - h) : clampY(opts.y + off);
  return { x, y, placement: fitsTop ? "top" : "bottom" };
}

/**
 * Attach keyboard shortcuts to `target`, ignoring editable form inputs.
 * @param {EventTarget} target
 * @param {Readonly<Record<string, (ev: KeyboardEvent) => void>>} map
 * @param {{ readonly signal?: AbortSignal }} [opts]
 * @returns {() => void}
 */
export function shortcut(target, map, opts = {}) {
  if (opts.signal?.aborted) return () => {};
  const ctrl = new AbortController();
  const sig = opts.signal ? AbortSignal.any([ctrl.signal, opts.signal]) : ctrl.signal;

  const onKeyDown = (/** @type {Event} */ ev) => {
    const kev = /** @type {KeyboardEvent} */ (ev);
    const t = /** @type {HTMLElement | null} */ (kev.target);
    const tag = t?.tagName?.toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select" || t?.isContentEditable) return;
    const fn = Object.hasOwn(map, kev.key) ? map[kev.key] : undefined;
    if (fn) fn(kev);
  };

  target.addEventListener("keydown", onKeyDown, { signal: sig });
  return () => ctrl.abort();
}

/**
 * Apply ARIA attributes (`aria-*` or `role`) cleanly to an element.
 * @param {Element} el
 * @param {Readonly<Record<string, string | number | boolean | null | undefined>>} attrs
 */
export function aria(el, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    const name = k === "role" || k.startsWith("aria-") ? k : `aria-${k}`;
    if (v === null || v === undefined || v === false) el.removeAttribute(name);
    else el.setAttribute(name, v === true ? "true" : String(v));
  }
}

export const hints = /* @__PURE__ */ Object.freeze({
  features,
  supports,
  float,
  shortcut,
  aria,
});
