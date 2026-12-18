// @ts-check

/**
 * Create a zero-DOM stream health monitor tracking `live | stale | gap | closed`.
 * @template [T=unknown]
 * @param {AsyncIterable<T> | null} [source]
 * @param {import("./stream.d.ts").StreamOptions} [opts]
 * @returns {import("./stream.d.ts").StreamHandle<T>}
 */
export function stream(source = null, opts = {}) {
  if (source !== null && (typeof source !== "object" || !(Symbol.asyncIterator in source))) {
    throw new TypeError("stream(source): source must be an AsyncIterable or null");
  }
  if (
    opts.staleAfter !== undefined &&
    (typeof opts.staleAfter !== "number" ||
      !Number.isFinite(opts.staleAfter) ||
      opts.staleAfter < 0)
  ) {
    throw new RangeError("stream({ staleAfter }): staleAfter must be a non-negative finite number");
  }
  const ctrl = new AbortController();
  const sig = opts.signal ? AbortSignal.any([ctrl.signal, opts.signal]) : ctrl.signal;
  const staleAfter = opts.staleAfter ?? 0;

  /** @type {import("./stream.d.ts").StreamHealth} */
  let health = sig.aborted ? "closed" : "live";
  /** @type {ReturnType<typeof setTimeout> | null} */
  let staleTimer = null;
  /** @type {Set<{ onData: (v: T) => void, onStale?: (ts: number) => void, onGap?: (ts: number) => void, onClose?: () => void }>} */
  const subs = new Set();

  const clearStale = () => {
    if (staleTimer !== null) {
      clearTimeout(staleTimer);
      staleTimer = null;
    }
  };

  const armStale = () => {
    clearStale();
    if (staleAfter <= 0 || sig.aborted) return;
    staleTimer = setTimeout(() => {
      staleTimer = null;
      if (sig.aborted) return;
      if (opts.pauseWhenHidden && globalThis.document?.visibilityState === "hidden") return;
      health = "stale";
      const ts = Date.now();
      for (const s of subs) s.onStale?.(ts);
    }, staleAfter);
  };

  /** @param {T} value */
  const push = (value) => {
    if (sig.aborted) return;
    health = "live";
    armStale();
    for (const s of subs) s.onData(value);
  };

  /** @param {number} [ts] */
  const markGap = (ts = Date.now()) => {
    if (sig.aborted) return;
    health = "gap";
    for (const s of subs) s.onGap?.(ts);
  };

  const close = () => {
    if (health === "closed" && ctrl.signal.aborted) return;
    health = "closed";
    clearStale();
    if (!ctrl.signal.aborted) ctrl.abort();
    for (const s of subs) s.onClose?.();
    subs.clear();
  };

  sig.addEventListener("abort", close, { once: true });
  armStale();

  if (source && typeof source === "object" && Symbol.asyncIterator in source && !sig.aborted) {
    (async () => {
      try {
        for await (const item of source) {
          if (sig.aborted) break;
          push(item);
        }
      } catch {
        if (!sig.aborted) markGap();
      } finally {
        if (!sig.aborted) close();
      }
    })();
  }

  return {
    get health() {
      return health;
    },
    signal: sig,
    push,
    markGap,
    pipe(onData, pipeOpts = {}) {
      if (typeof onData !== "function") {
        throw new TypeError("stream.pipe(onData): onData must be a function");
      }
      if (sig.aborted) return () => {};
      const rec = {
        onData,
        onStale: pipeOpts.onStale,
        onGap: pipeOpts.onGap,
        onClose: pipeOpts.onClose,
      };
      subs.add(rec);
      return () => {
        subs.delete(rec);
      };
    },
    close,
  };
}
