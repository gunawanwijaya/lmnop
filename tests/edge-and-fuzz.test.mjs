import assert from "node:assert/strict";
import test from "node:test";
import { lmn, op } from "../src/index.js";

/**
 * Build an isolated DOM realm (can be called twice to simulate main document + cross-realm iframe).
 */
function createRealm(realmName) {
  const byId = new Map();

  class RealmNode {
    constructor(nodeType, nodeName = "#node") {
      this.realm = realmName;
      this.nodeType = nodeType;
      this.nodeName = nodeName;
      this.childNodes = [];
      this.parentNode = null;
      this.ownerDocument = realmDoc;
    }
    get firstChild() {
      return this.childNodes[0] ?? null;
    }
    cloneNode(deep = false) {
      if (this.nodeType === 3) return new RealmText(this.textContent);
      if (this.nodeType === 11) {
        const copy = new RealmFragment();
        if (deep) {
          for (const child of this.childNodes) copy.appendChild(child.cloneNode(true));
        }
        return copy;
      }
      if (this.nodeType === 1) {
        const copy = new RealmElement(this.localName, this.namespaceURI);
        for (const [k, v] of this.attrs.entries()) copy.setAttribute(k, v);
        if (deep) {
          for (const child of this.childNodes) copy.appendChild(child.cloneNode(true));
        }
        return copy;
      }
      return this;
    }
  }

  function detach(node) {
    if (node.parentNode) {
      const idx = node.parentNode.childNodes.indexOf(node);
      if (idx !== -1) node.parentNode.childNodes.splice(idx, 1);
      node.parentNode = null;
    }
  }

  function expand(rawNodes) {
    const out = [];
    for (const n of rawNodes) {
      if (n && typeof n === "object" && n.nodeType === 11) {
        const moved = [...n.childNodes];
        n.childNodes.length = 0;
        for (const child of moved) {
          child.parentNode = null;
          out.push(child);
        }
      } else if (n && typeof n === "object" && typeof n.nodeType === "number") {
        detach(n);
        out.push(n);
      } else {
        out.push(new RealmText(n));
      }
    }
    return out;
  }

  class RealmText extends RealmNode {
    constructor(text) {
      super(3, "#text");
      this._text = String(text ?? "");
    }
    get textContent() {
      return this._text;
    }
    set textContent(v) {
      this._text = String(v ?? "");
    }
    get nodeValue() {
      return this._text;
    }
    set nodeValue(v) {
      this._text = String(v ?? "");
    }
  }

  class RealmFragment extends RealmNode {
    constructor() {
      super(11, "#document-fragment");
    }
    get childElementCount() {
      return this.childNodes.filter((n) => n.nodeType === 1).length;
    }
    get firstElementChild() {
      return this.childNodes.find((n) => n.nodeType === 1) ?? null;
    }
    appendChild(n) {
      for (const item of expand([n])) {
        item.parentNode = this;
        this.childNodes.push(item);
      }
      return n;
    }
  }

  class RealmElement extends RealmNode {
    constructor(tagName, namespaceURI = "http://www.w3.org/1999/xhtml") {
      super(1, tagName.toUpperCase());
      this.localName = tagName;
      this.tagName = tagName.toUpperCase();
      this.namespaceURI = namespaceURI;
      this.id = "";
      this.attrs = new Map();
      if (this.tagName === "TEMPLATE") {
        this.content = new RealmFragment();
      }
    }
    get firstElementChild() {
      return this.childNodes.find((n) => n.nodeType === 1) ?? null;
    }
    get textContent() {
      return this.childNodes.map((n) => n.textContent).join("");
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === "id") {
        this.id = val;
        byId.set(val, this);
      }
    }
    getAttribute(k) {
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(k) {
      this.attrs.delete(k);
    }
    appendChild(n) {
      this.append(n);
      return n;
    }
    append(...nodes) {
      for (const item of expand(nodes)) {
        item.parentNode = this;
        this.childNodes.push(item);
      }
    }
    replaceChildren(...nodes) {
      for (const existing of this.childNodes) existing.parentNode = null;
      this.childNodes = [];
      this.append(...nodes);
    }
    replaceWith(...nodes) {
      const parent = this.parentNode;
      if (!parent) return;
      const idx = parent.childNodes.indexOf(this);
      if (idx === -1) return;
      this.parentNode = null;
      const list = expand(nodes);
      for (const item of list) item.parentNode = parent;
      parent.childNodes.splice(idx, 1, ...list);
    }
    querySelectorAll(selector) {
      const m = selector.match(/^\[data-lmn(?:="([^"]+)")?\]$/);
      const out = [];
      const walk = (el) => {
        for (const child of el.childNodes) {
          if (child.nodeType === 1) {
            if (
              m &&
              (m[1]
                ? child.getAttribute("data-lmn") === m[1]
                : child.getAttribute("data-lmn") !== null)
            ) {
              out.push(child);
            }
            walk(child);
          }
        }
      };
      walk(this);
      return out;
    }
  }

  /**
   * Minimal HTML/SVG parser that simulates real browser stripping of bare table tags (`<tr>`/`<td>`/`<col>`).
   */
  class RealmDOMParser {
    parseFromString(markup, mime) {
      if (mime === "image/svg+xml") {
        const svg = new RealmElement("svg", "http://www.w3.org/2000/svg");
        svg.appendChild(new RealmElement("path", "http://www.w3.org/2000/svg"));
        return { documentElement: svg };
      }

      const body = new RealmElement("body");
      const trimmed = markup.trim();

      // Simulate real browser HTML5 parser stripping bare table-part tags outside <table>
      if (/^<(?:tr|td|th|thead|tbody|tfoot|caption|colgroup|col)[\s>]/i.test(trimmed)) {
        body.appendChild(new RealmText(trimmed.replace(/<[^>]+>/g, "")));
        return { body };
      }

      // Parse nested tags cleanly with a simple stack
      const stack = [body];
      const tokenRe = /<\/([a-z0-9-]+)>|<([a-z0-9-]+)([^>]*)>|([^<]+)/gi;
      for (const match of trimmed.matchAll(tokenRe)) {
        if (match[1]) {
          if (stack.length > 1) stack.pop();
        } else if (match[2]) {
          const el = new RealmElement(match[2]);
          for (const attr of match[3].matchAll(/([a-z0-9-]+)="([^"]*)"/gi)) {
            el.setAttribute(attr[1], attr[2]);
          }
          stack[stack.length - 1].appendChild(el);
          if (!/^(?:col|br|hr|img|input|meta)$/i.test(match[2]) && !match[3].trim().endsWith("/")) {
            stack.push(el);
          }
        } else if (match[4]) {
          stack[stack.length - 1].appendChild(new RealmText(match[4]));
        }
      }
      return { body };
    }
  }

  const realmDoc = {
    realm: realmName,
    createElement: (tag) => new RealmElement(tag),
    createElementNS: (ns, tag) => new RealmElement(tag, ns),
    createTextNode: (txt) => new RealmText(txt),
    createDocumentFragment: () => new RealmFragment(),
    getElementById: (id) => byId.get(id) ?? null,
    importNode(node, deep = false) {
      const cloned = node.cloneNode(deep);
      const adopt = (n) => {
        n.ownerDocument = realmDoc;
        n.realm = realmName;
        for (const c of n.childNodes) adopt(c);
      };
      adopt(cloned);
      return cloned;
    },
  };

  return {
    Node: RealmNode,
    Element: RealmElement,
    DocumentFragment: RealmFragment,
    DOMParser: RealmDOMParser,
    document: realmDoc,
  };
}

const mainRealm = createRealm("main");
globalThis.Node = mainRealm.Node;
globalThis.Element = mainRealm.Element;
globalThis.DocumentFragment = mainRealm.DocumentFragment;
globalThis.DOMParser = mainRealm.DOMParser;
globalThis.document = mainRealm.document;

/** Deterministic Mulberry32 PRNG for reproducible fuzzing. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("lmn handles cross-realm iframe elements, fragments, and importNode cloning", () => {
  const iframeRealm = createRealm("iframe");
  const iframeEl = iframeRealm.document.createElement("section");
  const iframeSlot = iframeRealm.document.createElement("span");
  iframeSlot.setAttribute("data-lmn", "label");
  iframeEl.appendChild(iframeSlot);

  // Truly cross-realm: fails `instanceof` against main globals
  assert.equal(iframeEl instanceof globalThis.Element, false);
  assert.equal(iframeEl instanceof globalThis.Node, false);

  // Mutates cross-realm element in-place and stamps slot text using iframe's ownerDocument
  const out = lmn(iframeEl, { "data-in-frame": "yes", hidden: false }, { label: "inside-frame" });
  assert.equal(out, iframeEl);
  assert.equal(iframeEl.getAttribute("data-in-frame"), "yes");
  assert.equal(iframeEl.textContent, "inside-frame");
  assert.equal(iframeEl.childNodes[0].ownerDocument, iframeRealm.document);

  // Cross-realm element as child inside main-realm parent
  const host = lmn("div", null, [iframeEl]);
  assert.equal(host.childNodes[0], iframeEl);

  // Cached markup cloned into cross-realm document via importNode
  const iframeFrag = iframeRealm.document.createDocumentFragment();
  iframeFrag.appendChild(iframeRealm.document.createElement("p"));
  const unwrapped = lmn(iframeFrag, { class: "frame-p" }, "copied");
  assert.equal(unwrapped.tagName, "P");
  assert.equal(unwrapped.ownerDocument, iframeRealm.document);
  assert.equal(unwrapped.childNodes[0].ownerDocument, iframeRealm.document);
});

test("lmn accepts DocumentFragment sources, void/custom/SVG tags, and table markup fragments", () => {
  // Single-root DocumentFragment unwraps cleanly
  const singleFrag = document.createDocumentFragment();
  singleFrag.appendChild(document.createTextNode("   "));
  singleFrag.appendChild(lmn("article", { class: "post" }, "body"));
  const post = lmn(singleFrag, { "data-ok": true });
  assert.equal(post.tagName, "ARTICLE");
  assert.equal(post.getAttribute("data-ok"), "");

  // Multi-root DocumentFragment wraps in <div>
  const multiFrag = document.createDocumentFragment();
  multiFrag.appendChild(lmn("span", null, "a"));
  multiFrag.appendChild(lmn("span", null, "b"));
  const wrapped = lmn(multiFrag, { class: "pair" });
  assert.equal(wrapped.tagName, "DIV");
  assert.equal(wrapped.getAttribute("class"), "pair");
  assert.equal(wrapped.childNodes.length, 2);

  // Void tags, custom elements, and camelCase SVG tags
  const inp = lmn("input", { type: "number", value: 0, disabled: false });
  assert.equal(inp.tagName, "INPUT");
  assert.equal(inp.getAttribute("value"), "0");
  assert.equal(inp.getAttribute("disabled"), null);

  const custom = lmn("pos-receipt-line", { sku: "KOPI-01" }, "18000");
  assert.equal(custom.tagName, "POS-RECEIPT-LINE");
  assert.equal(custom.namespaceURI, "http://www.w3.org/1999/xhtml");

  for (const svgTag of ["linearGradient", "clipPath", "foreignObject", "ellipse", "tspan"]) {
    const svgNode = lmn(svgTag, { id: `id-${svgTag}` });
    assert.equal(svgNode.namespaceURI, "http://www.w3.org/2000/svg");
    assert.equal(svgNode.localName, svgTag);
  }

  // Table markup fragments recover via TABLE_WRAPS when DOMParser strips bare table tags
  const tr = lmn("<tr><td>A</td><td>B</td></tr>");
  assert.equal(tr.tagName, "TR");
  assert.equal(tr.childNodes.length, 2);
  assert.equal(tr.textContent, "AB");

  const td = lmn("<td>cell</td>");
  assert.equal(td.tagName, "TD");
  assert.equal(td.textContent, "cell");

  const tbody = lmn("<tbody><tr><th>H</th></tr></tbody>");
  assert.equal(tbody.tagName, "TBODY");
  assert.equal(tbody.textContent, "H");

  const col = lmn('<col span="2">');
  assert.equal(col.tagName, "COL");
  assert.equal(col.getAttribute("span"), "2");
});

test("seeded fuzz: lmn handles 500 randomized trees, weird attrs, and XSS payloads safely", () => {
  const SEED = 0x51a7e123;
  const rand = mulberry32(SEED);
  const tags = ["div", "span", "input", "x-widget", "svg", "linearGradient", "tspan", "tr"];
  const weirdValues = [
    "",
    0,
    -0,
    Number.NaN,
    true,
    false,
    null,
    undefined,
    '"><img src=x onerror=alert(1)>',
    "<script>alert(1)</script>",
    "Rp 18.000",
  ];

  const makeChild = (depth) => {
    const r = rand();
    if (depth > 2 || r < 0.65) {
      return weirdValues[Math.floor(rand() * weirdValues.length)];
    }
    if (r < 0.85) {
      const len = Math.floor(rand() * 4);
      return Array.from({ length: len }, () => makeChild(depth + 1));
    }
    return lmn(tags[Math.floor(rand() * tags.length)], null, makeChild(depth + 1));
  };

  for (let i = 0; i < 500; i += 1) {
    const tag = tags[Math.floor(rand() * tags.length)];
    const attrs = {
      "data-i": i,
      "data-val": weirdValues[Math.floor(rand() * weirdValues.length)],
      "data-xss": '"><svg onload=1>',
    };
    const child = makeChild(0);
    const el = lmn(tag, attrs, child);

    assert.equal(el.nodeType, 1, `seed=${SEED} iter=${i}`);
    assert.equal(el.getAttribute("data-i"), String(i), `seed=${SEED} iter=${i}`);
    assert.equal(el.getAttribute("data-xss"), '"><svg onload=1>', `seed=${SEED} iter=${i}`);

    // Mutate in-place via Element[] overload
    const mutated = lmn([el], { "data-mut": true }, "replaced");
    assert.equal(mutated.length, 1);
    assert.equal(el.textContent, "replaced");
  }
});

test("seeded fuzz: op state resists prototype keys and stays race-free across 300 randomized storms", async () => {
  const SEED = 0x9e3779b9;
  const rand = mulberry32(SEED);
  const protoKeys = ["__proto__", "constructor", "toString", "valueOf", "hasOwnProperty"];

  // Prototype-pollution safety on state proxy (backed by Object.create(null))
  await op({ key: "fuzz-proto", state: { safe: 1 } }, async ({ state, bind }) => {
    let observed = "";
    bind(
      () => `${state.safe}:${state.constructor ?? ""}:${state.toString ?? ""}`,
      (v) => {
        observed = String(v);
      },
    );
    for (const k of protoKeys) {
      state[k] = `val-${k}`;
    }
    await Promise.resolve();
    assert.equal({}.polluted, undefined);
    assert.equal(observed, "1:val-constructor:val-toString");
  });

  // Randomized concurrent lane storm across 5 lanes
  const lanes = ["a", "b", "c", "d", "e"];
  const highestByLane = Object.fromEntries(lanes.map((k) => [k, -1]));
  let staleCommits = 0;
  const tasks = [];

  for (let seq = 0; seq < 300; seq += 1) {
    const lane = lanes[Math.floor(rand() * lanes.length)];
    const delayMs = Math.floor(rand() * 8);
    const selfAbort = rand() < 0.15;

    tasks.push(
      op({ key: `fuzz-${lane}` }, async ({ signal, abort }) => {
        if (selfAbort) {
          abort("fuzz-self");
          return seq;
        }
        await new Promise((resolve) => {
          const t = setTimeout(resolve, delayMs);
          signal.addEventListener(
            "abort",
            () => {
              clearTimeout(t);
              resolve(undefined);
            },
            { once: true },
          );
        });
        return seq;
      }).then((res) => {
        if (res !== undefined) {
          if (res < highestByLane[lane]) staleCommits += 1;
          highestByLane[lane] = res;
        }
      }),
    );
  }

  await Promise.all(tasks);
  await op();
  assert.equal(staleCommits, 0, `seed=${SEED} staleCommits=${staleCommits}`);
});
