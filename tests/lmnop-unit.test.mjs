// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import { collectTargetPaths, hopChildPath } from "../src/lmn.js";
import { op, ssr } from "../src/lmnop.js";
import { lmn as ssrLmn } from "../src/ssr.js";
import { cdpModule, runCdpUnits, withBrowser } from "./_lib.test.mjs";

/** @param {number} seed */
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

/** @param {typeof import("../src/lmnop.js")} deps */
function lmnBrowserUnit({ lmn, op }) {
  /**
   * @param {unknown} actual
   * @param {unknown} expected
   * @param {string} [msg]
   */
  const assertEq = (actual, expected, msg = "") => {
    if (!Object.is(actual, expected)) {
      throw new Error(`Assertion failed (${msg}): ${String(actual)} !== ${String(expected)}`);
    }
  };

  return {
    async sourceValidationAndBatchGuards() {
      const literalUndefinedTag = lmn("undefined", null, "valid-tag");
      assertEq(literalUndefinedTag.tagName, "UNDEFINED", "literal undefined tag");

      for (const bad of [undefined, null, "", "   ", 123, true, {}, Symbol("bad"), () => {}]) {
        let threw = false;
        try {
          lmn(/** @type {any} */ (bad));
        } catch (e) {
          threw = e instanceof TypeError;
        }
        assertEq(threw, true, "bad source must throw TypeError");
      }

      let emptyDoCalls = 0;
      const emptyBatch = lmn(
        /** @type {Element[]} */ ([]),
        {
          do() {
            emptyDoCalls += 1;
          },
        },
        "ignored",
      );
      assertEq(Array.isArray(emptyBatch) && emptyBatch.length === 0, true, "empty batch []");
      assertEq(emptyDoCalls, 0, "do() skipped on empty batch");

      let badBatchThrew = false;
      try {
        lmn(/** @type {any} */ ([lmn("span"), null]));
      } catch (e) {
        badBatchThrew = e instanceof TypeError;
      }
      assertEq(badBatchThrew, true, "batch with null element throws TypeError");
    },

    async symbolAttrsTextNodeReuseAndEventTeardown() {
      const icon = lmn("#icon-bolt", { class: "ic", width: 16 });
      const symEl = /** @type {Element} */ (document.getElementById("icon-bolt"));
      assertEq(lmn(symEl).tagName.toLowerCase(), "svg");
      assertEq(icon.namespaceURI, "http://www.w3.org/2000/svg");
      assertEq(icon.querySelector("use")?.getAttribute("href"), "#icon-bolt");

      let clicks = 0;
      await op(
        { key: "dom-card", state: { active: true, count: 1 } },
        async ({ state, signal, bind }) => {
          const card = /** @type {HTMLElement} */ (
            lmn(
              "div",
              {
                id: "c1",
                class: "base",
                "data-ready": true,
                "data-skip": false,
                do(el) {
                  el.addEventListener(
                    "click",
                    () => {
                      clicks += 1;
                    },
                    { signal },
                  );
                },
              },
              "init",
            )
          );

          const firstTextNode = card.firstChild;
          lmn(card, null, "mutated");
          lmn([card], null, "mutated");
          assertEq(card.firstChild === firstTextNode, true, "reused TextNode");
          assertEq(card.textContent, "mutated");

          const multiChild = lmn("div", null, [lmn("span", null, "a"), lmn("span", null, "b")]);
          lmn(multiChild, null, "collapsed");
          assertEq(multiChild.textContent, "collapsed");
          lmn(multiChild, null, [lmn("b", null, "replaced-node")]);
          assertEq(multiChild.firstElementChild?.tagName, "B");

          bind(
            () => !state.active,
            (hidden) => lmn(card, { hidden }),
          );
          card.click();
          assertEq(clicks, 1);
          state.active = false;
          await Promise.resolve();
          assertEq(card.hasAttribute("hidden"), true);

          await op({ key: "dom-card" });
          card.click();
          assertEq(clicks, 1, "aborted listener detached");
        },
      );
    },

    async markupCloningAndSlotMaps() {
      const heroA = lmn('<section class="hero">hi</section>');
      const heroB = lmn('<section class="hero">hi</section>', { class: "override" });
      assertEq(heroA.tagName, "SECTION");
      assertEq(lmn("<x-item>hi</x-item>").tagName, "X-ITEM");
      assertEq(heroB.getAttribute("class"), "override");

      const topTpl1 = lmn(
        '<template><article class="t"><h3 class="hd" data-lmn="h"></h3></article></template>',
        null,
        { h: "One" },
      );
      const topTpl2 = lmn(
        '<template><article class="t"><h3 class="hd" data-lmn="h"></h3></article></template>',
        null,
        { h: "Two" },
      );
      assertEq(topTpl1.tagName, "ARTICLE");
      assertEq(topTpl1.querySelector("h3.hd")?.textContent, "One");
      assertEq(topTpl1.querySelector("[data-lmn]"), null);
      assertEq(topTpl2.querySelector("h3.hd")?.textContent, "Two");

      const nullProtoSlots = Object.assign(Object.create(null), {
        "item-1": "ok1-",
        'a"b\\c': "ok2",
        nonExistentSlot: "harmless",
      });
      const escapedSlots = lmn(
        '<div data-lmn="self-root"><span class="s1" data-lmn="item-1"></span><span class="s2" data-lmn="a&quot;b\\c"></span></div>',
        null,
        nullProtoSlots,
      );
      assertEq(escapedSlots.getAttribute("data-lmn"), "self-root");
      assertEq(escapedSlots.querySelector(".s1")?.textContent, "ok1-");
      assertEq(escapedSlots.querySelector(".s2")?.textContent, "ok2");

      const nestedSlots = lmn(
        '<div><section class="out" data-lmn="outer"><span data-lmn="inner"></span></section></div>',
        null,
        { inner: "first", outer: "overwritten" },
      );
      assertEq(nestedSlots.querySelector(".out")?.textContent, "overwritten");

      let combinedSeen = "";
      lmn(
        '<div><h4 data-lmn="a"></h4><p data-lmn="b"></p></div>',
        {
          do(_el, { a, b }) {
            combinedSeen = `${a[0].textContent}:${b.length}`;
            lmn(b, null, "from-do");
          },
        },
        { a: "from-map" },
      );
      assertEq(combinedSeen, "from-map:1");
      let liveSlotSeen = "";
      lmn(lmn("div", null, [lmn("span", { "data-lmn": "k" }, "v")]), {
        do(_e, { k }) {
          liveSlotSeen = k[0].textContent ?? "";
        },
      });
      assertEq(liveSlotSeen, "v");
    },

    async batchCloningAndSvgTableNamespaces() {
      const bCard1 = lmn('<div><span class="slot" data-lmn="badge"></span></div>');
      const bCard2 = lmn('<div><span class="slot" data-lmn="badge"></span></div>');
      const sharedBadge = lmn("b", { class: "pill" }, "NEW");
      lmn([bCard1, bCard2], { "data-batch-slot": true }, { badge: sharedBadge });
      assertEq(bCard1.querySelector("span.slot > b.pill")?.textContent, "NEW");
      assertEq(bCard2.querySelector("span.slot > b.pill")?.textContent, "NEW");
      assertEq(bCard1.querySelector("b.pill") !== bCard2.querySelector("b.pill"), true);

      const dupChip = lmn("i", null, "dup");
      const dupHost = lmn("div", null, [dupChip, dupChip]);
      assertEq(dupHost.querySelectorAll("i").length, 2);
      assertEq(dupHost.children[0] !== dupHost.children[1], true);

      const svg1 = lmn('<svg viewBox="0 0 10 10"><path d="M0 0"/></svg>');
      const svg2 = lmn('<svg viewBox="0 0 10 10"><path d="M0 0"/></svg>');
      assertEq(svg1.namespaceURI, "http://www.w3.org/2000/svg");
      assertEq(svg2.tagName.toLowerCase(), "svg");

      for (const tag of [
        "linearGradient",
        "clipPath",
        "foreignObject",
        "animate",
        "animateTransform",
        "animateMotion",
        "feGaussianBlur",
        "feDropShadow",
        "feMerge",
        "feMergeNode",
      ]) {
        const sNode = lmn(tag, { id: tag });
        assertEq(sNode.namespaceURI, "http://www.w3.org/2000/svg", `SVG NS for ${tag}`);
      }

      assertEq(lmn("<tr><td>A</td><td>B</td></tr>").tagName, "TR");
      assertEq(lmn("<td>cell</td>").tagName, "TD");
      assertEq(lmn("<tbody><tr><th>H</th></tr></tbody>").tagName, "TBODY");
      assertEq(lmn('<col span="2">').tagName, "COL");

      const pair = lmn("#tpl-pair", null, { icon: [lmn("b", null, "*")] });
      assertEq(pair.querySelectorAll("i.ic > b").length, 2);
      assertEq(lmn("#tpl-mixed", null, "extra").tagName, "DIV");
      assertEq(
        lmn(
          '<b></b><i data-lmn="s"></i>',
          {
            do(_e, s) {
              void s;
            },
          },
          { s: "ok" },
        ).tagName,
        "DIV",
      );
      assertEq(
        lmn("<div><i>1</i></div>", null, [lmn("u", null, "2")]).querySelectorAll("u").length,
        1,
      );

      const singleFrag = document.createDocumentFragment();
      singleFrag.append(document.createTextNode("  "), lmn("p", null, "frag-p"));
      assertEq(lmn(singleFrag, { "data-f": true }).tagName, "P");

      const multiFrag = document.createDocumentFragment();
      multiFrag.append(lmn("i", null, "1"), lmn("i", null, "2"));
      assertEq(lmn(multiFrag).tagName, "DIV");

      const singleArr = lmn([lmn("span")], { "data-one": true }, "uno");
      assertEq(singleArr.length, 1);
      const multiArr = lmn([lmn("span"), lmn("span")], { "data-two": true }, [
        lmn("em", null, "x"),
      ]);
      assertEq(multiArr[0].firstChild !== multiArr[1].firstChild, true);

      let missingThrew = false;
      try {
        lmn("#does-not-exist");
      } catch {
        missingThrew = true;
      }
      assertEq(missingThrew, true);

      for (let i = 0; i < 505; i += 1) {
        assertEq(lmn(`<i>${i}</i>`).textContent, String(i));
      }
    },

    async shimmerHydrationAndCrossRealmIframe() {
      await op({ key: "shimmer" }, ({ track }) => {
        const card = lmn("#shimmer-card", {
          do(el, { thumb, title, price }) {
            assertEq(thumb[0].hasAttribute("data-lmn"), false, "data-lmn consumed");
            track(
              Promise.resolve().then(() => {
                lmn(thumb, { src: "/kopi.webp" });
                lmn(title, null, "Kopi Susu");
                lmn(price, null, "Rp 18.000");
                lmn(el, { "data-loading": false });
              }),
            );
          },
        });
        document.body.appendChild(card);
      });

      const abortCtrl = new AbortController();
      lmn("div", {
        async do() {
          await new Promise((_, rej) => {
            abortCtrl.signal.addEventListener("abort", () =>
              rej(new DOMException("aborted", "AbortError")),
            );
          });
        },
      });
      abortCtrl.abort();
      await Promise.resolve();

      let preHydrateTitle = "";
      const hydratedEl = lmn("#hydrated-card-1", {
        "data-hydrated": true,
        do(_el, { title, price }) {
          preHydrateTitle = title[0].textContent ?? "";
          lmn(price, null, "Rp 16.000");
        },
      });
      assertEq(preHydrateTitle, "Kopi Tubruk");
      assertEq(hydratedEl.querySelector("[data-lmn]"), null);
      assertEq(hydratedEl.querySelector("span")?.textContent, "Rp 16.000");

      const frame = /** @type {HTMLIFrameElement} */ (document.getElementById("sandbox-frame"));
      if (frame.contentDocument?.readyState !== "complete") {
        await new Promise((r) => frame.addEventListener("load", r, { once: true }));
      }
      const fDoc = /** @type {Document} */ (frame.contentDocument);
      const frameTarget = /** @type {Element} */ (fDoc.getElementById("frame-box"));
      const frameTarget2 = /** @type {Element} */ (fDoc.getElementById("frame-box-2"));
      assertEq(frameTarget instanceof window.Element, false);
      lmn(
        [frameTarget, frameTarget2],
        { "data-frame-hydrated": "yes" },
        { label: lmn("b", null, "CrossRealm") },
      );
      assertEq(frameTarget.querySelector("span > b")?.textContent, "CrossRealm");
      assertEq(frameTarget2.querySelector("span > b")?.textContent, "CrossRealm");
      assertEq(frameTarget2.querySelector("b")?.ownerDocument === fDoc, true);

      const fTpl = /** @type {HTMLTemplateElement} */ (fDoc.getElementById("frame-tpl"));
      const clonedInFrame = lmn(fTpl, { "data-ok": true });
      assertEq(clonedInFrame.ownerDocument === fDoc, true);
    },

    async keyedListReconciler() {
      let badThrew = false;
      try {
        lmn.list(
          /** @type {any} */ (null),
          [],
          (x) => x,
          () => lmn("li"),
        );
      } catch (e) {
        badThrew = e instanceof TypeError;
      }
      assertEq(badThrew, true, "lmn.list null parent throws TypeError");

      const ul = lmn("ul", null, "seed");
      /** @param {{ id: number, v: string }} it */
      const mk = (it) => lmn("li", { "data-id": it.id }, it.v);
      /** @param {Element} el @param {{ id: number, v: string }} it */
      const upd = (el, it) => {
        lmn(el, null, it.v);
      };
      const keyOf = (/** @type {{ id: number }} */ it) => it.id;

      // Fresh mount (clears seed text)
      const rowA = { id: 1, v: "a" };
      const rowB = { id: 2, v: "b" };
      const rowC = { id: 3, v: "c" };
      const rowD = { id: 4, v: "d" };
      lmn.list(ul, [rowA, rowB, rowC, rowD], keyOf, mk, upd);
      const n1 = ul.children[0];
      const n2 = ul.children[1];
      const n4 = ul.children[3];
      assertEq(ul.textContent, "abcd");

      // 2-node outer swap with interior mismatch ([4, 3, 2, 1]) + prefix/suffix 2-swap ([1, 4, 3, 2])
      lmn.list(ul, [rowD, rowC, rowB, rowA], keyOf, mk, upd);
      assertEq(ul.textContent, "dcba");
      lmn.list(ul, [rowA, { id: 4, v: "D" }, rowC, { id: 2, v: "B" }], keyOf, mk, upd);
      assertEq(ul.textContent, "aDcB");
      assertEq(ul.children[0] === n1 && ul.children[1] === n4 && ul.children[3] === n2, true);

      // Pure insertion in middle
      lmn.list(
        ul,
        [rowA, { id: 4, v: "D" }, { id: 5, v: "e" }, rowC, { id: 2, v: "B" }],
        keyOf,
        mk,
        upd,
      );
      assertEq(ul.textContent, "aDecB");

      // Pure removal from middle
      lmn.list(ul, [rowA, rowC, { id: 2, v: "B" }], keyOf, mk, upd);
      assertEq(ul.textContent, "acB");

      // General LIS reorder + new insertion + removal
      lmn.list(
        ul,
        [
          { id: 2, v: "b2" },
          { id: 6, v: "f" },
          { id: 1, v: "a2" },
          { id: 7, v: "g" },
          { id: 3, v: "c2" },
        ],
        keyOf,
        mk,
        upd,
      );
      assertEq(ul.textContent, "b2fa2gc2");
      assertEq(ul.children[2] === n1, true, "reused keyed node across LIS");

      // Reverse order LIS binary-search path ([3, 1, 7, 6, 2])
      lmn.list(
        ul,
        [
          { id: 3, v: "c3" },
          { id: 1, v: "a3" },
          { id: 7, v: "g2" },
          { id: 6, v: "f2" },
          { id: 2, v: "b3" },
        ],
        keyOf,
        mk,
        upd,
      );
      assertEq(ul.textContent, "c3a3g2f2b3");

      // Complete disjoint replacement fast-path (reusedCount === 0)
      lmn.list(
        ul,
        [
          { id: 10, v: "x" },
          { id: 11, v: "y" },
        ],
        keyOf,
        mk,
        upd,
      );
      assertEq(ul.textContent, "xy");

      // Empty clear
      lmn.list(ul, [], keyOf, mk, upd);
      assertEq(ul.children.length, 0);
    },

    async defineAndAnnounce() {
      lmn.define("x-dom-probe");
      lmn.define("x-dom-probe");

      let tornDown = 0;
      const probe = /** @type {any} */ (document.createElement("x-dom-probe"));
      probe._teardown = () => {
        tornDown += 1;
      };
      const wrap = document.createElement("div");
      document.body.append(probe, wrap);
      wrap.append(probe);
      await Promise.resolve();
      assertEq(tornDown, 0, "reparenting does not trigger _teardown");

      wrap.remove();
      await Promise.resolve();
      assertEq(tornDown, 1, "genuine removal triggers _teardown");

      lmn.announce("first polite", { cooldownMs: 5000 });
      lmn.announce("throttled polite", { cooldownMs: 5000 });
      lmn.announce("urgent alert", { politeness: "assertive" });
      lmn.announce("urgent alert 2", { politeness: "assertive" });
      await Promise.resolve();

      const polite = document.querySelector('[aria-live="polite"]');
      const assertive = document.querySelector('[aria-live="assertive"]');
      assertEq(polite?.textContent, "first polite", "polite live region updated");
      assertEq(assertive?.textContent, "urgent alert 2", "assertive live region updated");
    },

    async consoleWarningsSerial() {
      /** @type {string[]} */
      const childWarnings = [];
      const prevWarn = console.warn;
      console.warn = (...a) => childWarnings.push(a.join(" "));
      let multiMarkup;
      let dateAsChild;
      try {
        multiMarkup = lmn(
          "<span>1</span><span>2</span>",
          null,
          /** @type {any} */ ([null, false, undefined, Symbol("sym"), new Map(), ["3"]]),
        );
        dateAsChild = lmn("p", null, /** @type {any} */ (new Date(0)));
        lmn(
          "div",
          /** @type {any} */ ({
            badObj: {},
            badFn: () => {},
            badSym: Symbol("a"),
            "invalid attr name": "1",
          }),
        );
      } finally {
        console.warn = prevWarn;
      }
      assertEq(multiMarkup.tagName, "DIV");
      assertEq(multiMarkup.childNodes.length, 8);
      assertEq(dateAsChild.childNodes.length, 1);
      assertEq(dateAsChild.textContent, "");
      assertEq(childWarnings.length, 10, "6 child warnings + 4 attr warnings");
    },
  };
}

test("lmnop (unit)", async (t) => {
  await t.test("op + ssr (Node)", async (t) => {
    await t.test(
      "positive: op EventTarget state, diamond batching, Object.is memo, 1-arg bind & child lifetimes",
      async () => {
        const parentAc = new AbortController();
        /** @type {string[]} */
        const renders = [];
        /** @type {string[]} */
        const pulses = [];
        let changeEvents = 0;
        let derivedRuns = 0;
        let effectLog = "";

        await op(
          {
            key: "profile-view",
            signal: parentAc.signal,
            state: { first: "Ada", last: "Lovelace", tab: "a" },
          },
          async ({ state, bind }) => {
            assert.equal(state instanceof EventTarget, true);
            assert.equal("first" in state, true);
            assert.equal("missing" in state, false);
            assert.deepEqual({ ...state }, { first: "Ada", last: "Lovelace", tab: "a" });

            bind(
              () => `${state.first} ${state.last}`,
              (full) => renders.push(full),
            );
            bind(
              () => state.tab === "z",
              () => {
                derivedRuns += 1;
              },
            );
            bind(() => {
              effectLog = `${state.tab}:${state.first}`;
            });

            assert.deepEqual(renders, ["Ada Lovelace"]);
            assert.equal(derivedRuns, 1);
            assert.equal(effectLog, "a:Ada");

            const onChange = () => {
              changeEvents += 1;
            };
            state.addEventListener("change:first", onChange, true);
            state.addEventListener("pulse", (e) => {
              pulses.push(/** @type {CustomEvent} */ (e).detail);
            });
            state.dispatchEvent(new CustomEvent("pulse", { detail: "p1" }));
            assert.deepEqual(pulses, ["p1"]);

            state.first = "Alan";
            state.first = "Alan";
            state.last = "Turing";
            state.tab = "b";
            await Promise.resolve();

            assert.deepEqual(renders, ["Ada Lovelace", "Alan Turing"]);
            assert.equal(derivedRuns, 1);
            assert.equal(effectLog, "b:Alan");
            assert.equal(changeEvents, 1);
            state.removeEventListener("change:first", onChange, true);

            state.tab = "z";
            await Promise.resolve();
            assert.equal(derivedRuns, 2);

            let childRenders = 0;
            await op({ key: "child-chip", state }, async ({ state: childState, abort }) => {
              await op({ key: "grand-chip" }, ({ state: lazyState, bind: childBind }) => {
                lazyState.prefix = "Dr.";
                childBind(
                  () => `${lazyState.prefix} ${childState.first}`,
                  () => {
                    childRenders += 1;
                  },
                );
              });
              assert.equal(childRenders, 1);
              abort("close-child");
            });

            state.first = "Katherine";
            await Promise.resolve();
            assert.equal(childRenders, 1);
          },
        );
        parentAc.abort();
      },
    );

    await t.test(
      "negative/edge: op unkeyed scopes, abort:false, keyed race cancellation, timeouts & errors",
      async () => {
        const [u1, u2] = await Promise.all([
          op(async () => new Promise((r) => setTimeout(() => r("u1"), 12))),
          op({ state: { v: 2 } }, async ({ state }) => `u${state.v}`),
        ]);
        assert.deepEqual([u1, u2], ["u1", "u2"]);

        const [na1, na2] = await Promise.all([
          op(
            { key: "shared-no-abort", abort: false },
            () => new Promise((r) => setTimeout(() => r("first"), 12)),
          ),
          op({ key: "shared-no-abort", abort: false }, async () => "second"),
        ]);
        assert.deepEqual([na1, na2], ["first", "second"]);

        const hanging = op(
          ({ signal }) => new Promise((r) => signal.addEventListener("abort", () => r("bye"))),
        );
        await op();
        assert.equal(await hanging, undefined);

        const dispatch = (
          /** @type {string} */ label,
          /** @type {number} */ ms,
          unabortable = false,
        ) =>
          op({ key: "search" }, ({ signal }) => {
            return new Promise((resolve, reject) => {
              const t = setTimeout(() => resolve(label), ms);
              if (!unabortable) {
                signal.addEventListener("abort", () => {
                  clearTimeout(t);
                  reject(new DOMException("Aborted", "AbortError"));
                });
              }
            });
          });

        const [r1, r2, r3] = await Promise.all([
          dispatch("s1", 30, true),
          dispatch("s2", 15, false),
          dispatch("s3", 2, false),
        ]);
        assert.deepEqual([r1, r2, r3], [undefined, undefined, "s3"]);

        const timedOut = await op(
          { key: "to", timeout: 12 },
          ({ signal }) =>
            new Promise((resolve) => {
              const t = setTimeout(() => resolve("late"), 80);
              signal.addEventListener("abort", () => clearTimeout(t));
            }),
        );
        assert.equal(timedOut, undefined);
        assert.equal(await op({ key: "to-ok", timeout: 200 }, async () => "fast"), "fast");

        const preAc = new AbortController();
        preAc.abort();
        assert.equal(await op({ signal: preAc.signal }, () => 1), undefined);

        const deadAc = new AbortController();
        await op({ signal: deadAc.signal, state: { v: 1 } }, ({ state, bind }) => {
          deadAc.abort();
          let ran = false;
          bind(
            () => state.v,
            () => {
              ran = true;
            },
          );
          assert.equal(ran, false);
        });

        assert.equal(
          await op({ key: "ab-throw" }, ({ abort, track }) => {
            abort();
            track(Promise.reject(new DOMException("late", "AbortError")));
            throw new Error("ignored-after-abort");
          }),
          undefined,
        );

        const joined = await op(({ track }) => {
          let flag = false;
          track(
            Promise.resolve().then(() => {
              flag = true;
            }),
          );
          return Promise.resolve().then(() => flag);
        });
        assert.equal(joined, true);

        await assert.rejects(
          () =>
            op(() => {
              throw new Error("sync-err");
            }),
          /sync-err/,
        );
        await assert.rejects(
          () =>
            op(async () => {
              throw new Error("async-err");
            }),
          /async-err/,
        );
        await assert.rejects(
          () =>
            op(({ track }) => {
              track(Promise.reject(new Error("tracked-boom")));
            }),
          /tracked-boom/,
        );
      },
    );

    await t.test(
      "positive/negative: ssr source checks, SlotMap cloning, duplicate Node parity & async track()",
      async () => {
        assert.equal(String(ssr("undefined", null, "ok")), "<undefined>ok</undefined>");
        for (const bad of [undefined, null, "", "  ", 42, false, {}, Symbol("bad"), () => {}]) {
          assert.throws(() => ssr(/** @type {any} */ (bad)), TypeError);
        }

        assert.deepEqual(ssr([]), []);
        assert.throws(() => ssr(/** @type {any} */ ([ssr("span"), null])), TypeError);

        ssr.tpl(
          "product-card",
          '<template><!-- comment --><article class="card" data-base=\'1\' data-bare=yes><img data-lmn="img" /><h3 data-lmn="title"></h3><span data-lmn="price"></span><span data-lmn="price"></span></article></template>',
        );
        ssr.tpl("icon-star", '<symbol id="icon-star"><path d="M0 0"/></symbol>');

        let doRan = false;
        const card = ssr(
          "#product-card",
          {
            id: "c-42",
            "data-ssr": true,
            "data-skip": false,
            "data-q": '/a.webp?x=1&y="2"',
            do() {
              doRan = true;
            },
          },
          {
            title: 'Es <script>alert("1")</script>',
            price: [ssr("#icon-star", { class: "ic" }), " Rp 18.000"],
          },
        );
        assert.equal(doRan, false, "1-pass ssr ignores do()");

        const html = String(card);
        assert.match(
          html,
          /^<article class="card" data-base="1" data-bare="yes" id="c-42" data-ssr\b/,
        );
        assert.doesNotMatch(html, /data-skip/);
        assert.doesNotMatch(html, /<\/img>/);
        assert.match(
          html,
          /data-lmn="title">Es &lt;script&gt;alert\(&quot;1&quot;\)&lt;\/script&gt;<\/h3>/,
        );
        assert.match(
          html,
          /<svg aria-hidden="true" class="ic"><use href="#icon-star"><\/use><\/svg>/,
        );
        assert.equal(html.includes("Rp 18.000"), true);
        assert.match(html, /data-q="\/a\.webp\?x=1&amp;y=&quot;2&quot;"/);
        assert.doesNotMatch(html, /\bdo=/);

        const sCard1 = ssr('<div><span data-lmn="badge"></span></div>');
        const sCard2 = ssr('<div><span data-lmn="badge"></span></div>');
        const sBadge = ssr("b", null, "NEW");
        ssr([sCard1, sCard2], null, { badge: sBadge });
        assert.equal(String(sCard1), '<div><span data-lmn="badge"><b>NEW</b></span></div>');
        assert.equal(String(sCard2), '<div><span data-lmn="badge"><b>NEW</b></span></div>');

        const sDup = ssr("i", null, "x");
        assert.equal(String(ssr("div", null, [sDup, sDup])), "<div><i>x</i><i>x</i></div>");

        const cached1 = ssr(
          '<div class="box"><i class="ic" data-lmn="x"></i><i class="ic" data-lmn="x"></i></div>',
          null,
          { x: [ssr("b", null, "*")] },
        );
        const cached2 = ssr(
          '<div class="box"><i class="ic" data-lmn="x"></i><i class="ic" data-lmn="x"></i></div>',
        );
        assert.equal(
          String(cached1),
          '<div class="box"><i class="ic" data-lmn="x"><b>*</b></i><i class="ic" data-lmn="x"><b>*</b></i></div>',
        );
        assert.equal(
          String(cached2),
          '<div class="box"><i class="ic" data-lmn="x"></i><i class="ic" data-lmn="x"></i></div>',
        );

        assert.equal(String(ssr("<span>a</span>tail")), "<div><span>a</span>tail</div>");

        const child = ssr("em", null, "move-me");
        const p1 = ssr("div", null, [child]);
        const p2 = ssr("div", null, [child]);
        assert.equal(String(p1), "<div></div>");
        assert.equal(String(p2), "<div><em>move-me</em></div>");
        assert.equal(ssrLmn, ssr);
        const tree = { tag: "div", childNodes: [{ tag: "span", attr: "a", childNodes: [] }] };
        const paths = collectTargetPaths(
          tree,
          (n) => Boolean(n.tag),
          (n) => n.attr ?? null,
          true,
        );
        assert.equal(hopChildPath(tree, paths[0].path), tree.childNodes[0]);
        assert.equal(String(ssr(p1, null, "fast-one")), "<div>fast-one</div>");
        assert.equal(String(ssr([p1], null, "fast-arr")[0]), "<div>fast-arr</div>");

        const warnings = [];
        const origWarn = console.warn;
        console.warn = (...a) => warnings.push(a.join(" "));
        try {
          ssr(
            p2,
            null,
            /** @type {any} */ ([
              null,
              true,
              Symbol("s"),
              new Date(0),
              [ssr("u", null, "replaced")],
            ]),
          );
          ssr("div", { obj: {}, sym: Symbol("a"), "bad attr": "1" }, "");
        } finally {
          console.warn = origWarn;
        }
        assert.equal(String(p2), "<div><u>replaced</u></div>");
        assert.equal(/** @type {any} */ (p2).childNodes.length, 5);
        assert.equal(warnings.length, 7);

        const batch = ssr([ssr("span"), ssr("span")], { "data-b": true }, [ssr("i", null, "k")]);
        assert.equal(
          batch.map(String).join(""),
          "<span data-b><i>k</i></span><span data-b><i>k</i></span>",
        );

        ssr("div", {
          async do() {
            throw new DOMException("aborted", "AbortError");
          },
        });
        await Promise.resolve();

        ssr.tpl("#icon-star", null);
        assert.throws(() => ssr("#icon-star"), /not registered/);
      },
    );

    await t.test(
      "edge: seeded fuzz prototype-key safety and 200 concurrent lane storms",
      async () => {
        const rand = mulberry32(0x9e3779b9);
        await op({ state: { safe: 1 } }, async ({ state, bind }) => {
          let out = "";
          bind(() => {
            out = `${state.safe}:${state.constructor ?? ""}`;
          });
          Reflect.set(state, "__proto__", "p");
          Reflect.set(state, "constructor", "c");
          await Promise.resolve();
          assert.equal(/** @type {any} */ ({}).polluted, undefined);
          assert.equal(out, "1:c");
        });

        const lanes = ["a", "b", "c", "d"];
        /** @type {Record<string, number>} */
        const highest = { a: -1, b: -1, c: -1, d: -1 };
        let stale = 0;
        await Promise.all(
          Array.from({ length: 200 }, (_, seq) => {
            const lane = lanes[Math.floor(rand() * lanes.length)];
            return op({ key: `fz-${lane}` }, async ({ signal }) => {
              await new Promise((r) => {
                const t = setTimeout(r, Math.floor(rand() * 5));
                signal.addEventListener("abort", () => {
                  clearTimeout(t);
                  r(undefined);
                });
              });
              return seq;
            }).then((res) => {
              if (res !== undefined) {
                if (res < highest[lane]) stale += 1;
                highest[lane] = res;
              }
            });
          }),
        );
        await op();
        assert.equal(stale, 0);
      },
    );

    await t.test(
      "positive: standalone op.state, op.bind (dynamic re-track + dispose), op.untrack & deleteProperty",
      async () => {
        const rootAc = new AbortController();
        const scope = op.state({ window: "15m", lateKey: "v1" }, { signal: rootAc.signal });
        const paneAc = new AbortController();
        const pane = op.state({ unlocked: false, extra: "keep" }, { signal: paneAc.signal });
        const unguarded = op.state();

        let unguardedEvs = 0;
        unguarded.addEventListener(
          "change",
          () => {
            unguardedEvs += 1;
          },
          true,
        );
        unguarded.addEventListener("change:k", () => {});
        unguarded.k = 1;
        assert.equal(unguardedEvs, 1);

        let runs = 0;
        let observed = "";
        const dispose = op.bind(
          () => {
            runs += 1;
            const untrackRead = op.untrack(() => scope.window);
            observed = pane.unlocked
              ? `${untrackRead}:${scope.lateKey}`
              : `locked:${pane.extra ?? "none"}`;
          },
          { signal: paneAc.signal },
        );

        assert.equal(runs, 1);
        assert.equal(observed, "locked:keep");

        scope.window = "1h";
        scope.lateKey = "v2";
        await Promise.resolve();
        assert.equal(runs, 1);

        delete (/** @type {any} */ (pane).extra);
        delete (/** @type {any} */ (pane).neverExisted);
        await Promise.resolve();
        assert.equal(runs, 2);
        assert.equal(observed, "locked:none");

        pane.unlocked = true;
        await Promise.resolve();
        assert.equal(runs, 3);
        assert.equal(observed, "1h:v2");

        scope.lateKey = "v3";
        await Promise.resolve();
        assert.equal(runs, 4);
        assert.equal(observed, "1h:v3");

        pane.unlocked = false;
        await Promise.resolve();
        assert.equal(runs, 5);
        scope.lateKey = "v4";
        await Promise.resolve();
        assert.equal(runs, 5);

        dispose();
        dispose();
        pane.unlocked = true;
        await Promise.resolve();
        assert.equal(runs, 5);

        const dead = new AbortController();
        dead.abort();
        let deadRan = false;
        op.bind(
          () => {
            deadRan = true;
          },
          { signal: dead.signal },
        );
        assert.equal(deadRan, false);

        let derivedCount = 0;
        await op({ signal: rootAc.signal }, ({ bind }) => {
          const optAc = new AbortController();
          bind(
            () => scope.window,
            () => {
              derivedCount += 1;
            },
            { signal: optAc.signal },
          );
          optAc.abort();
        });
        scope.window = "24h";
        await Promise.resolve();
        assert.equal(derivedCount, 1);

        const abortedState = op.state({ x: 1 }, { signal: dead.signal });
        let abortedApplied = 0;
        op.bind(
          () => abortedState.x,
          () => {
            abortedApplied += 1;
          },
        );
        assert.equal(abortedApplied, 0);

        const standalone = op.state({ n: 1 });
        let standaloneHits = 0;
        const stopStandalone = op.bind(
          () => standalone.n > 0,
          () => {
            standaloneHits += 1;
          },
        );
        standalone.n = 2;
        await Promise.resolve();
        assert.equal(standaloneHits, 1);
        standalone.n = -1;
        await Promise.resolve();
        assert.equal(standaloneHits, 2);
        stopStandalone();

        paneAc.abort();
        rootAc.abort();
      },
    );

    await t.test(
      "negative/edge: self-trigger guard, batch error isolation, cycle breaker & bounded ssrMarkupCache",
      async () => {
        const selfState = op.state({ n: 0 });
        let selfRuns = 0;
        const stopSelf = op.bind(() => {
          selfRuns += 1;
          selfState.n = selfState.n + 1;
        });
        await Promise.resolve();
        assert.equal(selfRuns, 1);
        assert.equal(selfState.n, 1);
        stopSelf();

        const origListeners = process.listeners("uncaughtException");
        process.removeAllListeners("uncaughtException");
        /** @type {unknown[]} */
        const caught = [];
        const onUncaught = (/** @type {unknown} */ err) => caught.push(err);
        process.on("uncaughtException", onUncaught);

        try {
          const errState = op.state({ v: 0 });
          let siblingRan = 0;
          const d1 = op.bind(() => {
            if (errState.v > 0) throw new Error("effect-boom");
          });
          const d2 = op.bind(() => {
            void errState.v;
            siblingRan += 1;
          });
          errState.v = 1;
          await new Promise((r) => setTimeout(r, 10));
          assert.equal(siblingRan, 2);
          assert.equal(caught.length, 1);
          assert.match(String(caught[0]), /effect-boom/);
          d1();
          d2();

          const cyc = op.state({ a: 0, b: 0 });
          const c1 = op.bind(() => {
            if (cyc.a > 0) cyc.b = cyc.a;
          });
          const c2 = op.bind(() => {
            if (cyc.b > 0) cyc.a = cyc.b + 1;
          });
          cyc.a = 1;
          await new Promise((r) => setTimeout(r, 10));
          assert.equal(caught.length, 2);
          assert.equal(caught[1] instanceof RangeError, true);
          assert.match(String(caught[1]), /reactive cycle/);
          c1();
          c2();
        } finally {
          process.off("uncaughtException", onUncaught);
          for (const l of origListeners) process.on("uncaughtException", l);
        }

        for (let i = 0; i < 505; i += 1) {
          assert.equal(String(ssr(`<i>${i}</i>`)), `<i>${i}</i>`);
        }
      },
    );

    await t.test(
      "positive/negative: op.computed pull memoization, cycle guard & ssr.stream",
      async () => {
        assert.throws(() => op.computed(/** @type {any} */ (null)), TypeError);

        const ac = new AbortController();
        const st = op.state({ a: 2, b: 3, unused: 0 }, { signal: ac.signal });
        let evals = 0;
        const sum = op.computed(
          () => {
            evals += 1;
            return st.a + st.b;
          },
          { signal: ac.signal },
        );
        const parity = op.computed(() => (sum() % 2 === 0 ? "even" : "odd"));

        assert.equal(evals, 0, "lazy before first read");
        let seen = "";
        const stop = op.bind(() => {
          seen = `${sum()}:${parity()}`;
        });
        assert.equal(evals, 1);
        assert.equal(seen, "5:odd");

        // Multiple reads while clean hit cache
        assert.equal(sum(), 5);
        assert.equal(evals, 1);

        st.a = 4;
        st.b = 1; // sum is still 5!
        await Promise.resolve();
        assert.equal(evals, 2);
        assert.equal(seen, "5:odd");

        // Scoped ctx.computed + circular computed guard
        await op({ state: { x: 10 } }, ({ state, computed }) => {
          const dbl = computed(() => state.x * 2);
          assert.equal(dbl(), 20);
          /** @type {any} */
          let cyc;
          cyc = computed(() => cyc() + 1);
          assert.throws(() => cyc(), RangeError);
        });

        parity.dispose();
        parity.dispose();
        assert.equal(parity(), "odd");
        stop();
        ac.abort();

        // ssr.stream progressive chunks (functions, promises, arrays, iterables, async generators)
        async function* bodyGen() {
          yield ssr("li", null, "one");
          yield Promise.resolve(ssr("li", null, "two"));
        }
        const chunks = [];
        for await (const c of ssr.stream(() => [
          "<!doctype html>",
          [null, false, 42, new Set(["-ok-"])],
          bodyGen(),
        ])) {
          chunks.push(c);
        }
        assert.equal(chunks.join(""), "<!doctype html>42-ok-<li>one</li><li>two</li>");

        await assert.rejects(async () => {
          for await (const _ of ssr.stream({ badObj: true })) {
            // throws
          }
        }, TypeError);
      },
    );

    await t.test("edge: dispose.mute(), debounce, and custom schedule", async () => {
      const st = op.state({ a: 1, b: "x" });
      let selfRuns = 0;
      let siblingRuns = 0;

      const stopSelf = op.bind(() => {
        void st.a;
        void st.b;
        selfRuns += 1;
      });
      const stopSibling = op.bind(() => {
        void st.a;
        siblingRuns += 1;
      });

      const mutedVal = stopSelf.mute(() => {
        st.a = 2;
        return "ok";
      });
      assert.equal(mutedVal, "ok");
      await Promise.resolve();
      assert.equal(selfRuns, 1);
      assert.equal(siblingRuns, 2);

      st.b = "y";
      await Promise.resolve();
      assert.equal(selfRuns, 2);
      stopSelf();
      stopSibling();

      const dead = new AbortController();
      dead.abort();
      const deadStop = op.bind(() => {}, { signal: dead.signal });
      assert.equal(
        deadStop.mute(() => 42),
        42,
      );

      const q = op.state({ text: "" });
      /** @type {string[]} */
      const seen = [];
      let schedCalls = 0;
      const stopDebounced = op.bind(
        () => {
          seen.push(q.text);
        },
        {
          debounce: 20,
          schedule: (run) => {
            schedCalls += 1;
            run();
          },
        },
      );
      assert.deepEqual(seen, [""]);

      q.text = "a";
      await new Promise((r) => setTimeout(r, 8));
      q.text = "ab";
      await new Promise((r) => setTimeout(r, 8));
      q.text = "abc";
      await new Promise((r) => setTimeout(r, 35));
      assert.deepEqual(seen, ["", "abc"]);
      assert.equal(schedCalls, 1);

      q.text = "cancelled";
      stopDebounced();
      await new Promise((r) => setTimeout(r, 30));
      assert.deepEqual(seen, ["", "abc"]);
    });
  });

  await t.test("lmn (CDP)", async (t) => {
    ssr.tpl(
      "ssr-card",
      '<template><article class="ssr-card"><h3 data-lmn="title"></h3><span data-lmn="price"></span></article></template>',
    );
    const serverHtml = String(
      ssr(
        "#ssr-card",
        { id: "hydrated-card-1", "data-ssr": true },
        { title: "Kopi Tubruk", price: "Rp 15.000" },
      ),
    );

    const pages = {
      "/lmn.html": `<!doctype html>
<html lang="en"><head><meta charset="utf-8"></head><body>
  <svg hidden>
    <symbol id="icon-bolt" viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></symbol>
  </svg>
  <template id="tpl-pair"><div class="pair"><i class="ic" data-lmn="icon"></i><i class="ic" data-lmn="icon"></i></div></template>
  <template id="tpl-mixed">prefix<span>inner</span></template>
  <template id="shimmer-card">
    <article class="card" data-loading>
      <img data-lmn="thumb"><h3 data-lmn="title">placeholder</h3>
      <span data-lmn="price"></span><span data-lmn="price"></span>
    </article>
  </template>
  <div id="ssr-mount">${serverHtml}</div>
  <iframe id="sandbox-frame" src="/frame.html"></iframe>
</body></html>`,
      "/frame.html": `<!doctype html><html><body>
    <div id="frame-box"><span data-lmn="label"></span></div>
    <div id="frame-box-2"><span data-lmn="label"></span></div>
    <template id="frame-tpl"><section class="in-frame">frame</section></template>
  </body></html>`,
      "/__cdp/lmn.mjs": cdpModule(lmnBrowserUnit, { "/src/lmnop.js": ["lmn", "op"] }),
    };

    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/lmn.html", { coverageInclude: /^\/src\/dom\.js$/ });
      await runCdpUnits(t, tab, "/__cdp/lmn.mjs", [
        ["negative: source validation & batch guards", "sourceValidationAndBatchGuards"],
        [
          "positive: symbol, attrs, TextNode reuse & event teardown",
          "symbolAttrsTextNodeReuseAndEventTeardown",
        ],
        ["positive: markup cloning & SlotMaps", "markupCloningAndSlotMaps"],
        [
          "positive/edge: batch cloning, SVG/table namespaces & cache eviction",
          "batchCloningAndSvgTableNamespaces",
        ],
        [
          "positive/edge: shimmer hydration & cross-realm iframe",
          "shimmerHydrationAndCrossRealmIframe",
        ],
        [
          "positive/edge: lmn.list keyed reconciler (swap, LIS, replace & clear)",
          "keyedListReconciler",
        ],
        [
          "positive: lmn.define() reparent-safe CE & lmn.announce() live regions",
          "defineAndAnnounce",
        ],
        ["negative: console.warn guards on invalid children & attrs", "consoleWarningsSerial"],
      ]);

      const cov = await tab.closeTab();
      const stats = cov["src/dom.js"];
      assert.ok(stats, "Expected V8 coverage entry for src/dom.js");
      assert.ok(
        stats.linePct >= 95 && stats.funcPct >= 95 && stats.branchPct >= 90,
        `src/dom.js coverage below gate: lines=${stats.linePct.toFixed(2)}% branches=${stats.branchPct.toFixed(2)}%`,
      );
    });
  });
});
