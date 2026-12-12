declare const SSR_NODE: unique symbol;

/** Opaque server-rendered node; mutate via `ssr(node, attrs, content)` and serialize via `String(node)`. */
export interface SsrNode {
  readonly [SSR_NODE]: true;
  /** Serialize this node and its descendants to escaped HTML/SVG. */
  toString(): string;
}

/** Valid server child value (`SsrNode`, string, number, or nested array); invalid entries warn and emit empty text. */
export type SsrTree = SsrNode | string | number | readonly SsrTree[];

/** Plain map populating `[data-lmn="key"]` descendants while preserving `data-lmn` for client hydration. */
export type SsrMap = Record<string, SsrTree>;

/** Flat 1:1 server attribute dictionary (`do` is accepted for isomorphic parity and ignored on the server). */
export interface SsrAttrs {
  /** Accepted for isomorphic call-site compatibility and ignored during 1-pass SSR. */
  do?: (...args: any[]) => unknown;
  [attr: string]: unknown;
}

/** Callable signature for `ssr(source, attrs?, content?)` plus `ssr.tpl()` and `ssr.stream()`. */
export interface SsrFn {
  (targets: readonly SsrNode[], attrs?: SsrAttrs | null, content?: SsrTree | SsrMap): SsrNode[];
  (source: string | SsrNode, attrs?: SsrAttrs | null, content?: SsrTree | SsrMap): SsrNode;
  /** Register or clear (`null`) a server-side `#id` `<template>` or `<symbol>` markup blueprint. */
  tpl(id: string, markup: string | null): void;
  /** Stream progressive HTML string chunks from `SsrNode`, strings, Promises, functions, or AsyncIterables. */
  stream(input: unknown): AsyncGenerator<string, void, undefined>;
}

/** Zero-DOM 1-pass server HTML/SVG serializer preserving `[data-lmn]` for client hydration (`lmnop/ssr`). */
export declare const ssr: SsrFn;

/** Isomorphic alias of `ssr` for swapping `lmnop/dom` <-> `lmnop/ssr` with `import { lmn }`. */
export declare const lmn: SsrFn;
