import assert from "node:assert/strict";
import test from "node:test";
import { lmn, op } from "../src/index.js";

function installDomStub() {
  const byId = new Map();

  class FakeClassList {
    constructor(el) {
      this.el = el;
      this.set = new Set();
    }
    add(...tokens) {
      for (const t of tokens) this.set.add(t);
      this._sync();
    }
    remove(...tokens) {
      for (const t of tokens) this.set.delete(t);
      this._sync();
    }
    toggle(token, force) {
      const shouldAdd = force === undefined ? !this.set.has(token) : Boolean(force);
      if (shouldAdd) this.set.add(token);
      else this.set.delete(token);
      this._sync();
      return shouldAdd;
    }
    _sync() {
      this.el.attrs.set("class", [...this.set].join(" "));
    }
  }

  class FakeNode {
    constructor(nodeType, nodeName = "#node") {
      this.nodeType = nodeType;
      this.nodeName = nodeName;
      this.childNodes = [];
      this.parentNode = null;
    }
    cloneNode() {
      if (this.nodeType === 3) return new FakeTextNode(this.textContent);
      return this;
    }
  }

  class FakeTextNode extends FakeNode {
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
  }

  class FakeElement extends FakeNode {
    constructor(tagName, namespaceURI = "http://www.w3.org/1999/xhtml") {
      super(1, tagName.toUpperCase());
      this.tagName = tagName.toUpperCase();
      this.namespaceURI = namespaceURI;
      this.id = "";
      this.attrs = new Map();
      this.listeners = new Map();
      this.classList = new FakeClassList(this);
    }
    setAttribute(k, v) {
      const val = String(v);
      this.attrs.set(k, val);
      if (k === "id") {
        this.id = val;
        byId.set(val, this);
      }
      if (k === "class") {
        this.classList.set = new Set(val.split(/\s+/).filter(Boolean));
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
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(ev) {
      const set = this.listeners.get(ev.type);
      if (set) {
        for (const fn of [...set]) fn.call(this, ev);
      }
    }
    append(...nodes) {
      for (const n of nodes) {
        const node = n instanceof FakeNode ? n : new FakeTextNode(n);
        node.parentNode = this;
        this.childNodes.push(node);
      }
    }
    prepend(...nodes) {
      const normalized = nodes.map((n) => (n instanceof FakeNode ? n : new FakeTextNode(n)));
      for (const n of normalized) n.parentNode = this;
      this.childNodes.unshift(...normalized);
    }
    replaceChildren(...nodes) {
      this.childNodes = [];
      this.append(...nodes);
    }
    replaceWith(...nodes) {
      const parent = this.parentNode;
      if (!parent) return;
      const idx = parent.childNodes.indexOf(this);
      if (idx === -1) return;
      const normalized = nodes.map((n) => (n instanceof FakeNode ? n : new FakeTextNode(n)));
      for (const n of normalized) n.parentNode = parent;
      parent.childNodes.splice(idx, 1, ...normalized);
    }
    querySelectorAll(selector) {
      const m = selector.match(/^\[data-lmn="([^"]+)"\]$/);
      const out = [];
      const walk = (el) => {
        for (const child of el.childNodes) {
          if (child instanceof FakeElement) {
            if (selector === "*" || (m && child.getAttribute("data-lmn") === m[1])) {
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

  class FakeFragment extends FakeNode {
    constructor() {
      super(11, "#document-fragment");
    }
    get childElementCount() {
      return this.childNodes.filter((n) => n instanceof FakeElement).length;
    }
    get firstElementChild() {
      return this.childNodes.find((n) => n instanceof FakeElement) ?? null;
    }
    appendChild(n) {
      n.parentNode = this;
      this.childNodes.push(n);
    }
  }

  globalThis.Node = FakeNode;
  globalThis.Element = FakeElement;
  globalThis.DocumentFragment = FakeFragment;
  globalThis.document = {
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (ns, tag) => new FakeElement(tag, ns),
    createTextNode: (txt) => new FakeTextNode(txt),
    createDocumentFragment: () => new FakeFragment(),
    getElementById: (id) => byId.get(id) ?? null,
  };
}

installDomStub();

test("lmn builds HTML/SVG/#id/symbol, applies class/data/attrs, and replaces [data-lmn] with shared signal", () => {
  const count = op.signal(2);
  const active = op.signal(true);
  const lid = lmn.id("row");
  assert.equal(lid.claim("row-0"), true);
  assert.equal(lid.has("row-0"), true);
  assert.equal(lid(), "row-1");
  assert.equal(lid.release("row-0"), true);

  const sym = new Element("symbol");
  sym.setAttribute("id", "icon-bolt");
  const iconSvg = lmn("#icon-bolt", { class: ["icon", "sm"] });
  assert.equal(iconSvg.tagName, "SVG");

  const card = lmn(
    "div",
    {
      id: lid(),
      class: { add: "base stale", remove: "stale", toggle: [active, "is-live"] },
      data: { role: "item", ready: true, skip: false },
      hidden: () => !active(),
      disabled: true,
      "aria-label": "card",
      _root(el, { slots }) {
        el.setAttribute("data-slots", String(Object.keys(slots).length));
      },
    },
    "hello",
  );

  assert.equal(card.getAttribute("id"), "row-2");
  assert.equal(card.classList.set.has("base"), true);
  assert.equal(card.classList.set.has("stale"), false);
  assert.equal(card.classList.set.has("is-live"), true);
  assert.equal(card.getAttribute("data-role"), "item");
  assert.equal(card.getAttribute("hidden"), null);

  active.set(false);
  assert.equal(card.classList.set.has("is-live"), false);
  assert.equal(card.getAttribute("hidden"), "");

  const s1 = new Element("span");
  s1.setAttribute("data-lmn", "abc");
  const s2 = new Element("span");
  s2.setAttribute("data-lmn", "abc");
  const box = new Element("div");
  box.append(s1, s2);

  const built = lmn(box, null, {
    abc: [5, () => count.get()],
  });
  assert.equal(built.childNodes[1].textContent, "2");
  assert.equal(built.childNodes[3].textContent, "2");

  count.set(9);
  assert.equal(count.peek(), 9);
  assert.equal(built.childNodes[1].textContent, "9");
  assert.equal(built.childNodes[3].textContent, "9");
});

test("op awaits tasks, handles abort/supersede, and mount modes respect persist opt-out", async () => {
  const [a, b] = await op({ abort: false }, Promise.resolve(10), () => Promise.resolve(20));
  assert.deepEqual([a, b], [10, 20]);

  const ac = new AbortController();
  const pending = op(
    { signal: ac.signal },
    ({ signal }) =>
      new Promise((resolve) => {
        signal.addEventListener("abort", () => resolve("cancelled"), { once: true });
      }),
  );
  op.abort(ac, "manual-stop");
  assert.deepEqual(await pending, []);

  let clicks = 0;
  const root = new Element("div");
  root.setAttribute("id", "mount-root");

  const keptBtn = lmn("button", {
    persist: true,
    on: {
      click: [
        () => {
          clicks += 1;
        },
        { passive: true },
      ],
    },
  });
  lmn.mount("#mount-root", keptBtn);
  lmn.mount(root, lmn("span", null, "top"), { mode: "prepend" });
  lmn.mount(root, lmn("span", null, "bottom"), { mode: "append" });

  // Replace with persist: true keeps keptBtn listener alive
  lmn.mount(root, lmn("div"), { persist: true });
  keptBtn.dispatchEvent(new Event("click"));
  assert.equal(clicks, 1);

  // Explicit teardown removes listener
  const autoBtn = lmn("button", {
    on: {
      click: () => {
        clicks += 1;
      },
    },
  });
  lmn.mount(root, autoBtn);
  lmn.mount(root, lmn("div"));
  autoBtn.dispatchEvent(new Event("click"));
  assert.equal(clicks, 1);
});
