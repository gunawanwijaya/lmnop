// @ts-check
import { lmn } from "../../lmn/lmn.js";
import { ensureLayarCss, LAY_EVT, setToken } from "./_shared.js";

/**
 * Create a flat `<div data-layar="pane slot">` host with optional collapse ARIA state.
 * @param {import("./pane.d.ts").PaneProps} [props]
 * @param {...import("../../lmn/lmn.d.ts").LmnNode} children
 * @returns {HTMLDivElement}
 */
export function pane(props = {}, ...children) {
  ensureLayarCss();
  const { id, size, min, collapsible, collapsed, ...rest } = props;
  const el = /** @type {HTMLDivElement} */ (
    lmn(
      "div",
      {
        ...rest,
        ...(id ? { "data-pane": id } : {}),
        ...(size !== undefined ? { "data-size": String(size) } : {}),
        ...(min !== undefined ? { "data-min": String(min) } : {}),
        ...(collapsible ? { "aria-expanded": collapsed ? "false" : "true" } : {}),
      },
      children.length === 1 ? children[0] : children.length > 1 ? children : undefined,
    )
  );
  setToken(el, "data-layar", "pane", true);
  setToken(el, "data-layar", "slot", true);
  if (collapsible) setToken(el, "data-layar", "collapsible", true);
  if (collapsed) setToken(el, "data-layar", "collapsed", true);
  return el;
}

export { LAY_EVT };
