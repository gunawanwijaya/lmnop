# <img src="./assets/lmnop-icon.svg" width="28" height="28" valign="middle" alt=""> lmnop

[![CI](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml/badge.svg)](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/lmnop)](https://www.npmjs.com/package/lmnop)
[![Release](https://img.shields.io/github/v/release/gunawanwijaya/lmnop)](https://github.com/gunawanwijaya/lmnop/releases)
[![Brotli Budgets](https://img.shields.io/badge/brotli-%3C%3D16.35KB%20lmnop%20%7C%20%3C%3D13.2KB%20layar%20%7C%20%3C%3D114KB%20davis-brightgreen)](#1-bundle-size-breakdown-bench-sizemd)
[![Coverage](https://img.shields.io/badge/V8%20coverage-100.0%25%20Node%20%7C%20100.0%25%20CDP-brightgreen)](./QUALITY.md)
[![Module](https://img.shields.io/badge/module-ESM%20%2B%20.d.ts-3178C6)](#install--package-exports)
[![Node Engine](https://img.shields.io/badge/node-%3E%3D26.0.0-339933)](#development--architectural-verification-exertjsonl)
[![Dependencies](https://img.shields.io/badge/dependencies-0-blue)](#why-lmnop-philosophy)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)

Zero-dependency, zero-VDOM DOM/SVG construction (`lmn`), scoped async/reactive state coordination (`op`), isomorphic HTML/SVG server rendering (`ssr`), capability probes (`hints`), frame-budgeted scheduling & visibility (`loop`), and frame-coalesced pointer/pinch/wheel input (`gesture`) built directly on native Web APIs (`<template>`, `DOMParser`, `CustomElements`, `EventTarget`, `AbortController`, `AbortSignal.any`, `AbortSignal.timeout`, `IntersectionObserver`, `ResizeObserver`, `queueMicrotask`).

### Suite At-a-Glance (Brotli, Coverage & Kernel Dependencies)

| Suite & Manual                                  | Subpaths                            | Kernel Imports (`X01`)                             | Brotli Q11 (Actual / Budget)                                                                      | V8 Coverage Gate (Actual)                                  |
| :---------------------------------------------- | :---------------------------------- | :------------------------------------------------- | :------------------------------------------------------------------------------------------------ | :--------------------------------------------------------- |
| **Kernel (`src/`)** _(this doc)_                | `lmnop`, `dom`, `op`, `ssr`, `a11y` | `0` external (`dom`/`ssr` -> `./lmn.js`)           | **`12.07 KB`** / `<= 16.35 KB` (`dom 4.59`, `op 2.25`, `hints 0.65`, `loop 1.26`, `gesture 2.35`) | `>= 95%` (**`100.0%`** Node · **`100.0%`** CDP)            |
| **Spatial Stage ([`layar/`](./docs/layar.md))** | `layar`, `lay`, `ar`                | `lay` -> `dom` + `op` + `a11y` · `ar` -> `op` only | **`10.82 KB`** / `<= 13.20 KB` (`lay 9.18`, `ar 1.94`)                                            | `>= 95%` (**`100.0%`** `lay` CDP · **`100.0%`** `ar` Node) |
| **Data & Vis ([`davis/`](./docs/davis.md))**    | `davis`, `da`, `vis`                | `da` -> `op` only · `vis` -> `dom` + `a11y`        | **`28.93 KB`** / `<= 114.00 KB` (`da 11.43`, `vis 18.44`)                                         | `>= 95%` (**`100.0%`** `da` · **`100.0%`** `vis`)          |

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
8. [`hints`, `loop` & `gesture` — Capabilities, Frame Scheduler & Input Specification](#hints-loop--gesture--capabilities-frame-scheduler--input-specification)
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
  │(dom+op+hints+    (op, 0 DOM) │    │(dom+hints+       (op, 0 DOM) │
  │ loop+gesture)                │    │ loop+gesture)                │
  └──────┬────────────────┬──────┘    └──────┬────────────────┬──────┘
         │                │                  │                │
         ▼                ▼                  ▼                ▼
  ┌──────────────────────────────────────────────────────────────────┐
  │                     Layer 1: Kernel (src/)                       │
  │                                                                  │
  │ lmnop/dom   lmnop/ssr   lmnop/op   hints & loop   lmnop/gesture  │
  │ (./lmn.js)  (./lmn.js)  (0 deps)     (0 deps)     (./loop.js)    │
  └──────────────────────────────────────────────────────────────────┘
```

| Module                    | Runtime Realm                                       | Kernel Imports (`src/`)                 | Peer / Cross-Layer Imports | Zero-DOM Safe? |
| :------------------------ | :-------------------------------------------------- | :-------------------------------------- | :------------------------- | :------------- |
| **`lmnop/op`**            | Any JS runtime (Browser, Workers, Node)             | **`0`**                                 | **`0`**                    | Yes            |
| **`lmnop/hints`**         | Browser / DOM & headless realms                     | **`0`**                                 | **`0`**                    | Yes (degrades) |
| **`lmnop/loop`**          | Browser / DOM & headless realms                     | **`0`**                                 | **`0`**                    | Yes (degrades) |
| **`lmnop/gesture`**       | Browser / DOM realms                                | `./loop.js`                             | **`0`**                    | Browser DOM    |
| **`lmnop/dom`**           | Browser / DOM realms (incl. cross-realm `<iframe>`) | `./lmn.js`                              | **`0`**                    | Browser DOM    |
| **`lmnop/ssr`**           | Node.js, Cloudflare Workers, Deno, Bun              | `./lmn.js`                              | **`0`**                    | Yes            |
| **`lmnop/ar`** (`layar`)  | Any JS runtime (Browser, Workers, Node)             | `src/op.js`                             | **`0`** (`0` to `lay`)     | Yes            |
| **`lmnop/lay`** (`layar`) | Browser / DOM (`<lay-ar>` custom element)           | `dom`, `op`, `hints`, `loop`, `gesture` | **`0`** (`0` to `ar`)      | Browser DOM    |
| **`lmnop/da`** (`davis`)  | Any JS runtime (Browser, Workers, Node)             | `src/op.js`                             | **`0`** (`0` to `vis`)     | Yes            |
| **`lmnop/vis`** (`davis`) | Browser / DOM (`<da-vis>` custom element)           | `dom`, `hints`, `loop`, `gesture`       | **`0`** (`0` to `da`)      | Browser DOM    |
| **`extensions/*/*.js`**   | App / Static ESM (excluded from npm tarball)        | **`0`** (injected)                      | **`0`**                    | Per extension  |

Because `package.json` declares `"sideEffects": false` and isolated subpath exports, importing `lmnop/op`, `lmnop/ar`, or `lmnop/da` in a Worker or Node service pulls **0 bytes** of `dom`, `ssr`, `lay`, or `vis`.

---

## Install & Package Exports

```sh
npm install lmnop
```

<!-- doc-exports.md -->
| Import Specifier              | Runtime Entry                | Type Declarations              |
| :---------------------------- | :--------------------------- | :----------------------------- |
| `lmnop`                       | `./src/lmnop.js`             | `./src/lmnop.d.ts`             |
| `lmnop/lmn`                   | `./src/lmn/lmn.js`           | `./src/lmn/lmn.d.ts`           |
| `lmnop/lmn/gesture`           | `./src/lmn/gesture.js`       | `./src/lmn/gesture.d.ts`       |
| `lmnop/lmn/hints`             | `./src/lmn/hints.js`         | `./src/lmn/hints.d.ts`         |
| `lmnop/lmn/resize`            | `./src/lmn/resize.js`        | `./src/lmn/resize.d.ts`        |
| `lmnop/lmn/ssr`               | `./src/lmn/ssr.js`           | `./src/lmn/ssr.d.ts`           |
| `lmnop/lmn/template`          | `./src/lmn/template.js`      | `./src/lmn/template.d.ts`      |
| `lmnop/op`                    | `./src/op/op.js`             | `./src/op/op.d.ts`             |
| `lmnop/op/scheduler`          | `./src/op/scheduler.js`      | `./src/op/scheduler.d.ts`      |
| `lmnop/op/stream`             | `./src/op/stream.js`         | `./src/op/stream.d.ts`         |
| `lmnop/layar/layar.css`       | `./src/layar/layar.css`      | `—`                            |
| `lmnop/layar`                 | `./src/layar/layar.js`       | `./src/layar/layar.d.ts`       |
| `lmnop/layar/lay`             | `./src/layar/lay/lay.js`     | `./src/layar/lay/lay.d.ts`     |
| `lmnop/layar/ar`              | `./src/layar/ar/ar.js`       | `./src/layar/ar/ar.d.ts`       |
| `lmnop/layar/ar/solver`       | `./src/layar/ar/solver.js`   | `./src/layar/ar/solver.d.ts`   |
| `lmnop/davis/davis.css`       | `./src/davis/davis.css`      | `—`                            |
| `lmnop/davis`                 | `./src/davis/davis.js`       | `./src/davis/davis.d.ts`       |
| `lmnop/davis/da`              | `./src/davis/da/da.js`       | `./src/davis/da/da.d.ts`       |
| `lmnop/davis/da/align`        | `./src/davis/da/align.js`    | `./src/davis/da/align.d.ts`    |
| `lmnop/davis/da/col`          | `./src/davis/da/col.js`      | `./src/davis/da/col.d.ts`      |
| `lmnop/davis/da/decimate`     | `./src/davis/da/decimate.js` | `./src/davis/da/decimate.d.ts` |
| `lmnop/davis/da/expr`         | `./src/davis/da/expr.js`     | `./src/davis/da/expr.d.ts`     |
| `lmnop/davis/da/ops`          | `./src/davis/da/ops.js`      | `./src/davis/da/ops.d.ts`      |
| `lmnop/davis/da/ring`         | `./src/davis/da/ring.js`     | `./src/davis/da/ring.d.ts`     |
| `lmnop/davis/da/topology`     | `./src/davis/da/topology.js` | `./src/davis/da/topology.d.ts` |
| `lmnop/davis/vis`             | `./src/davis/vis/vis.js`     | `./src/davis/vis/vis.d.ts`     |
| `lmnop/davis/vis/cursor`      | `./src/davis/vis/cursor.js`  | `./src/davis/vis/cursor.d.ts`  |
| `lmnop/davis/vis/geo`         | `./src/davis/vis/geo.js`     | `./src/davis/vis/geo.d.ts`     |
| `lmnop/davis/vis/gov`         | `./src/davis/vis/gov.js`     | `./src/davis/vis/gov.d.ts`     |
| `lmnop/davis/vis/graph`       | `./src/davis/vis/graph.js`   | `./src/davis/vis/graph.d.ts`   |
| `lmnop/davis/vis/part`        | `./src/davis/vis/part.js`    | `./src/davis/vis/part.d.ts`    |
| `lmnop/davis/vis/store`       | `./src/davis/vis/store.js`   | `./src/davis/vis/store.d.ts`   |
| `lmnop/davis/vis/xy`          | `./src/davis/vis/xy.js`      | `./src/davis/vis/xy.d.ts`      |
| `lmnop/schemas/layar.v1.json` | `./schemas/layar.v1.json`    | `—`                            |
| `lmnop/schemas/davis.v1.json` | `./schemas/davis.v1.json`    | `—`                            |
| `lmnop/davis/da/frame`        | `./src/davis/da/frame.js`    | `./src/davis/da/frame.d.ts`    |
| `lmnop/davis/vis/area`        | `./src/davis/vis/area.js`    | `./src/davis/vis/area.d.ts`    |
| `lmnop/davis/vis/bar`         | `./src/davis/vis/bar.js`     | `./src/davis/vis/bar.d.ts`     |
| `lmnop/davis/vis/candle`      | `./src/davis/vis/candle.js`  | `./src/davis/vis/candle.d.ts`  |
| `lmnop/davis/vis/line`        | `./src/davis/vis/line.js`    | `./src/davis/vis/line.d.ts`    |
| `lmnop/davis/vis/spark`       | `./src/davis/vis/spark.js`   | `./src/davis/vis/spark.d.ts`   |
| `lmnop/layar/ar/model`        | `./src/layar/ar/model.js`    | `./src/layar/ar/model.d.ts`    |
| `lmnop/layar/ar/snapshot`     | `./src/layar/ar/snapshot.js` | `./src/layar/ar/snapshot.d.ts` |
| `lmnop/layar/lay/pane`        | `./src/layar/lay/pane.js`    | `./src/layar/lay/pane.d.ts`    |
| `lmnop/layar/lay/split`       | `./src/layar/lay/split.js`   | `./src/layar/lay/split.d.ts`   |
| `lmnop/layar/lay/stage`       | `./src/layar/lay/stage.js`   | `./src/layar/lay/stage.d.ts`   |
| `lmnop/lmn/dom`               | `./src/lmn/dom.js`           | `./src/lmn/dom.d.ts`           |
| `lmnop/op/scope`              | `./src/op/scope.js`          | `./src/op/scope.d.ts`          |
| `lmnop/op/signal`             | `./src/op/signal.js`         | `./src/op/signal.d.ts`         |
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
    "lmnop/hints": "/node_modules/lmnop/src/hints.js",
    "lmnop/loop": "/node_modules/lmnop/src/loop.js",
    "lmnop/gesture": "/node_modules/lmnop/src/gesture.js"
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

_(Layer-2 API contracts live in [`layar/README.md`](./docs/layar.md) and [`davis/README.md`](./docs/davis.md).)_

<!-- doc-definitions-lmnop.md -->
| Symbol                                                                                | Kind        | Signature                                                                                                                                                                                                                                       | Description                                                                                                                    |
| :------------------------------------------------------------------------------------ | :---------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| `LmnNode`                                                                             | `type`      | <code>Node &#124; string &#124; number &#124; readonly LmnNode[]</code>                                                                                                                                                                         | Valid browser child value (`Node`, string, number, or nested array); invalid entries warn and emit empty `TextNode`.           |
| `LmnMap`                                                                              | `type`      | `Record<string, LmnNode>`                                                                                                                                                                                                                       | Plain map populating `[data-lmn="key"]` descendants while preserving host tags.                                                |
| `LmnTargets<T extends Element = Element>`                                             | `type`      | `Readonly<Record<string, readonly T[]>>`                                                                                                                                                                                                        | Frozen `readonly T[]` map of matched `[data-lmn]` elements exposed as `ctx.slots`.                                             |
| `LmnDoContext<T extends Element = Element>`                                           | `interface` | `{ el, slots, signal, on(), fx(), evt() }`                                                                                                                                                                                                      | Scoped lifecycle context passed to `do({ el, on, fx, signal, evt, slots })`.                                                   |
| `LmnDoFn<T extends Element = Element>`                                                | `type`      | `(ctx: LmnDoContext<T>) => unknown`                                                                                                                                                                                                             | Single `do` callback receiving `LmnDoContext`. Returned cleanup functions auto-register with `fx()`.                           |
| `LmnAttrs<T extends Element = Element>`                                               | `interface` | `{ do, [key] }`                                                                                                                                                                                                                                 | Flat 1:1 attribute dictionary plus optional `do({ el, on, fx, signal, evt, slots })` lifecycle callback.                       |
| `AnnounceOptions`                                                                     | `interface` | `{ politeness, cooldown }`                                                                                                                                                                                                                      | Politeness and throttle options for `lmn.announce()`.                                                                          |
| `LmnFn`                                                                               | `interface` | `{ (), list(), define(), announce(), dispose() }`                                                                                                                                                                                               | Callable signature for `lmn(source, attrs?, content?)` plus `list`, `define`, `announce`, and `dispose`.                       |
| `dom.list`                                                                            | `method`    | `(parent: TParent, items: readonly TItem[], keyFn: (item: TItem, index: number) => unknown, createFn: (item: TItem, index: number) => TRow, updateFn?: (el: TRow, item: TItem, index: number) => void,) => TParent`                             | src/lmn/dom.d.ts                                                                                                               |
| `dom.define`                                                                          | `method`    | `(tagName: string) => void`                                                                                                                                                                                                                     | src/lmn/dom.d.ts                                                                                                               |
| `dom.announce`                                                                        | `method`    | `(text: string, opts?: AnnounceOptions) => void`                                                                                                                                                                                                | src/lmn/dom.d.ts                                                                                                               |
| `dom.dispose`                                                                         | `method`    | `(el: Element) => void`                                                                                                                                                                                                                         | Abort the active `do` lifecycle controller on `el`, tearing down all `on()` and `fx()` hooks.                                  |
| `lmn`                                                                                 | `const`     | `LmnFn`                                                                                                                                                                                                                                         | Stateless DOM/SVG/template creator and in-place <code>Element &#124; Element[]</code> mutator (`lmnop/lmn`).                   |
| `dom`                                                                                 | `const`     | `LmnFn`                                                                                                                                                                                                                                         | Alias of `lmn` for `lmnop/lmn/dom` consumers.                                                                                  |
| `ResizeBox`                                                                           | `interface` | `{ width, height, dprWidth, dprHeight }`                                                                                                                                                                                                        | Cached content-box and device-pixel-box dimensions emitted by `resize()`.                                                      |
| `ResizeOptions`                                                                       | `interface` | `{ signal }`                                                                                                                                                                                                                                    | Lifecycle options for `resize()`.                                                                                              |
| `resize`                                                                              | `function`  | `( el: Element, onResize: (box: ResizeBox) => void, opts?: ResizeOptions, ): () => void`                                                                                                                                                        | Observe an element through a singleton `ResizeObserver` caching CSS and device-pixel dimensions (`lmnop/lmn/resize`).          |
| `TemplateBlueprint<T extends Element = HTMLElement>`                                  | `type`      | <code>HTMLTemplateElement &#124; (() =&gt; T)</code>                                                                                                                                                                                            | Blueprint accepted by `template()`: an `HTMLTemplateElement` or a factory `() => Element`.                                     |
| `TemplatePool<T extends Element = HTMLElement>`                                       | `interface` | `{ acquire(), release(), retain(), get(), active, idle, clear() }`                                                                                                                                                                              | Keyed DOM node pool returned by `template()`.                                                                                  |
| `template`                                                                            | `function`  | `<T extends Element = HTMLElement>( blueprint: TemplateBlueprint<T>, opts?: { readonly maxIdle?: number }, ): TemplatePool<T>`                                                                                                                  | Create a keyed DOM blueprint cloner and node recycler (`lmnop/lmn/template`).                                                  |
| `Stateful<T extends Record<string, any> = Record<string, any>>`                       | `type`      | `T & EventTarget`                                                                                                                                                                                                                               | Reactive `state` proxy intersecting `T` with native `EventTarget`.                                                             |
| `OpSignalOptions`                                                                     | `interface` | `{ signal }`                                                                                                                                                                                                                                    | Optional signal lifecycle options for standalone `op.state()`, `op.computed()`, and `op.bind()`.                               |
| `OpBindOptions`                                                                       | `interface` | `{ debounce, schedule }`                                                                                                                                                                                                                        | Optional lifecycle, debounce, and custom scheduling options for `bind()`.                                                      |
| `ComputedSignal<TVal = unknown>`                                                      | `interface` | `{ (), dispose() }`                                                                                                                                                                                                                             | Pull-memoized derived signal getter `() => TVal` with manual `.dispose()` cleanup.                                             |
| `BindDispose`                                                                         | `interface` | `{ (), mute() }`                                                                                                                                                                                                                                | Disposer returned by `bind()` with `.mute(fn)` for self-writes that must not re-enqueue this binding.                          |
| `BindFn`                                                                              | `interface` | `{ () }`                                                                                                                                                                                                                                        | Overloaded `bind(getter, applyFn, opts?)` (`Object.is` derived memo) and `bind(effectFn, opts?)`, returning `BindDispose`.     |
| `OpContext<TState extends Record<string, any> = Record<string, any>>`                 | `interface` | `{ signal, state, abort, track, bind, computed() }`                                                                                                                                                                                             | Callback context `{ signal, state, abort, track, bind, computed }` injected into `op()` scopes.                                |
| `OpTask<TResult = unknown, TState extends Record<string, any> = Record<string, any>>` | `type`      | <code>( ctx: OpContext&lt;TState&gt;, ) =&gt; PromiseLike&lt;TResult&gt; &#124; TResult</code>                                                                                                                                                  | Sync or async task <code>(ctx: OpContext&lt;TState&gt;) =&gt; PromiseLike&lt;TResult&gt; &#124; TResult</code>.                |
| `OpOptions<TState extends Record<string, any> = Record<string, any>>`                 | `interface` | `{ key, abort, signal, timeout, state }`                                                                                                                                                                                                        | Concurrency & lifetime options `{ key?, abort?, signal?, timeout?, state? }`.                                                  |
| `OpFn`                                                                                | `interface` | `{ (), state(), bind, computed(), untrack() }`                                                                                                                                                                                                  | Callable overloads for `op()` lanes plus standalone `op.state()`, `op.bind()`, `op.computed()`, and `op.untrack()`.            |
| `op.state`                                                                            | `method`    | `(init?: T, options?: OpSignalOptions,) => Stateful<T>`                                                                                                                                                                                         | Create a standalone reactive `Stateful<T>` proxy backed by native `EventTarget` with optional `AbortSignal` cleanup.           |
| `op.computed`                                                                         | `method`    | `(getter: () => TVal, options?: OpSignalOptions) => ComputedSignal<TVal>`                                                                                                                                                                       | Create a pull-memoized reactive derived signal `() => TVal` with optional `AbortSignal` cleanup.                               |
| `op.untrack`                                                                          | `method`    | `(fn: () => TResult) => TResult`                                                                                                                                                                                                                | Execute `fn` without registering any `op.state()` property reads on the active reactive collector.                             |
| `op`                                                                                  | `const`     | `OpFn`                                                                                                                                                                                                                                          | Zero-DOM scoped `AbortSignal` concurrency and `queueMicrotask` reactive state coordinator (`lmnop/op`).                        |
| `StreamHealth`                                                                        | `type`      | <code>"live" &#124; "stale" &#124; "gap" &#124; "closed"</code>                                                                                                                                                                                 | Stream health state tracked by `stream()`.                                                                                     |
| `StreamOptions`                                                                       | `interface` | `{ staleAfter, pauseWhenHidden, signal }`                                                                                                                                                                                                       | Options for `stream()`.                                                                                                        |
| `StreamPipeOptions`                                                                   | `interface` | `{ onStale, onGap, onClose }`                                                                                                                                                                                                                   | Options for `StreamHandle.pipe()`.                                                                                             |
| `StreamHandle<T = unknown>`                                                           | `interface` | `{ health, signal, push(), markGap(), pipe(), close() }`                                                                                                                                                                                        | Headless stream health monitor returned by `stream()`.                                                                         |
| `stream`                                                                              | `function`  | <code>&lt;T = unknown&gt;( source?: AsyncIterable&lt;T&gt; &#124; null, opts?: StreamOptions, ): StreamHandle&lt;T&gt;</code>                                                                                                                   | Create a zero-DOM stream health monitor (<code>"live" &#124; "stale" &#124; "gap" &#124; "closed"</code>) (`lmnop/op/stream`). |
| `SsrNode`                                                                             | `interface` | `{ [key], toString() }`                                                                                                                                                                                                                         | Opaque server-rendered node; mutate via `ssr(node, attrs, content)` and serialize via `String(node)`.                          |
| `SsrTree`                                                                             | `type`      | <code>SsrNode &#124; string &#124; number &#124; readonly SsrTree[]</code>                                                                                                                                                                      | Valid server child value (`SsrNode`, string, number, or nested array); invalid entries warn and emit empty text.               |
| `SsrMap`                                                                              | `type`      | `Record<string, SsrTree>`                                                                                                                                                                                                                       | Plain map populating `[data-lmn="key"]` descendants while preserving `data-lmn` for client hydration.                          |
| `SsrAttrs`                                                                            | `interface` | `{ do, [key] }`                                                                                                                                                                                                                                 | Flat 1:1 server attribute dictionary (`do` is accepted for isomorphic parity and ignored on the server).                       |
| `SsrFn`                                                                               | `interface` | `{ (), tpl(), stream() }`                                                                                                                                                                                                                       | Callable signature for `ssr(source, attrs?, content?)` plus `ssr.tpl()` and `ssr.stream()`.                                    |
| `lmn.tpl`                                                                             | `method`    | <code>(id: string, markup: string &#124; null) =&gt; void</code>                                                                                                                                                                                | Register or clear (`null`) a server-side `#id` `<template>` or `<symbol>` markup blueprint.                                    |
| `lmn.stream`                                                                          | `method`    | `(input: unknown) => AsyncGenerator<string, void, undefined>`                                                                                                                                                                                   | Stream progressive HTML string chunks from `SsrNode`, strings, Promises, functions, or AsyncIterables.                         |
| `ssr`                                                                                 | `const`     | `SsrFn`                                                                                                                                                                                                                                         | Zero-DOM 1-pass server HTML/SVG serializer preserving `[data-lmn]` for client hydration (`lmnop/ssr`).                         |
| `lmn`                                                                                 | `const`     | `SsrFn`                                                                                                                                                                                                                                         | Isomorphic alias of `ssr` for swapping `lmnop/dom` <-> `lmnop/ssr` with `import { lmn }`.                                      |
| `HintSupportKind`                                                                     | `type`      | <code>"css" &#124; "media" &#124; "js"</code>                                                                                                                                                                                                   | Feature probe kind accepted by `hints.supports()`.                                                                             |
| `HintFeatures`                                                                        | `interface` | `{ reducedMotion, highContrast, forcedColors, coarsePointer, touch, lanes, viewTransitions, canvas2d, offscreenCanvas, resizeObserver, intersectionObserver, customElements, urlPattern, sharedMemory, bluetooth, usb, serial, hid, wakeLock }` | Sensory, input, CSS layout, and runtime capability flags returned by `hints.features()`.                                       |
| `FloatOptions`                                                                        | `interface` | `{ x, y, width, height, bounds, pointerType, offsetPx, touchOffsetPx, touchHeadroomPx }`                                                                                                                                                        | Pointer-adaptive positioning input for `hints.float()`.                                                                        |
| `FloatPosition`                                                                       | `interface` | `{ x, y, placement }`                                                                                                                                                                                                                           | Resolved tooltip coordinates returned by `hints.float()`.                                                                      |
| `HintsNamespace`                                                                      | `interface` | `{ features(), supports(), float(), shortcut(), aria() }`                                                                                                                                                                                       | Stateless, SSR-safe browser capability probes & UI positioning hints (`lmnop/lmn/hints`).                                      |
| `hints.features`                                                                      | `method`    | `() => HintFeatures`                                                                                                                                                                                                                            | src/lmn/hints.d.ts                                                                                                             |
| `hints.supports`                                                                      | `method`    | `(kind: HintSupportKind, query: string) => boolean`                                                                                                                                                                                             | src/lmn/hints.d.ts                                                                                                             |
| `hints.float`                                                                         | `method`    | `(opts: FloatOptions) => FloatPosition`                                                                                                                                                                                                         | Compute viewport-clamped tooltip coordinates with mobile thumb-scrub clearance.                                                |
| `hints.shortcut`                                                                      | `method`    | `(target: EventTarget, map: Readonly<Record<string, (ev: KeyboardEvent) => void>>, opts?: { readonly signal?: AbortSignal },) => () => void`                                                                                                    | Attach keyboard shortcuts to a target, ignoring editable form inputs.                                                          |
| `hints.aria`                                                                          | `method`    | <code>(el: Element, attrs: Readonly&lt;Record&lt;string, string &#124; number &#124; boolean &#124; null &#124; undefined&gt;&gt;,) =&gt; void</code>                                                                                           | Apply ARIA attributes (`aria-*` or `role`) cleanly to an element.                                                              |
| `hints`                                                                               | `const`     | `HintsNamespace`                                                                                                                                                                                                                                | src/lmn/hints.d.ts                                                                                                             |
| `features`                                                                            | `function`  | `(): HintFeatures`                                                                                                                                                                                                                              | src/lmn/hints.d.ts                                                                                                             |
| `supports`                                                                            | `function`  | `(kind: HintSupportKind, query: string): boolean`                                                                                                                                                                                               | src/lmn/hints.d.ts                                                                                                             |
| `float`                                                                               | `function`  | `(opts: FloatOptions): FloatPosition`                                                                                                                                                                                                           | src/lmn/hints.d.ts                                                                                                             |
| `shortcut`                                                                            | `function`  | `( target: EventTarget, map: Readonly<Record<string, (ev: KeyboardEvent) => void>>, opts?: { readonly signal?: AbortSignal }, ): () => void`                                                                                                    | src/lmn/hints.d.ts                                                                                                             |
| `aria`                                                                                | `function`  | <code>( el: Element, attrs: Readonly&lt;Record&lt;string, string &#124; number &#124; boolean &#124; null &#124; undefined&gt;&gt;, ): void</code>                                                                                              | src/lmn/hints.d.ts                                                                                                             |
| `PressureLevel`                                                                       | `type`      | <code>0 &#124; 1 &#124; 2 &#124; 3</code>                                                                                                                                                                                                       | Global adaptive load-shedding pressure tier (`0` nominal -> `3` critical).                                                     |
| `FramePriority`                                                                       | `type`      | <code>"high" &#124; "normal" &#124; "low"</code>                                                                                                                                                                                                | Execution priority lane for `frame()` / `mutate()` callbacks.                                                                  |
| `FrameOptions`                                                                        | `interface` | `{ priority, signal }`                                                                                                                                                                                                                          | Scheduling options for `frame()`, `measure()`, and `mutate()`.                                                                 |
| `WatchState`                                                                          | `interface` | `{ visible, tabVisible, active }`                                                                                                                                                                                                               | Reactive viewport and tab visibility snapshot passed to `watch()` listeners.                                                   |
| `WatchOptions`                                                                        | `interface` | `{ signal }`                                                                                                                                                                                                                                    | Lifecycle options for `watch()`.                                                                                               |
| `LoopSnapshot`                                                                        | `interface` | `{ pressure, tabVisible, frameLastMs, frameP95Ms, frameDeferred, watchedElements }`                                                                                                                                                             | Point-in-time frame budget, visibility, and pressure telemetry returned by `inspect()`.                                        |
| `SchedulerNamespace`                                                                  | `interface` | `{ measure(), mutate(), frame(), pressure(), watch(), flush(), inspect() }`                                                                                                                                                                     | Shared frame-budget scheduler, load-shedding pressure, and visibility coordinator (`lmnop/op/scheduler`).                      |
| `scheduler.measure`                                                                   | `method`    | `(task: () => void, opts?: FrameOptions) => () => void`                                                                                                                                                                                         | src/op/scheduler.d.ts                                                                                                          |
| `scheduler.mutate`                                                                    | `method`    | `(task: (budgetLeftMs: number) => void, opts?: FrameOptions) => () => void`                                                                                                                                                                     | src/op/scheduler.d.ts                                                                                                          |
| `scheduler.frame`                                                                     | `method`    | `(task: (budgetLeftMs: number) => void, opts?: FrameOptions) => () => void`                                                                                                                                                                     | src/op/scheduler.d.ts                                                                                                          |
| `scheduler.pressure`                                                                  | `method`    | `(level?: PressureLevel) => PressureLevel`                                                                                                                                                                                                      | src/op/scheduler.d.ts                                                                                                          |
| `scheduler.watch`                                                                     | `method`    | `(el: Element, onChange: (state: WatchState) => void, opts?: WatchOptions) => () => void`                                                                                                                                                       | src/op/scheduler.d.ts                                                                                                          |
| `scheduler.flush`                                                                     | `method`    | `(clockFn?: () => number) => void`                                                                                                                                                                                                              | src/op/scheduler.d.ts                                                                                                          |
| `scheduler.inspect`                                                                   | `method`    | `() => LoopSnapshot`                                                                                                                                                                                                                            | src/op/scheduler.d.ts                                                                                                          |
| `scheduler`                                                                           | `const`     | `SchedulerNamespace`                                                                                                                                                                                                                            | src/op/scheduler.d.ts                                                                                                          |
| `measure`                                                                             | `function`  | `(task: () => void, opts?: FrameOptions): () => void`                                                                                                                                                                                           | src/op/scheduler.d.ts                                                                                                          |
| `mutate`                                                                              | `function`  | `( task: (budgetLeftMs: number) => void, opts?: FrameOptions, ): () => void`                                                                                                                                                                    | src/op/scheduler.d.ts                                                                                                          |
| `frame`                                                                               | `function`  | `( task: (budgetLeftMs: number) => void, opts?: FrameOptions, ): () => void`                                                                                                                                                                    | src/op/scheduler.d.ts                                                                                                          |
| `pressure`                                                                            | `function`  | `(level?: PressureLevel): PressureLevel`                                                                                                                                                                                                        | src/op/scheduler.d.ts                                                                                                          |
| `watch`                                                                               | `function`  | `( el: Element, onChange: (state: WatchState) => void, opts?: WatchOptions, ): () => void`                                                                                                                                                      | src/op/scheduler.d.ts                                                                                                          |
| `flush`                                                                               | `function`  | `(clockFn?: () => number): void`                                                                                                                                                                                                                | src/op/scheduler.d.ts                                                                                                          |
| `inspect`                                                                             | `function`  | `(): LoopSnapshot`                                                                                                                                                                                                                              | src/op/scheduler.d.ts                                                                                                          |
| `GesturePoint`                                                                        | `interface` | `{ clientX, clientY, localX, localY, width, height }`                                                                                                                                                                                           | Frame-coalesced pointer coordinates relative to the watched element.                                                           |
| `GesturePan`                                                                          | `interface` | `{ dx, dy, pointerId, mode }`                                                                                                                                                                                                                   | Frame-coalesced 1D/2D pan or scrub delta emitted by `gesture()`.                                                               |
| `GestureZoom`                                                                         | `interface` | `{ factor, angle, localX, localY, width, height }`                                                                                                                                                                                              | Cursor- or pinch-anchored zoom factor emitted by `gesture()`.                                                                  |
| `GestureHandlers`                                                                     | `interface` | `{ onActivate, onMove, onLeave, onPan, onZoom, onKey, onReset }`                                                                                                                                                                                | Callback handlers for unified pointer, pinch, rotation, wheel, and keyboard gestures.                                          |
| `GestureBounds`                                                                       | `interface` | `{ inset, maxX, maxY, follow }`                                                                                                                                                                                                                 | Optional travel bounds and reticle tracking mode for `gesture()`.                                                              |
| `GestureOptions`                                                                      | `interface` | `{ signal, allowDefaultWheel, wheelPan, deadzone, bounds, pinchMode, zoomBounds, stopPropagation }`                                                                                                                                             | Configuration options for `gesture()`.                                                                                         |
| `gesture`                                                                             | `function`  | `( el: HTMLElement, handlers: GestureHandlers, opts?: GestureOptions, ): () => void`                                                                                                                                                            | Attach frame-coalesced pan, 2-finger pinch-zoom/rotate, wheel, and keyboard gesture handlers to an element (`lmnop/gesture`).  |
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

## `hints`, `loop` & `gesture` — Capabilities, Frame Scheduler & Input Specification

```ts
hints.features() => HintFeatures
hints.supports(kind, query) => boolean // "css" | "media" | "js"

loop.frame(task, opts?) => () => void
loop.pressure(level?) => PressureLevel // 0 | 1 | 2 | 3
loop.watch(el, onChange, opts?) => () => void
loop.inspect() => LoopSnapshot

gesture(el, handlers, opts?) => () => void
```

- **Stateless capability & feature probes (`lmnop/hints`):** Frozen `hints.features()` snapshot (media queries, input modalities, CSS `lanes`, observers, hardware Web APIs) plus SSR-safe on-demand `hints.supports("css" | "media" | "js", query)` probes.
- **On-demand frame-budget scheduler & visibility observer (`lmnop/loop`):** Priority-queued (`"high" | "normal" | "low"`) `requestAnimationFrame` loop with zero idle ticks, `8 ms` nominal slice budget, automatic 30fps throttling at pressure tier `2`, low-priority deferral at tier `3`, global `Symbol.for("lmnop.pressure")` broadcast, and a shared `IntersectionObserver` + `visibilitychange` multiplexer (`loop.watch`) that auto-disconnects when idle.
- **Frame-coalesced 2D gestures (`lmnop/gesture`):** Coalesces pointer pan/scrub, 2-finger pinch-zoom/rotate (`pinchMode: "all" | "zoom" | "rotate"`), modifier-wheel zoom/pan/rotate, travel & zoom bounds, deadzone filtering, double-tap/dblclick reset, `stopPropagation`, and keyboard navigation into `"high"`-priority `loop.frame` callbacks. (Reparent-safe `lmn.define()` and throttled `aria-live` `lmn.announce()` live on `lmnop/dom`.)

---

## Layer-2 Suites: `layar` & `davis`

- **[`layar/README.md`](./docs/layar.md)** — Synchronous spatial screen stage (`lmnop/lay`: `<lay-ar>`, `lanes: true` progressive CSS masonry, `morph()`, `refresh()`, `kill()`, `inspect()`), scoped base stylesheet (`lmnop/layar.css` in `@layer lmnop`), zero-DOM attention-aware scheduler (`lmnop/ar`: `ar.limit()`, `ar.inspect()`, `AsyncIterable` streaming), and zero-import extensions (`extensions/layar/url.js`, `heartbeat-pill.js`, `chart-line.js`).
- **[`davis/README.md`](./docs/davis.md)** — Streaming columnar DAG data engine (`lmnop/da`: `fixed:0..18` decimal math, `window`/`groupBy`/`join`/`mux`, `da.geo()`, point-quota backpressure), multi-tier SVG/Canvas visual governor (`lmnop/vis`: `<da-vis>` 9-mode renderer, LRU interactive tiering, `8 ms` frame budget), scoped theme stylesheet (`lmnop/davis.css` with `light-dark()` tokens in `@layer lmnop`), and dangling adapters (`extensions/davis/{csv,sse,geo,lgtm,media,rum}.js`).

---

## API Design Rationale & Trade-Offs (Pros & Cons)

| Design Choice & Signature                                                | Why                                                                                                                    | Pros                                                                                                                                                                  | Cons / Trade-Offs                                                                                                                                      |
| :----------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **1. Two-Layer Zero-Cross-Import DAG** (`src/` -> `layar/`, `davis/`)    | Keeps DOM, signals/concurrency, SSR, spatial layout, and data/vis independently consumable.                            | Tree-shakes to exact subpaths (`0.30–4.59 KB` Brotli per kernel module; `12.05 KB` full barrel); `op`, `ssr`, `ar`, and `da` run in Workers/Node with zero DOM mocks. | Cross-module handshakes use shared `Symbol.for(...)` protocols rather than direct imports.                                                             |
| **2. 3-Arg `lmn(source, attrs?, content?)` & `ssr(...)` Parity**         | Unifies element creation, `<template>` cloning, SSR serialization, and live DOM mutation without JSX or a compiler.    | Zero build tooling; identical mental model on server and client; in-place `TextNode.nodeValue` updates allocate 0 nodes.                                              | Deeply nested programmatic DOM trees are more verbose than JSX unless factored into `<template>` blueprints with `[data-lmn]` slots.                   |
| **3. Strict `1:1` Child Array Parity (`TextNode("")` + `console.warn`)** | Frameworks silently strip `false`/`null`/`undefined` children, shifting `el.childNodes[i]` indices at runtime.         | Deterministic `childNodes` indexing; surfaces accidental `undefined` variables immediately during development.                                                        | Conditional children require array spread (`...(cond ? [node] : [])`) instead of `cond && node` short-circuits.                                        |
| **4. Host-Preserving `[data-lmn]` Slots (SSR-Kept, Client-Consumed)**    | Replaces a slot element's _children_ rather than replacing the element itself, and strips `data-lmn` on live clones.   | CSS classes, ARIA attributes, and semantic tags stay intact; prevents nested slot collisions; zero-JSON SSR hydration.                                                | Callers keep `slots.title` references from `do(el, slots)` rather than re-querying `[data-lmn]` later.                                                 |
| **5. `Proxy(new EventTarget())` + `queueMicrotask` + `.mute()`**         | Combines ergonomic property writes (`state.x = 1`) with Web `EventTarget` interoperability and self-write suppression. | No `.value` wrappers; diamond updates coalesce into 1 microtask; `.mute()` lets reducers write state without wiping their own subscriptions.                          | Shallow top-level property interception only (`state.arr.push(x)` does not trigger; reassign immutably).                                               |
| **6. Split `hints` + `loop` + `gesture` Runtime Primitives**             | Separates passive capability probes, `8 ms` frame-budget/visibility scheduling, and 2D pointer/pinch/wheel coalescing. | Zero idle `rAF` ticks; shared `IntersectionObserver`; unified `loop.pressure(0..3)` load-shedding across `lay`, `ar`, and `vis`.                                      | Frame-coalesced `gesture` callbacks fire on the next `high"` `rAF` slice rather than synchronously inside raw `pointermove` (except `preventDefault`). |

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

- **Frozen `1.0` Kernel Contract:** Lock `src/lmnop.d.ts` (`lmn`, `op`, `ssr`, `hints`, `loop`, `gesture`) runtime semantics at `100%` line & function coverage under the `<= 16.35 KB` Brotli ceiling (`X03`, `X04`).
- **Multi-Engine Browser CI Matrix:** Expand automated real-browser coverage and post-GC DOM/listener leak gates across Chromium, Firefox, and WebKit (alongside the existing Node 24/26, Deno 2, and Bun/JSC release matrix).
- **DevTools & Inspector HUD Overlay:** Build a dangling zero-import inspector overlay consuming the shipped `Symbol.for("lmnop.inspect")` and `Symbol.for("lmnop.pressure")` protocols across `loop`, `lay`, `ar`, `da`, and `vis`.

---

## Benchmarks & Bundle Budgets

All tables below are auto-synced from `node_modules/.cache/lmnop/fragments/*.md` via `scripts/sync-readme.mjs` (full cross-suite ledger in [`QUALITY.md`](./QUALITY.md)).

### 1. Bundle Size Breakdown (`bench-size.md`)

<!-- bench-size.md -->
| Bundle                                       |    Minified |  Gzip (L9) |   Brotli (Q11) |  Source Map |        Budget |
| :------------------------------------------- | ----------: | ---------: | -------------: | ----------: | ------------: |
| `lmnop` (`src/lmnop.js`)                     |  `19,202 B` |  `7,579 B` |  **`6,837 B`** |  `97,742 B` |  `<= 8,500 B` |
| `lmnop/lmn` (`src/lmn/lmn.js`)               |  `13,617 B` |  `5,432 B` |  **`4,866 B`** |  `63,449 B` |  `<= 6,000 B` |
| `lmnop/op` (`src/op/op.js`)                  |   `5,537 B` |  `2,438 B` |  **`2,248 B`** |  `34,434 B` |  `<= 3,000 B` |
| `lmnop/ssr` (`src/lmn/ssr.js`)               |   `8,053 B` |  `3,085 B` |  **`2,792 B`** |  `33,547 B` |  `<= 3,600 B` |
| `lmnop/lmn/hints` (`src/lmn/hints.js`)       |   `2,887 B` |  `1,361 B` |  **`1,212 B`** |   `9,986 B` |  `<= 1,800 B` |
| `lmnop/op/scheduler` (`src/op/scheduler.js`) |   `3,310 B` |  `1,482 B` |  **`1,345 B`** |  `14,784 B` |  `<= 1,800 B` |
| `lmnop/lmn/gesture` (`src/lmn/gesture.js`)   |   `7,035 B` |  `2,756 B` |  **`2,514 B`** |  `36,689 B` |  `<= 3,200 B` |
| `lmnop/layar` (`src/layar/layar.js`)         |  `40,422 B` | `14,929 B` | **`13,411 B`** | `186,611 B` | `<= 14,500 B` |
| `lmnop/layar/lay` (`src/layar/lay/lay.js`)   |  `35,748 B` | `13,189 B` | **`11,835 B`** | `163,311 B` | `<= 14,000 B` |
| `lmnop/layar/ar` (`src/layar/ar/ar.js`)      |   `4,629 B` |  `2,146 B` |  **`1,942 B`** |  `23,370 B` |  `<= 2,600 B` |
| `lmnop/davis` (`src/davis/davis.js`)         | `100,333 B` | `34,500 B` | **`30,358 B`** | `430,859 B` | `<= 36,000 B` |
| `lmnop/davis/da` (`src/davis/da/da.js`)      |  `37,290 B` | `12,841 B` | **`11,570 B`** | `172,206 B` | `<= 14,000 B` |
| `lmnop/davis/vis` (`src/davis/vis/vis.js`)   |  `64,525 B` | `22,826 B` | **`20,116 B`** | `269,972 B` | `<= 24,000 B` |
| `layar.css` (`src/layar/layar.css`)          |   `7,072 B` |  `1,896 B` |  **`1,661 B`** |  `16,830 B` |  `<= 2,500 B` |
| `davis.css` (`src/davis/davis.css`)          |   `2,617 B` |  `1,070 B` |    **`906 B`** |   `5,618 B` |  `<= 1,400 B` |
<!-- /bench-size.md -->

### 2. Standalone `op` Reactivity & Concurrency (`bench-lmnop-op.md`)

<!-- bench-lmnop-op.md -->
| Workload                                         |          Throughput |    Elapsed | Detail                        |
| :----------------------------------------------- | ------------------: | ---------: | :---------------------------- |
| 1. Wide fan-out (1->1000 x 50)                   |   `4,970,296 upd/s` | `10.06 ms` | `sink=1275000`                |
| 2. Diamond coalescing (4->1 x 2000)              |   `826,264 ticks/s` |  `2.42 ms` | `evals=2000/2000, last=20000` |
| 3. Dynamic branch switch (5000 ticks)            | `1,430,815 ticks/s` |  `3.49 ms` | `last=5000`                   |
| 4. Scope create/bind/abort (5000)                |     `209,073 ops/s` | `23.92 ms` | `heapDelta=15.24 MiB`         |
| 5. Keyed race storm (5000 ops, 4 lanes)          |     `283,407 ops/s` | `17.64 ms` | `stale=0`                     |
| 6. Derived memo skip (1000 x 100)                |   `4,846,932 chk/s` | `20.63 ms` | `applies=199/199`             |
| 7. Standalone state/bind/dispose (10000)         |   `2,576,055 ops/s` |  `3.88 ms` | `heapDelta=-8.83 MiB`         |
| 8. op.computed deep chain (100-deep x 1000)      |    `51,925 ticks/s` | `19.26 ms` | `last=1100`                   |
| 9. op.computed diamond cutoff (4->1->100 x 1000) |    `50,575 ticks/s` | `19.77 ms` | `applies=4000`                |
<!-- /bench-lmnop-op.md -->

### 3. Standalone `ssr` Serialization & Async Hydration (`bench-lmnop-ssr.md`)

<!-- bench-lmnop-ssr.md -->
| Workload                                     |          Throughput |    Elapsed | Detail                      |
| :------------------------------------------- | ------------------: | ---------: | :-------------------------- |
| 1. Template table render (1000 rows x 10)    |  `1,240,715 rows/s` |  `8.06 ms` | `bytes=135,703`             |
| 2. Clean text tree (10,000 nodes)            | `2,467,300 nodes/s` |  `4.05 ms` | `bytes=648,899`             |
| 3. XSS-escaped tree (10,000 nodes)           |   `795,060 nodes/s` | `12.58 ms` | `bytes=1,238,899`           |
| 4. Async op + ssr track() (2,000 reqs)       |     `283,616 req/s` |  `7.05 ms` | `bytes=105`                 |
| 5. ssr.stream() progressive TTFB (1000 rows) |  `1,037,211 rows/s` |  `0.96 ms` | `ttfb=0.00ms, bytes=67,810` |
<!-- /bench-lmnop-ssr.md -->

### 4. Headless Chromium CDP: Kernel `lmn` + `op` (`bench-lmnop-lmn.md`)

<!-- bench-lmnop-lmn.md -->
#### Core DOM & Race Storm

| Phase                                 |       Throughput |     Elapsed |  Nodes | Listeners |     Heap | Layouts |
| :------------------------------------ | ---------------: | ----------: | -----: | --------: | -------: | ------: |
| 0. Baseline (idle)                    |                — |           — |      7 |         0 | 0.54 MiB |       0 |
| 1. Burst prepend (25,000 rows)        |  `26,675 rows/s` | `937.21 ms` | 175008 |         0 | 1.65 MiB |       1 |
| 2. async do(el) stream (100,000 rows) | `671,479 rows/s` | `148.93 ms` |  35008 |         1 | 1.12 MiB |       2 |
| 3. State + do() click (10,000x10)     |  `583,805 upd/s` | `171.29 ms` |  20007 |     10001 | 6.59 MiB |       1 |
| 4. Async race storm (2,500 ops)       |   `39,299 ops/s` |  `63.62 ms` |      8 |         3 | 0.83 MiB |       2 |
| 5. Post-teardown + GC                 |                — |           — |      7 |         0 | 0.82 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`

#### Krausest DOM Benchmark

| Operation        |       lmnop |     Vanilla |   Ratio |
| :--------------- | ----------: | ----------: | ------: |
| `create1k`       |  `16.03 ms` |  `15.21 ms` | `1.05x` |
| `replace1k`      |  `17.74 ms` |  `18.54 ms` | `0.96x` |
| `partialUpdate`  |   `1.98 ms` |   `2.13 ms` | `1.00x` |
| `selectRow`      |   `0.09 ms` |   `0.04 ms` | `1.00x` |
| `swapRows`       |   `1.29 ms` |   `1.88 ms` | `0.69x` |
| `removeRow`      |   `1.00 ms` |   `1.08 ms` | `1.00x` |
| `append1k`       |  `17.47 ms` |  `16.01 ms` | `1.09x` |
| `clear`          |   `3.39 ms` |   `3.30 ms` | `1.00x` |
| `create10k`      | `185.55 ms` | `175.68 ms` | `1.06x` |
| `Geometric mean` |           — |           — | `0.98x` |

#### Keyed List & SSR Hydration

| Workload                         |            lmnop |    Vanilla |   Ratio | Detail                                |
| :------------------------------- | ---------------: | ---------: | ------: | :------------------------------------ |
| lmn.list: mount1k                |       `13.84 ms` | `13.79 ms` | `1.00x` | `1,000 keyed rows (DocumentFragment)` |
| lmn.list: swapEnds (1k)          |        `0.57 ms` |  `0.63 ms` | `0.90x` | `2-node outer swap fast-path`         |
| lmn.list: reverse1k              |       `12.43 ms` | `15.34 ms` | `0.81x` | `worst-case LIS reorder`              |
| lmn.list: shuffle1k (seeded)     |       `12.11 ms` | `17.06 ms` | `0.71x` | `LIS minimal insertBefore moves`      |
| lmn.list: filter20% (1k -> 200)  |        `3.80 ms` |  `4.86 ms` | `0.78x` | `keyed node reuse verified`           |
| lmn.list: clear                  |        `0.36 ms` |  `0.34 ms` | `1.09x` | `textContent fast-clear`              |
| ssr -> lmn hydrate (2,000 cards) | `78,416 cards/s` |          — |       — | <code>25.50 ms &#124; Nodes=+0</code> |
<!-- /bench-lmnop-lmn.md -->

---

## Development & Architectural Verification (`.exert.jsonl`)

Requires **Node.js >= 26**, a local Chrome/Chromium binary (`CHROME_BIN` if not on `PATH`; `CHROME_NO_SANDBOX=1` when un-sandboxed) for CDP coverage and benchmarks, and `tar` plus outbound HTTPS on first run to download SHA-256-verified `exert` and `esbuild` binaries into `node_modules/.cache/lmnop/bin/` (`ESBUILD_BINARY_PATH` / `EXERT_BINARY_PATH` / `EXERT_UI_FILE` override the cache; unpinned platforms require `EXERT_ALLOW_UNPINNED_BIN=1` or explicit `*_SHA256`).

```sh
npm run check      # lint + typecheck + dual-runtime V8 coverage + Brotli size + verify
npm run bench      # run all Node & CDP benchmarks and leak gates
npm run sync       # sync generated tables into README.md, layar/README.md, davis/README.md, QUALITY.md
npm run ci         # actions:check + check + bench
```

Repository invariants enforced on `pre-commit`, `commit-msg`, `pre-push`, and CI via `.exert.jsonl` + `.exert.mjs` (`npm run check` is read-only; pass `--write` or run `npm run sync` / `npm run lint:fix` to auto-update):

- **`X01` Two-Layer Zero-Dep DAG:** `0` runtime dependencies in `package.json`, zero cross-imports between `lay` & `ar` or `da` & `vis`, and zero-DOM headless modules.
- **`X02` Browser-Safe Sources:** `src/**/*.js` and `extensions/**/*.js` never reference `node:*` builtins, `process`, or `Buffer`.
- **`X03` Brotli Budgets & External Maps:** `lmnop <= 8,500 B`, `lmn <= 6,000 B`, `op <= 3,000 B`, `ssr <= 3,600 B`, `hints <= 1,800 B`, `scheduler <= 1,800 B`, `gesture <= 3,200 B`, `layar <= 14,500 B`, `lay <= 14,000 B`, `ar <= 2,600 B`, `davis <= 36,000 B`, `da <= 14,000 B`, `vis <= 24,000 B`, `layar-css <= 2,500 B`, `davis-css <= 1,400 B` (minified + Brotli Q11) with external `.map` files under `node_modules/.cache/lmnop/bundle/`.
- **`X04` V8 Coverage Gates:** `100%` lines and `100%` functions across all `30` gated modules (`12` Node V8 + `18` Chromium CDP V8), `>= 95%` Node branches, and `>= 90%–97%` per-file CDP branch floors.
- **`X05` Formatting, LF & Strict TS 7:** LF-only line endings, Biome `--error-on-warnings` clean (read-only on `check`/`ci`/`pre-push`), and strict TypeScript across `tsconfig.json`, `tsconfig.headless.json`, and `tsconfig.js.json` (`noUnusedLocals`, `noUnusedParameters`, `noImplicitReturns`).
- **`X06` SHA-Pinned Workflows:** External GitHub Actions pinned to 40-char commit SHAs (`npm run actions:check`).
- **`X07` Clean Workspace Root:** Ephemeral fragments, bundles, maps, and coverage artifacts stay under `node_modules/.cache/lmnop/`.
- **`X08` 1:1 Living Documentation & Export Parity:** Named markers (`30`) stay in sync across `README.md`, `QUALITY.md`, and `docs/*.md`, and every `package.json` JS entry matches its `.d.ts` value exports.
- **`X09` Code Health & Supply-Chain/Sink Guards:** `maxFileLines: 850`, `maxFunctionLines: 650`, `maxFunctionBranches: 195`, `maxBraceDepth: 7`, `maxClonePct: 4.4`, `maxFanOut: 16`, zero cycles/orphans, static security sink scanning (`innerHTML`, `eval`, `new Function`, dynamic `new RegExp`, unallowlisted `style.cssText`), and SHA-256 verification of cached `exert`, `esbuild`, and `admin.min.html` artifacts.

---

## License

MIT
