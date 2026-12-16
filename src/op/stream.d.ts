/** Stream health state tracked by `stream()`. */
export type StreamHealth = "live" | "stale" | "gap" | "closed";

/** Options for `stream()`. */
export interface StreamOptions {
  readonly staleAfterMs?: number;
  readonly pauseWhenHidden?: boolean;
  readonly signal?: AbortSignal;
}

/** Options for `StreamHandle.pipe()`. */
export interface StreamPipeOptions {
  readonly onStale?: (ts: number) => void;
  readonly onGap?: (ts: number) => void;
  readonly onClose?: () => void;
}

/** Headless stream health monitor returned by `stream()`. */
export interface StreamHandle<T = unknown> {
  readonly health: StreamHealth;
  readonly signal: AbortSignal;
  /** Feed a value into the stream (marks health `"live"` and resets the stale timer). */
  push(value: T, ts?: number): void;
  /** Explicitly mark a sequence or transport gap (`"gap"`). */
  markGap(ts?: number): void;
  /** Subscribe a consumer callback with optional stale/gap/close hooks. */
  pipe(onData: (value: T) => void, opts?: StreamPipeOptions): () => void;
  /** Close the stream and abort its internal controller. */
  close(): void;
}

/** Create a zero-DOM stream health monitor (`"live" | "stale" | "gap" | "closed"`) (`lmnop/op/stream`). */
export declare function stream<T = unknown>(
  source?: AsyncIterable<T> | null,
  opts?: StreamOptions,
): StreamHandle<T>;
