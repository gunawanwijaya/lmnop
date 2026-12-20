# <img src="./assets/lmnop-icon.svg" width="28" height="28" valign="middle" alt=""> lmnop `v0.6.1`

[![CI](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml/badge.svg)](https://github.com/gunawanwijaya/lmnop/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/lmnop)](https://www.npmjs.com/package/lmnop)
[![Release](https://img.shields.io/github/v/release/gunawanwijaya/lmnop)](https://github.com/gunawanwijaya/lmnop/releases)
[![Coverage](https://img.shields.io/badge/V8%20coverage-100.0%25%20Node%20%7C%20100.0%25%20CDP-brightgreen)](./QUALITY.md)
[![Module](https://img.shields.io/badge/module-ESM%20%2B%20.d.ts-3178C6)](#install--package-exports)
[![Node Engine](https://img.shields.io/badge/node-%3E%3D26.0.0-339933)](#development--verification)
[![Dependencies](https://img.shields.io/badge/dependencies-0-blue)](#architecture)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)

Zero-dependency, zero-VDOM web stack built on native platform primitives (`<template>`, `DOMParser`, `CustomElements`, `EventTarget`, `AbortSignal.any`, `AbortSignal.timeout`, `ResizeObserver`, `IntersectionObserver`, `queueMicrotask`, and TypedArrays).

This root README is the **at-a-glance checkpoint for `v0.6.1`**. Full specifications, API contracts, usage rules, pitfalls, performance invariants, and fail-fast error tables live in the three paired product manuals under `docs/`.

---

## Product Manuals (Paired Two-Syllable Pillars)

| Pillar & Manual                        | Paired Modules   | Runtime Split                                                                                                                                  | Brotli Q11 (Budget)                            | V8 Coverage                          |
| :------------------------------------- | :--------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------- | :----------------------------------- |
| **[`docs/lmnop.md`](./docs/lmnop.md)** | **`lmn` + `op`** | `lmn` (DOM/SVG/templates/gestures/hints + headless `ssr`) · `op` (0-DOM lanes, reactive `state`, 6ms `scheduler`, `stream`)                    | **`6.99 KB`** (`<= 8.50 KB`)                   | `100%` lines/funcs · `96%+` branches |
| **[`docs/layar.md`](./docs/layar.md)** | **`lay` + `ar`** | `lay` (`<lay-ar>` flat-DOM spatial stage, split tiling, `lanes`) · `ar` (0-DOM job scheduler, `ar.limit()`, T/X-junction solver)               | **`13.73 KB`** (`<= 14.50 KB`) + `1.70 KB` CSS | `100%` lines/funcs · `96%+` branches |
| **[`docs/davis.md`](./docs/davis.md)** | **`da` + `vis`** | `da` (0-DOM columnar `PlanSpec` DAG, `fixed:0..18`, ring/align/M4/topology) · `vis` (`<da-vis>` 9-mode SVG/Canvas governor, `graph`, `cursor`) | **`30.82 KB`** (`<= 36.00 KB`) + `0.92 KB` CSS | `100%` lines/funcs · `96%+` branches |
| **[`QUALITY.md`](./QUALITY.md)**       | **Audit Ledger** | Full per-file Node & Chromium CDP V8 coverage, benchmarks, leak gates & test matrix                                                            | 15 tracked bundles (`X03`)                     | 30 gated modules (`X04`)             |

Live interactive showcase: run `npm run serve` and open `http://localhost:8080/examples/` (16 routes across `#suite`, `#lmn`, `#op`, `#lay`, `#ar`, `#da`, and `#vis`).

---

## Architecture

Strict two-layer Directed Acyclic Graph (`0` runtime dependencies, `0` cross-imports between sibling syllables `lay <-> ar` or `da <-> vis`, verified by `.exert.jsonl` rule `X01`):

```text
  ┌──────────────────────────────┐    ┌──────────────────────────────┐
  │   Layer 2: layar (Stage)     │    │   Layer 2: davis (Data/Vis)  │
  │                              │    │                              │
  │  lmnop/layar/lay   layar/ar  │    │  lmnop/davis/vis   davis/da  │
  │  (lmn + op)        (op only) │    │  (lmn + scheduler) (op only) │
  └──────┬────────────────┬──────┘    └──────┬────────────────┬──────┘
         │                │                  │                │
         ▼                ▼                  ▼                ▼
  ┌──────────────────────────────────────────────────────────────────┐
  │                      Layer 1: lmnop Kernel                       │
  │                                                                  │
  │  lmnop/lmn/{dom,ssr,template,resize,gesture,hints}               │
  │  lmnop/op/{scope,signal,scheduler,stream}  (0 DOM)               │
  └──────────────────────────────────────────────────────────────────┘
```

Cross-syllable coordination uses `Symbol.for(...)` protocols (`layar.onRefresh`, `layar.wake`, `davis.frame`, `davis.quota`, `davis.open`, `lmnop.pressure`, `lmnop.inspect`), so headless imports (`lmnop/op`, `lmnop/lmn/ssr`, `lmnop/layar/ar`, `lmnop/davis/da`) pull **0 bytes** of DOM code in Node.js or Web Workers.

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

---

## Quick Start (3 Pillars in 30 Lines)

```js
import { lmn, op } from "lmnop";
import { ar, lay } from "lmnop/layar";
import { da, vis } from "lmnop/davis";

// 1. lmn + op: keyed concurrency lane + reactive state + direct DOM patching
const badge = lmn("span", { class: "status" }, "idle");
await op({ key: "boot", timeout: 3000, state: { ok: false } }, async ({ state, bind }) => {
  bind(
    () => (state.ok ? "ready" : "loading"),
    (txt) => lmn(badge, null, txt),
  );
  state.ok = true;
});

// 2. da + vis: columnar frame -> auto-governed <da-vis> line chart
const frame = da.frame(
  [
    [0, 1, 2, 3],
    [12, 19, 15, 24],
  ],
  { cols: ["t", "ms"] },
);
const chart = vis.line(frame, { label: "Latency (ms)" });

// 3. lay + ar: synchronous spatial stage + attention-aware background refresh
const stage = lay(
  {
    views: { main: { status: { index: 0 }, metrics: { index: 1, split: "right", of: "status" } } },
    panes: {
      status: { mount: () => badge },
      metrics: { state: { ticks: 0 }, mount: () => chart },
    },
  },
  { metrics: ar(({ state }) => ({ ticks: state.ticks + 1 }), { every: 5000 }) },
  { view: "main" },
);
document.getElementById("app").replaceChildren(stage);
```

Import `lmnop/layar/layar.css` and `lmnop/davis/davis.css` for base layout and `light-dark()` theme tokens.

---

## Bundle Size Budgets (`v0.6.1`)

Auto-synced by `npm run sync` (full coverage & benchmark ledger in [`QUALITY.md`](./QUALITY.md)):

<!-- bench-size.md -->
| Bundle                                       |    Minified |  Gzip (L9) |   Brotli (Q11) |  Source Map |        Budget |
| :------------------------------------------- | ----------: | ---------: | -------------: | ----------: | ------------: |
| `lmnop` (`src/lmnop.js`)                     |  `19,818 B` |  `7,756 B` |  **`6,988 B`** |  `99,171 B` |  `<= 8,500 B` |
| `lmnop/lmn` (`src/lmn/lmn.js`)               |  `13,768 B` |  `5,490 B` |  **`4,916 B`** |  `63,919 B` |  `<= 6,000 B` |
| `lmnop/op` (`src/op/op.js`)                  |   `6,000 B` |  `2,576 B` |  **`2,376 B`** |  `35,354 B` |  `<= 3,000 B` |
| `lmnop/ssr` (`src/lmn/ssr.js`)               |   `8,053 B` |  `3,085 B` |  **`2,792 B`** |  `33,547 B` |  `<= 3,600 B` |
| `lmnop/lmn/hints` (`src/lmn/hints.js`)       |   `2,887 B` |  `1,361 B` |  **`1,212 B`** |   `9,986 B` |  `<= 1,800 B` |
| `lmnop/op/scheduler` (`src/op/scheduler.js`) |   `3,967 B` |  `1,788 B` |  **`1,610 B`** |  `18,783 B` |  `<= 1,800 B` |
| `lmnop/lmn/gesture` (`src/lmn/gesture.js`)   |   `7,878 B` |  `3,217 B` |  **`2,931 B`** |  `41,778 B` |  `<= 3,200 B` |
| `lmnop/layar` (`src/layar/layar.js`)         |  `41,432 B` | `15,276 B` | **`13,731 B`** | `189,451 B` | `<= 14,500 B` |
| `lmnop/layar/lay` (`src/layar/lay/lay.js`)   |  `36,456 B` | `13,443 B` | **`12,089 B`** | `165,355 B` | `<= 14,000 B` |
| `lmnop/layar/ar` (`src/layar/ar/ar.js`)      |   `4,930 B` |  `2,266 B` |  **`2,063 B`** |  `24,150 B` |  `<= 2,600 B` |
| `lmnop/davis` (`src/davis/davis.js`)         | `102,578 B` | `35,072 B` | **`30,968 B`** | `439,658 B` | `<= 36,000 B` |
| `lmnop/davis/da` (`src/davis/da/da.js`)      |  `38,443 B` | `13,181 B` | **`11,878 B`** | `175,021 B` | `<= 14,000 B` |
| `lmnop/davis/vis` (`src/davis/vis/vis.js`)   |  `65,609 B` | `23,086 B` | **`20,404 B`** | `275,911 B` | `<= 24,000 B` |
| `layar.css` (`src/layar/layar.css`)          |   `7,224 B` |  `1,930 B` |  **`1,702 B`** |  `17,219 B` |  `<= 2,500 B` |
| `davis.css` (`src/davis/davis.css`)          |   `2,681 B` |  `1,090 B` |    **`921 B`** |   `5,731 B` |  `<= 1,400 B` |
<!-- /bench-size.md -->

---

## Development & Verification

Requires **Node.js >= 26**, a local Chrome/Chromium binary (`CHROME_BIN` if not on `PATH`; `CHROME_NO_SANDBOX=1` when un-sandboxed) for CDP coverage and benchmarks, and `tar` + outbound HTTPS on first run to cache SHA-256-verified `exert` and `esbuild` binaries under `node_modules/.bin/`.

```sh
npm run serve      # local dev server for examples/ (http://localhost:8080/examples/)
npm run check      # lint + typecheck (3 tsconfigs) + Node & CDP V8 cov + Brotli size + verify
npm run sync       # regenerate living tables across README.md, QUALITY.md & docs/*.md
npm run bench      # Node & Chromium CDP throughput and post-GC leak gates
npm run ci         # actions:check + bench + check (strict)
```

Enforced `.exert.jsonl` gates: **`X01`** zero-dep two-layer DAG, **`X02`** browser-safe `src/` & `extensions/`, **`X03`** Brotli budgets + external maps, **`X04`** `100%` line/function V8 coverage, **`X05`** LF + Biome + strict TypeScript, **`X06`** SHA-pinned GitHub Actions, **`X07`** cache isolation, **`X08`** 30-marker doc parity, **`X09`** code health (`<= 850` lines/file, cycle/orphan/sink guards).

---

## Release Checkpoint & Next (`v0.7.0` Direction)

- **`v0.6.1` (current):** Decoupled `davis/vis` via direct renderer driver injection (`_mount.js`) with zero import cycles so leaf subpaths (`spark`, `line`, `area`, `bar`, `candle`) tree-shake unused renderers, cached per-chart `--vis-*` theme probes in `_paint.js`, and removed per-sample scratch allocations and redundant `col.js` imports in `da/ring` & `da/align`.
- **`v0.6.0`:** Hardened fail-fast validation across all 6 modules, `O(1)` `AbortSignal` multiplexing in `op/scheduler`, cached Canvas LOD theme/style probes in `vis/graph`, hoisted tiling reflows in `lay`, and unified SPA showcase in `examples/`.
- **Planned `v0.7.0` cut:** Plain `<div>` hosts replacing `<lay-ar>`/`<da-vis>` with donut `@scope` stylesheets, first-class `axes: false` & per-series `series: SeriesStyle[]` on `vis.line`, `gapPolicy: "hold-dashed" | "band"`, built-in `lay:dragstart`/`lay:dragend` pressure handshakes, and `storageKey` persistence.

---

## License

MIT
