// @ts-check
import { op } from "../../src/op.js";

const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);
const ON_REFRESH = Symbol.for("layar.onRefresh");

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isPlain = (v) => {
  if (typeof v !== "object" || v === null) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

/** @param {unknown} v @returns {v is AsyncIterable<unknown>} */
const isAsyncIter = (v) => typeof v === "object" && v !== null && Symbol.asyncIterator in v;

/**
 * Race a promise against an `AbortSignal` so unabortable promises and streams honor `timeout` & preemption.
 * @template T
 * @param {Promise<T>} p
 * @param {AbortSignal} sig
 * @returns {Promise<T>}
 */
function raceAbort(p, sig) {
  if (sig.aborted) return Promise.reject(sig.reason);
  return new Promise((ok, bad) => {
    const onAb = () => bad(sig.reason);
    sig.addEventListener("abort", onAb, { once: true });
    p.then(
      (v) => {
        sig.removeEventListener("abort", onAb);
        ok(v);
      },
      (e) => {
        sig.removeEventListener("abort", onAb);
        bad(e);
      },
    );
  });
}

// Shared O(1) document visibilitychange dispatcher across all active relays
/** @type {Set<() => void>} */
const visListeners = new Set();
/** @type {EventTarget | null} */
let visDoc = null;
const onDocVis = () => {
  for (const fn of visListeners) fn();
};

/** @param {() => void} fn @param {AbortSignal} sig */
function watchVisibility(fn, sig) {
  const doc = globalThis.document;
  if (!doc?.addEventListener) return;
  if (visDoc !== doc) {
    visDoc?.removeEventListener("visibilitychange", onDocVis);
    doc.addEventListener("visibilitychange", onDocVis);
    visDoc = doc;
  }
  visListeners.add(fn);
  sig.addEventListener(
    "abort",
    () => {
      visListeners.delete(fn);
      if (visListeners.size === 0 && visDoc) {
        visDoc.removeEventListener("visibilitychange", onDocVis);
        visDoc = null;
      }
    },
    { once: true },
  );
}

// Global FIFO concurrency semaphore for `ar.limit(max)`
let poolMax = Number.POSITIVE_INFINITY;
let poolActive = 0;
/** @type {Set<() => void>} */
const poolQueue = new Set();

function drainPool() {
  while (poolActive < poolMax && poolQueue.size > 0) {
    const next = poolQueue.values().next().value;
    if (!next) break;
    poolQueue.delete(next);
    next();
  }
}

/** @param {number} [max] @returns {number} */
function arLimit(max) {
  if (max !== undefined) {
    if (typeof max !== "number" || !(max > 0)) {
      throw new TypeError("ar.limit(max): max must be a positive number");
    }
    poolMax = max;
    drainPool();
  }
  return poolMax;
}

/**
 * @template TRaw
 * @template {Record<string, any>} [TState=Record<string, any>]
 * @template {Record<string, any>} [TScope=Record<string, any>]
 * @template {import("./layar.d.ts").ViewPaneOptions} [TView=import("./layar.d.ts").ViewPaneOptions]
 * @param {import("./layar.d.ts").ArLoader<TRaw, TState, TScope, TView>} loader
 * @param {import("./layar.d.ts").ArOptions<TRaw, TState, TScope, TView>} [options]
 * @returns {import("./layar.d.ts").PaneHandler<TState, TScope, TView>}
 */
function arCore(loader, options = {}) {
  if (typeof loader !== "function") {
    throw new TypeError("ar(loader): loader must be a function");
  }
  const {
    every,
    timeout,
    debounce,
    backoff = 4,
    jitter = 0,
    immediate = true,
    background = false,
    reduce,
    onError,
  } = options;

  return (ctx) => {
    const paneSig = ctx.signal;
    if (paneSig.aborted) return;

    /** @type {ReturnType<typeof setTimeout> | null} */
    let timer = null;
    /** @type {AbortController | null} */
    let beatCtrl = null;
    /** @type {import("../../src/lmnop.d.ts").BindDispose | null} */
    let stop = null;
    let halted = false;
    let holdsSlot = false;
    /** @type {(() => void) | null} */
    let queuedRun = null;
    /** @type {(() => Promise<void>) | null} */
    let queuedAction = null;
    /** @type {Array<() => void>} */
    let waiters = [];
    let ticks = 0;
    let errCount = 0;
    let lastAt = 0;
    let inflight = false;
    /** @type {Promise<void>} */
    let lastBeatPromise = Promise.resolve();

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const flushWaiters = () => {
      const list = waiters;
      waiters = [];
      for (const r of list) r();
    };

    const releaseSlot = () => {
      if (!holdsSlot) return;
      holdsSlot = false;
      poolActive = Math.max(0, poolActive - 1);
      drainPool();
    };

    const clearAll = () => {
      clearTimer();
      if (queuedRun) {
        poolQueue.delete(queuedRun);
        queuedRun = null;
        queuedAction = null;
      }
      if (beatCtrl) {
        beatCtrl.abort();
        beatCtrl = null;
      }
      releaseSlot();
      flushWaiters();
    };

    /** @param {() => void} fn */
    const muteWrite = (fn) => {
      const run = () => op.untrack(fn);
      if (stop) stop.mute(run);
      else run();
    };

    /** @param {TRaw} raw @param {number} started */
    const commitReady = (raw, started) => {
      muteWrite(() => {
        if (reduce) reduce(ctx.state, raw, ctx);
        else if (isPlain(raw)) {
          for (const [k, v] of Object.entries(raw)) {
            if (!UNSAFE.has(k)) ctx.state[/** @type {keyof TState} */ (k)] = /** @type {any} */ (v);
          }
        }
        const now = Date.now();
        ticks += 1;
        errCount = 0;
        lastAt = now;
        const st = ctx.status;
        st.phase = "ready";
        st.errors = 0;
        st.error = null;
        st.tick = ticks;
        st.updatedAt = now;
        st.latencyMs = now - started;
      });
    };

    /** @returns {number | false} */
    const nextDelay = () => {
      if (halted) return false;
      const base = typeof every === "function" ? op.untrack(() => every(ctx)) : every;
      if (typeof base !== "number" || !(base > 0)) return false;
      const mult = errCount <= 0 ? 1 : Math.min(Math.max(1, backoff), 2 ** (errCount - 1));
      let wait = base * mult;
      if (jitter > 0) wait *= 1 + (Math.random() * 2 - 1) * Math.min(1, jitter);
      return Math.max(1, Math.round(wait));
    };

    /** @param {number | false} [override] */
    const scheduleNext = (override) => {
      if (paneSig.aborted || halted) return;
      if (!background && globalThis.document?.visibilityState === "hidden") return;
      const wait = override !== undefined ? override : nextDelay();
      if (typeof wait === "number" && wait > 0) {
        timer = setTimeout(() => {
          timer = null;
          void enqueuePool(startBeat);
        }, wait);
      }
    };

    const runBeat = () => {
      clearTimer();
      if (beatCtrl) beatCtrl.abort();
      const ctrl = new AbortController();
      beatCtrl = ctrl;

      const timeoutSig =
        typeof timeout === "number" && timeout > 0 ? AbortSignal.timeout(timeout) : null;
      const runSig = AbortSignal.any(
        timeoutSig ? [paneSig, ctrl.signal, timeoutSig] : [paneSig, ctrl.signal],
      );
      const started = Date.now();

      /** @type {import("./layar.d.ts").ArRunContext<TState, TScope, TView>} */
      const runCtx = Object.assign(Object.create(ctx), {
        signal: runSig,
        attempt: errCount + 1,
      });

      /** @type {Promise<TRaw | AsyncIterable<TRaw>>} */
      let pending;
      try {
        pending = Promise.resolve(loader(runCtx));
      } catch (e) {
        pending = Promise.reject(e);
      }

      // Close any AsyncIterable that resolves late after abort/timeout, and silence detached rejection
      pending.then(
        (out) => {
          if (runSig.aborted && isAsyncIter(out)) {
            void out[Symbol.asyncIterator]().return?.();
          }
        },
        () => {},
      );

      inflight = true;
      muteWrite(() => {
        if (ticks === 0) ctx.status.phase = "loading";
        ctx.status.inflight = true;
      });

      return raceAbort(pending, runSig)
        .then(async (out) => {
          if (runSig.aborted) return;
          if (isAsyncIter(out)) {
            const iter = out[Symbol.asyncIterator]();
            try {
              while (true) {
                const step = await raceAbort(iter.next(), runSig);
                if (step.done || runSig.aborted) break;
                commitReady(/** @type {TRaw} */ (step.value), started);
              }
            } finally {
              await iter.return?.();
            }
            if (runSig.aborted) return;
          } else {
            commitReady(/** @type {TRaw} */ (out), started);
          }
          inflight = false;
          muteWrite(() => {
            ctx.status.inflight = false;
          });
          scheduleNext();
        })
        .catch((err) => {
          if (paneSig.aborted || ctrl.signal.aborted) return;
          errCount += 1;
          inflight = false;
          muteWrite(() => {
            const st = ctx.status;
            st.phase = "error";
            st.inflight = false;
            st.errors = errCount;
            st.error = err;
            st.latencyMs = Date.now() - started;
          });

          /** @type {void | import("./layar.d.ts").ArErrorDirective} */
          let dir;
          try {
            dir = onError?.(err, runCtx);
          } catch (handlerErr) {
            queueMicrotask(() => {
              throw handlerErr;
            });
          } finally {
            if (dir === false) halted = true;
            else scheduleNext(typeof dir === "number" && dir > 0 ? dir : undefined);
          }
        })
        .finally(() => {
          if (beatCtrl === ctrl) {
            beatCtrl = null;
            releaseSlot();
          }
        });
    };

    /** @param {() => Promise<void>} action */
    const enqueuePool = (action) => {
      if (paneSig.aborted) return Promise.resolve();
      if (holdsSlot || poolActive < poolMax) {
        if (queuedRun) {
          poolQueue.delete(queuedRun);
          queuedRun = null;
          queuedAction = null;
        }
        if (!holdsSlot) {
          holdsSlot = true;
          poolActive += 1;
        }
        const p = action();
        void p.finally(flushWaiters);
        return p;
      }
      queuedAction = action;
      if (!queuedRun) {
        queuedRun = () => {
          queuedRun = null;
          if (paneSig.aborted) {
            queuedAction = null;
            flushWaiters();
            return;
          }
          holdsSlot = true;
          poolActive += 1;
          const act = queuedAction;
          queuedAction = null;
          const p = act ? act() : Promise.resolve();
          void p.finally(flushWaiters);
        };
        poolQueue.add(queuedRun);
      }
      return new Promise((r) => {
        waiters.push(() => r(undefined));
      });
    };

    const startBeat = () => {
      if (!stop) {
        stop = ctx.bind(
          () => {
            halted = false;
            lastBeatPromise = runBeat();
          },
          {
            debounce,
            schedule: (evaluate) => {
              halted = false;
              void enqueuePool(() => {
                evaluate();
                return lastBeatPromise;
              });
            },
          },
        );
        return lastBeatPromise;
      }
      halted = false;
      return runBeat();
    };

    const hook = /** @type {{ [ON_REFRESH]?: (fn: () => Promise<void>) => void }} */ (
      /** @type {unknown} */ (ctx)
    );
    hook[ON_REFRESH]?.(() => enqueuePool(startBeat));

    if (!background) {
      watchVisibility(() => {
        if (globalThis.document?.visibilityState === "hidden") {
          clearTimer();
        } else if (stop && !halted && !inflight) {
          const wait = nextDelay();
          if (wait !== false && Date.now() - lastAt >= wait) void enqueuePool(startBeat);
          else scheduleNext();
        }
      }, paneSig);
    }

    paneSig.addEventListener("abort", clearAll, { once: true });

    if (immediate) {
      void enqueuePool(startBeat);
    }
  };
}

/**
 * @template {Record<string, string | number | boolean>} [TDefaults=Record<string, never>]
 * @param {string} [pattern]
 * @param {TDefaults} [defaults]
 * @param {import("./layar.d.ts").ArUrlOptions} [options]
 * @returns {import("./layar.d.ts").ScopeHandler<import("./layar.d.ts").ArUrlScope<TDefaults>>}
 */
function arUrl(pattern, defaults = /** @type {TDefaults} */ ({}), options = {}) {
  const pat =
    pattern && globalThis.URLPattern ? new globalThis.URLPattern({ pathname: pattern }) : null;
  const pathKeys = new Set(
    pattern ? [...pattern.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]) : [],
  );
  const mode = options.history ?? "replace";
  const passthrough = options.passthrough ?? false;

  /** @param {string} raw @param {unknown} sample */
  const coerce = (raw, sample) => {
    if (typeof sample === "number") {
      if (raw.trim() === "") return sample;
      const n = Number(raw);
      return Number.isFinite(n) ? n : sample;
    }
    return typeof sample === "boolean" ? raw === "true" || raw === "1" : raw;
  };

  return ({ scope, bind, signal }) => {
    const rec = /** @type {Record<string, any>} */ (scope);
    const loc = globalThis.location;

    /** @param {string} href @param {boolean} resetDefaults */
    const pull = (href, resetDefaults) => {
      const u = new URL(href, "http://localhost");
      for (const [k, v] of Object.entries(defaults)) {
        if (!UNSAFE.has(k) && (resetDefaults || !(k in rec))) rec[k] = v;
      }
      const groups = pat?.exec(u)?.pathname?.groups;
      if (groups) {
        for (const [k, v] of Object.entries(groups)) {
          if (v !== undefined && !UNSAFE.has(k)) rec[k] = coerce(v, defaults[k]);
        }
      }
      for (const [k, v] of u.searchParams.entries()) {
        if (!UNSAFE.has(k) && (passthrough || Object.hasOwn(defaults, k))) {
          rec[k] = coerce(v, defaults[k]);
        }
      }
    };

    pull(options.url ? String(options.url) : (loc?.href ?? "http://localhost/"), false);
    if (!loc || !globalThis.history) return;

    /** @type {import("../../src/lmnop.d.ts").BindDispose | null} */
    let stopUrl = null;
    globalThis.addEventListener(
      "popstate",
      () => {
        const sync = () => pull(loc.href, true);
        if (stopUrl) stopUrl.mute(sync);
        else sync();
      },
      { signal },
    );

    let first = true;
    stopUrl = bind(() => {
      const u = new URL(loc.href);
      for (const k of Object.keys(defaults)) {
        if (pathKeys.has(k)) continue;
        const val = rec[k];
        if (val === undefined || val === defaults[k]) u.searchParams.delete(k);
        else u.searchParams.set(k, String(val));
      }
      if (first) {
        first = false;
        return;
      }
      const next = `${u.pathname}${u.search}${u.hash}`;
      if (next !== `${loc.pathname}${loc.search}${loc.hash}`) {
        if (mode === "push") globalThis.history.pushState(null, "", next);
        else globalThis.history.replaceState(null, "", next);
      }
    });
  };
}

export const ar = /** @type {import("./layar.d.ts").ArNamespace} */ (
  Object.assign(arCore, { url: arUrl, limit: arLimit })
);
