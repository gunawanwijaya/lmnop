# lmnop

[![CI](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml/badge.svg)](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/lmnop)](https://www.npmjs.com/package/lmnop)
[![Release](https://img.shields.io/github/v/release/gunawanwijaya/lmnop)](https://github.com/gunawanwijaya/lmnop/releases)
[![Brotli Budgets](https://img.shields.io/badge/brotli-%3C%3D2.2KB%20lmn%20%7C%20%3C%3D1.9KB%20op%20%7C%20%3C%3D2.2KB%20ssr%20%7C%20%3C%3D4.4KB%20layar-brightgreen)](#1-bundle-size-breakdown-bench-sizemd)
[![Coverage](https://img.shields.io/badge/V8%20coverage-%3E%3D95%25%20lines%20%26%20funcs-brightgreen)](#development--architectural-verification-exertjsonl)
[![Module](https://img.shields.io/badge/module-ESM%20%2B%20.d.ts-3178C6)](#install--package-exports)
[![Node Engine](https://img.shields.io/badge/node-%3E%3D26.0.0-339933)](#development--architectural-verification-exertjsonl)
[![Dependencies](https://img.shields.io/badge/dependencies-0-blue)](#why-lmnop-philosophy)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)

Zero-dependency, zero-VDOM DOM/SVG construction (`lmn`), scoped async/reactive state coordination (`op`), isomorphic HTML/SVG server rendering (`ssr`), declarative spatial screen stage (`lay`), and zero-DOM async state relay (`ar`) built directly on native Web APIs (`<template>`, `DOMParser`, `CustomElements`, `EventTarget`, `AbortController`, `AbortSignal.any`, `AbortSignal.timeout`, `URLPattern`, `queueMicrotask`).

- **Two-layer strictly decoupled DAG (`0` cross-imports within layers, `"sideEffects": false`):**
  - **Kernel (`src/`):** `lmnop/lmn` (browser DOM/SVG), `lmnop/op` (async concurrency + reactive state), `lmnop/ssr` (zero-DOM server HTML/SVG), or `lmnop` for all three.
  - **Spatial Stage (`layar/src/`):** `lmnop/lay` (`<lay-ar>` declarative multi-view spatial stage), `lmnop/ar` (zero-DOM reactive polling, `AsyncIterable` streaming, concurrency pool & `URLPattern` sync), or `lmnop/layar` for both.
- **1:1 deterministic parity:** Flat 1:1 HTML/SVG attributes, strict `source` validation (`TypeError` on invalid sources), strict 1:1 child array index parity (`console.warn` + empty `TextNode` on invalid array entries), and host-preserving `[data-lmn]` slot mounting.
- **Full standalone & animated SVG support:** First-class HTML, Custom Elements, SVG, SMIL animation primitives (`<animate>`, `<animateTransform>`, `<animateMotion>`), and chart filter primitives (`<feGaussianBlur>`, `<feDropShadow>`, `<feMerge>`).
- **Scale & tactile data correctness (`1,000+` panes):** $O(N)$ SSR host adoption, single `DocumentFragment` batch mounting, `dispose.mute()` self-write retention, stale in-flight beat preemption, `ar.limit(max)` FIFO concurrency shaping, and URL scheme hardening (`javascript:`/`data:`/`blob:` blocked by default).

---

## Table of Contents

1. [Why `lmnop`? (Philosophy & Two-Layer Architecture)](#why-lmnop-philosophy)
2. [Install & Package Exports](#install--package-exports)
3. [Exported Type & Runtime Definitions (`src/lmnop.d.ts` & `layar/src/layar.d.ts`)](#exported-type--runtime-definitions)
4. [Quick Start](#quick-start)
5. [`lmn` — Deep-Dive Feature & API Reference](#lmn--deep-dive-feature--api-reference)
6. [`op` — Deep-Dive Feature & API Reference](#op--deep-dive-feature--api-reference)
7. [`ssr` — Deep-Dive Feature & Hydration Reference](#ssr--deep-dive-feature--hydration-reference)
8. [`layar` (`lay` + `ar`) — Spatial Screen Stage & Async State Relay](#layar-lay--ar--spatial-screen-stage--async-state-relay)
9. [Composition Paradigms (`Patterns A–I`)](#composition-paradigms-patterns-ai)
10. [Examples](#examples)
11. [Benchmarks & Bundle Budgets](#benchmarks--bundle-budgets)
12. [Development & Architectural Verification (`.exert.jsonl`)](#development--architectural-verification-exertjsonl)
13. [NPM Scripts (`1:1` with `package.json`)](#npm-scripts-11-with-packagejson)

---

## Why `lmnop`? (Philosophy)

### 1. Thin Kernel Over Platform Primitives

Modern browsers and JavaScript runtimes ship `<template>` cloning, `DocumentFragment` batching, `DOMParser`, `CustomElements`, `ResizeObserver`, `EventTarget`, `AbortController`, `AbortSignal.any`, `AbortSignal.timeout`, `URLPattern`, and `queueMicrotask` natively. Rather than re-implementing them behind virtual DOM trees, template compilers, or synthetic event delegation, `lmnop` exposes thin, composable primitives:

- **Zero VDOM & zero diffing:** Direct element creation, cached `<template>` cloning (`importNode`), and in-place `TextNode.nodeValue` mutation keep DOM performance right around `1.0x` of hand-written `vanillajs`.
- **Zero compiler & zero build step:** Pure standard ESM with complete TypeScript declarations (`src/lmnop.d.ts` and `layar/src/layar.d.ts`).
- **1:1 transparency:** Attributes map 1:1 to `setAttribute`/`removeAttribute`. Child arrays map 1:1 to `childNodes` indices. Event listeners use native `addEventListener(type, fn, { signal })`.

### 2. Two-Layer Orthogonal Separation (Kernel + Spatial Stage)

| Layer & Module          | Environment                                         | Responsibility                                                                                                                                                                         | Cross-Imports                            |
| :---------------------- | :-------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------- |
| **Kernel: `lmnop/lmn`** | Browser / DOM realms (incl. cross-realm `<iframe>`) | Stateless HTML/SVG/SMIL/filter creation, cached markup/`<template>` cloning, `[data-lmn]` slot population, in-place `Element \| Element[]` mutation.                                   | **`0`**                                  |
| **Kernel: `lmnop/op`**  | Any JS runtime (Browser, Workers, Node)             | Isolated or keyed async lanes, cascaded `AbortSignal` + `timeout` lifetimes, standalone `op.state`/`op.bind`/`op.untrack`, `queueMicrotask` diamond batching, `Object.is` memoization. | **`0`**                                  |
| **Kernel: `lmnop/ssr`** | Node.js, Cloudflare Workers, Deno, Bun              | Zero-DOM server HTML/SVG/template serializer matching `lmn`'s signature, XSS escaping, HTML5 void-tag compliance, `[data-lmn]` preservation for client hydration.                      | **`0`**                                  |
| **Stage: `lmnop/lay`**  | Browser / DOM (`<lay-ar>` custom element)           | Declarative multi-source `LaySpec` merging, $O(N)$ SSR pane adoption, `DocumentFragment` batch mounting, CSS `--lay-view` morphing, hot `swap()`, nested stages.                       | Kernel `lmn` + `op` only (`0` to `ar`)   |
| **Stage: `lmnop/ar`**   | Any JS runtime (Browser, Workers, Node)             | Auto-tracked reactive polling & `AsyncIterable` streaming, timeout/backoff/jitter/circuit-breaker, `ar.limit(max)` concurrency pool, two-way `ar.url()` sync.                          | Kernel `op` only (`0` DOM, `0` to `lay`) |

---

## Install & Package Exports

```sh
npm install lmnop
```

<!-- exports.md -->
| Import Specifier | Runtime Entry          | Type Declarations        |
| :--------------- | :--------------------- | :----------------------- |
| `lmnop`          | `./src/lmnop.js`       | `./src/lmnop.d.ts`       |
| `lmnop/lmn`      | `./src/lmn.js`         | `./src/lmnop.d.ts`       |
| `lmnop/op`       | `./src/op.js`          | `./src/lmnop.d.ts`       |
| `lmnop/ssr`      | `./src/ssr.js`         | `./src/lmnop.d.ts`       |
| `lmnop/layar`    | `./layar/src/layar.js` | `./layar/src/layar.d.ts` |
| `lmnop/lay`      | `./layar/src/lay.js`   | `./layar/src/layar.d.ts` |
| `lmnop/ar`       | `./layar/src/ar.js`    | `./layar/src/layar.d.ts` |
<!-- /exports.md -->

---

## Exported Type & Runtime Definitions

### 1. Kernel API Contract (`1:1` with `src/lmnop.d.ts`)

<!-- definitions.md -->
| Symbol                                                                                | Kind        | Signature                                                                                                                                       | Description                                                                                                                                                        |
| :------------------------------------------------------------------------------------ | :---------- | :---------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ChildInput`                                                                          | `type`      | <code>Node &#124; SsrNode &#124; string &#124; number &#124; readonly ChildInput[]</code>                                                       | Valid child node value (<code>Node &#124; SsrNode &#124; string &#124; number &#124; readonly ChildInput[]</code>); invalid values warn and emit empty `TextNode`. |
| `SlotMap`                                                                             | `type`      | `Record<string, ChildInput>`                                                                                                                    | Plain `Record<string, ChildInput>` mapping `[data-lmn="key"]` slots to replacement children while preserving host tags.                                            |
| `ChildrenOrSlots`                                                                     | `type`      | <code>ChildInput &#124; SlotMap</code>                                                                                                          | 3rd parameter union (<code>ChildInput &#124; SlotMap</code>) accepted by `lmn()` and `ssr()`.                                                                      |
| `SlotList<T = Element>`                                                               | `type`      | `readonly T[]`                                                                                                                                  | Frozen `readonly T[]` array of matched `[data-lmn]` elements passed to `do(el, slots)`.                                                                            |
| `LmnAttrs<T = Element>`                                                               | `interface` | `{ do, [key] }`                                                                                                                                 | Flat 1:1 attribute dictionary plus optional `do(el, slots)` lifecycle callback.                                                                                    |
| `SsrNode`                                                                             | `interface` | `{ nodeType, tagName, textContent, setAttribute(), getAttribute(), removeAttribute(), append(), replaceChildren(), replaceWith(), toString() }` | Server-side DOM-compatible element/text node (`setAttribute`, `replaceChildren`, `toString`).                                                                      |
| `Stateful<T extends Record<string, any> = Record<string, any>>`                       | `type`      | `T & EventTarget`                                                                                                                               | Reactive `state` proxy intersecting `T` with native `EventTarget`.                                                                                                 |
| `OpSignalOptions`                                                                     | `interface` | `{ signal }`                                                                                                                                    | Optional signal lifecycle options for standalone `op.state()` and `op.bind()`.                                                                                     |
| `OpBindOptions`                                                                       | `interface` | `{ debounce, schedule }`                                                                                                                        | Optional lifecycle, debounce, and custom scheduling options for `bind()`.                                                                                          |
| `BindDispose`                                                                         | `interface` | `{ (), mute() }`                                                                                                                                | Disposer returned by `bind()` with `.mute(fn)` for self-writes that must not re-enqueue this binding.                                                              |
| `BindFn`                                                                              | `interface` | `{ () }`                                                                                                                                        | Overloaded `bind(getter, applyFn, opts?)` (`Object.is` derived memo) and `bind(effectFn, opts?)`, returning `BindDispose`.                                         |
| `OpContext<TState extends Record<string, any> = Record<string, any>>`                 | `interface` | `{ signal, state, abort, track, bind }`                                                                                                         | Callback context `{ signal, state, abort, track, bind }` injected into `op()` scopes.                                                                              |
| `OpTask<TResult = unknown, TState extends Record<string, any> = Record<string, any>>` | `type`      | <code>( ctx: OpContext&lt;TState&gt;, ) =&gt; PromiseLike&lt;TResult&gt; &#124; TResult</code>                                                  | Sync or async task <code>(ctx: OpContext&lt;TState&gt;) =&gt; PromiseLike&lt;TResult&gt; &#124; TResult</code>.                                                    |
| `OpOptions<TState extends Record<string, any> = Record<string, any>>`                 | `interface` | `{ key, abort, signal, timeout, state }`                                                                                                        | Concurrency & lifetime options `{ key?, abort?, signal?, timeout?, state? }`.                                                                                      |
| `LmnFn`                                                                               | `interface` | `{ () }`                                                                                                                                        | Callable signature for `lmn(source, attrs?, childrenOrSlots?)` across HTML, SVG, `#id`, markup, and `Element[]`.                                                   |
| `SsrFn`                                                                               | `interface` | `{ (), tpl() }`                                                                                                                                 | Callable signature for `ssr(source, attrs?, childrenOrSlots?)` plus `ssr.tpl()`.                                                                                   |
| `ssr.tpl`                                                                             | `method`    | <code>(id: string, markup: string &#124; null) =&gt; void</code>                                                                                | Register or clear (`null`) a server-side `#id` `<template>` or `<symbol>` markup blueprint.                                                                        |
| `OpFn`                                                                                | `interface` | `{ (), state(), bind, untrack() }`                                                                                                              | Callable overloads for `op()` lanes plus standalone `op.state()`, `op.bind()`, and `op.untrack()`.                                                                 |
| `op.state`                                                                            | `method`    | `(init?: T, options?: OpSignalOptions,) => Stateful<T>`                                                                                         | Create a standalone reactive `Stateful<T>` proxy backed by native `EventTarget` with optional `AbortSignal` cleanup.                                               |
| `op.untrack`                                                                          | `method`    | `(fn: () => TResult) => TResult`                                                                                                                | Execute `fn` without registering any `op.state()` property reads on the active reactive collector.                                                                 |
| `lmn`                                                                                 | `const`     | `LmnFn`                                                                                                                                         | Stateless DOM/SVG/template creator and in-place <code>Element &#124; Element[]</code> mutator (`lmnop/lmn`).                                                       |
| `op`                                                                                  | `const`     | `OpFn`                                                                                                                                          | Zero-DOM scoped `AbortSignal` concurrency and `queueMicrotask` reactive state coordinator (`lmnop/op`).                                                            |
| `ssr`                                                                                 | `const`     | `SsrFn`                                                                                                                                         | Zero-DOM server HTML/SVG serializer preserving `[data-lmn]` slots for client hydration (`lmnop/ssr`).                                                              |
<!-- /definitions.md -->

### 2. Spatial Stage & Relay API Contract (`1:1` with `layar/src/layar.d.ts`)

<!-- definitions-layar.md -->
| Symbol                                                                                                                                                                                                                            | Kind        | Signature                                                                                                                                                                                                                                                                      | Description                                                                                                                                                                                                                                                                        |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ArPhase`                                                                                                                                                                                                                         | `type`      | <code>"idle" &#124; "loading" &#124; "ready" &#124; "error"</code>                                                                                                                                                                                                             | Lifecycle phase for a pane's async state relay (`ar`).                                                                                                                                                                                                                             |
| `PaneStatus`                                                                                                                                                                                                                      | `interface` | `{ phase, inflight, tick, errors, latencyMs, updatedAt, error }`                                                                                                                                                                                                               | Reactive telemetry & health state attached to every pane (`ctx.status`).                                                                                                                                                                                                           |
| `ViewPaneOptions`                                                                                                                                                                                                                 | `interface` | `{ index, [key] }`                                                                                                                                                                                                                                                             | View-relative placement and custom per-view flags for a single pane.                                                                                                                                                                                                               |
| `LayViewSpec`                                                                                                                                                                                                                     | `interface` | `{ $display, [key] }`                                                                                                                                                                                                                                                          | Map of active panes in a view plus optional `$`-prefixed display token.                                                                                                                                                                                                            |
| `LayPaneSpec<TState extends Record<string, any> = Record<string, any>>`                                                                                                                                                           | `interface` | `{ use, state }`                                                                                                                                                                                                                                                               | Pane definition inside `layar.{json,js}` mapping a widget source and seed state.                                                                                                                                                                                                   |
| `LaySpec`                                                                                                                                                                                                                         | `interface` | `{ $schema, views, panes }`                                                                                                                                                                                                                                                    | Pure declarative `layar.{json,js}` manifest.                                                                                                                                                                                                                                       |
| `ScopeContext<TScope extends Record<string, any> = Record<string, any>>`                                                                                                                                                          | `interface` | `{ scope, bind, signal }`                                                                                                                                                                                                                                                      | Screen-level shared scope context passed to `$scope` handlers and `ar.url()`.                                                                                                                                                                                                      |
| `ScopeHandler<TScope extends Record<string, any> = Record<string, any>>`                                                                                                                                                          | `type`      | `( ctx: ScopeContext<TScope>, ) => void`                                                                                                                                                                                                                                       | Screen-level `$scope` initializer or synchronizer function.                                                                                                                                                                                                                        |
| `PaneContext< TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends ViewPaneOptions = ViewPaneOptions, >`                                             | `interface` | `{ id, host, state, scope, view, status, lmn, bind, signal, refresh(), emit(), on() }`                                                                                                                                                                                         | Self-contained context injected into every widget and pane handler.                                                                                                                                                                                                                |
| `LayarWidget< TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends ViewPaneOptions = ViewPaneOptions, >`                                             | `type`      | <code>(ctx: PaneContext&lt;TState, TScope, TView&gt;) =&gt; Element &#124; undefined &#124; (() =&gt; void)</code>                                                                                                                                                             | Universal contract for remote CDN widgets, inline micro-UI, or legacy wrappers.                                                                                                                                                                                                    |
| `ArRunContext< TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends ViewPaneOptions = ViewPaneOptions, > extends PaneContext<TState, TScope, TView>` | `interface` | `{ attempt }`                                                                                                                                                                                                                                                                  | Per-beat context passed to `ar(loader)` and `onError` with composite signal and attempt count.                                                                                                                                                                                     |
| `ArLoader< TRaw, TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends ViewPaneOptions = ViewPaneOptions, >`                                          | `type`      | <code>(ctx: ArRunContext&lt;TState, TScope, TView&gt;) =&gt; TRaw &#124; Promise&lt;TRaw&gt; &#124; AsyncIterable&lt;TRaw&gt;</code>                                                                                                                                           | Async loader or streaming generator consumed by `ar(loader, options)`.                                                                                                                                                                                                             |
| `ArErrorDirective`                                                                                                                                                                                                                | `type`      | <code>undefined &#124; false &#124; number</code>                                                                                                                                                                                                                              | Return value from `onError`: - `false`: halt automatic retries (circuit-breaker) until `refresh()` or a dependency changes. - `number` (> 0): override the next retry delay in ms (e.g. HTTP `Retry-After`). - `void` / `undefined`: use standard `every` * exponential `backoff`. |
| `ArOptions< TRaw, TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends ViewPaneOptions = ViewPaneOptions, >`                                         | `interface` | `{ every, timeout, debounce, backoff, jitter, immediate, background, reduce, onError }`                                                                                                                                                                                        | Heartbeat, timeout, debounce, backoff, jitter, reducer, and error recovery options for `ar`.                                                                                                                                                                                       |
| `PaneHandler< TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends ViewPaneOptions = ViewPaneOptions, >`                                             | `type`      | `(ctx: PaneContext<TState, TScope, TView>) => void`                                                                                                                                                                                                                            | Handler function attached to a pane slot inside `lay(sources, wiring)`.                                                                                                                                                                                                            |
| `ArUrlOptions`                                                                                                                                                                                                                    | `interface` | `{ history, url, passthrough }`                                                                                                                                                                                                                                                | Options for `ar.url` two-way URLPattern and query synchronization.                                                                                                                                                                                                                 |
| <code>ArUrlScope&lt;TDefaults extends Record&lt;string, string &#124; number &#124; boolean&gt;&gt;</code>                                                                                                                        | `type`      | `{ [K in keyof TDefaults]?: WidenScalar<TDefaults[K]>; } & Record<string, any>`                                                                                                                                                                                                | Inferred scope constraint produced by `ar.url(pattern, defaults)` for two-way sync.                                                                                                                                                                                                |
| `ArNamespace`                                                                                                                                                                                                                     | `interface` | `{ (), url(), limit() }`                                                                                                                                                                                                                                                       | Zero-DOM async state relay, concurrency limiter, and URL synchronizer (`lmnop/ar`).                                                                                                                                                                                                |
| `ar.url`                                                                                                                                                                                                                          | `method`    | `(pattern?: string, defaults?: TDefaults, options?: ArUrlOptions,) => ScopeHandler<ArUrlScope<TDefaults>>`                                                                                                                                                                     | Two-way URLPattern + URLSearchParams synchronizer for shared `scope`.                                                                                                                                                                                                              |
| `ar.limit`                                                                                                                                                                                                                        | `method`    | `(max?: number) => number`                                                                                                                                                                                                                                                     | Get or set the max concurrent in-flight `ar` beats across all panes (defaults to `Infinity`).                                                                                                                                                                                      |
| `LayElement<TScope extends Record<string, any> = Record<string, any>>`                                                                                                                                                            | `interface` | `{ scope, view, ready, refresh(), swap(), destroy() }`                                                                                                                                                                                                                         | Root `<lay-ar>` custom element returned synchronously by `lay(...)`.                                                                                                                                                                                                               |
| `LayWiring<TScope extends Record<string, any> = Record<string, any>>`                                                                                                                                                             | `interface` | `{ $scope, [key] }`                                                                                                                                                                                                                                                            | Screen-level wiring map passed as the 2nd argument to `lay(...)`.                                                                                                                                                                                                                  |
| `LayOptions<TScope extends Record<string, any> = Record<string, any>>`                                                                                                                                                            | `interface` | `{ view, scope, signal, resolve }`                                                                                                                                                                                                                                             | Boot options passed as the 3rd argument to `lay(...)`.                                                                                                                                                                                                                             |
| `lay`                                                                                                                                                                                                                             | `function`  | <code>&lt;TScope extends Record&lt;string, any&gt; = Record&lt;string, any&gt;&gt;( sources: string &#124; LaySpec &#124; ReadonlyArray&lt;string &#124; LaySpec&gt;, wiring?: LayWiring&lt;TScope&gt;, options?: LayOptions&lt;TScope&gt;, ): LayElement&lt;TScope&gt;</code> | Spatial stage builder (`lmnop/lay`).                                                                                                                                                                                                                                               |
| `ar`                                                                                                                                                                                                                              | `const`     | `ArNamespace`                                                                                                                                                                                                                                                                  | Zero-DOM async state relay (`lmnop/ar`).                                                                                                                                                                                                                                           |
<!-- /definitions-layar.md -->

---

## Quick Start

### 1. Standalone `lmn` (Pure DOM, Host-Preserving Slots & Animated SVG)

```js
import { lmn } from "lmnop/lmn";

const tag = lmn(
  '<div class="tag"><span class="currency" data-lmn="curr"></span><strong class="amount" data-lmn="amt"></strong></div>',
  null,
  { curr: "Rp", amt: "18.000" },
);

// In-place mutation reuses single TextNode.nodeValue (0 node allocations):
lmn(tag.querySelector(".amount"), { "data-updated": true }, "19.500");
```

### 2. Standalone `op` (Zero DOM — Browser, Web Worker, or Node.js)

```js
import { op } from "lmnop/op";

await op(
  { key: "sync-inventory", timeout: 5000, state: { status: "idle", synced: 0 } },
  async ({ state, signal, bind }) => {
    bind(
      () => `${state.status}:${state.synced}`,
      (summary) => console.log("[sync]", summary),
    );
    const res = await fetch("https://example.com/api/stock", {
      signal,
    });
    const data = await res.json();
    state.synced = data.count;
    state.status = "done";
  },
);
```

### 3. Server Rendering (`ssr` + `op`) -> Browser Hydration (`lmn` + `op`)

```js
import { op, ssr } from "lmnop";

ssr.tpl(
  "product-card",
  '<template><article class="card"><h3 data-lmn="title"></h3><strong data-lmn="price"></strong></article></template>',
);

let cardNode;
await op({ key: "req-42", timeout: 3000 }, ({ signal, track }) => {
  cardNode = ssr("#product-card", {
    id: "card-42",
    do(_el, { title, price }) {
      track(
        fetchItem(42, signal).then((item) => {
          ssr(title, null, item.name);
          ssr(price, null, item.price);
        }),
      );
    },
  });
});
const html = String(cardNode);
```

### 4. Spatial Screen Stage + Async State Relay (`lmnop/layar`)

```js
import { ar, lay } from "lmnop/layar";

ar.limit(6); // Optional global concurrency cap across all mounted panes

const stage = lay(
  {
    views: {
      ops: { $display: "grid", pill: { index: 0, showLatency: true }, feed: { index: 1 } },
      kiosk: { $display: "flex", pill: { index: 0, showLatency: false } },
    },
    panes: {
      pill: {
        state: { up: true, rps: 0 },
        use: ({ lmn, bind, state, status, view }) =>
          lmn("div", {
            do: (el) =>
              bind(() => {
                el.textContent = `${state.up ? "UP" : "DOWN"} · ${state.rps} req/s${
                  view.showLatency ? ` (${status.latencyMs}ms)` : ""
                }`;
              }),
          }),
      },
      feed: {
        state: { items: [] },
        use: ({ lmn, bind, state }) =>
          lmn("ul", {
            do: (el) =>
              bind(() => el.replaceChildren(...state.items.map((x) => lmn("li", null, x)))),
          }),
      },
    },
  },
  {
    $scope: ar.url("/d/:service", { service: "sla", window: "15m" }),
    pill: ar(
      async ({ scope, signal }) => {
        const res = await fetch(`/api/health/${scope.service}?w=${scope.window}`, { signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      },
      { every: 5_000, timeout: 3_000, debounce: 100, jitter: 0.15 },
    ),
    feed: ar(
      async function* ({ scope, signal }) {
        for await (const chunk of streamEvents(scope.service, { signal })) yield chunk;
      },
      {
        reduce: (state, chunk) => {
          state.items = [chunk, ...state.items].slice(0, 50);
        },
      },
    ),
  },
  { view: "ops" },
);

document.getElementById("app").replaceChildren(stage);
await stage.ready;
```

---

## `lmn` — Deep-Dive Feature & API Reference

```ts
lmn(source, attrs?, childrenOrSlots?) => Element | Element[]
```

- **Strict `source` forms:** HTML tag names, Custom Elements, SVG/SMIL/filter tags (`animate`, `animateTransform`, `animateMotion`, `feGaussianBlur`, `feDropShadow`, `feMerge`), `#id` (`<template>` clone, `<symbol>` `<use>` wrap, or live `Element` hydration), cached `<markup>` strings (`DOMParser`, FIFO-capped at `500`, orphan table recovery), `HTMLTemplateElement`, `SVGSymbolElement`, `DocumentFragment`, live `Element` (cross-realm `<iframe>` safe), and `Element[]` batch mutation.
- **1:1 `attrs` & `do(el, slots)`:** `string | number` sets attribute; `true` sets empty boolean attribute; `false | null | undefined` removes attribute; objects/functions (except `do`) warn and skip. 1-arg `do(el)` skips `[data-lmn]` scanning; 2-arg `do(el, slots)` harvests and consumes `[data-lmn]` into frozen `readonly Element[]` arrays.
- **Strict `1:1` children & host-preserving `SlotMap`:** Primitive text reuses `firstChild.nodeValue` in place (`0` allocations). Child arrays preserve `1:1` `childNodes` indices (warning and inserting `TextNode("")` on invalid entries, auto-cloning duplicate `Node` references). Plain `SlotMap` objects populate `[data-lmn="key"]` descendants while preserving host tags and deep-cloning `Node` values across `Element[]` batches.

---

## `op` — Deep-Dive Feature & API Reference

```ts
op(fn) | op(options, fn) | op({ key }) | op()
op.state(init?, { signal? }) | op.bind(getter, applyFn?, opts?) | op.untrack(fn)
```

- **Concurrency & cascaded lifetimes:** Isolated unkeyed scopes (`op(fn)`), keyed superseding lanes (`op({ key }, fn)` with `abort: false` opt-out), targeted lane abort (`op({ key })`), global teardown (`op()`), external `signal` composition (`AbortSignal.any`), and `timeout` (`AbortSignal.timeout`).
- **Reactive `Stateful<T>` & `BindDispose`:** `EventTarget`-backed proxies with `Object.is` write deduping, `deleteProperty` notifications, `queueMicrotask` diamond coalescing, `Object.is` 2-arg derived memoization, dynamic branch re-tracking, `dispose.mute(fn)` self-write suppression, `debounce` + custom `schedule`, per-effect batch error isolation, and a 100-pass `RangeError` cycle breaker.

---

## `ssr` — Deep-Dive Feature & Hydration Reference

```ts
ssr(source, attrs?, childrenOrSlots?) => SsrNode | SsrNode[]
ssr.tpl(id, markup | null) => void
```

- **1:1 call parity with `lmn`:** Tag names, `ssr.tpl()` `#id` `<template>`/`<symbol>` blueprints, cached `<markup>` strings (FIFO `500`), `SsrNode` mutation, and `SsrNode[]` batching.
- **XSS safety & zero-recreation hydration:** Escapes `&`, `<`, `>`, `"`, omits closing tags on HTML5 void elements, and **preserves** `[data-lmn]` attributes in serialized HTML so browser `lmn("#id", ...)` hydrates server nodes in place with zero DOM recreation.

---

## `layar` (`lay` + `ar`) — Spatial Screen Stage & Async State Relay

```ts
lay(sources, wiring?, options?) => LayElement<TScope>
ar(loader, options?) => PaneHandler
ar.url(pattern?, defaults?, options?) => ScopeHandler
ar.limit(max?) => number
```

### Architectural Decisions & Findings

- **Zero-import refresh handshake (`Symbol.for("layar.onRefresh")`):** `lmnop/ar` stays 100% zero-DOM for Web Workers and Node services while hooking automatically into `stage.refresh(paneId?)` when mounted inside `<lay-ar>`.
- **Self-write subscription retention (`dispose.mute`):** `ar` commits `ctx.state` and `ctx.status` inside `stop.mute(() => op.untrack(...))`, updating sibling UI bindings without wiping `scope` or `view` subscriptions on the active relay.
- **Lazy allocation for 1,000-pane scale:** `<lay-ar>` pre-indexes existing SSR `[data-pane]` hosts in $O(N)$, appends new panes in a single `DocumentFragment`, allocates `ctx.status` lazily on first read, and attaches `ResizeObserver` (`--lay-view`) only when `Object.keys(spec.views).length > 1`.
- **Cooperative & uncooperative timeout safety:** `ar` races `loader()` and `AsyncIterable.next()` against the composite `AbortSignal` (`raceAbort`) and guarantees `iter.return?.()` cleanup even when a generator resolves after abort.
- **Remote manifest security:** `lay` blocks `javascript:`, `data:`, and `blob:` spec/widget URLs by default, supports `options.resolve(url, kind)` allowlists, strips `__proto__`/`constructor`/`prototype` across merged manifests, and caps `moduleCache` at 128 entries (evicting transient HTTP errors automatically).

---

## Composition Paradigms (`Patterns A–I`)

- **Pattern A — Inside-Out / DOM-First (`lmn -> op`):** Stamp `<template>` shells synchronously and return `op(...)` from `do(el, slots)`.
- **Pattern B — Outside-In / Route Coordinator (`op -> lmn`):** Wrap route transitions in `op({ key: "route", timeout: 10_000 }, ...)` for atomic cancellation.
- **Pattern C — Shared State Re-Scoping:** Pass parent `state` into child `op({ state, signal })` scopes for modal/drawer lifetimes.
- **Pattern D — Keyed Typeahead / Race Cancellation:** Supersede stale search requests via `op({ key: "typeahead" }, ...)` (`0` out-of-order commits).
- **Pattern E — Isomorphic SSR -> In-Place Hydration:** Render on Node/Workers with `ssr` + `op`, hydrate existing DOM nodes in place with `lmn("#id", ...)`.
- **Pattern F — Mobile-First CSS-Driven Views (`lay`):** Toggle `--lay-view: compact | wide` in CSS `@media` queries so CSS drives pane mounting/unmounting while surviving panes preserve state.
- **Pattern G — Multi-Tenant Manifest Overlays (`lay`):** Merge `lay(["/base.layar.json", "/tenant.layar.json"], wiring)` left-to-right.
- **Pattern H — Concurrency-Capped Telemetry Wall (`lay` + `ar.limit`):** Cap global in-flight beats with `ar.limit(6)` across hundreds of polling panes.
- **Pattern I — Headless Worker / Node Relays (`op` / `ar`):** Run `lmnop/op` or `lmnop/ar` inside Web Workers or Node processes with zero DOM overhead.

---

## Examples

Six zero-build browser applications live flat under `examples/`:

- **`examples/todo.html`** — `<template>` shell (`lmn -> op`), `[data-lmn]` live slots, and reactive filtering.
- **`examples/chat.html`** — Multi-room chat with nested keyed `op` lanes and `TextNode.nodeValue` streaming.
- **`examples/chart.html`** — Standalone animated SVG chart with `<feGaussianBlur>`, `<linearGradient>`, and SMIL `<animate>`.
- **`examples/responsive.html`** — Mobile-first CSS `--lay-view` morphing (`compact` ↔ `wide`), theme switching, `stage.swap()`, and nested `LaySpec`.
- **`examples/layar-chat.html`** — Multi-room streaming chat stage using `lay` + `ar` (`AsyncIterable` + `ar.url`).
- **`examples/widgets.html`** — Telemetry dashboard loading dangling `/layar/widgets/*.js` with `ar.limit(2)`, `debounce`, and rolling 20-point preloaded SVG window.

```sh
python3 -m http.server 8080
# Browse all 6 directly at http://localhost:8080/examples/
```

---

## Benchmarks & Bundle Budgets

All tables below are generated and verified 1:1 from `node_modules/.cache/lmnop/fragments/*.md` via `scripts/sync-readme.mjs` (timings vary across hardware and browser runs; post-GC leak verdicts and bundle byte budgets are hard CI gates).

### 1. Bundle Size Breakdown (`bench-size.md`)

<!-- bench-size.md -->
| Entry                                |   Minified | Gzip (L9) |  Brotli (Q11) | Source Map |       Budget |
| :----------------------------------- | ---------: | --------: | ------------: | ---------: | -----------: |
| `lmnop/lmn` (`src/lmn.js`)           |  `5,406 B` | `2,362 B` | **`2,102 B`** | `23,475 B` | `<= 2,200 B` |
| `lmnop/op` (`src/op.js`)             |  `4,450 B` | `2,018 B` | **`1,872 B`** | `26,164 B` | `<= 1,900 B` |
| `lmnop/ssr` (`src/ssr.js`)           |  `5,768 B` | `2,409 B` | **`2,192 B`** | `23,058 B` | `<= 2,200 B` |
| `lmnop` (`src/lmnop.js`)             | `15,701 B` | `5,933 B` | **`5,343 B`** | `72,539 B` | `<= 5,450 B` |
| `lmnop/lay` (`layar/src/lay.js`)     |  `5,521 B` | `2,552 B` | **`2,297 B`** | `24,768 B` | `<= 2,600 B` |
| `lmnop/ar` (`layar/src/ar.js`)       |  `5,412 B` | `2,519 B` | **`2,276 B`** | `25,631 B` | `<= 2,300 B` |
| `lmnop/layar` (`layar/src/layar.js`) | `10,966 B` | `4,691 B` | **`4,248 B`** | `50,317 B` | `<= 4,400 B` |
<!-- /bench-size.md -->

### 2. Krausest-Style Keyed Table vs. Vanilla JS (`bench-krausest.md`)

<!-- bench-krausest.md -->
| Operation          | lmnop (ms) | vanillajs (ms) | Ratio (lmnop/vanilla) |
| :----------------- | ---------: | -------------: | --------------------: |
| `create1k`         |    `35.40` |        `35.30` |               `1.00x` |
| `replace1k`        |    `26.00` |        `21.70` |               `1.20x` |
| `partialUpdate`    |     `3.30` |         `4.00` |               `0.83x` |
| `selectRow`        |     `1.60` |         `6.30` |               `0.25x` |
| `swapRows`         |    `18.20` |        `18.60` |               `0.98x` |
| `removeRow`        |    `18.90` |        `18.10` |               `1.04x` |
| `append1k`         |    `32.00` |        `31.20` |               `1.03x` |
| `clear`            |     `3.90` |        `14.90` |               `0.26x` |
| `create10k`        |   `269.80` |       `190.50` |               `1.42x` |
| **Geometric mean** |          — |              — |           **`0.77x`** |
<!-- /bench-krausest.md -->

### 3. Standalone `op` Reactivity & Concurrency (`bench-op.md`)

<!-- bench-op.md -->
| Workload                                 |          Throughput |   Elapsed | Check                         |
| :--------------------------------------- | ------------------: | --------: | :---------------------------- |
| 1. Wide fan-out (1->1000 x 50)           |   `2,950,997 upd/s` | `16.9 ms` | `sink=1275000`                |
| 2. Diamond coalescing (4->1 x 2000)      |   `468,571 ticks/s` |  `4.3 ms` | `evals=2000/2000, last=20000` |
| 3. Dynamic branch switch (5000 ticks)    | `1,002,461 ticks/s` |  `5.0 ms` | `last=5000`                   |
| 4. Scope create/bind/abort (5000)        |     `176,482 ops/s` | `28.3 ms` | `heapDelta=-2.34 MiB`         |
| 5. Keyed race storm (5000 ops, 4 lanes)  |     `157,403 ops/s` | `31.8 ms` | `stale=0`                     |
| 6. Derived memo skip (1000 x 100)        |   `3,162,744 chk/s` | `31.6 ms` | `applies=199/199`             |
| 7. Standalone state/bind/dispose (10000) |     `885,927 ops/s` | `11.3 ms` | `heapDelta=19.92 MiB`         |
<!-- /bench-op.md -->

### 4. Standalone `ssr` Serialization & Async Hydration (`bench-ssr.md`)

<!-- bench-ssr.md -->
| Workload                                  |          Throughput |   Elapsed | Check             |
| :---------------------------------------- | ------------------: | --------: | :---------------- |
| 1. Template table render (1000 rows x 10) |    `189,728 rows/s` | `52.7 ms` | `bytes=135,703`   |
| 2. Clean text tree (10,000 nodes)         | `2,198,402 nodes/s` |  `4.5 ms` | `bytes=648,899`   |
| 3. XSS-escaped tree (10,000 nodes)        |   `721,111 nodes/s` | `13.9 ms` | `bytes=1,238,899` |
| 4. Async op + ssr track() (2,000 reqs)    |     `144,234 req/s` | `13.9 ms` | `bytes=105`       |
<!-- /bench-ssr.md -->

### 5. Standalone `ar` Async State Relay & Pool (`bench-ar.md`)

<!-- bench-ar.md -->
| Workload                                     |         Throughput |   Elapsed | Check                |
| :------------------------------------------- | -----------------: | --------: | :------------------- |
| 1. Cold hydrate + commit (1,000 panes)       |   `49,610 panes/s` | `20.2 ms` | `last=999`           |
| 2. Pool-shaped refresh (500 panes, limit=16) |   `71,881 beats/s` |  `7.0 ms` | `peakInflight=16/16` |
| 3. AsyncIterable stream (2,500 chunks)       | `754,946 chunks/s` |  `3.3 ms` | `final=2500`         |
| 4. ar.url parse & coerce (2,000 cycles)      |     `71,711 ops/s` | `27.9 ms` | `limit=50`           |
<!-- /bench-ar.md -->

### 6. Headless Chromium CDP: Kernel `lmn` + `op` (`bench-cdp.md`)

<!-- bench-cdp.md -->
| Phase                                 |       Throughput |    Elapsed |  Nodes | Listeners | HeapUsed | Layouts |
| :------------------------------------ | ---------------: | ---------: | -----: | --------: | -------: | ------: |
| 0. Baseline (idle)                    |                — |          — |      7 |         0 | 0.52 MiB |       0 |
| 1. Burst prepend (25,000 rows)        |  `27,406 rows/s` | `912.2 ms` | 175008 |         0 | 1.06 MiB |       1 |
| 2. async do(el) stream (100,000 rows) | `709,723 rows/s` | `140.9 ms` |  35008 |         1 | 1.09 MiB |       2 |
| 3. State + do() click (10,000x10)     |  `713,776 upd/s` | `140.1 ms` |  20007 |     10001 | 6.57 MiB |       1 |
| 4. Async race storm (2,500 ops)       |   `37,651 ops/s` |  `66.4 ms` |      8 |         3 | 0.80 MiB |       2 |
| 5. Post-teardown + GC                 |                — |          — |      7 |         0 | 0.78 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`
<!-- /bench-cdp.md -->

### 7. Headless Chromium CDP: Spatial Stage `lay` + `ar` (`bench-lay-cdp.md`)

<!-- bench-lay-cdp.md -->
| Phase                        |        Throughput |   Elapsed | Nodes | Listeners | HeapUsed | Layouts |
| :--------------------------- | ----------------: | --------: | ----: | --------: | -------: | ------: |
| 0. Baseline (idle)           |                 — |         — |     6 |         0 | 0.57 MiB |       0 |
| 1. Mount stage (1,000 panes) |  `35,461 panes/s` | `28.2 ms` |  3008 |      3002 | 3.78 MiB |       1 |
| 2. Scope fan-out (1,000x10)  |   `487,805 upd/s` | `20.5 ms` | 13008 |      3002 | 5.23 MiB |       1 |
| 3. View morph (1,000 -> 500) | `123,457 panes/s` |  `8.1 ms` | 13009 |      3002 | 6.97 MiB |       0 |
| 4. ar race storm (500 ops)   |    `43,860 ops/s` | `11.4 ms` | 13012 |      4513 | 7.03 MiB |       1 |
| 5. Post-teardown + GC        |                 — |         — |     6 |         0 | 0.81 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`
<!-- /bench-lay-cdp.md -->

---

## Development & Architectural Verification (`.exert.jsonl`)

Requires **Node.js >= 26** and a local Chrome/Chromium binary for real-browser CDP coverage and benchmarks. Repository invariants are enforced on `pre-commit`, `commit-msg`, `pre-push`, and CI via `.exert.jsonl` + `scripts/hooks.mjs`:

- **`X01` Two-Layer Zero-Dep DAG:** `0` runtime dependencies in `package.json`, `0` cross-imports inside kernel (`src/{lmn,op,ssr}.js`) or stage (`layar/src/{lay,ar}.js`), zero-DOM `layar/src/ar.js`, and dangling zero-import `layar/widgets/*.js`.
- **`X02` Browser-Safe Sources:** `src/*.js` and `layar/src/*.js` never reference `node:*` builtins, `process`, or `Buffer`.
- **`X03` Brotli Budgets & External Maps:** `lmnop <= 5,450 B`, `lmn <= 2,200 B`, `op <= 1,900 B`, `ssr <= 2,200 B`, `layar <= 4,400 B`, `lay <= 2,600 B`, `ar <= 2,300 B` (minified + Brotli Q11) with external `.map` files under `node_modules/.cache/lmnop/bundle/`.
- **`X04` Dual-Runtime V8 Coverage:** `>= 95%` lines, `>= 95%` functions, and `>= 90%` branches across Node V8 (`src/op.js`, `src/ssr.js`, `layar/src/ar.js`) and parallel 2-tab headless Chromium CDP V8 (`src/lmn.js`, `layar/src/lay.js`).
- **`X05` Formatting, LF & Single-Config TS 7:** LF-only line endings, Biome lint/format clean, and strict `tsc -p tsconfig.json` across `src/`, `layar/`, `scripts/`, and `tests/` (including real browser ESM test/benchmark modules).
- **`X06` SHA-Pinned Workflows:** External GitHub Actions pinned to 40-char commit SHAs matching the latest stable SemVer tag (`npm run actions:check`).
- **`X07` Clean Workspace Root:** All ephemeral bundles, maps, and markdown fragments stay isolated under `node_modules/.cache/lmnop/`.
- **`X08` 1:1 Living Documentation:** `README.md` named markers (`<!-- *.md -->`), Brotli budget badge, and `.exert.jsonl` `X03` rule match `package.json`, `src/lmnop.d.ts`, `layar/src/layar.d.ts`, `tests/node-all-size.bench.mjs`, and benchmark fragments 1:1.

---

## NPM Scripts (`1:1` with `package.json`)

<!-- scripts.md -->
| Script                    | Command                                                                                                                                                                                                                                                                                    |
| :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm install` (`prepare`) | `node scripts/hooks.mjs install`                                                                                                                                                                                                                                                           |
| `npm run format`          | `biome check --write .`                                                                                                                                                                                                                                                                    |
| `npm run lint`            | `biome check .`                                                                                                                                                                                                                                                                            |
| `npm run lint:fix`        | `biome check --write .`                                                                                                                                                                                                                                                                    |
| `npm run typecheck`       | `tsc -p tsconfig.json`                                                                                                                                                                                                                                                                     |
| `npm run sync`            | `node scripts/sync-readme.mjs --write`                                                                                                                                                                                                                                                     |
| `npm run verify`          | `node scripts/hooks.mjs verify`                                                                                                                                                                                                                                                            |
| `npm run test`            | `node --test tests/node-*.test.mjs tests/cdp-*.test.mjs`                                                                                                                                                                                                                                   |
| `npm run test:cov`        | `node --test --experimental-test-coverage --test-coverage-include="src/op.js" --test-coverage-include="src/ssr.js" --test-coverage-include="layar/src/ar.js" --test-coverage-lines=95 --test-coverage-functions=95 --test-coverage-branches=90 tests/node-*.test.mjs tests/cdp-*.test.mjs` |
| `npm run size`            | `node tests/node-all-size.bench.mjs`                                                                                                                                                                                                                                                       |
| `npm run bench`           | `node tests/cdp-all.bench.mjs`                                                                                                                                                                                                                                                             |
| `npm run bench:node`      | `node tests/node-all.bench.mjs`                                                                                                                                                                                                                                                            |
| `npm run bench:krausest`  | `node tests/cdp-lmnop-krausest.bench.mjs`                                                                                                                                                                                                                                                  |
| `npm run bench:all`       | `npm run size && npm run bench:node && npm run bench && npm run bench:krausest && npm run sync`                                                                                                                                                                                            |
| `npm run check`           | `npm run lint && npm run typecheck && npm run test:cov && npm run size && npm run verify`                                                                                                                                                                                                  |
| `npm run actions:pin`     | `node scripts/check-actions.mjs --write`                                                                                                                                                                                                                                                   |
| `npm run actions:check`   | `node scripts/check-actions.mjs`                                                                                                                                                                                                                                                           |
| `npm run ci`              | `npm run actions:check && npm run check && npm run bench:node && npm run bench`                                                                                                                                                                                                            |
<!-- /scripts.md -->

## License

MIT
