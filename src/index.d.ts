export type ChildInput =
  | Node
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly ChildInput[];

export type SlotMap = Record<string, ChildInput>;
export type ChildrenOrSlots = ChildInput | SlotMap;

export interface LmnAttrs<T extends Element = Element> {
  /** Sync or async setup callback invoked once 1:1 attributes and `[data-lmn]` slots are applied. */
  do?: (el: T, slots: Record<string, Element[]>) => unknown;
  [attr: string]: unknown;
}

export type Stateful<T extends Record<string, any> = Record<string, any>> = T & EventTarget;

export interface OpContext<TState extends Record<string, any> = Record<string, any>> {
  /** Scoped AbortSignal (cascades parent `signal` via `AbortSignal.any` and aborts when superseded). */
  readonly signal: AbortSignal;
  /** Scoped reactive state proxy backed by native `EventTarget` (`queueMicrotask`-coalesced updates). */
  readonly state: Stateful<TState>;
  /** Abort this `op` scope and detach its listeners. */
  readonly abort: (reason?: unknown) => void;
  /** Register an async promise with this `op` scope so `await op(...)` awaits it and guards `AbortError`. */
  readonly track: (promise: PromiseLike<unknown>) => void;
  /** Bind a reactive getter to an update callback scoped to the accessed `state` lifetime. */
  readonly bind: (getter: () => unknown, applyFn: (val: unknown) => void) => void;
}

export type OpTask<TResult = unknown, TState extends Record<string, any> = Record<string, any>> = (
  ctx: OpContext<TState>,
) => PromiseLike<TResult> | TResult;

export interface OpOptions<TState extends Record<string, any> = Record<string, any>> {
  /** Concurrency lane key; supersedes prior active `op` scopes sharing this key (default `"*"`). */
  key?: string;
  /** Set `false` to opt out of auto-aborting earlier scopes in the same lane. */
  abort?: boolean;
  /** External parent AbortSignal cascaded down via native `AbortSignal.any`. */
  signal?: AbortSignal;
  /** Auto-abort this scope after `timeout` milliseconds via native `AbortSignal.timeout`. */
  timeout?: number;
  /** Initial reactive state object (or parent `state` proxy to re-scope to this child lifetime). */
  state?: TState;
}

export interface LmnFn {
  <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs?: LmnAttrs<HTMLElementTagNameMap[K]> | null,
    childrenOrSlots?: ChildrenOrSlots,
  ): HTMLElementTagNameMap[K];
  <K extends keyof SVGElementTagNameMap>(
    tag: K,
    attrs?: LmnAttrs<SVGElementTagNameMap[K]> | null,
    childrenOrSlots?: ChildrenOrSlots,
  ): SVGElementTagNameMap[K];
  <T extends Element = Element>(
    targets: readonly T[],
    attrs?: LmnAttrs<T> | null,
    childrenOrSlots?: ChildrenOrSlots,
  ): T[];
  (
    source: DocumentFragment,
    attrs?: LmnAttrs<HTMLElement> | null,
    childrenOrSlots?: ChildrenOrSlots,
  ): HTMLElement;
  <T extends Element = HTMLElement>(
    source: string | T,
    attrs?: LmnAttrs<T> | null,
    childrenOrSlots?: ChildrenOrSlots,
  ): T;
}

export interface OpFn {
  /** Abort all active `op` lanes. */
  (): Promise<undefined>;
  /** Abort a specific active `op` lane (e.g. `await op({ key: "catalog" })`). */
  <TState extends Record<string, any> = Record<string, any>>(
    options: OpOptions<TState>,
  ): Promise<undefined>;
  /** Run a sync or async callback in an `op` scope with options (`key`, `state`, `signal`, `abort`). */
  <TResult, TState extends Record<string, any> = Record<string, any>>(
    options: OpOptions<TState>,
    fn: OpTask<TResult, TState>,
  ): Promise<Awaited<TResult> | undefined>;
  /** Run a sync or async callback in the default `"*"` `op` lane. */
  <TResult>(fn: OpTask<TResult>): Promise<Awaited<TResult> | undefined>;
}

export declare const lmn: LmnFn;
export declare const op: OpFn;
