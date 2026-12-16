/** Valid browser child value (`Node`, string, number, or nested array); invalid entries warn and emit empty `TextNode`. */
export type LmnNode = Node | string | number | readonly LmnNode[];

/** Plain map populating `[data-lmn="key"]` descendants while preserving host tags. */
export type LmnMap = Record<string, LmnNode>;

/** Frozen `readonly T[]` array of matched `[data-lmn]` elements passed to `do(el, targets)`. */
export type LmnTargets<T extends Element = Element> = Readonly<Record<string, readonly T[]>>;

/** Flat 1:1 attribute dictionary plus optional `do(el, targets)` lifecycle callback. */
export interface LmnAttrs<T extends Element = Element> {
  /** Sync or async setup callback invoked once 1:1 attributes and `[data-lmn]` targets are applied. */
  do?:
    | ((el: T, targets: LmnTargets<T>) => unknown)
    | ReadonlyArray<((el: T, targets: LmnTargets<T>) => unknown) | false | null | undefined>;
  [attr: string]: unknown;
}

/** Politeness and throttle options for `lmn.announce()`. */
export interface AnnounceOptions {
  readonly politeness?: "polite" | "assertive";
  readonly cooldownMs?: number;
}

/** Callable signature for `lmn(source, attrs?, content?)` plus `lmn.list()`, `lmn.define()`, and `lmn.announce()`. */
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
  /** Reconcile keyed child elements inside `parent` with minimal DOM moves (head/tail + LIS) and preserved focus. */
  list<TItem, TParent extends Element = Element, TRow extends Element = Element>(
    parent: TParent,
    items: readonly TItem[],
    keyFn: (item: TItem, index: number) => unknown,
    createFn: (item: TItem, index: number) => TRow,
    updateFn?: (el: TRow, item: TItem, index: number) => void,
  ): TParent;
  /** Register a reparent-safe Custom Element with microtask-deferred `_teardown()` cleanup. */
  define(tagName: string): void;
  /** Announce a status message through a rate-limited singleton `aria-live` region. */
  announce(text: string, opts?: AnnounceOptions): void;
}

/** Stateless DOM/SVG/template creator and in-place `Element | Element[]` mutator (`lmnop/dom`). */
export declare const lmn: LmnFn;
