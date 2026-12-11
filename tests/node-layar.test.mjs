// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import { ar } from "../layar/src/ar.js";
import { op } from "../src/op.js";

const ON_REFRESH = Symbol.for("layar.onRefresh");

/** @param {number} ms */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @param {AbortSignal} sig */
function createHarness(sig) {
  const state = op.state(
    {
      count: 0,
      plain: 0,
      nullProto: 0,
      multiA: 0,
      multiB: 0,
      stream: /** @type {number[]} */ ([]),
    },
    { signal: sig },
  );
  const scope = op.state(
    { service: "sla", window: "15m", limit: 10, live: true, q: "" },
    { signal: sig },
  );
  const view = op.state({ index: 0 }, { signal: sig });
  const status = op.state(
    { phase: "idle", inflight: false, tick: 0, errors: 0, latencyMs: 0, updatedAt: 0, error: null },
    { signal: sig },
  );
  /** @type {Set<() => Promise<void>>} */
  const refreshers = new Set();
  const ctx = /** @type {any} */ ({
    id: "p1",
    host: null,
    state,
    scope,
    view,
    status,
    lmn: () => null,
    bind: (/** @type {() => any} */ g, /** @type {any} */ a, /** @type {any} */ o) =>
      typeof a === "function"
        ? op.bind(g, a, { ...o, signal: sig })
        : op.bind(g, { ...a, signal: sig }),
    signal: sig,
    refresh: async () => {
      await Promise.all([...refreshers].map((fn) => fn()));
    },
    [ON_REFRESH]: (/** @type {() => Promise<void>} */ fn) => {
      refreshers.add(fn);
    },
    emit() {},
    on() {},
  });
  return { ctx, state, scope, status };
}

test("ar: input validation, pre-aborted short-circuit, plain/null-proto commits, and __proto__ guard", async () => {
  assert.throws(() => ar(/** @type {any} */ (null)), TypeError);
  assert.throws(() => ar.limit(0), TypeError);
  assert.throws(() => ar.limit(-1), TypeError);
  assert.equal(ar.limit(), Number.POSITIVE_INFINITY);

  const dead = new AbortController();
  dead.abort();
  ar(() => ({ ok: 1 }))(/** @type {any} */ ({ signal: dead.signal }));

  const ac = new AbortController();
  const { ctx, state, status } = createHarness(ac.signal);
  let step = 0;
  ar(() => {
    step += 1;
    if (step === 1) return JSON.parse('{"plain":7,"__proto__":{"polluted":true}}');
    if (step === 2) return Object.assign(Object.create(null), { nullProto: 9 });
    if (step === 3) throw new Error("sync-boom");
    return 42;
  })(ctx);

  await sleep(10);
  assert.equal(state.plain, 7);
  assert.equal(/** @type {any} */ ({}).polluted, undefined);
  await ctx.refresh();
  assert.equal(state.nullProto, 9);
  await ctx.refresh();
  assert.equal(status.phase, "error");
  await ctx.refresh();
  ac.abort();
});

test("ar: self-write subscription retention, multi-relay refresh, and throwing reducer isolation", async () => {
  const ac = new AbortController();
  const { ctx, scope, status } = createHarness(ac.signal);
  /** @type {string[]} */
  const seen = [];
  ar(
    ({ scope: sc, state: st }) => {
      void st.count;
      seen.push(sc.service);
      return { delta: 1 };
    },
    {
      reduce(st, raw) {
        st.count += raw.delta;
      },
    },
  )(ctx);
  await sleep(15);
  scope.service = "billing";
  await sleep(15);
  assert.deepEqual(seen, ["sla", "billing"]);
  ac.abort();

  const multiAc = new AbortController();
  const multi = createHarness(multiAc.signal);
  ar(() => ({ multiA: multi.state.multiA + 1 }))(multi.ctx);
  ar(() => ({ multiB: multi.state.multiB + 10 }))(multi.ctx);
  await sleep(10);
  await multi.ctx.refresh();
  assert.equal(multi.state.multiA, 2);
  assert.equal(multi.state.multiB, 20);
  multiAc.abort();

  const badAc = new AbortController();
  const bad = createHarness(badAc.signal);
  let badRuns = 0;
  ar(
    ({ state: st }) => {
      void st.count;
      badRuns += 1;
      return 1;
    },
    {
      reduce(st) {
        st.count += 1;
        throw new Error("reduce-crash");
      },
    },
  )(bad.ctx);
  await sleep(25);
  assert.equal(badRuns, 1);
  assert.equal(bad.status.phase, "error");
  void status;
  badAc.abort();
});

test("ar: unabortable promise timeout, trailing debounce, and tracked preemption", async () => {
  const hangAc = new AbortController();
  const hang = createHarness(hangAc.signal);
  let lateCommitted = false;
  let timedOutErr = false;
  ar(() => sleep(60).then(() => ({ late: 1 })), {
    timeout: 15,
    reduce() {
      lateCommitted = true;
    },
    onError() {
      timedOutErr = true;
      return false;
    },
  })(hang.ctx);
  await sleep(80);
  assert.equal(timedOutErr, true);
  assert.equal(lateCommitted, false);
  hangAc.abort();

  const debAc = new AbortController();
  const deb = createHarness(debAc.signal);
  /** @type {string[]} */
  const queries = [];
  ar(
    ({ scope: sc }) => {
      queries.push(sc.q);
      return {};
    },
    { debounce: 20 },
  )(deb.ctx);
  await sleep(5);
  deb.scope.q = "k";
  await sleep(6);
  deb.scope.q = "ko";
  await sleep(6);
  deb.scope.q = "kopi";
  await sleep(35);
  assert.deepEqual(queries, ["", "kopi"]);
  debAc.abort();

  const raceAc = new AbortController();
  const race = createHarness(raceAc.signal);
  /** @type {string[]} */
  const committedWindows = [];
  ar(
    async ({ scope: sc, signal: beatSig }) => {
      const w = sc.window;
      await new Promise((ok, rej) => {
        const t = setTimeout(ok, 45);
        beatSig.addEventListener(
          "abort",
          () => {
            clearTimeout(t);
            rej(beatSig.reason);
          },
          { once: true },
        );
      });
      return { w };
    },
    {
      reduce: (_st, raw) => {
        committedWindows.push(raw.w);
      },
    },
  )(race.ctx);
  await sleep(10);
  race.scope.window = "1h";
  await sleep(75);
  assert.deepEqual(committedWindows, ["1h"]);
  raceAc.abort();
});

test("ar: ar.limit(max) FIFO concurrency pool & aborted queued beat elision", async () => {
  const prevLim = ar.limit(2);
  try {
    const poolAc = new AbortController();
    const abortQueuedAc = new AbortController();
    let inflightNow = 0;
    let peakInflight = 0;
    let abortedQueuedRan = false;
    /** @type {Array<Promise<void>>} */
    const refreshes = [];

    for (let i = 0; i < 6; i += 1) {
      const h = createHarness(i === 5 ? abortQueuedAc.signal : poolAc.signal);
      ar(
        async () => {
          if (i === 5) abortedQueuedRan = true;
          inflightNow += 1;
          peakInflight = Math.max(peakInflight, inflightNow);
          await sleep(18);
          inflightNow -= 1;
          return { plain: i };
        },
        { immediate: false },
      )(h.ctx);
      refreshes.push(h.ctx.refresh());
    }
    abortQueuedAc.abort();
    await Promise.all(refreshes);
    assert.equal(peakInflight, 2);
    assert.equal(abortedQueuedRan, false);
    poolAc.abort();
  } finally {
    ar.limit(prevLim);
  }
});

test("ar: onError retry-after override, false circuit-breaker, and throwing handler recovery", async () => {
  const cbAc = new AbortController();
  const cb = createHarness(cbAc.signal);
  let attempts = 0;
  ar(
    ({ scope: sc }) => {
      void sc.service;
      attempts += 1;
      if (attempts <= 3) throw new Error(`fail-${attempts}`);
      return { plain: 99 };
    },
    {
      every: 200,
      jitter: 0.2,
      onError(_err, { attempt }) {
        if (attempt === 1) return 12;
        if (attempt === 2) return false;
      },
    },
  )(cb.ctx);
  await sleep(45);
  assert.equal(attempts, 2);
  cb.scope.service = "recovered-sla";
  await sleep(20);
  assert.equal(attempts, 3);
  cbAc.abort();

  const thAc = new AbortController();
  const th = createHarness(thAc.signal);
  let beats = 0;
  const origListeners = process.listeners("uncaughtException");
  process.removeAllListeners("uncaughtException");
  /** @type {unknown[]} */
  const uncaught = [];
  const onUncaught = (/** @type {unknown} */ e) => uncaught.push(e);
  process.on("uncaughtException", onUncaught);
  try {
    ar(
      () => {
        beats += 1;
        if (beats === 1) throw new Error("boom-1");
        return { plain: 88 };
      },
      {
        every: 15,
        jitter: 0.15,
        onError() {
          throw new Error("handler-threw");
        },
      },
    )(th.ctx);
    await sleep(45);
    assert.equal(beats >= 2, true);
    assert.equal(uncaught.length, 1);
  } finally {
    process.off("uncaughtException", onUncaught);
    for (const l of origListeners) process.on("uncaughtException", l);
    thAc.abort();
  }
});

test("ar: dynamic heartbeat, backoff, and shared visibilitychange pause & catch-up", async () => {
  const docBus = new EventTarget();
  let visState = "visible";
  Object.defineProperty(docBus, "visibilityState", { get: () => visState });
  const prevDoc = globalThis.document;
  // @ts-expect-error mock minimal document
  globalThis.document = docBus;

  const ac = new AbortController();
  try {
    const { ctx, state, status } = createHarness(ac.signal);
    /** @type {unknown[]} */
    const seenErrors = [];
    let beats = 0;
    ar(
      async ({ scope: sc, state: st, signal: beatSig, attempt }) => {
        void sc.service;
        void st.count;
        beats += 1;
        if (beats === 2) throw new Error("transient-503");
        if (beats === 3) {
          await new Promise((_, rej) => {
            beatSig.addEventListener("abort", () => rej(beatSig.reason), { once: true });
          });
        }
        return { delta: 1, attempt };
      },
      {
        every: ({ state: st }) => (st.count < 8 ? 20 : false),
        timeout: 20,
        backoff: 2,
        reduce: (st, raw) => {
          st.count += raw.delta;
        },
        onError: (err) => {
          seenErrors.push(err);
        },
      },
    )(ctx);

    await sleep(140);
    assert.equal(seenErrors.length, 2);
    assert.equal(state.count >= 2, true);

    visState = "hidden";
    docBus.dispatchEvent(new Event("visibilitychange"));
    visState = "visible";
    docBus.dispatchEvent(new Event("visibilitychange"));

    visState = "hidden";
    docBus.dispatchEvent(new Event("visibilitychange"));
    await sleep(30);
    visState = "visible";
    docBus.dispatchEvent(new Event("visibilitychange"));
    await sleep(30);

    await ctx.refresh();
    assert.equal(status.phase, "ready");
  } finally {
    ac.abort();
    globalThis.document = prevDoc;
  }
});

test("ar: immediate:false lazy subscription & AsyncIterable generator cleanup", async () => {
  let lazyRuns = 0;
  const lazyAc = new AbortController();
  const lazy = createHarness(lazyAc.signal);
  ar(
    ({ scope: sc }) => {
      void sc.window;
      lazyRuns += 1;
      return {};
    },
    { immediate: false },
  )(lazy.ctx);
  assert.equal(lazyRuns, 0);
  await lazy.ctx.refresh();
  assert.equal(lazyRuns, 1);
  lazy.scope.window = "6h";
  await sleep(15);
  assert.equal(lazyRuns, 2);
  lazyAc.abort();

  let closed = 0;
  const streamAc = new AbortController();
  const stream = createHarness(streamAc.signal);
  ar(
    async function* () {
      try {
        yield 10;
        yield 20;
        await sleep(60);
        yield 30;
      } finally {
        closed += 1;
      }
    },
    {
      immediate: false,
      reduce: (st, chunk) => {
        st.stream = [...st.stream, chunk];
      },
    },
  )(stream.ctx);
  const pending = stream.ctx.refresh();
  await sleep(15);
  streamAc.abort();
  await pending;
  assert.deepEqual(stream.state.stream, [10, 20]);
  assert.equal(closed, 1);

  let lateClosed = 0;
  const lateAc = new AbortController();
  const late = createHarness(lateAc.signal);
  ar(async () => {
    await sleep(25);
    return {
      [Symbol.asyncIterator]() {
        return {
          async next() {
            return { value: 99, done: false };
          },
          async return() {
            lateClosed += 1;
            return { value: undefined, done: true };
          },
        };
      },
    };
  })(late.ctx);
  await sleep(5);
  lateAc.abort();
  await sleep(35);
  assert.equal(lateClosed, 1);
});

test("ar.url: URLPattern coercion, path-param query elision, Back-button reset, and push mode", async () => {
  const prevLoc = globalThis.location;
  const prevHist = globalThis.history;
  const prevAdd = globalThis.addEventListener;
  const prevRem = globalThis.removeEventListener;
  const prevDisp = globalThis.dispatchEvent;

  const winBus = new EventTarget();
  /** @type {Array<{ mode: string, url: string }>} */
  const histCalls = [];
  const locState = {
    href: "http://localhost/d/gateway?limit=&live=1&rogue=ignored&__proto__=bad",
    pathname: "/d/gateway",
    search: "?limit=&live=1&rogue=ignored&__proto__=bad",
    hash: "",
  };
  /** @param {string} nextUrl */
  const updateLoc = (nextUrl) => {
    const u = new URL(nextUrl, "http://localhost");
    locState.href = u.href;
    locState.pathname = u.pathname;
    locState.search = u.search;
    locState.hash = u.hash;
  };

  // @ts-expect-error mock browser globals
  globalThis.location = locState;
  // @ts-expect-error mock browser history
  globalThis.history = {
    replaceState(_s, _t, url) {
      histCalls.push({ mode: "replace", url: String(url) });
      updateLoc(String(url));
    },
    pushState(_s, _t, url) {
      histCalls.push({ mode: "push", url: String(url) });
      updateLoc(String(url));
    },
  };
  globalThis.addEventListener = winBus.addEventListener.bind(winBus);
  globalThis.removeEventListener = winBus.removeEventListener.bind(winBus);
  globalThis.dispatchEvent = winBus.dispatchEvent.bind(winBus);

  const urlAc = new AbortController();
  try {
    const urlScope = op.state(/** @type {Record<string, any>} */ ({}), { signal: urlAc.signal });
    const urlBind = (/** @type {() => void} */ fn) => op.bind(fn, { signal: urlAc.signal });

    const savedHist = globalThis.history;
    // @ts-expect-error zero-history branch
    globalThis.history = undefined;
    ar.url(
      "/d/:service",
      { service: "sla", limit: 5, live: false },
      { url: "http://localhost/d/init?limit=12&live=true&extra=yes", passthrough: true },
    )({ scope: urlScope, bind: urlBind, signal: urlAc.signal });
    assert.equal(urlScope.service, "init");
    assert.equal(urlScope.limit, 12);
    assert.equal(urlScope.extra, "yes");
    globalThis.history = savedHist;

    ar.url("/d/:service", { service: "sla", limit: 5, live: false })({
      scope: urlScope,
      bind: urlBind,
      signal: urlAc.signal,
    });
    assert.equal(urlScope.service, "gateway");
    assert.equal(urlScope.limit, 5);
    assert.equal(urlScope.live, true);
    assert.equal(urlScope.rogue, undefined);

    urlScope.limit = 50;
    await sleep(10);
    assert.equal(histCalls.at(-1)?.mode, "replace");
    assert.equal(locState.search.includes("limit=50"), true);
    assert.equal(locState.search.includes("service="), false);

    const beforeBack = histCalls.length;
    updateLoc("http://localhost/d/rag");
    winBus.dispatchEvent(new Event("popstate"));
    await sleep(10);
    assert.equal(urlScope.service, "rag");
    assert.equal(urlScope.limit, 5);
    assert.equal(urlScope.live, false);
    assert.equal(histCalls.length, beforeBack);

    urlScope.limit = 25;
    await sleep(10);
    urlScope.limit = 5;
    await sleep(10);
    assert.equal(locState.search.includes("limit="), false);

    ar.url(
      undefined,
      { tab: "overview" },
      { history: "push" },
    )({
      scope: urlScope,
      bind: urlBind,
      signal: urlAc.signal,
    });
    urlScope.tab = "logs";
    await sleep(10);
    assert.equal(histCalls.at(-1)?.mode, "push");
  } finally {
    urlAc.abort();
    globalThis.location = prevLoc;
    globalThis.history = prevHist;
    globalThis.addEventListener = prevAdd;
    globalThis.removeEventListener = prevRem;
    globalThis.dispatchEvent = prevDisp;
  }
});
