# <img src="../assets/layar-icon.svg" width="28" height="28" valign="middle" alt=""> layar (`lay` + `ar`)

[![Part of lmnop](https://img.shields.io/badge/lmnop-Layer%202%20Spatial%20Stage-3178C6)](../README.md)
[![Brotli](https://img.shields.io/badge/brotli-12.09KB%20lay%20%7C%202.06KB%20ar%20%7C%2013.73KB%20layar-brightgreen)](../QUALITY.md)
[![V8 Coverage](https://img.shields.io/badge/V8%20coverage-100.0%25%20lines%20%26%20funcs-brightgreen)](../QUALITY.md)

Synchronous multi-view spatial screen stage (**`lay`**) and zero-DOM attention-aware job scheduler + 1D/T/X-junction seam solver (**`ar`**), exported together from `lmnop/layar` with **zero cross-imports** between `lay` and `ar` (`X01`).

Back to overview: [`README.md`](../README.md) · Kernel manual: [`docs/lmnop.md`](./lmnop.md) · Data/Vis manual: [`docs/davis.md`](./davis.md) · Audit ledger: [`QUALITY.md`](../QUALITY.md).

---

## Table of Contents

1. [Subpath Imports & Extensions](#subpath-imports--extensions)
2. [`lay` — Synchronous Spatial Stage & Flat-DOM Tiling](#lay--synchronous-spatial-stage--flat-dom-tiling)
3. [`ar` — Zero-DOM Job Scheduler, Pool Governor & Seam Solver](#ar--zero-dom-job-scheduler-pool-governor--seam-solver)
4. [Usage Rules, Pitfalls & Fail-Fast Guards (`lay` & `ar`)](#usage-rules-pitfalls--fail-fast-guards-lay--ar)
5. [Exported API Contract (`src/layar/layar.d.ts`)](#exported-api-contract-srclayarlayardts)
6. [Benchmarks & Leak Gates](#benchmarks--leak-gates)

---

## Subpath Imports & Extensions

| Specifier                     | Entry                        | Zero-DOM Safe? | Role                                                                           |
| :---------------------------- | :--------------------------- | :------------- | :----------------------------------------------------------------------------- |
| `lmnop/layar`                 | `./src/layar/layar.js`       | Browser DOM    | Combined `{ lay, ar }` barrel (`<= 14.5 KB` Brotli)                            |
| `lmnop/layar/lay`             | `./src/layar/lay/lay.js`     | Browser DOM    | `<lay-ar>` spatial stage (`lay`), `pane()`, `split()`, `sash()`                |
| `lmnop/layar/lay/stage`       | `./src/layar/lay/stage.js`   | Browser DOM    | Synchronous stage (`lay` / `stage`) + tiling actions                           |
| `lmnop/layar/lay/split`       | `./src/layar/lay/split.js`   | Browser DOM    | Standalone `split()` and `sash()` layout primitives                            |
| `lmnop/layar/lay/pane`        | `./src/layar/lay/pane.js`    | Browser DOM    | Standalone `pane()` primitive                                                  |
| `lmnop/layar/ar`              | `./src/layar/ar/ar.js`       | **Yes**        | Attention-aware `ar()` job scheduler, `ar.limit()`, `ar.inspect()`             |
| `lmnop/layar/ar/solver`       | `./src/layar/ar/solver.js`   | **Yes**        | 1D snap/collapse + T-junction & 4-way X-junction solver                        |
| `lmnop/layar/ar/model`        | `./src/layar/ar/model.js`    | **Yes**        | Headless sash/junction geometric model                                         |
| `lmnop/layar/ar/snapshot`     | `./src/layar/ar/snapshot.js` | **Yes**        | `v: 1` split-tree codec & snapshot validator                                   |
| `lmnop/layar/layar.css`       | `./src/layar/layar.css`      | CSS            | Scoped `@layer lmnop` + `@scope (lay-ar)` grid, tiling & `light-dark()` tokens |
| `lmnop/schemas/layar.v1.json` | `./schemas/layar.v1.json`    | JSON Schema    | Schema for declarative `StageSpec` manifests                                   |

**Zero-import extensions (`extensions/layar/`):** `url.js` (two-way `URLPattern` `:param` + query sync), `wm.js` (tiling keyboard shortcuts & window-manager themes), `heartbeat-pill.js`, and `chart-line.js`.

Live demos: [`examples/index.html#lay/lay-stage`](../examples/index.html#lay/lay-stage) · `#ar/ar-pool` · `#ar/ar-solver`.

---

## `lay` — Synchronous Spatial Stage & Flat-DOM Tiling

```js
import { lay, ar } from "lmnop/layar";
import urlSync from "../extensions/layar/url.js";

ar.limit(6);

const stage = lay(
  {
    views: {
      ops: {
        nav: { index: 0, size: "240px" },
        main: { index: 1, split: "right", of: "nav", ratio: 0.72 },
      },
      kiosk: { main: { index: 0 } },
    },
    panes: {
      nav: { mount: ({ lmn }) => lmn("aside", null, "Navigation") },
      main: {
        state: { up: true, rps: 0 },
        mount: ({ lmn, bind, state }) =>
          lmn("div", {
            do: ({ el }) =>
              bind(() => lmn(el, null, `${state.up ? "UP" : "DOWN"} · ${state.rps} rps`)),
          }),
      },
    },
  },
  {
    $scope: urlSync("/d/:service", { service: "sla", window: "15m" }),
    main: ar(
      ({ scope, signal }) =>
        fetch(`/api/health/${scope.service}`, { signal }).then((r) => r.json()),
      {
        every: 5000,
        timeout: 3000,
        jitter: 0.15,
      },
    ),
  },
  { view: "ops", transitions: true },
);
document.getElementById("app").replaceChildren(stage);
```

- **Synchronous Frame-0 Mount:** `lay()` registers `<lay-ar>` once and mounts the initial view synchronously (`0` `fetch`, `0` dynamic `import()`, no `ready` Promise).
- **Flat-DOM Binary Split Trees:** Every pane stays a direct `<section data-pane>` child of `<lay-ar>` positioned via CSS custom properties (`--lay-xp/yp/wp/hp`). Splitting, docking, pinning (`px`/`rem`), swapping, zooming, or collapsing never reparents panes—preserving canvas/iframe/focus state and 50-step `undo()`/`redo()`.
- **Viewport & Pressure Hibernation:** Delegates visibility tracking to `op/scheduler` `watch()`. Off-screen panes or panes under `scheduler.pressure() >= 2` pause CSS/Web/SMIL animations and notify `ar` via `Symbol.for("layar.wake")` to pause `every` timers.
- **Persistence & Events:** `stage.serialize()` / `stage.restore(snap)` capture compact JSON `v: 1` snapshots (`view`, `trees`, `free`, `minimized`, `zoomed`). Committed tiled layout updates dispatch a microtask-coalesced `lay:layout` `CustomEvent<LayoutSnapshot>` on `<lay-ar>`.
- **Safe View Transitions:** Setting `options.transitions: true` wraps view switches in `document.startViewTransition()`, skips redundant same-view assignments, and catches skipped-transition `AbortError` rejections cleanly.

---

## `ar` — Zero-DOM Job Scheduler, Pool Governor & Seam Solver

- **Sync, `Promise`, & `AsyncIterable` Beats:** Synchronous returns commit immediately without extra Promise overhead. `AsyncIterable` jobs commit each yielded chunk and invoke `iter.return?.()` on abort/timeout (even if the iterable resolves late).
- **Concurrency & Resilience:** `ar.limit(max)` bounds concurrent in-flight beats across all panes via a FIFO semaphore with in-place queued-beat coalescing; `ar.inspect()` reports `{ limit, active, queued }`. Exponential error `backoff`, `jitter` (`0..1`), `timeout` (`AbortSignal.timeout` + `raceAbort`), `debounce`, and `onError` (`false` circuit-breaker or explicit retry ms) handle unstable upstreams.
- **Pressure & Visibility Scaling:** Scales `every` intervals automatically (`2x` at `P2`, `4x` at `P3` via `Symbol.for("lmnop.pressure")`) and hibernates hidden tabs / off-screen panes unless `{ background: true }`.
- **1D, T-Junction & X-Junction Solver (`ar/solver`):** `snap()`, `solve1d()`, `findJunctions()`, and `solveJunction()` clamp collinear 3-pane T-junctions and 4-pane X-junctions simultaneously so intersections never shear when one quadrant hits its minimum size (`Alt` bypasses magnetic `snapPx`).

---

## Usage Rules, Pitfalls & Fail-Fast Guards (`lay` & `ar`)

### `lay` Pitfalls & Constraints

| Topic                                 | Pitfall / Behavior                                                                                                                                                                                               | Rule to Avoid Bugs or Performance Drops                                                                                                              |
| :------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Explicit teardown on route swaps**  | `<lay-ar>` defers `_teardown()` via microtask to survive DOM reparenting, and `stage.inspect({ every })` owns an interval.                                                                                       | Always pass `{ signal }` to `lay(..., { signal })` and `stage.inspect({ every, signal })`, or call `stage.dispose()` explicitly on unmount.          |
| **Layout persistence (`lay:layout`)** | `v0.6.0` does not ship built-in `storageKey` auto-persistence; layout mutations emit `lay:layout` (not `lay:change`).                                                                                            | Listen to `stage.addEventListener("lay:layout", (e) => save(e.detail), { signal })` and pass `{ layout: saved }` on boot.                            |
| **Heavy panes during sash drags**     | `renderTiling()` hoists `rootW`/`rootH` reads to avoid interleaved reflows, and `gesture` coalesces sash moves per rAF, but `lay` does not automatically raise `scheduler.pressure(3)` during drags in `v0.6.0`. | For dense multi-chart panes, wrap sash drags with `scheduler.pressure(3)` -> `0` if you want to freeze chart repaints until pointer release.         |
| **CSS `--lay-view` detection**        | `--lay-view` is sampled inside a `ResizeObserver` on `<lay-ar>`.                                                                                                                                                 | Toggling a CSS class/attribute that changes `--lay-view` without resizing `<lay-ar>` won't fire `ResizeObserver`—set `stage.view = "next"` directly. |
| **Nested `PaneSpec.state` cloning**   | Flat primitive seed states shallow-copy; nested objects/arrays use `structuredClone()`.                                                                                                                          | Keep `PaneSpec.state` values structured-cloneable (no functions or DOM nodes).                                                                       |
| **Importing `layar.css`**             | Tiling geometry, `--lay-fit-*`, sashes, and `data-lanes` rules live in `@layer lmnop` inside `layar.css`.                                                                                                        | Import `lmnop/layar/layar.css` before relying on `split`, `fit: "viewport"`, or `lanes: true`.                                                       |

### `ar` Pitfalls & Constraints

| Topic                                | Pitfall / Behavior                                                                                                                                          | Rule to Avoid Bugs or Performance Drops                                                       |
| :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- |
| **Global `ar.limit(max)` singleton** | `ar.limit()` applies process-wide across all panes in the loaded module instance.                                                                           | Reset or restore `ar.limit(Infinity)` when leaving specialized pool views or unit tests.      |
| **Self-write loops**                 | `reduce(state, raw, ctx)` runs inside `stop.mute(() => op.untrack(...))`, whereas writing `ctx.state` directly inside `job()` can re-trigger tracked reads. | Return raw payloads from `job()` and apply mutations inside `reduce` (or plain object merge). |
| **Uncooperative Promises**           | `raceAbort` detaches timed-out/preempted promises from pane state, though JS cannot cancel an unabortable upstream task.                                    | Forward `ctx.signal` into `fetch()`, `ReadableStream`, and timers inside `job()`.             |
| **`extensions/layar/url.js` keys**   | Query keys missing from `defaults` are ignored unless `passthrough: true`; invalid numeric strings coerce back to `defaults[key]`.                          | Declare every synced scope key in `defaults` with its intended JS type.                       |

### Fail-Fast Error Contracts (`lay` & `ar`)

| Call                                         | Invalid Input                                                                                                               | Thrown Error               |
| :------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- | :------------------------- |
| `lay(sources, wiring, opts)`                 | Empty array or non-object source; unknown `opts.view`                                                                       | `TypeError` / `RangeError` |
| `stage.view = name`                          | Unknown view name not present in `spec.views`                                                                               | `RangeError`               |
| Declarative `ViewSpec` placement             | Invalid `split` (must be `left\|right\|up\|down`); `ratio` outside `(0, 1)`; `min < 0` or non-finite                        | `TypeError` / `RangeError` |
| `stage.split` / `expand` / `focus`           | Invalid cardinal direction; splitting a pane with itself                                                                    | `TypeError`                |
| `stage.refresh(...ids)` / `kill(id, reason)` | Zero pane IDs; blank or non-string/Error kill reason                                                                        | `TypeError`                |
| `ar(job, opts)`                              | Non-function `job`; non-positive/non-finite `every` or `timeout`; negative/non-finite `debounce`; `jitter` outside `[0, 1]` | `TypeError` / `RangeError` |
| `ar.limit(max)`                              | `max <= 0` or non-number                                                                                                    | `TypeError`                |

---

## Exported API Contract (`src/layar/layar.d.ts`)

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
<!-- /doc-definitions-layar.md -->

---

## Benchmarks & Leak Gates

### Node Scheduler Benchmarks (`bench-layar-ar.md`)

<!-- bench-layar-ar.md -->
| Workload                                       |         Throughput |     Elapsed | Detail               |
| :--------------------------------------------- | -----------------: | ----------: | :------------------- |
| 1. Cold hydrate + commit (1,000 panes)         |    `3,832 panes/s` | `260.99 ms` | `last=999`           |
| 2. Pool-shaped refresh (500 panes, limit=16)   |   `10,317 beats/s` |  `48.46 ms` | `peakInflight=16/16` |
| 3. AsyncIterable stream (2,500 chunks)         | `281,507 chunks/s` |   `8.88 ms` | `final=2500`         |
| 4. url extension parse & coerce (2,000 cycles) |     `24,587 ops/s` |  `81.34 ms` | `limit=50`           |
<!-- /bench-layar-ar.md -->

### Chromium CDP Stage Benchmarks (`bench-layar-lay.md`)

<!-- bench-layar-lay.md -->
| Phase                        |       Throughput |     Elapsed | Nodes | Listeners |     Heap | Layouts |
| :--------------------------- | ---------------: | ----------: | ----: | --------: | -------: | ------: |
| 0. Baseline (idle)           |                — |           — |     6 |         0 | 0.72 MiB |       0 |
| 1. Mount stage (1,000 panes) |  `4,682 panes/s` | `213.56 ms` |  3008 |      3004 | 3.47 MiB |       1 |
| 2. Scope fan-out (1,000x10)  |  `159,426 upd/s` |  `62.73 ms` | 13007 |      3004 | 7.42 MiB |       1 |
| 3. View morph (1,000 -> 500) | `29,542 panes/s` |  `33.85 ms` | 13008 |      3504 | 9.22 MiB |       1 |
| 4. ar race storm (500 ops)   |   `10,036 ops/s` |  `49.82 ms` | 13011 |      5520 | 7.81 MiB |       2 |
| 5. Post-teardown + GC        |                — |           — |     6 |         0 | 1.08 MiB |       0 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`
<!-- /bench-layar-lay.md -->
