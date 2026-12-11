/** Valid child node value (`Node | SsrNode | string | number | readonly ChildInput[]`); invalid values warn and emit empty `TextNode`. */
export type ChildInput = Node | SsrNode | string | number | readonly ChildInput[];

/** Plain `Record<string, ChildInput>` mapping `[data-lmn="key"]` slots to replacement children while preserving host tags. */
export type SlotMap = Record<string, ChildInput>;

/** 3rd parameter union (`ChildInput | SlotMap`) accepted by `lmn()` and `ssr()`. */
export type ChildrenOrSlots = ChildInput | SlotMap;

/** Frozen `readonly T[]` array of matched `[data-lmn]` elements passed to `do(el, slots)`. */
export type SlotList<T = Element> = readonly T[];

/** Flat 1:1 attribute dictionary plus optional `do(el, slots)` lifecycle callback. */
export interface LmnAttrs<T = Element> {
  /** Sync or async setup callback invoked once 1:1 attributes and `[data-lmn]` slots are applied. */
  do?: (el: T, slots: Readonly<Record<string, SlotList<T>>>) => unknown;
  [attr: string]: unknown;
}

/** Server-side DOM-compatible element/text node (`setAttribute`, `replaceChildren`, `toString`). */
export interface SsrNode {
  readonly nodeType: number;
  readonly tagName: string;
  textContent: string;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  append(...nodes: unknown[]): void;
  replaceChildren(...nodes: unknown[]): void;
  replaceWith(...nodes: unknown[]): void;
  toString(): string;
}

/** Reactive `state` proxy intersecting `T` with native `EventTarget`. */
export type Stateful<T extends Record<string, any> = Record<string, any>> = T & EventTarget;

/** Optional signal lifecycle options for standalone `op.state()` and `op.bind()`. */
export interface OpSignalOptions {
  /** External AbortSignal that automatically disposes listeners or reactive bindings on abort. */
  signal?: AbortSignal;
}

/** Optional lifecycle, debounce, and custom scheduling options for `bind()`. */
export interface OpBindOptions extends OpSignalOptions {
  /** Trailing debounce delay in ms for reactive re-evaluations (initial evaluation remains synchronous). */
  debounce?: number;
  /** Custom scheduler invoked in a coalesced microtask instead of running the effect immediately. */
  schedule?: (run: () => void) => void;
}

/** Disposer returned by `bind()` with `.mute(fn)` for self-writes that must not re-enqueue this binding. */
export interface BindDispose {
  (): void;
  /** Execute `fn` synchronously while suppressing reactive re-triggers for this binding only. */
  mute<TResult>(fn: () => TResult): TResult;
}

/** Overloaded `bind(getter, applyFn, opts?)` (`Object.is` derived memo) and `bind(effectFn, opts?)`, returning `BindDispose`. */
export interface BindFn {
  /** Track `op.state()` properties read inside `getter` and invoke `applyFn` when the derived result changes (`Object.is`). */
  <TVal>(getter: () => TVal, applyFn: (val: TVal) => void, options?: OpBindOptions): BindDispose;
  /** Run an auto-tracked reactive effect synchronously and coalesce subsequent triggers via `queueMicrotask`. */
  (effectFn: () => void, options?: OpBindOptions): BindDispose;
}

/** Callback context `{ signal, state, abort, track, bind }` injected into `op()` scopes. */
export interface OpContext<TState extends Record<string, any> = Record<string, any>> {
  /** Scoped AbortSignal (cascades parent `signal` via `AbortSignal.any` and aborts when superseded). */
  readonly signal: AbortSignal;
  /** Scoped reactive state proxy backed by native `EventTarget` (`queueMicrotask`-coalesced updates). */
  readonly state: Stateful<TState>;
  /** Abort this `op` scope and detach its listeners. */
  readonly abort: (reason?: unknown) => void;
  /** Register an async promise with this `op` scope so `await op(...)` awaits it and guards `AbortError`. */
  readonly track: (promise: PromiseLike<unknown>) => void;
  /** Bind a reactive getter + apply callback (or 1-arg reactive effect) scoped to this lane and accessed `state` lifetimes. */
  readonly bind: BindFn;
}

/** Sync or async task `(ctx: OpContext<TState>) => PromiseLike<TResult> | TResult`. */
export type OpTask<TResult = unknown, TState extends Record<string, any> = Record<string, any>> = (
  ctx: OpContext<TState>,
) => PromiseLike<TResult> | TResult;

/** Concurrency & lifetime options `{ key?, abort?, signal?, timeout?, state? }`. */
export interface OpOptions<TState extends Record<string, any> = Record<string, any>> {
  /** Concurrency lane key; supersedes prior active `op` scopes sharing this key. Omit for an isolated scope. */
  key?: string;
  /** Set `false` to opt out of auto-aborting earlier scopes sharing `key`. */
  abort?: boolean;
  /** External parent AbortSignal cascaded down via native `AbortSignal.any`. */
  signal?: AbortSignal;
  /** Auto-abort this scope after `timeout` milliseconds via native `AbortSignal.timeout`. */
  timeout?: number;
  /** Initial reactive state object (or parent `state` proxy to re-scope to this child lifetime). */
  state?: TState;
}

/** Callable signature for `lmn(source, attrs?, childrenOrSlots?)` across HTML, SVG, `#id`, markup, and `Element[]`. */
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

/** Callable signature for `ssr(source, attrs?, childrenOrSlots?)` plus `ssr.tpl()`. */
export interface SsrFn {
  (
    targets: readonly SsrNode[],
    attrs?: LmnAttrs<SsrNode> | null,
    childrenOrSlots?: ChildrenOrSlots,
  ): SsrNode[];
  (
    source: string | SsrNode,
    attrs?: LmnAttrs<SsrNode> | null,
    childrenOrSlots?: ChildrenOrSlots,
  ): SsrNode;
  /** Register or clear (`null`) a server-side `#id` `<template>` or `<symbol>` markup blueprint. */
  tpl(id: string, markup: string | null): void;
}

/** Callable overloads for `op()` lanes plus standalone `op.state()`, `op.bind()`, and `op.untrack()`. */
export interface OpFn {
  /** Abort all active `op` scopes (both keyed lanes and isolated unkeyed scopes). */
  (): Promise<undefined>;
  /** Abort a specific active `op` lane (e.g. `await op({ key: "catalog" })`). */
  <TState extends Record<string, any> = Record<string, any>>(
    options: OpOptions<TState>,
  ): Promise<undefined>;
  /** Run a sync or async callback in an `op` scope with options (`key`, `state`, `signal`, `timeout`, `abort`). */
  <TResult, TState extends Record<string, any> = Record<string, any>>(
    options: OpOptions<TState>,
    fn: OpTask<TResult, TState>,
  ): Promise<Awaited<TResult> | undefined>;
  /** Run a sync or async callback in an isolated `op` scope. */
  <TResult>(fn: OpTask<TResult>): Promise<Awaited<TResult> | undefined>;
  /** Create a standalone reactive `Stateful<T>` proxy backed by native `EventTarget` with optional `AbortSignal` cleanup. */
  state<T extends Record<string, any> = Record<string, any>>(
    init?: T,
    options?: OpSignalOptions,
  ): Stateful<T>;
  /** Standalone auto-tracked reactive binding (`op.bind(fn, opts?)` or `op.bind(getter, applyFn, opts?)`), returning `dispose()`. */
  bind: BindFn;
  /** Execute `fn` without registering any `op.state()` property reads on the active reactive collector. */
  untrack<TResult>(fn: () => TResult): TResult;
}

/** Stateless DOM/SVG/template creator and in-place `Element | Element[]` mutator (`lmnop/lmn`). */
export declare const lmn: LmnFn;

/** Zero-DOM scoped `AbortSignal` concurrency and `queueMicrotask` reactive state coordinator (`lmnop/op`). */
export declare const op: OpFn;

/** Zero-DOM server HTML/SVG serializer preserving `[data-lmn]` slots for client hydration (`lmnop/ssr`). */
export declare const ssr: SsrFn;
