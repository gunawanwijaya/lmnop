// @ts-check
import { adoptCss, setToken } from "../../lmn/_shared.js";

export { setToken };

export const VIS_EVT = /* @__PURE__ */ Object.freeze({
  SELECT: "vis:select",
  HOVER: "vis:hover",
  FOLLOW: "vis:follow",
  DOMAIN: "vis:domain",
});

const DAVIS_CORE_CSS = `
@layer lmnop.core {
  @scope ([data-davis~="chart"]) to ([data-davis~="node"] > *, [data-davis~="chart"]) {
    :scope {
      display: block;
      position: relative;
      width: 100%;
      height: 100%;
      overflow: hidden;
      contain: strict;
      touch-action: pan-y;
    }
    :scope[data-davis~="graph"] {
      touch-action: none;
      overscroll-behavior: contain;
    }
    [data-davis~="layer"] {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      transform-origin: 0 0;
    }
    [data-davis~="node"] {
      position: absolute;
      inset: 0 auto auto 0;
      will-change: transform;
    }
    [data-davis~="crosshair"] {
      position: absolute;
      inset: 0 auto 0 0;
      width: 1px;
      pointer-events: none;
      background: var(--davis-scrub, #fbbf24);
      will-change: transform;
    }
    [data-davis~="tooltip"] {
      position: absolute;
      inset: 0 auto auto 0;
      pointer-events: none;
      will-change: transform;
    }
    canvas, svg {
      display: block;
      width: 100%;
      height: 100%;
    }
  }
}
`;

/** @param {Document | ShadowRoot} [root] */
export function ensureDavisCss(root) {
  adoptCss(DAVIS_CORE_CSS, root);
}
