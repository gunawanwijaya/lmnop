// @ts-check

/** @type {Map<string, AbortController>} */
export const activeOpLanes = new Map();

/** @type {Set<AbortController>} */
export const activeScopes = new Set();

/** @type {WeakMap<AbortSignal, Set<() => void>>} */
const signalCleanups = new WeakMap();

/**
 * Swallow standard `AbortError` rejections on detached `track(...)` promises.
 * @param {unknown} err
 */
export function ignoreAbortError(err) {
  if (/** @type {{ name?: unknown } | null} */ (err)?.name === "AbortError") return;
  throw err;
}

/**
 * Register a cleanup against an AbortSignal using at most one native `{ once: true }` listener per signal.
 * @param {AbortSignal} signal
 * @param {() => void} cleanup
 */
export function onSignalAbort(signal, cleanup) {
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
export function offSignalAbort(signal, cleanup) {
  signalCleanups.get(signal)?.delete(cleanup);
}

/**
 * Abort the controller currently registered in `laneKey` using native `AbortError` semantics.
 * @param {string} laneKey
 */
export function abortLane(laneKey) {
  const ctrl = activeOpLanes.get(laneKey);
  if (!ctrl) return;
  activeOpLanes.delete(laneKey);
  activeScopes.delete(ctrl);
  if (!ctrl.signal.aborted) ctrl.abort();
}
