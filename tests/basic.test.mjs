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
      this.ownerDocument = null;
    }
    get firstChild() {
      return this.childNodes[0] ?? null;
    }
    cloneNode(deep = false) {
      if (this.nodeType === 3) return new FakeTextNode(this.textContent);
      if (this instanceof FakeFragment) {
        const copy = new FakeFragment();
        if (deep) {
          for (const child of this.childNodes) {
            copy.appendChild(child.cloneNode(true));
          }
        }
        return copy;
      }
      if (this instanceof FakeElement) {
        const copy = new FakeElement(this.tagName.toLowerCase(), this.namespaceURI);
        for (const [k, v] of this.attrs.entries()) {
          copy.setAttribute(k, v);
        }
        if (deep) {
          for (const child of this.childNodes) {
            copy.appendChild(child.cloneNode(true));
          }
        }
        return copy;
      }
      return this;
    }
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx !== -1) {
        this.childNodes.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    }
  }

  function detachFromParent(node) {
    if (node.parentNode) {
      const siblings = node.parentNode.childNodes;
      const idx = siblings.indexOf(node);
      if (idx !== -1) siblings.splice(idx, 1);
      node.parentNode = null;
    }
  }

  function expandNodes(rawNodes, FakeTextCtor, FakeFragCtor) {
    const out = [];
    for (const n of rawNodes) {
      if (n instanceof FakeFragCtor) {
        const moved = [...n.childNodes];
        n.childNodes.length = 0;
        for (const child of moved) {
          child.parentNode = null;
          out.push(child);
        }
      } else if (n instanceof FakeNode) {
        detachFromParent(n);
        out.push(n);
      } else {
        out.push(new FakeTextCtor(n));
      }
    }
    return out;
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
    get nodeValue() {
      return this._text;
    }
    set nodeValue(v) {
      this._text = String(v ?? "");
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
      const list = expandNodes([n], FakeTextNode, FakeFragment);
      for (const item of list) {
        item.parentNode = this;
        this.childNodes.push(item);
      }
      return n;
    }
  }

  class FakeElement extends FakeNode {
    constructor(tagName, namespaceURI = "http://www.w3.org/2000/xhtml") {
      super(1, tagName.toUpperCase());
      this.tagName = tagName.toUpperCase();
      this.namespaceURI = namespaceURI;
      this.id = "";
      this.attrs = new Map();
      this._et = new EventTarget();
      this.classList = new FakeClassList(this);
      this.ownerDocument = globalThis.document ?? null;
      if (this.tagName === "TEMPLATE") {
        this.content = new FakeFragment();
      }
    }
    get textContent() {
      return this.childNodes.map((n) => n.textContent).join("");
    }
    set textContent(v) {
      for (const existing of this.childNodes) existing.parentNode = null;
      this.childNodes = v === "" ? [] : [new FakeTextNode(v)];
      for (const n of this.childNodes) n.parentNode = this;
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
    insertBefore(newNode, refNode) {
      const list = expandNodes([newNode], FakeTextNode, FakeFragment);
      for (const item of list) item.parentNode = this;
      if (!refNode) {
        this.childNodes.push(...list);
        return newNode;
      }
      const idx = this.childNodes.indexOf(refNode);
      if (idx === -1) {
        this.childNodes.push(...list);
      } else {
        this.childNodes.splice(idx, 0, ...list);
      }
      return newNode;
    }
    addEventListener(type, fn, opts) {
      this._et.addEventListener(type, fn, opts);
    }
    removeEventListener(type, fn, opts) {
      this._et.removeEventListener(type, fn, opts);
    }
    dispatchEvent(ev) {
      return this._et.dispatchEvent(ev);
    }
    append(...nodes) {
      const list = expandNodes(nodes, FakeTextNode, FakeFragment);
      for (const item of list) {
        item.parentNode = this;
        this.childNodes.push(item);
      }
    }
    prepend(...nodes) {
      const list = expandNodes(nodes, FakeTextNode, FakeFragment);
      for (const item of list) item.parentNode = this;
      this.childNodes.unshift(...list);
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
      const list = expandNodes(nodes, FakeTextNode, FakeFragment);
      for (const item of list) item.parentNode = parent;
      parent.childNodes.splice(idx, 1, ...list);
    }
    querySelectorAll(selector) {
      const m = selector.match(/^\[data-lmn(?:="([^"]+)")?\]$/);
      const out = [];
      const walk = (el) => {
        for (const child of el.childNodes) {
          if (child instanceof FakeElement) {
            if (
              selector === "*" ||
              (m &&
                (m[1]
                  ? child.getAttribute("data-lmn") === m[1]
                  : child.getAttribute("data-lmn") !== null))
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

  class FakeDOMParser {
    parseFromString(markup, mime) {
      if (mime === "image/svg+xml") {
        const svg = new FakeElement("svg", "http://www.w3.org/2000/svg");
        svg.appendChild(new FakeElement("path", "http://www.w3.org/2000/svg"));
        return { documentElement: svg };
      }
      const body = new FakeElement("body");
      const tagRegex = /<([a-z0-9-]+)([^>]*)>([\s\S]*?)<\/\1>/gi;
      let matched = false;
      for (const match of markup.matchAll(tagRegex)) {
        matched = true;
        const el = new FakeElement(match[1]);
        for (const attr of match[2].matchAll(/([a-z0-9-]+)="([^"]*)"/gi)) {
          el.setAttribute(attr[1], attr[2]);
        }
        if (match[3]) {
          el.appendChild(new FakeTextNode(match[3]));
        }
        body.appendChild(el);
      }
      if (!matched) {
        body.appendChild(new FakeElement("div"));
      }
      return { body };
    }
  }

  globalThis.Node = FakeNode;
  globalThis.Element = FakeElement;
  globalThis.DocumentFragment = FakeFragment;
  globalThis.DOMParser = FakeDOMParser;
  globalThis.document = {
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (ns, tag) => new FakeElement(tag, ns),
    createTextNode: (txt) => new FakeTextNode(txt),
    createDocumentFragment: () => new FakeFragment(),
    getElementById: (id) => byId.get(id) ?? null,
  };
}

installDomStub();

test("lmn works standalone: HTML/SVG/#id/<symbol>/<template>, flat 1:1 attrs, do(), and [data-lmn] slots", async () => {
  const sym = new Element("symbol");
  sym.setAttribute("id", "icon-bolt");
  const iconSvg = lmn("#icon-bolt", { class: "icon sm" });
  assert.equal(iconSvg.tagName, "SVG");

  let clicks = 0;
  await op(
    { key: "card-view", state: { count: 2, active: true } },
    async ({ state, signal, bind }) => {
      const card = lmn(
        "div",
        {
          id: "card-1",
          class: "base",
          "data-role": "item",
          "data-ready": true,
          "data-skip": false,
          do(el, slots) {
            el.classList.add("mounted");
            el.setAttribute("data-slots", String(Object.keys(slots).length));
            el.addEventListener(
              "click",
              () => {
                clicks += 1;
              },
              { signal },
            );
          },
        },
        "hello",
      );

      bind(
        () => !state.active,
        (hidden) => lmn(card, { hidden }),
      );

      assert.equal(card.getAttribute("id"), "card-1");
      assert.equal(card.classList.set.has("base"), true);
      assert.equal(card.classList.set.has("mounted"), true);
      assert.equal(card.getAttribute("data-role"), "item");
      assert.equal(card.getAttribute("data-ready"), "");
      assert.equal(card.getAttribute("data-skip"), null);
      assert.equal(card.getAttribute("hidden"), null);

      card.dispatchEvent(new Event("click"));
      assert.equal(clicks, 1);

      state.active = false;
      state.active = false; // Object.is no-op branch
      await Promise.resolve();
      assert.equal(card.getAttribute("hidden"), "");

      // Shared [data-lmn] holes with Node cloning + explicit bind mutation
      const s1 = new Element("span");
      s1.setAttribute("data-lmn", "abc");
      const s2 = new Element("span");
      s2.setAttribute("data-lmn", "abc");
      const box = new Element("div");
      box.append(s1, s2);

      const badge = lmn("em", { class: "badge" }, "ok");
      const countEl = lmn("b");
      let capturedSlots = {};
      const built = lmn(
        box,
        {
          do(_el, slots) {
            capturedSlots = slots;
          },
        },
        {
          abc: [5, badge, countEl],
        },
      );
      assert.equal(capturedSlots.abc.length, 4);

      const countNodes = [built.childNodes[2], built.childNodes[5]];
      bind(
        () => state.count,
        (val) => lmn(countNodes, null, String(val)),
      );
      assert.equal(built.childNodes[2].textContent, "2");
      assert.equal(built.childNodes[5].textContent, "2");

      state.count = 9;
      await Promise.resolve();
      assert.equal(built.childNodes[2].textContent, "9");
      assert.equal(built.childNodes[5].textContent, "9");

      // Clearing the "card-view" lane detaches `{ signal }` listeners from DOM
      await op({ key: "card-view" });
      card.dispatchEvent(new Event("click"));
      assert.equal(clicks, 1);
    },
  );
});

test("lmn parses cached HTML/SVG markup strings, clones <template>, handles DOMParser fallback, and checks #id", () => {
  const parsedA = lmn('<section class="hero">hi</section>');
  const parsedB = lmn('<section class="hero">hi</section>', { class: "override" });
  assert.equal(parsedA.tagName, "SECTION");
  assert.equal(parsedB.getAttribute("class"), "override");

  // Multi-root HTML markup + nested/boolean/null child array normalization
  const multi = lmn("<span>one</span><span>two</span>", { "data-empty": null }, [
    null,
    true,
    ["tail"],
  ]);
  assert.equal(multi.tagName, "DIV");
  assert.equal(multi.childNodes.length, 3);

  // SVG markup + cache hit + direct SVG tag
  const svgA = lmn('<svg viewBox="0 0 10 10"></svg>');
  const svgB = lmn('<svg viewBox="0 0 10 10"></svg>');
  const circle = lmn("circle", { r: 4 });
  assert.equal(svgA.tagName, "SVG");
  assert.equal(svgB.tagName, "SVG");
  assert.equal(circle.namespaceURI, "http://www.w3.org/2000/svg");

  // <template> cloning with single Node slot across two [data-lmn] targets
  const tpl = new Element("template");
  tpl.content.appendChild(lmn("i", { "data-lmn": "icon" }));
  tpl.content.appendChild(lmn("i", { "data-lmn": "icon" }));
  tpl.setAttribute("id", "tpl-pair");

  const fromTpl = lmn("#tpl-pair", null, { icon: lmn("b", null, "*") });
  assert.equal(fromTpl.childNodes.length, 2);
  assert.notEqual(fromTpl.childNodes[0], fromTpl.childNodes[1]);

  // Single-element fragment with non-whitespace sibling text stays wrapped
  const mixedTpl = new Element("template");
  mixedTpl.content.appendChild(document.createTextNode("prefix"));
  mixedTpl.content.appendChild(lmn("span", null, "inner"));
  mixedTpl.setAttribute("id", "tpl-mixed");
  assert.equal(lmn("#tpl-mixed").tagName, "DIV");

  // Fallback when DOMParser is unavailable
  const SavedParser = globalThis.DOMParser;
  globalThis.DOMParser = undefined;
  try {
    assert.equal(lmn("<article>fb</article>").tagName, "DIV");
    assert.equal(lmn("<svg><g></g></svg>").tagName, "SVG");
  } finally {
    globalThis.DOMParser = SavedParser;
  }

  assert.throws(() => lmn("#missing-node"), /not found/);
});

test("lmn mutates Element & Element[] slots in-place and composes with op track() for shimmer hydration", async () => {
  const tpl = new Element("template");
  const cardProto = lmn("article", { class: "card", "data-loading": "" }, [
    lmn("img", { "data-lmn": "thumb" }),
    lmn("h3", { "data-lmn": "title" }, "placeholder"),
    lmn("span", { "data-lmn": "price" }),
    lmn("span", { "data-lmn": "price" }),
  ]);
  tpl.content.appendChild(cardProto);
  tpl.setAttribute("id", "shimmer-card");

  const host = lmn("div");
  let mountedCard;

  const hydratePromise = op(
    { key: "catalog", state: { hydrated: 0 } },
    ({ state, signal, track }) => {
      mountedCard = lmn("#shimmer-card", {
        do(el, { thumb, title, price }) {
          track(
            (async () => {
              await new Promise((resolve, reject) => {
                const t = setTimeout(resolve, 10);
                signal.addEventListener(
                  "abort",
                  () => {
                    clearTimeout(t);
                    reject(new DOMException("Aborted", "AbortError"));
                  },
                  { once: true },
                );
              });
              lmn(thumb, { "data-loading": false, src: "/img/kopi.webp" });
              lmn(title, {}, ["Kopi Susu"]);
              lmn(price, null, [lmn("b", null, "Rp 18.000")]);
              lmn(el, { "data-loading": false });
              state.hydrated += 1;
            })(),
          );
        },
      });

      host.replaceChildren(mountedCard);
      assert.equal(mountedCard.getAttribute("data-loading"), "");
      assert.equal(mountedCard.childNodes[1].textContent, "placeholder");
      return "catalog-ok";
    },
  );

  const outcome = await hydratePromise;
  assert.equal(outcome, "catalog-ok");
  assert.equal(mountedCard.getAttribute("data-loading"), null);
  assert.equal(mountedCard.childNodes[0].getAttribute("src"), "/img/kopi.webp");
  assert.equal(mountedCard.childNodes[1].textContent, "Kopi Susu");
  assert.equal(mountedCard.childNodes[2].textContent, "Rp 18.000");
  assert.equal(mountedCard.childNodes[3].textContent, "Rp 18.000");
  assert.notEqual(mountedCard.childNodes[2].firstChild, mountedCard.childNodes[3].firstChild);

  // Superseded tracked hydration aborts cleanly and resolves to `undefined`
  const staleRun = op({ key: "catalog" }, ({ signal, track }) => {
    track(
      new Promise((_, reject) => {
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Superseded", "AbortError")),
          { once: true },
        );
      }),
    );
    return "stale";
  });
  const freshRun = op({ key: "catalog" }, async () => "fresh");
  assert.equal(await staleRun, undefined);
  assert.equal(await freshRun, "fresh");

  // Standalone `async do(el)` outside `op` swallows standard `AbortError` cleanly
  const extAc = new AbortController();
  lmn("div", {
    async do() {
      await new Promise((_, reject) => {
        extAc.signal.addEventListener(
          "abort",
          () => reject(new DOMException("Stopped", "AbortError")),
          { once: true },
        );
      });
    },
  });
  extAc.abort();
  await Promise.resolve();
});

test("op works standalone (zero DOM): EventTarget state, queueMicrotask diamond batching, and child lifetimes", async () => {
  const parentAc = new AbortController();
  const renders = [];
  const pulses = [];
  let changeEvents = 0;

  await op(
    {
      key: "profile-view",
      signal: parentAc.signal,
      state: { first: "Ada", last: "Lovelace" },
    },
    async ({ state, bind }) => {
      assert.equal(state instanceof EventTarget, true);
      assert.equal("first" in state, true);
      assert.equal("missing" in state, false);
      assert.deepEqual({ ...state }, { first: "Ada", last: "Lovelace" });

      bind(
        () => `${state.first} ${state.last}`,
        (full) => renders.push(String(full)),
      );
      assert.deepEqual(renders, ["Ada Lovelace"]);

      const onChange = () => {
        changeEvents += 1;
      };
      state.addEventListener("change:first", onChange, true);
      state.addEventListener("pulse", (e) => {
        pulses.push(/** @type {CustomEvent} */ (e).detail);
      });
      state.dispatchEvent(new CustomEvent("pulse", { detail: "p1" }));
      assert.deepEqual(pulses, ["p1"]);

      // Synchronous multi-property mutation coalesces into 1 reactive evaluation
      state.first = "Grace";
      state.first = "Alan";
      state.last = "Turing";
      assert.deepEqual(renders, ["Ada Lovelace"]);

      await Promise.resolve();
      assert.deepEqual(renders, ["Ada Lovelace", "Alan Turing"]);
      assert.equal(changeEvents, 2);
      state.removeEventListener("change:first", onChange, true);

      // Child `op` re-scopes parent `state` + blends lazy child `state`
      let childRenders = 0;
      let latestCombined = "";
      await op({ key: "child-chip", state }, async ({ state: childState, abort }) => {
        await op({ key: "grand-chip" }, ({ state: lazyState, bind: childBind }) => {
          lazyState.prefix = "Dr.";
          childBind(
            () => `${lazyState.prefix} ${childState.first}`,
            (val) => {
              childRenders += 1;
              latestCombined = String(val);
            },
          );
        });
        assert.equal(latestCombined, "Dr. Alan");
        assert.equal(childRenders, 1);

        abort("close-child");
      });

      // Child binding detached after abort, while parent binding still updates
      state.first = "Katherine";
      state.last = "Johnson";
      await Promise.resolve();
      assert.equal(childRenders, 1);
      assert.deepEqual(renders, ["Ada Lovelace", "Alan Turing", "Katherine Johnson"]);
    },
  );

  parentAc.abort();
  await Promise.resolve();
});

test("op prevents out-of-order async races, isolates keyed lanes, cascades AbortSignal.any, and propagates real errors", async () => {
  const [a, b] = await Promise.all([
    op({ abort: false }, async () => 10),
    op({ abort: false }, async () => 20),
  ]);
  assert.deepEqual([a, b], [10, 20]);

  let winnerText = "";
  await op({ key: "host", state: { winner: "init" } }, async ({ state: hostState, bind }) => {
    bind(
      () => hostState.winner,
      (val) => {
        winnerText = String(val);
      },
    );

    const dispatchSearch = async (label, delayMs, ignoreSignal = false) => {
      const res = await op({ key: "search" }, ({ signal }) => {
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => resolve(label), delayMs);
          if (!ignoreSignal) {
            signal.addEventListener(
              "abort",
              () => {
                clearTimeout(timer);
                reject(new DOMException("Aborted", "AbortError"));
              },
              { once: true },
            );
          }
        });
      });
      if (res !== undefined) {
        hostState.winner = String(res);
      }
      return res;
    };

    const profileRun = op(
      { key: "profile" },
      () => new Promise((resolve) => setTimeout(() => resolve("user-ok"), 20)),
    );

    const r1 = dispatchSearch("stale-1-unabortable", 35, true);
    const r2 = dispatchSearch("stale-2-rejecting", 20, false);
    const r3 = dispatchSearch("fresh-3", 2, false);

    const [out1, out2, out3, profileOut] = await Promise.all([r1, r2, r3, profileRun]);
    assert.equal(out1, undefined);
    assert.equal(out2, undefined);
    assert.equal(out3, "fresh-3");
    assert.equal(profileOut, "user-ok");

    await new Promise((r) => setTimeout(r, 45));
    await Promise.resolve();
    assert.equal(winnerText, "fresh-3");
  });

  // Pre-aborted signal returns `undefined` immediately; live external signal cancels in-flight `op`
  const preAc = new AbortController();
  preAc.abort();
  assert.equal(await op({ signal: preAc.signal }, () => 123), undefined);

  // Aborted binding during evaluation skips listener attachment
  const deadAc = new AbortController();
  await op({ key: "dead", signal: deadAc.signal, state: { v: 1 } }, ({ state, bind }) => {
    deadAc.abort();
    let seen = "";
    bind(
      () => state.v,
      (val) => {
        seen = String(val);
      },
    );
    assert.equal(seen, "");
  });

  // Tracked promise rejected after scope abort + throw after `abort()` returns `undefined`
  assert.equal(
    await op({ key: "abort-throw" }, ({ abort, track }) => {
      const late = new Promise((_, reject) => {
        setTimeout(() => reject(new DOMException("Late abort", "AbortError")), 5);
      });
      abort("stop");
      track(late);
      throw new Error("post-abort-throw");
    }),
    undefined,
  );
  await new Promise((r) => setTimeout(r, 15));

  const liveAc = new AbortController();
  const pendingExt = op(
    { key: "ext", signal: liveAc.signal },
    ({ signal }) =>
      new Promise((resolve) => {
        signal.addEventListener("abort", () => resolve("stopped"), { once: true });
      }),
  );
  liveAc.abort();
  assert.equal(await pendingExt, undefined);

  // Default lane (`*`) without options object + sync & async error propagation
  assert.equal(await op(async () => "direct-ok"), "direct-ok");

  await assert.rejects(
    () =>
      op({ key: "err-sync" }, () => {
        throw new Error("sync-boom");
      }),
    /sync-boom/,
  );

  await assert.rejects(
    () =>
      op({ key: "err-async" }, async () => {
        await Promise.resolve();
        throw new Error("async-boom");
      }),
    /async-boom/,
  );

  await op();
});

test("op({ timeout }) aborts after ms and lmn warns on non-primitive or invalid attributes", async () => {
  // 1. op({ timeout }) aborts in-flight work and resolves to undefined
  const timedOut = await op(
    { key: "timeout-test", timeout: 15 },
    ({ signal }) =>
      new Promise((resolve) => {
        const t = setTimeout(() => resolve("too-late"), 100);
        signal.addEventListener("abort", () => clearTimeout(t), { once: true });
      }),
  );
  assert.equal(timedOut, undefined);

  // 2. Fast op({ timeout }) completes normally before timeout fires
  const onTime = await op({ key: "timeout-ok", timeout: 200 }, async () => "in-time");
  assert.equal(onTime, "in-time");

  // 3. lmn warns on object/function attrs and catches setAttribute DOMException
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(" "));
  try {
    const el = lmn("input", {
      style: { color: "red" },
      onclick: () => {},
    });
    assert.equal(el.getAttribute("style"), null);
    assert.equal(el.getAttribute("onclick"), null);

    el.setAttribute = () => {
      throw new DOMException("Invalid attribute name", "InvalidCharacterError");
    };
    lmn(el, { ".checked": true });
  } finally {
    console.warn = origWarn;
  }

  assert.equal(warnings.length, 3);
  assert.match(warnings[0], /expects a primitive/);
  assert.match(warnings[1], /expects a primitive/);
  assert.match(warnings[2], /failed to set attribute/);
});
