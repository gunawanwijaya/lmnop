// @ts-check
import { mountVis } from "./_mount.js";

export { buildAreaSvg, paintAreaCanvas } from "./xy.js";

/**
 * Mount a standalone area / confidence-band chart (`<da-vis>`).
 * @param {unknown} input
 * @param {import("./gov.d.ts").VisOptions} [opts]
 * @returns {import("../davis.d.ts").Visual}
 */
export function area(input, opts) {
  return mountVis("area", input, opts);
}
