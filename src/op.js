// @ts-check

const STATE_RAW = Symbol("op.state");
const MAX_FLUSH_PASSES = 100;
const PROTO_HUB = new EventTarget();

/**
 * @typedef {{
 *   hub: EventTarget | null,
 *   data: Record<string, any>,
 *   subs: Map<string, Set<() => void>>,
 *   emitDomChange: boolean,
 * }} StateCore
 */

/** @type {Map<string, AbortController>} */
const activeOpLanes = new Map();

/** @type {Set<AbortController>} */
const activeScopes = new Set();

/** @type {WeakMap<AbortSignal, Set<() => void>>} */
const signalCleanups = new WeakMap();

/** @type {Set<() => void>} */
let microQueue = new Set();
/** @type {Set<() => void>} */
let drainQueue = new Set();
let microScheduled = false;

/** @type {((core: StateCore, key: string, sig: AbortSignal | undefined) => void) | null} */
let activeCollector = null;

/**
 * Coalesce reactive evaluations into a single native microtask flush.
 * @param {() => void} job
 */
function enqueueJob(job) {
  microQueue.add(job);
  if (!microScheduled) {
    microScheduled = true;
    queueMicrotask(flushJobs);
  }
}

function flushJobs() {
  microScheduled = false;
  let passes = 0;
  /** @type {unknown} */
  let firstErr;
  let hasErr = false;

  while (microQueue.size > 0) {
    passes += 1;
    if (passes > MAX_FLUSH_PASSES) {
      microQueue.clear();
      drainQueue.clear();
      throw new RangeError("op: reactive cycle detected");
    }
    const pending = microQueue;
    microQueue = drainQueue;
    drainQueue = pending;
    try {
      for (const job of pending) {
        try {
          job();
        } catch (err) {
          if (!hasErr) {
            hasErr = true;
            firstErr = err;
          }
        }
      }
    } finally {
      pending.clear();
    }
  }

  if (hasErr) throw firstErr;
}

/**
 * Swallow standard `AbortError` rejections on detached `track(...)` promises.
 * @param {unknown} err
 */
function ignoreAbortError(err) {
  if (/** @type {{ name?: unknown } | null} */ (err)?.name === "AbortError") return;
  throw err;
}

/**
 * Register a cleanup against an AbortSignal using at most one native `{ once: true }` listener per signal.
 * @param {AbortSignal} signal
 * @param {() => void} cleanup
 */
function onSignalAbort(signal, cleanup) {
  let set = signalCleanups.get(signal);
  if (!set) {
    set = new Set();
    signalCleanups.set(signal, set);
    const bucket = set;
    signal.addEventListener(
      "abort",
      () => {
        for (const fn of bucket) fn();
        bucket.clear();
      },
      { once: true },
    );
  }
  set.add(cleanup);
}

/**
 * Detach a cleanup from an AbortSignal bucket so long-lived signals never accumulate dead closures.
 * @param {AbortSignal} signal
 * @param {() => void} cleanup
 */
function offSignalAbort(signal, cleanup) {
  signalCleanups.get(signal)?.delete(cleanup);
}

/**
 * Lazily allocate a dedicated `EventTarget` for `core` only when DOM event APIs are used.
 * @param {StateCore} core
 * @returns {EventTarget}
 */
function ensureHub(core) {
  if (!core.hub) core.hub = new EventTarget();
  return core.hub;
}

/**
 * Notify reactive subscribers and optional `EventTarget` `"change"` listeners for `key`.
 * @param {StateCore} core
 * @param {string} key
 */
function notifyKey(core, key) {
  const keySubs = core.subs.get(key);
  if (keySubs) {
    for (const fn of keySubs) fn();
  }
  if (core.emitDomChange && core.hub) {
    core.hub.dispatchEvent(new Event(`change:${key}`));
    core.hub.dispatchEvent(new Event("change"));
  }
}

/**
 * Execute `fn` with dependency tracking paused so state reads/writes do not subscribe the active effect.
 * @template TResult
 * @param {() => TResult} fn
 * @returns {TResult}
 */
function untrack(fn) {
  const prev = activeCollector;
  activeCollector = null;
  try {
    return fn();
  } finally {
    activeCollector = prev;
  }
}

/**
 * Create a pull-memoized reactive derived signal `() => TVal` (with `.dispose()`) that evaluates
 * lazily on read, caches via `Object.is`, and propagates downstream invalidations without glitches.
 * @template TVal
 * @param {() => TVal} getter
 * @param {import("./op.d.ts").OpSignalOptions | undefined} [options]
 * @param {AbortSignal | undefined} [scopeSignal]
 * @returns {import("./op.d.ts").ComputedSignal<TVal>}
 */
function createComputed(getter, options, scopeSignal) {
  if (typeof getter !== "function") {
    throw new TypeError("op.computed(getter): getter must be a function");
  }
  const optSignal = options?.signal;
  const ownSignal =
    scopeSignal && optSignal
      ? AbortSignal.any([scopeSignal, optSignal])
      : (optSignal ?? scopeSignal);

  /** @type {StateCore} */
  const outCore = {
    hub: null,
    data: Object.create(null),
    subs: new Map(),
    emitDomChange: false,
  };

  let dirty = true;
  let disposed = false;
  let computing = false;
  /** @type {TVal} */
  let cachedVal;
  let hasCached = false;
  /** @type {Map<Set<() => void>, { core: StateCore, key: string }>} */
  const upBuckets = new Map();
  /** @type {Set<AbortSignal>} */
  const watchedSignals = new Set();

  const clearUpstream = () => {
    for (const [bucket, entry] of upBuckets) {
      bucket.delete(onUpstreamDirty);
      if (bucket.size === 0) entry.core.subs.delete(entry.key);
    }
    upBuckets.clear();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearUpstream();
    outCore.subs.clear();
    for (const sig of watchedSignals) offSignalAbort(sig, dispose);
    watchedSignals.clear();
  };

  /** @param {AbortSignal} sig */
  const watchSignal = (sig) => {
    if (watchedSignals.has(sig)) return;
    if (sig.aborted) {
      dispose();
      return;
    }
    watchedSignals.add(sig);
    onSignalAbort(sig, dispose);
  };

  if (ownSignal) watchSignal(ownSignal);

  const onUpstreamDirty = () => {
    if (disposed || dirty) return;
    dirty = true;
    notifyKey(outCore, "value");
  };

  /**
   * @param {StateCore} core
   * @param {string} key
   * @param {AbortSignal | undefined} sig
   */
  const collectUpstream = (core, key, sig) => {
    if (sig) watchSignal(sig);
    if (disposed) return;
    let keySubs = core.subs.get(key);
    if (!keySubs) {
      keySubs = new Set();
      core.subs.set(key, keySubs);
    }
    if (!upBuckets.has(keySubs)) {
      keySubs.add(onUpstreamDirty);
      upBuckets.set(keySubs, { core, key });
    }
  };

  const read = () => {
    if (computing) {
      throw new RangeError("op.computed: circular computed dependency detected");
    }
    if (activeCollector && !disposed) {
      activeCollector(outCore, "value", ownSignal);
    }
    if (!dirty && hasCached) return cachedVal;
    if (disposed) return hasCached ? cachedVal : getter();

    clearUpstream();
    const prev = activeCollector;
    activeCollector = collectUpstream;
    computing = true;
    try {
      const next = getter();
      if (!hasCached || !Object.is(cachedVal, next)) {
        cachedVal = next;
        hasCached = true;
      }
      dirty = false;
      return cachedVal;
    } finally {
      computing = false;
      activeCollector = prev;
    }
  };

  return Object.assign(read, { dispose });
}

/**
 * Track `op.state()` properties read inside `getter`, re-tracking dynamically on every run,
 * skipping unchanged derived outputs via `Object.is`, and coalescing updates via `queueMicrotask`.
 * @param {() => any} getter
 * @param {((val: any) => void) | import("./op.d.ts").OpBindOptions | undefined} [applyOrOpts]
 * @param {import("./op.d.ts").OpBindOptions | undefined} [maybeOpts]
 * @param {AbortSignal | undefined} [scopeSignal]
 * @returns {import("./op.d.ts").BindDispose}
 */
function bindReactive(getter, applyOrOpts, maybeOpts, scopeSignal) {
  const applyFn = typeof applyOrOpts === "function" ? applyOrOpts : undefined;
  const opts = typeof applyOrOpts === "function" ? maybeOpts : applyOrOpts;
  const optSignal = opts?.signal;
  const debounceMs = typeof opts?.debounce === "number" && opts.debounce > 0 ? opts.debounce : 0;
  const customSchedule = typeof opts?.schedule === "function" ? opts.schedule : undefined;
  const ownSignal =
    scopeSignal && optSignal
      ? AbortSignal.any([scopeSignal, optSignal])
      : (optSignal ?? scopeSignal);

  if (ownSignal?.aborted) {
    return /** @type {import("./op.d.ts").BindDispose} */ (
      Object.assign(() => {}, {
        mute: (/** @type {() => any} */ fn) => fn(),
      })
    );
  }

  let disposed = false;
  let running = false;
  let muted = false;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let debounceTimer = null;
  /** @type {Map<Set<() => void>, { core: StateCore, key: string }>} */
  const buckets = new Map();
  /** @type {Set<AbortSignal>} */
  const watchedSignals = new Set();
  let hasVal = false;
  /** @type {unknown} */
  let lastVal;

  const clearBuckets = () => {
    for (const [bucket, entry] of buckets) {
      bucket.delete(schedule);
      if (bucket.size === 0) entry.core.subs.delete(entry.key);
    }
    buckets.clear();
  };

  /** @type {import("./op.d.ts").BindDispose} */
  const dispose = /** @type {any} */ (
    Object.assign(
      () => {
        if (disposed) return;
        disposed = true;
        if (debounceTimer !== null) {
          clearTimeout(debounceTimer);
          debounceTimer = null;
        }
        clearBuckets();
        for (const sig of watchedSignals) offSignalAbort(sig, dispose);
        watchedSignals.clear();
      },
      {
        /** @template R @param {() => R} fn @returns {R} */
        mute(fn) {
          const prev = muted;
          muted = true;
          try {
            return fn();
          } finally {
            muted = prev;
          }
        },
      },
    )
  );

  /** @param {AbortSignal} sig */
  const watchSignal = (sig) => {
    if (watchedSignals.has(sig)) return;
    if (sig.aborted) {
      dispose();
      return;
    }
    watchedSignals.add(sig);
    onSignalAbort(sig, dispose);
  };

  if (ownSignal) watchSignal(ownSignal);

  const evaluate = () => {
    if (disposed) return;
    clearBuckets();

    const prev = activeCollector;
    activeCollector = collect;
    running = true;

    /** @type {unknown} */
    let nextVal;
    try {
      nextVal = getter();
    } finally {
      running = false;
      activeCollector = prev;
    }

    if (!disposed && applyFn) {
      if (!hasVal || !Object.is(lastVal, nextVal)) {
        hasVal = true;
        lastVal = nextVal;
        applyFn(nextVal);
      }
    }
  };

  const trigger = customSchedule ? () => customSchedule(evaluate) : evaluate;

  const schedule = () => {
    if (disposed || running || muted) return;
    if (debounceMs > 0) {
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        if (!disposed) enqueueJob(trigger);
      }, debounceMs);
      return;
    }
    enqueueJob(trigger);
  };

  /**
   * @param {StateCore} core
   * @param {string} key
   * @param {AbortSignal | undefined} sig
   */
  const collect = (core, key, sig) => {
    if (sig) watchSignal(sig);
    if (disposed) return;
    let keySubs = core.subs.get(key);
    if (!keySubs) {
      keySubs = new Set();
      core.subs.set(key, keySubs);
    }
    if (!buckets.has(keySubs)) {
      keySubs.add(schedule);
      buckets.set(keySubs, { core, key });
    }
  };

  evaluate();
  return dispose;
}

/**
 * Wrap an initial state object (or parent `state` proxy) in an `EventTarget`-compatible reactive proxy
 * (`state instanceof EventTarget === true`) with lazy `EventTarget` allocation and optional `signal`.
 * @template {Record<string, any>} T
 * @param {T} init
 * @param {AbortSignal | undefined} [signal]
 * @returns {import("./op.d.ts").Stateful<T>}
 */
function createState(init, signal) {
  const existing = /** @type {StateCore | undefined} */ (/** @type {any} */ (init)?.[STATE_RAW]);
  /** @type {StateCore} */
  const core = existing ?? {
    hub: null,
    data: Object.assign(Object.create(null), init),
    subs: new Map(),
    emitDomChange: false,
  };

  const { data } = core;

  return /** @type {any} */ (
    new Proxy(PROTO_HUB, {
      get(_target, prop) {
        if (prop === STATE_RAW) return core;

        if (prop === "addEventListener") {
          return (
            /** @type {string} */ type,
            /** @type {Parameters<EventTarget["addEventListener"]>[1]} */ listener,
            /** @type {Parameters<EventTarget["addEventListener"]>[2]} */ opts,
          ) => {
            const hub = ensureHub(core);
            if (type === "change" || type.startsWith("change:")) {
              core.emitDomChange = true;
            }
            const merged =
              typeof opts === "boolean"
                ? signal
                  ? { capture: opts, signal }
                  : opts
                : signal
                  ? { ...opts, signal: opts?.signal ?? signal }
                  : opts;
            hub.addEventListener(type, listener, merged);
          };
        }
        if (prop === "removeEventListener") {
          return (
            /** @type {string} */ type,
            /** @type {Parameters<EventTarget["removeEventListener"]>[1]} */ listener,
            /** @type {Parameters<EventTarget["removeEventListener"]>[2]} */ opts,
          ) => {
            core.hub?.removeEventListener(type, listener, opts);
          };
        }
        if (prop === "dispatchEvent") {
          return (/** @type {Event} */ ev) => ensureHub(core).dispatchEvent(ev);
        }

        if (typeof prop === "string" && activeCollector) {
          activeCollector(core, prop, signal);
        }
        return data[/** @type {string} */ (prop)];
      },

      set(_target, prop, next) {
        const key = String(prop);
        if (!Object.is(data[key], next)) {
          data[key] = next;
          notifyKey(core, key);
        }
        return true;
      },

      deleteProperty(_target, prop) {
        const key = String(prop);
        if (key in data) {
          delete data[key];
          notifyKey(core, key);
        }
        return true;
      },

      has(_target, prop) {
        return prop in data || prop in PROTO_HUB;
      },

      ownKeys() {
        return Reflect.ownKeys(data);
      },

      getOwnPropertyDescriptor(_target, prop) {
        return prop in data
          ? {
              configurable: true,
              enumerable: true,
              writable: true,
              value: data[/** @type {string} */ (prop)],
            }
          : undefined;
      },
    })
  );
}

/**
 * Abort the controller currently registered in `laneKey` using native `AbortError` semantics.
 * @param {string} laneKey
 */
function abortLane(laneKey) {
  const ctrl = activeOpLanes.get(laneKey);
  if (!ctrl) return;
  activeOpLanes.delete(laneKey);
  activeScopes.delete(ctrl);
  if (!ctrl.signal.aborted) ctrl.abort();
}

/**
 * Scoped async/reactive coordinator owning keyed concurrency lanes, isolated unkeyed scopes,
 * `AbortSignal.any` lifetimes, `EventTarget`-backed `state`, and `{ signal, abort, track, bind, computed }`.
 * @type {import("./op.d.ts").OpFn}
 */
export const op = /** @type {any} */ (
  Object.assign(
    async function runOp(
      /** @type {import("./op.d.ts").OpOptions<any> | import("./op.d.ts").OpTask<any, any> | undefined} */ optsOrFn,
      /** @type {import("./op.d.ts").OpTask<any, any> | undefined} */ maybeFn,
    ) {
      if (optsOrFn === undefined) {
        const controllers = [...activeScopes];
        activeOpLanes.clear();
        activeScopes.clear();
        for (const ctrl of controllers) {
          if (!ctrl.signal.aborted) ctrl.abort();
        }
        return undefined;
      }

      const hasOpts = typeof optsOrFn === "object" && optsOrFn !== null;
      /** @type {import("./op.d.ts").OpOptions<any>} */
      const opts = hasOpts ? optsOrFn : {};
      const fn = hasOpts ? maybeFn : optsOrFn;

      const laneKey = typeof opts.key === "string" && opts.key.length > 0 ? opts.key : null;
      const autoAbort = laneKey !== null && (opts.abort !== false || typeof fn !== "function");

      if (autoAbort && laneKey !== null) {
        abortLane(laneKey);
      }

      if (typeof fn !== "function" || opts.signal?.aborted) {
        return undefined;
      }

      const controller = new AbortController();
      const hasTimeout = typeof opts.timeout === "number" && opts.timeout >= 0;
      const signal =
        opts.signal || hasTimeout
          ? AbortSignal.any([
              controller.signal,
              ...(opts.signal ? [opts.signal] : []),
              ...(hasTimeout ? [AbortSignal.timeout(/** @type {number} */ (opts.timeout))] : []),
            ])
          : controller.signal;

      activeScopes.add(controller);
      if (autoAbort && laneKey !== null) {
        activeOpLanes.set(laneKey, controller);
      }
      onSignalAbort(signal, () => {
        activeScopes.delete(controller);
        if (laneKey !== null && activeOpLanes.get(laneKey) === controller) {
          activeOpLanes.delete(laneKey);
        }
      });

      const abort = (/** @type {unknown} */ reason) => {
        if (!controller.signal.aborted) controller.abort(reason);
      };

      /** @type {import("./op.d.ts").Stateful<any> | undefined} */
      let scopedState = opts.state ? createState(opts.state, signal) : undefined;

      /** @type {Promise<unknown>[]} */
      const trackedPromises = [];
      let settled = false;

      /** @type {(promise: PromiseLike<unknown>) => void} */
      const track = (promise) => {
        const p = Promise.resolve(promise);
        if (!settled && !signal.aborted) {
          trackedPromises.push(p);
        } else {
          p.catch(ignoreAbortError);
        }
      };

      /** @type {import("./op.d.ts").BindFn} */
      const scopedBind = /** @type {any} */ (
        (
          /** @type {() => any} */ g,
          /** @type {any} */ a,
          /** @type {import("./op.d.ts").OpBindOptions | undefined} */ o,
        ) => bindReactive(g, a, o, signal)
      );

      /**
       * @template TVal
       * @param {() => TVal} g
       * @param {import("./op.d.ts").OpSignalOptions} [o]
       */
      const scopedComputed = (g, o) => createComputed(g, o, signal);

      /** @type {unknown} */
      let rawOut;
      try {
        rawOut = fn({
          signal,
          abort,
          track,
          bind: scopedBind,
          computed: scopedComputed,
          get state() {
            if (!scopedState) {
              scopedState = createState({}, signal);
            }
            return scopedState;
          },
        });
      } catch (err) {
        settled = true;
        activeScopes.delete(controller);
        if (signal.aborted) return undefined;
        throw err;
      }

      const isThenable = Boolean(
        rawOut && typeof (/** @type {{ then?: unknown }} */ (rawOut).then) === "function",
      );

      if (!isThenable && trackedPromises.length === 0) {
        settled = true;
        return signal.aborted ? undefined : rawOut;
      }

      if (signal.aborted) {
        settled = true;
        if (isThenable) Promise.resolve(rawOut).catch(ignoreAbortError);
        for (const p of trackedPromises) p.catch(ignoreAbortError);
        return undefined;
      }

      /** @type {(() => void) | undefined} */
      let onAbortWake;
      const abortWake = new Promise((resolve) => {
        onAbortWake = () => resolve({ aborted: true, val: undefined });
        signal.addEventListener("abort", onAbortWake, { once: true });
      });

      try {
        const task =
          trackedPromises.length === 0
            ? Promise.resolve(rawOut)
            : Promise.all([Promise.resolve(rawOut), ...trackedPromises]).then(([val]) => val);

        const work = task.then(
          (val) => ({ aborted: signal.aborted, val }),
          (err) => {
            if (signal.aborted) {
              return { aborted: true, val: undefined };
            }
            throw err;
          },
        );

        const outcome = /** @type {{ aborted: boolean, val: any }} */ (
          await Promise.race([work, abortWake])
        );
        return outcome.aborted || signal.aborted ? undefined : outcome.val;
      } finally {
        settled = true;
        activeScopes.delete(controller);
        if (onAbortWake) signal.removeEventListener("abort", onAbortWake);
      }
    },
    {
      /**
       * Create a standalone reactive `Stateful<T>` proxy with optional `AbortSignal` cleanup.
       * @template {Record<string, any>} [T=Record<string, any>]
       * @param {T} [init]
       * @param {import("./op.d.ts").OpSignalOptions} [options]
       */
      state(init = /** @type {T} */ ({}), options) {
        return createState(init, options?.signal);
      },
      /** Standalone auto-tracked reactive binding returning a manual `dispose()` callback. */
      bind: /** @type {import("./op.d.ts").BindFn} */ (
        (
          /** @type {() => any} */ g,
          /** @type {any} */ a,
          /** @type {import("./op.d.ts").OpBindOptions | undefined} */ o,
        ) => bindReactive(g, a, o)
      ),
      /**
       * Create a pull-memoized reactive derived signal `() => TVal` with optional `AbortSignal` cleanup.
       * @template TVal
       * @param {() => TVal} getter
       * @param {import("./op.d.ts").OpSignalOptions} [options]
       */
      computed(getter, options) {
        return createComputed(getter, options);
      },
      untrack,
    },
  )
);
