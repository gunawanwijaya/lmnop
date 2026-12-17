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

export const POW10_NUM = Array.from({ length: 19 }, (_, i) => 10 ** i);

/**
 * Parse a decimal string, number, or bigint into an exact scaled `BigInt` (`v * 10^scale`).
 * @param {unknown} raw
 * @param {number} scale
 * @returns {bigint | null}
 */
export function toFixedBigInt(raw, scale) {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "bigint") return raw;
  const str =
    typeof raw === "number"
      ? Number.isFinite(raw)
        ? raw.toFixed(Math.min(12, scale + 4))
        : ""
      : String(raw).trim();
  const m = str.match(/^([+-])?(\d+)(?:\.(\d+))?$/);
  if (!m) {
    const asNum = Number(str);
    return Number.isFinite(asNum) ? BigInt(Math.round(asNum * POW10_NUM[scale])) : null;
  }
  const neg = m[1] === "-";
  const intPart = BigInt(m[2]);
  const padded = (m[3] ?? "").padEnd(scale + 1, "0");
  let frac = scale > 0 ? BigInt(padded.slice(0, scale)) : 0n;
  if (padded.charCodeAt(scale) >= 53) frac += 1n;
  const mag = intPart * POW10_BIG[scale] + frac;
  return neg ? -mag : mag;
}

/** @param {import("./col.js").DaCol} col @param {number} rows */
export function ensureValidityMask(col, rows) {
  if (!col.valid) {
    col.valid = new Uint8Array(rows);
    col.valid.fill(1);
  }
  return col.valid;
}

/**
 * @param {unknown} sample
 * @returns {string}
 */
export function inferDTypeFromSample(sample) {
  return typeof sample === "boolean"
    ? "bool"
    : typeof sample === "number" ||
        (typeof sample === "string" && /^-?\d+(?:\.\d+)?$/.test(sample.trim()))
      ? "f64"
      : "utf8";
}

/**
 * @param {import("./col.js").DaCol} col
 * @param {string} kind
 * @param {number} scale
 * @param {number} n
 * @param {number} idx
 * @param {unknown} raw
 */
export function writeColumnCell(col, kind, scale, n, idx, raw) {
  if (raw === null || raw === undefined || raw === "") {
    if (kind === "f64" || kind === "f32") {
      /** @type {Float64Array | Float32Array} */ (col.data)[idx] = Number.NaN;
    } else {
      ensureValidityMask(col, n)[idx] = 0;
    }
    return;
  }
  if (kind === "fixed") {
    const bi = toFixedBigInt(raw, scale);
    if (bi === null) ensureValidityMask(col, n)[idx] = 0;
    /** @type {BigInt64Array} */ else col.data[idx] = bi;
  } else if (kind === "i32") {
    const num = Number(raw);
    if (!Number.isFinite(num)) ensureValidityMask(col, n)[idx] = 0;
    /** @type {Int32Array} */ else col.data[idx] = Math.trunc(num);
  } else if (kind === "bool") {
    /** @type {Uint8Array} */ (col.data)[idx] =
      raw === true || raw === 1 || raw === "true" || raw === "1" ? 1 : 0;
  } else if (kind === "utf8" || kind === "dict") {
    /** @type {Array<any>} */ (col.data)[idx] = String(raw);
  } else {
    const num = typeof raw === "number" ? raw : Number(raw);
    /** @type {Float64Array | Float32Array} */ (col.data)[idx] = Number.isFinite(num)
      ? num
      : Number.NaN;
  }
}
