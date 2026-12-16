// @ts-check
import { isPlainMap } from "../_shared.js";

const MAX_MARKUP_CACHE = 500;
const VOID_TAGS = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(" "),
);
const ATTR_NAME_RE = /^[a-zA-Z_:][a-zA-Z0-9_.:-]*$/;
const TOKEN_RE = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9:-]+)\s*>|<([a-zA-Z0-9:-]+)([^>]*)>|([^<]+)/g;
const ATTR_PAIR_RE = /([a-zA-Z0-9_.:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const ESC_RE = /[&<>"]/;

/**
 * @typedef {{
 *   tag: string,
 *   isVoid: boolean,
 *   baseAttrs: Map<string, string>,
 *   baseAttrStr: string,
 *   parts: Array<string | { key: string, fallback: string }>,
 * }} CompiledSsrChunks
 *
 * @typedef {{
 *   proto: SsrEl,
 *   isSymbol: boolean,
 *   chunks: CompiledSsrChunks | null,
 * }} CompiledSsrTpl
 */

/** @type {Map<string, SsrFrag>} */
const ssrMarkupCache = new Map();
/** @type {Map<string, CompiledSsrTpl>} */
const ssrTemplates = new Map();

/** @param {string} str */
function escapeHtml(str) {
  if (!ESC_RE.test(str)) return str;
  let out = "";
  let last = 0;
  const len = str.length;
  for (let i = 0; i < len; i += 1) {
    const c = str.charCodeAt(i);
    let rep = "";
    if (c === 38) rep = "&amp;";
    else if (c === 60) rep = "&lt;";
    else if (c === 62) rep = "&gt;";
    else if (c === 34) rep = "&quot;";
    else continue;
    if (i > last) out += str.slice(last, i);
    out += rep;
    last = i + 1;
  }
  return last < len ? out + str.slice(last) : out;
}

/** @param {unknown} val @returns {val is SsrEl | SsrText | SsrRaw} */
const isSsrNode = (val) => val instanceof SsrEl || val instanceof SsrText || val instanceof SsrRaw;

class SsrRaw {
  /** @param {string} html */
  constructor(html) {
    this.nodeType = 1;
    /** @type {SsrEl | SsrFrag | null} */
    this.parentNode = null;
    this.html = html;
  }
  clone() {
    return new SsrRaw(this.html);
  }
  toString() {
    return this.html;
  }
}

class SsrText {
  /** @param {unknown} text */
  constructor(text) {
    this.nodeType = 3;
    /** @type {SsrEl | SsrFrag | null} */
    this.parentNode = null;
    this.textContent = String(text ?? "");
  }
  clone() {
    return new SsrText(this.textContent);
  }
  toString() {
    return escapeHtml(this.textContent);
  }
}

class SsrFrag {
  constructor() {
    this.nodeType = 11;
    /** @type {Array<SsrEl | SsrText | SsrRaw>} */
    this.childNodes = [];
  }
  /** @param {SsrEl | SsrText | SsrRaw} node */
  append(node) {
    node.parentNode = this;
    this.childNodes.push(node);
  }
  clone() {
    const copy = new SsrFrag();
    for (let i = 0; i < this.childNodes.length; i += 1) copy.append(this.childNodes[i].clone());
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
    /** @type {Array<SsrEl | SsrText | SsrRaw>} */
    this.childNodes = [];
    /** @type {SsrEl | SsrFrag | null} */
    this.parentNode = null;
  }
  /** @param {string} v */
  set textContent(v) {
    for (let i = 0; i < this.childNodes.length; i += 1) this.childNodes[i].parentNode = null;
    if (v === "") {
      this.childNodes = [];
    } else {
      const t = new SsrText(v);
      t.parentNode = this;
      this.childNodes = [t];
    }
  }
  /** @param {string} k @param {string} v */
  setAttribute(k, v) {
    if (!ATTR_NAME_RE.test(k)) throw new Error(`Invalid attribute name "${k}"`);
    this.attrs.set(k, String(v));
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
    for (let i = 0; i < this.childNodes.length; i += 1) this.childNodes[i].parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }
  clone() {
    const copy = new SsrEl(this.localName);
    for (const [k, v] of this.attrs) copy.attrs.set(k, v);
    for (let i = 0; i < this.childNodes.length; i += 1) {
      const c = this.childNodes[i].clone();
      c.parentNode = copy;
      copy.childNodes.push(c);
    }
    return copy;
  }
  toString() {
    let open = `<${this.localName}`;
    for (const [k, v] of this.attrs) {
      open += v === "" ? ` ${k}` : ` ${k}="${escapeHtml(v)}"`;
    }
    open += ">";
    if (VOID_TAGS.has(this.localName.toLowerCase())) return open;
    let inner = "";
    for (let i = 0; i < this.childNodes.length; i += 1) inner += this.childNodes[i].toString();
    return `${open}${inner}</${this.localName}>`;
  }
}

/**
 * @param {unknown} input
 * @param {number} [idx]
 * @param {Set<SsrEl | SsrText | SsrRaw>} [seen]
 * @returns {Array<SsrEl | SsrText | SsrRaw>}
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
    /** @type {Array<SsrEl | SsrText | SsrRaw>} */
    const out = [];
    for (let i = 0; i < input.length; i += 1) out.push(...normalizeSsrChildren(input[i], i, seen));
    return out;
  }
  console.warn(
    `ssr: invalid child at index ${idx} (${input === null ? "null" : typeof input}); inserting empty TextNode to preserve childNodes parity.`,
  );
  return [new SsrText("")];
}

/** @param {unknown} rawValue @param {number} index @returns {unknown} */
function cloneSsrInput(rawValue, index) {
  if (index === 0) return rawValue;
  if (Array.isArray(rawValue)) return rawValue.map((item) => cloneSsrInput(item, index));
  return isSsrNode(rawValue) ? rawValue.clone() : rawValue;
}

/** @param {string} markup @returns {SsrFrag} */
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
        el.attrs.set(a[1], a[2] ?? a[3] ?? a[4] ?? "");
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

/** @param {SsrFrag} frag @returns {SsrEl} */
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

/** @param {Map<string, string>} map */
function serializeAttrMap(map) {
  let out = "";
  for (const [k, v] of map) out += v === "" ? ` ${k}` : ` ${k}="${escapeHtml(v)}"`;
  return out;
}

/** @param {unknown} input @param {number} [idx] @returns {string} */
function serializeSsrVal(input, idx = 0) {
  if (isSsrNode(input)) return input.toString();
  if (typeof input === "string" || typeof input === "number") return escapeHtml(String(input));
  if (Array.isArray(input)) {
    let out = "";
    for (let i = 0; i < input.length; i += 1) out += serializeSsrVal(input[i], i);
    return out;
  }
  console.warn(
    `ssr: invalid child at index ${idx} (${input === null ? "null" : typeof input}); inserting empty TextNode to preserve childNodes parity.`,
  );
  return "";
}

/** @param {string} id @param {string} markup @returns {CompiledSsrTpl} */
function compileSsrTemplate(id, markup) {
  const parsed = unwrapSsrRoot(parseSsrMarkup(markup));
  if (parsed.localName.toLowerCase() === "symbol") {
    const svg = new SsrEl("svg");
    svg.setAttribute("aria-hidden", "true");
    const use = new SsrEl("use");
    use.setAttribute("href", `#${id}`);
    svg.append(use);
    return { proto: svg, isSymbol: true, chunks: null };
  }
  /** @type {Array<string | { key: string, fallback: string }>} */
  const parts = [];
  /** @param {string} s */
  const pushStr = (s) => {
    if (parts.length > 0 && typeof parts[parts.length - 1] === "string")
      parts[parts.length - 1] += s;
    else parts.push(s);
  };
  /** @param {SsrEl} el @param {boolean} isRoot */
  const walkParts = (el, isRoot) => {
    const slotKey = !isRoot ? (el.attrs.get("data-lmn") ?? null) : null;
    if (!isRoot) {
      pushStr(`<${el.localName}${serializeAttrMap(el.attrs)}>`);
      if (VOID_TAGS.has(el.localName.toLowerCase())) return;
    }
    if (slotKey !== null) {
      let fallback = "";
      for (let i = 0; i < el.childNodes.length; i += 1) fallback += el.childNodes[i].toString();
      parts.push({ key: slotKey, fallback });
    } else {
      for (let i = 0; i < el.childNodes.length; i += 1) {
        const c = el.childNodes[i];
        if (c instanceof SsrEl) walkParts(c, false);
        else pushStr(c.toString());
      }
    }
    if (!isRoot) pushStr(`</${el.localName}>`);
  };
  walkParts(parsed, true);
  return {
    proto: parsed,
    isSymbol: false,
    chunks: {
      tag: parsed.localName,
      isVoid: VOID_TAGS.has(parsed.localName.toLowerCase()),
      baseAttrs: parsed.attrs,
      baseAttrStr: serializeAttrMap(parsed.attrs),
      parts,
    },
  };
}

/** @param {SsrEl} rootEl @param {string} matchKey @returns {SsrEl[]} */
function querySsrTargets(rootEl, matchKey) {
  /** @type {SsrEl[]} */
  const out = [];
  /** @param {SsrEl} cur */
  const walk = (cur) => {
    for (let i = 0; i < cur.childNodes.length; i += 1) {
      const c = cur.childNodes[i];
      if (c instanceof SsrEl) {
        if (c.attrs.get("data-lmn") === matchKey) out.push(c);
        walk(c);
      }
    }
  };
  walk(rootEl);
  return out;
}

/** @param {SsrEl} el @param {string} key @param {unknown} val */
function setSsrAttr(el, key, val) {
  if (val == null || val === false) {
    el.removeAttribute(key);
    return;
  }
  if (typeof val === "function" || typeof val === "object" || typeof val === "symbol") {
    console.warn(`ssr: attribute "${key}" on <${el.localName}> expects a primitive.`);
    return;
  }
  try {
    el.setAttribute(key, val === true ? "" : String(val));
  } catch (err) {
    console.warn(`ssr: failed to set attribute "${key}" on <${el.localName}>:`, err);
  }
}

/**
 * 1-pass server builder/mutator; ignores `attrs.do` silently for safe isomorphic sharing.
 * @param {unknown} source
 * @param {import("./ssr.d.ts").SsrAttrs | null | undefined} attrs
 * @param {import("./ssr.d.ts").SsrTree | import("./ssr.d.ts").SsrMap | undefined} content
 * @param {number} [cloneOffset]
 * @returns {SsrEl}
 */
function buildOrMutateSsrOne(source, attrs, content, cloneOffset = 0) {
  const isMutating = source instanceof SsrEl;
  /** @type {SsrEl} */
  let rootEl;

  if (isMutating) {
    rootEl = source;
  } else if (typeof source === "string" && source.trim().length > 0) {
    const c0 = source.charCodeAt(0);
    if (c0 === 35) {
      const tpl = ssrTemplates.get(source.slice(1));
      if (!tpl) throw new Error(`ssr: template "${source}" not registered via ssr.tpl()`);
      if (tpl.chunks && (content === undefined || isPlainMap(content, isSsrNode))) {
        const ch = tpl.chunks;
        let attrStr = ch.baseAttrStr;
        if (attrs) {
          const merged = new Map(ch.baseAttrs);
          for (const key in attrs) {
            if (key === "do" || !Object.hasOwn(attrs, key)) continue;
            const val = attrs[key];
            if (val == null || val === false) merged.delete(key);
            else if (
              typeof val === "function" ||
              typeof val === "object" ||
              typeof val === "symbol"
            ) {
              console.warn(`ssr: attribute "${key}" on <${ch.tag}> expects a primitive.`);
            } else if (!ATTR_NAME_RE.test(key)) {
              console.warn(
                `ssr: failed to set attribute "${key}" on <${ch.tag}>:`,
                new Error(`Invalid attribute name "${key}"`),
              );
            } else {
              merged.set(key, val === true ? "" : String(val));
            }
          }
          attrStr = serializeAttrMap(merged);
        }
        if (ch.isVoid) return /** @type {any} */ (new SsrRaw(`<${ch.tag}${attrStr}>`));
        const map = /** @type {Record<string, unknown> | undefined} */ (content);
        let inner = "";
        for (let i = 0; i < ch.parts.length; i += 1) {
          const part = ch.parts[i];
          if (typeof part === "string") inner += part;
          else
            inner +=
              map && Object.hasOwn(map, part.key) ? serializeSsrVal(map[part.key]) : part.fallback;
        }
        return /** @type {any} */ (new SsrRaw(`<${ch.tag}${attrStr}>${inner}</${ch.tag}>`));
      }
      rootEl = tpl.proto.clone();
    } else if (c0 === 60 || source.trimStart().charCodeAt(0) === 60) {
      rootEl = unwrapSsrRoot(parseSsrMarkup(source));
    } else {
      rootEl = new SsrEl(source);
    }
  } else {
    throw new TypeError("ssr: source must be a non-empty string, SsrNode, or Array");
  }

  if (attrs) {
    for (const key in attrs) {
      if (key !== "do" && Object.hasOwn(attrs, key)) setSsrAttr(rootEl, key, attrs[key]);
    }
  }

  if (typeof content === "string" || typeof content === "number") {
    rootEl.textContent = String(content);
  } else if (isPlainMap(content, isSsrNode)) {
    for (const [key, rawVal] of Object.entries(content)) {
      const targets = querySsrTargets(rootEl, key);
      for (let i = 0; i < targets.length; i += 1) {
        targets[i].replaceChildren(cloneSsrInput(rawVal, cloneOffset + i));
      }
    }
  } else if (content !== undefined) {
    if (isMutating) rootEl.replaceChildren(content);
    else rootEl.append(content);
  }

  return rootEl;
}

/**
 * Progressive async HTML chunk streamer accepting `SsrNode`, strings/numbers, `Promise`, arrays,
 * functions `() => chunk`, or `AsyncIterable` / `Iterable` producers.
 * @param {unknown} input
 * @returns {AsyncGenerator<string, void, undefined>}
 */
async function* streamSsr(input) {
  const resolved = typeof input === "function" ? await input() : await input;
  if (resolved === null || resolved === undefined || resolved === false) return;
  if (isSsrNode(resolved)) {
    yield resolved.toString();
    return;
  }
  if (typeof resolved === "string" || typeof resolved === "number") {
    yield String(resolved);
    return;
  }
  if (Array.isArray(resolved)) {
    for (let i = 0; i < resolved.length; i += 1) yield* streamSsr(resolved[i]);
    return;
  }
  if (typeof resolved === "object" && Symbol.asyncIterator in resolved) {
    for await (const chunk of /** @type {AsyncIterable<unknown>} */ (resolved)) {
      yield* streamSsr(chunk);
    }
    return;
  }
  if (typeof resolved === "object" && Symbol.iterator in resolved) {
    for (const chunk of /** @type {Iterable<unknown>} */ (resolved)) {
      yield* streamSsr(chunk);
    }
    return;
  }
  throw new TypeError("ssr.stream: unsupported chunk type");
}

/**
 * Zero-dependency 1-pass server HTML/SVG/template serializer preserving `[data-lmn]` for hydration.
 * @type {import("./ssr.d.ts").SsrFn}
 */
export const ssr = /** @type {any} */ (
  Object.assign(
    function ssrBase(
      /** @type {unknown} */ source,
      /** @type {import("./ssr.d.ts").SsrAttrs | null | undefined} */ attrs,
      /** @type {import("./ssr.d.ts").SsrTree | import("./ssr.d.ts").SsrMap | undefined} */ content,
    ) {
      if (attrs == null && (typeof content === "string" || typeof content === "number")) {
        if (source instanceof SsrEl) {
          source.textContent = String(content);
          return source;
        }
        if (Array.isArray(source) && source.length === 1 && source[0] instanceof SsrEl) {
          source[0].textContent = String(content);
          return [source[0]];
        }
      }

      if (Array.isArray(source)) {
        if (source.length === 0) return [];
        const mapMode = isPlainMap(content, isSsrNode);
        return source.map((target, i) =>
          buildOrMutateSsrOne(
            target,
            attrs,
            content === undefined || mapMode
              ? content
              : /** @type {any} */ (cloneSsrInput(content, i)),
            i,
          ),
        );
      }
      return buildOrMutateSsrOne(source, attrs, content, 0);
    },
    {
      /** @param {string} id @param {string | null} markup */
      tpl(id, markup) {
        const cleanId = id.startsWith("#") ? id.slice(1) : id;
        if (markup === null) ssrTemplates.delete(cleanId);
        else ssrTemplates.set(cleanId, compileSsrTemplate(cleanId, markup));
      },
      stream: streamSsr,
    },
  )
);

/** Isomorphic alias of `ssr` so server code can swap `lmnop/dom` <-> `lmnop/ssr` with `import { lmn }`. */
export const lmn = ssr;
