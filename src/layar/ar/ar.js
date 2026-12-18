// @ts-check
import { op } from "../../op/op.js";

const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);
const ON_REFRESH = Symbol.for("layar.onRefresh");
const ON_WAKE = Symbol.for("layar.wake");
const ON_INSPECT = Symbol.for("lmnop.inspect");
const PRESSURE_TAG = Symbol.for("lmnop.pressure");
const pressureScale = () => {
  const p = /** @type {Record<symbol, number>} */ (/** @type {unknown} */ (globalThis))[
    PRESSURE_TAG
  ];
  return p >= 2 ? (p >= 3 ? 4 : 2) : 1;
};

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const isPlain = (v) => {
  if (typeof v !== "object" || v === null) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

/** @param {unknown} v @returns {v is AsyncIterable<unknown>} */
const isAsyncIter = (v) => typeof v === "object" && v !== null && Symbol.asyncIterator in v;

/** @param {unknown} v @returns {v is PromiseLike<unknown>} */
const isThenable = (v) =>
  (typeof v === "object" || typeof v === "function") &&
  v !== null &&
  typeof (/** @type {{ then?: unknown }} */ (v).then) === "function";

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

// Shared O(1) document visibilitychange dispatcher across all active jobs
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

/** @returns {import("../layar.d.ts").ArPoolSnapshot} */
function arInspect() {
  return { limit: poolMax, active: poolActive, queued: poolQueue.size };
}

/**
 * @template TRaw
 * @template {Record<string, any>} [TState=Record<string, any>]
 * @template {Record<string, any>} [TScope=Record<string, any>]
 * @template {import("../layar.d.ts").PanePlacement} [TView=import("../layar.d.ts").PanePlacement]
 * @param {import("../layar.d.ts").JobFn<TRaw, TState, TScope, TView>} job
 * @param {import("../layar.d.ts").JobOptions<TRaw, TState, TScope, TView>} [options]
 * @returns {import("../layar.d.ts").PaneTask<TState, TScope, TView>}
 */
function arCore(job, options = {}) {
  if (typeof job !== "function") {
    throw new TypeError("ar(job): job must be a function");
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

  if (
    (every !== undefined &&
      every !== false &&
      typeof every !== "function" &&
      !(Number.isFinite(every) && every > 0)) ||
    (timeout !== undefined && !(Number.isFinite(timeout) && timeout > 0)) ||
    (debounce !== undefined && !(Number.isFinite(debounce) && debounce >= 0)) ||
    !(Number.isFinite(jitter) && jitter >= 0 && jitter <= 1)
  ) {
    throw new RangeError(
      "ar(job, options): expected finite every/timeout > 0, debounce >= 0, and 0 <= jitter <= 1",
    );
  }

  return (ctx) => {
    const paneSig = ctx.signal;
    if (paneSig.aborted) return;

    /** @type {ReturnType<typeof setTimeout> | null} */
    let timer = null;
    /** @type {AbortController | null} */
    let beatCtrl = null;
    /** @type {import("../../lmnop.d.ts").BindDispose | null} */
    let stop = null;
    let halted = false;
    let holdsSlot = false;
    /** @type {(() => void) | null} */
    let queuedRun = null;
    /** @type {(() => Promise<void>) | null} */
    let queuedAction = null;
    /** @type {Array<() => void>} */
    let waiters = [];
    /** @type {import("../layar.d.ts").ArPhase} */
    let phase = "idle";
    let ticks = 0;
    let errCount = 0;
    let lastAt = 0;
    let inflight = false;
    let paneVisible = true;
    let hibernated = false;
    /** @type {Promise<void>} */
    let lastBeatPromise = Promise.resolve();

    const isHidden = () =>
      !background && (globalThis.document?.visibilityState === "hidden" || !paneVisible);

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

    /** @param {TRaw} raw */
    const commitReady = (raw) => {
      muteWrite(() => {
        if (reduce) reduce(ctx.state, raw, ctx);
        else if (isPlain(raw)) {
          for (const [k, v] of Object.entries(raw)) {
            if (!UNSAFE.has(k)) ctx.state[/** @type {keyof TState} */ (k)] = /** @type {any} */ (v);
          }
        }
        ticks += 1;
        errCount = 0;
        lastAt = Date.now();
        phase = "ready";
        const st = ctx.status;
        st.phase = "ready";
        st.retries = 0;
        st.error = null;
        st.tick = ticks;
      });
    };

    /** @returns {number | false} */
    const nextDelay = () => {
      if (halted) return false;
      const base = typeof every === "function" ? op.untrack(() => every(ctx)) : every;
      if (typeof base !== "number" || !(base > 0)) return false;
      const mult = errCount <= 0 ? 1 : Math.min(Math.max(1, backoff), 2 ** (errCount - 1));
      let wait = base * mult * pressureScale();
      if (jitter > 0) wait *= 1 + (Math.random() * 2 - 1) * Math.min(1, jitter);
      return Math.max(1, Math.round(wait));
    };

    /** @param {number | false} [override] */
    const scheduleNext = (override) => {
      if (paneSig.aborted || halted) return;
      if (isHidden()) {
        hibernated = true;
        return;
      }
      hibernated = false;
      const wait = override !== undefined ? override : nextDelay();
      if (typeof wait === "number" && wait > 0) {
        timer = setTimeout(() => {
          timer = null;
          void enqueuePool(startBeat);
        }, wait);
      }
    };

    /**
     * @param {unknown} err
     * @param {import("../layar.d.ts").JobContext<TState, TScope, TView>} runCtx
     */
    const handleFailure = (err, runCtx) => {
      errCount += 1;
      inflight = false;
      phase = "error";
      muteWrite(() => {
        const st = ctx.status;
        st.phase = "error";
        st.busy = false;
        st.retries = errCount;
        st.error = err;
      });

      /** @type {void | import("../layar.d.ts").JobErrorDirective} */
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

      /** @type {import("../layar.d.ts").JobContext<TState, TScope, TView>} */
      const runCtx = Object.assign(Object.create(ctx), {
        signal: runSig,
        attempt: errCount + 1,
      });

      /** @type {TRaw | Promise<TRaw> | AsyncIterable<TRaw>} */
      let rawOut;
      try {
        rawOut = job(runCtx);
      } catch (err) {
        if (!paneSig.aborted && !ctrl.signal.aborted) handleFailure(err, runCtx);
        if (beatCtrl === ctrl) {
          beatCtrl = null;
          releaseSlot();
        }
        return Promise.resolve();
      }

      // Synchronous fast-path: skip raceAbort & extra Promise allocation for non-async returns
      if (!isThenable(rawOut) && !isAsyncIter(rawOut)) {
        try {
          if (!runSig.aborted) {
            commitReady(/** @type {TRaw} */ (rawOut));
            muteWrite(() => {
              ctx.status.busy = false;
            });
            scheduleNext();
          }
        } catch (err) {
          if (!paneSig.aborted && !ctrl.signal.aborted) handleFailure(err, runCtx);
        } finally {
          if (beatCtrl === ctrl) {
            beatCtrl = null;
            releaseSlot();
          }
        }
        return Promise.resolve();
      }

      const pending = Promise.resolve(rawOut);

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
        if (ticks === 0) {
          phase = "loading";
          ctx.status.phase = "loading";
        }
        ctx.status.busy = true;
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
                commitReady(/** @type {TRaw} */ (step.value));
              }
            } finally {
              await iter.return?.();
            }
            if (runSig.aborted) return;
          } else {
            commitReady(/** @type {TRaw} */ (out));
          }
          inflight = false;
          muteWrite(() => {
            ctx.status.busy = false;
          });
          scheduleNext();
        })
        .catch((err) => {
          if (paneSig.aborted || ctrl.signal.aborted) return;
          handleFailure(err, runCtx);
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
          holdsSlot = true;
          poolActive += 1;
          const act = /** @type {() => Promise<void>} */ (queuedAction);
          queuedAction = null;
          void act().finally(flushWaiters);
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

    const onAttentionChange = () => {
      if (isHidden()) {
        hibernated = true;
        clearTimer();
      } else {
        hibernated = false;
        if (stop && !halted && !inflight) {
          const wait = nextDelay();
          if (wait !== false && Date.now() - lastAt >= wait) void enqueuePool(startBeat);
          else scheduleNext();
        }
      }
    };

    const hooks = /** @type {{
     *   [ON_REFRESH]?: (fn: () => Promise<void>) => void,
     *   [ON_WAKE]?: (fn: (visible: boolean) => void) => void,
     *   [ON_INSPECT]?: (name: string, fn: () => unknown) => void,
     * }} */ (/** @type {unknown} */ (ctx));

    hooks[ON_REFRESH]?.(() => enqueuePool(startBeat));
    hooks[ON_INSPECT]?.("ar", () => ({
      phase,
      busy: inflight,
      tick: ticks,
      retries: errCount,
      hibernated,
      queued: queuedRun !== null,
    }));

    if (!background) {
      watchVisibility(onAttentionChange, paneSig);
      hooks[ON_WAKE]?.((vis) => {
        paneVisible = vis;
        onAttentionChange();
      });
    }

    paneSig.addEventListener("abort", clearAll, { once: true });

    if (immediate) {
      void enqueuePool(startBeat);
    }
  };
}

export const ar = /** @type {import("../layar.d.ts").ArNamespace} */ (
  Object.assign(arCore, { limit: arLimit, inspect: arInspect })
);
