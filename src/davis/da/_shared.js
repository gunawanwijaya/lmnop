// @ts-check

/** @typedef {"auto" | "ms" | "s" | "us" | "ns" | "iso"} TimeUnit */

/**
 * Create a stateful timestamp normalizer converting mixed TSDB inputs
 * (`s`, `ms`, `us`, `ns` / `BigInt`, ISO-8601 strings) into milliseconds
 * while preserving sub-microsecond precision for `BigInt` nanoseconds via a BigInt anchor.
 * @param {TimeUnit} [unit]
 */
export function createTimeNormalizer(unit = "auto") {
  /** @type {bigint | null} */
  let bigAnchor = null;
  let bigAnchorMs = 0;

  /**
   * Normalize a raw timestamp into milliseconds (`number`).
   * @param {unknown} raw
   * @returns {number}
   */
  const toMs = (raw) => {
    if (typeof raw === "bigint") {
      if (bigAnchor === null) {
        bigAnchor = raw;
        bigAnchorMs = Number(raw / 1_000_000n);
      }
      const deltaNs = Number(raw - bigAnchor);
      if (unit === "us") return bigAnchorMs * 1000 + deltaNs / 1e3;
      if (unit === "ms") return Number(raw);
      if (unit === "s") return Number(raw) * 1000;
      return bigAnchorMs + deltaNs / 1e6;
    }

    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (!trimmed) return Number.NaN;
      if (unit === "iso" || trimmed.includes("-") || trimmed.includes("T")) {
        const parsed = Date.parse(trimmed);
        return Number.isFinite(parsed) ? parsed : Number.NaN;
      }
      const n = Number(trimmed);
      if (!Number.isFinite(n)) return Number.NaN;
      return scaleNum(n, unit);
    }

    if (typeof raw === "number") {
      if (!Number.isFinite(raw)) return Number.NaN;
      return scaleNum(raw, unit);
    }

    return Number.NaN;
  };

  /** @param {number} n @param {TimeUnit} u */
  const scaleNum = (n, u) => {
    if (u === "ms") return n;
    if (u === "s") return n * 1000;
    if (u === "us") return n / 1e3;
    if (u === "ns") return n / 1e6;
    const abs = Math.abs(n);
    if (abs >= 1e16) return n / 1e6; // nanoseconds
    if (abs >= 1e13) return n / 1e3; // microseconds
    if (abs > 0 && abs < 1e11) return n * 1000; // unix seconds
    return n; // milliseconds
  };

  return {
    toMs,
    reset() {
      bigAnchor = null;
      bigAnchorMs = 0;
    },
  };
}

export const POW10_BIG = Array.from({ length: 19 }, (_, i) => 10n ** BigInt(i));
