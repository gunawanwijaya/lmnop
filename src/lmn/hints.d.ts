/** Feature probe kind accepted by `hints.supports()`. */
export type HintSupportKind = "css" | "media" | "js";

/** Sensory, input, CSS layout, and runtime capability flags returned by `hints.features()`. */
export interface HintFeatures {
  readonly reducedMotion: boolean;
  readonly highContrast: boolean;
  readonly forcedColors: boolean;
  readonly coarsePointer: boolean;
  readonly touch: boolean;
  readonly lanes: "native" | "poly";
  readonly viewTransitions: boolean;
  readonly canvas2d: boolean;
  readonly offscreenCanvas: boolean;
  readonly resizeObserver: boolean;
  readonly intersectionObserver: boolean;
  readonly customElements: boolean;
  readonly urlPattern: boolean;
  readonly sharedMemory: boolean;
  readonly bluetooth: boolean;
  readonly usb: boolean;
  readonly serial: boolean;
  readonly hid: boolean;
  readonly wakeLock: boolean;
}

/** Stateless, SSR-safe browser capability and feature probes (`lmnop/hints`). */
export interface HintsNamespace {
  /** Return a frozen snapshot of sensory, input, CSS layout (`lanes`), and browser runtime capabilities. */
  features(): HintFeatures;
  /** SSR-safe on-demand feature probe for any CSS condition, media query, or JS/Web API path. */
  supports(kind: HintSupportKind, query: string): boolean;
}

/** Stateless browser capability and feature probes (`lmnop/hints`). */
export declare const hints: HintsNamespace;

/** Synchronous snapshot of accessibility, input, rendering, and hardware capabilities. */
export declare function features(): HintFeatures;

/** SSR-safe on-demand feature probe for any CSS condition, media query, or JS/Web API path. */
export declare function supports(kind: HintSupportKind, query: string): boolean;
