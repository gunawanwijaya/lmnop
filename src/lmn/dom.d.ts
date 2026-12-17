/** Valid browser child value (`Node`, string, number, or nested array); invalid entries warn and emit empty `TextNode`. */
export type LmnNode = Node | string | number | readonly LmnNode[];

/** Plain map populating `[data-lmn="key"]` descendants while preserving host tags. */
export type LmnMap = Record<string, LmnNode>;

/** Frozen `readonly T[]` map of matched `[data-lmn]` elements exposed as `ctx.slots`. */
export type LmnTargets<T extends Element = Element> = Readonly<Record<string, readonly T[]>>;

/** Scoped lifecycle context passed to `do({ el, on, fx, signal, evt, slots })`. */
export interface LmnDoContext<T extends Element = Element> {
  readonly el: T;
  readonly slots: LmnTargets<T>;
  readonly signal: AbortSignal;
  on<K extends keyof HTMLElementEventMap>(
    type: K,
    handler: (ev: HTMLElementEventMap[K]) => void,
    opts?: AddEventListenerOptions,
  ): () => void;
  on(
    type: string,
    handler: EventListenerOrEventListenerObject,
    opts?: AddEventListenerOptions,
  ): () => void;
  fx(cleanup: () => void): () => void;
  evt<D = unknown>(name: string, detail?: D, init?: CustomEventInit<D>): boolean;
}

/** Single `do` callback receiving `LmnDoContext`. Returned cleanup functions auto-register with `fx()`. */
export type LmnDoFn<T extends Element = Element> = (ctx: LmnDoContext<T>) => unknown;

/** Flat 1:1 attribute dictionary plus optional `do({ el, on, fx, signal, evt, slots })` lifecycle callback. */
export interface LmnAttrs<T extends Element = Element> {
  do?: LmnDoFn<T> | ReadonlyArray<LmnDoFn<T> | false | null | undefined>;
  [attr: string]: unknown;
}

/** Politeness and throttle options for `lmn.announce()`. */
export interface AnnounceOptions {
  readonly politeness?: "polite" | "assertive";
  readonly cooldown?: number;
}

/** Callable signature for `lmn(source, attrs?, content?)` plus `list`, `define`, `announce`, and `dispose`. */
export interface LmnFn {
  <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs?: LmnAttrs<HTMLElementTagNameMap[K]> | null,
    content?: LmnNode | LmnMap,
  ): HTMLElementTagNameMap[K];
  <K extends keyof SVGElementTagNameMap>(
    tag: K,
    attrs?: LmnAttrs<SVGElementTagNameMap[K]> | null,
    content?: LmnNode | LmnMap,
  ): SVGElementTagNameMap[K];
  <T extends Element = Element>(
    targets: readonly T[],
    attrs?: LmnAttrs<T> | null,
    content?: LmnNode | LmnMap,
  ): T[];
  (
    source: DocumentFragment,
    attrs?: LmnAttrs<HTMLElement> | null,
    content?: LmnNode | LmnMap,
  ): HTMLElement;
  <T extends Element = HTMLElement>(
    source: string | T,
    attrs?: LmnAttrs<T> | null,
    content?: LmnNode | LmnMap,
  ): T;
  list<TItem, TParent extends Element = Element, TRow extends Element = Element>(
    parent: TParent,
    items: readonly TItem[],
    keyFn: (item: TItem, index: number) => unknown,
    createFn: (item: TItem, index: number) => TRow,
    updateFn?: (el: TRow, item: TItem, index: number) => void,
  ): TParent;
  define(tagName: string): void;
  announce(text: string, opts?: AnnounceOptions): void;
  /** Abort the active `do` lifecycle controller on `el`, tearing down all `on()` and `fx()` hooks. */
  dispose(el: Element): void;
}

/** Stateless DOM/SVG/template creator and in-place `Element | Element[]` mutator (`lmnop/lmn`). */
export declare const lmn: LmnFn;

/** Alias of `lmn` for `lmnop/lmn/dom` consumers. */
export declare const dom: LmnFn;
