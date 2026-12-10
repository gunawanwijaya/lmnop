// @ts-check
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { ssr } from "../src/ssr.js";
import { computeV8Coverage, withChromiumPage } from "./_cdp.mjs";

test("real Chromium CDP: lmn covers HTML/SVG/SMIL/filters/table/<template>/<iframe>/SSR-hydration + batch & negative edge cases (>=95% V8 cov)", async () => {
  ssr.tpl(
    "ssr-card",
    '<template><article class="ssr-card"><h3 data-lmn="title"></h3><span data-lmn="price"></span></article></template>',
  );
  const serverHtml = String(
    ssr("#ssr-card", {
      id: "hydrated-card-1",
      "data-ssr": true,
      do(_el, { title, price }) {
        ssr(title, null, "Kopi Tubruk");
        ssr(price, null, "Rp 15.000");
      },
    }),
  );

  const TEST_PAGE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>lmn CDP Suite</title></head>
<body>
  <svg hidden>
    <symbol id="icon-bolt" viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></symbol>
  </svg>
  <template id="tpl-pair">
    <div class="pair"><i class="ic" data-lmn="icon"></i><i class="ic" data-lmn="icon"></i></div>
  </template>
  <template id="tpl-mixed">prefix<span>inner</span></template>
  <template id="shimmer-card">
    <article class="card" data-loading>
      <img data-lmn="thumb">
      <h3 data-lmn="title">placeholder</h3>
      <span data-lmn="price"></span>
      <span data-lmn="price"></span>
    </article>
  </template>
  <div id="ssr-mount">${serverHtml}</div>
  <iframe id="sandbox-frame" src="/frame.html"></iframe>

  <script type="module">
    import { lmn, op } from "/src/index.js";

    window.__runDomSuite = async () => {
      const assertEq = (a, b, msg = "") => {
        if (a !== b) throw new Error("Assertion failed (" + msg + "): " + a + " !== " + b);
      };

      // 1. Strict source validation & negative batch element checks
      const literalUndefinedTag = lmn("undefined", null, "valid-tag");
      assertEq(literalUndefinedTag.tagName, "UNDEFINED", "literal undefined tag");

      for (const bad of [undefined, null, "", "   ", 123, true, {}, Symbol("bad"), () => {}]) {
        let threw = false;
        try { lmn(bad); } catch (e) { threw = e instanceof TypeError; }
        assertEq(threw, true, "bad source must throw TypeError");
      }

      // Empty batch returns [] without running do(); batch containing invalid target throws TypeError
      let emptyDoCalls = 0;
      const emptyBatch = lmn([], { do() { emptyDoCalls += 1; } }, "ignored");
      assertEq(Array.isArray(emptyBatch) && emptyBatch.length === 0, true, "empty batch []");
      assertEq(emptyDoCalls, 0, "do() skipped on empty batch");

      let badBatchThrew = false;
      try { lmn([lmn("span"), null]); } catch (e) { badBatchThrew = e instanceof TypeError; }
      assertEq(badBatchThrew, true, "batch with null element throws TypeError");

      // 2. <symbol> #id, HTML creation, 1:1 attrs, event cleanup, in-place TextNode reuse
      const icon = lmn("#icon-bolt", { class: "ic", width: 16 });
      assertEq(icon.namespaceURI, "http://www.w3.org/2000/svg");
      assertEq(icon.querySelector("use").getAttribute("href"), "#icon-bolt");

      let clicks = 0;
      await op({ key: "dom-card", state: { active: true, count: 1 } }, async ({ state, signal, bind }) => {
        const card = lmn("div", {
          id: "c1",
          class: "base",
          "data-ready": true,
          "data-skip": false,
          do(el) {
            el.addEventListener("click", () => { clicks += 1; }, { signal });
          }
        }, "init");

        const firstTextNode = card.firstChild;
        lmn(card, null, "mutated");
        assertEq(card.firstChild === firstTextNode, true, "reused TextNode");
        assertEq(card.textContent, "mutated");

        const multiChild = lmn("div", null, [lmn("span", null, "a"), lmn("span", null, "b")]);
        lmn(multiChild, null, "collapsed");
        assertEq(multiChild.textContent, "collapsed");
        lmn(multiChild, null, [lmn("b", null, "replaced-node")]);
        assertEq(multiChild.firstElementChild.tagName, "B");

        bind(() => !state.active, (hidden) => lmn(card, { hidden }));
        card.click();
        assertEq(clicks, 1);
        state.active = false;
        await Promise.resolve();
        assertEq(card.hasAttribute("hidden"), true);

        await op({ key: "dom-card" });
        card.click();
        assertEq(clicks, 1, "aborted listener detached");
      });

      // 3. Cached HTML/SVG/<template>/table-recovery markup + SlotMap edge cases
      const heroA = lmn('<section class="hero">hi</section>');
      const heroB = lmn('<section class="hero">hi</section>', { class: "override" });
      assertEq(heroA.tagName, "SECTION");
      assertEq(heroB.getAttribute("class"), "override");

      const topTpl1 = lmn('<template><article class="t"><h3 class="hd" data-lmn="h"></h3></article></template>', null, { h: "One" });
      const topTpl2 = lmn('<template><article class="t"><h3 class="hd" data-lmn="h"></h3></article></template>', null, { h: "Two" });
      assertEq(topTpl1.tagName, "ARTICLE");
      assertEq(topTpl1.querySelector("h3.hd").textContent, "One");
      assertEq(topTpl1.querySelector("[data-lmn]"), null);
      assertEq(topTpl2.querySelector("h3.hd").textContent, "Two");

      // Null-prototype SlotMap + quote/backslash selector escaping + unmatched slot key no-op
      const nullProtoSlots = Object.assign(Object.create(null), {
        "item-1": "ok1-",
        'a"b\\\\c': "ok2",
        nonExistentSlot: "harmless",
      });
      const escapedSlots = lmn(
        '<div data-lmn="self-root"><span class="s1" data-lmn="item-1"></span><span class="s2" data-lmn="a&quot;b\\\\c"></span></div>',
        null,
        nullProtoSlots,
      );
      assertEq(escapedSlots.getAttribute("data-lmn"), "self-root", "rootEl data-lmn is untouched by own inner slot pass");
      assertEq(escapedSlots.querySelector(".s1").textContent, "ok1-");
      assertEq(escapedSlots.querySelector(".s2").textContent, "ok2");

      // Nested data-lmn slots (inner populated, then outer overwrites deterministically without throwing)
      const nestedSlots = lmn(
        '<div><section class="out" data-lmn="outer"><span data-lmn="inner"></span></section></div>',
        null,
        { inner: "first", outer: "overwritten" },
      );
      assertEq(nestedSlots.querySelector(".out").textContent, "overwritten");

      // Combined 3rd-arg SlotMap + 2nd-arg do(el, slots) receives both populated & remaining slots
      let combinedSeen = "";
      lmn(
        '<div><h4 data-lmn="a"></h4><p data-lmn="b"></p></div>',
        {
          do(_el, { a, b }) {
            combinedSeen = a[0].textContent + ":" + b.length;
            lmn(b, null, "from-do");
          },
        },
        { a: "from-map" },
      );
      assertEq(combinedSeen, "from-map:1", "SlotMap + do(el, slots) compose cleanly");

      // 4. Batch Element[] + SlotMap containing a live Node (must clone badge for card2, never steal!)
      const bCard1 = lmn('<div><span class="slot" data-lmn="badge"></span></div>');
      const bCard2 = lmn('<div><span class="slot" data-lmn="badge"></span></div>');
      const sharedBadge = lmn("b", { class: "pill" }, "NEW");
      lmn([bCard1, bCard2], { "data-batch-slot": true }, { badge: sharedBadge });
      assertEq(bCard1.querySelector("span.slot > b.pill")?.textContent, "NEW", "card1 kept badge");
      assertEq(bCard2.querySelector("span.slot > b.pill")?.textContent, "NEW", "card2 got cloned badge");
      assertEq(
        bCard1.querySelector("b.pill") !== bCard2.querySelector("b.pill"),
        true,
        "distinct Node instances across batch SlotMap",
      );

      // Duplicate Node reference inside a single children array ([chip, chip] -> 2 nodes)
      const dupChip = lmn("i", null, "dup");
      const dupHost = lmn("div", null, [dupChip, dupChip]);
      assertEq(dupHost.querySelectorAll("i").length, 2, "duplicate Node ref cloned in same array");
      assertEq(dupHost.children[0] !== dupHost.children[1], true);

      // Strict 1:1 child array parity + non-plain objects (Date, RegExp, Map, Symbol) rejected as children
      const childWarnings = [];
      const prevWarn = console.warn;
      console.warn = (...a) => childWarnings.push(a.join(" "));
      let multiMarkup;
      let dateAsChild;
      try {
        multiMarkup = lmn("<span>1</span><span>2</span>", null, [
          null,
          false,
          undefined,
          Symbol("sym"),
          new Map(),
          ["3"],
        ]);
        dateAsChild = lmn("p", null, new Date(0));
      } finally {
        console.warn = prevWarn;
      }
      assertEq(multiMarkup.tagName, "DIV");
      assertEq(multiMarkup.childNodes.length, 8, "2 parsed spans + 5 empty TextNodes + 1 '3' TextNode");
      assertEq(dateAsChild.childNodes.length, 1, "Date treated as invalid child, not empty SlotMap");
      assertEq(dateAsChild.textContent, "", "Date emitted empty TextNode");
      assertEq(childWarnings.length, 6, "5 array holes + 1 Date child warning");

      // Standalone SVG + Tier B SMIL animation & chart filter tags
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
        assertEq(sNode.namespaceURI, "http://www.w3.org/2000/svg", "SVG NS for " + tag);
      }

      assertEq(lmn("<tr><td>A</td><td>B</td></tr>").tagName, "TR");
      assertEq(lmn("<td>cell</td>").tagName, "TD");
      assertEq(lmn("<tbody><tr><th>H</th></tr></tbody>").tagName, "TBODY");
      assertEq(lmn('<col span="2">').tagName, "COL");

      // 5. <template> #id, Fragment unwrap/wrap, Element[] batching
      const pair = lmn("#tpl-pair", null, { icon: [lmn("b", null, "*")] });
      assertEq(pair.querySelectorAll("i.ic > b").length, 2, "kept both i.ic wrappers");
      assertEq(lmn("#tpl-mixed").tagName, "DIV");

      const singleFrag = document.createDocumentFragment();
      singleFrag.append(document.createTextNode("  "), lmn("p", null, "frag-p"));
      assertEq(lmn(singleFrag, { "data-f": true }).tagName, "P");

      const multiFrag = document.createDocumentFragment();
      multiFrag.append(lmn("i", null, "1"), lmn("i", null, "2"));
      assertEq(lmn(multiFrag).tagName, "DIV");

      const singleArr = lmn([lmn("span")], { "data-one": true }, "uno");
      assertEq(singleArr.length, 1);
      const multiArr = lmn([lmn("span"), lmn("span")], { "data-two": true }, [lmn("em", null, "x")]);
      assertEq(multiArr[0].firstChild !== multiArr[1].firstChild, true);

      let missingThrew = false;
      try { lmn("#does-not-exist"); } catch { missingThrew = true; }
      assertEq(missingThrew, true);

      // 6. Shimmer hydration via do(el, slots) + negative attribute warnings (object, fn, symbol, invalid name)
      await op({ key: "shimmer" }, ({ track }) => {
        const card = lmn("#shimmer-card", {
          do(el, { thumb, title, price }) {
            assertEq(thumb[0].hasAttribute("data-lmn"), false, "data-lmn consumed");
            track(Promise.resolve().then(() => {
              lmn(thumb, { src: "/kopi.webp" });
              lmn(title, null, "Kopi Susu");
              lmn(price, null, "Rp 18.000");
              lmn(el, { "data-loading": false });
            }));
          }
        });
        document.body.appendChild(card);
      });

      const abortCtrl = new AbortController();
      lmn("div", {
        async do() {
          await new Promise((_, rej) => {
            abortCtrl.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
          });
        }
      });
      abortCtrl.abort();
      await Promise.resolve();

      const warnings = [];
      const origWarn = console.warn;
      console.warn = (...a) => warnings.push(a.join(" "));
      try {
        lmn("div", { badObj: {}, badFn: () => {}, badSym: Symbol("a"), "invalid attr name": "1" });
      } finally {
        console.warn = origWarn;
      }
      assertEq(warnings.length, 4, "console.warn on object, function, symbol, and invalid attr name");

      // 7. Real SSR -> Client Hydration
      let preHydrateTitle = "";
      const hydratedEl = lmn("#hydrated-card-1", {
        "data-hydrated": true,
        do(_el, { title, price }) {
          preHydrateTitle = title[0].textContent;
          lmn(price, null, "Rp 16.000");
        }
      });
      assertEq(preHydrateTitle, "Kopi Tubruk");
      assertEq(hydratedEl.querySelector("[data-lmn]"), null);
      assertEq(hydratedEl.querySelector("span").textContent, "Rp 16.000");

      // 8. Real Cross-Realm iframe DOM manipulation + cross-realm Batch SlotMap Node adoption
      const frame = /** @type {HTMLIFrameElement} */ (document.getElementById("sandbox-frame"));
      if (frame.contentDocument?.readyState !== "complete") {
        await new Promise((r) => frame.addEventListener("load", r, { once: true }));
      }
      const fDoc = frame.contentDocument;
      const frameTarget = fDoc.getElementById("frame-box");
      const frameTarget2 = fDoc.getElementById("frame-box-2");
      assertEq(frameTarget instanceof window.Element, false);
      lmn([frameTarget, frameTarget2], { "data-frame-hydrated": "yes" }, { label: lmn("b", null, "CrossRealm") });
      assertEq(frameTarget.querySelector("span > b")?.textContent, "CrossRealm");
      assertEq(frameTarget2.querySelector("span > b")?.textContent, "CrossRealm");
      assertEq(frameTarget2.querySelector("b")?.ownerDocument === fDoc, true, "adopted into iframe document");

      const fTpl = fDoc.getElementById("frame-tpl");
      const clonedInFrame = lmn(fTpl, { "data-ok": true });
      assertEq(clonedInFrame.ownerDocument === fDoc, true);

      // 9. Bounded markupCache FIFO eviction (>500 unique markup strings)
      for (let i = 0; i < 505; i += 1) {
        assertEq(lmn("<i>" + i + "</i>").textContent, String(i));
      }

      return { ok: true };
    };
  </script>
</body>
</html>`;

  const FRAME_PAGE = `<!doctype html>
<html><body>
  <div id="frame-box"><span data-lmn="label"></span></div>
  <div id="frame-box-2"><span data-lmn="label"></span></div>
  <template id="frame-tpl"><section class="in-frame">frame</section></template>
</body></html>`;

  await withChromiumPage(
    { "/test.html": TEST_PAGE, "/frame.html": FRAME_PAGE },
    "/test.html",
    async ({ evalPage, takeCoverage }) => {
      for (let i = 0; i < 40; i += 1) {
        const ready = await evalPage("typeof window.__runDomSuite === 'function'");
        if (ready) break;
        await new Promise((r) => setTimeout(r, 25));
      }

      const res = await evalPage("window.__runDomSuite()");
      assert.deepEqual(res, { ok: true });

      const lmnCov = await takeCoverage("/src/lmn.js");
      assert.ok(lmnCov, "Expected V8 coverage entry for /src/lmn.js");
      const lmnSource = await readFile(resolve(process.cwd(), "src/lmn.js"), "utf8");
      const stats = computeV8Coverage(lmnSource, lmnCov);

      console.log(
        `[cdp:cov] src/lmn.js | lines=${stats.linePct.toFixed(2)}% | branches=${stats.branchPct.toFixed(2)}% | funcs=${stats.funcPct.toFixed(2)}% | uncovered=[${stats.uncoveredLineNums.join(",")}]`,
      );

      assert.ok(stats.linePct >= 95);
      assert.ok(stats.funcPct >= 95);
      assert.ok(stats.branchPct >= 90);
    },
  );
});
