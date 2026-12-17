// @ts-check
import { lmn } from "../../lmn/lmn.js";
import { ensureLayarCss, LAY_EVT, setToken } from "./_shared.js";

/**
 * Create a flat `<div data-layar="split row|col">` container.
 * @param {import("./split.d.ts").SplitProps} [props]
 * @param {...import("../../lmn/lmn.d.ts").LmnNode} children
 * @returns {HTMLDivElement}
 */
export function split(props = {}, ...children) {
  ensureLayarCss();
  const { dir = "row", ...rest } = props;
  const el = /** @type {HTMLDivElement} */ (
    lmn(
      "div",
      rest,
      children.length === 1 ? children[0] : children.length > 1 ? children : undefined,
    )
  );
  setToken(el, "data-layar", "split", true);
  setToken(el, "data-layar", dir === "col" ? "col" : "row", true);
  return el;
}

/**
 * Create an accessible `role="separator"` sash element for a 1D split axis.
 * @param {"col" | "row"} axis
 * @param {{ valueNow?: number, controls?: string, label?: string }} [opts]
 * @returns {HTMLDivElement}
 */
export function sash(axis, opts = {}) {
  ensureLayarCss();
  const isCol = axis === "col";
  const el = /** @type {HTMLDivElement} */ (
    lmn("div", {
      role: "separator",
      tabindex: "0",
      "aria-orientation": isCol ? "vertical" : "horizontal",
      "aria-valuemin": "0",
      "aria-valuemax": "100",
      "aria-valuenow": String(Math.round(opts.valueNow ?? 50)),
      ...(opts.controls ? { "aria-controls": opts.controls } : {}),
      "aria-label": opts.label ?? (isCol ? "Resize columns" : "Resize rows"),
    })
  );
  setToken(el, "data-layar", "sash", true);
  setToken(el, "data-layar", isCol ? "col" : "row", true);
  return el;
}

export { LAY_EVT };
