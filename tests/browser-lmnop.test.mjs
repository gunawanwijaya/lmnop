// @ts-check
import { lmn, op } from "../src/lmnop.js";

/**
 * @param {unknown} actual
 * @param {unknown} expected
 * @param {string} [msg]
 */
function assertEq(actual, expected, msg = "") {
  if (!Object.is(actual, expected)) {
    throw new Error(`Assertion failed (${msg}): ${String(actual)} !== ${String(expected)}`);
  }
}

async function testSourceValidationAndBatchGuards() {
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
}

async function testSymbolAttrsTextNodeReuseAndEventTeardown() {
  const icon = lmn("#icon-bolt", { class: "ic", width: 16 });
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
}

async function testMarkupCloningAndSlotMaps() {
  const heroA = lmn('<section class="hero">hi</section>');
  const heroB = lmn('<section class="hero">hi</section>', { class: "override" });
  assertEq(heroA.tagName, "SECTION");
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
}

async function testBatchCloningAndSvgTableNamespaces() {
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
  try {
    lmn("#does-not-exist");
  } catch {
    missingThrew = true;
  }
  assertEq(missingThrew, true);

  for (let i = 0; i < 505; i += 1) {
    assertEq(lmn(`<i>${i}</i>`).textContent, String(i));
  }
}

async function testShimmerHydrationAndCrossRealmIframe() {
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
}

async function testConsoleWarningsSerial() {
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
}

export async function runSuite() {
  await Promise.all([
    testSourceValidationAndBatchGuards(),
    testSymbolAttrsTextNodeReuseAndEventTeardown(),
    testMarkupCloningAndSlotMaps(),
    testBatchCloningAndSvgTableNamespaces(),
    testShimmerHydrationAndCrossRealmIframe(),
  ]);
  // Run console.warn capture sequentially after parallel tests so global console.warn isn't raced
  await testConsoleWarningsSerial();
  return { ok: true, units: 6 };
}
