// @ts-check

const SVG_NS = "http://www.w3.org/2000/svg";
const HTML_NS = "http://www.w3.org/1999/xhtml";

/** @type {WeakMap<object, Set<() => void>>} */
const teardownRegistry = new WeakMap();

/** @type {Set<AbortController>} */
const activeOpControllers = new Set();

/**
 * @typedef {{ subscribe: (fn: (v: any) => void, signal?: AbortSignal) => () => void }} Subscribable
 */

/** @type {((sig: Subscribable) => void) | null} */
let activeCollector = null;

/**
 * Attach a cleanup callback to an AbortSignal, AbortController, or target object.
 * @param {unknown} owner
 * @param {() => void} cleanup
 * @returns {() => void}
 */
export function registerTeardown(owner, cleanup) {
  let done = false;
  const runOnce = () => {
    if (done) return;
    done = true;
    cleanup();
  };

  if (!owner || typeof owner !== "object") {
    return runOnce;
  }

  let set = teardownRegistry.get(owner);
  if (!set) {
    set = new Set();
    teardownRegistry.set(owner, set);
  }
  set.add(runOnce);

  if ("signal" in owner && owner.signal instanceof AbortSignal) {
    const sig = owner.signal;
    if (sig.aborted) runOnce();
    else sig.addEventListener("abort", runOnce, { once: true });
  } else if (owner instanceof AbortSignal) {
    if (owner.aborted) runOnce();
    else owner.addEventListener("abort", runOnce, { once: true });
  }

  return () => {
    set?.delete(runOnce);
    runOnce();
  };
}

/**
 * Run and clear all cleanups registered against a target object/signal.
 * @param {unknown} owner
 */
export function runTeardowns(owner) {
  if (!owner || typeof owner !== "object") return;
  const set = teardownRegistry.get(owner);
  if (!set || set.size === 0) return;
  const callbacks = [...set];
  set.clear();
  for (const fn of callbacks) {
    fn();
  }
}

/**
 * Track any signals read inside `getter` (or direct signal passed as `getter`)
 * and invoke `applyFn` initially and on updates until returned cleanup runs or `signal` aborts.
 * @param {() => unknown} getter
 * @param {(val: unknown) => void} applyFn
 * @param {AbortSignal} [signal]
 * @returns {() => void}
 */
export function watchReactive(getter, applyFn, signal) {
  let active = true;
  /** @type {Map<Subscribable, () => void>} */
  const subs = new Map();

  const stop = () => {
    if (!active) return;
    active = false;
    for (const unsub of subs.values()) {
      unsub();
    }
    subs.clear();
  };

  if (signal) {
    if (signal.aborted) {
      active = false;
      return stop;
    }
    signal.addEventListener("abort", stop, { once: true });
  }

  // Fast path when `getter` itself is a signal instance (`op.signal(...)`)
  const directSig = /** @type {{ subscribe?: unknown, peek?: () => unknown }} */ (getter);
  if (typeof directSig.subscribe === "function" && typeof directSig.peek === "function") {
    applyFn(directSig.peek());
    const unsub = /** @type {Subscribable} */ (/** @type {unknown} */ (getter)).subscribe((val) => {
      if (active) applyFn(val);
    });
    subs.set(/** @type {Subscribable} */ (/** @type {unknown} */ (getter)), unsub);
    return stop;
  }

  const evaluate = () => {
    if (!active || signal?.aborted) return;

    const prevCollector = activeCollector;
    /** @param {Subscribable} sig */
    activeCollector = (sig) => {
      if (!subs.has(sig)) {
        subs.set(
          sig,
          sig.subscribe(() => evaluate()),
        );
      }
    };

    /** @type {unknown} */
    let nextVal;
    try {
      nextVal = getter();
    } finally {
      activeCollector = prevCollector;
    }

    applyFn(nextVal);
  };

  evaluate();
  return stop;
}

/**
 * Create a fine-grained reactive signal.
 * @template T
 * @param {T} initial
 */
export function createSignal(initial) {
  let value = initial;
  /** @type {Set<(v: T) => void>} */
  const subscribers = new Set();

  /** @returns {T} */
  function read() {
    if (activeCollector) activeCollector(read);
    return value;
  }

  /** @param {T | ((prev: T) => T)} next */
  read.set = function set(next) {
    const updated = typeof next === "function" ? /** @type {(prev: T) => T} */ (next)(value) : next;
    if (Object.is(value, updated)) return;
    value = updated;
    for (const fn of subscribers) {
      fn(value);
    }
  };

  /** @returns {T} */
  read.get = function get() {
    if (activeCollector) activeCollector(read);
    return value;
  };

  /** @returns {T} */
  read.peek = function peek() {
    return value;
  };

  /**
   * @param {(v: T) => void} fn
   * @param {AbortSignal} [signal]
   * @returns {() => void}
   */
  read.subscribe = function subscribe(fn, signal) {
    subscribers.add(fn);
    let active = true;
    const unsub = () => {
      if (!active) return;
      active = false;
      subscribers.delete(fn);
    };
    if (signal) {
      if (signal.aborted) unsub();
      else signal.addEventListener("abort", unsub, { once: true });
    }
    return unsub;
  };

  return read;
}

/**
 * Abort an AbortController or AbortSignal and run linked teardowns.
 * @param {AbortController | AbortSignal | null | undefined} [target]
 * @param {unknown} [reason]
 */
export function abortOp(target, reason) {
  if (!target) {
    const controllers = [...activeOpControllers];
    activeOpControllers.clear();
    for (const ctrl of controllers) {
      runTeardowns(ctrl);
      if (!ctrl.signal.aborted) ctrl.abort(reason);
    }
    return;
  }

  if (target instanceof AbortController) {
    activeOpControllers.delete(target);
    runTeardowns(target);
    if (!target.signal.aborted) target.abort(reason);
    return;
  }

  if (target instanceof AbortSignal) {
    runTeardowns(target);
  }
}

/**
 * @param {unknown} val
 * @returns {val is { abort?: boolean, signal?: AbortSignal }}
 */
function isOpOptions(val) {
  if (!val || typeof val !== "object") return false;
  if (val instanceof AbortSignal || val instanceof AbortController) return false;
  if (typeof (/** @type {{ then?: unknown }} */ (val).then) === "function") return false;
  return "abort" in val || "signal" in val;
}

/**
 * Execute async tasks with automatic abort/teardown by default (opt out via `{ abort: false }`).
 * @param {...any} args
 * @returns {Promise<any[]>}
 */
export async function runOp(...args) {
  /** @type {{ abort?: boolean, signal?: AbortSignal }} */
  let opts = {};
  let tasks = args;

  if (args.length > 0 && isOpOptions(args[0])) {
    opts = args[0];
    tasks = args.slice(1);
  }

  const autoAbort = opts.abort !== false;
  if (autoAbort && activeOpControllers.size > 0) {
    const prior = [...activeOpControllers];
    activeOpControllers.clear();
    for (const ctrl of prior) {
      runTeardowns(ctrl);
      if (!ctrl.signal.aborted) ctrl.abort("superseded");
    }
  }

  const controller = new AbortController();
  if (autoAbort) {
    activeOpControllers.add(controller);
  }

  const externalSignal = opts.signal;
  const onExternalAbort = () => {
    runTeardowns(controller);
    if (!controller.signal.aborted) {
      controller.abort(externalSignal?.reason ?? "aborted");
    }
  };

  if (externalSignal) {
    if (externalSignal.aborted) onExternalAbort();
    else externalSignal.addEventListener("abort", onExternalAbort, { once: true });
  }

  try {
    const results = await Promise.all(
      tasks.map((item, index) => {
        if (controller.signal.aborted) return undefined;
        return typeof item === "function" ? item({ signal: controller.signal, index }) : item;
      }),
    );
    return controller.signal.aborted ? [] : results;
  } finally {
    activeOpControllers.delete(controller);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

/** @type {import("./index.d.ts").OpFn} */
export const op = /** @type {any} */ (
  Object.assign(runOp, {
    signal: createSignal,
    abort: abortOp,
  })
);

export { HTML_NS, SVG_NS };
