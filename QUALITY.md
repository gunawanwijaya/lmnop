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
| File               |     Line % |   Branch % |    Funcs % | Uncovered Lines                                                       |
| :----------------- | ---------: | ---------: | ---------: | :-------------------------------------------------------------------- |
| `da-col.js`        |     99.80% |     89.00% |    100.00% | 459                                                                   |
| `da-expr.js`       |     97.59% |     91.48% |    100.00% | 171-177 484-485 490-491 504 557-558 573 623-625                       |
| `da-ops.js`        |     95.80% |     87.56% |     94.64% | 46-67 94-96 98-99 146 179-181 222-223 272-275 277-281 336-338 958-959 |
| `da.js`            |     99.42% |     95.65% |    100.00% | 242-243                                                               |
| `ar.js`            |     97.69% |     91.19% |    100.00% | 256-258 386 413-416 430-433                                           |
| `lmn.js`           |    100.00% |     92.86% |    100.00% | —                                                                     |
| `op.js`            |     98.81% |     96.31% |     96.36% | 88 224-226 691-695                                                    |
| `ssr.js`           |     97.11% |     93.04% |     94.87% | 67-68 139-140 194-195 282 322 362-364 410 412-415                     |
| **all node files** | **97.72%** | **91.21%** | **97.35%** | —                                                                     |
<!-- /unit-cover-node.md -->

## 3. Browser V8 Coverage (CDP)

<!-- unit-cover-cdp.md -->
| File                     |     Line % |   Branch % |    Funcs % | Uncovered Lines                                                |
| :----------------------- | ---------: | ---------: | ---------: | :------------------------------------------------------------- |
| `davis/src/vis-geo.js`   |     95.43% |     70.00% |     87.50% | 76-79 93-94 182-183                                            |
| `davis/src/vis-gov.js`   |     97.25% |     66.06% |     90.91% | 207-208 235-237 318 437-439                                    |
| `davis/src/vis-part.js`  |     95.00% |     79.26% |    100.00% | 327-328 330-333 335-345 368                                    |
| `davis/src/vis-store.js` |     95.54% |     79.15% |    100.00% | 64 106-107 232-234 281-282 299 301-302 304-305 318-319 331-332 |
| `davis/src/vis-xy.js`    |     99.44% |     94.44% |    100.00% | 154-155                                                        |
| `davis/src/vis.js`       |     97.57% |     79.00% |     87.50% | 220-221 311 758-761 903 923-924 943-946 949-951 953 962-963    |
| `layar/src/lay.js`       |     99.01% |     91.88% |    100.00% | 183-184 287                                                    |
| `src/a11y.js`            |     98.61% |     76.64% |     88.89% | 19 99-101 139-140                                              |
| `src/dom.js`             |     98.70% |     90.75% |    100.00% | 360 490 777-779 782-783                                        |
| **all cdp files**        | **97.57%** | **82.17%** | **93.64%** | —                                                              |
<!-- /unit-cover-cdp.md -->

## 4. Bundle Size Budgets

<!-- bench-size.md -->
| Entry                                |   Minified |  Gzip (L9) |   Brotli (Q11) |  Source Map |         Budget |
| :----------------------------------- | ---------: | ---------: | -------------: | ----------: | -------------: |
| `lmnop/dom` (`src/dom.js`)           | `11,634 B` |  `4,565 B` |  **`4,101 B`** |  `53,025 B` |   `<= 6,600 B` |
| `lmnop/op` (`src/op.js`)             |  `5,564 B` |  `2,456 B` |  **`2,256 B`** |  `33,295 B` |   `<= 5,700 B` |
| a11y (src/a11y.js)                   |  `7,814 B` |  `3,108 B` |  **`2,826 B`** |  `31,677 B` |   `<= 4,500 B` |
| `lmnop` (`src/lmnop.js`)             | `25,221 B` |  `9,186 B` |  **`8,283 B`** | `117,085 B` |  `<= 16,350 B` |
| `lmnop/lay` (`layar/src/lay.js`)     | `11,372 B` |  `4,525 B` |  **`4,138 B`** |  `60,630 B` |   `<= 7,800 B` |
| `lmnop/ar` (`layar/src/ar.js`)       |  `4,711 B` |  `2,163 B` |  **`1,971 B`** |  `23,895 B` |   `<= 6,900 B` |
| `lmnop/layar` (`layar/src/layar.js`) | `16,160 B` |  `6,302 B` |  **`5,761 B`** |  `84,431 B` |  `<= 13,200 B` |
| `lmnop/da` (`davis/src/da.js`)       | `34,515 B` | `12,146 B` | **`10,913 B`** | `154,228 B` |  `<= 54,000 B` |
| `lmnop/vis` (`davis/src/vis.js`)     | `49,013 B` | `17,638 B` | **`15,858 B`** | `213,732 B` |  `<= 66,000 B` |
| `lmnop/davis` (`davis/src/davis.js`) | `83,605 B` | `29,085 B` | **`25,832 B`** | `367,826 B` | `<= 114,000 B` |
<!-- /bench-size.md -->

## 5. Benchmarks & Leak Gates

### Kernel (`lmn` + `op`) — CDP

<!-- bench-lmnop-lmn.md -->
#### Core DOM & Race Storm

| Phase                                 |       Throughput |     Elapsed |  Nodes | Listeners |     Heap | Layouts |
| :------------------------------------ | ---------------: | ----------: | -----: | --------: | -------: | ------: |
| 0. Baseline (idle)                    |                — |           — |      7 |         0 | 0.53 MiB |       0 |
| 1. Burst prepend (25,000 rows)        |  `30,639 rows/s` | `815.95 ms` | 175008 |         0 | 1.63 MiB |       1 |
| 2. async do(el) stream (100,000 rows) | `744,907 rows/s` | `134.25 ms` |  35008 |         1 | 1.11 MiB |       2 |
| 3. State + do() click (10,000x10)     |  `682,920 upd/s` | `146.43 ms` |  20007 |     10001 | 6.57 MiB |       1 |
| 4. Async race storm (2,500 ops)       |   `44,022 ops/s` |  `56.79 ms` |      8 |         3 | 0.81 MiB |       2 |
| 5. Post-teardown + GC                 |                — |           — |      7 |         0 | 0.80 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`

#### Krausest DOM Benchmark

| Operation        |       lmnop |     Vanilla |   Ratio |
| :--------------- | ----------: | ----------: | ------: |
| `create1k`       |  `15.69 ms` |  `17.01 ms` | `0.92x` |
| `replace1k`      |  `17.82 ms` |  `18.13 ms` | `0.98x` |
| `partialUpdate`  |   `2.08 ms` |   `2.01 ms` | `1.00x` |
| `selectRow`      |   `0.09 ms` |   `0.05 ms` | `1.00x` |
| `swapRows`       |   `1.23 ms` |   `1.41 ms` | `1.00x` |
| `removeRow`      |   `1.21 ms` |   `1.19 ms` | `1.00x` |
| `append1k`       |  `20.64 ms` |  `16.95 ms` | `1.22x` |
| `clear`          |   `3.64 ms` |   `3.45 ms` | `1.00x` |
| `create10k`      | `206.73 ms` | `173.95 ms` | `1.19x` |
| `Geometric mean` |           — |           — | `1.03x` |

#### Keyed List & SSR Hydration

| Workload                         |            lmnop |    Vanilla |   Ratio | Detail                                |
| :------------------------------- | ---------------: | ---------: | ------: | :------------------------------------ |
| lmn.list: mount1k                |       `13.77 ms` | `14.08 ms` | `0.98x` | `1,000 keyed rows (DocumentFragment)` |
| lmn.list: swapEnds (1k)          |        `0.73 ms` |  `0.62 ms` | `1.17x` | `2-node outer swap fast-path`         |
| lmn.list: reverse1k              |       `12.57 ms` | `13.99 ms` | `0.90x` | `worst-case LIS reorder`              |
| lmn.list: shuffle1k (seeded)     |       `11.95 ms` | `14.42 ms` | `0.83x` | `LIS minimal insertBefore moves`      |
| lmn.list: filter20% (1k -> 200)  |        `3.81 ms` |  `4.87 ms` | `0.78x` | `keyed node reuse verified`           |
| lmn.list: clear                  |        `0.34 ms` |  `0.37 ms` | `0.93x` | `textContent fast-clear`              |
| ssr -> lmn hydrate (2,000 cards) | `71,788 cards/s` |          — |       — | <code>27.86 ms &#124; Nodes=+0</code> |
<!-- /bench-lmnop-lmn.md -->

### Stage (`lay` + `ar`) — CDP

<!-- bench-layar-lay.md -->
| Phase                        |        Throughput |    Elapsed | Nodes | Listeners |     Heap | Layouts |
| :--------------------------- | ----------------: | ---------: | ----: | --------: | -------: | ------: |
| 0. Baseline (idle)           |                 — |          — |     6 |         0 | 0.58 MiB |       0 |
| 1. Mount stage (1,000 panes) |  `36,101 panes/s` | `27.70 ms` |  3008 |      1001 | 2.93 MiB |       1 |
| 2. Scope fan-out (1,000x10)  |   `565,611 upd/s` | `17.68 ms` | 13008 |      1001 | 6.88 MiB |       1 |
| 3. View morph (1,000 -> 500) | `144,509 panes/s` |  `6.92 ms` | 13008 |      1001 | 8.41 MiB |       1 |
| 4. ar race storm (500 ops)   |    `50,454 ops/s` |  `9.91 ms` | 13011 |      2510 | 7.29 MiB |       1 |
| 5. Post-teardown + GC        |                 — |          — |     6 |         0 | 0.83 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`
<!-- /bench-layar-lay.md -->

### Node Microbenchmarks (`op`, `ssr`, `ar`)

<!-- bench-lmnop-op.md -->
| Workload                                         |          Throughput |    Elapsed | Detail                        |
| :----------------------------------------------- | ------------------: | ---------: | :---------------------------- |
| 1. Wide fan-out (1->1000 x 50)                   |   `4,304,365 upd/s` | `11.62 ms` | `sink=1275000`                |
| 2. Diamond coalescing (4->1 x 2000)              |   `833,444 ticks/s` |  `2.40 ms` | `evals=2000/2000, last=20000` |
| 3. Dynamic branch switch (5000 ticks)            | `1,359,284 ticks/s` |  `3.68 ms` | `last=5000`                   |
| 4. Scope create/bind/abort (5000)                |     `286,770 ops/s` | `17.44 ms` | `heapDelta=49.06 MiB`         |
| 5. Keyed race storm (5000 ops, 4 lanes)          |     `278,028 ops/s` | `17.98 ms` | `stale=0`                     |
| 6. Derived memo skip (1000 x 100)                |   `5,000,183 chk/s` | `20.00 ms` | `applies=199/199`             |
| 7. Standalone state/bind/dispose (10000)         |   `2,787,277 ops/s` |  `3.59 ms` | `heapDelta=20.32 MiB`         |
| 8. op.computed deep chain (100-deep x 1000)      |    `57,416 ticks/s` | `17.42 ms` | `last=1100`                   |
| 9. op.computed diamond cutoff (4->1->100 x 1000) |    `62,656 ticks/s` | `15.96 ms` | `applies=4000`                |
<!-- /bench-lmnop-op.md -->

<!-- bench-lmnop-ssr.md -->
| Workload                                     |          Throughput |   Elapsed | Detail                      |
| :------------------------------------------- | ------------------: | --------: | :-------------------------- |
| 1. Template table render (1000 rows x 10)    |  `1,620,461 rows/s` | `6.17 ms` | `bytes=135,703`             |
| 2. Clean text tree (10,000 nodes)            | `2,580,974 nodes/s` | `3.87 ms` | `bytes=648,899`             |
| 3. XSS-escaped tree (10,000 nodes)           | `1,514,195 nodes/s` | `6.60 ms` | `bytes=1,238,899`           |
| 4. Async op + ssr track() (2,000 reqs)       |     `310,127 req/s` | `6.45 ms` | `bytes=105`                 |
| 5. ssr.stream() progressive TTFB (1000 rows) |    `938,153 rows/s` | `1.07 ms` | `ttfb=0.00ms, bytes=67,810` |
<!-- /bench-lmnop-ssr.md -->

<!-- bench-layar-ar.md -->
| Workload                                       |         Throughput |    Elapsed | Detail               |
| :--------------------------------------------- | -----------------: | ---------: | :------------------- |
| 1. Cold hydrate + commit (1,000 panes)         |   `59,132 panes/s` | `16.91 ms` | `last=999`           |
| 2. Pool-shaped refresh (500 panes, limit=16)   |   `76,991 beats/s` |  `6.49 ms` | `peakInflight=16/16` |
| 3. AsyncIterable stream (2,500 chunks)         | `950,027 chunks/s` |  `2.63 ms` | `final=2500`         |
| 4. url extension parse & coerce (2,000 cycles) |     `80,750 ops/s` | `24.77 ms` | `limit=50`           |
<!-- /bench-layar-ar.md -->

### Davis (`da` + `vis`) — Stress & Leak Gates

<!-- bench-davis-vis.md -->
| Gate                                  | Status | Detail                                       |
| :------------------------------------ | :----- | :------------------------------------------- |
| 1. CDP 60x16 Compaction Teardown Race | PASS   | 680ms \| compactions=876 \| leaked=0         |
| 2. CDP 14.04M -> 10M Global Cap       | PASS   | 1759ms \| peak=9,369,138/10M \| tiers=12/6   |
| 3. CDP 50x Churn Post-GC Leak Gate    | PASS   | 452ms \| listeners=+0 \| heapDelta=0.06 MiB  |
| 4. CDP Sliding Idle + Frame P95       | PASS   | 885ms \| idleRetained=300->300 \| p95=7.54ms |
<!-- /bench-davis-vis.md -->

<!-- bench-davis-da.md -->
| Gate                               | Status | Detail                                          |
| :--------------------------------- | :----- | :---------------------------------------------- |
| 1. Node 500k fixed:4 + Slab Stream | PASS   | 373ms \| sum=5000000.0000 \| heapDelta=6.18 MiB |
| 2. Node Backpressure + 100x Abort  | PASS   | 40ms \| stalls=4 \| leaked=0                    |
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
<!-- /unit-davis-da.md -->

<!-- unit-davis-vis.md -->
| Runtime | Category                              | Verified Case                                                                       |
| :------ | :------------------------------------ | :---------------------------------------------------------------------------------- |
| CDP     | Positive                              | positive: SVG chart suite, pointer/wheel/keyboard scrub & minimap                   |
| CDP     | Positive                              | positive: Canvas chart suite, windowed pan/zoom, scrub & grid                       |
| CDP     | Negative / Guard, Edge / Race / Scale | negative/edge: store growth/compaction, governor LRU/demotion, bad inputs & abort   |
| CDP     | Negative / Guard                      | positive/negative: vis.geo(), underlay adoption, viewport/set/reset & vis.inspect() |
<!-- /unit-davis-vis.md -->
