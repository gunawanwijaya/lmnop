/** Global adaptive load-shedding pressure tier (`0` nominal -> `3` critical). */
export type PressureLevel = 0 | 1 | 2 | 3;

/** Execution priority lane for `a11y.frame()` callbacks. */
export type FramePriority = "high" | "normal" | "low";

/** Scheduling options for `a11y.frame()`. */
export interface FrameOptions {
  readonly priority?: FramePriority;
  readonly signal?: AbortSignal;
}

/** Reactive visibility and media-preference snapshot passed to `a11y.watch()` listeners. */
export interface WatchState {
  readonly visible: boolean;
  readonly tabVisible: boolean;
  readonly active: boolean;
  readonly reducedMotion: boolean;
  readonly highContrast: boolean;
}

/** Lifecycle options for `a11y.watch()`. */
export interface WatchOptions {
  readonly signal?: AbortSignal;
}

/** Frame-coalesced pointer coordinates relative to the watched element. */
export interface GesturePoint {
  readonly clientX: number;
  readonly clientY: number;
  readonly localX: number;
  readonly localY: number;
  readonly width: number;
  readonly height: number;
}

/** Frame-coalesced 1D/2D pan or scrub delta emitted by `a11y.gesture()`. */
export interface GesturePan {
  readonly dx: number;
  readonly dy: number;
  readonly pointerId: number;
  readonly mode: "pan" | "scrub" | "pinch";
}

/** Cursor- or pinch-anchored zoom factor emitted by `a11y.gesture()`. */
export interface GestureZoom {
  readonly factor: number;
  readonly angle: number;
  readonly localX: number;
  readonly localY: number;
  readonly width: number;
  readonly height: number;
}

/** Callback handlers for unified pointer, pinch, wheel, and keyboard gestures. */
/** Callback handlers for unified pointer, pinch, rotation, wheel, and keyboard gestures. */
export interface GestureHandlers {
  readonly onActivate?: (ev: Event, bounds: { width: number; height: number }) => void;
  readonly onMove?: (pt: GesturePoint) => void;
  readonly onLeave?: () => void;
  readonly onPan?: (pan: GesturePan) => void;
  readonly onZoom?: (zoom: GestureZoom) => void;
  readonly onKey?: (ev: KeyboardEvent) => void;
  readonly onReset?: () => void;
}

/** Configuration options for `a11y.gesture()`. */
/** Optional travel bounds and reticle tracking mode for `a11y.gesture()`. */
export interface GestureBounds {
  readonly inset?: number;
  readonly maxX?: number;
  readonly maxY?: number;
  readonly follow?: "pan" | "pointer";
}

/** Configuration options for `a11y.gesture()`. */
export interface GestureOptions {
  readonly signal?: AbortSignal;
  readonly allowDefaultWheel?: boolean;
  /** Capture 2D vertical + horizontal wheel / 2-finger trackpad scroll as pan deltas. */
  readonly wheelPan?: boolean;
  /** Minimum movement threshold (px) before queuing pan/wheel deltas (default 0). */
  readonly deadzone?: number;
  /** Optional travel clamping and follow behavior for pan/pointer motion. */
  readonly bounds?: GestureBounds;
  /** Restrict 2-finger/wheel zoom gestures to zoom only, rotate only, or both (default "all"). */
  readonly pinchMode?: "all" | "zoom" | "rotate";
  /** Optional clamped zoom scale bounds (no overflow/wrap). */
  readonly zoomBounds?: { readonly min?: number; readonly max?: number };
  /** Stop pointerdown, active pointermove, dblclick, and wheel events from bubbling to ancestor gesture targets. */
  readonly stopPropagation?: boolean;
}

/** Politeness and throttle options for `a11y.announce()`. */
export interface AnnounceOptions {
  readonly politeness?: "polite" | "assertive";
  readonly cooldownMs?: number;
}

/** Sensory, input, CSS layout, and runtime capability flags returned by `a11y.features()`. */
export interface A11yFeatures {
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

/** Point-in-time frame budget, attention, and pressure telemetry returned by `a11y.inspect()`. */
export interface A11ySnapshot {
  readonly pressure: PressureLevel;
  readonly tabVisible: boolean;
  readonly reducedMotion: boolean;
  readonly highContrast: boolean;
  readonly frameLastMs: number;
  readonly frameP95Ms: number;
  readonly frameDeferred: number;
  readonly watchedElements: number;
}

/** Shared frame-budget scheduler, attention watcher, gesture controller, and live-region announcer (`lmnop/a11y`). */
export interface A11yNamespace {
  /** Schedule an on-demand, frame-budgeted `requestAnimationFrame` callback with priority and abort support. */
  frame(task: (budgetLeftMs: number) => void, opts?: FrameOptions): () => void;
  /** Observe element intersection, document visibility, and reduced-motion/high-contrast media preferences. */
  watch(el: Element, onChange: (state: WatchState) => void, opts?: WatchOptions): () => void;
  /** Attach frame-coalesced pan, 2-finger pinch-zoom, wheel, and keyboard gesture handlers to an element. */
  gesture(el: HTMLElement, handlers: GestureHandlers, opts?: GestureOptions): () => void;
  /** Register a reparent-safe Custom Element with microtask-deferred `_teardown()` cleanup. */
  defineElement(tagName: string): void;
  /** Announce a status message through a rate-limited singleton `aria-live` region. */
  announce(text: string, opts?: AnnounceOptions): void;
  /** Get or set the global adaptive load-shedding pressure tier (`0..3`). */
  pressure(level?: PressureLevel): PressureLevel;
  /** Return a frozen snapshot of sensory, input, CSS layout (`lanes`), and browser runtime capabilities. */
  features(): A11yFeatures;
  /** SSR-safe on-demand feature probe for any CSS condition, media query, or JS/Web API path. */
  supports(kind: A11ySupportKind, query: string): boolean;
  /** Return a JSON-safe snapshot of frame timing, pressure, and watched-element telemetry. */
  inspect(): A11ySnapshot;
}

/** Layer-1 frame, attention, gesture, and accessibility coordinator (`lmnop/a11y`). */
export declare const a11y: A11yNamespace;

/** Schedule an on-demand, frame-budgeted `requestAnimationFrame` callback with priority and abort support. */
export declare function frame(
  task: (budgetLeftMs: number) => void,
  opts?: FrameOptions,
): () => void;
/** Observe element intersection, document visibility, and reduced-motion/high-contrast media preferences. */
export declare function watch(
  el: Element,
  onChange: (state: WatchState) => void,
  opts?: WatchOptions,
): () => void;
/** Attach frame-coalesced pan, 2-finger pinch-zoom, wheel, and keyboard gesture handlers to an element. */
export declare function gesture(
  el: HTMLElement,
  handlers: GestureHandlers,
  opts?: GestureOptions,
): () => void;
/** Register a reparent-safe Custom Element with microtask-deferred `_teardown()` cleanup. */
export declare function defineElement(tagName: string): void;
/** Announce a status message through a rate-limited singleton `aria-live` region. */
export declare function announce(text: string, opts?: AnnounceOptions): void;
/** Get or set the global adaptive load-shedding pressure tier (`0..3`). */
export declare function pressure(level?: PressureLevel): PressureLevel;
/** Return a frozen snapshot of sensory, input, CSS layout (`lanes`), and browser runtime capabilities. */
/** Feature probe kind accepted by `a11y.supports()`. */
export type A11ySupportKind = "css" | "media" | "js";

/** Synchronous snapshot of accessibility, input, rendering, and hardware capabilities. */
export declare function features(): A11yFeatures;

/** SSR-safe on-demand feature probe for any CSS condition, media query, or JS/Web API path. */
export function supports(kind: A11ySupportKind, query: string): boolean;
/** Return a JSON-safe snapshot of frame timing, pressure, and watched-element telemetry. */
export declare function inspect(): A11ySnapshot;
