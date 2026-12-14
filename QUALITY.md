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
| File                     |     Line % |   Branch % |    Funcs % | Uncovered Lines                                   |
| :----------------------- | ---------: | ---------: | ---------: | :------------------------------------------------ |
| `davis/src/vis-geo.js`   |    100.00% |     89.47% |    100.00% | —                                                 |
| `davis/src/vis-gov.js`   |     98.48% |     72.73% |     95.45% | 218-219 448-450                                   |
| `davis/src/vis-part.js`  |     99.77% |     78.24% |    100.00% | 416                                               |
| `davis/src/vis-store.js` |     98.51% |     84.58% |    100.00% | 299-300 336-337 349-350                           |
| `davis/src/vis-xy.js`    |     99.69% |     86.58% |    100.00% | 281-282                                           |
| `davis/src/vis.js`       |     98.45% |     81.94% |     95.16% | 846-847 859-860 866 877-878 917-921 943 1123-1124 |
| `layar/src/lay.js`       |     99.06% |     90.19% |     96.84% | 420 791-792 977-978 1242-1245 1323 1429           |
| `src/dom.js`             |     98.83% |     90.22% |    100.00% | 360 377 793-795 798-799                           |
| **all cdp files**        | **99.02%** | **86.11%** | **97.36%** | —                                                 |
<!-- /unit-cover-cdp.md -->

## 4. Bundle Size Budgets

<!-- bench-size.md -->
| Bundle                                 |   Minified |  Gzip (L9) |   Brotli (Q11) |  Source Map |         Budget |
| :------------------------------------- | ---------: | ---------: | -------------: | ----------: | -------------: |
| `lmnop` (`src/lmnop.js`)               | `36,770 B` | `13,399 B` | **`12,088 B`** | `163,387 B` |  `<= 16,350 B` |
| `lmnop/dom` (`src/dom.js`)             | `12,969 B` |  `5,128 B` |  **`4,587 B`** |  `58,029 B` |   `<= 6,600 B` |
| `lmnop/lmn` (`src/lmn.js`)             |    `510 B` |    `342 B` |    **`303 B`** |   `2,993 B` |   `<= 6,600 B` |
| `lmnop/op` (`src/op.js`)               |  `5,564 B` |  `2,456 B` |  **`2,256 B`** |  `33,295 B` |   `<= 5,700 B` |
| `lmnop/ssr` (`src/ssr.js`)             |  `8,053 B` |  `3,085 B` |  **`2,795 B`** |  `33,066 B` |   `<= 5,700 B` |
| `lmnop/hints` (`src/hints.js`)         |  `1,620 B` |    `751 B` |    **`649 B`** |   `4,471 B` |   `<= 1,500 B` |
| `lmnop/loop` (`src/loop.js`)           |  `3,047 B` |  `1,387 B` |  **`1,267 B`** |  `13,559 B` |   `<= 2,500 B` |
| `lmnop/gesture` (`src/gesture.js`)     |  `6,658 B` |  `2,584 B` |  **`2,359 B`** |  `34,266 B` |   `<= 3,000 B` |
| `lmnop/layar` (`layar/src/layar.js`)   | `31,646 B` | `12,083 B` | **`10,841 B`** | `139,228 B` |  `<= 13,200 B` |
| `lmnop/lay` (`layar/src/lay.js`)       | `26,807 B` | `10,227 B` |  **`9,179 B`** | `115,529 B` |  `<= 20,000 B` |
| `lmnop/ar` (`layar/src/ar.js`)         |  `4,714 B` |  `2,166 B` |  **`1,968 B`** |  `23,770 B` |   `<= 6,900 B` |
| `lmnop/davis` (`davis/src/davis.js`)   | `94,428 B` | `32,759 B` | **`28,908 B`** | `397,942 B` | `<= 114,000 B` |
| `lmnop/da` (`davis/src/da.js`)         | `36,377 B` | `12,665 B` | **`11,392 B`** | `161,884 B` |  `<= 54,000 B` |
| `lmnop/vis` (`davis/src/vis.js`)       | `57,915 B` | `20,758 B` | **`18,410 B`** | `236,257 B` |  `<= 66,000 B` |
| `layar.css` (`layar/styles/layar.css`) |  `4,120 B` |  `1,346 B` |  **`1,162 B`** |   `9,738 B` |   `<= 2,000 B` |
| `davis.css` (`davis/styles/davis.css`) |  `2,576 B` |  `1,057 B` |    **`898 B`** |   `5,520 B` |   `<= 2,000 B` |
<!-- /bench-size.md -->

## 5. Benchmarks & Leak Gates

### Kernel (`lmn` + `op`) — CDP

<!-- bench-lmnop-lmn.md -->
#### Core DOM & Race Storm

| Phase                                 |       Throughput |     Elapsed |  Nodes | Listeners |     Heap | Layouts |
| :------------------------------------ | ---------------: | ----------: | -----: | --------: | -------: | ------: |
| 0. Baseline (idle)                    |                — |           — |      7 |         0 | 0.54 MiB |       0 |
| 1. Burst prepend (25,000 rows)        |  `28,827 rows/s` | `867.25 ms` | 175008 |         0 | 1.64 MiB |       1 |
| 2. async do(el) stream (100,000 rows) | `767,813 rows/s` | `130.24 ms` |  35008 |         1 | 1.11 MiB |       2 |
| 3. State + do() click (10,000x10)     |  `718,236 upd/s` | `139.23 ms` |  20007 |     10001 | 6.58 MiB |       1 |
| 4. Async race storm (2,500 ops)       |   `35,268 ops/s` |  `70.88 ms` |      8 |         3 | 0.82 MiB |       2 |
| 5. Post-teardown + GC                 |                — |           — |      7 |         0 | 0.81 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`

#### Krausest DOM Benchmark

| Operation        |       lmnop |     Vanilla |   Ratio |
| :--------------- | ----------: | ----------: | ------: |
| `create1k`       |  `16.00 ms` |  `15.13 ms` | `1.06x` |
| `replace1k`      |  `16.82 ms` |  `19.19 ms` | `0.88x` |
| `partialUpdate`  |   `1.83 ms` |   `2.03 ms` | `1.00x` |
| `selectRow`      |   `0.09 ms` |   `0.04 ms` | `1.00x` |
| `swapRows`       |   `1.41 ms` |   `1.58 ms` | `1.00x` |
| `removeRow`      |   `1.09 ms` |   `1.27 ms` | `1.00x` |
| `append1k`       |  `18.08 ms` |  `17.09 ms` | `1.06x` |
| `clear`          |   `3.27 ms` |   `3.31 ms` | `1.00x` |
| `create10k`      | `221.54 ms` | `178.68 ms` | `1.24x` |
| `Geometric mean` |           — |           — | `1.02x` |

#### Keyed List & SSR Hydration

| Workload                         |            lmnop |    Vanilla |   Ratio | Detail                                |
| :------------------------------- | ---------------: | ---------: | ------: | :------------------------------------ |
| lmn.list: mount1k                |       `14.12 ms` | `14.14 ms` | `1.00x` | `1,000 keyed rows (DocumentFragment)` |
| lmn.list: swapEnds (1k)          |        `0.90 ms` |  `0.58 ms` | `1.55x` | `2-node outer swap fast-path`         |
| lmn.list: reverse1k              |       `12.80 ms` | `13.01 ms` | `0.98x` | `worst-case LIS reorder`              |
| lmn.list: shuffle1k (seeded)     |       `11.75 ms` | `13.64 ms` | `0.86x` | `LIS minimal insertBefore moves`      |
| lmn.list: filter20% (1k -> 200)  |        `3.72 ms` |  `4.21 ms` | `0.88x` | `keyed node reuse verified`           |
| lmn.list: clear                  |        `0.33 ms` |  `0.33 ms` | `0.98x` | `textContent fast-clear`              |
| ssr -> lmn hydrate (2,000 cards) | `93,502 cards/s` |          — |       — | <code>21.39 ms &#124; Nodes=+0</code> |
<!-- /bench-lmnop-lmn.md -->

### Stage (`lay` + `ar`) — CDP

<!-- bench-layar-lay.md -->
| Phase                        |        Throughput |    Elapsed | Nodes | Listeners |     Heap | Layouts |
| :--------------------------- | ----------------: | ---------: | ----: | --------: | -------: | ------: |
| 0. Baseline (idle)           |                 — |          — |     6 |         0 | 0.65 MiB |       0 |
| 1. Mount stage (1,000 panes) |  `21,432 panes/s` | `46.66 ms` |  3008 |      2004 | 3.22 MiB |       1 |
| 2. Scope fan-out (1,000x10)  |   `527,287 upd/s` | `18.96 ms` | 13007 |      2004 | 7.22 MiB |       1 |
| 3. View morph (1,000 -> 500) | `105,319 panes/s` |  `9.50 ms` | 13008 |      2504 | 8.86 MiB |       1 |
| 4. ar race storm (500 ops)   |    `45,746 ops/s` | `10.93 ms` | 13011 |      4524 | 7.58 MiB |       1 |
| 5. Post-teardown + GC        |                 — |          — |     6 |         0 | 0.95 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`
<!-- /bench-layar-lay.md -->

### Node Microbenchmarks (`op`, `ssr`, `ar`)

<!-- bench-lmnop-op.md -->
| Workload                                         |          Throughput |    Elapsed | Detail                        |
| :----------------------------------------------- | ------------------: | ---------: | :---------------------------- |
| 1. Wide fan-out (1->1000 x 50)                   |   `4,261,433 upd/s` | `11.73 ms` | `sink=1275000`                |
| 2. Diamond coalescing (4->1 x 2000)              |   `820,208 ticks/s` |  `2.44 ms` | `evals=2000/2000, last=20000` |
| 3. Dynamic branch switch (5000 ticks)            | `1,388,080 ticks/s` |  `3.60 ms` | `last=5000`                   |
| 4. Scope create/bind/abort (5000)                |     `284,485 ops/s` | `17.58 ms` | `heapDelta=-31.50 MiB`        |
| 5. Keyed race storm (5000 ops, 4 lanes)          |     `334,236 ops/s` | `14.96 ms` | `stale=0`                     |
| 6. Derived memo skip (1000 x 100)                |   `5,198,099 chk/s` | `19.24 ms` | `applies=199/199`             |
| 7. Standalone state/bind/dispose (10000)         |   `2,796,331 ops/s` |  `3.58 ms` | `heapDelta=16.85 MiB`         |
| 8. op.computed deep chain (100-deep x 1000)      |    `51,702 ticks/s` | `19.34 ms` | `last=1100`                   |
| 9. op.computed diamond cutoff (4->1->100 x 1000) |    `55,350 ticks/s` | `18.07 ms` | `applies=4000`                |
<!-- /bench-lmnop-op.md -->

<!-- bench-lmnop-ssr.md -->
| Workload                                     |          Throughput |   Elapsed | Detail                      |
| :------------------------------------------- | ------------------: | --------: | :-------------------------- |
| 1. Template table render (1000 rows x 10)    |  `1,607,098 rows/s` | `6.22 ms` | `bytes=135,703`             |
| 2. Clean text tree (10,000 nodes)            | `2,399,142 nodes/s` | `4.17 ms` | `bytes=648,899`             |
| 3. XSS-escaped tree (10,000 nodes)           | `1,487,692 nodes/s` | `6.72 ms` | `bytes=1,238,899`           |
| 4. Async op + ssr track() (2,000 reqs)       |     `271,992 req/s` | `7.35 ms` | `bytes=105`                 |
| 5. ssr.stream() progressive TTFB (1000 rows) |  `1,066,835 rows/s` | `0.94 ms` | `ttfb=0.00ms, bytes=67,810` |
<!-- /bench-lmnop-ssr.md -->

<!-- bench-layar-ar.md -->
| Workload                                       |         Throughput |    Elapsed | Detail               |
| :--------------------------------------------- | -----------------: | ---------: | :------------------- |
| 1. Cold hydrate + commit (1,000 panes)         |   `63,950 panes/s` | `15.64 ms` | `last=999`           |
| 2. Pool-shaped refresh (500 panes, limit=16)   |   `69,468 beats/s` |  `7.20 ms` | `peakInflight=16/16` |
| 3. AsyncIterable stream (2,500 chunks)         | `879,244 chunks/s` |  `2.84 ms` | `final=2500`         |
| 4. url extension parse & coerce (2,000 cycles) |     `71,210 ops/s` | `28.09 ms` | `limit=50`           |
<!-- /bench-layar-ar.md -->

### Davis (`da` + `vis`) — Stress & Leak Gates

<!-- bench-davis-vis.md -->
| Gate                                  | Status | Detail                                       |
| :------------------------------------ | :----- | :------------------------------------------- |
| 1. CDP 60x16 Compaction Teardown Race | PASS   | 935ms \| compactions=876 \| leaked=0         |
| 2. CDP 14.04M -> 10M Global Cap       | PASS   | 1730ms \| peak=9,369,138/10M \| tiers=12/6   |
| 3. CDP 50x Churn Post-GC Leak Gate    | PASS   | 494ms \| listeners=+0 \| heapDelta=0.08 MiB  |
| 4. CDP Sliding Idle + Frame P95       | PASS   | 885ms \| idleRetained=300->300 \| p95=7.82ms |
<!-- /bench-davis-vis.md -->

<!-- bench-davis-da.md -->
| Gate                               | Status | Detail                                           |
| :--------------------------------- | :----- | :----------------------------------------------- |
| 1. Node 500k fixed:4 + Slab Stream | PASS   | 440ms \| sum=5000000.0000 \| heapDelta=11.53 MiB |
| 2. Node Backpressure + 100x Abort  | PASS   | 41ms \| stalls=4 \| leaked=0                     |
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
| CDP     | Positive            | positive: lmn.define() reparent-safe CE & lmn.announce() live regions |
| CDP     | Negative / Guard    | negative: console.warn guards on invalid children & attrs             |
<!-- /unit-lmnop-lmn.md -->

<!-- unit-lmnop-a11y.md -->
| Runtime | Category | Verified Case |
| :------ | :------- | :------------ |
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
| Runtime | Category            | Verified Case                                                                 |
| :------ | :------------------ | :---------------------------------------------------------------------------- |
| CDP     | Negative / Guard    | negative: empty sources, non-object source, empty refresh & kill guards       |
| CDP     | Edge / Race / Scale | positive: sync lifecycle, morph, kill, inspect, computed & CSS --lay-view     |
| CDP     | Edge / Race / Scale | positive/edge: flat-DOM split tiling, sash pointer/keyboard resize & collapse |
| CDP     | Edge / Race / Scale | edge: IntersectionObserver off-screen hibernation & animation pause           |
| CDP     | Edge / Race / Scale | edge: SSR host adoption & 1,000-pane scale mount & teardown                   |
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
| Runtime | Category                              | Verified Case                                                                                   |
| :------ | :------------------------------------ | :---------------------------------------------------------------------------------------------- |
| CDP     | Positive                              | positive: SVG chart suite, pointer/wheel/keyboard scrub & minimap                               |
| CDP     | Positive                              | positive: Canvas chart suite, windowed pan/zoom, scrub & grid                                   |
| CDP     | Negative / Guard, Edge / Race / Scale | negative/edge: store growth/compaction, governor LRU/demotion, bad inputs & abort               |
| CDP     | Positive                              | positive: multi-series vis.line 7-col scratch, bounds & theme repaint                           |
| CDP     | Negative / Guard                      | positive/negative: vis.geo(), underlay adoption, viewport/set/reset & vis.inspect()             |
| CDP     | Edge / Race / Scale                   | positive/edge: H/M/L & N-line tooltips, formatX, 1 vs 2-finger touch, LIVE pill & tile underlay |
<!-- /unit-davis-vis.md -->
