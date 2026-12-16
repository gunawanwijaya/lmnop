/** Cached content-box and device-pixel-box dimensions emitted by `resize()`. */
export interface ResizeBox {
  readonly width: number;
  readonly height: number;
  readonly dprWidth: number;
  readonly dprHeight: number;
}

/** Lifecycle options for `resize()`. */
export interface ResizeOptions {
  readonly signal?: AbortSignal;
}

/** Observe an element through a singleton `ResizeObserver` caching CSS and device-pixel dimensions (`lmnop/lmn/resize`). */
export declare function resize(
  el: Element,
  onResize: (box: ResizeBox) => void,
  opts?: ResizeOptions,
): () => void;
