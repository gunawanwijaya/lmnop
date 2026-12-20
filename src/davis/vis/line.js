// @ts-check
import { mountVis } from "./_mount.js";

export { buildLineSvg, paintLineCanvas } from "./xy.js";

/**
 * Mount a standalone line chart (`<da-vis>`).
 * @param {unknown} input
 * @param {import("./gov.d.ts").VisOptions} [opts]
 * @returns {import("../davis.d.ts").Visual}
 */
export function line(input, opts) {
  return mountVis("line", input, opts);
}
