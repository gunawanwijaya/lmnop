// @ts-check
export const COLLINEAR_EPS_PX = 1;
export const DEFAULT_SNAP_PX = 6;

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
export const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
