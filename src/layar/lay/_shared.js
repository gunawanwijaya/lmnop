// @ts-check
import { adoptCss, setToken } from "../../lmn/_shared.js";

export { setToken };

export const LAY_EVT = /* @__PURE__ */ Object.freeze({
  CHANGE: "lay:change",
  COLLAPSE: "lay:collapse",
  DRAGSTART: "lay:dragstart",
  DRAGEND: "lay:dragend",
});

const LAYAR_CORE_CSS = `
@property --lay-x { syntax: "<length>"; inherits: false; initial-value: 0px; }
@property --lay-y { syntax: "<length>"; inherits: false; initial-value: 0px; }
@property --lay-w { syntax: "<length>"; inherits: false; initial-value: 0px; }
@property --lay-h { syntax: "<length>"; inherits: false; initial-value: 0px; }

@layer lmnop.core {
  @scope ([data-layar~="stage"]) to ([data-layar~="slot"], [data-layar~="stage"]) {
    :scope {
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
      contain: strict;
    }
    :scope[data-layar~="dragging"] [data-layar~="pane"] {
      pointer-events: none;
      user-select: none;
    }
    [data-layar~="pane"], [data-layar~="sash"], [data-layar~="junction"] {
      position: absolute;
      inset: 0 auto auto 0;
      transform: translate3d(var(--lay-x), var(--lay-y), 0);
      width: var(--lay-w);
      height: var(--lay-h);
      box-sizing: border-box;
    }
    @media (pointer: coarse) {
      [data-layar~="sash"][data-layar~="col"] { min-width: max(20px, 1.25rem); }
      [data-layar~="sash"][data-layar~="row"] { min-height: max(20px, 1.25rem); }
      [data-layar~="junction"] {
        min-width: max(24px, 1.5rem);
        min-height: max(24px, 1.5rem);
      }
    }
  }
}
`;

/** @param {Document | ShadowRoot} [root] */
export function ensureLayarCss(root) {
  adoptCss(LAYAR_CORE_CSS, root);
}
