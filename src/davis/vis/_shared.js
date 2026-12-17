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

/** @type {((mode: any, input: any, opts?: any) => any) | null} */
let mountVisImpl = null;

/** @param {(mode: any, input: any, opts?: any) => any} fn */
export function bindMountVis(fn) {
  mountVisImpl = fn;
}

/**
 * Mount a `<da-vis>` chart in `mode` via the registered visual governor.
 * @param {import("./gov.d.ts").VisMode} mode
 * @param {unknown} input
 * @param {import("./gov.d.ts").VisOptions} [opts]
 */
export function mountVisMode(mode, input, opts) {
  return /** @type {(m: any, i: any, o?: any) => any} */ (mountVisImpl)(mode, input, opts);
}

export const SELF_TAG = Symbol("davis.self");
export const INIT_CAP = 2048;
export const SELF_MAX_POINTS = 4096;
export const SERIES_PALETTE = ["#38bdf8", "#34d399", "#f472b6", "#c084fc", "#fb923c", "#22d3ee"];
