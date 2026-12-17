// @ts-check
import { mountVisMode, setToken } from "./_shared.js";

/**
 * Create a compact 0px-gutter sparkline preset (`chrome: false`, `interactive: false` by default).
 * @param {unknown} input
 * @param {import("./gov.d.ts").VisOptions} [opts]
 * @returns {import("../davis.d.ts").Visual}
 */
export function spark(input, opts = {}) {
  const el = mountVisMode("line", input, { chrome: false, interactive: false, ...opts });
  if (el && typeof el.setAttribute === "function") {
    setToken(el, "data-davis", "spark", true);
  }
  return el;
}
