// @ts-check
import {
  abortLane,
  activeOpLanes,
  activeScopes,
  ignoreAbortError,
  onSignalAbort,
} from "./_shared.js";
import { bindReactive, createComputed, createState } from "./signal.js";

/**
 * Scoped async/reactive coordinator owning keyed concurrency lanes, isolated unkeyed scopes,
 * `AbortSignal.any` lifetimes, `EventTarget`-backed `state`, and `{ signal, abort, track, bind, computed }`.
 * @template [TResult=unknown]
 * @template {Record<string, any>} [TState=Record<string, any>]
 * @param {import("./op.d.ts").OpOptions<TState> | import("./op.d.ts").OpTask<TResult, TState>} [optsOrFn]
 * @param {import("./op.d.ts").OpTask<TResult, TState>} [maybeFn]
 * @returns {Promise<Awaited<TResult> | undefined>}
 */
export async function scope(optsOrFn, maybeFn) {
  if (optsOrFn === undefined) {
    const controllers = [...activeScopes];
    activeOpLanes.clear();
    activeScopes.clear();
    for (const ctrl of controllers) {
      if (!ctrl.signal.aborted) ctrl.abort();
    }
    return undefined;
  }

  const hasOpts = typeof optsOrFn === "object" && optsOrFn !== null && !Array.isArray(optsOrFn);
  if (!hasOpts && typeof optsOrFn !== "function") {
    throw new TypeError("op(options, fn): expected options object or task function");
  }
  /** @type {import("./op.d.ts").OpOptions<any>} */
  const opts = hasOpts ? optsOrFn : {};
  const fn = hasOpts ? maybeFn : optsOrFn;
  if (fn !== undefined && typeof fn !== "function") {
    throw new TypeError("op(options, fn): fn must be a function");
  }
  if (opts.key !== undefined && (typeof opts.key !== "string" || opts.key.length === 0)) {
    throw new TypeError("op({ key }): key must be a non-empty string");
  }
  if (
    opts.timeout !== undefined &&
    (typeof opts.timeout !== "number" || !Number.isFinite(opts.timeout) || opts.timeout < 0)
  ) {
    throw new RangeError("op({ timeout }): timeout must be a non-negative finite number");
  }

  const laneKey = opts.key ?? null;
  const autoAbort = laneKey !== null && (opts.abort !== false || fn === undefined);

  if (autoAbort && laneKey !== null) {
    abortLane(laneKey);
  }

  if (fn === undefined || opts.signal?.aborted) {
    return undefined;
  }

  const controller = new AbortController();
  const hasTimeout = opts.timeout !== undefined;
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
    return signal.aborted ? undefined : /** @type {any} */ (rawOut);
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
}
