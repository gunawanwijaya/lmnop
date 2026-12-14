/** Frame-coalesced pointer coordinates relative to the watched element. */
export interface GesturePoint {
  readonly clientX: number;
  readonly clientY: number;
  readonly localX: number;
  readonly localY: number;
  readonly width: number;
  readonly height: number;
}

/** Frame-coalesced 1D/2D pan or scrub delta emitted by `gesture()`. */
export interface GesturePan {
  readonly dx: number;
  readonly dy: number;
  readonly pointerId: number;
  readonly mode: "pan" | "scrub" | "pinch";
}

/** Cursor- or pinch-anchored zoom factor emitted by `gesture()`. */
export interface GestureZoom {
  readonly factor: number;
  readonly angle: number;
  readonly localX: number;
  readonly localY: number;
  readonly width: number;
  readonly height: number;
}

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

/** Optional travel bounds and reticle tracking mode for `gesture()`. */
export interface GestureBounds {
  readonly inset?: number;
  readonly maxX?: number;
  readonly maxY?: number;
  readonly follow?: "pan" | "pointer";
}

/** Configuration options for `gesture()`. */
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

/** Attach frame-coalesced pan, 2-finger pinch-zoom/rotate, wheel, and keyboard gesture handlers to an element (`lmnop/gesture`). */
export declare function gesture(
  el: HTMLElement,
  handlers: GestureHandlers,
  opts?: GestureOptions,
): () => void;
