# lmnop

[![CI](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml/badge.svg)](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/gunawanwijaya/lmnop)](https://github.com/gunawanwijaya/lmnop/releases)
[![Brotli Size](https://img.shields.io/badge/brotli-3.05%20KB-brightgreen)](#benchmarks)
[![Coverage](https://img.shields.io/badge/coverage-99.5%25-brightgreen)](#development--verification)
[![Dependencies](https://img.shields.io/badge/dependencies-0-blue)](#why-lmnop-philosophy)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)

Zero-dependency, zero-VDOM DOM construction (`lmn`) and scoped async/reactive state coordination (`op`) built directly on native Web APIs (`<template>`, `EventTarget`, `AbortController`, `AbortSignal.any`, `AbortSignal.timeout`, `queueMicrotask`).

- **Strictly decoupled:** `lmn` and `op` have **zero cross-imports**—use `lmnop/lmn` for pure DOM manipulation, `lmnop/op` for pure async/reactive state (Browser, Workers, or Node), or `lmnop` for both
- **Tiny footprint:** `3,048 B` brotli / `3,355 B` gzip (`7,940 B` minified, `0` runtime dependencies, pure ESM + `.d.ts`)
- **Near-native speed:** `1.04x` geometric mean vs. raw `vanillajs` on Krausest-style keyed table benchmarks, and `5.9M+ upd/s` on standalone reactive fan-out
- **Deterministic & leak-free:** Flat 1:1 HTML attributes (with `console.warn` sanity checks on non-primitive/invalid attrs) and `AbortSignal`-scoped lifetimes (`+0` nodes, `+0` listeners post-GC)

---

## Why `lmnop`? (Philosophy)

### Why a Thin-Only Library

Modern browsers already ship the hardest parts of UI engineering as C++ primitives: `<template>` cloning, `DocumentFragment` batching, `EventTarget`, `AbortController`, `AbortSignal.any`, `AbortSignal.timeout`, and `queueMicrotask`. Most frameworks re-implement these behind virtual DOMs, custom compilers, synthetic event systems, and proprietary lifecycle registries—adding kilobytes of runtime overhead and indirection.

`lmnop` stays intentionally thin:

- **No VDOM or diffing engine:** Direct DOM creation, `<template>` cloning, and in-place `TextNode.nodeValue` updates keep performance at ~`1.0x` of raw `vanillajs`.
- **No build step or compiler:** Standard ESM + JSDoc/TypeScript types run directly in browsers, Node, and Workers.
- **No hidden magic:** Attributes map 1:1 to `setAttribute`/`removeAttribute`, events use native `addEventListener(..., { signal })`, and reactive updates use explicit `bind()` and `track()`.

### Why `lmn` and `op` Are Strictly Separate

DOM manipulation and async/reactive coordination are orthogonal problems:

- **`lmnop/lmn`** is a stateless DOM/SVG/template builder and mutator. It knows nothing about state, signals, or async lanes.
- **`lmnop/op`** is a DOM-free async concurrency and reactive state coordinator. It runs anywhere `EventTarget` and `AbortSignal` exist (including Node.js and Cloudflare/Web Workers).

Keeping them independent means zero hidden global coupling, clean tree-shaking, and the freedom to adopt either half on its own.

---

## Install & Imports

```sh
npm install lmnop
```

```js
// Both modules
import { lmn, op } from "lmnop";

// Or import only what you need (zero cross-imports)
import { lmn } from "lmnop/lmn";
import { op } from "lmnop/op";
```

---

## Features

### `lmn` (Standalone DOM Builder & Mutator)

- **Universal sources:** HTML tags, SVG tags (including camelCase tags like `linearGradient`, `clipPath`, `foreignObject`), custom elements, `#id` lookups (`<template>`, `<symbol>`, or live `Element`), `DocumentFragment`, cached markup strings (with table-tag recovery for `<tr>`/`<td>`/`<tbody>`/`<col>`), and `Element | Element[]` in-place mutation.
- **Flat 1:1 attributes + sanity checks:** `false` / `null` / `undefined` removes an attribute; `true` sets `""`. Passing an object/function as an attribute (or an invalid attribute name) logs a clear `console.warn` instead of silently writing `[object Object]` or throwing unhandled errors.
- **`[data-lmn]` slots & `do(el, slots)`:** Replace `[data-lmn="key"]` placeholders or hydrate live slot references inside `do(el, slots)`. `querySelectorAll("[data-lmn]")` is skipped automatically when `do` takes fewer than 2 arguments.
- **Cross-realm (`iframe`) safe:** Uses `nodeType` checks, `ownerDocument`, and `importNode` instead of `instanceof Node`/`Element`.

### `op` (Standalone Async & Reactive Coordinator)

- **Keyed concurrency lanes:** `op({ key: "search" }, fn)` automatically aborts any prior in-flight `op` in the `"search"` lane (opt out with `abort: false`). Stale completions resolve to `undefined` so out-of-order responses never commit.
- **Native timeouts & signal cascading:** Pass `timeout: 5000` (`AbortSignal.timeout`) and/or a parent `signal` (`AbortSignal.any`). Calling `abort()` inside `op`—or `op({ key })` / `op()` from outside—disposes the scope and detaches all listeners.
- **Prototype-safe `EventTarget` state:** `state` is a `Proxy` over a native `EventTarget` backed by `Object.create(null)`, supporting `state.addEventListener("change:prop", ...)` and custom `dispatchEvent` pulses.
- **Coalesced `bind()` & `track()`:** `bind(getter, apply)` batches diamond/multi-property writes into a single `queueMicrotask` flush and detaches on abort; `track(promise)` joins async hydration tasks to `await op(...)`.

---

## Quick Start

### 1. Standalone `lmn` (Pure DOM)

```js
import { lmn } from "lmnop/lmn";

const card = lmn("article", { class: "card", "data-ready": true }, [
  lmn("h2", null, "Kopi Susu"),
  lmn("p", null, "Rp 18.000"),
]);

// In-place mutation (reuses existing TextNode via nodeValue)
lmn(card.firstElementChild, null, "Es Kopi Susu");
```

### 2. Standalone `op` (Zero DOM — Browser, Worker, or Node)

```js
import { op } from "lmnop/op";

await op(
  { key: "sync", timeout: 5000, state: { status: "idle", count: 0 } },
  async ({ state, signal, bind }) => {
    bind(
      () => `${state.status}:${state.count}`,
      (val) => console.log("state ->", val),
    );

    const res = await fetch("https://example.com/api", { signal });
    state.status = res.ok ? "ok" : "err";
    state.count += 1;
  },
);
```

### 3. Composing `op` + `lmn` (Templates, Slots, `bind`, `track`, `signal`)

```js
import { lmn, op } from "lmnop";

await op(
  { key: "catalog", timeout: 8000, state: { ready: 0 } },
  ({ state, signal, track, bind }) => {
    const statusEl = lmn("output");
    bind(
      () => `Hydrated: ${state.ready}`,
      (text) => lmn(statusEl, null, String(text)),
    );

    const card = lmn("#product-card", {
      do(el, { title, price }) {
        track(
          (async () => {
            const res = await fetch("/api/item/1", { signal });
            const item = await res.json();
            lmn(title, null, item.name);
            lmn(price, null, item.price);
            lmn(el, { "data-loading": false });
            state.ready += 1;
          })(),
        );
      },
    });

    document.getElementById("app").replaceChildren(statusEl, card);
  },
);
```

---

## Examples

Two zero-build examples are included under `examples/`:

- **`examples/todo/index.html`** — `<template>` cloning, `[data-lmn]` slots, `state` + `bind` filtering, and `{ signal }` event cleanup.
- **`examples/chat/index.html`** — Multi-room switching with keyed `op` lanes (`room-load` + `reply`), token-by-token streaming via `lmn` in-place text updates, and instant `Stop` cancellation.

Serve the repo root with any static HTTP server:

```sh
python3 -m http.server 8080
```

Then open `http://localhost:8080/examples/todo/` or `http://localhost:8080/examples/chat/`.

---

## API Reference

| Export              | Signature                                                 | Behavior                                                                                                                                                                                               |
| :------------------ | :-------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`lmn`**           | `lmn(source, attrs?, childrenOrSlots?)`                   | Creates or mutates an HTML/SVG/custom element, `#id`, `DocumentFragment`, cached markup string, or `Element[]`. All `attrs` keys except `do(el, slots)` map 1:1 to `setAttribute` / `removeAttribute`. |
| **`op`**            | `op(opts?, ({ state, signal, abort, track, bind }) => T)` | Runs a sync or async callback in lane `opts.key` (default `"*"`), superseding prior scopes unless `opts.abort === false`, and composing `opts.signal` + `opts.timeout`.                                |
| **`op` (teardown)** | `op({ key })` / `op()`                                    | Aborts the active scope in `key`, or all active lanes when called with no arguments.                                                                                                                   |

---

## Benchmarks

### 1. Krausest-Style Keyed Table vs. Vanilla JS (`npm run bench:krausest`)

Paired interleaved runs in headless Chromium (`scripts/bench-krausest-cdp.mjs`, median of 3 rounds):

| Operation          | `lmnop` (ms) | `vanillajs` (ms) | Ratio (`lmnop` / `vanilla`) |
| :----------------- | -----------: | ---------------: | --------------------------: |
| `create1k`         |       `35.0` |           `29.3` |                     `1.19x` |
| `replace1k`        |       `23.8` |           `23.0` |                     `1.03x` |
| `partialUpdate`    |        `3.0` |            `3.4` |                     `0.88x` |
| `selectRow`        |        `5.0` |            `6.0` |                     `0.83x` |
| `swapRows`         |       `18.6` |           `19.0` |                     `0.98x` |
| `removeRow`        |       `18.8` |           `18.2` |                     `1.03x` |
| `append1k`         |       `29.7` |           `30.4` |                     `0.98x` |
| `clear`            |        `3.5` |            `3.2` |                     `1.09x` |
| `create10k`        |      `264.3` |          `189.3` |                     `1.40x` |
| **Geometric mean** |            — |                — |                 **`1.04x`** |

### 2. Standalone `op` Reactivity & Concurrency (`npm run bench:op`)

Pure Node.js, zero DOM (`scripts/bench-op.mjs`):

| Workload                                |          Throughput |   Elapsed | Verification      |
| :-------------------------------------- | ------------------: | --------: | :---------------- |
| Wide fan-out (`1 -> 1,000 × 50`)        |   `5,939,233 upd/s` |  `8.4 ms` | `sink=1275000`    |
| Diamond coalescing (`4 -> 1 × 2,000`)   |   `526,384 ticks/s` |  `3.8 ms` | `evals=2000/2000` |
| Dynamic branch switch (`5,000` ticks)   | `1,452,491 ticks/s` |  `3.4 ms` | `last=5000`       |
| Scope create / bind / abort (`5,000`)   |     `181,222 ops/s` | `27.6 ms` | clean teardown    |
| Keyed race storm (`5,000` ops, 4 lanes) |     `151,384 ops/s` | `33.0 ms` | `stale=0`         |

### 3. Headless Chromium CDP & Leak Gate (`npm run bench`)

Measured via raw Chrome DevTools Protocol (`Performance.getMetrics` + `HeapProfiler.collectGarbage`):

| Track                 | Workload                        |                    Throughput | Post-GC Verdict             |
| :-------------------- | :------------------------------ | ----------------------------: | :-------------------------- |
| Burst prepend         | `25,000` `<tr>` rows            |  `29,353 rows/s` (`851.7 ms`) | `+0` nodes / `+0` listeners |
| `async do(el)` stream | `100,000` rows (`window=5,000`) | `750,751 rows/s` (`133.2 ms`) | `+0` nodes / `+0` listeners |
| State + `do()` click  | `10,000` buttons × `10` ticks   |  `834,725 upd/s` (`119.8 ms`) | `+0` nodes / `+0` listeners |
| Async race storm      | `2,500` keyed `op()` calls      |    `38,580 ops/s` (`64.8 ms`) | `0` stale commits           |

---

## Development & Verification

Requires **Node.js >= 26** and a local Chrome/Chromium binary for CDP benchmarks. All tooling (`@biomejs/biome`, `typescript`, `esbuild`, `node --test`) is configured inside `package.json`:

```sh
npm ci
npm run check          # Biome lint + tsc (browser & Node) + >=95% V8 coverage + brotli budget
npm run bench          # Headless Chromium CDP benchmark & memory/listener leak gate
npm run bench:op       # Standalone op reactivity & concurrency benchmark (Node)
npm run bench:krausest # Paired lmnop vs. vanillajs Krausest-style table benchmark (CDP)
npm run actions:pin    # Pin .github/workflows/*.yml actions to latest remote tag SHAs
npm run ci             # actions:check + check + bench
```

## License

MIT
