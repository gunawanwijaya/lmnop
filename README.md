# lmnop

[![CI](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml/badge.svg)](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/lmnop)](https://www.npmjs.com/package/lmnop)
[![Release](https://img.shields.io/github/v/release/gunawanwijaya/lmnop/releases)](https://github.com/gunawanwijaya/lmnop/releases)
[![Brotli Budgets](https://img.shields.io/badge/brotli-%3C%3D16.35KB%20lmnop%20%7C%20%3C%3D13.2KB%20layar%20%7C%20%3C%3D114KB%20davis-brightgreen)](#1-bundle-size-breakdown-bench-sizemd)
[![Coverage](https://img.shields.io/badge/V8%20coverage-98.0%25%20Node%20%7C%2099.1%25%20CDP-brightgreen)](./QUALITY.md)
[![Module](https://img.shields.io/badge/module-ESM%20%2B%20.d.ts-3178C6)](#install--package-exports)
[![Node Engine](https://img.shields.io/badge/node-%3E%3D26.0.0-339933)](#development--architectural-verification-exertjsonl)
[![Dependencies](https://img.shields.io/badge/dependencies-0-blue)](#why-lmnop-philosophy)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)

Zero-dependency, zero-VDOM DOM/SVG construction (`lmn`), scoped async/reactive state coordination (`op`), isomorphic HTML/SVG server rendering (`ssr`), and frame-budgeted attention/gesture/live-region coordination (`a11y`) built directly on native Web APIs (`<template>`, `DOMParser`, `CustomElements`, `EventTarget`, `AbortController`, `AbortSignal.any`, `AbortSignal.timeout`, `IntersectionObserver`, `ResizeObserver`, `queueMicrotask`).

### Suite At-a-Glance (Brotli, Coverage & Kernel Dependencies)

| Suite & Manual                                    | Subpaths                            | Kernel Imports (`X01`)                             | Brotli Q11 (Actual / Budget)                                        | V8 Coverage Gate (Actual)                                  |
| :------------------------------------------------ | :---------------------------------- | :------------------------------------------------- | :------------------------------------------------------------------ | :--------------------------------------------------------- |
| **Kernel (`src/`)** _(this doc)_                  | `lmnop`, `dom`, `op`, `ssr`, `a11y` | `0` external (`dom`/`ssr` -> `./lmn.js`)           | **`12.11 KB`** / `<= 16.35 KB` (`dom 4.10`, `op 2.26`, `a11y 4.12`) | `>= 95%` (**`97.1–100.0%`** Node · **`98.7%`** CDP)        |
| **Spatial Stage ([`layar/`](./layar/README.md))** | `layar`, `lay`, `ar`                | `lay` -> `dom` + `op` + `a11y` · `ar` -> `op` only | **`5.14 KB`** / `<= 13.20 KB` (`lay 3.49`, `ar 1.97`)               | `>= 95%` (**`100.0%`** `lay` CDP · **`97.7%`** `ar` Node)  |
| **Data & Vis ([`davis/`](./davis/README.md))**    | `davis`, `da`, `vis`                | `da` -> `op` only · `vis` -> `dom` + `a11y`        | **`28.89 KB`** / `<= 114.00 KB` (`da 11.39`, `vis 18.42`)           | `>= 95%` (**`95.8–99.8%`** `da` · **`98.5–100.0%`** `vis`) |

- **1:1 deterministic parity:** Flat 1:1 HTML/SVG attributes, strict `source` validation (`TypeError` on invalid sources), strict 1:1 child array index parity (`console.warn` + empty `TextNode` on invalid array entries), and host-preserving `[data-lmn]` slot mounting.
- **Full standalone & animated SVG support:** First-class HTML, Custom Elements, SVG, SMIL animation primitives (`<animate>`, `<animateTransform>`, `<animateMotion>`), and chart filter primitives (`<feGaussianBlur>`, `<feDropShadow>`, `<feMerge>`).
- **Live demos & audit ledger:** Run `python3 -m http.server 8080` and open [`examples/index.html`](./examples/index.html). Full coverage & benchmark ledger lives in [`QUALITY.md`](./QUALITY.md).

---

## Table of Contents

1. [Why `lmnop`? (Philosophy & DAG)](#why-lmnop-philosophy)
2. [Install & Package Exports](#install--package-exports)
3. [Quick Start (`lmn`, `op`, `ssr`)](#quick-start)
4. [Exported Kernel API Contract (`src/lmnop.d.ts`)](#exported-kernel-api-contract-11-with-srclmnopdts)
5. [`lmn` — Kernel DOM, SVG & Slot Specification](#lmn--kernel-dom-svg--slot-specification)
6. [`op` — Kernel Concurrency & Reactive State Specification](#op--kernel-concurrency--reactive-state-specification)
7. [`ssr` — Kernel Server Serialization & Hydration Specification](#ssr--kernel-server-serialization--hydration-specification)
8. [`a11y` — Kernel Frame Budget, Attention, Gesture & Live-Region Specification](#a11y--kernel-frame-budget-attention-gesture--live-region-specification)
9. [Layer-2 Suites: `layar` & `davis`](#layer-2-suites-layar--davis)
10. [API Design Rationale & Trade-Offs (Pros & Cons)](#api-design-rationale--trade-offs-pros--cons)
11. [Composition Paradigms (`Patterns A–E`)](#composition-paradigms-patterns-ae)
12. [Known Limitations & Operational Boundaries](#known-limitations--operational-boundaries)
13. [Roadmap](#roadmap)
14. [Benchmarks & Bundle Budgets](#benchmarks--bundle-budgets)
15. [Development & Architectural Verification (`.exert.jsonl`)](#development--architectural-verification-exertjsonl)
16. [License](#license)

---

## Why `lmnop`? (Philosophy)

### 1. Thin Kernel Over Platform Primitives

Modern browsers and JavaScript runtimes ship `<template>` cloning, `DocumentFragment` batching, `DOMParser`, `CustomElements`, `EventTarget`, `AbortController`, `AbortSignal.any`, `AbortSignal.timeout`, and `queueMicrotask` natively in C++/Rust. Most UI stacks re-implement those mechanisms in userland behind virtual DOM trees, bespoke template compilers, and synthetic event delegation.

`lmnop` takes the opposite architectural bet:

- **Zero VDOM & zero diffing:** Direct element creation, cached `<template>` cloning (`importNode`), and in-place `TextNode.nodeValue` mutation keep DOM throughput right around hand-written `vanillajs` (`1.02x` geometric mean on Krausest table operations).
- **Zero compiler & zero build step required:** Standard ESM with complete TypeScript declarations (`src/lmnop.d.ts`). What you write executes directly in browsers, Web Workers, and Node.js.
- **1:1 platform transparency:** Attributes map 1:1 to `setAttribute`/`removeAttribute`. Child arrays map 1:1 to `childNodes` indices. Event listeners use native `addEventListener(type, fn, { signal })`. Cancellation uses native `AbortSignal`.

### 2. Two-Layer Orthogonal DAG & Kernel Dependency Graph

DOM construction, reactive concurrency, server HTML serialization, spatial multi-pane layout orchestration, and streaming data/visualization are organized as a strict two-layer Directed Acyclic Graph (enforced on every commit via `.exert.jsonl` rule `X01`):

```text
  ┌──────────────────────────────┐    ┌──────────────────────────────┐
  │    Layer 2: Spatial Stage    │    │   Layer 2: Data Visualizer   │
  │           (layar/)           │    │           (davis/)           │
  │                              │    │                              │
  │  lmnop/lay         lmnop/ar  │    │  lmnop/vis        lmnop/da   │
  │ (dom+op+a11y)    (op, 0 DOM) │    │ (dom+a11y)       (op, 0 DOM) │
  └──────┬────────────────┬──────┘    └──────┬────────────────┬──────┘
         │                │                  │                │
         ▼                ▼                  ▼                ▼
  ┌──────────────────────────────────────────────────────────────────┐
  │                     Layer 1: Kernel (src/)                       │
  │                                                                  │
  │  lmnop/dom     lmnop/ssr      lmnop/op       lmnop/a11y          │
  │ (./lmn.js)    (./lmn.js)    (0 imports)     (0 imports)          │
  └──────────────────────────────────────────────────────────────────┘
```

| Module                    | Runtime Realm                                       | Kernel Imports (`src/`) | Peer / Cross-Layer Imports | Zero-DOM Safe? |
| :------------------------ | :-------------------------------------------------- | :---------------------- | :------------------------- | :------------- |
| **`lmnop/op`**            | Any JS runtime (Browser, Workers, Node)             | **`0`**                 | **`0`**                    | Yes            |
| **`lmnop/a11y`**          | Browser / DOM & headless realms                     | **`0`**                 | **`0`**                    | Yes (degrades) |
| **`lmnop/dom`**           | Browser / DOM realms (incl. cross-realm `<iframe>`) | `./lmn.js`              | **`0`**                    | Browser DOM    |
| **`lmnop/ssr`**           | Node.js, Cloudflare Workers, Deno, Bun              | `./lmn.js`              | **`0`**                    | Yes            |
| **`lmnop/ar`** (`layar`)  | Any JS runtime (Browser, Workers, Node)             | `src/op.js`             | **`0`** (`0` to `lay`)     | Yes            |
| **`lmnop/lay`** (`layar`) | Browser / DOM (`<lay-ar>` custom element)           | `dom`, `op`, `a11y`     | **`0`** (`0` to `ar`)      | Browser DOM    |
| **`lmnop/da`** (`davis`)  | Any JS runtime (Browser, Workers, Node)             | `src/op.js`             | **`0`** (`0` to `vis`)     | Yes            |
| **`lmnop/vis`** (`davis`) | Browser / DOM (`<da-vis>` custom element)           | `src/dom.js`, `a11y.js` | **`0`** (`0` to `da`)      | Browser DOM    |
| **`extensions/*/*.js`**   | App / Static ESM (excluded from npm tarball)        | **`0`** (injected)      | **`0`**                    | Per extension  |

Because `package.json` declares `"sideEffects": false` and isolated subpath exports, importing `lmnop/op`, `lmnop/ar`, or `lmnop/da` in a Worker or Node service pulls **0 bytes** of `dom`, `ssr`, `lay`, or `vis`.

---

## Install & Package Exports

```sh
npm install lmnop
```

<!-- doc-exports.md -->
| Import Specifier              | Runtime Entry              | Type Declarations        |
| :---------------------------- | :------------------------- | :----------------------- |
| `lmnop`                       | `./src/lmnop.js`           | `./src/lmnop.d.ts`       |
| `lmnop/dom`                   | `./src/dom.js`             | `./src/dom.d.ts`         |
| `lmnop/op`                    | `./src/op.js`              | `./src/op.d.ts`          |
| `lmnop/ssr`                   | `./src/ssr.js`             | `./src/ssr.d.ts`         |
| `lmnop/a11y`                  | `./src/a11y.js`            | `./src/a11y.d.ts`        |
| `lmnop/layar`                 | `./layar/src/layar.js`     | `./layar/src/layar.d.ts` |
| `lmnop/lay`                   | `./layar/src/lay.js`       | `./layar/src/layar.d.ts` |
| `lmnop/ar`                    | `./layar/src/ar.js`        | `./layar/src/layar.d.ts` |
| `lmnop/layar.css`             | `./layar/styles/layar.css` | `—`                      |
| `lmnop/davis`                 | `./davis/src/davis.js`     | `./davis/src/davis.d.ts` |
| `lmnop/da`                    | `./davis/src/da.js`        | `./davis/src/davis.d.ts` |
| `lmnop/vis`                   | `./davis/src/vis.js`       | `./davis/src/davis.d.ts` |
| `lmnop/davis.css`             | `./davis/styles/davis.css` | `—`                      |
| `lmnop/schemas/layar.v1.json` | `./schemas/layar.v1.json`  | `—`                      |
| `lmnop/schemas/davis.v1.json` | `./schemas/davis.v1.json`  | `—`                      |
<!-- /doc-exports.md -->

For zero-build browser applications, map subpaths with a standard HTML `<script type="importmap">`:

```html
<script type="importmap">
{
  "imports": {
    "lmnop": "/node_modules/lmnop/src/lmnop.js",
    "lmnop/dom": "/node_modules/lmnop/src/dom.js",
    "lmnop/op": "/node_modules/lmnop/src/op.js",
    "lmnop/ssr": "/node_modules/lmnop/src/ssr.js",
    "lmnop/a11y": "/node_modules/lmnop/src/a11y.js"
  }
}
</script>
```

---

## Quick Start

### 1. Standalone `lmn` (Pure DOM, Host-Preserving Slots & Animated SVG)

```js
import { lmn } from "lmnop/dom";

const tag = lmn(
  '<div class="tag"><span class="currency" data-lmn="curr"></span><strong class="amount" data-lmn="amt"></strong></div>',
  null,
  { curr: "Rp", amt: "18.000" },
);

lmn(tag.querySelector(".amount"), { "data-updated": true }, "19.500");

const spinner = lmn("svg", { viewBox: "0 0 40 40", width: 24, height: 24 }, [
  lmn(
    "circle",
    { cx: 20, cy: 20, r: 16, fill: "none", stroke: "currentColor", "stroke-width": 4 },
    [
      lmn("animateTransform", {
        attributeName: "transform",
        type: "rotate",
        from: "0 20 20",
        to: "360 20 20",
        dur: "0.9s",
        repeatCount: "indefinite",
      }),
    ],
  ),
]);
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
// --- Server (Node.js / Cloudflare Worker) ---
import { op, ssr } from "lmnop";

ssr.tpl(
  "product-card",
  '<template><article class="card"><h3 data-lmn="title"></h3><strong data-lmn="price"></strong></article></template>',
);

const cardNode = await op({ key: "req-42", timeout: 3000 }, async ({ signal }) => {
  const item = await fetchItem(42, signal);
  return ssr("#product-card", { id: "card-42" }, { title: item.name, price: item.price });
});
const html = String(cardNode);
```

```js
// --- Browser Hydration (Adopts Existing Server DOM Nodes) ---
import { lmn, op } from "lmnop";

lmn("#card-42", {
  "data-hydrated": true,
  do(_el, { price }) {
    return op({ state: { qty: 1 } }, ({ state, bind }) => {
      bind(
        () => `Rp ${(18_000 * state.qty).toLocaleString("id-ID")}`,
        (formatted) => lmn(price, null, formatted),
      );
    });
  },
});
```

---

## Exported Kernel API Contract (`1:1` with `src/lmnop.d.ts`)

_(Layer-2 API contracts live in [`layar/README.md`](./layar/README.md) and [`davis/README.md`](./davis/README.md).)_

<!-- doc-definitions-lmnop.md -->
| Symbol                                                                                | Kind        | Signature                                                                                                                                                                                                                                       | Description                                                                                                                                                              |
| :------------------------------------------------------------------------------------ | :---------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LmnNode`                                                                             | `type`      | <code>Node &#124; string &#124; number &#124; readonly LmnNode[]</code>                                                                                                                                                                         | Valid browser child value (`Node`, string, number, or nested array); invalid entries warn and emit empty `TextNode`.                                                     |
| `LmnMap`                                                                              | `type`      | `Record<string, LmnNode>`                                                                                                                                                                                                                       | Plain map populating `[data-lmn="key"]` descendants while preserving host tags.                                                                                          |
| `LmnTargets<T extends Element = Element>`                                             | `type`      | `Readonly<Record<string, readonly T[]>>`                                                                                                                                                                                                        | Frozen `readonly T[]` array of matched `[data-lmn]` elements passed to `do(el, targets)`.                                                                                |
| `LmnAttrs<T extends Element = Element>`                                               | `interface` | `{ do, [key] }`                                                                                                                                                                                                                                 | Flat 1:1 attribute dictionary plus optional `do(el, targets)` lifecycle callback.                                                                                        |
| `LmnFn`                                                                               | `interface` | `{ (), list() }`                                                                                                                                                                                                                                | Callable signature for `lmn(source, attrs?, content?)` plus `lmn.list()` keyed reconciler.                                                                               |
| `lmn.list`                                                                            | `method`    | `(parent: TParent, items: readonly TItem[], keyFn: (item: TItem, index: number) => unknown, createFn: (item: TItem, index: number) => TRow, updateFn?: (el: TRow, item: TItem, index: number) => void,) => TParent`                             | Reconcile keyed child elements inside `parent` with minimal DOM moves (head/tail + LIS) and preserved focus.                                                             |
| `lmn`                                                                                 | `const`     | `LmnFn`                                                                                                                                                                                                                                         | Stateless DOM/SVG/template creator and in-place <code>Element &#124; Element[]</code> mutator (`lmnop/dom`).                                                             |
| `Stateful<T extends Record<string, any> = Record<string, any>>`                       | `type`      | `T & EventTarget`                                                                                                                                                                                                                               | Reactive `state` proxy intersecting `T` with native `EventTarget`.                                                                                                       |
| `OpSignalOptions`                                                                     | `interface` | `{ signal }`                                                                                                                                                                                                                                    | Optional signal lifecycle options for standalone `op.state()`, `op.computed()`, and `op.bind()`.                                                                         |
| `OpBindOptions`                                                                       | `interface` | `{ debounce, schedule }`                                                                                                                                                                                                                        | Optional lifecycle, debounce, and custom scheduling options for `bind()`.                                                                                                |
| `ComputedSignal<TVal = unknown>`                                                      | `interface` | `{ (), dispose() }`                                                                                                                                                                                                                             | Pull-memoized derived signal getter `() => TVal` with manual `.dispose()` cleanup.                                                                                       |
| `BindDispose`                                                                         | `interface` | `{ (), mute() }`                                                                                                                                                                                                                                | Disposer returned by `bind()` with `.mute(fn)` for self-writes that must not re-enqueue this binding.                                                                    |
| `BindFn`                                                                              | `interface` | `{ () }`                                                                                                                                                                                                                                        | Overloaded `bind(getter, applyFn, opts?)` (`Object.is` derived memo) and `bind(effectFn, opts?)`, returning `BindDispose`.                                               |
| `OpContext<TState extends Record<string, any> = Record<string, any>>`                 | `interface` | `{ signal, state, abort, track, bind, computed() }`                                                                                                                                                                                             | Callback context `{ signal, state, abort, track, bind, computed }` injected into `op()` scopes.                                                                          |
| `OpTask<TResult = unknown, TState extends Record<string, any> = Record<string, any>>` | `type`      | <code>( ctx: OpContext&lt;TState&gt;, ) =&gt; PromiseLike&lt;TResult&gt; &#124; TResult</code>                                                                                                                                                  | Sync or async task <code>(ctx: OpContext&lt;TState&gt;) =&gt; PromiseLike&lt;TResult&gt; &#124; TResult</code>.                                                          |
| `OpOptions<TState extends Record<string, any> = Record<string, any>>`                 | `interface` | `{ key, abort, signal, timeout, state }`                                                                                                                                                                                                        | Concurrency & lifetime options `{ key?, abort?, signal?, timeout?, state? }`.                                                                                            |
| `OpFn`                                                                                | `interface` | `{ (), state(), bind, computed(), untrack() }`                                                                                                                                                                                                  | Callable overloads for `op()` lanes plus standalone `op.state()`, `op.bind()`, `op.computed()`, and `op.untrack()`.                                                      |
| `op.state`                                                                            | `method`    | `(init?: T, options?: OpSignalOptions,) => Stateful<T>`                                                                                                                                                                                         | Create a standalone reactive `Stateful<T>` proxy backed by native `EventTarget` with optional `AbortSignal` cleanup.                                                     |
| `op.computed`                                                                         | `method`    | `(getter: () => TVal, options?: OpSignalOptions) => ComputedSignal<TVal>`                                                                                                                                                                       | Create a pull-memoized reactive derived signal `() => TVal` with optional `AbortSignal` cleanup.                                                                         |
| `op.untrack`                                                                          | `method`    | `(fn: () => TResult) => TResult`                                                                                                                                                                                                                | Execute `fn` without registering any `op.state()` property reads on the active reactive collector.                                                                       |
| `op`                                                                                  | `const`     | `OpFn`                                                                                                                                                                                                                                          | Zero-DOM scoped `AbortSignal` concurrency and `queueMicrotask` reactive state coordinator (`lmnop/op`).                                                                  |
| `SsrNode`                                                                             | `interface` | `{ [key], toString() }`                                                                                                                                                                                                                         | Opaque server-rendered node; mutate via `ssr(node, attrs, content)` and serialize via `String(node)`.                                                                    |
| `SsrTree`                                                                             | `type`      | <code>SsrNode &#124; string &#124; number &#124; readonly SsrTree[]</code>                                                                                                                                                                      | Valid server child value (`SsrNode`, string, number, or nested array); invalid entries warn and emit empty text.                                                         |
| `SsrMap`                                                                              | `type`      | `Record<string, SsrTree>`                                                                                                                                                                                                                       | Plain map populating `[data-lmn="key"]` descendants while preserving `data-lmn` for client hydration.                                                                    |
| `SsrAttrs`                                                                            | `interface` | `{ do, [key] }`                                                                                                                                                                                                                                 | Flat 1:1 server attribute dictionary (`do` is accepted for isomorphic parity and ignored on the server).                                                                 |
| `SsrFn`                                                                               | `interface` | `{ (), tpl(), stream() }`                                                                                                                                                                                                                       | Callable signature for `ssr(source, attrs?, content?)` plus `ssr.tpl()` and `ssr.stream()`.                                                                              |
| `lmn.tpl`                                                                             | `method`    | <code>(id: string, markup: string &#124; null) =&gt; void</code>                                                                                                                                                                                | Register or clear (`null`) a server-side `#id` `<template>` or `<symbol>` markup blueprint.                                                                              |
| `lmn.stream`                                                                          | `method`    | `(input: unknown) => AsyncGenerator<string, void, undefined>`                                                                                                                                                                                   | Stream progressive HTML string chunks from `SsrNode`, strings, Promises, functions, or AsyncIterables.                                                                   |
| `ssr`                                                                                 | `const`     | `SsrFn`                                                                                                                                                                                                                                         | Zero-DOM 1-pass server HTML/SVG serializer preserving `[data-lmn]` for client hydration (`lmnop/ssr`).                                                                   |
| `lmn`                                                                                 | `const`     | `SsrFn`                                                                                                                                                                                                                                         | Isomorphic alias of `ssr` for swapping `lmnop/dom` <-> `lmnop/ssr` with `import { lmn }`.                                                                                |
| `PressureLevel`                                                                       | `type`      | <code>0 &#124; 1 &#124; 2 &#124; 3</code>                                                                                                                                                                                                       | Global adaptive load-shedding pressure tier (`0` nominal -> `3` critical).                                                                                               |
| `FramePriority`                                                                       | `type`      | <code>"high" &#124; "normal" &#124; "low"</code>                                                                                                                                                                                                | Execution priority lane for `a11y.frame()` callbacks.                                                                                                                    |
| `FrameOptions`                                                                        | `interface` | `{ priority, signal }`                                                                                                                                                                                                                          | Scheduling options for `a11y.frame()`.                                                                                                                                   |
| `WatchState`                                                                          | `interface` | `{ visible, tabVisible, active, reducedMotion, highContrast }`                                                                                                                                                                                  | Reactive visibility and media-preference snapshot passed to `a11y.watch()` listeners.                                                                                    |
| `WatchOptions`                                                                        | `interface` | `{ signal }`                                                                                                                                                                                                                                    | Lifecycle options for `a11y.watch()`.                                                                                                                                    |
| `GesturePoint`                                                                        | `interface` | `{ clientX, clientY, localX, localY, width, height }`                                                                                                                                                                                           | Frame-coalesced pointer coordinates relative to the watched element.                                                                                                     |
| `GesturePan`                                                                          | `interface` | `{ dx, dy, pointerId, mode }`                                                                                                                                                                                                                   | Frame-coalesced 1D/2D pan or scrub delta emitted by `a11y.gesture()`.                                                                                                    |
| `GestureZoom`                                                                         | `interface` | `{ factor, angle, localX, localY, width, height }`                                                                                                                                                                                              | Cursor- or pinch-anchored zoom factor emitted by `a11y.gesture()`.                                                                                                       |
| `GestureHandlers`                                                                     | `interface` | `{ onActivate, onMove, onLeave, onPan, onZoom, onKey, onReset }`                                                                                                                                                                                | Callback handlers for unified pointer, pinch, wheel, and keyboard gestures. _/ /_* Callback handlers for unified pointer, pinch, rotation, wheel, and keyboard gestures. |
| `GestureBounds`                                                                       | `interface` | `{ inset, maxX, maxY, follow }`                                                                                                                                                                                                                 | Configuration options for `a11y.gesture()`. _/ /_* Optional travel bounds and reticle tracking mode for `a11y.gesture()`.                                                |
| `GestureOptions`                                                                      | `interface` | `{ signal, allowDefaultWheel, wheelPan, deadzone, bounds, pinchMode, zoomBounds, stopPropagation }`                                                                                                                                             | Configuration options for `a11y.gesture()`.                                                                                                                              |
| `AnnounceOptions`                                                                     | `interface` | `{ politeness, cooldownMs }`                                                                                                                                                                                                                    | Politeness and throttle options for `a11y.announce()`.                                                                                                                   |
| `A11yFeatures`                                                                        | `interface` | `{ reducedMotion, highContrast, forcedColors, coarsePointer, touch, lanes, viewTransitions, canvas2d, offscreenCanvas, resizeObserver, intersectionObserver, customElements, urlPattern, sharedMemory, bluetooth, usb, serial, hid, wakeLock }` | Sensory, input, CSS layout, and runtime capability flags returned by `a11y.features()`.                                                                                  |
| `A11ySnapshot`                                                                        | `interface` | `{ pressure, tabVisible, reducedMotion, highContrast, frameLastMs, frameP95Ms, frameDeferred, watchedElements }`                                                                                                                                | Point-in-time frame budget, attention, and pressure telemetry returned by `a11y.inspect()`.                                                                              |
| `A11yNamespace`                                                                       | `interface` | `{ frame(), watch(), gesture(), defineElement(), announce(), pressure(), features(), supports(), inspect() }`                                                                                                                                   | Shared frame-budget scheduler, attention watcher, gesture controller, and live-region announcer (`lmnop/a11y`).                                                          |
| `a11y.frame`                                                                          | `method`    | `(task: (budgetLeftMs: number) => void, opts?: FrameOptions) => () => void`                                                                                                                                                                     | Schedule an on-demand, frame-budgeted `requestAnimationFrame` callback with priority and abort support.                                                                  |
| `a11y.watch`                                                                          | `method`    | `(el: Element, onChange: (state: WatchState) => void, opts?: WatchOptions) => () => void`                                                                                                                                                       | Observe element intersection, document visibility, and reduced-motion/high-contrast media preferences.                                                                   |
| `a11y.gesture`                                                                        | `method`    | `(el: HTMLElement, handlers: GestureHandlers, opts?: GestureOptions) => () => void`                                                                                                                                                             | Attach frame-coalesced pan, 2-finger pinch-zoom, wheel, and keyboard gesture handlers to an element.                                                                     |
| `a11y.defineElement`                                                                  | `method`    | `(tagName: string) => void`                                                                                                                                                                                                                     | Register a reparent-safe Custom Element with microtask-deferred `_teardown()` cleanup.                                                                                   |
| `a11y.announce`                                                                       | `method`    | `(text: string, opts?: AnnounceOptions) => void`                                                                                                                                                                                                | Announce a status message through a rate-limited singleton `aria-live` region.                                                                                           |
| `a11y.pressure`                                                                       | `method`    | `(level?: PressureLevel) => PressureLevel`                                                                                                                                                                                                      | Get or set the global adaptive load-shedding pressure tier (`0..3`).                                                                                                     |
| `a11y.features`                                                                       | `method`    | `() => A11yFeatures`                                                                                                                                                                                                                            | Return a frozen snapshot of sensory, input, CSS layout (`lanes`), and browser runtime capabilities.                                                                      |
| `a11y.supports`                                                                       | `method`    | `(kind: A11ySupportKind, query: string) => boolean`                                                                                                                                                                                             | SSR-safe on-demand feature probe for any CSS condition, media query, or JS/Web API path.                                                                                 |
| `a11y.inspect`                                                                        | `method`    | `() => A11ySnapshot`                                                                                                                                                                                                                            | Return a JSON-safe snapshot of frame timing, pressure, and watched-element telemetry.                                                                                    |
| `a11y`                                                                                | `const`     | `A11yNamespace`                                                                                                                                                                                                                                 | Layer-1 frame, attention, gesture, and accessibility coordinator (`lmnop/a11y`).                                                                                         |
| `frame`                                                                               | `function`  | `( task: (budgetLeftMs: number) => void, opts?: FrameOptions, ): () => void`                                                                                                                                                                    | Schedule an on-demand, frame-budgeted `requestAnimationFrame` callback with priority and abort support.                                                                  |
| `watch`                                                                               | `function`  | `( el: Element, onChange: (state: WatchState) => void, opts?: WatchOptions, ): () => void`                                                                                                                                                      | Observe element intersection, document visibility, and reduced-motion/high-contrast media preferences.                                                                   |
| `gesture`                                                                             | `function`  | `( el: HTMLElement, handlers: GestureHandlers, opts?: GestureOptions, ): () => void`                                                                                                                                                            | Attach frame-coalesced pan, 2-finger pinch-zoom, wheel, and keyboard gesture handlers to an element.                                                                     |
| `defineElement`                                                                       | `function`  | `(tagName: string): void`                                                                                                                                                                                                                       | Register a reparent-safe Custom Element with microtask-deferred `_teardown()` cleanup.                                                                                   |
| `announce`                                                                            | `function`  | `(text: string, opts?: AnnounceOptions): void`                                                                                                                                                                                                  | Announce a status message through a rate-limited singleton `aria-live` region.                                                                                           |
| `pressure`                                                                            | `function`  | `(level?: PressureLevel): PressureLevel`                                                                                                                                                                                                        | Get or set the global adaptive load-shedding pressure tier (`0..3`).                                                                                                     |
| `A11ySupportKind`                                                                     | `type`      | <code>"css" &#124; "media" &#124; "js"</code>                                                                                                                                                                                                   | Return a frozen snapshot of sensory, input, CSS layout (`lanes`), and browser runtime capabilities. _/ /_* Feature probe kind accepted by `a11y.supports()`.             |
| `features`                                                                            | `function`  | `(): A11yFeatures`                                                                                                                                                                                                                              | Synchronous snapshot of accessibility, input, rendering, and hardware capabilities.                                                                                      |
| `supports`                                                                            | `function`  | `(kind: A11ySupportKind, query: string): boolean`                                                                                                                                                                                               | SSR-safe on-demand feature probe for any CSS condition, media query, or JS/Web API path.                                                                                 |
| `inspect`                                                                             | `function`  | `(): A11ySnapshot`                                                                                                                                                                                                                              | Return a JSON-safe snapshot of frame timing, pressure, and watched-element telemetry.                                                                                    |
<!-- /doc-definitions-lmnop.md -->

---

## `lmn` — Kernel DOM, SVG & Slot Specification

```ts
lmn(source, attrs?, childrenOrSlots?) => Element | Element[]
lmn.list(parent, items, keyFn, createFn, updateFn?) => parent
```

### 1. All 12 `source` Resolution Modes

`lmn` validates `source` strictly: passing `undefined`, `null`, `""`, whitespace-only strings, numbers, booleans, Symbols, functions, or plain objects throws a `TypeError` immediately.

| `source` Input                        | Example                                                          | Mode                   | Runtime Behavior                                                                                                                                                        |
| :------------------------------------ | :--------------------------------------------------------------- | :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **HTML tag name**                     | `lmn("div")`, `lmn("button")`                                    | **Create**             | Calls `doc.createElement(tag)` and appends normalized children.                                                                                                         |
| **Custom Element tag**                | `lmn("lay-ar")`, `lmn("x-card")`                                 | **Create**             | Standard `doc.createElement(tag)`, triggering registered `customElements` upgrades.                                                                                     |
| **SVG / SMIL / Filter tag**           | `lmn("svg")`, `lmn("animateTransform")`, `lmn("feGaussianBlur")` | **Create (SVG NS)**    | Recognizes 35 SVG geometry, gradient, clip/mask, SMIL animation, text, and filter primitives in `http://www.w3.org/2000/svg` with preserved camelCase tag names.        |
| **`"#id"` -> `<template>`**           | `lmn("#card-tpl")`                                               | **Clone & Adopt**      | Resolves `doc.getElementById`, adopts `tpl.content` via `doc.importNode(..., true)`, and unwraps a single root `Element` (or wraps multi-root fragments in `<div>`).    |
| **`"#id"` -> `<symbol>`**             | `lmn("#icon-bolt")`                                              | **Wrap SVG `<use>`**   | Detects SVG `<symbol>` and returns `<svg aria-hidden="true"><use href="#icon-bolt"></use></svg>` in the SVG namespace.                                                  |
| **`"#id"` -> Live `Element`**         | `lmn("#card-42", { "data-hydrated": true })`                     | **Mutate / Hydrate**   | Mutates the live element in place. When `childrenOrSlots` is `undefined`, existing DOM/SSR children remain untouched while 2-arg `do(el, slots)` harvests `[data-lmn]`. |
| **Markup string (`"<..."`)**          | `lmn('<tr><td data-lmn="c"></td></tr>')`                         | **Parse once & Clone** | Parsed once via `DOMParser("text/html")`, cached in `markupCache` (FIFO-bounded at `500`), and cloned on subsequent calls. Recovers orphan table elements.              |
| **`HTMLTemplateElement`**             | `lmn(tplEl)`                                                     | **Clone & Adopt**      | Adopts `tplEl.content` into `doc` (`importNode`) and unwraps single-element roots.                                                                                      |
| **`SVGSymbolElement`**                | `lmn(symbolEl)`                                                  | **Wrap SVG `<use>`**   | Returns `<svg aria-hidden="true"><use href="#..."></use></svg>`.                                                                                                        |
| **`DocumentFragment`**                | `lmn(frag, { class: "group" })`                                  | **Unwrap / Wrap**      | Unwraps a single root `Element` or wraps multi-root fragments in a `<div>`.                                                                                             |
| **Live `Element` (incl. `<iframe>`)** | `lmn(el, { hidden: false }, "Next")`                             | **Mutate in place**    | Cross-realm safe (`nodeType` duck-typing + `el.ownerDocument`). Updates single `TextNode` via `firstChild.nodeValue = text` with `0` node allocations.                  |
| **`readonly Element[]`**              | `lmn(slots.price, { class: "sale" }, "Rp 10.000")`               | **Batch mutate**       | Applies attributes, slots, or children across every target in `Element[]`, deep-cloning `Node` inputs for targets at `index > 0`.                                       |

### 2. `attrs` Contract & `do(el, slots)` Arity Optimization

| `attrs[key]` Value                               | DOM Operation                             | Rationale                                                                                                                                                   |
| :----------------------------------------------- | :---------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`string \| number`**                           | `el.setAttribute(key, String(val))`       | Uniform across HTML, SVG (`viewBox`, `stroke-width`), and ARIA/data attributes.                                                                             |
| **`true`**                                       | `el.setAttribute(key, "")`                | Presence-based boolean HTML attributes (`disabled`, `hidden`, `checked`).                                                                                   |
| **`false \| null \| undefined`**                 | `el.removeAttribute(key)`                 | Cleanly removes boolean or conditional state attributes.                                                                                                    |
| **`object \| function \| symbol` (except `do`)** | **Skipped + `console.warn`**              | Prevents `[object Object]` attribute serialization and silent `{ onclick }` mistakes; attach listeners and properties inside `do(el)`.                      |
| **`do(el, slots)`**                              | Invoked after attributes & children/slots | **Arity fast-path (`do.length >= 2`):** 1-arg `do(el)` skips `querySelectorAll("[data-lmn]")`. 2-arg `do(el, slots)` harvests and strips `[data-lmn]` once. |

### 3. `childrenOrSlots`: Strict `1:1` Children, `SlotMap` & Batch Cloning

- **Primitive text (`string | number`):** Appends a `TextNode` on fresh/empty elements; mutates `firstChild.nodeValue` in place when an existing live element has a single `TextNode` child; otherwise calls `replaceChildren(TextNode)`.
- **Nested `ChildInput[]` arrays (Strict `1:1` Index Parity):** Flattens nested arrays and preserves exact `childNodes[i]` alignment. Invalid entries emit `console.warn` and insert `doc.createTextNode("")`. For conditional children without placeholder nodes, spread empty arrays: `[header, ...(showBadge ? [badge] : []), footer]`.
- **Duplicate & Batch `Node` Cloning:** Passing `[chip, chip]` or stamping `{ badge: pillNode }` across `Element[]` automatically deep-clones subsequent `Node` references.
- **Plain-Object `SlotMap` (`{ slotName: ChildInput }`):** Matches `[data-lmn="slotName"]` descendants, **preserves the host element and its classes/attributes**, replaces its children, consumes `data-lmn`, and forwards matched `Element[]` lists into `do(el, slots)`.

---

## `op` — Kernel Concurrency & Reactive State Specification

```ts
op() | op({ key }) | op(fn) | op(options, fn) => Promise<Awaited<T> | undefined>
op.state(init?, { signal? }) => Stateful<T>
op.bind(getter, applyFn, opts?) | op.bind(effectFn, opts?) => BindDispose
op.computed(getter, { signal? }) => ComputedSignal<TVal>
op.untrack(fn) => TResult
```

| Call Form                 | Return Value                       | Runtime Semantics                                                                                                                                                                                 |
| :------------------------ | :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`op(fn)`**              | `Promise<Awaited<T> \| undefined>` | Runs `fn(ctx)` inside a fresh **isolated** scope without disturbing other active scopes.                                                                                                          |
| **`op(options, fn)`**     | `Promise<Awaited<T> \| undefined>` | Runs `fn(ctx)` in lane `options.key` (aborting any prior active run in `key` unless `abort: false`) or an isolated scope if `key` is omitted. Resolves to `undefined` when aborted or superseded. |
| **`op({ key: "lane" })`** | `Promise<undefined>`               | **Targeted lane abort:** Aborts the active controller in `"lane"` and detaches its listeners and bindings.                                                                                        |
| **`op()`**                | `Promise<undefined>`               | **Global teardown:** Aborts all active keyed lanes and isolated unkeyed scopes.                                                                                                                   |

- **`signal`, `timeout`, & `track(promise)`:** Composes parent `signal` and `timeout` via `AbortSignal.any` / `AbortSignal.timeout`. Uncooperative promises resolve `await op(...)` to `undefined` on abort via `abortWake`. `track()` attaches child promises to the scope while ignoring `AbortError` after teardown.
- **`state` (`Stateful<T>` = `T & EventTarget`):** Null-prototype store wrapped in a `Proxy` over `EventTarget`. `Object.is` write guard, `deleteProperty` support, lazy DOM `"change"` event dispatch, and shared parent-state re-scoping.
- **Standalone primitives & flush hardening:** Dynamic branch re-tracking with bucket pruning, `queueMicrotask` diamond coalescing, `Object.is` memoization, pull-memoized `op.computed()`, `BindDispose.mute(fn)` self-write retention, `debounce` & `schedule` options, batch error isolation, `MAX_FLUSH_PASSES = 100` cycle breaker, and `WeakMap` signal cleanup (`offSignalAbort`).

---

## `ssr` — Kernel Server Serialization & Hydration Specification

```ts
ssr(source, attrs?, content?) => SsrNode | SsrNode[]
ssr.tpl(id, markup | null) => void
ssr.stream(input) => AsyncGenerator<string>
// Also exported as `lmn` from `lmnop/ssr` for isomorphic swaps
```

- **1:1 signature parity with `lmn`:** Accepts tag names, registered `#id` `<template>` and `<symbol>` blueprints (`ssr.tpl`), inline `<markup>` strings (FIFO-bounded `ssrMarkupCache` at `500`), opaque `SsrNode`, and `SsrNode[]` batching.
- **XSS escaping & HTML5 void-tag compliance:** Validates attribute names, escapes `&`, `<`, `>`, and `"` across text and attributes (with clean-string fast-path), serializes boolean `true` as bare attributes, and omits closing tags on all 14 HTML5 void elements.
- **Zero-recreation `[data-lmn]` hydration handshake:** Intentionally **preserves** `data-lmn="..."` attributes in serialized HTML so browser `lmn("#id", { do })` locates named slots without a duplicate JSON VDOM payload.

---

## `a11y` — Kernel Frame Budget, Attention, Gesture & Live-Region Specification

```ts
a11y.frame(task, opts?) => () => void
a11y.watch(el, onChange, opts?) => () => void
a11y.gesture(el, handlers, opts?) => () => void
a11y.defineElement(tagName) => void
a11y.announce(text, opts?) => void
a11y.pressure(level?) => PressureLevel // 0 | 1 | 2 | 3
a11y.features() => A11yFeatures
a11y.inspect() => A11ySnapshot
```

- **On-demand frame-budget scheduler (`a11y.frame` & `a11y.pressure`):** Priority-queued (`"high" | "normal" | "low"`) `requestAnimationFrame` loop with zero idle ticks, `8 ms` nominal slice budget, automatic 30fps throttling at pressure tier `2`, low-priority deferral at tier `3`, and global `Symbol.for("lmnop.pressure")` broadcast.
- **Shared viewport & media-preference observer (`a11y.watch`):** Multiplexes a single `IntersectionObserver`, `document.visibilitychange`, `(prefers-reduced-motion: reduce)`, and `(prefers-contrast: more)` across watched elements and auto-disconnects when idle.
- **Frame-coalesced gestures & reparent-safe custom elements (`a11y.gesture`, `a11y.defineElement`, `a11y.announce`):** Coalesces pointer pan/scrub, 2-finger pinch-zoom, modifier-wheel zoom, double-tap reset, and keyboard navigation into `"high"` frame callbacks; registers microtask-deferred `_teardown()` custom elements (`<lay-ar>`, `<da-vis>`); and throttles singleton `aria-live` status announcements.

---

## Layer-2 Suites: `layar` & `davis`

- **[`layar/README.md`](./layar/README.md)** — Synchronous spatial screen stage (`lmnop/lay`: `<lay-ar>`, `lanes: true` progressive CSS masonry, `morph()`, `refresh()`, `kill()`, `inspect()`), scoped base stylesheet (`lmnop/layar.css` in `@layer lmnop`), zero-DOM attention-aware scheduler (`lmnop/ar`: `ar.limit()`, `ar.inspect()`, `AsyncIterable` streaming), and zero-import extensions (`extensions/layar/url.js`, `heartbeat-pill.js`, `chart-line.js`).
- **[`davis/README.md`](./davis/README.md)** — Streaming columnar DAG data engine (`lmnop/da`: `fixed:0..18` decimal math, `window`/`groupBy`/`join`/`mux`, `da.geo()`, point-quota backpressure), multi-tier SVG/Canvas visual governor (`lmnop/vis`: `<da-vis>` 9-mode renderer, LRU interactive tiering, `8 ms` frame budget), scoped theme stylesheet (`lmnop/davis.css` with `light-dark()` tokens in `@layer lmnop`), and dangling adapters (`extensions/davis/{csv,sse,geo,lgtm,media,rum}.js`).

---

## API Design Rationale & Trade-Offs (Pros & Cons)

| Design Choice & Signature                                                | Why                                                                                                                    | Pros                                                                                                                                         | Cons / Trade-Offs                                                                                                                    |
| :----------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| **1. Two-Layer Zero-Cross-Import DAG** (`src/` -> `layar/`, `davis/`)    | Keeps DOM, signals/concurrency, SSR, spatial layout, and data/vis independently consumable.                            | Tree-shakes to exact subpaths (`2.26–4.10 KB` Brotli for kernel); `op`, `ssr`, `ar`, and `da` run in Workers/Node with zero DOM mocks.       | Cross-module handshakes use shared `Symbol.for(...)` protocols rather than direct imports.                                           |
| **2. 3-Arg `lmn(source, attrs?, content?)` & `ssr(...)` Parity**         | Unifies element creation, `<template>` cloning, SSR serialization, and live DOM mutation without JSX or a compiler.    | Zero build tooling; identical mental model on server and client; in-place `TextNode.nodeValue` updates allocate 0 nodes.                     | Deeply nested programmatic DOM trees are more verbose than JSX unless factored into `<template>` blueprints with `[data-lmn]` slots. |
| **3. Strict `1:1` Child Array Parity (`TextNode("")` + `console.warn`)** | Frameworks silently strip `false`/`null`/`undefined` children, shifting `el.childNodes[i]` indices at runtime.         | Deterministic `childNodes` indexing; surfaces accidental `undefined` variables immediately during development.                               | Conditional children require array spread (`...(cond ? [node] : [])`) instead of `cond && node` short-circuits.                      |
| **4. Host-Preserving `[data-lmn]` Slots (SSR-Kept, Client-Consumed)**    | Replaces a slot element's _children_ rather than replacing the element itself, and strips `data-lmn` on live clones.   | CSS classes, ARIA attributes, and semantic tags stay intact; prevents nested slot collisions; zero-JSON SSR hydration.                       | Callers keep `slots.title` references from `do(el, slots)` rather than re-querying `[data-lmn]` later.                               |
| **5. `Proxy(new EventTarget())` + `queueMicrotask` + `.mute()`**         | Combines ergonomic property writes (`state.x = 1`) with Web `EventTarget` interoperability and self-write suppression. | No `.value` wrappers; diamond updates coalesce into 1 microtask; `.mute()` lets reducers write state without wiping their own subscriptions. | Shallow top-level property interception only (`state.arr.push(x)` does not trigger; reassign immutably).                             |

---

## Composition Paradigms (`Patterns A–E`)

- **Pattern A — Inside-Out / DOM-First (`lmn -> op`):** Stamp `<template>` shells synchronously on frame 0 and return `op(...)` from `do(el, slots)` so each component owns its reactive state and abort lifetime.
- **Pattern B — Outside-In / Route Coordinator (`op -> lmn`):** Wrap page transitions in `await op({ key: "route", timeout: 10_000 }, ({ signal, track }) => ...)` so navigating away aborts in-flight fetches, timers, and DOM listeners atomically.
- **Pattern C — Shared State Re-Scoping:** Pass a parent `state` proxy into `op({ state: parentState, signal: drawerSignal }, ...)` so modal/drawer `bind()` effects mutate shared state and auto-detach when closed.
- **Pattern D — Keyed Typeahead / Race Cancellation:** Wrap search requests in `op({ key: "typeahead" }, async ({ signal }) => ...)` so superseded queries abort and resolve to `undefined` (`0` stale commits).
- **Pattern E — Isomorphic SSR -> In-Place Hydration:** Render HTML on Node/Workers with 1-pass `ssr` + `op`, ship plain HTML without a duplicate hydration blob, and attach live bindings via `lmn("#id", { do })`.

---

## Known Limitations & Operational Boundaries

1. **Shallow Top-Level Reactive Tracking (`op.state`):** `Stateful<T>` wraps the top-level object without recursively proxying nested objects or arrays; reassign immutably (`state.items = [...state.items, x]`) or store a nested `op.state()` proxy.
2. **Direct ID Lookup on `"#id"` (`lmn` & `ssr`):** `lmn("#card-1")` delegates to `doc.getElementById("card-1")`, not `querySelector`. Pass `document.querySelector(...)` or `Element[]` directly for compound selectors.
3. **Well-Formed Markup Scope in `ssr`:** `lmnop/ssr` uses a lightweight regex tokenizer (`TOKEN_RE`) for standard HTML/SVG tags, void elements, comments, and `<template>`/`<symbol>` blueprints rather than full HTML5 foster-parenting for malformed tag soups.
4. **Module-Scoped Singletons (`activeOpLanes` & `markupCache`):** In multi-tenant SSR servers, avoid calling global `op()` teardown across concurrent requests—use request-scoped `AbortController` signals (`op({ signal: reqSignal }, ...)`) instead, and clear per-tenant templates via `ssr.tpl(id, null)`.

---

## Roadmap

- **Frozen `1.0` Kernel Contract:** Lock `src/lmnop.d.ts` (`lmn`, `op`, `ssr`, `a11y`) runtime semantics under the `<= 16.35 KB` Brotli ceiling (`X03`).
- **Multi-Engine Browser CI Matrix:** Expand automated CDP coverage and DOM leak gates across Chromium, Firefox, and WebKit.
- **Unified `Symbol.for("lmnop.inspect")` Ecosystem Bridge:** Connect `davis` (`da` + `vis`) telemetry directly into `layar`'s `stage.inspect()` process table (see Layer-2 roadmaps in [`layar/README.md`](./layar/README.md) and [`davis/README.md`](./davis/README.md)).

---

## Benchmarks & Bundle Budgets

All tables below are auto-synced from `node_modules/.cache/lmnop/fragments/*.md` via `scripts/sync-readme.mjs` (full cross-suite ledger in [`QUALITY.md`](./QUALITY.md)).

### 1. Bundle Size Breakdown (`bench-size.md`)

<!-- bench-size.md -->
| Bundle                                 |   Minified |  Gzip (L9) |   Brotli (Q11) |  Source Map |         Budget |
| :------------------------------------- | ---------: | ---------: | -------------: | ----------: | -------------: |
| `lmnop` (`src/lmnop.js`)               | `37,049 B` | `13,425 B` | **`12,111 B`** | `164,181 B` |  `<= 16,350 B` |
| `lmnop/dom` (`src/dom.js`)             | `11,634 B` |  `4,565 B` |  **`4,101 B`** |  `53,025 B` |   `<= 6,600 B` |
| `lmnop/lmn` (`src/lmn.js`)             |    `510 B` |    `342 B` |    **`303 B`** |   `2,993 B` |   `<= 6,600 B` |
| `lmnop/op` (`src/op.js`)               |  `5,564 B` |  `2,456 B` |  **`2,256 B`** |  `33,295 B` |   `<= 5,700 B` |
| `lmnop/ssr` (`src/ssr.js`)             |  `8,053 B` |  `3,085 B` |  **`2,795 B`** |  `33,066 B` |   `<= 5,700 B` |
| `lmnop/a11y` (`src/a11y.js`)           | `11,801 B` |  `4,551 B` |  **`4,117 B`** |  `47,179 B` |   `<= 4,500 B` |
| `lmnop/layar` (`layar/src/layar.js`)   | `14,127 B` |  `5,687 B` |  **`5,138 B`** |  `64,193 B` |  `<= 13,200 B` |
| `lmnop/lay` (`layar/src/lay.js`)       |  `9,385 B` |  `3,859 B` |  **`3,486 B`** |  `40,486 B` |   `<= 7,800 B` |
| `lmnop/ar` (`layar/src/ar.js`)         |  `4,714 B` |  `2,166 B` |  **`1,968 B`** |  `23,770 B` |   `<= 6,900 B` |
| `lmnop/davis` (`davis/src/davis.js`)   | `94,352 B` | `32,751 B` | **`28,886 B`** | `397,930 B` | `<= 114,000 B` |
| `lmnop/da` (`davis/src/da.js`)         | `36,377 B` | `12,665 B` | **`11,392 B`** | `161,884 B` |  `<= 54,000 B` |
| `lmnop/vis` (`davis/src/vis.js`)       | `57,839 B` | `20,755 B` | **`18,416 B`** | `236,235 B` |  `<= 66,000 B` |
| `layar.css` (`layar/styles/layar.css`) |    `898 B` |    `412 B` |    **`352 B`** |   `2,211 B` |   `<= 2,000 B` |
| `davis.css` (`davis/styles/davis.css`) |  `2,576 B` |  `1,057 B` |    **`898 B`** |   `5,520 B` |   `<= 2,000 B` |
<!-- /bench-size.md -->

### 2. Standalone `op` Reactivity & Concurrency (`bench-lmnop-op.md`)

<!-- bench-lmnop-op.md -->
| Workload                                         |          Throughput |    Elapsed | Detail                        |
| :----------------------------------------------- | ------------------: | ---------: | :---------------------------- |
| 1. Wide fan-out (1->1000 x 50)                   |   `4,186,095 upd/s` | `11.94 ms` | `sink=1275000`                |
| 2. Diamond coalescing (4->1 x 2000)              |   `792,612 ticks/s` |  `2.52 ms` | `evals=2000/2000, last=20000` |
| 3. Dynamic branch switch (5000 ticks)            | `1,261,281 ticks/s` |  `3.96 ms` | `last=5000`                   |
| 4. Scope create/bind/abort (5000)                |     `258,300 ops/s` | `19.36 ms` | `heapDelta=-30.64 MiB`        |
| 5. Keyed race storm (5000 ops, 4 lanes)          |     `283,987 ops/s` | `17.61 ms` | `stale=0`                     |
| 6. Derived memo skip (1000 x 100)                |   `5,749,089 chk/s` | `17.39 ms` | `applies=199/199`             |
| 7. Standalone state/bind/dispose (10000)         |   `2,264,222 ops/s` |  `4.42 ms` | `heapDelta=-14.39 MiB`        |
| 8. op.computed deep chain (100-deep x 1000)      |    `50,940 ticks/s` | `19.63 ms` | `last=1100`                   |
| 9. op.computed diamond cutoff (4->1->100 x 1000) |    `59,342 ticks/s` | `16.85 ms` | `applies=4000`                |
<!-- /bench-lmnop-op.md -->

### 3. Standalone `ssr` Serialization & Async Hydration (`bench-lmnop-ssr.md`)

<!-- bench-lmnop-ssr.md -->
| Workload                                     |          Throughput |   Elapsed | Detail                      |
| :------------------------------------------- | ------------------: | --------: | :-------------------------- |
| 1. Template table render (1000 rows x 10)    |  `1,683,818 rows/s` | `5.94 ms` | `bytes=135,703`             |
| 2. Clean text tree (10,000 nodes)            | `1,908,318 nodes/s` | `5.24 ms` | `bytes=648,899`             |
| 3. XSS-escaped tree (10,000 nodes)           | `1,484,916 nodes/s` | `6.73 ms` | `bytes=1,238,899`           |
| 4. Async op + ssr track() (2,000 reqs)       |     `308,055 req/s` | `6.49 ms` | `bytes=105`                 |
| 5. ssr.stream() progressive TTFB (1000 rows) |    `952,546 rows/s` | `1.05 ms` | `ttfb=0.01ms, bytes=67,810` |
<!-- /bench-lmnop-ssr.md -->

### 4. Headless Chromium CDP: Kernel `lmn` + `op` (`bench-lmnop-lmn.md`)

<!-- bench-lmnop-lmn.md -->
#### Core DOM & Race Storm

| Phase                                 |       Throughput |     Elapsed |  Nodes | Listeners |     Heap | Layouts |
| :------------------------------------ | ---------------: | ----------: | -----: | --------: | -------: | ------: |
| 0. Baseline (idle)                    |                — |           — |      7 |         0 | 0.54 MiB |       0 |
| 1. Burst prepend (25,000 rows)        |  `30,375 rows/s` | `823.04 ms` | 175008 |         0 | 1.64 MiB |       1 |
| 2. async do(el) stream (100,000 rows) | `761,470 rows/s` | `131.33 ms` |  35008 |         1 | 1.11 MiB |       2 |
| 3. State + do() click (10,000x10)     |  `668,226 upd/s` | `149.65 ms` |  20007 |     10001 | 6.58 MiB |       1 |
| 4. Async race storm (2,500 ops)       |   `39,787 ops/s` |  `62.83 ms` |      8 |         3 | 0.82 MiB |       2 |
| 5. Post-teardown + GC                 |                — |           — |      7 |         0 | 0.81 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`

#### Krausest DOM Benchmark

| Operation        |       lmnop |     Vanilla |   Ratio |
| :--------------- | ----------: | ----------: | ------: |
| `create1k`       |  `16.20 ms` |  `16.09 ms` | `1.00x` |
| `replace1k`      |  `19.21 ms` |  `19.00 ms` | `1.00x` |
| `partialUpdate`  |   `2.42 ms` |   `2.07 ms` | `1.17x` |
| `selectRow`      |   `0.12 ms` |   `0.05 ms` | `1.00x` |
| `swapRows`       |   `1.61 ms` |   `1.43 ms` | `1.00x` |
| `removeRow`      |   `1.43 ms` |   `1.27 ms` | `1.00x` |
| `append1k`       |  `21.43 ms` |  `16.43 ms` | `1.30x` |
| `clear`          |   `4.51 ms` |   `3.38 ms` | `1.34x` |
| `create10k`      | `173.11 ms` | `201.29 ms` | `0.86x` |
| `Geometric mean` |           — |           — | `1.06x` |

#### Keyed List & SSR Hydration

| Workload                         |            lmnop |    Vanilla |   Ratio | Detail                                |
| :------------------------------- | ---------------: | ---------: | ------: | :------------------------------------ |
| lmn.list: mount1k                |       `13.78 ms` | `16.49 ms` | `0.84x` | `1,000 keyed rows (DocumentFragment)` |
| lmn.list: swapEnds (1k)          |        `0.57 ms` |  `0.59 ms` | `0.96x` | `2-node outer swap fast-path`         |
| lmn.list: reverse1k              |       `12.47 ms` | `14.21 ms` | `0.88x` | `worst-case LIS reorder`              |
| lmn.list: shuffle1k (seeded)     |       `12.06 ms` | `14.44 ms` | `0.84x` | `LIS minimal insertBefore moves`      |
| lmn.list: filter20% (1k -> 200)  |        `3.72 ms` |  `4.35 ms` | `0.86x` | `keyed node reuse verified`           |
| lmn.list: clear                  |        `0.34 ms` |  `0.41 ms` | `0.83x` | `textContent fast-clear`              |
| ssr -> lmn hydrate (2,000 cards) | `66,667 cards/s` |          — |       — | <code>30.00 ms &#124; Nodes=+0</code> |
<!-- /bench-lmnop-lmn.md -->

---

## Development & Architectural Verification (`.exert.jsonl`)

Requires **Node.js >= 26** and a local Chrome/Chromium binary for real-browser CDP coverage and benchmarks.

```sh
npm run check      # lint + typecheck + dual-runtime V8 coverage + Brotli size + verify
npm run bench      # run all Node & CDP benchmarks and leak gates
npm run sync       # sync generated tables into README.md, layar/README.md, davis/README.md, QUALITY.md
npm run ci         # actions:check + check + bench
```

Repository invariants enforced on `pre-commit`, `commit-msg`, `pre-push`, and CI via `.exert.jsonl` + `scripts/hooks.mjs`:

- **`X01` Two-Layer Zero-Dep DAG:** `0` runtime dependencies in `package.json`, `src/{lmn,op,a11y}.js` zero-import; `src/{dom,ssr}.js` import `./lmn.js` only; decoupled `layar/src/{lay,ar}.js` and `davis/src/{da,vis}*.js`; zero-DOM `ar.js` and `da*.js`; dangling zero-import `extensions/*/*.js`.
- **`X02` Browser-Safe Sources:** `src/*.js`, `layar/src/*.js`, and `davis/src/*.js` never reference `node:*` builtins, `process`, or `Buffer`.
- **`X03` Brotli Budgets & External Maps:** `lmnop <= 16,350 B`, `dom <= 6,600 B`, `op <= 5,700 B`, `a11y <= 4,500 B`, `layar <= 13,200 B`, `lay <= 7,800 B`, `ar <= 6,900 B`, `davis <= 114,000 B`, `da <= 54,000 B`, `vis <= 66,000 B` (minified + Brotli Q11) with external `.map` files under `node_modules/.cache/lmnop/bundle/`.
- **`X04` Dual-Runtime V8 Coverage:** `>= 95%` lines, `>= 95%` functions, and `>= 90%` branches across Node V8 and headless Chromium CDP V8.
- **`X05` Formatting, LF & Single-Config TS 7:** LF-only line endings, Biome clean, and strict `tsc -p tsconfig.json`.
- **`X06` SHA-Pinned Workflows:** External GitHub Actions pinned to 40-char commit SHAs (`npm run actions:check`).
- **`X07` Clean Workspace Root:** Ephemeral artifacts stay under `node_modules/.cache/lmnop/`.
- **`X08` 1:1 Living Documentation:** Named markers (`<!-- *.md -->`), Brotli budget badge, and `.exert.jsonl` `X03` rule match `package.json`, `.d.ts`, `scripts/builder.mjs`, and benchmark fragments 1:1.

---

## License

MIT
