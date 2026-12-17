// @ts-check

export const QUOTA_TAG = Symbol.for("davis.quota");
export const MAX_I32 = 0x7fff_ffff;

// Private 16-slot Int32Array atomic ledger indices (`da` + `vis`)
const Q_DA_PLANS_ACTIVE = 0;
const Q_DA_CHUNKS_INFLIGHT = 1;
const Q_DA_POINTS_INFLIGHT = 2;
const Q_VIS_CHARTS_MOUNTED = 3;
const Q_VIS_CHARTS_INTERACTIVE = 4;
const Q_VIS_POINTS_RETAINED = 5;
const Q_GOV_COMPACTIONS = 6;
const Q_GOV_STALLS = 7;
const Q_MAX_TOTAL_POINTS = 8;
const Q_MAX_INTERACTIVE_CHARTS = 9;
const Q_MAX_INTERACTIVE_POINTS = 10;
const Q_MAX_DA_INFLIGHT = 11;

/**
 * @typedef {{
 *   atomics: Int32Array,
 *   sharedMemory: boolean,
 *   wake?: Set<() => void>,
 * }} QuotaLedger
 */

/** @param {number} n */
export function clampI32(n) {
  const v = Math.trunc(n);
  if (v < 1) return 1;
  return Math.min(v, MAX_I32);
}

/** @returns {QuotaLedger} */
export function ensureQuotaLedger() {
  const host = /** @type {Record<symbol, QuotaLedger>} */ (/** @type {unknown} */ (globalThis));
  const cur = host[QUOTA_TAG];
  if (cur?.atomics instanceof Int32Array) {
    if (!cur.wake) cur.wake = new Set();
    return cur;
  }
  const canShare =
    globalThis.crossOriginIsolated === true && typeof SharedArrayBuffer === "function";
  const buf = canShare ? new SharedArrayBuffer(64) : new ArrayBuffer(64);
  const atomics = new Int32Array(buf);
  Atomics.store(atomics, Q_MAX_TOTAL_POINTS, 10_000_000);
  Atomics.store(atomics, Q_MAX_INTERACTIVE_CHARTS, 12);
  Atomics.store(atomics, Q_MAX_INTERACTIVE_POINTS, 1_000_000);
  Atomics.store(atomics, Q_MAX_DA_INFLIGHT, 524_288);
  const entry = { atomics, sharedMemory: canShare, wake: new Set() };
  host[QUOTA_TAG] = entry;
  return entry;
}

/** Wake any same-realm producers stalled on quota headroom. */
export function notifyQuotaWake() {
  const host = /** @type {Record<symbol, QuotaLedger>} */ (/** @type {unknown} */ (globalThis));
  const wake = host[QUOTA_TAG]?.wake;
  if (!wake || wake.size === 0) return;
  const list = [...wake];
  wake.clear();
  for (let i = 0; i < list.length; i += 1) list[i]();
}

export function readQuota() {
  const { atomics, sharedMemory } = ensureQuotaLedger();
  return {
    daPlansActive: Atomics.load(atomics, Q_DA_PLANS_ACTIVE),
    daChunksInflight: Atomics.load(atomics, Q_DA_CHUNKS_INFLIGHT),
    daPointsInflight: Atomics.load(atomics, Q_DA_POINTS_INFLIGHT),
    visChartsMounted: Atomics.load(atomics, Q_VIS_CHARTS_MOUNTED),
    visChartsInteractive: Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE),
    visPointsRetained: Atomics.load(atomics, Q_VIS_POINTS_RETAINED),
    compactions: Atomics.load(atomics, Q_GOV_COMPACTIONS),
    stalls: Atomics.load(atomics, Q_GOV_STALLS),
    maxTotalPoints: Atomics.load(atomics, Q_MAX_TOTAL_POINTS),
    maxInteractiveCharts: Atomics.load(atomics, Q_MAX_INTERACTIVE_CHARTS),
    maxInteractivePoints: Atomics.load(atomics, Q_MAX_INTERACTIVE_POINTS),
    maxDaInflightPoints: Atomics.load(atomics, Q_MAX_DA_INFLIGHT),
    sharedMemory,
  };
}

/**
 * @param {{
 *   maxTotalPoints?: number,
 *   maxInteractiveCharts?: number,
 *   maxInteractivePoints?: number,
 *   maxDaInflightPoints?: number,
 * }} [patch]
 */
export function setQuotaLimits(patch) {
  if (!patch) return;
  const { atomics } = ensureQuotaLedger();
  if (typeof patch.maxTotalPoints === "number" && patch.maxTotalPoints > 0) {
    Atomics.store(atomics, Q_MAX_TOTAL_POINTS, clampI32(patch.maxTotalPoints));
  }
  if (typeof patch.maxInteractiveCharts === "number" && patch.maxInteractiveCharts >= 0) {
    Atomics.store(
      atomics,
      Q_MAX_INTERACTIVE_CHARTS,
      Math.min(MAX_I32, Math.max(0, Math.trunc(patch.maxInteractiveCharts))),
    );
  }
  if (typeof patch.maxInteractivePoints === "number" && patch.maxInteractivePoints > 0) {
    Atomics.store(atomics, Q_MAX_INTERACTIVE_POINTS, clampI32(patch.maxInteractivePoints));
  }
  if (typeof patch.maxDaInflightPoints === "number" && patch.maxDaInflightPoints > 0) {
    Atomics.store(atomics, Q_MAX_DA_INFLIGHT, clampI32(patch.maxDaInflightPoints));
  }
}

export function beginDaPlan() {
  Atomics.add(ensureQuotaLedger().atomics, Q_DA_PLANS_ACTIVE, 1);
}

export function endDaPlan() {
  Atomics.sub(ensureQuotaLedger().atomics, Q_DA_PLANS_ACTIVE, 1);
}

/**
 * @param {number} pointsNeeded
 * @param {Int32Array} [atomics]
 */
export function tryAcquireDaInflight(pointsNeeded, atomics = ensureQuotaLedger().atomics) {
  const inflight = Atomics.load(atomics, Q_DA_POINTS_INFLIGHT);
  const retained = Atomics.load(atomics, Q_VIS_POINTS_RETAINED);
  const maxInflight = Atomics.load(atomics, Q_MAX_DA_INFLIGHT);
  const maxTotal = Atomics.load(atomics, Q_MAX_TOTAL_POINTS);
  if (
    (inflight === 0 || inflight + pointsNeeded <= maxInflight) &&
    (inflight + retained === 0 || inflight + retained + pointsNeeded <= maxTotal)
  ) {
    Atomics.add(atomics, Q_DA_CHUNKS_INFLIGHT, 1);
    Atomics.add(atomics, Q_DA_POINTS_INFLIGHT, pointsNeeded);
    return true;
  }
  Atomics.add(atomics, Q_GOV_STALLS, 1);
  return false;
}

/**
 * Decrement in-flight chunk and point counters without waking waiters yet.
 * @param {number} points
 * @param {Int32Array} [atomics]
 */
export function releaseDaInflight(points, atomics = ensureQuotaLedger().atomics) {
  Atomics.sub(atomics, Q_DA_CHUNKS_INFLIGHT, 1);
  Atomics.sub(atomics, Q_DA_POINTS_INFLIGHT, points);
}

/** @returns {"interactive" | "passive"} */
export function claimChartSlot() {
  const { atomics } = ensureQuotaLedger();
  const maxInter = Atomics.load(atomics, Q_MAX_INTERACTIVE_CHARTS);
  let tier = /** @type {"interactive" | "passive"} */ ("passive");
  if (Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE) < maxInter) {
    Atomics.add(atomics, Q_VIS_CHARTS_INTERACTIVE, 1);
    tier = "interactive";
  }
  Atomics.add(atomics, Q_VIS_CHARTS_MOUNTED, 1);
  return tier;
}

/** @param {boolean} wasInteractive */
export function releaseChartSlot(wasInteractive) {
  const { atomics } = ensureQuotaLedger();
  if (wasInteractive) Atomics.sub(atomics, Q_VIS_CHARTS_INTERACTIVE, 1);
  Atomics.sub(atomics, Q_VIS_CHARTS_MOUNTED, 1);
}

/** @param {Int32Array} [atomics] */
export function getInteractiveChartCap(atomics = ensureQuotaLedger().atomics) {
  return Atomics.load(atomics, Q_MAX_INTERACTIVE_CHARTS);
}

/** @param {Int32Array} [atomics] */
export function getInteractiveCharts(atomics = ensureQuotaLedger().atomics) {
  return Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE);
}

/**
 * @param {number} count
 * @param {Int32Array} [atomics]
 */
export function setInteractiveCharts(count, atomics = ensureQuotaLedger().atomics) {
  Atomics.store(atomics, Q_VIS_CHARTS_INTERACTIVE, count);
}

/** @param {Int32Array} [atomics] */
export function tryClaimInteractiveSlot(atomics = ensureQuotaLedger().atomics) {
  if (
    Atomics.load(atomics, Q_VIS_CHARTS_INTERACTIVE) >=
    Atomics.load(atomics, Q_MAX_INTERACTIVE_CHARTS)
  ) {
    return false;
  }
  Atomics.add(atomics, Q_VIS_CHARTS_INTERACTIVE, 1);
  return true;
}

/** @param {Int32Array} [atomics] */
export function releaseInteractiveSlot(atomics = ensureQuotaLedger().atomics) {
  Atomics.sub(atomics, Q_VIS_CHARTS_INTERACTIVE, 1);
}

/** @param {Int32Array} [atomics] */
export function getMaxTotalPoints(atomics = ensureQuotaLedger().atomics) {
  return Atomics.load(atomics, Q_MAX_TOTAL_POINTS);
}

/** @param {Int32Array} [atomics] */
export function getMaxInteractivePoints(atomics = ensureQuotaLedger().atomics) {
  return Atomics.load(atomics, Q_MAX_INTERACTIVE_POINTS);
}

/** @param {Int32Array} [atomics] */
export function getRetainedPoints(atomics = ensureQuotaLedger().atomics) {
  return Atomics.load(atomics, Q_VIS_POINTS_RETAINED);
}

/** @param {Int32Array} [atomics] */
export function getLivePoints(atomics = ensureQuotaLedger().atomics) {
  return Atomics.load(atomics, Q_VIS_POINTS_RETAINED) + Atomics.load(atomics, Q_DA_POINTS_INFLIGHT);
}

/**
 * @param {number} delta
 * @param {Int32Array} [atomics]
 */
export function addRetainedPoints(delta, atomics = ensureQuotaLedger().atomics) {
  Atomics.add(atomics, Q_VIS_POINTS_RETAINED, delta);
}

/** @param {Int32Array} [atomics] */
export function recordCompaction(atomics = ensureQuotaLedger().atomics) {
  Atomics.add(atomics, Q_GOV_COMPACTIONS, 1);
}
