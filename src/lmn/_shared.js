// @ts-check
export { collectTargetPaths, fail, hopChildPath, isPlainMap } from "../_shared.js";

/** @type {WeakMap<Document | ShadowRoot, Map<string, CSSStyleSheet>>} */
const adoptedByRoot = new WeakMap();

/**
 * Private Constructable Stylesheet adopter for layar and davis (never exported by lmnop).
 * Safe under strict CSP (`style-src 'self'`) without inline style tags.
 * @param {string} cssText
 * @param {Document | ShadowRoot} [root]
 */
export function adoptCss(cssText, root = globalThis.document) {
  if (!root || typeof CSSStyleSheet !== "function" || !("adoptedStyleSheets" in root)) return;
  let map = adoptedByRoot.get(root);
  if (!map) {
    map = new Map();
    adoptedByRoot.set(root, map);
  }
  if (map.has(cssText)) return;
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(cssText);
  root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  map.set(cssText, sheet);
}

/**
 * Toggle a space-delimited state token inside a `data-*` attribute (e.g. `data-layar`, `data-davis`).
 * @param {Element} el
 * @param {string} attr
 * @param {string} token
 * @param {boolean} active
 */
export function setToken(el, attr, token, active) {
  const raw = el.getAttribute(attr);
  const parts = raw ? raw.split(/\s+/).filter(Boolean) : [];
  const idx = parts.indexOf(token);
  if (active && idx === -1) {
    parts.push(token);
    el.setAttribute(attr, parts.join(" "));
  } else if (!active && idx !== -1) {
    parts.splice(idx, 1);
    if (parts.length === 0) el.removeAttribute(attr);
    else el.setAttribute(attr, parts.join(" "));
  }
}

/** @param {unknown} val @returns {val is Element} */
export const isElement = (val) =>
  val !== null &&
  typeof val === "object" &&
  /** @type {{ nodeType?: unknown }} */ (val).nodeType === 1;
