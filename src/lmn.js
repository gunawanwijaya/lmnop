// @ts-check

/** @type {Map<string, DocumentFragment | Element>} */
const markupCache = new Map();

const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_TAGS = new Set(
  "svg path circle rect g line polyline polygon text tspan defs use symbol ellipse lineargradient radialgradient stop clippath mask pattern filter foreignobject image marker title desc".split(
    " ",
  ),
);

/** @type {Record<string, [string, string, number]>} */
const TABLE_WRAPS = {
  td: ["<table><tbody><tr>", "</tr></tbody></table>", 3],
  th: ["<table><tbody><tr>", "</tr></tbody></table>", 3],
  tr: ["<table><tbody>", "</tbody></table>", 2],
  col: ["<table><colgroup>", "</colgroup></table>", 2],
  thead: ["<table>", "</table>", 1],
  tbody: ["<table>", "</table>", 1],
  tfoot: ["<table>", "</table>", 1],
  caption: ["<table>", "</table>", 1],
  colgroup: ["<table>", "</table>", 1],
};

/**
 * Cross-realm Node check (works across `iframe` boundaries where `instanceof Node` is `false`).
 * @param {unknown} val
 * @returns {val is Node}
 */
function isNode(val) {
  return Boolean(
    val &&
      typeof val === "object" &&
      typeof (/** @type {{ nodeType?: unknown }} */ (val).nodeType) === "number",
  );
}

/**
 * Cross-realm Element check (`nodeType === 1`).
 * @param {unknown} val
 * @returns {val is Element}
 */
function isElement(val) {
  return isNode(val) && val.nodeType === 1;
}

/**
 * Cross-realm DocumentFragment check (`nodeType === 11`).
 * @param {unknown} val
 * @returns {val is DocumentFragment}
 */
function isFragment(val) {
  return isNode(val) && val.nodeType === 11;
}

/**
 * Check whether `val` is a plain `[data-lmn]` slot map rather than a child input.
 * @param {unknown} val
 * @returns {val is Record<string, unknown>}
 */
function isSlotMap(val) {
  return Boolean(val && typeof val === "object" && !isNode(val) && !Array.isArray(val));
}

/**
 * Swallow standard `AbortError` rejections on standalone `async do(el)` promises.
 * @param {unknown} err
 */
function ignoreAbortError(err) {
  if (/** @type {{ name?: unknown } | null} */ (err)?.name === "AbortError") return;
  throw err;
}

/**
 * Clone a cached node into `doc` (using `importNode` across realms when available).
 * @template {Node} T
 * @param {T} node
 * @param {Document} doc
 * @returns {T}
 */
function cloneIntoDoc(node, doc) {
  if (node.ownerDocument && node.ownerDocument !== doc && typeof doc.importNode === "function") {
    return /** @type {T} */ (doc.importNode(node, true));
  }
  return /** @type {T} */ (node.cloneNode(true));
}

/**
 * Parse an HTML/SVG/table markup string once into a cached fragment/element without `innerHTML`.
 * @param {string} markup
 * @param {Document} doc
 * @returns {DocumentFragment | Element}
 */
function parseMarkupOnce(markup, doc) {
  const cached = markupCache.get(markup);
  if (cached) {
    return cloneIntoDoc(cached, doc);
  }

  const trimmed = markup.trim();
  const isSvg = /^<svg[\s>]/i.test(trimmed);

  if (typeof DOMParser !== "undefined") {
    const parser = new DOMParser();
    const parsed = parser.parseFromString(trimmed, isSvg ? "image/svg+xml" : "text/html");
    if (isSvg) {
      const svgEl = parsed.documentElement;
      markupCache.set(markup, svgEl);
      return cloneIntoDoc(svgEl, doc);
    }

    /** @type {Element | null} */
    let container = parsed.body;
    const leadMatch = trimmed.match(/^<([a-z0-9-]+)/i);
    const leadTag = leadMatch?.[1]?.toLowerCase() ?? "";
    const wrap = TABLE_WRAPS[leadTag];

    if (wrap && container.firstElementChild?.tagName.toLowerCase() !== leadTag) {
      const reparsed = parser.parseFromString(`${wrap[0]}${trimmed}${wrap[1]}`, "text/html");
      /** @type {Element | null} */
      let cur = reparsed.body;
      for (let d = 0; d < wrap[2] && cur; d += 1) {
        cur = cur.firstElementChild;
      }
      if (cur) container = cur;
    }

    const frag = document.createDocumentFragment();
    for (const n of [...container.childNodes]) {
      frag.appendChild(n);
    }
    markupCache.set(markup, frag);
    return cloneIntoDoc(frag, doc);
  }

  const holder = isSvg ? doc.createElementNS(SVG_NS, "svg") : doc.createElement("div");
  const frag = doc.createDocumentFragment();
  frag.appendChild(holder);
  markupCache.set(markup, frag);
  return cloneIntoDoc(frag, doc);
}

/**
 * Unwrap a DocumentFragment when it contains a single root Element (ignoring surrounding whitespace).
 * @param {Element | DocumentFragment} node
 * @returns {Element | DocumentFragment}
 */
function unwrapSingleRoot(node) {
  if (isFragment(node)) {
    const first = node.firstChild;
    if (node.childNodes.length === 1 && first && first.nodeType === 1) {
      return /** @type {Element} */ (first);
    }
    if (node.childElementCount === 1 && node.firstElementChild) {
      for (const n of node.childNodes) {
        if (n.nodeType !== 1 && (n.nodeType !== 3 || n.nodeValue?.trim())) {
          return node;
        }
      }
      return node.firstElementChild;
    }
  }
  return node;
}

/**
 * Resolve the target element or fragment from string markup, #id, tag name, Fragment, or Element.
 * @param {string | Element | DocumentFragment} source
 * @param {Document} doc
 * @returns {Element | DocumentFragment}
 */
function resolveTarget(source, doc) {
  if (isFragment(source)) {
    return unwrapSingleRoot(source);
  }

  if (isElement(source)) {
    if (source.tagName === "TEMPLATE" && "content" in source) {
      return unwrapSingleRoot(
        /** @type {DocumentFragment} */ (
          /** @type {HTMLTemplateElement} */ (source).content.cloneNode(true)
        ),
      );
    }
    if (source.tagName === "SYMBOL") {
      const svg = doc.createElementNS(SVG_NS, "svg");
      svg.setAttribute("aria-hidden", "true");
      const use = doc.createElementNS(SVG_NS, "use");
      if (source.id) use.setAttribute("href", `#${source.id}`);
      svg.appendChild(use);
      return svg;
    }
    return source;
  }

  const str = String(source);
  if (str.trim().startsWith("<")) {
    return unwrapSingleRoot(parseMarkupOnce(str, doc));
  }

  if (str.startsWith("#")) {
    const found = typeof doc !== "undefined" ? doc.getElementById(str.slice(1)) : null;
    if (!found) {
      throw new Error(`lmn: element "${str}" not found`);
    }
    return resolveTarget(found, found.ownerDocument || doc);
  }

  return SVG_TAGS.has(str.toLowerCase())
    ? doc.createElementNS(SVG_NS, str)
    : doc.createElement(str);
}

/**
 * Clone Node instances inside a child/slot input when stamping across multiple targets (`index > 0`).
 * @param {unknown} rawValue
 * @param {number} index
 * @returns {unknown}
 */
function cloneChildInput(rawValue, index) {
  if (index === 0) return rawValue;
  if (Array.isArray(rawValue)) {
    return rawValue.map((item) => cloneChildInput(item, index));
  }
  return isNode(rawValue) ? rawValue.cloneNode(true) : rawValue;
}

/**
 * Normalize a child input into DOM Nodes created in `doc`.
 * @param {unknown} input
 * @param {Document} doc
 * @returns {Node[]}
 */
function normalizeChildren(input, doc) {
  if (input == null || typeof input === "boolean") return [];
  if (isNode(input)) return [input];

  if (Array.isArray(input)) {
    /** @type {Node[]} */
    const out = [];
    for (const item of input) {
      out.push(...normalizeChildren(item, doc));
    }
    return out;
  }

  return [doc.createTextNode(String(input))];
}

/**
 * Replace `[data-lmn="<key>"]` placeholders inside `rootEl` and record live Element references.
 * @param {Element} rootEl
 * @param {Record<string, unknown>} slotMap
 * @param {Document} doc
 * @returns {Record<string, Element[]>}
 */
function applySlots(rootEl, slotMap, doc) {
  /** @type {Record<string, Element[]>} */
  const matched = {};

  for (const [key, rawValue] of Object.entries(slotMap)) {
    const targets = [...rootEl.querySelectorAll(`[data-lmn="${key}"]`)];
    /** @type {Element[]} */
    const liveEls = [];

    for (let i = 0; i < targets.length; i += 1) {
      const replacement = normalizeChildren(cloneChildInput(rawValue, i), doc);
      for (const n of replacement) {
        if (isElement(n)) liveEls.push(n);
      }
      targets[i].replaceWith(...replacement);
    }

    matched[key] = liveEls;
  }

  return matched;
}

/**
 * Collect unreplaced `[data-lmn]` elements inside `rootEl` so `do(el, slots)` can hydrate them.
 * @param {Element} rootEl
 * @param {Record<string, Element[]>} slots
 */
function collectLiveSlots(rootEl, slots) {
  for (const el of rootEl.querySelectorAll("[data-lmn]")) {
    const key = el.getAttribute("data-lmn");
    if (key) {
      if (!slots[key]) slots[key] = [];
      slots[key].push(el);
    }
  }
}

/**
 * Set or remove a 1:1 DOM attribute (`false` / `null` / `undefined` removes; `true` sets `""`).
 * Warns on non-primitive values (e.g. objects/functions meant for `do(el)`) or failed `setAttribute`.
 * @param {Element} el
 * @param {string} key
 * @param {unknown} val
 */
function setAttrValue(el, key, val) {
  if (val == null || val === false) {
    el.removeAttribute(key);
    return;
  }
  if (typeof val === "function" || typeof val === "object") {
    console.warn(
      `lmn: attribute "${key}" on <${el.tagName.toLowerCase()}> expects a primitive; use do(el) for DOM properties or listeners.`,
    );
    return;
  }
  try {
    el.setAttribute(key, val === true ? "" : String(val));
  } catch (err) {
    console.warn(`lmn: failed to set attribute "${key}" on <${el.tagName.toLowerCase()}>:`, err);
  }
}

/**
 * Apply attributes, `[data-lmn]` slots or children, and sync/async `do(el, slots)` onto one target.
 * @param {string | Element | DocumentFragment} source
 * @param {import("./index.d.ts").LmnAttrs<any> | null | undefined} attrs
 * @param {import("./index.d.ts").ChildrenOrSlots | undefined} childrenOrSlots
 * @returns {Element}
 */
function buildOrMutateOne(source, attrs, childrenOrSlots) {
  const doc = (isNode(source) && source.ownerDocument) || document;
  const target = resolveTarget(source, doc);
  const isMutatingExisting =
    isElement(target) &&
    (target === source || (typeof source === "string" && source.charCodeAt(0) === 35));
  /** @type {Element} */
  let rootEl;

  if (isElement(target)) {
    rootEl = target;
  } else {
    rootEl = doc.createElement("div");
    rootEl.appendChild(target);
  }

  const rootDoc = rootEl.ownerDocument || doc;

  if (attrs) {
    for (const key in attrs) {
      if (key !== "do" && Object.hasOwn(attrs, key)) {
        setAttrValue(rootEl, key, attrs[key]);
      }
    }
  }

  /** @type {Record<string, Element[]>} */
  let slots = {};
  if (typeof childrenOrSlots === "string" || typeof childrenOrSlots === "number") {
    const text = String(childrenOrSlots);
    const len = rootEl.childNodes.length;
    const first = rootEl.firstChild;
    if (!isMutatingExisting || len === 0) {
      rootEl.appendChild(rootDoc.createTextNode(text));
    } else if (len === 1 && first && first.nodeType === 3) {
      first.nodeValue = text;
    } else {
      rootEl.replaceChildren(rootDoc.createTextNode(text));
    }
  } else if (isSlotMap(childrenOrSlots)) {
    slots = applySlots(rootEl, childrenOrSlots, rootDoc);
  } else if (childrenOrSlots !== undefined) {
    const childNodes = normalizeChildren(childrenOrSlots, rootDoc);
    if (isMutatingExisting) {
      rootEl.replaceChildren(...childNodes);
    } else if (childNodes.length > 0) {
      rootEl.append(...childNodes);
    }
  }

  const doFn = attrs?.do;
  if (typeof doFn === "function") {
    if (doFn.length >= 2 && rootEl.childNodes.length > 0) {
      collectLiveSlots(rootEl, slots);
    }
    const out = doFn(rootEl, slots);
    if (out && typeof (/** @type {{ then?: unknown }} */ (out).then) === "function") {
      Promise.resolve(out).catch(ignoreAbortError);
    }
  }

  return rootEl;
}

/**
 * Stateless DOM/SVG/template creator and in-place `Element | Element[]` mutator.
 * @type {import("./index.d.ts").LmnFn}
 */
export const lmn = /** @type {any} */ (
  function lmnBase(
    /** @type {string | Element | DocumentFragment | readonly Element[]} */ source,
    /** @type {import("./index.d.ts").LmnAttrs<any> | null | undefined} */ attrs,
    /** @type {import("./index.d.ts").ChildrenOrSlots | undefined} */ childrenOrSlots,
  ) {
    if (Array.isArray(source)) {
      const len = source.length;
      if (len === 1) {
        return [buildOrMutateOne(source[0], attrs, childrenOrSlots)];
      }
      const slotMode = isSlotMap(childrenOrSlots);
      const out = new Array(len);
      for (let i = 0; i < len; i += 1) {
        out[i] = buildOrMutateOne(
          source[i],
          attrs,
          childrenOrSlots === undefined || slotMode
            ? childrenOrSlots
            : /** @type {import("./index.d.ts").ChildInput} */ (
                cloneChildInput(childrenOrSlots, i)
              ),
        );
      }
      return out;
    }

    return buildOrMutateOne(
      /** @type {string | Element | DocumentFragment} */ (source),
      attrs,
      childrenOrSlots,
    );
  }
);
