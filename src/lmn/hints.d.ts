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

/** Pointer-adaptive positioning input for `hints.float()`. */
export interface FloatOptions {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly bounds: { readonly width: number; readonly height: number };
  readonly pointerType?: "mouse" | "pen" | "touch" | string;
  /** Offset in px for mouse/pen pointers (default `12`). */
  readonly offsetPx?: number;
  /** Vertical clearance in px above touch contact pad (default `52`). */
  readonly touchOffsetPx?: number;
  /** Minimum top headroom in px before touch suppresses downward flip and shifts laterally (default `64`). */
  readonly touchHeadroomPx?: number;
}

/** Resolved tooltip coordinates returned by `hints.float()`. */
export interface FloatPosition {
  readonly x: number;
  readonly y: number;
  readonly placement: "top" | "bottom" | "left" | "right";
}

/** Stateless, SSR-safe browser capability probes & UI positioning hints (`lmnop/lmn/hints`). */
export interface HintsNamespace {
  features(): HintFeatures;
  supports(kind: HintSupportKind, query: string): boolean;
  /** Compute viewport-clamped tooltip coordinates with mobile thumb-scrub clearance. */
  float(opts: FloatOptions): FloatPosition;
  /** Attach keyboard shortcuts to a target, ignoring editable form inputs. */
  shortcut(
    target: EventTarget,
    map: Readonly<Record<string, (ev: KeyboardEvent) => void>>,
    opts?: { readonly signal?: AbortSignal },
  ): () => void;
  /** Apply ARIA attributes (`aria-*` or `role`) cleanly to an element. */
  aria(
    el: Element,
    attrs: Readonly<Record<string, string | number | boolean | null | undefined>>,
  ): void;
}

export declare const hints: HintsNamespace;
export declare function features(): HintFeatures;
export declare function supports(kind: HintSupportKind, query: string): boolean;
export declare function float(opts: FloatOptions): FloatPosition;
export declare function shortcut(
  target: EventTarget,
  map: Readonly<Record<string, (ev: KeyboardEvent) => void>>,
  opts?: { readonly signal?: AbortSignal },
): () => void;
export declare function aria(
  el: Element,
  attrs: Readonly<Record<string, string | number | boolean | null | undefined>>,
): void;
