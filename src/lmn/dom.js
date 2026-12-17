// @ts-check
import { collectTargetPaths, isPlainMap } from "./_shared.js";

const MAX_MARKUP_CACHE = 500;
const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_TAGS = new Set(
  "svg path circle rect g line polyline polygon text tspan textpath defs use symbol ellipse lineargradient radialgradient stop clippath mask pattern filter foreignobject image marker title desc switch animate animatetransform animatemotion set mpath fegaussianblur fedropshadow feoffset feblend fecolormatrix femerge femergenode".split(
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
 * @typedef {{
 *   doc: Document,
 *   proto: Element | DocumentFragment,
 *   strippedProto: Element | null,
 *   singleEl: boolean,
 *   canFastClone: boolean,
 *   targets: Array<{ key: string, path: number[] }>,
 *   groupedTargets: Array<{ key: string, paths: number[][] }>,
 * }} CompiledBlueprint
 */

/** @type {Map<string, CompiledBlueprint>} */
const markupCache = new Map();

/** @type {WeakMap<HTMLTemplateElement, CompiledBlueprint>} */
const templateCache = new WeakMap();

/** @type {WeakMap<Element, Array<{ key: unknown, el: Element, item: any }>>} */
const listRegistry = new WeakMap();

/** @param {string} key @param {CompiledBlueprint} val */
function cacheMarkup(key, val) {
  if (markupCache.size >= MAX_MARKUP_CACHE) {
    const oldest = markupCache.keys().next().value;
    if (oldest !== undefined) markupCache.delete(oldest);
  }
  markupCache.set(key, val);
}

/** @param {unknown} val @returns {val is Node} */
function isNode(val) {
  return Boolean(
    val &&
      typeof val === "object" &&
      typeof (/** @type {{ nodeType?: unknown }} */ (val).nodeType) === "number",
  );
}

/** @param {unknown} val @returns {val is Element} */
const isElement = (val) =>
  val !== null &&
  typeof val === "object" &&
  /** @type {{ nodeType?: unknown }} */ (val).nodeType === 1;

/** @param {unknown} val @returns {val is DocumentFragment} */
const isFragment = (val) =>
  val !== null &&
  typeof val === "object" &&
  /** @type {{ nodeType?: unknown }} */ (val).nodeType === 11;

/** @param {Node} root @param {readonly number[]} path @returns {Element} */
function hopDomPath(root, path) {
  let cur = root;
  for (let i = 0; i < path.length; i += 1) {
    let child = /** @type {Node} */ (cur.firstChild);
    for (let s = path[i]; s > 0; s -= 1) child = /** @type {Node} */ (child.nextSibling);
    cur = child;
  }
  return /** @type {Element} */ (cur);
}

/** @param {string} val */
const escapeAttrSelector = (val) => val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/**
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

/** @param {Element | DocumentFragment} node @returns {Element | DocumentFragment} */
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

/** @param {DocumentFragment} rawFrag @param {Document} doc @returns {CompiledBlueprint} */
function compileBlueprint(rawFrag, doc) {
  const adopted = cloneIntoDoc(rawFrag, doc);
  const unwrapped = unwrapSingleRoot(adopted);
  const singleEl = isElement(unwrapped);

  let hasCustomEl = false;
  /** @param {Node} cur */
  const checkCustom = (cur) => {
    if (cur.nodeType === 1) {
      const el = /** @type {Element} */ (cur);
      if (el.localName.includes("-") || el.hasAttribute("is")) {
        hasCustomEl = true;
        return;
      }
    }
    const kids = cur.childNodes;
    for (let i = 0; i < kids.length && !hasCustomEl; i += 1) {
      if (kids[i].nodeType === 1) checkCustom(kids[i]);
    }
  };
  checkCustom(unwrapped);

  const targets = collectTargetPaths(unwrapped, isElement, (el, k) => el.getAttribute(k), singleEl);
  /** @type {Map<string, number[][]>} */
  const grp = new Map();
  for (let i = 0; i < targets.length; i += 1) {
    const t = targets[i];
    let arr = grp.get(t.key);
    if (!arr) {
      arr = [];
      grp.set(t.key, arr);
    }
    arr.push(t.path);
  }
  const groupedTargets = [...grp.entries()].map(([key, paths]) => ({ key, paths }));
  const canFastClone = singleEl && !hasCustomEl;

  /** @type {Element | null} */
  let strippedProto = null;
  if (canFastClone && targets.length > 0) {
    strippedProto = /** @type {Element} */ (unwrapped.cloneNode(true));
    for (let i = 0; i < targets.length; i += 1) {
      hopDomPath(strippedProto, targets[i].path).removeAttribute("data-lmn");
    }
  }

  return {
    doc,
    proto: unwrapped,
    strippedProto,
    singleEl,
    canFastClone,
    targets,
    groupedTargets,
  };
}

/** @param {string} markup @param {Document} doc @returns {CompiledBlueprint} */
function getMarkupBlueprint(markup, doc) {
  const cached = markupCache.get(markup);
  if (cached && cached.doc === doc) return cached;

  const trimmed = markup.trim();
  const parser = new DOMParser();
  const parsed = parser.parseFromString(trimmed, "text/html");

  if (/^<template[\s>]/i.test(trimmed)) {
    const tpl = parsed.querySelector("template");
    if (tpl && "content" in tpl) {
      const bp = compileBlueprint(/** @type {HTMLTemplateElement} */ (tpl).content, doc);
      if (!cached) cacheMarkup(markup, bp);
      return bp;
    }
  }

  /** @type {Element} */
  let container = parsed.body;
  const leadTag = trimmed.match(/^<([a-z0-9-]+)/i)?.[1]?.toLowerCase() ?? "";
  const wrap = TABLE_WRAPS[leadTag];

  if (wrap && container.firstElementChild?.tagName.toLowerCase() !== leadTag) {
    const reparsed = parser.parseFromString(`${wrap[0]}${trimmed}${wrap[1]}`, "text/html");
    /** @type {Element | null} */
    let cur = reparsed.body;
    for (let d = 0; d < wrap[2] && cur; d += 1) cur = cur.firstElementChild;
    if (cur) container = cur;
  }

  const frag = doc.createDocumentFragment();
  for (const n of [...container.childNodes]) frag.appendChild(n);
  const bp = compileBlueprint(frag, doc);
  if (!cached) cacheMarkup(markup, bp);
  return bp;
}

/** @param {HTMLTemplateElement} tpl @param {Document} doc @returns {CompiledBlueprint} */
function getTemplateBlueprint(tpl, doc) {
  const cached = templateCache.get(tpl);
  if (cached && cached.doc === doc) return cached;
  const bp = compileBlueprint(tpl.content, doc);
  templateCache.set(tpl, bp);
  return bp;
}

/** @param {Element} el @param {string} text */
function setFastText(el, text) {
  const first = el.firstChild;
  if (first !== null && first.nodeType === 3 && first.nextSibling === null) {
    first.nodeValue = text;
  } else {
    el.textContent = text;
  }
}

/** @param {unknown} rawValue @param {number} index @param {Document} [doc] @returns {unknown} */
function cloneChildInput(rawValue, index, doc) {
  if (index === 0) return rawValue;
  if (Array.isArray(rawValue)) return rawValue.map((item) => cloneChildInput(item, index, doc));
  if (isNode(rawValue)) return doc ? cloneIntoDoc(rawValue, doc) : rawValue.cloneNode(true);
  return rawValue;
}

/**
 * @param {unknown} input
 * @param {Document} doc
 * @param {number} idx
 * @param {Set<Node>} seen
 * @param {Node[]} out
 */
function pushNormalized(input, doc, idx, seen, out) {
  if (typeof input === "string" || typeof input === "number") {
    out.push(doc.createTextNode(typeof input === "string" ? input : String(input)));
    return;
  }
  if (isNode(input)) {
    if (seen.has(input)) out.push(cloneIntoDoc(input, doc));
    else {
      seen.add(input);
      out.push(input);
    }
    return;
  }
  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i += 1) pushNormalized(input[i], doc, i, seen, out);
    return;
  }
  console.warn(
    `lmn: invalid child at index ${idx} (${input === null ? "null" : typeof input}); inserting empty TextNode to preserve childNodes parity.`,
  );
  out.push(doc.createTextNode(""));
}

/**
 * Normalize `LmnNode` into DOM Nodes with strict 1:1 index parity.
 * @param {unknown} input
 * @param {Document} doc
 * @returns {Node[]}
 */
function normalizeChildren(input, doc) {
  if (typeof input === "string" || typeof input === "number") {
    return [doc.createTextNode(typeof input === "string" ? input : String(input))];
  }
  if (isNode(input)) return [input];
  if (Array.isArray(input)) {
    /** @type {Node[]} */
    const out = [];
    const seen = new Set();
    for (let i = 0; i < input.length; i += 1) pushNormalized(input[i], doc, i, seen, out);
    return out;
  }
  console.warn(
    `lmn: invalid child at index 0 (${input === null ? "null" : typeof input}); inserting empty TextNode to preserve childNodes parity.`,
  );
  return [doc.createTextNode("")];
}

/**
 * @param {Element} rootEl
 * @param {Record<string, unknown>} map
 * @param {Document} doc
 * @param {number} cloneOffset
 * @returns {Record<string, Element[]>}
 */
function applyMap(rootEl, map, doc, cloneOffset) {
  /** @type {Record<string, Element[]>} */
  const matched = {};
  for (const [key, rawValue] of Object.entries(map)) {
    const targets = [...rootEl.querySelectorAll(`[data-lmn="${escapeAttrSelector(key)}"]`)];
    for (let i = 0; i < targets.length; i += 1) {
      const el = targets[i];
      el.removeAttribute("data-lmn");
      el.replaceChildren(
        ...normalizeChildren(cloneChildInput(rawValue, cloneOffset + i, doc), doc),
      );
    }
    matched[key] = targets;
  }
  return matched;
}

/** @param {Element} rootEl @param {Record<string, Element[]>} targets */
function collectLiveTargets(rootEl, targets) {
  for (const el of rootEl.querySelectorAll("[data-lmn]")) {
    const key = el.getAttribute("data-lmn");
    el.removeAttribute("data-lmn");
    if (key) {
      if (!targets[key]) targets[key] = [];
      targets[key].push(el);
    }
  }
  for (const key in targets) {
    if (Object.hasOwn(targets, key)) Object.freeze(targets[key]);
  }
}

/** @param {Element} el @param {string} key @param {unknown} val */
function setAttrValue(el, key, val) {
  if (val == null || val === false) {
    el.removeAttribute(key);
    return;
  }
  if (typeof val === "function" || typeof val === "object" || typeof val === "symbol") {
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

/** @param {unknown} err */
function ignoreAbortError(err) {
  if (/** @type {{ name?: unknown } | null} */ (err)?.name === "AbortError") return;
  throw err;
}

/** @param {Element} sym @param {Document} doc */
function wrapSymbol(sym, doc) {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  const use = doc.createElementNS(SVG_NS, "use");
  if (sym.id) use.setAttribute("href", `#${sym.id}`);
  svg.appendChild(use);
  return svg;
}

/** @type {WeakMap<Element, AbortController>} */
const doControllers = new WeakMap();

/** @param {Element} el */
function disposeElement(el) {
  const prev = doControllers.get(el);
  if (prev) {
    doControllers.delete(el);
    prev.abort();
  }
}

/** @param {unknown} raw @returns {Array<(ctx: import("./dom.d.ts").LmnDoContext<any>) => unknown> | null} */
function toDoList(raw) {
  if (typeof raw === "function") {
    return [/** @type {(ctx: import("./dom.d.ts").LmnDoContext<any>) => unknown} */ (raw)];
  }
  if (!Array.isArray(raw)) return null;
  const out = raw.filter((fn) => typeof fn === "function");
  return out.length > 0 ? out : null;
}

/**
 * @param {Array<(ctx: import("./dom.d.ts").LmnDoContext<any>) => unknown>} doList
 * @param {Element} el
 * @param {Record<string, readonly Element[]>} slots
 */
function runDoList(doList, el, slots) {
  disposeElement(el);
  const ctrl = new AbortController();
  doControllers.set(el, ctrl);
  const { signal } = ctrl;

  /**
   * @param {string} type
   * @param {EventListenerOrEventListenerObject} handler
   * @param {AddEventListenerOptions} [opts]
   */
  const on = (type, handler, opts) => {
    const mergedSig = opts?.signal ? AbortSignal.any([signal, opts.signal]) : signal;
    const listenerOpts = opts ? { ...opts, signal: mergedSig } : { signal: mergedSig };
    el.addEventListener(type, handler, listenerOpts);
    return () => el.removeEventListener(type, handler, listenerOpts);
  };

  /** @param {() => void} cleanup */
  const fx = (cleanup) => {
    if (typeof cleanup !== "function") return () => {};
    if (signal.aborted) {
      cleanup();
      return () => {};
    }
    let done = false;
    const run = () => {
      if (done) return;
      done = true;
      signal.removeEventListener("abort", run);
      cleanup();
    };
    signal.addEventListener("abort", run, { once: true });
    return run;
  };

  /**
   * @param {string} name
   * @param {unknown} [detail]
   * @param {CustomEventInit<any>} [init]
   */
  const evt = (name, detail, init) =>
    el.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, ...init, detail }));

  const ctx = Object.freeze({ el, slots, signal, on, fx, evt });

  for (let i = 0; i < doList.length; i += 1) {
    const out = doList[i](ctx);
    if (typeof out === "function") {
      fx(/** @type {() => void} */ (out));
    } else if (out && typeof (/** @type {{ then?: unknown }} */ (out).then) === "function") {
      Promise.resolve(out).catch(ignoreAbortError);
    }
  }
}

/**
 * @param {CompiledBlueprint} bp
 * @param {import("./dom.d.ts").LmnAttrs<any> | null | undefined} attrs
 * @param {import("./dom.d.ts").LmnNode | import("./dom.d.ts").LmnMap | undefined} content
 * @param {number} cloneOffset
 * @returns {Element}
 */
function instantiateBlueprint(bp, attrs, content, cloneOffset) {
  const doc = bp.doc;
  const doList = toDoList(attrs?.do);
  const hasDo = doList !== null;
  const hasDo2 = hasDo && bp.targets.length > 0;
  const hasMap =
    content !== undefined && typeof content === "object" && isPlainMap(content, isNode);
  const consumeAll = hasDo2 && !hasMap && content === undefined;

  /** @type {Element} */
  let rootEl;
  let preStripped = false;

  if (bp.canFastClone) {
    if (consumeAll && bp.strippedProto) {
      rootEl = /** @type {Element} */ (bp.strippedProto.cloneNode(true));
      preStripped = true;
    } else {
      rootEl = /** @type {Element} */ (bp.proto.cloneNode(true));
    }
  } else {
    const cloned = cloneIntoDoc(bp.proto, doc);
    if (isElement(cloned)) {
      rootEl = cloned;
    } else {
      rootEl = doc.createElement("div");
      rootEl.appendChild(cloned);
    }
  }

  if (attrs) {
    for (const key in attrs) {
      if (key !== "do" && Object.hasOwn(attrs, key)) setAttrValue(rootEl, key, attrs[key]);
    }
  }

  /** @type {Record<string, Element[]>} */
  let targets = {};

  if (typeof content === "string" || typeof content === "number") {
    rootEl.appendChild(doc.createTextNode(String(content)));
  } else if (hasMap) {
    const map = /** @type {Record<string, unknown>} */ (content);
    if (bp.singleEl) {
      /** @type {Map<string, Element[]>} */
      const byKey = new Map();
      for (let i = 0; i < bp.targets.length; i += 1) {
        const entry = bp.targets[i];
        const el = hopDomPath(rootEl, entry.path);
        let list = byKey.get(entry.key);
        if (!list) {
          list = [];
          byKey.set(entry.key, list);
        }
        list.push(el);
      }
      for (const [key, rawVal] of Object.entries(map)) {
        const list = byKey.get(key) ?? [];
        /** @type {Element[]} */
        const liveTargets = [];
        for (let i = 0; i < list.length; i += 1) {
          const el = list[i];
          if (!rootEl.contains(el)) continue;
          el.removeAttribute("data-lmn");
          if (typeof rawVal === "string" || typeof rawVal === "number") {
            setFastText(el, String(rawVal));
          } else {
            el.replaceChildren(
              ...normalizeChildren(
                cloneChildInput(rawVal, cloneOffset + liveTargets.length, doc),
                doc,
              ),
            );
          }
          liveTargets.push(el);
        }
        targets[key] = liveTargets;
      }
    } else {
      targets = applyMap(rootEl, map, doc, cloneOffset);
    }
  } else if (content !== undefined) {
    const childNodes = normalizeChildren(content, doc);
    if (childNodes.length > 0) rootEl.append(...childNodes);
  }

  if (hasDo) {
    if (hasDo2) {
      if (preStripped) {
        const groups = bp.groupedTargets;
        for (let i = 0; i < groups.length; i += 1) {
          const g = groups[i];
          const paths = g.paths;
          if (paths.length === 1) {
            targets[g.key] = /** @type {Element[]} */ (
              Object.freeze([hopDomPath(rootEl, paths[0])])
            );
          } else {
            const arr = new Array(paths.length);
            for (let j = 0; j < paths.length; j += 1) arr[j] = hopDomPath(rootEl, paths[j]);
            targets[g.key] = /** @type {Element[]} */ (Object.freeze(arr));
          }
        }
      } else if (!preStripped && rootEl.childNodes.length > 0) {
        collectLiveTargets(rootEl, targets);
      }
      Object.freeze(targets);
    }
    runDoList(doList, rootEl, targets);
  }

  return rootEl;
}

/**
 * @param {Element} rootEl
 * @param {boolean} isMutatingExisting
 * @param {import("./dom.d.ts").LmnAttrs<any> | null | undefined} attrs
 * @param {import("./dom.d.ts").LmnNode | import("./dom.d.ts").LmnMap | undefined} content
 * @param {number} cloneOffset
 * @returns {Element}
 */
function mutateElement(rootEl, isMutatingExisting, attrs, content, cloneOffset) {
  const rootDoc = rootEl.ownerDocument || document;

  if (attrs) {
    for (const key in attrs) {
      if (key !== "do" && Object.hasOwn(attrs, key)) setAttrValue(rootEl, key, attrs[key]);
    }
  }

  /** @type {Record<string, Element[]>} */
  let targets = {};
  if (typeof content === "string" || typeof content === "number") {
    const text = String(content);
    if (!isMutatingExisting) rootEl.appendChild(rootDoc.createTextNode(text));
    else setFastText(rootEl, text);
  } else if (isPlainMap(content, isNode)) {
    targets = applyMap(rootEl, content, rootDoc, cloneOffset);
  } else if (content !== undefined) {
    const childNodes = normalizeChildren(content, rootDoc);
    if (isMutatingExisting) rootEl.replaceChildren(...childNodes);
    else if (childNodes.length > 0) rootEl.append(...childNodes);
  }

  const doList = toDoList(attrs?.do);
  if (doList !== null) {
    if (rootEl.childNodes.length > 0) {
      collectLiveTargets(rootEl, targets);
    }
    runDoList(doList, rootEl, Object.freeze(targets));
  }

  return rootEl;
}

/**
 * @param {unknown} source
 * @param {import("./dom.d.ts").LmnAttrs<any> | null | undefined} attrs
 * @param {import("./dom.d.ts").LmnNode | import("./dom.d.ts").LmnMap | undefined} content
 * @param {number} [cloneOffset]
 * @returns {Element}
 */
function buildOrMutateOne(source, attrs, content, cloneOffset = 0) {
  const doc = (isNode(source) && source.ownerDocument) || document;

  if (isElement(source)) {
    if (source.tagName === "TEMPLATE" && "content" in source) {
      return instantiateBlueprint(
        getTemplateBlueprint(/** @type {HTMLTemplateElement} */ (source), doc),
        attrs,
        content,
        cloneOffset,
      );
    }
    if (source.tagName.toLowerCase() === "symbol") {
      return mutateElement(wrapSymbol(source, doc), false, attrs, content, cloneOffset);
    }
  } else if (typeof source === "string") {
    if (source.trim().length === 0) {
      throw new TypeError(
        "lmn: source must be a non-empty string, Element, DocumentFragment, or Array",
      );
    }
    const c0 = source.charCodeAt(0);
    if (c0 === 35) {
      const found = doc.getElementById(source.slice(1));
      if (!found) throw new Error(`lmn: element "${source}" not found`);
      const fDoc = found.ownerDocument || doc;
      if (found.tagName === "TEMPLATE" && "content" in found) {
        return instantiateBlueprint(
          getTemplateBlueprint(/** @type {HTMLTemplateElement} */ (found), fDoc),
          attrs,
          content,
          cloneOffset,
        );
      }
      if (found.tagName.toLowerCase() === "symbol") {
        return mutateElement(wrapSymbol(found, fDoc), false, attrs, content, cloneOffset);
      }
      return mutateElement(found, true, attrs, content, cloneOffset);
    }
    if (c0 === 60 || source.trimStart().charCodeAt(0) === 60) {
      return instantiateBlueprint(getMarkupBlueprint(source, doc), attrs, content, cloneOffset);
    }
    const el = SVG_TAGS.has(source.toLowerCase())
      ? doc.createElementNS(SVG_NS, source)
      : doc.createElement(source);
    return mutateElement(el, false, attrs, content, cloneOffset);
  } else if (isFragment(source)) {
    const unwrapped = unwrapSingleRoot(source);
    if (isElement(unwrapped)) {
      return mutateElement(unwrapped, false, attrs, content, cloneOffset);
    }
    const wrapDiv = doc.createElement("div");
    wrapDiv.appendChild(unwrapped);
    return mutateElement(wrapDiv, false, attrs, content, cloneOffset);
  } else {
    throw new TypeError(
      "lmn: source must be a non-empty string, Element, DocumentFragment, or Array",
    );
  }

  return mutateElement(source, true, attrs, content, cloneOffset);
}

/** @param {Int32Array} arr @returns {Int32Array} */
function computeLis(arr) {
  const n = arr.length;
  const p = new Int32Array(n);
  /** @type {number[]} */
  const tails = [];
  for (let i = 0; i < n; i += 1) {
    const v = arr[i];
    if (v < 0) continue;
    if (tails.length === 0 || arr[tails[tails.length - 1]] < v) {
      p[i] = tails.length > 0 ? tails[tails.length - 1] : -1;
      tails.push(i);
      continue;
    }
    let lo = 0;
    let hi = tails.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[tails[mid]] < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) p[i] = tails[lo - 1];
    tails[lo] = i;
  }
  let u = tails.length;
  const res = new Int32Array(u);
  let cur = u > 0 ? tails[u - 1] : -1;
  while (u > 0) {
    u -= 1;
    res[u] = cur;
    cur = p[cur];
  }
  return res;
}

/**
 * Zero-VDOM keyed list reconciler (head/tail prefix-suffix + 2-node swap + LIS minimal `insertBefore` moves).
 * @template TItem
 * @template {Element} [TParent=Element]
 * @template {Element} [TRow=Element]
 * @param {TParent} parent
 * @param {readonly TItem[]} items
 * @param {(item: TItem, index: number) => unknown} keyFn
 * @param {(item: TItem, index: number) => TRow} createFn
 * @param {(el: TRow, item: TItem, index: number) => void} [updateFn]
 * @returns {TParent}
 */
function reconcileList(parent, items, keyFn, createFn, updateFn) {
  if (!isElement(parent)) {
    throw new TypeError("lmn.list(parent, ...): parent must be a DOM Element");
  }
  const doc = parent.ownerDocument || document;
  const nextLen = items.length;
  const prev = listRegistry.get(parent);

  if (nextLen === 0) {
    if (!prev || prev.length > 0 || parent.firstChild !== null) parent.textContent = "";
    listRegistry.set(parent, []);
    return parent;
  }

  if (!prev || prev.length === 0) {
    if (parent.firstChild !== null) parent.textContent = "";
    /** @type {Array<{ key: unknown, el: Element, item: any }>} */
    const fresh = new Array(nextLen);
    const frag = doc.createDocumentFragment();
    for (let i = 0; i < nextLen; i += 1) {
      const item = items[i];
      const key = keyFn(item, i);
      const el = createFn(item, i);
      fresh[i] = { key, el, item };
      frag.appendChild(el);
    }
    parent.appendChild(frag);
    listRegistry.set(parent, fresh);
    return parent;
  }

  const prevLen = prev.length;
  /** @type {Array<{ key: unknown, el: Element, item: any }>} */
  const next = new Array(nextLen);

  let oldStart = 0;
  let newStart = 0;
  let oldEnd = prevLen - 1;
  let newEnd = nextLen - 1;

  while (oldStart <= oldEnd && newStart <= newEnd) {
    const item = items[newStart];
    const key = keyFn(item, newStart);
    const oldRec = prev[oldStart];
    if (!Object.is(oldRec.key, key)) break;
    if (updateFn && !Object.is(oldRec.item, item)) {
      updateFn(/** @type {TRow} */ (oldRec.el), item, newStart);
    }
    next[newStart] = { key, el: oldRec.el, item };
    oldStart += 1;
    newStart += 1;
  }

  while (oldStart <= oldEnd && newStart <= newEnd) {
    const item = items[newEnd];
    const key = keyFn(item, newEnd);
    const oldRec = prev[oldEnd];
    if (!Object.is(oldRec.key, key)) break;
    if (updateFn && !Object.is(oldRec.item, item)) {
      updateFn(/** @type {TRow} */ (oldRec.el), item, newEnd);
    }
    next[newEnd] = { key, el: oldRec.el, item };
    oldEnd -= 1;
    newEnd -= 1;
  }

  if (oldStart > oldEnd) {
    if (newStart <= newEnd) {
      const anchor = newEnd + 1 < nextLen ? next[newEnd + 1].el : null;
      const frag = doc.createDocumentFragment();
      for (let i = newStart; i <= newEnd; i += 1) {
        const item = items[i];
        const key = keyFn(item, i);
        const el = createFn(item, i);
        next[i] = { key, el, item };
        frag.appendChild(el);
      }
      parent.insertBefore(frag, anchor);
    }
    listRegistry.set(parent, next);
    return parent;
  }

  if (newStart > newEnd) {
    for (let i = oldStart; i <= oldEnd; i += 1) prev[i].el.remove();
    listRegistry.set(parent, next);
    return parent;
  }

  if (
    oldEnd - oldStart === newEnd - newStart &&
    Object.is(prev[oldStart].key, keyFn(items[newEnd], newEnd)) &&
    Object.is(prev[oldEnd].key, keyFn(items[newStart], newStart))
  ) {
    const aRec = prev[oldStart];
    const bRec = prev[oldEnd];
    const bNext = bRec.el.nextSibling;
    parent.insertBefore(bRec.el, aRec.el);
    parent.insertBefore(aRec.el, bNext);
    const itemStart = items[newStart];
    const itemEnd = items[newEnd];
    if (updateFn) {
      if (!Object.is(bRec.item, itemStart))
        updateFn(/** @type {TRow} */ (bRec.el), itemStart, newStart);
      if (!Object.is(aRec.item, itemEnd)) updateFn(/** @type {TRow} */ (aRec.el), itemEnd, newEnd);
    }
    next[newStart] = { key: bRec.key, el: bRec.el, item: itemStart };
    next[newEnd] = { key: aRec.key, el: aRec.el, item: itemEnd };
    oldStart += 1;
    newStart += 1;
    oldEnd -= 1;
    newEnd -= 1;
    while (oldStart <= oldEnd) {
      const it = items[newStart];
      const ky = keyFn(it, newStart);
      const rc = prev[oldStart];
      if (!Object.is(rc.key, ky)) break;
      if (updateFn && !Object.is(rc.item, it)) updateFn(/** @type {TRow} */ (rc.el), it, newStart);
      next[newStart] = { key: ky, el: rc.el, item: it };
      oldStart += 1;
      newStart += 1;
    }
    if (oldStart > oldEnd && newStart > newEnd) {
      listRegistry.set(parent, next);
      return parent;
    }
  }

  /** @type {Map<unknown, number>} */
  const oldKeyToIdx = new Map();
  for (let i = oldStart; i <= oldEnd; i += 1) oldKeyToIdx.set(prev[i].key, i);

  const midLen = newEnd - newStart + 1;
  const sources = new Int32Array(midLen);
  sources.fill(-1);
  let moved = false;
  let maxOldIdxSeen = -1;
  let reusedCount = 0;

  for (let i = 0; i < midLen; i += 1) {
    const newIdx = newStart + i;
    const item = items[newIdx];
    const key = keyFn(item, newIdx);
    const oldIdx = oldKeyToIdx.get(key);
    if (oldIdx !== undefined) {
      oldKeyToIdx.delete(key);
      sources[i] = oldIdx;
      reusedCount += 1;
      if (oldIdx < maxOldIdxSeen) moved = true;
      else maxOldIdxSeen = oldIdx;
      const oldRec = prev[oldIdx];
      if (updateFn && !Object.is(oldRec.item, item)) {
        updateFn(/** @type {TRow} */ (oldRec.el), item, newIdx);
      }
      next[newIdx] = { key, el: oldRec.el, item };
    } else {
      const el = createFn(item, newIdx);
      next[newIdx] = { key, el, item };
    }
  }

  if (reusedCount === 0 && oldStart === 0 && oldEnd === prevLen - 1) {
    const frag = doc.createDocumentFragment();
    for (let i = 0; i < nextLen; i += 1) frag.appendChild(next[i].el);
    parent.replaceChildren(frag);
    listRegistry.set(parent, next);
    return parent;
  }

  for (const unusedIdx of oldKeyToIdx.values()) prev[unusedIdx].el.remove();

  const seq = moved ? computeLis(sources) : null;
  let seqPtr = seq ? seq.length - 1 : -1;

  for (let i = midLen - 1; i >= 0; i -= 1) {
    const newIdx = newStart + i;
    const anchor = newIdx + 1 < nextLen ? next[newIdx + 1].el : null;
    if (sources[i] === -1) {
      parent.insertBefore(next[newIdx].el, anchor);
    } else if (moved) {
      if (seqPtr >= 0 && seq && i === seq[seqPtr]) seqPtr -= 1;
      else parent.insertBefore(next[newIdx].el, anchor);
    }
  }

  listRegistry.set(parent, next);
  return parent;
}

/**
 * Register a reparent-safe Custom Element class with microtask-deferred teardown.
 * @param {string} tagName
 */
function defineElement(tagName) {
  const ce = globalThis.customElements;
  if (!ce || ce.get(tagName)) return;
  const Base = globalThis.HTMLElement ?? class {};
  class LmnopElement extends Base {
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
  ce.define(tagName, LmnopElement);
}

/** @type {HTMLElement | null} */
let livePolite = null;
/** @type {HTMLElement | null} */
let liveAssertive = null;
let lastAnnounceAt = Number.NEGATIVE_INFINITY;
const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** @param {"polite" | "assertive"} politeness */
function ensureLiveRegion(politeness) {
  const doc = globalThis.document;
  if (!doc?.body) return null;
  const existing = politeness === "assertive" ? liveAssertive : livePolite;
  if (existing?.isConnected) return existing;

  const region = doc.createElement("div");
  region.setAttribute("role", "status");
  region.setAttribute("aria-live", politeness);
  region.setAttribute("aria-atomic", "true");
  region.style.position = "fixed";
  region.style.width = "1px";
  region.style.height = "1px";
  region.style.overflow = "hidden";
  region.style.clipPath = "inset(50%)";
  region.style.whiteSpace = "nowrap";
  doc.body.append(region);

  if (politeness === "assertive") liveAssertive = region;
  else livePolite = region;
  return region;
}

/**
 * Announce a status string via a throttled live region so high-rate streams never flood AT.
 * @param {string} text
 * @param {import("./dom.d.ts").AnnounceOptions} [opts]
 */
function announce(text, opts = {}) {
  const politeness = opts.politeness === "assertive" ? "assertive" : "polite";
  const cooldown = typeof opts.cooldown === "number" && opts.cooldown >= 0 ? opts.cooldown : 1500;
  const t = nowMs();
  if (politeness !== "assertive" && t - lastAnnounceAt < cooldown) return;
  lastAnnounceAt = t;

  const el = ensureLiveRegion(politeness);
  if (!el) return;
  el.textContent = "";
  queueMicrotask(() => {
    if (el.isConnected) el.textContent = text;
  });
}

/**
 * Stateless DOM/SVG/template creator, in-place `Element | Element[]` mutator, and `lmn.list` reconciler.
 * @type {import("./dom.d.ts").LmnFn}
 */
export const lmn = /** @type {any} */ (
  Object.assign(
    function lmnBase(
      /** @type {unknown} */ source,
      /** @type {import("./dom.d.ts").LmnAttrs<any> | null | undefined} */ attrs,
      /** @type {import("./dom.d.ts").LmnNode | import("./dom.d.ts").LmnMap | undefined} */ content,
    ) {
      if (attrs == null && (typeof content === "string" || typeof content === "number")) {
        const el = Array.isArray(source) ? (source.length === 1 ? source[0] : null) : source;
        if (isElement(el)) {
          const tag = el.tagName;
          if (tag !== "TEMPLATE" && tag !== "SYMBOL" && tag !== "symbol") {
            setFastText(el, typeof content === "string" ? content : String(content));
            return source;
          }
        }
      }

      if (Array.isArray(source)) {
        const len = source.length;
        if (len === 0) return [];
        if (len === 1) return [buildOrMutateOne(source[0], attrs, content, 0)];
        const mapMode = isPlainMap(content, isNode);
        const out = new Array(len);
        for (let i = 0; i < len; i += 1) {
          out[i] = buildOrMutateOne(
            source[i],
            attrs,
            content === undefined || mapMode
              ? content
              : /** @type {import("./dom.d.ts").LmnNode} */ (cloneChildInput(content, i)),
            i,
          );
        }
        return out;
      }

      return buildOrMutateOne(source, attrs, content, 0);
    },
    { list: reconcileList, define: defineElement, announce, dispose: disposeElement },
  )
);

export const dom = lmn;
