// @ts-check

const STATE_RAW = Symbol("op.state");

/**
 * @typedef {{
 *   hub: EventTarget,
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

/** @type {((core: StateCore, key: string, sig: AbortSignal) => void) | null} */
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
  while (microQueue.size > 0) {
    const pending = microQueue;
    microQueue = drainQueue;
    drainQueue = pending;
    for (const job of pending) {
      job();
    }
    pending.clear();
  }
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
 * Track scoped `state` properties read inside `getter`, apply initial value synchronously,
 * skip unchanged derived outputs via `Object.is`, and coalesce updates via `queueMicrotask`.
 * @param {() => any} getter
 * @param {((val: any) => void) | undefined} [applyFn]
 */
function bindReactive(getter, applyFn) {
  /** @type {StateCore | undefined} */
  let firstCore;
  /** @type {string | undefined} */
  let firstKey;
  /** @type {Map<StateCore, Set<string>> | undefined} */
  let extraTracked;
  /** @type {AbortSignal | undefined} */
  let boundSignal;
  let hasVal = false;
  /** @type {unknown} */
  let lastVal;

  const schedule = () => {
    if (!boundSignal?.aborted) enqueueJob(evaluate);
  };

  /**
   * @param {StateCore} core
   * @param {string} key
   * @param {AbortSignal} sig
   */
  const subscribe = (core, key, sig) => {
    let keySubs = core.subs.get(key);
    if (!keySubs) {
      keySubs = new Set();
      core.subs.set(key, keySubs);
    }
    const bucket = keySubs;
    bucket.add(schedule);
    onSignalAbort(sig, () => bucket.delete(schedule));
  };

  /**
   * @param {StateCore} core
   * @param {string} key
   * @param {AbortSignal} sig
   */
  const collect = (core, key, sig) => {
    if (sig.aborted) {
      boundSignal = sig;
      return;
    }
    if (!boundSignal) {
      boundSignal = sig;
    } else if (boundSignal !== sig) {
      boundSignal = AbortSignal.any([boundSignal, sig]);
    }

    if (firstCore === undefined) {
      firstCore = core;
      firstKey = key;
      subscribe(core, key, sig);
      return;
    }
    if (firstCore === core && firstKey === key) return;

    if (!extraTracked) {
      extraTracked = new Map();
    }
    let keys = extraTracked.get(core);
    if (!keys) {
      keys = new Set();
      extraTracked.set(core, keys);
    }
    if (!keys.has(key)) {
      keys.add(key);
      subscribe(core, key, sig);
    }
  };

  const evaluate = () => {
    if (boundSignal?.aborted) return;

    const prev = activeCollector;
    activeCollector = collect;

    /** @type {unknown} */
    let nextVal;
    try {
      nextVal = getter();
    } finally {
      activeCollector = prev;
    }

    if (!boundSignal?.aborted && typeof applyFn === "function") {
      if (!hasVal || !Object.is(lastVal, nextVal)) {
        hasVal = true;
        lastVal = nextVal;
        applyFn(nextVal);
      }
    }
  };

  evaluate();
}

/**
 * Wrap an initial state object (or parent `state` proxy) in a native `EventTarget`-backed reactive proxy
 * bound to `signal`.
 * @template {Record<string, any>} T
 * @param {T} init
 * @param {AbortSignal} signal
 * @returns {import("./index.d.ts").Stateful<T>}
 */
function createState(init, signal) {
  const existing = /** @type {StateCore | undefined} */ (/** @type {any} */ (init)?.[STATE_RAW]);
  /** @type {StateCore} */
  const core = existing ?? {
    hub: new EventTarget(),
    data: Object.assign(Object.create(null), init),
    subs: new Map(),
    emitDomChange: false,
  };

  const { hub, data, subs } = core;

  return /** @type {any} */ (
    new Proxy(hub, {
      get(_target, prop) {
        if (prop === STATE_RAW) return core;

        if (prop === "addEventListener") {
          return (
            /** @type {string} */ type,
            /** @type {Parameters<EventTarget["addEventListener"]>[1]} */ listener,
            /** @type {Parameters<EventTarget["addEventListener"]>[2]} */ opts,
          ) => {
            if (type === "change" || type.startsWith("change:")) {
              core.emitDomChange = true;
            }
            const merged =
              typeof opts === "boolean"
                ? { capture: opts, signal }
                : { ...opts, signal: opts?.signal ?? signal };
            hub.addEventListener(type, listener, merged);
          };
        }
        if (prop === "removeEventListener") return hub.removeEventListener.bind(hub);
        if (prop === "dispatchEvent") return hub.dispatchEvent.bind(hub);

        if (typeof prop === "string" && activeCollector) {
          activeCollector(core, prop, signal);
        }
        return data[/** @type {string} */ (prop)];
      },

      set(_target, prop, next) {
        const key = String(prop);
        if (!Object.is(data[key], next)) {
          data[key] = next;
          const keySubs = subs.get(key);
          if (keySubs) {
            for (const fn of keySubs) fn();
          }
          if (core.emitDomChange) {
            hub.dispatchEvent(new Event(`change:${key}`));
            hub.dispatchEvent(new Event("change"));
          }
        }
        return true;
      },

      has(_target, prop) {
        return prop in data || prop in hub;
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
 * `AbortSignal.any` lifetimes, `EventTarget`-backed `state`, and `{ signal, abort, track, bind }`.
 * @type {import("./index.d.ts").OpFn}
 */
export const op = /** @type {any} */ (
  async function runOp(
    /** @type {import("./index.d.ts").OpOptions<any> | import("./index.d.ts").OpTask<any, any> | undefined} */ optsOrFn,
    /** @type {import("./index.d.ts").OpTask<any, any> | undefined} */ maybeFn,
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
    /** @type {import("./index.d.ts").OpOptions<any>} */
    const opts = hasOpts ? optsOrFn : {};
    const fn = hasOpts ? maybeFn : optsOrFn;

    const laneKey = typeof opts.key === "string" && opts.key.length > 0 ? opts.key : null;
    const autoAbort = laneKey !== null && opts.abort !== false;

    if (autoAbort && laneKey !== null) {
      abortLane(laneKey);
    }

    if (typeof fn !== "function" || opts.signal?.aborted) {
      return undefined;
    }

    const controller = new AbortController();
    /** @type {AbortSignal[]} */
    const signals = [controller.signal];
    if (opts.signal) signals.push(opts.signal);
    if (typeof opts.timeout === "number" && opts.timeout >= 0) {
      signals.push(AbortSignal.timeout(opts.timeout));
    }
    const signal = signals.length === 1 ? controller.signal : AbortSignal.any(signals);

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

    /** @type {import("./index.d.ts").Stateful<any> | undefined} */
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

    /** @type {unknown} */
    let rawOut;
    try {
      rawOut = fn({
        signal,
        abort,
        track,
        bind: bindReactive,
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

    let onAbortWake = () => {};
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
      signal.removeEventListener("abort", onAbortWake);
    }
  }
);
