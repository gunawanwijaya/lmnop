# <img src="../assets/layar-icon.svg" width="28" height="28" valign="middle" alt=""> layar (`lay` + `ar`)

[![Part of lmnop](https://img.shields.io/badge/lmnop-Layer%202%20Spatial%20Stage-3178C6)](../README.md)
[![Brotli](https://img.shields.io/badge/brotli-9.18KB%20lay%20%7C%201.94KB%20ar%20%7C%2010.82KB%20layar-brightgreen)](#benchmarks-coverage--bundle-budgets)
[![V8 Coverage](https://img.shields.io/badge/V8%20coverage-100.0%25%20lay%20%7C%20100.0%25%20ar-brightgreen)](../QUALITY.md)
[![Kernel Deps](https://img.shields.io/badge/kernel%20deps-dom%20%2B%20op%20%2B%20hints%20%2B%20loop%20%2B%20gesture%20(0%20external)-blue)](#why-layar-philosophy--kernel-dependencies)

Synchronous multi-view spatial screen stage (`lmnop/lay`) and zero-DOM attention-aware job scheduler (`lmnop/ar`), exported together from `lmnop/layar`.

---

## Table of Contents

1. [Why `layar`? (Philosophy & Kernel Dependencies)](#why-layar-philosophy--kernel-dependencies)
2. [Subpath Exports & Import Map](#subpath-exports--import-map)
3. [Quick Start](#quick-start)
4. [Exported API Contract (`1:1` with `layar/src/layar.d.ts`)](#exported-api-contract-11-with-layarsrclayardts)
5. [`lay` — Synchronous Spatial Stage Specification](#lay--synchronous-spatial-stage-specification)
6. [`ar` — Zero-DOM Attention-Aware Scheduler Specification](#ar--zero-dom-attention-aware-scheduler-specification)
7. [`extensions/layar/*` — Zero-Import Dangling Extensions](#extensionslayar--zero-import-dangling-extensions)
8. [API Design Rationale & Trade-Offs (Pros & Cons)](#api-design-rationale--trade-offs-pros--cons)
9. [Composition Paradigms (`Patterns A–D`)](#composition-paradigms-patterns-ad)
10. [Known Limitations & Operational Boundaries](#known-limitations--operational-boundaries)
11. [Roadmap](#roadmap)
12. [Benchmarks, Coverage & Bundle Budgets](#benchmarks-coverage--bundle-budgets)

---

## Why `layar`? (Philosophy & Kernel Dependencies)

[`lmnop`](../README.md) manages **elements and signals**; `layar` manages **screen real estate and CPU/GPU attention**. Multi-pane operational screens (dashboards, POS terminals, telemetry walls) typically tangle spatial layout, async polling/streaming, and DOM rendering together. `layar` splits them into two decoupled Layer-2 modules with **zero cross-imports** (`X01`):

```text
  layar/src/lay.js (<lay-ar> stage)               layar/src/ar.js (0-DOM scheduler)
     │            │            │                                │
     ▼            ▼            ▼                                ▼
src/dom.js  src/{hints,loop,gesture}.js  src/op.js ◄─────── src/op.js
```

| Module                   | Runtime Realm                           | Kernel Imports (`src/`)                  | Peer Imports (`lay` <-> `ar`) | Brotli Q11 (Budget)            | V8 Coverage (Lines / Branches / Funcs) |
| :----------------------- | :-------------------------------------- | :--------------------------------------- | :---------------------------- | :----------------------------- | :------------------------------------- |
| **`lmnop/lay`**          | Browser / DOM (`<lay-ar>`)              | `src/dom.js`, `src/op.js`, `src/a11y.js` | **`0`**                       | **`9,179 B`** (`<= 20,000 B`)  | **`100.00%`** / `91.17%` / `100.00%`   |
| **`lmnop/ar`**           | Any JS runtime (Browser, Workers, Node) | `src/op.js` (**`0`** DOM)                | **`0`**                       | **`1,942 B`** (`<= 6,900 B`)   | **`100.00%`** / `96.47%` / `100.00%`   |
| **`lmnop/layar`**        | Browser / DOM (barrel re-export)        | `lay.js` + `ar.js`                       | Barrel only                   | **`10,823 B`** (`<= 13,200 B`) | Covered via `lay` + `ar`               |
| **`extensions/layar/*`** | App / Static ESM (outside npm tarball)  | **`0`** (injected `ctx`)                 | **`0`**                       | ~`0.6–1.2 KB` each             | Verified in `layar-unit.test.mjs`      |

Cross-module handshakes (`lay` <-> `ar` refresh, viewport wake, and `inspect()` telemetry) use global symbols (`Symbol.for("layar.onRefresh")`, `Symbol.for("layar.wake")`, `Symbol.for("lmnop.inspect")`) so either module can be consumed independently.

---

## Subpath Exports & Import Map

| Specifier                     | Entry                      | Type Declarations        | Role                                                                                                     |
| :---------------------------- | :------------------------- | :----------------------- | :------------------------------------------------------------------------------------------------------- |
| `lmnop/layar`                 | `./layar/src/layar.js`     | `./layar/src/layar.d.ts` | Combined stage (`lay`) + attention-aware scheduler (`ar`)                                                |
| `lmnop/lay`                   | `./layar/src/lay.js`       | `./layar/src/layar.d.ts` | Synchronous `<lay-ar>` stage, `morph()`, `refresh()`, `kill()`, `inspect()`, off-screen animation pause  |
| `lmnop/ar`                    | `./layar/src/ar.js`        | `./layar/src/layar.d.ts` | Zero-DOM job scheduler, `AsyncIterable` streaming, `ar.limit()`, `ar.inspect()`, off-screen hibernation  |
| `lmnop/layar.css`             | `./layar/styles/layar.css` | `—`                      | Scoped `@layer lmnop` + `@scope (lay-ar)` grid, `data-lanes="native\|poly"` masonry & reduced-motion CSS |
| `lmnop/schemas/layar.v1.json` | `./schemas/layar.v1.json`  | `—`                      | JSON Schema for declarative `StageSpec` manifests                                                        |

```html
<script type="importmap">
{
  "imports": {
    "lmnop/layar": "/node_modules/lmnop/layar/src/layar.js",
    "lmnop/lay": "/node_modules/lmnop/layar/src/lay.js",
    "lmnop/ar": "/node_modules/lmnop/layar/src/ar.js"
  }
}
</script>
```

---

## Quick Start

```js
import urlSync from "../extensions/layar/url.js";
import { ar, lay } from "lmnop/layar";

ar.limit(6); // Optional global concurrency cap across mounted panes

const stage = lay(
  {
    views: {
      ops: { pill: { index: 0, showTick: true }, feed: { index: 1 } },
      kiosk: { pill: { index: 0, showTick: false } },
    },
    panes: {
      pill: {
        state: { up: true, rps: 0 },
        mount: ({ lmn, bind, state, status, view }) =>
          lmn("div", {
            do: (el) =>
              bind(() => {
                el.textContent = `${state.up ? "UP" : "DOWN"} · ${state.rps} req/s${
                  view.showTick ? ` · #${status.tick}` : ""
                }`;
              }),
          }),
      },
      feed: {
        state: { items: [] },
        mount: ({ lmn, bind, state }) =>
          lmn("ul", {
            do: (el) =>
              bind(() => el.replaceChildren(...state.items.map((x) => lmn("li", null, x)))),
          }),
      },
    },
  },
  {
    $scope: urlSync("/d/:service", { service: "sla", window: "15m" }),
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
```

Live interactive demos: [`examples/layar-lay.html`](../examples/layar-lay.html) · [`examples/layar-ar.html`](../examples/layar-ar.html).

---

### Pressure Backoff, Animation Shedding & Stage Inspection

- **Pressure scaling & animation shedding:** `ar` scales polling intervals via `Symbol.for("lmnop.pressure")` (`2x` at tier 2, `4x` at tier 3), and `lay` sheds/pauses pane animations when `pressure() >= 2` alongside visibility hibernation.
- **Unified inspection:** Stage snapshots include `pressure` and expose `[Symbol.for("lmnop.inspect")]` alongside `stage.inspect()` and `ar.inspect()`.

---

## Exported API Contract (`1:1` with `layar/src/layar.d.ts`)

<!-- doc-definitions-layar.md -->
| Symbol                                                                                                                                                                                                                      | Kind        | Signature                                                                                                                                                                                                                                             | Description                                                                                                     |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| `ArPhase`                                                                                                                                                                                                                   | `type`      | <code>"idle" &#124; "loading" &#124; "ready" &#124; "error" &#124; "killed"</code>                                                                                                                                                                    | Lifecycle phase for a pane and its scheduled jobs.                                                              |
| `SplitDir`                                                                                                                                                                                                                  | `type`      | <code>"left" &#124; "right" &#124; "up" &#124; "down"</code>                                                                                                                                                                                          | Cardinal split direction relative to an anchor pane inside a tiled view.                                        |
| `DropZone`                                                                                                                                                                                                                  | `type`      | <code>SplitDir &#124; "center"</code>                                                                                                                                                                                                                 | Magnetic drag-to-dock drop zone (`SplitDir` edge or `"center"` to swap).                                        |
| `SerializedSplitNode`                                                                                                                                                                                                       | `type`      | <code>&#124; string &#124; ["x" &#124; "y", number &#124; string, SerializedSplitNode, SerializedSplitNode]</code>                                                                                                                                    | Compact JSON-safe split tree node (`paneId` leaf or `[axis, ratio, a, b]` split).                               |
| `LayoutSnapshot`                                                                                                                                                                                                            | `interface` | `{ v, view, trees, free, minimized, zoomed }`                                                                                                                                                                                                         | Versioned, JSON-serializable stage layout snapshot for persistence and history.                                 |
| `HitTestResult`                                                                                                                                                                                                             | `interface` | `{ paneId, zone, rect }`                                                                                                                                                                                                                              | Result of mapping viewport coordinates to a tiled pane and magnetic drop zone.                                  |
| `FitOrigin`                                                                                                                                                                                                                 | `interface` | `{ top, left }`                                                                                                                                                                                                                                       | Live viewport offset of `<lay-ar>` passed to custom `fit` modifier callbacks.                                   |
| `FitDelta`                                                                                                                                                                                                                  | `interface` | `{ w, h }`                                                                                                                                                                                                                                            | Pixel width/height delta returned by a custom `fit` modifier callback (e.g. `{ h: -24 }`).                      |
| `FitMode`                                                                                                                                                                                                                   | `type`      | <code>"contain" &#124; "viewport" &#124; ((origin: FitOrigin) =&gt; FitDelta &#124; undefined)</code>                                                                                                                                                 | Container sizing strategy: parent-bounded `"contain"` (default) or dynamic `100dvh` `"viewport"` / modifier fn. |
| `JobStatus`                                                                                                                                                                                                                 | `interface` | `{ phase, busy, tick, retries, error }`                                                                                                                                                                                                               | Lean reactive job telemetry attached to a pane (`ctx.status`).                                                  |
| `PanePlacement`                                                                                                                                                                                                             | `interface` | `{ index, split, of, ratio, size, min, [key] }`                                                                                                                                                                                                       | View-relative placement, optional split docking, and per-view flags for a single pane.                          |
| `ViewSpec`                                                                                                                                                                                                                  | `interface` | `{ [key] }`                                                                                                                                                                                                                                           | Map of active panes and their placements inside a single view.                                                  |
| `PaneSpec<TState extends Record<string, any> = any>`                                                                                                                                                                        | `interface` | `{ mount, state }`                                                                                                                                                                                                                                    | Pane definition inside a `StageSpec` mapping an inline mount/nested stage and seed state.                       |
| `StageSpec`                                                                                                                                                                                                                 | `interface` | <code>{ &#36;schema, views, panes }</code>                                                                                                                                                                                                            | Pure synchronous declarative topology (`views` x `panes`).                                                      |
| `ScopeContext<TScope extends Record<string, any> = Record<string, any>>`                                                                                                                                                    | `interface` | `{ scope, bind, computed(), signal }`                                                                                                                                                                                                                 | Screen-level shared scope context passed to <code>&#36;scope</code> tasks.                                      |
| `ScopeTask<TScope extends Record<string, any> = Record<string, any>>`                                                                                                                                                       | `type`      | `( ctx: ScopeContext<TScope>, ) => void`                                                                                                                                                                                                              | Screen-level <code>&#36;scope</code> initializer or synchronizer task.                                          |
| `LayIconName`                                                                                                                                                                                                               | `type`      | <code>&#124; "dock" &#124; "pin" &#124; "zoom" &#124; "unzoom" &#124; "minimize" &#124; "expand" &#124; "swap" &#124; "equalize" &#124; "undo" &#124; "redo" &#124; "reset" &#124; "copy"</code>                                                      | Built-in icon names available via `lay.icon(name)`.                                                             |
| `PaneContext< TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends PanePlacement = PanePlacement, >`                                           | `interface` | `{ id, host, state, scope, view, status, visible, bind, computed(), gesture(), split(), expand(), swap(), zoom(), pin(), dock(), focus(), signal, refresh() }`                                                                                        | Context passed to a pane `mount(ctx)` function.                                                                 |
| `PaneMount< TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends PanePlacement = PanePlacement, >`                                             | `type`      | <code>(ctx: PaneContext&lt;TState, TScope, TView&gt;) =&gt; Element &#124; undefined &#124; (() =&gt; void)</code>                                                                                                                                    | Synchronous UI mount contract returning an Element, cleanup callback, or void.                                  |
| `PaneTask< TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends PanePlacement = PanePlacement, >`                                              | `type`      | `(ctx: PaneContext<TState, TScope, TView>) => void`                                                                                                                                                                                                   | Task function attached to a pane slot inside `lay(sources, wiring)`.                                            |
| `JobContext< TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends PanePlacement = PanePlacement, > extends PaneContext<TState, TScope, TView>` | `interface` | `{ attempt }`                                                                                                                                                                                                                                         | Per-beat context passed to `ar(job)` and `onError` with composite signal and attempt count.                     |
| `JobFn< TRaw, TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends PanePlacement = PanePlacement, >`                                           | `type`      | <code>(ctx: JobContext&lt;TState, TScope, TView&gt;) =&gt; TRaw &#124; Promise&lt;TRaw&gt; &#124; AsyncIterable&lt;TRaw&gt;</code>                                                                                                                    | Sync/async task or streaming AsyncIterable consumed by `ar(job, options)`.                                      |
| `JobErrorDirective`                                                                                                                                                                                                         | `type`      | <code>undefined &#124; false &#124; number</code>                                                                                                                                                                                                     | Error recovery directive: `false` halts retries, `number > 0` sets retry delay ms, `undefined` uses backoff.    |
| `JobOptions< TRaw, TState extends Record<string, any> = Record<string, any>, TScope extends Record<string, any> = Record<string, any>, TView extends PanePlacement = PanePlacement, >`                                      | `interface` | `{ every, timeout, debounce, backoff, jitter, immediate, background, reduce, onError }`                                                                                                                                                               | Cadence, timeout, debounce, backoff, jitter, reducer, and error options for `ar`.                               |
| `ArPoolSnapshot`                                                                                                                                                                                                            | `interface` | `{ limit, active, queued }`                                                                                                                                                                                                                           | Point-in-time concurrency pool telemetry returned by `ar.inspect()`.                                            |
| `ArNamespace`                                                                                                                                                                                                               | `interface` | `{ (), limit(), inspect() }`                                                                                                                                                                                                                          | Zero-DOM attention-aware job scheduler and concurrency pool (`lmnop/ar`).                                       |
| `ar.limit`                                                                                                                                                                                                                  | `method`    | `(max?: number) => number`                                                                                                                                                                                                                            | Get or set the max concurrent in-flight `ar` beats across all panes (defaults to `Infinity`).                   |
| `ar.inspect`                                                                                                                                                                                                                | `method`    | `() => ArPoolSnapshot`                                                                                                                                                                                                                                | Return a lightweight point-in-time snapshot of the `ar` concurrency pool.                                       |
| `InspectOptions`                                                                                                                                                                                                            | `interface` | `{ every, maxTicks, signal }`                                                                                                                                                                                                                         | Sampling options for reactive `stage.inspect(options)` telemetry.                                               |
| `PaneSnapshot`                                                                                                                                                                                                              | `interface` | `{ id, phase, visible, killed, killReason, animations, engines }`                                                                                                                                                                                     | Point-in-time per-pane process row inside `StageSnapshot`.                                                      |
| `StageSnapshot`                                                                                                                                                                                                             | `interface` | `{ view, views, counts, observers, pressure, panes }`                                                                                                                                                                                                 | Point-in-time task-manager snapshot returned by `stage.inspect()`.                                              |
| `Stage<TScope extends Record<string, any> = Record<string, any>>`                                                                                                                                                           | `interface` | `{ scope, view, morph(), split(), expand(), swap(), reset(), equalize(), pin(), dock(), zoom(), focus(), hitTest(), serialize(), restore(), undo(), redo(), layout(), use(), refresh(), kill(), inspect(), dispose(), [key] }`                        | Root `<lay-ar>` custom element returned synchronously by `lay(...)`.                                            |
| `StageWiring<TScope extends Record<string, any> = Record<string, any>>`                                                                                                                                                     | `interface` | <code>{ &#36;scope, [key] }</code>                                                                                                                                                                                                                    | Screen-level wiring map passed as the 2nd argument to `lay(...)`.                                               |
| `SashOptions`                                                                                                                                                                                                               | `interface` | `{ snap, grips, junctions, resetOnDblClick }`                                                                                                                                                                                                         | Sash interaction behavior configuration for tiled views.                                                        |
| `StagePlugin<TScope extends Record<string, any> = any>`                                                                                                                                                                     | `type`      | <code>( stage: Stage&lt;TScope&gt;, // biome-ignore lint/suspicious/noConfusingVoidType: ergonomic plugin teardown optional return ) =&gt; void &#124; (() =&gt; void)</code>                                                                         | Composable stage extension/plugin (e.g. tiling keybindings, visual theme presets).                              |
| `StageOptions<TScope extends Record<string, any> = Record<string, any>>`                                                                                                                                                    | `interface` | `{ layout, view, scope, signal, lanes, fit, transitions, announce, sash, tokens, use }`                                                                                                                                                               | Boot options passed as the 3rd argument to `lay(...)`.                                                          |
| `lay`                                                                                                                                                                                                                       | `function`  | <code>&lt;TScope extends Record&lt;string, any&gt; = Record&lt;string, any&gt;&gt;( sources: StageSpec &#124; ReadonlyArray&lt;StageSpec&gt;, wiring?: StageWiring&lt;TScope&gt;, options?: StageOptions&lt;TScope&gt;, ): Stage&lt;TScope&gt;</code> | Synchronous spatial stage and viewport governor (`lmnop/lay`).                                                  |
| `ar`                                                                                                                                                                                                                        | `const`     | `ArNamespace`                                                                                                                                                                                                                                         | Zero-DOM attention-aware job scheduler (`lmnop/ar`).                                                            |
| `LAY_ICONS`                                                                                                                                                                                                                 | `const`     | <code>Readonly&lt; Record&lt; &#124; "dock" &#124; "pin" &#124; "zoom" &#124; "unzoom" &#124; "minimize" &#124; "expand" &#124; "swap" &#124; "equalize" &#124; "undo" &#124; "redo" &#124; "reset" &#124; "copy", string &gt; &gt;</code>            | Built-in 16x16 stroke SVG icon strings for pane chrome and stage toolbars.                                      |
<!-- /doc-definitions-layar.md -->

---

## `lay` — Synchronous Spatial Stage Specification

```ts
lay<TScope>(sources, wiring?, options?) => Stage<TScope>
```

### 1. Declarative Topology (`StageSpec`) vs. Live Wiring (`StageWiring`)

1. **`sources` (`StageSpec | ReadonlyArray<StageSpec>`):** Pure in-memory topology objects merged synchronously left-to-right. `__proto__`, `constructor`, and `prototype` keys are stripped at every view, pane, and state level.
2. **`wiring` (`StageWiring<TScope>`):** Screen-level `$scope` tasks (such as `extensions/layar/url.js`) and per-pane `PaneTask` relays (`ar(job, opts)` or custom bridges) keyed by `paneId`.
3. **`options` (`StageOptions<TScope>`):** Initial `view`, seed `scope`, optional parent `signal`, and optional `lanes: true` progressive masonry layout (pairs with `lmnop/layar.css` to set `data-lanes="native"` on CSS `grid-lanes` / `masonry` engines or `data-lanes="poly"` with `ResizeObserver`-measured `4px` row spans).

| Manifest Field            | Type                                        | Merge & Runtime Semantics                                                                                                                                     |
| :------------------------ | :------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`views[view][paneId]`** | `PanePlacement` (`{ index?, [flag]: any }`) | Presence marks the pane active in `view`. `index` sets `host.style.order`. All keys become reactive properties on `ctx.view`.                                 |
| **`panes[paneId].mount`** | `PaneMount \| StageSpec`                    | Synchronous UI mount `(ctx) => Element \| (() => void) \| void` or nested `StageSpec` (inheriting `scope` reactively). Omit for headless task-only panes.     |
| **`panes[paneId].state`** | `Record<string, any>`                       | Initial seed state for `ctx.state`. Shallow-merged across overlays; flat primitive states shallow-copy on mount while nested objects use `structuredClone()`. |

### 2. `<lay-ar>` (`Stage<TScope>`) Properties & Methods

`lay()` registers `<lay-ar>` once and **mounts the initial view synchronously** (zero `fetch`, zero `import()`, no `ready` Promise).

| Member                             | Signature                                                                   | Behavior                                                                                                                                                      |
| :--------------------------------- | :-------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`stage.scope`**                  | `readonly Stateful<TScope>`                                                 | Reactive `op.state` proxy shared across `$scope`, all panes, and nested `<lay-ar>` stages.                                                                    |
| **`stage.view`**                   | `string` (get / set)                                                        | Reads or switches the active view. Surviving panes keep their DOM, `state`, and active `ar` jobs while `ctx.view` diffs in place.                             |
| **`stage.split / expand / swap`**  | `split(anchor, newId, dir, ratio?)`, `expand(id)`, `swap(a, b)`             | Mutates the active view's binary split tree in place using flat-DOM percentage/pixel rects (zero nested wrapper `<div>`s, focus & DOM state preserved).       |
| **`stage.pin / equalize / zoom`**  | `pin(id, cssSize                                                            | null)`, `equalize(id?)`, `zoom(id?)`                                                                                                                          | Pins fixed track sizes (`px`/`rem`), resets split ratios to `0.5`, or toggles single-pane fullscreen zoom (`Escape` / `zoom(null)` restores). |
| **`stage.dock / hitTest / focus`** | `dock(id, pointerEv)`, `hitTest(x, y)`, `focus(dirOrId)`                    | Magnetic edge/center drag-to-dock with drop-zone ghost preview and directional (`left`/`right`/`up`/`down`) keyboard spatial focus navigation.                |
| **`stage.serialize / restore`**    | `serialize() => LayoutSnapshot`, `restore(snap)`, `undo()`, `redo()`        | Captures/restores compact JSON `v: 1` layout snapshots (`trees`, `free`, `minimized`, `zoomed`) with a bounded 50-step undo/redo history stack.               |
| **`stage.morph(nextSources)`**     | `(nextSources: StageSpec \| ReadonlyArray<StageSpec>) => void`              | Hot-reloads topology in place—preserving surviving panes with matching `mount` references, reviving killed panes, remounting changed ones, aborting removed.  |
| **`stage.refresh(id, ...)`**       | `(paneId: string, ...moreIds: string[]) => Promise<void>`                   | Triggers `[Symbol.for("layar.onRefresh")]` tasks on the specified pane IDs in parallel. Throws `TypeError` if called with zero IDs.                           |
| **`stage.kill(id, reason)`**       | `(paneId: string, reason: string \| Error) => void`                         | Requires a non-empty string or `Error`. Aborts the pane controller, pauses animations, marks `data-phase="killed"`, and records `killReason` for `inspect()`. |
| **`stage.inspect(opts?)`**         | `() => StageSnapshot` / `(opts: InspectOptions) => Stateful<StageSnapshot>` | Zero-cost hot-path counters built lazily on demand, or sampled into a tick-bounded reactive `op.state` (`every`, `maxTicks`, `signal`).                       |
| **`stage.destroy()`**              | `() => void`                                                                | Disconnects `ResizeObserver` and `IntersectionObserver`, aborts all panes, removes hosts, and aborts the root stage signal.                                   |

### 3. Stage Mechanics & `PaneContext`

- **Viewport Attention, Pressure Shedding & Animation Hibernation:** Delegates intersection + tab visibility tracking to kernel `loop.watch()`. Off-screen panes (or panes under `loop.pressure() >= 2`) pause CSS/Web Animations (`getAnimations({ subtree: true })`) and SVG SMIL (`svg.pauseAnimations()`), flip `data-visible="false"` and `ctx.visible = false`, and signal `ar` via `Symbol.for("layar.wake")` to hibernate `every` timers until re-entry.
- **CSS-Driven Responsive Views (`--lay-view`):** Multi-view stages attach a `ResizeObserver` that reads `--lay-view` from computed style so `@media` / `@container` rules drive view morphs declaratively; single-view stages skip `ResizeObserver` entirely.
- **$O(N)$ SSR Host Adoption & Batch Mount:** `applyView` indexes existing `<section data-pane>` children in one pass and appends new hosts in a single `DocumentFragment` (`1` layout pass for 1,000 panes).
- **Reparent-Safe `disconnectedCallback`:** Defers `_teardown()` to `queueMicrotask` and checks `!this.isConnected`, surviving synchronous DOM reparenting while auto-cleaning on genuine removal.

| `ctx` Member                  | Type                                 | Notes                                                                                   |
| :---------------------------- | :----------------------------------- | :-------------------------------------------------------------------------------------- |
| **`id`, `host`**              | `string`, `HTMLElement`              | Pane identifier and dedicated `<section data-pane>` host.                               |
| **`state`, `scope`, `view`**  | `Stateful<...>`                      | Reactive `op.state` proxies for pane state, shared stage scope, and current view flags. |
| **`status`**                  | `Stateful<JobStatus>`                | Lazily allocated 5-field telemetry bag (`{ phase, busy, tick, retries, error }`).       |
| **`visible`**                 | `boolean`                            | Lazily reactive viewport visibility flag updated by the shared `IntersectionObserver`.  |
| **`lmn`, `bind`, `computed`** | `LmnFn`, `BindFn`, `computed()`      | Injected DOM builder and pane-scoped reactive helpers (auto-disposed on `ctx.signal`).  |
| **`signal`, `refresh()`**     | `AbortSignal`, `() => Promise<void>` | Pane lifetime signal and pane-local refresh trigger.                                    |

Returning an `Element` mounts it via `host.replaceChildren(el)`; returning `() => void` registers cleanup on `ctx.signal` abort; returning `undefined` leaves direct `host` mutations in place.

---

## `ar` — Zero-DOM Attention-Aware Scheduler Specification

```ts
ar<TRaw, TState, TScope, TView>(job, options?) => PaneTask<TState, TScope, TView>
ar.limit(max?) => number
ar.inspect() => ArPoolSnapshot
```

- **Sync fast-path, `Promise`, & `AsyncIterable`:** Synchronous returns commit immediately without `raceAbort` Promise/listener overhead. `AsyncIterable` streams commit each yielded chunk and close via `iter.return?.()` on abort or timeout (even if the iterable resolves late after abort).
- **Options (`JobOptions`):**
  - `every`: polling interval in ms, `false`, or untracked `(ctx) => number | false`.
  - `timeout`: hard per-beat deadline (`AbortSignal.timeout` + `raceAbort`).
  - `debounce`: trailing debounce for reactive re-runs (initial mount still runs immediately).
  - `backoff` (default `4`) & `jitter` (`0..1`): exponential error backoff with optional randomization.
  - `immediate` (default `true`): defer initial beat and reactive tracking until first `refresh()` when `false`.
  - `background` (default `false`): pauses `every` timers on hidden tab (`visibilitychange`) **or** off-screen pane (`Symbol.for("layar.wake")`).
  - `reduce(state, raw, ctx)`: custom reducer invoked inside `stop.mute(() => op.untrack(...))` so self-writes never wipe `scope` subscriptions or re-trigger the job.
  - `onError(err, runCtx)`: return `false` to halt retries (circuit-breaker), `number > 0` for explicit retry delay ms (e.g. `Retry-After`), or `undefined` for standard backoff.
- **`ar.limit(max?)` & `ar.inspect()`:** Global FIFO concurrency semaphore with in-place action coalescing for queued panes, zero-cost aborted elision, and re-entrant slot retention. `ar.inspect()` returns `{ limit, active, queued }` in $O(1)$.

---

## `extensions/layar/*` — Zero-Import Dangling Extensions

Dangling extensions live outside the npm tarball (`"files": ["src", "layar/src", "layar/styles", "davis/src", "davis/styles", "schemas"]`, shipped as standalone `.min.js` + `.map` assets in GitHub Releases) and contain **zero `import` statements** (`X01`):

- **`extensions/layar/url.js`:** Two-way `URLPattern` (`:param` pathname read **and** write) + `URLSearchParams` sync for `wiring.$scope`. Coerces values to `defaults[key]` types, strips unsafe keys, elides defaults and path params from `?search`, handles `popstate` inside `stopUrl.mute(...)` without duplicate history entries, and accepts `options.url` for headless/SSR use.
- **`extensions/layar/heartbeat-pill.js` & `extensions/layar/chart-line.js`:** Self-contained UI widgets consuming injected `PaneContext`.

---

## API Design Rationale & Trade-Offs (Pros & Cons)

| Design Choice                                                | Why                                                                                                    | Pros                                                                                                                                               | Cons / Trade-Offs                                                                                                             |
| :----------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| **1. Synchronous `lay(sources, wiring?, options?)`**         | Eliminates async boot waterfalls, `ready` Promises, and runtime `fetch`/`import()` attack surfaces.    | Instant frame-0 mount; `morph()` hot-reloads topology in place; 0 network code in `lay.js`.                                                        | Remote manifests/widgets are fetched by the host app (or bundler) before calling `lay()` / `stage.morph()`.                   |
| **2. Strict `refresh(id, ...ids)` & `kill(id, reason)`**     | Prevents accidental whole-screen thundering herds and silent pane terminations.                        | Bounded refreshes; mandatory audit reason on every `kill()` surfaced in `stage.inspect()`.                                                         | Refreshing all panes requires passing the explicit list of pane IDs.                                                          |
| **3. Raw Hot-Path Counters + Hybrid `stage.inspect(opts?)`** | Avoids Proxy `set` overhead on every mount/visibility change when no inspector is attached.            | 0 ns overhead when uninspected; on-demand snapshot or tick-bounded reactive `op.state` (`every`, `maxTicks`).                                      | Reactive `inspect()` samples on an interval rather than firing synchronously on every internal counter increment.             |
| **4. Shared `IntersectionObserver` Hibernation**             | Off-screen dashboards waste CPU/GPU on animations and polling timers nobody can see.                   | Automatically pauses CSS/Web Animations, SVG SMIL, and `ar` `every` timers; resumes on viewport re-entry.                                          | Panes that must keep polling off-screen opt out explicitly with `ar(job, { background: true })`.                              |
| **5. `AbortSignal.any` + `raceAbort` + `ar.limit(max)`**     | Many third-party promises ignore `AbortSignal`, and large widget walls can saturate HTTP/2 pools.      | Hard timeout/preemption safety on uncooperative promises/streams; bounded global concurrency across 1,000+ panes.                                  | Timed-out uncooperative promises cannot have their underlying work cancelled—`ar` detaches and ignores late data.             |
| **6. Flat-DOM Binary Split Trees (`<section data-pane>`)**   | Traditional tiling window managers wrap panes in nested flex/grid containers, remounting DOM on split. | Splitting, docking, swapping, or collapsing never reparents `<section data-pane>`—preserving iframe/canvas/focus state and 50-step JSON undo/redo. | Absolute tiled geometry applies when splits are active in a view; flow/grid/masonry (`lanes: true`) applies to unsplit views. |

---

## Composition Paradigms (`Patterns A–D`)

- **Pattern A — Mobile-First CSS-Driven Views (`lay`):** Toggle `--lay-view: compact | wide` inside CSS `@media` / `@container` breakpoints so layout morphs mount/unmount panes declaratively while surviving panes retain live state.
- **Pattern B — Multi-Tenant Topology Overlays (`lay`):** Compose `lay([baseSpec, tenantOverlay], wiring)` or call `stage.morph([baseSpec, nextOverlay])` to customize per-tenant views and seed state synchronously.
- **Pattern C — Concurrency-Capped Telemetry Wall (`lay` + `ar.limit`):** Combine `ar.limit(6)`, `jitter: 0.15`, and `background: false` across hundreds of polling panes to prevent thundering-herd API spikes and off-screen/background battery drain.
- **Pattern D — Headless Worker / Server Schedulers (`op` + `ar`):** Run `lmnop/op` and `lmnop/ar` inside Web Workers, Service Workers, or Node.js services for resilient polling/streaming state machines with zero DOM dependencies.

---

## Known Limitations & Operational Boundaries

1. **`ResizeObserver`-Driven `--lay-view` Detection (`lay`):** `<lay-ar>` samples `--lay-view` inside a `ResizeObserver` callback. Viewport/container size changes trigger morphs automatically, whereas toggling a class/attribute that changes `--lay-view` _without_ resizing `<lay-ar>` does not fire `ResizeObserver`—assign `stage.view = "nextView"` directly in those cases.
2. **Module-Scoped `ar.limit(max)` Singleton:** `ar.limit(max)` is scoped to the loaded `layar/src/ar.js` module instance.
3. **`URLPattern` Baseline Availability (`extensions/layar/url.js`):** Native `URLPattern` is Baseline Newly Available across modern browsers and Node.js >= 24; on older browsers without `globalThis.URLPattern`, `url.js` degrades gracefully to `URLSearchParams` query sync.
4. **Seed State Cloning (`PaneSpec.state`):** Flat primitive seed states shallow-copy on mount, while nested objects/arrays fall back to `structuredClone()`, so nested seed state should contain structured-cloneable values rather than functions or DOM nodes.

---

## Roadmap

- **Hot-Swappable Wiring in `stage.morph(nextSpec, nextWiring?)`:** Allow live topology morphs to attach or replace `ar` jobs for newly introduced pane IDs without remounting the stage.
- **Scoped Concurrency Pools (`ar.pool(max)`):** Per-stage or per-origin concurrency semaphores alongside global `ar.limit(max)`.
- **Declarative Split Persistence Helper:** Optional dangling extension syncing `stage.serialize()` / `stage.restore()` with `localStorage` or URL hash snapshots.

---

## Benchmarks, Coverage & Bundle Budgets

| Entry                                |   Minified |  Gzip (L9) |   Brotli (Q11) |        Budget | V8 Coverage (Lines / Branches / Funcs)  |
| :----------------------------------- | ---------: | ---------: | -------------: | ------------: | :-------------------------------------- |
| `lmnop/lay` (`layar/src/lay.js`)     | `26,807 B` | `10,227 B` |  **`9,179 B`** | `<= 20,000 B` | `100.00%` / `91.17%` / `100.00%` (CDP)  |
| `lmnop/ar` (`layar/src/ar.js`)       |  `4,629 B` |  `2,146 B` |  **`1,942 B`** |  `<= 6,900 B` | `100.00%` / `96.47%` / `100.00%` (Node) |
| `lmnop/layar` (`layar/src/layar.js`) | `31,559 B` | `12,059 B` | **`10,823 B`** | `<= 13,200 B` | Combined barrel (`lay` + `ar`)          |

Full cross-suite ledger lives in [`../QUALITY.md`](../QUALITY.md).

### Node Scheduler Benchmarks (`bench-layar-ar.md`)

<!-- bench-layar-ar.md -->
| Workload                                       |         Throughput |    Elapsed | Detail               |
| :--------------------------------------------- | -----------------: | ---------: | :------------------- |
| 1. Cold hydrate + commit (1,000 panes)         |   `59,494 panes/s` | `16.81 ms` | `last=999`           |
| 2. Pool-shaped refresh (500 panes, limit=16)   |   `69,559 beats/s` |  `7.19 ms` | `peakInflight=16/16` |
| 3. AsyncIterable stream (2,500 chunks)         | `923,554 chunks/s` |  `2.71 ms` | `final=2500`         |
| 4. url extension parse & coerce (2,000 cycles) |     `75,207 ops/s` | `26.59 ms` | `limit=50`           |
<!-- /bench-layar-ar.md -->

### Chromium CDP Stage Benchmarks (`bench-layar-lay.md`)

<!-- bench-layar-lay.md -->
| Phase                        |       Throughput |    Elapsed | Nodes | Listeners |     Heap | Layouts |
| :--------------------------- | ---------------: | ---------: | ----: | --------: | -------: | ------: |
| 0. Baseline (idle)           |                — |          — |     6 |         0 | 0.67 MiB |       0 |
| 1. Mount stage (1,000 panes) | `23,081 panes/s` | `43.32 ms` |  3008 |      2002 | 3.25 MiB |       1 |
| 2. Scope fan-out (1,000x10)  |  `572,246 upd/s` | `17.47 ms` | 13007 |      2002 | 7.24 MiB |       1 |
| 3. View morph (1,000 -> 500) | `93,853 panes/s` | `10.66 ms` | 13008 |      2502 | 8.89 MiB |       1 |
| 4. ar race storm (500 ops)   |   `46,904 ops/s` | `10.66 ms` | 13011 |      4516 | 7.60 MiB |       1 |
| 5. Post-teardown + GC        |                — |          — |     6 |         0 | 0.98 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`
<!-- /bench-layar-lay.md -->
