// @ts-check

import { registerTeardown, runTeardowns, SVG_NS, watchReactive } from "./op.js";

/** @type {Set<string>} */
const usedIds = new Set();

/** @type {Map<string, number>} */
const prefixCounters = new Map();

/** @type {Map<string, DocumentFragment | Element>} */
const markupCache = new Map();

/** @type {WeakSet<Element>} */
const persistedElements = new WeakSet();

const SVG_TAGS = new Set([
  "svg",
  "path",
  "circle",
  "rect",
  "g",
  "line",
  "polyline",
  "polygon",
  "text",
  "defs",
  "use",
  "symbol",
]);

/**
 * @param {unknown} v
 * @returns {v is () => unknown}
 */
function isReactiveSource(v) {
  return typeof v === "function";
}

/**
 * Bind a reactive thunk/signal to a callback and register teardown on the element
 * without allocating an AbortController or AbortSignal listener per binding.
 * @param {Element} ownerEl
 * @param {() => unknown} getter
 * @param {(val: unknown) => void} applyFn
 */
function bindReactive(ownerEl, getter, applyFn) {
  const stop = watchReactive(getter, applyFn);
  registerTeardown(ownerEl, stop);
}

/**
 * Parse an HTML/SVG markup string once into a cached template/element without innerHTML setters.
 * @param {string} markup
 * @returns {DocumentFragment | Element}
 */
function parseMarkupOnce(markup) {
  const cached = markupCache.get(markup);
  if (cached) {
    return /** @type {DocumentFragment | Element} */ (cached.cloneNode(true));
  }

  const trimmed = markup.trim();
  const isSvg = /^<svg[\s>]/i.test(trimmed);

  if (typeof DOMParser !== "undefined") {
    const mime = isSvg ? "image/svg+xml" : "text/html";
    const parsed = new DOMParser().parseFromString(trimmed, mime);
    if (isSvg) {
      const svgEl = parsed.documentElement;
      markupCache.set(markup, svgEl);
      return /** @type {Element} */ (svgEl.cloneNode(true));
    }
    const frag = document.createDocumentFragment();
    for (const n of [...parsed.body.childNodes]) {
      frag.appendChild(n);
    }
    markupCache.set(markup, frag);
    return /** @type {DocumentFragment} */ (frag.cloneNode(true));
  }

  const holder = isSvg ? document.createElementNS(SVG_NS, "svg") : document.createElement("div");
  const frag = document.createDocumentFragment();
  frag.appendChild(holder);
  markupCache.set(markup, frag);
  return /** @type {DocumentFragment} */ (frag.cloneNode(true));
}

/**
 * Resolve the target element or fragment from string markup, #id, tag name, or Element.
 * @param {string | Element} source
 * @returns {Element | DocumentFragment}
 */
function resolveTarget(source) {
  if (source instanceof Element) {
    if (source.tagName === "TEMPLATE" && "content" in source) {
      return /** @type {DocumentFragment} */ (
        /** @type {HTMLTemplateElement} */ (source).content.cloneNode(true)
      );
    }
    if (source.tagName === "SYMBOL") {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("aria-hidden", "true");
      const use = document.createElementNS(SVG_NS, "use");
      if (source.id) use.setAttribute("href", `#${source.id}`);
      svg.appendChild(use);
      return svg;
    }
    return source;
  }

  const str = String(source);
  if (str.trim().startsWith("<")) {
    const parsed = parseMarkupOnce(str);
    if (
      parsed instanceof DocumentFragment &&
      parsed.childElementCount === 1 &&
      parsed.childNodes.length === 1 &&
      parsed.firstElementChild
    ) {
      return parsed.firstElementChild;
    }
    return parsed;
  }

  if (str.startsWith("#")) {
    const found = typeof document !== "undefined" ? document.getElementById(str.slice(1)) : null;
    if (!found) {
      throw new Error(`lmn: element "${str}" not found`);
    }
    return resolveTarget(found);
  }

  if (SVG_TAGS.has(str.toLowerCase())) {
    return document.createElementNS(SVG_NS, str);
  }
  return document.createElement(str);
}

/**
 * Apply `class` attribute (string, array, or `{ add, remove, toggle }`) using standard `class` & `classList`.
 * @param {Element} el
 * @param {unknown} spec
 */
function applyClassSpec(el, spec) {
  if (spec == null || spec === false) return;

  if (typeof spec === "string") {
    el.setAttribute("class", spec);
    return;
  }

  if (Array.isArray(spec)) {
    const tokens = spec.filter(Boolean).map(String);
    if (tokens.length > 0) el.classList.add(...tokens);
    return;
  }

  if (typeof spec === "object") {
    const obj =
      /** @type {{ add?: string | string[], remove?: string | string[], toggle?: [any, string] }} */ (
        spec
      );
    if (obj.add) {
      const adds = (Array.isArray(obj.add) ? obj.add : String(obj.add).split(/\s+/)).filter(
        Boolean,
      );
      if (adds.length > 0) el.classList.add(...adds);
    }
    if (obj.remove) {
      const rems = (
        Array.isArray(obj.remove) ? obj.remove : String(obj.remove).split(/\s+/)
      ).filter(Boolean);
      if (rems.length > 0) el.classList.remove(...rems);
    }
    if (Array.isArray(obj.toggle) && obj.toggle.length >= 2) {
      const [cond, cls] = obj.toggle;
      if (isReactiveSource(cond)) {
        bindReactive(el, cond, (v) => {
          el.classList.toggle(String(cls), Boolean(v));
        });
      } else {
        el.classList.toggle(String(cls), Boolean(cond));
      }
    }
  }
}

/**
 * Normalize a child input into a list of DOM Nodes (with reactive support).
 * @param {Element} ownerEl
 * @param {unknown} input
 * @returns {Node[]}
 */
function normalizeChildren(ownerEl, input) {
  if (input == null || typeof input === "boolean") return [];

  if (input instanceof Node) {
    return [input];
  }

  if (Array.isArray(input)) {
    /** @type {Node[]} */
    const out = [];
    for (const item of input) {
      out.push(...normalizeChildren(ownerEl, item));
    }
    return out;
  }

  if (isReactiveSource(input)) {
    const textNode = document.createTextNode("");
    bindReactive(ownerEl, input, (val) => {
      textNode.textContent = val == null || typeof val === "boolean" ? "" : String(val);
    });
    return [textNode];
  }

  return [document.createTextNode(String(input))];
}

/**
 * Fill `[data-lmn="<key>"]` slots inside `root`.
 * Identical `data-lmn` keys share the same backing slot definition/signal.
 * @param {Element | DocumentFragment} root
 * @param {Element} ownerEl
 * @param {Record<string, unknown>} slotMap
 * @returns {Record<string, Element[]>}
 */
function applySlots(root, ownerEl, slotMap) {
  /** @type {Record<string, Element[]>} */
  const matched = {};
  const queryHost = "querySelectorAll" in root ? root : null;
  if (!queryHost) return matched;

  for (const [key, rawValue] of Object.entries(slotMap)) {
    const targets = [...queryHost.querySelectorAll(`[data-lmn="${key}"]`)];
    matched[key] = targets;

    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      const cloneInput =
        i === 0
          ? rawValue
          : Array.isArray(rawValue)
            ? rawValue.map((item) => (item instanceof Node ? item.cloneNode(true) : item))
            : rawValue instanceof Node
              ? rawValue.cloneNode(true)
              : rawValue;

      const nodes = normalizeChildren(ownerEl, cloneInput);
      target.replaceWith(...nodes);
    }
  }

  return matched;
}

/**
 * Apply attributes, `data`, `on`, and `_`-prefixed options onto `el`.
 * @param {Element} el
 * @param {import("./index.d.ts").LmnAttrs | null | undefined} attrs
 */
function applyAttrs(el, attrs) {
  if (!attrs) return;

  if (attrs.id != null) {
    usedIds.add(String(attrs.id));
    el.setAttribute("id", String(attrs.id));
  }

  if (attrs.class !== undefined) {
    applyClassSpec(el, attrs.class);
  }

  if (attrs.data && typeof attrs.data === "object") {
    for (const [k, v] of Object.entries(attrs.data)) {
      if (v != null && v !== false) {
        el.setAttribute(`data-${k}`, v === true ? "" : String(v));
      }
    }
  }

  if (attrs.on && typeof attrs.on === "object") {
    for (const [evName, spec] of Object.entries(attrs.on)) {
      if (!spec) continue;
      /** @type {(ev: Event) => void} */
      let handler;
      /** @type {AddEventListenerOptions | undefined} */
      let listenerOpts;

      if (Array.isArray(spec)) {
        handler = spec[0];
        listenerOpts = spec[1];
      } else if (typeof spec === "function") {
        handler = spec;
      } else {
        continue;
      }

      el.addEventListener(evName, handler, listenerOpts);
      registerTeardown(el, () => {
        el.removeEventListener(evName, handler, listenerOpts);
      });
    }
  }

  const reserved = new Set(["id", "class", "data", "on", "persist", "_signal", "_root"]);
  for (const [key, val] of Object.entries(attrs)) {
    if (reserved.has(key) || key.startsWith("_")) continue;
    if (val == null || val === false) continue;

    if (isReactiveSource(val)) {
      bindReactive(el, val, (nextVal) => {
        if (nextVal == null || nextVal === false) {
          el.removeAttribute(key);
        } else {
          el.setAttribute(key, nextVal === true ? "" : String(nextVal));
        }
      });
    } else if (val === true) {
      el.setAttribute(key, "");
    } else {
      el.setAttribute(key, String(val));
    }
  }
}

/**
 * Construct or clone an HTML/SVG element or template with attributes, events, and `[data-lmn]` slots.
 * @template {Element} [T=HTMLElement]
 * @param {string | Element} source
 * @param {import("./index.d.ts").LmnAttrs | null} [attrs]
 * @param {import("./index.d.ts").ChildrenOrSlots} [childrenOrSlots]
 * @returns {T}
 */
export function lmnBase(source, attrs, childrenOrSlots) {
  const target = resolveTarget(source);
  /** @type {Element} */
  let rootEl;

  if (target instanceof Element) {
    rootEl = target;
  } else {
    rootEl = document.createElement("div");
    rootEl.appendChild(target);
  }

  if (attrs?.persist === true) {
    persistedElements.add(rootEl);
  }

  if (attrs?._signal instanceof AbortSignal) {
    const ext = attrs._signal;
    const onAbort = () => teardownNode(rootEl, true);
    if (ext.aborted) {
      onAbort();
    } else {
      ext.addEventListener("abort", onAbort, { once: true });
      registerTeardown(rootEl, () => ext.removeEventListener("abort", onAbort));
    }
  }

  applyAttrs(rootEl, attrs);

  /** @type {Record<string, Element[]>} */
  let slots = {};
  if (
    childrenOrSlots &&
    typeof childrenOrSlots === "object" &&
    !(childrenOrSlots instanceof Node) &&
    !Array.isArray(childrenOrSlots) &&
    !isReactiveSource(childrenOrSlots)
  ) {
    slots = applySlots(rootEl, rootEl, /** @type {Record<string, unknown>} */ (childrenOrSlots));
  } else if (childrenOrSlots !== undefined) {
    const childNodes = normalizeChildren(rootEl, childrenOrSlots);
    if (childNodes.length === 1) {
      rootEl.appendChild(childNodes[0]);
    } else if (childNodes.length > 1) {
      rootEl.append(...childNodes);
    }
  }

  if (typeof attrs?._root === "function") {
    const rootCtrl = new AbortController();
    registerTeardown(rootEl, () => {
      if (!rootCtrl.signal.aborted) rootCtrl.abort("teardown");
    });
    attrs._root(rootEl, { signal: rootCtrl.signal, slots });
  }

  return /** @type {T} */ (rootEl);
}

/**
 * Tear down listeners and reactive bindings registered on `node` (and its descendants).
 * @param {Node | null | undefined} node
 * @param {boolean} [force]
 */
export function teardownNode(node, force = false) {
  if (!node) return;
  if (node instanceof Element && !force && persistedElements.has(node)) {
    return;
  }
  runTeardowns(node);
  if (node instanceof Element) {
    for (const child of node.querySelectorAll("*")) {
      if (force || !persistedElements.has(child)) {
        runTeardowns(child);
      }
    }
  }
}

/**
 * Mount `node` into `container`. Automatically tears down replaced children by default
 * unless `{ persist: true }` is specified.
 * @template {Element} [T=HTMLElement]
 * @param {Element | string | null | undefined} container
 * @param {T | Node} node
 * @param {import("./index.d.ts").MountOptions} [options]
 * @returns {T}
 */
export function mountNode(container, node, options = {}) {
  const host =
    typeof container === "string"
      ? document.getElementById(container.replace(/^#/, ""))
      : container;

  if (!host) {
    throw new Error("lmn.mount: target container not found");
  }

  const mode = options.mode ?? "replace";
  const persist = options.persist === true;

  if (mode === "replace") {
    if (!persist) {
      for (const existing of [...host.childNodes]) {
        teardownNode(existing);
      }
    }
    host.replaceChildren(node);
  } else if (mode === "prepend") {
    host.prepend(node);
  } else {
    host.append(node);
  }

  if (node instanceof Element && options.signal) {
    const sig = options.signal;
    const onSig = () => teardownNode(node, true);
    if (sig.aborted) {
      onSig();
    } else {
      sig.addEventListener("abort", onSig, { once: true });
      registerTeardown(node, () => sig.removeEventListener("abort", onSig));
    }
  }

  return /** @type {T} */ (node);
}

/**
 * Create a collision-free ID generator for a given prefix (`prefix-0`, `prefix-1`, ...).
 * @param {string} [prefix]
 * @returns {import("./index.d.ts").IdGenerator}
 */
export function createIdGen(prefix = "lmn") {
  const base = String(prefix || "lmn");

  function nextId() {
    let seq = prefixCounters.get(base) ?? 0;
    let candidate = `${base}-${seq++}`;
    while (usedIds.has(candidate)) {
      candidate = `${base}-${seq++}`;
    }
    prefixCounters.set(base, seq);
    usedIds.add(candidate);
    return candidate;
  }

  nextId.has = (/** @type {string} */ id) => usedIds.has(id);
  nextId.claim = (/** @type {string} */ id) => {
    if (!id || usedIds.has(id)) return false;
    usedIds.add(id);
    return true;
  };
  nextId.release = (/** @type {string} */ id) => usedIds.delete(id);

  return nextId;
}

/** @type {import("./index.d.ts").LmnFn} */
export const lmn = /** @type {any} */ (
  Object.assign(lmnBase, {
    mount: mountNode,
    id: createIdGen,
    teardown: teardownNode,
  })
);
