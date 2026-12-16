/** Blueprint accepted by `template()`: an `HTMLTemplateElement` or a factory `() => Element`. */
export type TemplateBlueprint<T extends Element = HTMLElement> = HTMLTemplateElement | (() => T);

/** Keyed DOM node pool returned by `template()`. */
export interface TemplatePool<T extends Element = HTMLElement> {
  /** Acquire an existing node for `key`, reuse a recycled node, or clone a fresh blueprint. */
  acquire(key: string): T;
  /** Release a keyed node back into the idle pool (detached from its parent if connected). */
  release(key: string): void;
  /** Reconcile active keys against `keys`, releasing any keys absent from `keys`. */
  retain(keys: Iterable<string>): void;
  /** Read the currently active node for `key`, if any. */
  get(key: string): T | undefined;
  /** Number of currently active keyed nodes. */
  readonly active: number;
  /** Number of idle recycled nodes waiting in the pool. */
  readonly idle: number;
  /** Release all active and idle nodes. */
  clear(): void;
}

/** Create a keyed DOM blueprint cloner and node recycler (`lmnop/lmn/template`). */
export declare function template<T extends Element = HTMLElement>(
  blueprint: TemplateBlueprint<T>,
  opts?: { readonly maxIdle?: number },
): TemplatePool<T>;
