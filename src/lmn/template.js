// @ts-check
import { fail } from "../_shared.js";

/**
 * Create a keyed DOM blueprint cloner and recycler for pooled UI/graph nodes.
 * @template {Element} [T=HTMLElement]
 * @param {import("./template.d.ts").TemplateBlueprint<T>} blueprint
 * @param {{ readonly maxIdle?: number }} [opts]
 * @returns {import("./template.d.ts").TemplatePool<T>}
 */
export function template(blueprint, opts = {}) {
  const isFn = typeof blueprint === "function";
  const isTpl =
    !isFn &&
    blueprint !== null &&
    typeof blueprint === "object" &&
    "content" in blueprint &&
    blueprint.tagName === "TEMPLATE";

  if (!isFn && !isTpl) {
    throw fail("E_BLUEPRINT", "template(blueprint): expected HTMLTemplateElement or () => Element");
  }

  if (
    opts.maxIdle !== undefined &&
    (typeof opts.maxIdle !== "number" || !Number.isFinite(opts.maxIdle) || opts.maxIdle < 0)
  ) {
    throw fail("E_BOUNDS", "template({ maxIdle }): maxIdle must be a non-negative finite number");
  }
  const maxIdle = opts.maxIdle ?? 128;
  /** @type {Map<string, T>} */
  const activeMap = new Map();
  /** @type {T[]} */
  const idleList = [];

  const stamp = () => {
    if (isFn) return /** @type {() => T} */ (blueprint)();
    const frag = /** @type {HTMLTemplateElement} */ (blueprint).content.cloneNode(true);
    const firstEl = /** @type {DocumentFragment} */ (frag).firstElementChild;
    if (!firstEl) {
      throw fail("E_BLUEPRINT", "template(blueprint): <template> must contain a root element");
    }
    return /** @type {T} */ (/** @type {unknown} */ (firstEl));
  };

  /** @param {string} key */
  const release = (key) => {
    const el = activeMap.get(key);
    if (!el) return;
    activeMap.delete(key);
    el.remove();
    if (idleList.length < maxIdle) idleList.push(el);
  };

  return {
    acquire(key) {
      const existing = activeMap.get(key);
      if (existing) return existing;
      const node = idleList.length > 0 ? /** @type {T} */ (idleList.pop()) : stamp();
      activeMap.set(key, node);
      return node;
    },
    release,
    retain(keys) {
      const keep = keys instanceof Set ? keys : new Set(keys);
      for (const key of [...activeMap.keys()]) {
        if (!keep.has(key)) release(key);
      }
    },
    get(key) {
      return activeMap.get(key);
    },
    get active() {
      return activeMap.size;
    },
    get idle() {
      return idleList.length;
    },
    clear() {
      for (const el of activeMap.values()) el.remove();
      activeMap.clear();
      idleList.length = 0;
    },
  };
}
