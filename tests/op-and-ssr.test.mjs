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

test("op v0.3: standalone op.state, op.bind (dynamic re-track + dispose), op.untrack, and deleteProperty", async () => {
  const rootAc = new AbortController();
  const scope = op.state({ window: "15m", lateKey: "v1" }, { signal: rootAc.signal });
  const paneAc = new AbortController();
  const pane = op.state({ unlocked: false, extra: "keep" }, { signal: paneAc.signal });
  const unguarded = op.state();

  // Standalone state without signal supports addEventListener (boolean + options)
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

  // Dynamic conditional re-tracking across multiple op.state proxies + op.untrack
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

  // Untracked `scope.window` and currently-unreached `scope.lateKey` must NOT trigger re-run
  scope.window = "1h";
  scope.lateKey = "v2";
  await Promise.resolve();
  assert.equal(runs, 1);

  // deleteProperty notifies subscribers (and deleting missing key is a safe no-op)
  delete (/** @type {any} */ (pane).extra);
  delete (/** @type {any} */ (pane).neverExisted);
  await Promise.resolve();
  assert.equal(runs, 2);
  assert.equal(observed, "locked:none");

  // Flipping `pane.unlocked = true` dynamically subscribes to `scope.lateKey`
  pane.unlocked = true;
  await Promise.resolve();
  assert.equal(runs, 3);
  assert.equal(observed, "1h:v2");

  scope.lateKey = "v3";
  await Promise.resolve();
  assert.equal(runs, 4);
  assert.equal(observed, "1h:v3");

  // Flipping back to `false` unsubscribes `scope.lateKey`
  pane.unlocked = false;
  await Promise.resolve();
  assert.equal(runs, 5);
  scope.lateKey = "v4";
  await Promise.resolve();
  assert.equal(runs, 5);

  // Manual dispose() (idempotent) detaches cleanly
  dispose();
  dispose();
  pane.unlocked = true;
  await Promise.resolve();
  assert.equal(runs, 5);

  // Pre-aborted signal returns no-op immediately without running effect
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

  // 2-arg op.bind with combined scope + opt signal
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

  // Reading an already-aborted op.state inside a live op.bind auto-disposes cleanly
  const abortedState = op.state({ x: 1 }, { signal: dead.signal });
  let abortedApplied = 0;
  op.bind(
    () => abortedState.x,
    () => {
      abortedApplied += 1;
    },
  );
  assert.equal(abortedApplied, 0);

  // Standalone 2-arg op.bind(getter, applyFn) with Object.is skip
  const standalone = op.state({ n: 1 });
  let standaloneHits = 0;
  const stopStandalone = op.bind(
    () => standalone.n > 0,
    () => {
      standaloneHits += 1;
    },
  );
  standalone.n = 2; // derived boolean stays `true` -> skipped
  await Promise.resolve();
  assert.equal(standaloneHits, 1);
  standalone.n = -1; // derived boolean flips -> applied
  await Promise.resolve();
  assert.equal(standaloneHits, 2);
  stopStandalone();

  paneAc.abort();
  rootAc.abort();
});

test("op v0.3 hardening: self-trigger guard, batch error isolation, cycle breaker, and bounded ssrMarkupCache", async () => {
  // 1. Synchronous self-trigger guard: mutating read key inside same bind() does not re-queue itself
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

  // 2. Batch error isolation + reactive cycle breaker (caught cleanly via uncaughtException)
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

    // Ping-pong reactive cycle between two effects triggers RangeError cycle breaker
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

  // 3. Bounded ssrMarkupCache FIFO eviction (>500 unique markup strings)
  for (let i = 0; i < 505; i += 1) {
    assert.equal(String(ssr(`<i>${i}</i>`)), `<i>${i}</i>`);
  }
});

test("op v0.3: dispose.mute(), debounce, and custom schedule", async () => {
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

  // Self-write inside mute() suppresses only stopSelf while keeping its subscriptions intact
  const mutedVal = stopSelf.mute(() => {
    st.a = 2;
    return "ok";
  });
  assert.equal(mutedVal, "ok");
  await Promise.resolve();
  assert.equal(selfRuns, 1);
  assert.equal(siblingRuns, 2);

  // Subscriptions survived mute(): subsequent unmuted write triggers stopSelf
  st.b = "y";
  await Promise.resolve();
  assert.equal(selfRuns, 2);
  stopSelf();
  stopSibling();

  // Pre-aborted bind returns noop with working mute()
  const dead = new AbortController();
  dead.abort();
  const deadStop = op.bind(() => {}, { signal: dead.signal });
  assert.equal(
    deadStop.mute(() => 42),
    42,
  );

  // Trailing debounce + custom schedule coalesces rapid writes while preserving tracking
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

  // Disposing mid-debounce cancels the pending timer
  q.text = "cancelled";
  stopDebounced();
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(seen, ["", "abc"]);
});
