// @ts-check

const MAX_MARKUP_CACHE = 500;
const VOID_TAGS = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(" "),
);
const ATTR_NAME_RE = /^[a-zA-Z_:][a-zA-Z0-9_.:-]*$/;
const TOKEN_RE = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9:-]+)\s*>|<([a-zA-Z0-9:-]+)([^>]*)>|([^<]+)/g;
const ATTR_PAIR_RE = /([a-zA-Z0-9_.:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ESC_RE = /[&<>"]/;

/** @type {Map<string, SsrFrag>} */
const ssrMarkupCache = new Map();
/** @type {Map<string, string>} */
const ssrTemplates = new Map();

/**
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  if (!ESC_RE.test(str)) return str;
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * @param {unknown} val
 * @returns {val is SsrEl | SsrText}
 */
function isSsrNode(val) {
  return val instanceof SsrEl || val instanceof SsrText;
}

/**
 * Plain-object check so `Date`, `RegExp`, `Map`, `Set`, and boxed primitives warn as invalid children
 * instead of silently acting like an empty `SlotMap`.
 * @param {unknown} val
 * @returns {val is Record<string, unknown>}
 */
function isSlotMap(val) {
  if (!val || typeof val !== "object" || isSsrNode(val) || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === null || proto === Object.prototype;
}

class SsrText {
  /** @param {unknown} text */
  constructor(text) {
    this.nodeType = 3;
    /** @type {SsrEl | SsrFrag | null} */
    this.parentNode = null;
    this.textContent = String(text ?? "");
  }
  /** @returns {SsrText} */
  clone() {
    return new SsrText(this.textContent);
  }
  /** @returns {string} */
  toString() {
    return escapeHtml(this.textContent);
  }
}

class SsrFrag {
  constructor() {
    this.nodeType = 11;
    /** @type {Array<SsrEl | SsrText>} */
    this.childNodes = [];
  }
  /** @param {SsrEl | SsrText} node */
  append(node) {
    node.parentNode = this;
    this.childNodes.push(node);
  }
  /** @returns {SsrFrag} */
  clone() {
    const copy = new SsrFrag();
    for (const c of this.childNodes) copy.append(c.clone());
    return copy;
  }
}

class SsrEl {
  /** @param {string} tag */
  constructor(tag) {
    this.nodeType = 1;
    this.localName = tag;
    this.tagName = tag.toUpperCase();
    /** @type {Map<string, string>} */
    this.attrs = new Map();
    /** @type {Array<SsrEl | SsrText>} */
    this.childNodes = [];
    /** @type {SsrEl | SsrFrag | null} */
    this.parentNode = null;
  }
  /** @returns {string} */
  get textContent() {
    return this.childNodes.map((/** @type {SsrEl | SsrText} */ n) => n.textContent).join("");
  }
  /** @param {string} v */
  set textContent(v) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = v === "" ? [] : [new SsrText(v)];
    for (const c of this.childNodes) c.parentNode = this;
  }
  /**
   * @param {string} k
   * @param {string} v
   */
  setAttribute(k, v) {
    if (!ATTR_NAME_RE.test(k)) {
      throw new Error(`Invalid attribute name "${k}"`);
    }
    this.attrs.set(k, String(v));
  }
  /**
   * @param {string} k
   * @returns {string | null}
   */
  getAttribute(k) {
    return this.attrs.get(k) ?? null;
  }
  /** @param {string} k */
  removeAttribute(k) {
    this.attrs.delete(k);
  }
  /** @param {...unknown} nodes */
  append(...nodes) {
    for (const n of normalizeSsrChildren(nodes)) {
      if (n.parentNode) {
        const idx = n.parentNode.childNodes.indexOf(n);
        if (idx !== -1) n.parentNode.childNodes.splice(idx, 1);
      }
      n.parentNode = this;
      this.childNodes.push(n);
    }
  }
  /** @param {...unknown} nodes */
  replaceChildren(...nodes) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  /** @param {...unknown} nodes */
  replaceWith(...nodes) {
    const parent = this.parentNode;
    if (!parent) return;
    const idx = parent.childNodes.indexOf(this);
    if (idx === -1) return;
    this.parentNode = null;
    const replacement = normalizeSsrChildren(nodes);
    for (const item of replacement) item.parentNode = parent;
    parent.childNodes.splice(idx, 1, ...replacement);
  }
  /** @returns {SsrEl} */
  clone() {
    const copy = new SsrEl(this.localName);
    for (const [k, v] of this.attrs.entries()) copy.attrs.set(k, v);
    for (const c of this.childNodes) copy.append(c.clone());
    return copy;
  }
  /** @returns {string} */
  toString() {
    let open = `<${this.localName}`;
    for (const [k, v] of this.attrs.entries()) {
      open += v === "" ? ` ${k}` : ` ${k}="${escapeHtml(v)}"`;
    }
    open += ">";
    if (VOID_TAGS.has(this.localName.toLowerCase())) return open;
    let inner = "";
    for (let i = 0; i < this.childNodes.length; i += 1) {
      inner += this.childNodes[i].toString();
    }
    return `${open}${inner}</${this.localName}>`;
  }
}

/**
 * Normalize a child input into SsrNodes with strict 1:1 index parity.
 * Invalid items warn and insert an empty SsrText(""); duplicate SsrNode refs in one pass are cloned.
 * @param {unknown} input
 * @param {number} [idx]
 * @param {Set<SsrEl | SsrText>} [seen]
 * @returns {Array<SsrEl | SsrText>}
 */
function normalizeSsrChildren(input, idx = 0, seen = new Set()) {
  if (isSsrNode(input)) {
    if (seen.has(input)) return [input.clone()];
    seen.add(input);
    return [input];
  }
  if (typeof input === "string" || typeof input === "number") {
    return [new SsrText(String(input))];
  }
  if (Array.isArray(input)) {
    /** @type {Array<SsrEl | SsrText>} */
    const out = [];
    for (let i = 0; i < input.length; i += 1) {
      out.push(...normalizeSsrChildren(input[i], i, seen));
    }
    return out;
  }
  console.warn(
    `ssr: invalid child at index ${idx} (${input === null ? "null" : typeof input}); inserting empty TextNode to preserve childNodes parity.`,
  );
  return [new SsrText("")];
}

/**
 * @param {unknown} rawValue
 * @param {number} index
 * @returns {unknown}
 */
function cloneSsrInput(rawValue, index) {
  if (index === 0) return rawValue;
  if (Array.isArray(rawValue)) return rawValue.map((item) => cloneSsrInput(item, index));
  return isSsrNode(rawValue) ? rawValue.clone() : rawValue;
}

/**
 * @param {string} markup
 * @returns {SsrFrag}
 */
function parseSsrMarkup(markup) {
  const cached = ssrMarkupCache.get(markup);
  if (cached) return cached.clone();

  let body = markup.trim();
  const tplMatch = body.match(/^<template\b[^>]*>([\s\S]*)<\/template>$/i);
  if (tplMatch) body = tplMatch[1].trim();

  const rootFrag = new SsrFrag();
  /** @type {Array<SsrFrag | SsrEl>} */
  const stack = [rootFrag];

  for (const m of body.matchAll(TOKEN_RE)) {
    const [, closeTag, openTag, rawAttrs, textChunk] = m;
    if (closeTag) {
      if (stack.length > 1) stack.pop();
    } else if (openTag) {
      const selfClosing = rawAttrs.trimEnd().endsWith("/") || VOID_TAGS.has(openTag.toLowerCase());
      const el = new SsrEl(openTag);
      const cleanAttrs = rawAttrs.replace(/\/\s*$/, "");
      for (const a of cleanAttrs.matchAll(ATTR_PAIR_RE)) {
        const val = a[2] ?? a[3] ?? a[4] ?? "";
        el.attrs.set(a[1], val);
      }
      stack[stack.length - 1].append(el);
      if (!selfClosing) stack.push(el);
    } else if (textChunk !== undefined) {
      stack[stack.length - 1].append(new SsrText(textChunk));
    }
  }

  if (ssrMarkupCache.size >= MAX_MARKUP_CACHE) {
    const oldest = ssrMarkupCache.keys().next().value;
    if (oldest !== undefined) ssrMarkupCache.delete(oldest);
  }
  ssrMarkupCache.set(markup, rootFrag);
  return rootFrag.clone();
}

/**
 * @param {SsrFrag} frag
 * @returns {SsrEl}
 */
function unwrapSsrRoot(frag) {
  const elements = frag.childNodes.filter((n) => n instanceof SsrEl);
  const nonWsText = frag.childNodes.some(
    (n) => n instanceof SsrText && n.textContent.trim() !== "",
  );
  if (elements.length === 1 && !nonWsText) return elements[0];
  const div = new SsrEl("div");
  div.append(...frag.childNodes);
  return div;
}

/**
 * @param {unknown} source
 * @returns {SsrEl}
 */
function resolveSsrTarget(source) {
  if (source instanceof SsrEl) return source;
  if (typeof source !== "string" || source.trim().length === 0) {
    throw new TypeError("ssr: source must be a non-empty string, SsrNode, or Array");
  }
  if (source.trim().startsWith("<")) {
    return unwrapSsrRoot(parseSsrMarkup(source));
  }
  if (source.startsWith("#")) {
    const id = source.slice(1);
    const tpl = ssrTemplates.get(id);
    if (!tpl) throw new Error(`ssr: template "${source}" not registered via ssr.tpl()`);
    const parsed = unwrapSsrRoot(parseSsrMarkup(tpl));
    if (parsed.localName.toLowerCase() === "symbol") {
      const svg = new SsrEl("svg");
      svg.setAttribute("aria-hidden", "true");
      const use = new SsrEl("use");
      use.setAttribute("href", `#${id}`);
      svg.append(use);
      return svg;
    }
    return parsed;
  }
  return new SsrEl(source);
}

/**
 * Walk `rootEl` descendants for `[data-lmn]` slots while preserving `data-lmn` in SSR markup.
 * @param {SsrEl} rootEl
 * @param {string | null} matchKey
 * @returns {SsrEl[]}
 */
function querySsrSlots(rootEl, matchKey) {
  /** @type {SsrEl[]} */
  const out = [];
  /** @param {SsrEl} cur */
  const walk = (cur) => {
    for (const c of cur.childNodes) {
      if (c instanceof SsrEl) {
        const slotVal = c.getAttribute("data-lmn");
        if (slotVal !== null && (matchKey === null || slotVal === matchKey)) {
          out.push(c);
        }
        walk(c);
      }
    }
  };
  walk(rootEl);
  return out;
}

/**
 * @param {SsrEl} el
 * @param {string} key
 * @param {unknown} val
 */
function setSsrAttr(el, key, val) {
  if (val == null || val === false) {
    el.removeAttribute(key);
    return;
  }
  if (typeof val === "function" || typeof val === "object" || typeof val === "symbol") {
    console.warn(
      `ssr: attribute "${key}" on <${el.localName}> expects a primitive; use do(el) for logic.`,
    );
    return;
  }
  try {
    el.setAttribute(key, val === true ? "" : String(val));
  } catch (err) {
    console.warn(`ssr: failed to set attribute "${key}" on <${el.localName}>:`, err);
  }
}

/**
 * @param {unknown} source
 * @param {import("./index.d.ts").LmnAttrs<any> | null | undefined} attrs
 * @param {import("./index.d.ts").ChildrenOrSlots | undefined} childrenOrSlots
 * @param {number} [cloneOffset]
 * @returns {SsrEl}
 */
function buildOrMutateSsrOne(source, attrs, childrenOrSlots, cloneOffset = 0) {
  const isMutating = source instanceof SsrEl;
  const rootEl = resolveSsrTarget(source);

  if (attrs) {
    for (const key in attrs) {
      if (key !== "do" && Object.hasOwn(attrs, key)) {
        setSsrAttr(rootEl, key, attrs[key]);
      }
    }
  }

  /** @type {Record<string, SsrEl[]>} */
  const slots = {};
  if (typeof childrenOrSlots === "string" || typeof childrenOrSlots === "number") {
    rootEl.textContent = String(childrenOrSlots);
  } else if (isSlotMap(childrenOrSlots)) {
    for (const [key, rawVal] of Object.entries(childrenOrSlots)) {
      const targets = querySsrSlots(rootEl, key);
      for (let i = 0; i < targets.length; i += 1) {
        targets[i].replaceChildren(cloneSsrInput(rawVal, cloneOffset + i));
      }
      slots[key] = targets;
    }
  } else if (childrenOrSlots !== undefined) {
    if (isMutating) rootEl.replaceChildren(childrenOrSlots);
    else rootEl.append(childrenOrSlots);
  }

  const doFn = attrs?.do;
  if (typeof doFn === "function") {
    if (doFn.length >= 2 && rootEl.childNodes.length > 0) {
      for (const el of querySsrSlots(rootEl, null)) {
        const k = el.getAttribute("data-lmn");
        if (k) {
          if (!slots[k]) slots[k] = [];
          if (!slots[k].includes(el)) slots[k].push(el);
        }
      }
    }
    const out = doFn(rootEl, Object.freeze(slots));
    if (out && typeof (/** @type {{ then?: unknown }} */ (out).then) === "function") {
      Promise.resolve(out).catch((err) => {
        if (/** @type {{ name?: unknown } | null} */ (err)?.name === "AbortError") return;
        throw err;
      });
    }
  }

  return rootEl;
}

/**
 * Zero-dependency server-side HTML/SVG/template builder preserving `[data-lmn]` slots for client hydration.
 * @type {import("./index.d.ts").SsrFn}
 */
export const ssr = /** @type {any} */ (
  Object.assign(
    function ssrBase(
      /** @type {unknown} */ source,
      /** @type {import("./index.d.ts").LmnAttrs<any> | null | undefined} */ attrs,
      /** @type {import("./index.d.ts").ChildrenOrSlots | undefined} */ childrenOrSlots,
    ) {
      if (Array.isArray(source)) {
        if (source.length === 0) return [];
        const slotMode = isSlotMap(childrenOrSlots);
        return source.map((target, i) =>
          buildOrMutateSsrOne(
            target,
            attrs,
            childrenOrSlots === undefined || slotMode
              ? childrenOrSlots
              : /** @type {any} */ (cloneSsrInput(childrenOrSlots, i)),
            i,
          ),
        );
      }
      return buildOrMutateSsrOne(source, attrs, childrenOrSlots, 0);
    },
    {
      /**
       * Register or remove (`null`) an SSR `#id` template or `<symbol>` blueprint.
       * @param {string} id
       * @param {string | null} markup
       */
      tpl(id, markup) {
        const cleanId = id.startsWith("#") ? id.slice(1) : id;
        if (markup === null) ssrTemplates.delete(cleanId);
        else ssrTemplates.set(cleanId, markup);
      },
    },
  )
);
