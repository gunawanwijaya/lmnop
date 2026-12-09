export type CleanupFn = () => void;

export interface Signal<T> {
  (): T;
  get(): T;
  set(next: T | ((prev: T) => T)): void;
  peek(): T;
  subscribe(fn: (value: T) => void, signal?: AbortSignal): CleanupFn;
}

export type ChildInput =
  | Node
  | string
  | number
  | boolean
  | null
  | undefined
  | Signal<any>
  | (() => unknown)
  | readonly ChildInput[];

export type SlotMap = Record<string, ChildInput>;
export type ChildrenOrSlots = ChildInput | SlotMap;

export type EventHandler<E extends Event = Event> =
  | ((event: E) => void)
  | readonly [handler: (event: E) => void, options?: AddEventListenerOptions];

export type ClassSpec =
  | string
  | readonly string[]
  | {
      add?: string | readonly string[];
      remove?: string | readonly string[];
      toggle?: readonly [Signal<boolean> | (() => boolean), string];
    };

export interface LmnAttrs {
  id?: string;
  class?: ClassSpec;
  on?: Record<string, EventHandler<any>>;
  data?: Record<string, string | number | boolean | null | undefined>;
  /** Opt out of automatic teardown when replaced or aborted (`true` = keep alive). */
  persist?: boolean;
  /** Optional external AbortSignal linked to this element's lifecycle. */
  _signal?: AbortSignal;
  /** Optional post-build hook invoked once after creation/cloning and slot binding. */
  _root?: (el: Element, ctx: { signal: AbortSignal; slots: Record<string, Element[]> }) => void;
  [attr: string]: unknown;
}

export interface MountOptions {
  /** `"replace"` (default) swaps container children; `"append"` / `"prepend"` keep existing nodes. */
  mode?: "replace" | "append" | "prepend";
  /** Opt out of tearing down previously mounted nodes (`true` = do not auto-teardown). */
  persist?: boolean;
  /** Optional external AbortSignal to trigger teardown on abort. */
  signal?: AbortSignal;
}

export type TaskInput<T> =
  | PromiseLike<T>
  | ((ctx: { signal: AbortSignal; index: number }) => PromiseLike<T> | T);

export interface AsyncOpOptions {
  /** Set `false` to opt out of auto-aborting earlier/in-flight op runs. */
  abort?: boolean;
  signal?: AbortSignal;
}

export interface IdGenerator {
  (): string;
  has(id: string): boolean;
  claim(id: string): boolean;
  release(id: string): boolean;
}

export interface LmnFn {
  <T extends Element = HTMLElement>(
    source: string | Element,
    attrs?: LmnAttrs | null,
    childrenOrSlots?: ChildrenOrSlots,
  ): T;
  mount<T extends Element = HTMLElement>(
    container: Element | string | null | undefined,
    node: T | Node,
    options?: MountOptions,
  ): T;
  id(prefix?: string): IdGenerator;
  teardown(node: Node | null | undefined): void;
}

export interface OpFn {
  <TTasks extends readonly TaskInput<any>[]>(
    ...tasks: TTasks
  ): Promise<{
    [K in keyof TTasks]: Awaited<TTasks[K] extends (...args: any[]) => infer R ? R : TTasks[K]>;
  }>;
  <TTasks extends readonly TaskInput<any>[]>(
    options: AsyncOpOptions,
    ...tasks: TTasks
  ): Promise<unknown[]>;
  signal<T>(initial: T): Signal<T>;
  abort(target?: AbortController | AbortSignal | null, reason?: unknown): void;
}

export declare const lmn: LmnFn;
export declare const op: OpFn;
