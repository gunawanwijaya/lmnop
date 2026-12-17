// @ts-check
import { offSignalAbort, onSignalAbort } from "./_shared.js";

const STATE_RAW = Symbol("op.state");
const MAX_FLUSH_PASSES = 100;
const PROTO_HUB = new EventTarget();

/**
 * @param {StateCore} core
 * @param {string} key
 * @param {Map<Set<() => void>, { core: StateCore, key: string }>} buckets
 * @param {() => void} listener
 */
function attachSubBucket(core, key, buckets, listener) {
  let keySubs = core.subs.get(key);
  if (!keySubs) {
    keySubs = new Set();
    core.subs.set(key, keySubs);
  }
  if (!buckets.has(keySubs)) {
    keySubs.add(listener);
    buckets.set(keySubs, { core, key });
  }
}

/**
 * @typedef {{
 *   hub: EventTarget | null,
 *   data: Record<string, any>,
 *   subs: Map<string, Set<() => void>>,
 *   emitDomChange: boolean,
 * }} StateCore
 */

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
export function untrack(fn) {
  const prev = activeCollector;
  activeCollector = null;
  try {
    return fn();
  } finally {
    activeCollector = prev;
  }
}

/**
 * Execute `fn` with tracking paused (microtask batching already coalesces synchronous state mutations).
 * @template TResult
 * @param {() => TResult} fn
 * @returns {TResult}
 */
export const batch = untrack;

/**
 * Create a pull-memoized reactive derived signal `() => TVal` (with `.dispose()`) that evaluates
 * lazily on read, caches via `Object.is`, and propagates downstream invalidations without glitches.
 * @template TVal
 * @param {() => TVal} getter
 * @param {import("./op.d.ts").OpSignalOptions | undefined} [options]
 * @param {AbortSignal | undefined} [scopeSignal]
 * @returns {import("./op.d.ts").ComputedSignal<TVal>}
 */
export function createComputed(getter, options, scopeSignal) {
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
    if (!disposed) attachSubBucket(core, key, upBuckets, onUpstreamDirty);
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
export function bindReactive(getter, applyOrOpts, maybeOpts, scopeSignal) {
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
    if (!disposed) attachSubBucket(core, key, buckets, schedule);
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
export function createState(init, signal) {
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
 * Create a standalone reactive `Stateful<T>` proxy with optional `AbortSignal` cleanup.
 * @template {Record<string, any>} [T=Record<string, any>]
 * @param {T} [init]
 * @param {import("./op.d.ts").OpSignalOptions} [options]
 * @returns {import("./op.d.ts").Stateful<T>}
 */
export function signal(init = /** @type {T} */ ({}), options) {
  return createState(init, options?.signal);
}

/**
 * Create a pull-memoized reactive derived signal `() => TVal` with optional `AbortSignal` cleanup.
 * @template TVal
 * @param {() => TVal} getter
 * @param {import("./op.d.ts").OpSignalOptions} [options]
 * @returns {import("./op.d.ts").ComputedSignal<TVal>}
 */
export function computed(getter, options) {
  return createComputed(getter, options);
}

/** @type {import("./op.d.ts").BindFn} */
export const bind = /** @type {any} */ (
  (
    /** @type {() => any} */ g,
    /** @type {any} */ a,
    /** @type {import("./op.d.ts").OpBindOptions | undefined} */ o,
  ) => bindReactive(g, a, o)
);

/**
 * Run an auto-tracked reactive effect synchronously and coalesce subsequent triggers via `queueMicrotask`.
 * @param {() => any} fn
 * @param {import("./op.d.ts").OpBindOptions} [opts]
 * @returns {import("./op.d.ts").BindDispose}
 */
export function effect(fn, opts) {
  return bindReactive(fn, opts);
}
