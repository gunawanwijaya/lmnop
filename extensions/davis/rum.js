// @ts-check

const PRESSURE_TAG = Symbol.for("lmnop.pressure");
const INSPECT_TAG = Symbol.for("lmnop.inspect");

/**
 * @typedef {"lcp" | "inp" | "cls" | "longtask" | "resource" | "telemetry"} RumMetricKind
 * @typedef {{
 *   ts: number,
 *   source: "performance" | "governor",
 *   metric: string,
 *   value: number,
 *   rating: "good" | "needs-improvement" | "poor",
 *   target?: string,
 * }} RumSample
 */

/**
 * @param {number} value
 * @param {number} goodMax
 * @param {number} poorMin
 * @returns {"good" | "needs-improvement" | "poor"}
 */
function rateMetric(value, goodMax, poorMin) {
  if (!Number.isFinite(value)) return "good";
  if (value >= poorMin) return "poor";
  if (value > goodMax) return "needs-improvement";
  return "good";
}

/**
 * @param {PerformanceEntry} entry
 * @returns {RumSample | null}
 */
function normalizeEntry(entry) {
  const ts = Date.now();
  if (entry.entryType === "largest-contentful-paint") {
    const val = Number(entry.startTime || 0);
    return {
      ts,
      source: "performance",
      metric: "lcp_ms",
      value: val,
      rating: rateMetric(val, 2500, 4000),
      target: /** @type {any} */ (entry).id || /** @type {any} */ (entry).element?.tagName || "",
    };
  }
  if (entry.entryType === "event") {
    const dur = Number(entry.duration || 0);
    if (dur <= 0) return null;
    return {
      ts,
      source: "performance",
      metric: "inp_ms",
      value: dur,
      rating: rateMetric(dur, 200, 500),
      target: entry.name,
    };
  }
  if (entry.entryType === "layout-shift") {
    const ls = /** @type {any} */ (entry);
    if (ls.hadRecentInput) return null;
    const val = Number(ls.value || 0);
    return {
      ts,
      source: "performance",
      metric: "cls",
      value: val,
      rating: rateMetric(val, 0.1, 0.25),
      target: "",
    };
  }
  if (entry.entryType === "longtask" || entry.entryType === "long-animation-frame") {
    const dur = Number(entry.duration || 0);
    return {
      ts,
      source: "performance",
      metric: entry.entryType === "longtask" ? "longtask_ms" : "laf_ms",
      value: dur,
      rating: rateMetric(dur, 50, 150),
      target: entry.name || "",
    };
  }
  if (entry.entryType === "resource") {
    const dur = Number(entry.duration || 0);
    return {
      ts,
      source: "performance",
      metric: "resource_ms",
      value: dur,
      rating: rateMetric(dur, 500, 1500),
      target: entry.name,
    };
  }
  return null;
}

/**
 * Stream normalized browser RUM & module telemetry samples as an AsyncIterable.
 * @param {{
 *   entryTypes?: readonly string[],
 *   inspectTargets?: ReadonlyArray<Record<symbol, unknown> & { inspect?: () => Record<string, unknown> }>,
 *   sample?: number,
 *   signal?: AbortSignal,
 * }} [opts]
 * @returns {AsyncGenerator<RumSample, void, undefined>}
 */
export async function* streamRum(opts = {}) {
  const sampleMs = Math.max(50, opts.sample ?? 500);
  const entryTypes = opts.entryTypes ?? [
    "largest-contentful-paint",
    "layout-shift",
    "longtask",
    "event",
  ];
  /** @type {RumSample[]} */
  const queue = [];
  /** @type {(() => void) | null} */
  let wake = null;

  const pushSample = (/** @type {RumSample} */ s) => {
    queue.push(s);
    if (queue.length > 256) queue.shift();
    const w = wake;
    wake = null;
    w?.();
  };

  /** @type {PerformanceObserver | null} */
  let obs = null;
  if (typeof PerformanceObserver === "function") {
    try {
      const supported = PerformanceObserver.supportedEntryTypes ?? entryTypes;
      const activeTypes = entryTypes.filter((t) => supported.includes(t));
      if (activeTypes.length > 0) {
        obs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const norm = normalizeEntry(entry);
            if (norm) pushSample(norm);
          }
        });
        obs.observe({ type: activeTypes[0], buffered: true });
        for (let i = 1; i < activeTypes.length; i += 1) {
          obs.observe({ type: activeTypes[i], buffered: true });
        }
      }
    } catch {
      // Ignore unsupported entry types in restricted runtimes
    }
  }

  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;
  const onAbort = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    const w = wake;
    wake = null;
    w?.();
  };
  opts.signal?.addEventListener("abort", onAbort, { once: true });

  timer = setInterval(() => {
    const targets = opts.inspectTargets ?? [];
    for (const src of targets) {
      const fn =
        typeof src?.[INSPECT_TAG] === "function"
          ? /** @type {() => Record<string, unknown>} */ (src[INSPECT_TAG])
          : typeof src?.inspect === "function"
            ? src.inspect
            : null;
      if (!fn) continue;
      const snap = fn();
      for (const [k, v] of Object.entries(snap)) {
        if (typeof v === "number" && Number.isFinite(v)) {
          pushSample({
            ts: Date.now(),
            source: "governor",
            metric: k,
            value: v,
            rating: "good",
          });
        }
      }
    }
  }, sampleMs);

  try {
    while (!opts.signal?.aborted) {
      if (queue.length === 0) {
        await new Promise((r) => {
          wake = () => r(undefined);
        });
      }
      if (opts.signal?.aborted) break;
      while (queue.length > 0) {
        yield/** @type {RumSample} */ (queue.shift());
      }
    }
  } finally {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
    opts.signal?.removeEventListener("abort", onAbort);
    obs?.disconnect();
  }
}

/**
 * Closed-loop adaptive pressure governor with overload escalation and cool-down recovery.
 * @param {{
 *   inspectTargets?: ReadonlyArray<Record<symbol, unknown> & { inspect?: () => Record<string, unknown> }>,
 *   sample?: number,
 *   escalateAfter?: number,
 *   recoverAfter?: number,
 *   frameP95Warn?: number,
 *   frameP95Crit?: number,
 *   onPressureChange?: (level: 0 | 1 | 2 | 3) => void,
 *   signal?: AbortSignal,
 * }} [opts]
 */
export function governPressure(opts = {}) {
  const host = /** @type {Record<symbol, unknown>} */ (/** @type {unknown} */ (globalThis));
  const sampleMs = Math.max(50, opts.sample ?? 250);
  const escalateAfterMs = Math.max(sampleMs, opts.escalateAfter ?? 2000);
  const recoverAfterMs = Math.max(sampleMs, opts.recoverAfter ?? 8000);
  const warnMs = opts.frameP95Warn ?? 12;
  const critMs = opts.frameP95Crit ?? 24;

  /** @type {0 | 1 | 2 | 3} */
  let curLevel = /** @type {0 | 1 | 2 | 3} */ (
    host[PRESSURE_TAG] === 1 || host[PRESSURE_TAG] === 2 || host[PRESSURE_TAG] === 3
      ? host[PRESSURE_TAG]
      : 0
  );
  let overloadSince = 0;
  let healthySince = 0;

  const setLevel = (/** @type {0 | 1 | 2 | 3} */ next) => {
    if (next === curLevel) return;
    curLevel = next;
    host[PRESSURE_TAG] = next;
    opts.onPressureChange?.(next);
  };

  const evalSample = (/** @type {number} */ p95, /** @type {number} */ now) => {
    const desired = /** @type {0 | 1 | 2 | 3} */ (
      p95 >= critMs ? 3 : p95 >= warnMs ? 2 : p95 > 8 ? 1 : 0
    );
    if (desired > curLevel) {
      healthySince = 0;
      if (overloadSince === 0) overloadSince = now;
      if (now - overloadSince >= escalateAfterMs) {
        setLevel(desired);
        overloadSince = now;
      }
    } else if (desired < curLevel) {
      overloadSince = 0;
      if (healthySince === 0) healthySince = now;
      if (now - healthySince >= recoverAfterMs) {
        setLevel(/** @type {0 | 1 | 2 | 3} */ (Math.max(0, curLevel - 1)));
        healthySince = now;
      }
    } else {
      overloadSince = 0;
      healthySince = 0;
    }
  };

  const interval = setInterval(() => {
    if (opts.signal?.aborted) return;
    let peakP95 = 0;
    for (const src of opts.inspectTargets ?? []) {
      const fn =
        typeof src?.[INSPECT_TAG] === "function"
          ? /** @type {() => Record<string, unknown>} */ (src[INSPECT_TAG])
          : typeof src?.inspect === "function"
            ? src.inspect
            : null;
      const snap = fn?.();
      const p95 = Number(snap?.frameP95Ms ?? snap?.vis_frame_p95_ms ?? 0);
      if (Number.isFinite(p95) && p95 > peakP95) peakP95 = p95;
    }
    evalSample(peakP95, Date.now());
  }, sampleMs);

  const stop = () => {
    clearInterval(interval);
    opts.signal?.removeEventListener("abort", stop);
  };
  opts.signal?.addEventListener("abort", stop, { once: true });

  return {
    stop,
    sample: evalSample,
    level: () => curLevel,
  };
}

export default { streamRum, governPressure };
