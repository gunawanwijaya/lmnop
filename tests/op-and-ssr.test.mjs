// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import { op, ssr } from "../src/index.js";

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

test("op: EventTarget state, queueMicrotask diamond batching, Object.is derived memo, 1-arg bind, and child lifetimes", async () => {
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
});

test("op: isolated unkeyed scopes, abort:false opt-out, keyed race cancellation, timeouts, and negative error handling", async () => {
  const [u1, u2] = await Promise.all([
    op(async () => new Promise((r) => setTimeout(() => r("u1"), 12))),
    op({ state: { v: 2 } }, async ({ state }) => `u${state.v}`),
  ]);
  assert.deepEqual([u1, u2], ["u1", "u2"]);

  // `abort: false` allows two runs under the same key without cancelling the earlier one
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

  /**
   * @param {string} label
   * @param {number} ms
   * @param {boolean} [unabortable]
   */
  const dispatch = (label, ms, unabortable = false) =>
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

  // Genuine (non-AbortError) rejections inside sync fn, async fn, and track() must propagate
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
});

test("ssr: strict source checks, batch SlotMap + SsrNode cloning, duplicate Node parity, negative inputs, and async track()", async () => {
  assert.equal(String(ssr("undefined", null, "ok")), "<undefined>ok</undefined>");
  for (const bad of [undefined, null, "", "  ", 42, false, {}, Symbol("bad"), () => {}]) {
    assert.throws(() => ssr(/** @type {any} */ (bad)), TypeError);
  }

  // Empty batch returns []; invalid target inside batch throws TypeError
  assert.deepEqual(ssr([]), []);
  assert.throws(() => ssr(/** @type {any} */ ([ssr("span"), null])), TypeError);

  ssr.tpl(
    "product-card",
    '<template><!-- comment --><article class="card" data-base=\'1\' data-bare=yes><img data-lmn="img" /><h3 data-lmn="title"></h3><span data-lmn="price"></span><span data-lmn="price"></span></article></template>',
  );
  ssr.tpl("icon-star", '<symbol id="icon-star"><path d="M0 0"/></symbol>');

  let card;
  await op({ key: "ssr-job" }, ({ track }) => {
    card = ssr("#product-card", {
      id: "c-42",
      "data-ssr": true,
      "data-skip": false,
      async do(el, { img, title, price }) {
        assert.equal(el.getAttribute("id"), "c-42");
        track(
          Promise.resolve().then(() => {
            ssr(img, { src: '/a.webp?x=1&y="2"' });
            ssr(title, null, 'Es <script>alert("1")</script>');
            ssr(price, null, [ssr("#icon-star", { class: "ic" }), " Rp 18.000"]);
          }),
        );
      },
    });
  });

  const html = String(card);
  assert.match(html, /^<article class="card" data-base="1" data-bare="yes" id="c-42" data-ssr>/);
  assert.doesNotMatch(html, /data-skip/);
  assert.doesNotMatch(html, /<\/img>/);
  assert.match(
    html,
    /data-lmn="title">Es &lt;script&gt;alert\(&quot;1&quot;\)&lt;\/script&gt;<\/h3>/,
  );
  assert.match(html, /<svg aria-hidden="true" class="ic"><use href="#icon-star"><\/use><\/svg>/);
  assert.equal(/** @type {any} */ (card).textContent.includes("Rp 18.000"), true);

  // Batch SsrNode[] + SlotMap containing a shared SsrNode must clone across targets (never steal!)
  const sCard1 = ssr('<div><span data-lmn="badge"></span></div>');
  const sCard2 = ssr('<div><span data-lmn="badge"></span></div>');
  const sBadge = ssr("b", null, "NEW");
  ssr([sCard1, sCard2], null, { badge: sBadge });
  assert.equal(String(sCard1), '<div><span data-lmn="badge"><b>NEW</b></span></div>');
  assert.equal(String(sCard2), '<div><span data-lmn="badge"><b>NEW</b></span></div>');

  // Duplicate SsrNode reference in a single children array ([dup, dup] -> 2 children)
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

  // Reparenting across distinct calls + replaceWith + non-plain object / Symbol negative warnings
  const child = ssr("em", null, "move-me");
  const p1 = ssr("div", null, [child]);
  const p2 = ssr("div", null, [child]);
  assert.equal(String(p1), "<div></div>");
  assert.equal(String(p2), "<div><em>move-me</em></div>");
  child.replaceWith(ssr("strong", null, "swapped"));
  assert.equal(String(p2), "<div><strong>swapped</strong></div>");

  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...a) => warnings.push(a.join(" "));
  try {
    ssr(
      p2,
      null,
      /** @type {any} */ ([null, true, Symbol("s"), new Date(0), [ssr("u", null, "replaced")]]),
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
});

test("seeded fuzz: op prototype-key safety and 300 concurrent lane storms", async () => {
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
});
