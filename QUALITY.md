# Quality, Coverage & Audit Report

Single-file quality ledger for `lmnop` (`src/`, `layar/`, `davis/`), auto-synced via `npm run sync` and verified by `npm run check`.

## 1. Quality Gates

| Gate                  | Command                 | Enforcement                                                |
| :-------------------- | :---------------------- | :--------------------------------------------------------- |
| Lint & Format         | `npm run lint`          | Biome zero-warning check across workspace                  |
| Typecheck             | `npm run typecheck`     | `tsc -p tsconfig.json` (`// @ts-check` + `.d.ts`)          |
| Node V8 Coverage      | `npm run test:cov`      | Lines `>= 95%`, Functions `>= 95%`, Branches `>= 90%`      |
| Browser CDP Coverage  | `tests/*-unit.test.mjs` | V8 precise coverage via headless Chromium (`>= 95%` lines) |
| Bundle Size Budgets   | `npm run size`          | Brotli Q11 ceilings enforced per module                    |
| Repo & Doc Invariants | `npm run verify`        | `[X08]` fragment sync + `.exert.jsonl` rules               |

## 2. Node V8 Coverage

<!-- unit-cover-node.md -->
| File               |     Line % |   Branch % |    Funcs % | Uncovered Lines                                                 |
| :----------------- | ---------: | ---------: | ---------: | :-------------------------------------------------------------- |
| `da-col.js`        |     99.80% |     89.05% |    100.00% | 459                                                             |
| `da-expr.js`       |     95.78% |     91.08% |    100.00% | 172-178 300-306 320-327 519-520 525-526 539 592-593 608 658-660 |
| `da-ops.js`        |     98.28% |     89.29% |     94.83% | 94-96 146 179-181 222-223 272-275 277-281 336-338               |
| `da.js`            |     99.42% |     95.65% |    100.00% | 242-243                                                         |
| `ar.js`            |     97.69% |     91.30% |    100.00% | 256-258 386 413-416 430-433                                     |
| `lmn.js`           |    100.00% |     92.86% |    100.00% | —                                                               |
| `op.js`            |     98.81% |     96.31% |     96.36% | 88 224-226 691-695                                              |
| `ssr.js`           |     97.11% |     93.04% |     94.87% | 67-68 139-140 194-195 282 322 362-364 410 412-415               |
| **all node files** | **98.02%** | **91.51%** | **97.37%** | —                                                               |
<!-- /unit-cover-node.md -->

## 3. Browser V8 Coverage (CDP)

<!-- unit-cover-cdp.md -->
| File                     |     Line % |   Branch % |    Funcs % | Uncovered Lines         |
| :----------------------- | ---------: | ---------: | ---------: | :---------------------- |
| `davis/src/vis-geo.js`   |    100.00% |     89.62% |    100.00% | —                       |
| `davis/src/vis-gov.js`   |     98.47% |     74.19% |     95.45% | 208-209 438-440         |
| `davis/src/vis-part.js`  |     99.72% |     85.62% |    100.00% | 328                     |
| `davis/src/vis-store.js` |     98.51% |     84.94% |    100.00% | 299-300 336-337 349-350 |
| `davis/src/vis-xy.js`    |     99.23% |     79.83% |    100.00% | 16 182-183              |
| `davis/src/vis.js`       |     99.77% |     84.46% |     96.43% | 982-983                 |
| `layar/src/lay.js`       |    100.00% |     93.52% |    100.00% | —                       |
| `src/a11y.js`            |    100.00% |     83.22% |     97.22% | —                       |
| `src/dom.js`             |     98.70% |     90.75% |    100.00% | 360 490 777-779 782-783 |
| **all cdp files**        | **99.37%** | **85.98%** | **98.22%** | —                       |
<!-- /unit-cover-cdp.md -->

## 4. Bundle Size Budgets

<!-- bench-size.md -->
| Entry                                        |   Minified |  Gzip (L9) |   Brotli (Q11) |  Source Map |         Budget |
| :------------------------------------------- | ---------: | ---------: | -------------: | ----------: | -------------: |
| `lmnop/dom` (`src/dom.js`)                   | `11,634 B` |  `4,565 B` |  **`4,101 B`** |  `53,025 B` |   `<= 6,600 B` |
| `lmnop/op` (`src/op.js`)                     |  `5,564 B` |  `2,456 B` |  **`2,256 B`** |  `33,295 B` |   `<= 5,700 B` |
| `lmnop/a11y` (`src/a11y.js`)                 |  `7,814 B` |  `3,108 B` |  **`2,826 B`** |  `31,677 B` |   `<= 4,500 B` |
| `lmnop` (`src/lmnop.js`)                     | `25,221 B` |  `9,186 B` |  **`8,283 B`** | `117,085 B` |  `<= 16,350 B` |
| `lmnop/lay` (`layar/src/lay.js`)             | `11,949 B` |  `4,756 B` |  **`4,326 B`** |  `62,509 B` |   `<= 7,800 B` |
| `lmnop/ar` (`layar/src/ar.js`)               |  `4,711 B` |  `2,163 B` |  **`1,971 B`** |  `23,895 B` |   `<= 6,900 B` |
| `lmnop/layar` (`layar/src/layar.js`)         | `16,737 B` |  `6,531 B` |  **`5,950 B`** |  `86,316 B` |  `<= 13,200 B` |
| `lmnop/da` (`davis/src/da.js`)               | `36,374 B` | `12,662 B` | **`11,417 B`** | `162,455 B` |  `<= 54,000 B` |
| `lmnop/vis` (`davis/src/vis.js`)             | `50,832 B` | `18,384 B` | **`16,474 B`** | `221,420 B` |  `<= 66,000 B` |
| `lmnop/davis` (`davis/src/davis.js`)         | `87,306 B` | `30,370 B` | **`26,910 B`** | `383,739 B` | `<= 114,000 B` |
| `lmnop/layar.css` (`layar/styles/layar.css`) |    `898 B` |    `412 B` |    **`352 B`** |   `2,211 B` |   `<= 2,000 B` |
| `lmnop/davis.css` (`davis/styles/davis.css`) |  `1,288 B` |    `598 B` |    **`493 B`** |   `2,711 B` |   `<= 2,000 B` |
<!-- /bench-size.md -->

## 5. Benchmarks & Leak Gates

### Kernel (`lmn` + `op`) — CDP

<!-- bench-lmnop-lmn.md -->
#### Core DOM & Race Storm

| Phase                                 |       Throughput |      Elapsed |  Nodes | Listeners |     Heap | Layouts |
| :------------------------------------ | ---------------: | -----------: | -----: | --------: | -------: | ------: |
| 0. Baseline (idle)                    |                — |            — |      7 |         0 | 0.53 MiB |       0 |
| 1. Burst prepend (25,000 rows)        |  `20,000 rows/s` | `1250.00 ms` | 175008 |         0 | 1.62 MiB |       1 |
| 2. async do(el) stream (100,000 rows) | `635,082 rows/s` |  `157.46 ms` |  35008 |         1 | 1.11 MiB |       2 |
| 3. State + do() click (10,000x10)     |  `466,331 upd/s` |  `214.44 ms` |  20007 |     10001 | 6.57 MiB |       1 |
| 4. Async race storm (2,500 ops)       |   `38,814 ops/s` |   `64.41 ms` |      8 |         3 | 0.81 MiB |       2 |
| 5. Post-teardown + GC                 |                — |            — |      7 |         0 | 0.80 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`

#### Krausest DOM Benchmark

| Operation        |       lmnop |     Vanilla |   Ratio |
| :--------------- | ----------: | ----------: | ------: |
| `create1k`       |  `17.18 ms` |  `15.03 ms` | `1.14x` |
| `replace1k`      |  `19.20 ms` |  `18.08 ms` | `1.06x` |
| `partialUpdate`  |   `2.14 ms` |   `2.06 ms` | `1.00x` |
| `selectRow`      |   `0.09 ms` |   `0.04 ms` | `1.00x` |
| `swapRows`       |   `1.41 ms` |   `1.45 ms` | `1.00x` |
| `removeRow`      |   `1.21 ms` |   `1.06 ms` | `1.00x` |
| `append1k`       |  `17.92 ms` |  `17.02 ms` | `1.05x` |
| `clear`          |   `3.15 ms` |   `2.99 ms` | `1.00x` |
| `create10k`      | `208.20 ms` | `169.19 ms` | `1.23x` |
| `Geometric mean` |           — |           — | `1.05x` |

#### Keyed List & SSR Hydration

| Workload                         |            lmnop |    Vanilla |   Ratio | Detail                                |
| :------------------------------- | ---------------: | ---------: | ------: | :------------------------------------ |
| lmn.list: mount1k                |       `14.29 ms` | `16.20 ms` | `0.88x` | `1,000 keyed rows (DocumentFragment)` |
| lmn.list: swapEnds (1k)          |        `0.60 ms` |  `0.64 ms` | `0.94x` | `2-node outer swap fast-path`         |
| lmn.list: reverse1k              |       `12.21 ms` | `14.22 ms` | `0.86x` | `worst-case LIS reorder`              |
| lmn.list: shuffle1k (seeded)     |       `11.19 ms` | `13.80 ms` | `0.81x` | `LIS minimal insertBefore moves`      |
| lmn.list: filter20% (1k -> 200)  |        `3.60 ms` |  `4.26 ms` | `0.85x` | `keyed node reuse verified`           |
| lmn.list: clear                  |        `0.37 ms` |  `0.37 ms` | `0.99x` | `textContent fast-clear`              |
| ssr -> lmn hydrate (2,000 cards) | `60,187 cards/s` |          — |       — | <code>33.23 ms &#124; Nodes=+0</code> |
<!-- /bench-lmnop-lmn.md -->

### Stage (`lay` + `ar`) — CDP

<!-- bench-layar-lay.md -->
| Phase                        |       Throughput |    Elapsed | Nodes | Listeners |     Heap | Layouts |
| :--------------------------- | ---------------: | ---------: | ----: | --------: | -------: | ------: |
| 0. Baseline (idle)           |                — |          — |     6 |         0 | 0.59 MiB |       0 |
| 1. Mount stage (1,000 panes) | `32,949 panes/s` | `30.35 ms` |  3008 |      2004 | 3.11 MiB |       1 |
| 2. Scope fan-out (1,000x10)  |  `471,032 upd/s` | `21.23 ms` | 13008 |      2004 | 7.04 MiB |       1 |
| 3. View morph (1,000 -> 500) | `89,127 panes/s` | `11.22 ms` | 13008 |      2504 | 8.57 MiB |       1 |
| 4. ar race storm (500 ops)   |   `41,876 ops/s` | `11.94 ms` | 13011 |      4524 | 7.41 MiB |       1 |
| 5. Post-teardown + GC        |                — |          — |     6 |         0 | 0.85 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`
<!-- /bench-layar-lay.md -->

### Node Microbenchmarks (`op`, `ssr`, `ar`)

<!-- bench-lmnop-op.md -->
| Workload                                         |          Throughput |    Elapsed | Detail                        |
| :----------------------------------------------- | ------------------: | ---------: | :---------------------------- |
| 1. Wide fan-out (1->1000 x 50)                   |   `3,824,300 upd/s` | `13.07 ms` | `sink=1275000`                |
| 2. Diamond coalescing (4->1 x 2000)              |   `744,942 ticks/s` |  `2.68 ms` | `evals=2000/2000, last=20000` |
| 3. Dynamic branch switch (5000 ticks)            | `1,198,004 ticks/s` |  `4.17 ms` | `last=5000`                   |
| 4. Scope create/bind/abort (5000)                |     `252,493 ops/s` | `19.80 ms` | `heapDelta=30.72 MiB`         |
| 5. Keyed race storm (5000 ops, 4 lanes)          |     `288,277 ops/s` | `17.34 ms` | `stale=0`                     |
| 6. Derived memo skip (1000 x 100)                |   `4,947,642 chk/s` | `20.21 ms` | `applies=199/199`             |
| 7. Standalone state/bind/dispose (10000)         |   `2,587,739 ops/s` |  `3.86 ms` | `heapDelta=-10.76 MiB`        |
| 8. op.computed deep chain (100-deep x 1000)      |    `53,204 ticks/s` | `18.80 ms` | `last=1100`                   |
| 9. op.computed diamond cutoff (4->1->100 x 1000) |    `62,236 ticks/s` | `16.07 ms` | `applies=4000`                |
<!-- /bench-lmnop-op.md -->

<!-- bench-lmnop-ssr.md -->
| Workload                                     |          Throughput |    Elapsed | Detail                      |
| :------------------------------------------- | ------------------: | ---------: | :-------------------------- |
| 1. Template table render (1000 rows x 10)    |  `1,572,474 rows/s` |  `6.36 ms` | `bytes=135,703`             |
| 2. Clean text tree (10,000 nodes)            | `2,264,004 nodes/s` |  `4.42 ms` | `bytes=648,899`             |
| 3. XSS-escaped tree (10,000 nodes)           |   `849,545 nodes/s` | `11.77 ms` | `bytes=1,238,899`           |
| 4. Async op + ssr track() (2,000 reqs)       |     `305,966 req/s` |  `6.54 ms` | `bytes=105`                 |
| 5. ssr.stream() progressive TTFB (1000 rows) |  `1,007,174 rows/s` |  `0.99 ms` | `ttfb=0.00ms, bytes=67,810` |
<!-- /bench-lmnop-ssr.md -->

<!-- bench-layar-ar.md -->
| Workload                                       |         Throughput |    Elapsed | Detail               |
| :--------------------------------------------- | -----------------: | ---------: | :------------------- |
| 1. Cold hydrate + commit (1,000 panes)         |   `58,634 panes/s` | `17.05 ms` | `last=999`           |
| 2. Pool-shaped refresh (500 panes, limit=16)   |   `72,547 beats/s` |  `6.89 ms` | `peakInflight=16/16` |
| 3. AsyncIterable stream (2,500 chunks)         | `846,638 chunks/s` |  `2.95 ms` | `final=2500`         |
| 4. url extension parse & coerce (2,000 cycles) |     `80,845 ops/s` | `24.74 ms` | `limit=50`           |
<!-- /bench-layar-ar.md -->

### Davis (`da` + `vis`) — Stress & Leak Gates

<!-- bench-davis-vis.md -->
| Gate                                  | Status | Detail                                       |
| :------------------------------------ | :----- | :------------------------------------------- |
| 1. CDP 60x16 Compaction Teardown Race | PASS   | 1098ms \| compactions=876 \| leaked=0        |
| 2. CDP 14.04M -> 10M Global Cap       | PASS   | 1814ms \| peak=9,369,138/10M \| tiers=12/6   |
| 3. CDP 50x Churn Post-GC Leak Gate    | PASS   | 446ms \| listeners=+0 \| heapDelta=0.06 MiB  |
| 4. CDP Sliding Idle + Frame P95       | PASS   | 885ms \| idleRetained=300->300 \| p95=7.76ms |
<!-- /bench-davis-vis.md -->

<!-- bench-davis-da.md -->
| Gate                               | Status | Detail                                           |
| :--------------------------------- | :----- | :----------------------------------------------- |
| 1. Node 500k fixed:4 + Slab Stream | PASS   | 383ms \| sum=5000000.0000 \| heapDelta=17.59 MiB |
| 2. Node Backpressure + 100x Abort  | PASS   | 43ms \| stalls=4 \| leaked=0                     |
<!-- /bench-davis-da.md -->

## 6. Test & Audit Matrix (Positive / Negative / Edge Cases)

### Kernel (`lmnop`)

<!-- unit-lmnop-op.md -->
| Runtime | Category                              | Verified Case                                                                                    |
| :------ | :------------------------------------ | :----------------------------------------------------------------------------------------------- |
| Node    | Positive                              | positive: op EventTarget state, diamond batching, Object.is memo, 1-arg bind & child lifetimes   |
| Node    | Negative / Guard, Edge / Race / Scale | negative/edge: op unkeyed scopes, abort:false, keyed race cancellation, timeouts & errors        |
| Node    | Edge / Race / Scale                   | edge: seeded fuzz prototype-key safety and 200 concurrent lane storms                            |
| Node    | Positive                              | positive: standalone op.state, op.bind (dynamic re-track + dispose), op.untrack & deleteProperty |
| Node    | Negative / Guard, Edge / Race / Scale | negative/edge: self-trigger guard, batch error isolation, cycle breaker & bounded ssrMarkupCache |
| Node    | Edge / Race / Scale                   | edge: dispose.mute(), debounce, and custom schedule                                              |
<!-- /unit-lmnop-op.md -->

<!-- unit-lmnop-ssr.md -->
| Runtime | Category                              | Verified Case                                                                                |
| :------ | :------------------------------------ | :------------------------------------------------------------------------------------------- |
| Node    | Negative / Guard                      | positive/negative: ssr source checks, SlotMap cloning, duplicate Node parity & async track() |
| Node    | Negative / Guard, Edge / Race / Scale | positive/negative: op.computed pull memoization, cycle guard & ssr.stream                    |
<!-- /unit-lmnop-ssr.md -->

<!-- unit-lmnop-lmn.md -->
| Runtime | Category            | Verified Case                                                         |
| :------ | :------------------ | :-------------------------------------------------------------------- |
| CDP     | Negative / Guard    | negative: source validation & batch guards                            |
| CDP     | Positive            | positive: symbol, attrs, TextNode reuse & event teardown              |
| CDP     | Positive            | positive: markup cloning & SlotMaps                                   |
| CDP     | Edge / Race / Scale | positive/edge: batch cloning, SVG/table namespaces & cache eviction   |
| CDP     | Edge / Race / Scale | positive/edge: shimmer hydration & cross-realm iframe                 |
| CDP     | Edge / Race / Scale | positive/edge: lmn.list keyed reconciler (swap, LIS, replace & clear) |
| CDP     | Negative / Guard    | negative: console.warn guards on invalid children & attrs             |
<!-- /unit-lmnop-lmn.md -->

<!-- unit-lmnop-a11y.md -->
| Runtime | Category            | Verified Case                                                                |
| :------ | :------------------ | :--------------------------------------------------------------------------- |
| CDP     | Edge / Race / Scale | positive/edge: frame priority, over-budget deferral & pressure 0..3 recovery |
| CDP     | Edge / Race / Scale | positive/edge: defineElement reparent safety, watch IO & announce throttle   |
| CDP     | Positive            | positive: gesture pan, 2-finger pinch, wheel zoom, reset & keyboard          |
<!-- /unit-lmnop-a11y.md -->

### Stage (`layar`)

<!-- unit-layar-ar.md -->
| Runtime | Category                              | Verified Case                                                                                 |
| :------ | :------------------------------------ | :-------------------------------------------------------------------------------------------- |
| Node    | Negative / Guard                      | negative/positive: validation, pre-abort, sync fast-path, plain/null-proto & **proto** guard  |
| Node    | Negative / Guard, Edge / Race / Scale | edge/negative: self-write retention, multi-relay refresh, throwing reducer isolation          |
| Node    | Negative / Guard, Edge / Race / Scale | edge: unabortable timeout, trailing debounce, tracked preemption                              |
| Node    | Negative / Guard, Edge / Race / Scale | edge: ar.limit(max) FIFO pool, ar.inspect() & aborted queued beat elision                     |
| Node    | Negative / Guard, Edge / Race / Scale | negative/edge: onError retry-after, false circuit-breaker, throwing handler recovery          |
| Node    | Edge / Race / Scale                   | edge: dynamic heartbeat, backoff, visibilitychange & off-screen wake hibernation              |
| Node    | Edge / Race / Scale                   | positive/edge: immediate:false lazy subscription & AsyncIterable cleanup                      |
| Node    | Edge / Race / Scale                   | positive/edge: extensions/layar/url.js two-way :param path + query sync, popstate & push mode |
<!-- /unit-layar-ar.md -->

<!-- unit-layar-lay.md -->
| Runtime | Category            | Verified Case                                                             |
| :------ | :------------------ | :------------------------------------------------------------------------ |
| CDP     | Negative / Guard    | negative: empty sources, non-object source, empty refresh & kill guards   |
| CDP     | Edge / Race / Scale | positive: sync lifecycle, morph, kill, inspect, computed & CSS --lay-view |
| CDP     | Edge / Race / Scale | edge: IntersectionObserver off-screen hibernation & animation pause       |
| CDP     | Edge / Race / Scale | edge: SSR host adoption & 1,000-pane scale mount & teardown               |
<!-- /unit-layar-lay.md -->

### Data & Visualization (`davis`)

<!-- unit-davis-da.md -->
| Runtime | Category                              | Verified Case                                                                                                     |
| :------ | :------------------------------------ | :---------------------------------------------------------------------------------------------------------------- |
| Node    | Negative / Guard, Edge / Race / Scale | negative: validate() catches syntax, schema, cycle, missing refs & dead hints                                     |
| Node    | Positive                              | positive: dtypes, fixed:0..18 math, casts, conditionals, comparisons & expressions                                |
| Node    | Positive                              | positive: plan.all() + Response.clone(), via, fillNull, window, groupBy, sortBy, mux & concat                     |
| Node    | Negative / Guard, Edge / Race / Scale | positive/negative: diamond multicast, grid/cols pack, da.frame, errors & quota                                    |
| Node    | Negative / Guard, Edge / Race / Scale | negative/edge: unsafe keys, invalid expr, .with(), limit abort, multicast & sortBy caps                           |
| Node    | Negative / Guard, Edge / Race / Scale | edge: active RS abort, batchRows flushes, multicast HWM backpressure, quota stall                                 |
| Node    | Negative / Guard                      | positive/negative: da.inspect(), plan.inspect(), da.geo(), AST validation, string ops, NaN & TypedArray fast-path |
| Node    | Negative / Guard, Edge / Race / Scale | positive/negative: join (inner, left, tuple on, select projection & maxRamBytes cap)                              |
<!-- /unit-davis-da.md -->

<!-- unit-davis-vis.md -->
| Runtime | Category                              | Verified Case                                                                       |
| :------ | :------------------------------------ | :---------------------------------------------------------------------------------- |
| CDP     | Positive                              | positive: SVG chart suite, pointer/wheel/keyboard scrub & minimap                   |
| CDP     | Positive                              | positive: Canvas chart suite, windowed pan/zoom, scrub & grid                       |
| CDP     | Negative / Guard, Edge / Race / Scale | negative/edge: store growth/compaction, governor LRU/demotion, bad inputs & abort   |
| CDP     | Positive                              | positive: multi-series vis.line 7-col scratch, bounds & theme repaint               |
| CDP     | Negative / Guard                      | positive/negative: vis.geo(), underlay adoption, viewport/set/reset & vis.inspect() |
<!-- /unit-davis-vis.md -->
