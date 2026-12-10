# lmnop

[![CI](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml/badge.svg)](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/lmnop)](https://www.npmjs.com/package/lmnop)
[![Release](https://img.shields.io/github/v/release/gunawanwijaya/lmnop)](https://github.com/gunawanwijaya/lmnop/releases)
[![Brotli Budgets](https://img.shields.io/badge/brotli-%3C%3D2.2KB%20lmn%20%7C%20%3C%3D1.9KB%20op%20%7C%20%3C%3D2.2KB%20ssr-brightgreen)](#1-bundle-size-breakdown-bench-sizemd)
[![Coverage](https://img.shields.io/badge/V8%20coverage-%3E%3D95%25%20lines%20%26%20funcs-brightgreen)](#development--architectural-verification-exertjsonl)
[![Module](https://img.shields.io/badge/module-ESM%20%2B%20.d.ts-3178C6)](#install--package-exports)
[![Node Engine](https://img.shields.io/badge/node-%3E%3D26.0.0-339933)](#development--architectural-verification-exertjsonl)
[![Dependencies](https://img.shields.io/badge/dependencies-0-blue)](#why-lmnop-philosophy)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)

Zero-dependency, zero-VDOM DOM/SVG construction (`lmn`), scoped async/reactive state coordination (`op`), and isomorphic HTML/SVG server rendering (`ssr`) built directly on native Web APIs (`<template>`, `DOMParser`, `EventTarget`, `AbortController`, `AbortSignal.any`, `AbortSignal.timeout`, `queueMicrotask`).

- **Strictly decoupled (`0` cross-imports):** Import `lmnop/lmn` for pure browser DOM/SVG work, `lmnop/op` for pure async concurrency and reactive state (Browser, Workers, or Node), `lmnop/ssr` for zero-DOM server HTML/SVG serialization, or `lmnop` (`"sideEffects": false`) for all three.
- **1:1 deterministic parity:** Flat 1:1 HTML/SVG attributes, strict `source` validation (`TypeError` on invalid sources), strict 1:1 child array index parity (`console.warn` + empty `TextNode` on invalid array entries so `childNodes` indices stay aligned), and host-preserving `[data-lmn]` slot mounting.
- **Full standalone & animated SVG support:** First-class HTML, Custom Elements, SVG, SMIL animation primitives (`<animate>`, `<animateTransform>`, `<animateMotion>`), and chart filter primitives (`<feGaussianBlur>`, `<feDropShadow>`, `<feMerge>`) without requiring `<symbol>` wrappers.
- **Zero-recreation SSR -> Client hydration:** `ssr` preserves `[data-lmn]` slot attributes in serialized HTML while client `lmn` binds directly to existing server nodes and consumes `data-lmn` in place.

---

## Table of Contents

1. [Why `lmnop`? (Philosophy)](#why-lmnop-philosophy)
2. [Install & Package Exports](#install--package-exports)
3. [Exported Type & Runtime Definitions (`1:1` with `src/index.d.ts`)](#exported-type--runtime-definitions-11-with-srcindexdts)
4. [Quick Start](#quick-start)
5. [`lmn` — Deep-Dive Feature & API Reference](#lmn--deep-dive-feature--api-reference)
   - [All `source` Forms (Creation vs. Cloning vs. In-Place Mutation)](#1-all-source-forms-creation-vs-cloning-vs-in-place-mutation)
   - [`attrs` Contract & `do(el, slots)` Lifecycle](#2-attrs-contract--doel-slots-lifecycle)
   - [`childrenOrSlots`: Strict `1:1` Children vs. Host-Preserving `[data-lmn]` Slots](#3-childrenorslots-strict-11-children-vs-host-preserving-data-lmn-slots)
   - [Standalone & Animated SVG (Charts, Loaders & Icons)](#4-standalone--animated-svg-charts-loaders--icons)
6. [`op` — Deep-Dive Feature & API Reference](#op--deep-dive-feature--api-reference)
   - [All `op()` Call Overloads](#1-all-op-call-overloads)
   - [`OpOptions` (`key`, `abort`, `signal`, `timeout`, `state`)](#2-opoptions-key-abort-signal-timeout-state)
   - [`OpContext` (`signal`, `state`, `abort`, `track`, `bind`)](#3-opcontext-signal-state-abort-track-bind)
   - [Standalone Primitives (`op.state`, `op.bind`, `op.untrack`) & Hardening](#4-standalone-primitives-opstate-opbind-opuntrack--hardening)
7. [`ssr` — Deep-Dive Feature & Hydration Reference](#ssr--deep-dive-feature--hydration-reference)
   - [Server Rendering & Template Registry (`ssr.tpl`)](#1-server-rendering--template-registry-ssrtpl)
   - [`[data-lmn]` Slot Lifecycle: `ssr` vs. `lmn`](#2-data-lmn-slot-lifecycle-ssr-vs-lmn)
8. [Composition Paradigms (`Patterns A–F`)](#composition-paradigms-patterns-af)
9. [Examples](#examples)
10. [Benchmarks & Bundle Budgets](#benchmarks--bundle-budgets)
11. [Development & Architectural Verification (`.exert.jsonl`)](#development--architectural-verification-exertjsonl)
12. [NPM Scripts (`1:1` with `package.json`)](#npm-scripts-11-with-packagejson)

---

## Why `lmnop`? (Philosophy)

### 1. Thin Kernel Over Platform Primitives

Modern browsers and JavaScript runtimes already ship the hardest parts of UI engineering in native C++/Rust: `<template>` cloning, `DocumentFragment` batching, `DOMParser` foreign-content parsing, `EventTarget`, `AbortController`, `AbortSignal.any`, `AbortSignal.timeout`, and `queueMicrotask`. Most UI frameworks re-implement those primitives in userland behind virtual DOM trees, custom template DSLs/compilers, synthetic event delegation, and bespoke subscription graphs.

`lmnop` takes the opposite bet:

- **Zero VDOM & zero diffing:** Direct element creation, cached `<template>` cloning (`importNode`), and in-place `TextNode.nodeValue` mutation keep DOM performance right around `1.0x` of hand-written `vanillajs`.
- **Zero compiler & zero build step required:** Pure standard ESM with complete TypeScript declarations (`src/index.d.ts`). What you write is what executes in Chromium, Firefox, Safari, Node.js, and Edge Workers.
- **1:1 transparency (no silent magic):** Attributes map 1:1 to `setAttribute`/`removeAttribute`. Child arrays map 1:1 to `childNodes` indices (warning loudly and inserting an empty `TextNode("")` on invalid holes rather than silently shifting sibling indices). Event listeners use native `addEventListener(type, fn, { signal })`.

### 2. Strict Orthogonal Separation (`lmn` vs. `op` vs. `ssr`)

DOM construction, async/reactive lifetime coordination, and server HTML string serialization are distinct problems that should not force each other into your bundle:

| Module          | Environment                                                                | Responsibility                                                                                                                                                                                                   | Cross-Imports  |
| :-------------- | :------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------- |
| **`lmnop/lmn`** | Browser / DOM realms (including cross-realm `<iframe>`)                    | Stateless HTML/SVG/SMIL/filter creation, cached markup/`<template>` cloning, `[data-lmn]` slot population, and in-place `Element \| Element[]` mutation.                                                         | **None (`0`)** |
| **`lmnop/op`**  | Any JS runtime with `EventTarget` & `AbortSignal` (Browser, Workers, Node) | Isolated or keyed async concurrency lanes, cascaded `AbortSignal` + `timeout` lifetimes, standalone `op.state`/`op.bind`/`op.untrack`, `queueMicrotask` diamond coalescing, and `Object.is` derived memoization. | **None (`0`)** |
| **`lmnop/ssr`** | Node.js, Cloudflare Workers, Deno, Bun                                     | Zero-DOM server HTML/SVG/template builder matching `lmn`'s call signature, automatic XSS escaping, HTML5 void-tag compliance, and `[data-lmn]` preservation for browser hydration.                               | **None (`0`)** |

---

## Install & Package Exports

```sh
npm install lmnop
```

<!-- exports.md -->
| Import Specifier | Runtime Entry    | Type Declarations  |
| :--------------- | :--------------- | :----------------- |
| `lmnop`          | `./src/index.js` | `./src/index.d.ts` |
| `lmnop/lmn`      | `./src/lmn.js`   | `./src/index.d.ts` |
| `lmnop/op`       | `./src/op.js`    | `./src/index.d.ts` |
| `lmnop/ssr`      | `./src/ssr.js`   | `./src/index.d.ts` |
<!-- /exports.md -->

---

## Exported Type & Runtime Definitions (`1:1` with `src/index.d.ts`)

Every exported type, interface, constant, and callable method in `src/index.d.ts` is parsed and verified 1:1 below:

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

---

## Quick Start

### 1. Standalone `lmn` (Pure DOM, Host-Preserving Slots & Animated SVG)

```html
<template id="price-tag">
  <div class="tag">
    <span class="currency" data-lmn="curr"></span>
    <strong class="amount" data-lmn="amt"></strong>
  </div>
</template>
```

```js
import { lmn } from "lmnop/lmn";

// 3rd-arg SlotMap populates `[data-lmn]` elements in place (keeping `<span class="currency">`
// and `<strong class="amount">` intact) and consumes `data-lmn` on the live clone:
const tag = lmn("#price-tag", null, { curr: "Rp", amt: "18.000" });
// -> <div class="tag"><span class="currency">Rp</span><strong class="amount">18.000</strong></div>

// In-place mutation on an existing live element reuses its single TextNode.nodeValue (0 allocations):
lmn(tag.querySelector(".amount"), { "data-updated": true }, "19.500");

// Standalone animated SVG (no <symbol> required — full SMIL & filter tag support):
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

    const res = await fetch("[https://example.com/api/stock](https://example.com/api/stock)", {
      signal,
    });
    const data = await res.json();
    state.synced = data.count;
    state.status = "done";
  },
);
```

### 3. Composing `lmn` + `op` (DOM-First Template Mounting)

```html
<div id="app"></div>

<template id="product-card">
  <article class="card">
    <h3 data-lmn="title"></h3>
    <strong data-lmn="price"></strong>
    <button type="button" data-lmn="addBtn">Add (+1)</button>
  </article>
</template>
```

```js
import { lmn, op } from "lmnop";

document.getElementById("app").replaceWith(
  lmn("#product-card", {
    do(_el, { title, price, addBtn }) {
      lmn(title, null, "Es Kopi Susu");
      return op({ state: { qty: 1, unitPrice: 18_000 } }, ({ state, signal, bind }) => {
        addBtn[0].addEventListener(
          "click",
          () => {
            state.qty += 1;
          },
          { signal },
        );

        bind(
          () => `Rp ${(state.qty * state.unitPrice).toLocaleString("id-ID")}`,
          (label) => lmn(price, null, label),
        );
      });
    },
  }),
);
```

### 4. Server Rendering (`ssr` + `op`) -> Browser Hydration (`lmn` + `op`)

```js
// --- Server (Node.js / Cloudflare Worker) ---
import { op, ssr } from "lmnop";

ssr.tpl(
  "product-card",
  '<template><article class="card"><h3 data-lmn="title"></h3><strong data-lmn="price"></strong></article></template>',
);

let cardNode;
await op({ key: "req-42", timeout: 3000 }, ({ signal, track }) => {
  cardNode = ssr("#product-card", {
    id: "card-42",
    "data-ssr": true,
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

// Emits XSS-escaped HTML with `data-lmn` intact for zero-recreation client hydration:
// <article class="card" id="card-42" data-ssr><h3 data-lmn="title">Kopi Susu</h3><strong data-lmn="price">Rp 18.000</strong></article>
const html = String(cardNode);
```

```js
// --- Browser Hydration (Zero DOM Recreation) ---
import { lmn, op } from "lmnop";

// Finds live `#card-42`, keeps server-rendered `<h3>` text untouched, consumes `data-lmn`,
// and attaches live reactive bindings in place:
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

## `lmn` — Deep-Dive Feature & API Reference

```ts
lmn(source, attrs?, childrenOrSlots?) => Element | Element[]
```

### 1. All `source` Forms (Creation vs. Cloning vs. In-Place Mutation)

`lmn` validates `source` strictly: passing `undefined`, `null`, `""`, whitespace-only strings, numbers, booleans, or plain objects throws a `TypeError` immediately (preventing silent `<undefined>` elements when a slot variable is misspelled).

| `source` Input                               | Example                                                          | Mode                   | Exact Runtime Behavior                                                                                                                                                                                                                                                                                                                                                                                                    |
| :------------------------------------------- | :--------------------------------------------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **HTML tag name**                            | `lmn("div")`, `lmn("button")`                                    | **Create**             | Calls `doc.createElement(tag)`. Appends normalized children.                                                                                                                                                                                                                                                                                                                                                              |
| **Custom Element tag**                       | `lmn("pos-receipt")`, `lmn("x-card")`                            | **Create**             | Standard `doc.createElement(tag)`, triggering registered `customElements` upgrades normally.                                                                                                                                                                                                                                                                                                                              |
| **SVG / SMIL / Filter tag**                  | `lmn("svg")`, `lmn("animateTransform")`, `lmn("feGaussianBlur")` | **Create (SVG NS)**    | Recognizes HTML-embedded SVG geometry, gradient, clip/mask, SMIL animation (`animate`, `animateTransform`, `animateMotion`, `set`, `mpath`), text (`textPath`), and filter primitives (`feGaussianBlur`, `feDropShadow`, `feOffset`, `feBlend`, `feColorMatrix`, `feMerge`, `feMergeNode`), creating them in `http://www.w3.org/2000/svg` with preserved camelCase tag names.                                             |
| **`"#id"` -> `<template>`**                  | `lmn("#card-tpl")`                                               | **Clone & Adopt**      | Resolves `doc.getElementById("card-tpl")`, adopts `tpl.content` into `doc` via `doc.importNode(..., true)` (upgrading custom elements and fixing inert template `ownerDocument`), and unwraps a single root `Element` (or wraps multi-root fragments in `<div>`). Throws if `#id` is missing.                                                                                                                             |
| **`"#id"` -> `<symbol>`**                    | `lmn("#icon-bolt")`                                              | **Wrap SVG `<use>`**   | Case-insensitively detects SVG `<symbol>` and returns `<svg aria-hidden="true"><use href="#icon-bolt"></use></svg>` in the SVG namespace.                                                                                                                                                                                                                                                                                 |
| **`"#id"` -> Live `Element`**                | `lmn("#card-42", { "data-hydrated": true })`                     | **Mutate / Hydrate**   | Mutates the live element in place. When `childrenOrSlots` is `undefined`, existing DOM/SSR children remain untouched while `do(el, slots)` harvests and strips `[data-lmn]`.                                                                                                                                                                                                                                              |
| **Markup string (`"<..."`)**                 | `lmn('<tr class="r"><td data-lmn="c"></td></tr>')`               | **Parse once & Clone** | Parsed once via `DOMParser("text/html")` (never `innerHTML`), cached in `markupCache` (FIFO-bounded at `500` entries), and cloned/adopted on subsequent calls. Automatically places inline `<svg>...</svg>` in the SVG namespace without requiring `xmlns`, unwraps top-level `<template>...</template>`, and recovers orphan table elements (`td`, `th`, `tr`, `col`, `thead`, `tbody`, `tfoot`, `caption`, `colgroup`). |
| **`HTMLTemplateElement`**                    | `lmn(tplEl)`                                                     | **Clone & Adopt**      | Adopts `tplEl.content` into `doc` (`importNode`) and unwraps single-element roots.                                                                                                                                                                                                                                                                                                                                        |
| **`SVGSymbolElement`**                       | `lmn(symbolEl)`                                                  | **Wrap SVG `<use>`**   | Returns `<svg aria-hidden="true"><use href="#..."></use></svg>`.                                                                                                                                                                                                                                                                                                                                                          |
| **`DocumentFragment`**                       | `lmn(frag, { class: "group" })`                                  | **Unwrap / Wrap**      | Unwraps single root `Element` (ignoring surrounding whitespace text nodes) or wraps multi-root fragments in a `<div>`.                                                                                                                                                                                                                                                                                                    |
| **Live `Element` (or `<iframe>` `Element`)** | `lmn(el, { hidden: false }, "Next")`                             | **Mutate in place**    | Cross-realm safe (`nodeType` duck-typing + `el.ownerDocument`). Updates single `TextNode` via `firstChild.nodeValue = text` with `0` node allocations.                                                                                                                                                                                                                                                                    |
| **`readonly Element[]`**                     | `lmn(slots.price, { class: "sale" }, "Rp 10.000")`               | **Batch mutate**       | Applies attributes, slots, or children across every target in the array (`Element[]`), deep-cloning `Node` inputs for targets at `index > 0`.                                                                                                                                                                                                                                                                             |

> **ID Lookup Note:** `lmn("#foo")` calls `getElementById("foo")` directly for speed and determinism—it is not a CSS selector engine. For arbitrary selectors, pass `document.querySelector(...)` or `[...document.querySelectorAll(...)]` directly to `lmn()`.

---

### 2. `attrs` Contract & `do(el, slots)` Lifecycle

Pass `null` or `undefined` when no attributes are needed. Every key in `attrs` except `do` maps **1:1 to DOM attributes**:

| `attrs[key]` Value                     | DOM Operation                                           | Notes                                                                                                                                                                                                                                                                                                                         |
| :------------------------------------- | :------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`string \| number`**                 | `el.setAttribute(key, String(val))`                     | Works uniformly across HTML, SVG (`viewBox`, `stroke-width`), and ARIA/data attributes.                                                                                                                                                                                                                                       |
| **`true`**                             | `el.setAttribute(key, "")`                              | Presence-based boolean HTML attributes (`disabled`, `hidden`, `checked`, `data-loading`).                                                                                                                                                                                                                                     |
| **`false \| null \| undefined`**       | `el.removeAttribute(key)`                               | Cleanly strips boolean or state attributes.                                                                                                                                                                                                                                                                                   |
| **`object \| function` (except `do`)** | **Ignored + `console.warn`**                            | Guards against `[object Object]` attributes or mistaken `{ onclick }` props. Attach listeners and DOM properties (`.value`, `.indeterminate`) inside `do(el)`.                                                                                                                                                                |
| **`do(el, slots)`**                    | Synchronously invoked after attributes & children/slots | **Arity optimization (`do.length >= 2`):** 1-arg `do(el)` skips `[data-lmn]` DOM scanning altogether. 2-arg `do(el, slots)` collects remaining `[data-lmn]` descendants into frozen `readonly Element[]` arrays and removes `data-lmn` from the live DOM. Async `AbortError` rejections from `async do()` are safely ignored. |

---

### 3. `childrenOrSlots`: Strict `1:1` Children vs. Host-Preserving `[data-lmn]` Slots

1. **Primitive text (`string | number`):**
   - On newly created/cloned elements (or empty elements), appends a `TextNode`.
   - On existing live elements with a single `TextNode` child, mutates `firstChild.nodeValue` directly (`0` allocations). Otherwise calls `replaceChildren(TextNode)`.
2. **Child `Node` or nested `ChildInput[]` array (Strict `1:1` Index Parity):**
   - Flattens nested arrays and appends (on creation) or `replaceChildren` (on live element mutation).
   - **No silent falsy holes:** Every flattened array item produces a DOM node at that exact index. Passing `null`, `undefined`, `boolean`, objects, or functions emits `console.warn("lmn: invalid child at index N ...")` and inserts `doc.createTextNode("")` so `el.childNodes[i]` never shifts unexpectedly.
   - For intentional conditional children without warnings, spread arrays: `[header, ...(isAdmin ? [adminBadge] : []), footer]`.
3. **Plain Object (`SlotMap` — `{ slotName: ChildInput }`):**
   - Matches `[data-lmn="<slotName>"]` descendants (escaping quotes and backslashes safely), **keeps the host element and its classes/attributes intact**, populates its children via `replaceChildren`, removes `data-lmn` from the live element, and forwards the matched `Element[]` references into `slots` if `do(el, slots)` is also present.

#### Batch Mutation (`Element[]`) & Edge-Case Guarantees

| Scenario                          | Input Example                                    | Behavior                                                                                                                                                                         |
| :-------------------------------- | :----------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Empty batch**                   | `lmn([], attrs, children)`                       | Returns `[]` immediately; `attrs.do` is not invoked.                                                                                                                             |
| **Batch + `SlotMap` + `Node`**    | `lmn([card1, card2], null, { badge: pillNode })` | `card1` receives `pillNode` (adopted into `card1.ownerDocument` if cross-realm); `card2` receives a deep clone so `card2` does not detach `pillNode` from `card1`.               |
| **Duplicate `Node` in one array** | `lmn("div", null, [chip, chip])`                 | Auto-clones the second reference so `el.childNodes.length === 2` (`1:1` parity preserved).                                                                                       |
| **Non-plain objects as 3rd arg**  | `lmn("p", null, new Date())`                     | Only plain objects (`{}` / `Object.create(null)`) act as a `SlotMap`. Instances like `Date`, `RegExp`, `Map`, or `Set` emit a `console.warn` and insert an empty `TextNode("")`. |
| **Invalid item inside batch**     | `lmn([validEl, null], ...)`                      | Throws `TypeError` deterministically.                                                                                                                                            |

---

### 4. Standalone & Animated SVG (Charts, Loaders & Icons)

Use `<symbol>` + `lmn("#icon-id")` when stamping static icons across a page, and use **standalone SVG** (`lmn("svg", ...)` or `lmn("<svg>...</svg>")`) whenever you need to style, filter, or animate internal `<path>`, `<circle>`, or `<g>` elements (since `<use>` shadow trees isolate internal nodes):

- **Declarative SMIL animations:** Build `<animate>`, `<animateTransform>`, `<animateMotion>`, `<set>`, and `<mpath>` directly via `lmn("animate", { ... })`.
- **Chart glow & shadow filters:** Build `<defs>`, `<linearGradient>`, `<radialGradient>`, `<filter>`, `<feGaussianBlur>`, `<feDropShadow>`, `<feMerge>`, and `<feMergeNode>` programmatically in the real SVG namespace.
- **Reactive `op` + WAAPI animations:** Combine `op` state bindings (`lmn(pathEl, { d })`) or `el.animate(keyframes, options)` cancelled via `signal.addEventListener("abort", () => anim.cancel(), { once: true })`.

---

## `op` — Deep-Dive Feature & API Reference

`op` coordinates **isolated or keyed async concurrency**, **cascaded `AbortSignal` lifetimes**, and **microtask-batched reactive state** with zero DOM dependencies.

### 1. All `op()` Call Overloads

| Overload                  | Return Value                       | Runtime Semantics                                                                                                                                                                                                            |
| :------------------------ | :--------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`op(fn)`**              | `Promise<Awaited<T> \| undefined>` | Executes `fn(ctx)` inside a fresh **isolated** scope (never cancels concurrent unkeyed `op()` scopes).                                                                                                                       |
| **`op(options, fn)`**     | `Promise<Awaited<T> \| undefined>` | Executes `fn(ctx)` in an isolated scope (when `key` is omitted) or in concurrency lane `options.key` (aborting any prior active run in `key` unless `abort: false`). Resolves to `undefined` whenever aborted or superseded. |
| **`op({ key: "lane" })`** | `Promise<undefined>`               | **Targeted lane abort:** Immediately aborts the active scope in `"lane"` and detaches its listeners/bindings.                                                                                                                |
| **`op()`**                | `Promise<undefined>`               | **Global teardown:** Immediately aborts all active keyed lanes _and_ all active isolated unkeyed scopes.                                                                                                                     |

---

### 2. `OpOptions` (`key`, `abort`, `signal`, `timeout`, `state`)

| Option    | Type          | Default                 | Behavior                                                                                                                                                                                                                                                          |
| :-------- | :------------ | :---------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `key`     | `string`      | `undefined`             | Optional concurrency lane name. Same-key calls supersede prior runs automatically (`0` stale out-of-order commits).                                                                                                                                               |
| `abort`   | `boolean`     | `true` (when `key` set) | Set `abort: false` to run under `key` without cancelling an earlier in-flight scope on that key.                                                                                                                                                                  |
| `signal`  | `AbortSignal` | `undefined`             | External parent `AbortSignal` composed via native `AbortSignal.any`. If already aborted on entry, `op` short-circuits and resolves to `undefined`.                                                                                                                |
| `timeout` | `number` (ms) | `undefined`             | Composes native `AbortSignal.timeout(ms)` into `ctx.signal`.                                                                                                                                                                                                      |
| `state`   | `TState`      | `{}` (lazy)             | Plain object (copied into a prototype-pollution-safe `Object.create(null)` store) **or** an existing parent `ctx.state` proxy (shares the underlying reactive store while scoping all new `bind()` and `addEventListener()` calls to the child scope's `signal`). |

---

### 3. `OpContext` (`signal`, `state`, `abort`, `track`, `bind`)

- **`ctx.signal` (`AbortSignal`):** Pass directly to `fetch(url, { signal })`, `addEventListener(evt, fn, { signal })`, or child `op({ signal }, ...)` calls.
- **`ctx.abort(reason?)`:** Imperatively aborts the current scope.
- **`ctx.state` (`Stateful<TState>`):** Native `EventTarget` wrapped in a `Proxy`:
  - Writes check `Object.is(prev, next)`—identical assignments emit zero events and schedule zero microtasks.
  - Supports `deleteProperty` (`delete state.key`) notifications alongside `set`.
  - Emits `"change:<prop>"` `CustomEvent`s (`state.addEventListener("change:qty", fn)` is auto-bound to `ctx.signal`) and supports custom `state.dispatchEvent(new CustomEvent(...))`.
- **`ctx.bind(getter, applyFn, opts?)` & `ctx.bind(effectFn, opts?) => dispose`:**
  - **Auto-tracked dependencies:** Tracks every `state.prop` read dynamically on each evaluation (across single or multiple `state` proxies, cleaning up stale branch dependencies when conditionals flip).
  - **Diamond-safe `queueMicrotask` batching:** Synchronous bursts (`state.first = "Alan"; state.last = "Turing"`) coalesce into a single microtask evaluation.
  - **`Object.is` derived memoization:** 2-arg `bind(getter, applyFn)` compares the new derived result with the previous value via `Object.is(lastVal, nextVal)` and **skips `applyFn` when unchanged** (e.g., `1,000` rows watching `() => state.selectedId === rowId` only invoke `applyFn` on the 2 rows whose selection boolean actually flipped).
  - **Manual teardown:** Returns an idempotent `dispose()` callback that immediately detaches the effect from all state keys and `AbortSignal` buckets.
- **`ctx.track(promise)`:** Attaches background async work (such as `do(el)` slot hydration promises) to the current `op` lifecycle so `await op(...)` waits for completion while swallowing `AbortError`.

---

### 4. Standalone Primitives (`op.state`, `op.bind`, `op.untrack`) & Hardening

Use standalone reactive primitives when coordinating shared state across multiple components or screens without wrapping each in a lexical `op(opts, fn)` coroutine:

- **`op.state(init?, { signal? }) => Stateful<T>`:** Creates a reactive `EventTarget` proxy directly. Supports `set` and `deleteProperty` notifications and auto-detaches listeners on `signal` abort.
- **`op.bind(fn, { signal? })` / `op.bind(getter, applyFn, { signal? }) => dispose`:** Tracks reads across **any** `op.state()` proxies dynamically on each evaluation (cleaning up stale branch subscriptions and pruning empty subscriber buckets), and returns an idempotent `dispose()` callback.
- **`op.untrack(fn) => R`:** Executes `fn()` with dependency tracking paused so state reads inside writes or reducers do not subscribe the active effect.
- **Batch error isolation, self-trigger guard & cycle breaker:** Synchronous self-writes inside a `bind()` pass do not re-queue the same effect; throwing effects do not drop sibling effects in the same microtask batch; infinite reactive ping-pong loops abort with `RangeError("op: reactive cycle detected")`.

---

## `ssr` — Deep-Dive Feature & Hydration Reference

```ts
ssr(source, attrs?, childrenOrSlots?) => SsrNode | SsrNode[]
ssr.tpl(id, markup | null) => void
```

### 1. Server Rendering & Template Registry (`ssr.tpl`)

- **1:1 call parity with `lmn`:** Supports tag names, registered `#id` `<template>` and `<symbol>` blueprints (`ssr.tpl("card", "<template>...</template>")`), inline `<markup>` strings (cached in `ssrMarkupCache`, FIFO-bounded at `500` entries), `SsrNode` in-place mutation, and `SsrNode[]` batching.
- **Security & HTML5 compliance:** Escapes `&`, `<`, `>`, and `"` across text content and attribute values (with a regex fast-path for clean strings), validates attribute names against injection, formats boolean `true` attributes as bare attributes (`disabled`), and omits closing tags on HTML5 void elements (`area`, `base`, `br`, `col`, `embed`, `hr`, `img`, `input`, `link`, `meta`, `param`, `source`, `track`, `wbr`).

### 2. `[data-lmn]` Slot Lifecycle: `ssr` vs. `lmn`

| Stage               | Call                                         | Host Tag Preserved? | `data-lmn` Attribute             | Why                                                                                                                                                  |
| :------------------ | :------------------------------------------- | :------------------ | :------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Server (`ssr`)**  | `ssr("#card-tpl", { id: "c-1", do }, slots)` | **Yes**             | **Preserved** in HTML output     | Allows the browser to locate named slots inside server-rendered HTML without shipping a duplicate JSON VDOM payload.                                 |
| **Browser (`lmn`)** | `lmn("#c-1", { do }, slots)`                 | **Yes**             | **Consumed** (`removeAttribute`) | Binds directly to existing server DOM nodes (`0` node recreation) and strips `data-lmn` so live components cannot collide with ancestor slot passes. |

---

## Composition Paradigms (`Patterns A–F`)

- **Pattern A — Inside-Out / DOM-First (`lmn -> op`):** Stamp `<template>` shells synchronously on frame 0 and return `op(...)` from `do(el, slots)` so each widget owns its local state and abort lifetime.
- **Pattern B — Outside-In / Route Coordinator (`op -> lmn`):** Wrap page or screen transitions in `await op({ key: "route", timeout: 10_000 }, ({ signal, track }) => ...)` so navigating away aborts every in-flight fetch, timer, and DOM listener atomically.
- **Pattern C — Shared State Re-Scoping:** Pass a parent `ctx.state` into `op({ state: parentState, signal: modalSignal }, ...)` so modal/drawer `bind()` effects read and mutate parent state directly and auto-detach when the modal closes.
- **Pattern D — Keyed Typeahead / Race Cancellation:** Wrap search/filter requests in `op({ key: "typeahead" }, async ({ signal }) => ...)`; superseded requests abort immediately and resolve to `undefined`, guaranteeing `0` out-of-order UI commits.
- **Pattern E — Isomorphic SSR -> In-Place Hydration:** Render initial HTML on Node/Workers with `op` + `ssr` (`track()`), send pure HTML over the wire, and attach interactivity in place with `lmn("#id", { do })`.
- **Pattern F — Headless Worker / Server `op`:** Run `lmnop/op` inside Web Workers, Service Workers, or Node background queues for timeout-bounded, abortable state machines with zero DOM overhead.

---

## Examples

Three zero-build browser applications live under `examples/`:

- **`examples/todo/index.html`** — `<template>` shell (`lmn -> op`), `[data-lmn]` live slot binding, reactive `bind()` list filtering, and `{ signal }` listener teardown.
- **`examples/chat/index.html`** — Multi-room switching with nested keyed `op` lanes (`chat-shell` -> `room-load` + `reply`), token-by-token streaming via `TextNode.nodeValue`, and instant `Stop` cancellation.
- **`examples/chart/index.html`** — Standalone animated SVG area/line chart built programmatically with `<feGaussianBlur>`, `<linearGradient>`, SMIL `<animate>`, and reactive `op` time-series updates.

```sh
python3 -m http.server 8080
# Open http://localhost:8080/examples/todo/
#      http://localhost:8080/examples/chat/
#      http://localhost:8080/examples/chart/
```

---

## Benchmarks & Bundle Budgets

All tables below are generated and verified 1:1 from `node_modules/.cache/lmnop/fragments/*.md` via `scripts/sync-readme.mjs` (timings vary across hardware and browser runs; post-GC leak verdicts and bundle byte budgets are hard CI gates).

### 1. Bundle Size Breakdown (`bench-size.md`)

<!-- bench-size.md -->
| Entry                      |   Minified | Gzip (L9) |  Brotli (Q11) | Source Map |       Budget |
| :------------------------- | ---------: | --------: | ------------: | ---------: | -----------: |
| `lmnop/lmn` (`src/lmn.js`) |  `5,406 B` | `2,362 B` | **`2,102 B`** | `23,475 B` | `<= 2,200 B` |
| `lmnop/op` (`src/op.js`)   |  `4,450 B` | `2,018 B` | **`1,872 B`** | `26,164 B` | `<= 1,900 B` |
| `lmnop/ssr` (`src/ssr.js`) |  `5,768 B` | `2,409 B` | **`2,192 B`** | `23,058 B` | `<= 2,200 B` |
| `lmnop` (`src/index.js`)   | `15,701 B` | `5,933 B` | **`5,343 B`** | `72,539 B` | `<= 5,450 B` |
<!-- /bench-size.md -->

### 2. Krausest-Style Keyed Table vs. Vanilla JS (`bench-krausest.md`)

<!-- bench-krausest.md -->
| Operation          | lmnop (ms) | vanillajs (ms) | Ratio (lmnop/vanilla) |
| :----------------- | ---------: | -------------: | --------------------: |
| `create1k`         |    `50.50` |        `48.90` |               `1.03x` |
| `replace1k`        |    `45.40` |        `46.60` |               `0.97x` |
| `partialUpdate`    |     `5.90` |         `7.70` |               `0.77x` |
| `selectRow`        |     `0.70` |        `10.40` |               `0.07x` |
| `swapRows`         |    `20.40` |        `20.20` |               `1.01x` |
| `removeRow`        |    `21.80` |        `21.60` |               `1.01x` |
| `append1k`         |    `46.30` |        `55.80` |               `0.83x` |
| `clear`            |     `5.70` |         `6.70` |               `0.85x` |
| `create10k`        |   `525.10` |       `394.30` |               `1.33x` |
| **Geometric mean** |          — |              — |           **`0.72x`** |
<!-- /bench-krausest.md -->

### 3. Standalone `op` Reactivity & Concurrency (`bench-op.md`)

<!-- bench-op.md -->
| Workload                                 |        Throughput |   Elapsed | Check                         |
| :--------------------------------------- | ----------------: | --------: | :---------------------------- |
| 1. Wide fan-out (1->1000 x 50)           | `1,338,018 upd/s` | `37.4 ms` | `sink=1275000`                |
| 2. Diamond coalescing (4->1 x 2000)      | `306,582 ticks/s` |  `6.5 ms` | `evals=2000/2000, last=20000` |
| 3. Dynamic branch switch (5000 ticks)    | `582,476 ticks/s` |  `8.6 ms` | `last=5000`                   |
| 4. Scope create/bind/abort (5000)        |    `92,451 ops/s` | `54.1 ms` | `heapDelta=0.46 MiB`          |
| 5. Keyed race storm (5000 ops, 4 lanes)  |    `96,426 ops/s` | `51.9 ms` | `stale=0`                     |
| 6. Derived memo skip (1000 x 100)        | `1,994,826 chk/s` | `50.1 ms` | `applies=199/199`             |
| 7. Standalone state/bind/dispose (10000) |   `473,074 ops/s` | `21.1 ms` | `heapDelta=-9.75 MiB`         |
<!-- /bench-op.md -->

### 4. Standalone `ssr` Serialization & Async Hydration (`bench-ssr.md`)

<!-- bench-ssr.md -->
| Workload                                  |        Throughput |    Elapsed | Check             |
| :---------------------------------------- | ----------------: | ---------: | :---------------- |
| 1. Template table render (1000 rows x 10) |   `80,734 rows/s` | `123.9 ms` | `bytes=135,703`   |
| 2. Clean text tree (10,000 nodes)         | `790,808 nodes/s` |  `12.6 ms` | `bytes=648,899`   |
| 3. XSS-escaped tree (10,000 nodes)        | `242,903 nodes/s` |  `41.2 ms` | `bytes=1,238,899` |
| 4. Async op + ssr track() (2,000 reqs)    |    `45,334 req/s` |  `44.1 ms` | `bytes=105`       |
<!-- /bench-ssr.md -->

### 5. Headless Chromium CDP & Leak Gate (`bench-cdp.md`)

<!-- bench-cdp.md -->
| Phase                                 |       Throughput |     Elapsed |  Nodes | Listeners | HeapUsed | Layouts |
| :------------------------------------ | ---------------: | ----------: | -----: | --------: | -------: | ------: |
| 0. Baseline (idle)                    |                — |           — |     19 |         0 | 0.51 MiB |       2 |
| 1. Burst prepend (25,000 rows)        |  `15,631 rows/s` | `1599.4 ms` | 175020 |         0 | 1.13 MiB |       1 |
| 2. async do(el) stream (100,000 rows) | `419,992 rows/s` |  `238.1 ms` |  35020 |         1 | 1.09 MiB |       2 |
| 3. State + do() click (10,000x10)     |  `356,506 upd/s` |  `280.5 ms` |  20019 |     10001 | 6.56 MiB |       1 |
| 4. Async race storm (2,500 ops)       |   `26,042 ops/s` |   `96.0 ms` |     20 |         3 | 0.80 MiB |       2 |
| 5. Post-teardown + GC                 |                — |           — |     19 |         0 | 0.78 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`
<!-- /bench-cdp.md -->

---

## Development & Architectural Verification (`.exert.jsonl`)

Requires **Node.js >= 26** and a local Chrome/Chromium binary for real-browser CDP coverage and benchmarks. Repository invariants are enforced on `pre-commit`, `commit-msg`, `pre-push`, and CI via `.exert.jsonl` + `scripts/hooks.mjs`:

- **`X01` Decoupled Zero-Dep Kernel:** `0` runtime dependencies in `package.json` and `0` cross-imports between `src/lmn.js`, `src/op.js`, and `src/ssr.js`.
- **`X02` Browser-Safe Sources:** `src/*.js` never references `node:*` builtins, `process`, or `Buffer`.
- **`X03` Brotli Budgets & External Maps:** `index <= 5,450 B`, `lmn <= 2,200 B`, `op <= 1,900 B`, `ssr <= 2,200 B` (minified + Brotli Q11) with external `.map` files under `node_modules/.cache/lmnop/bundle/`.
- **`X04` Dual-Runtime V8 Coverage:** `>= 95%` lines, `>= 95%` functions, and `>= 90%` branches across Node V8 (`op.js`, `ssr.js`) and headless Chromium CDP V8 (`lmn.js`).
- **`X05` Formatting, LF & Single-Config TS 7:** LF-only line endings, Biome lint/format clean, and strict `tsc -p tsconfig.json` across `src/`, `scripts/`, and `tests/`.
- **`X06` SHA-Pinned Workflows:** External GitHub Actions pinned to 40-char commit SHAs matching the latest stable SemVer tag (`npm run actions:check`).
- **`X07` Clean Workspace Root:** All ephemeral bundles, maps, and markdown fragments stay isolated under `node_modules/.cache/lmnop/`.
- **`X08` 1:1 Living Documentation:** `README.md` named markers (`<!-- *.md -->`), Brotli budget badge, and `.exert.jsonl` `X03` rule match `package.json`, `src/index.d.ts`, `tests/bench-size.mjs`, and benchmark fragments 1:1.

---

## NPM Scripts (`1:1` with `package.json`)

<!-- scripts.md -->
| Script                    | Command                                                                                                                                                                                                                |
| :------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm install` (`prepare`) | `node scripts/hooks.mjs install`                                                                                                                                                                                       |
| `npm run format`          | `biome check --write .`                                                                                                                                                                                                |
| `npm run lint`            | `biome check .`                                                                                                                                                                                                        |
| `npm run lint:fix`        | `biome check --write .`                                                                                                                                                                                                |
| `npm run typecheck`       | `tsc -p tsconfig.json`                                                                                                                                                                                                 |
| `npm run sync`            | `node scripts/sync-readme.mjs --write`                                                                                                                                                                                 |
| `npm run verify`          | `node scripts/hooks.mjs verify`                                                                                                                                                                                        |
| `npm run test`            | `node --test tests/*.test.mjs`                                                                                                                                                                                         |
| `npm run test:cov`        | `node --test --experimental-test-coverage --test-coverage-include="src/op.js" --test-coverage-include="src/ssr.js" --test-coverage-lines=95 --test-coverage-functions=95 --test-coverage-branches=90 tests/*.test.mjs` |
| `npm run size`            | `node tests/bench-size.mjs`                                                                                                                                                                                            |
| `npm run bench`           | `node tests/bench-cdp.mjs`                                                                                                                                                                                             |
| `npm run bench:op`        | `node tests/bench-op.mjs`                                                                                                                                                                                              |
| `npm run bench:ssr`       | `node tests/bench-ssr.mjs`                                                                                                                                                                                             |
| `npm run bench:krausest`  | `node tests/bench-krausest-cdp.mjs`                                                                                                                                                                                    |
| `npm run bench:all`       | `npm run size && npm run bench:op && npm run bench:ssr && npm run bench && npm run bench:krausest && npm run sync`                                                                                                     |
| `npm run check`           | `npm run lint && npm run typecheck && npm run test:cov && npm run size && npm run verify`                                                                                                                              |
| `npm run actions:pin`     | `node scripts/check-actions.mjs --write`                                                                                                                                                                               |
| `npm run actions:check`   | `node scripts/check-actions.mjs`                                                                                                                                                                                       |
| `npm run ci`              | `npm run actions:check && npm run check && npm run bench`                                                                                                                                                              |
<!-- /scripts.md -->

## License

MIT
