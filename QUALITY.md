# Quality, Coverage & Audit Report

Single-file quality ledger for `lmnop` (`src/`, `layar/`, `davis/`), auto-synced via `npm run sync` and verified by `npm run check`.

## 1. Quality Gates

| Gate                  | Command                 | Enforcement                                                                                           |
| :-------------------- | :---------------------- | :---------------------------------------------------------------------------------------------------- |
| Lint & Format         | `npm run lint`          | Biome zero-warning check across workspace + LF-only line endings (`X05`)                              |
| Typecheck             | `npm run typecheck`     | Single-config `tsc -p tsconfig.json` (TS 7 strict `// @ts-check` + 1:1 `.d.ts` contracts)             |
| Node V8 Coverage      | `npm run test:cov`      | **`100%` lines, `100%` functions, `>= 95%` branches** across all `8` Node modules (`X04`)             |
| Browser CDP Coverage  | `tests/*-unit.test.mjs` | **`100%` lines, `100%` functions, `>= 93%` aggregate branches** (`>= 90%..97%` per-file gates, `X04`) |
| Bundle Size Budgets   | `npm run size`          | Brotli Q11 ceilings + external `.map` + `SHA256SUMS.txt` + multi-runtime smoke verify (`X03`)         |
| Workflow SHA Pinning  | `npm run actions:check` | All external GitHub Actions pinned to 40-char commit SHAs matching latest stable SemVer (`X06`)       |
| Repo & Doc Invariants | `npm run verify`        | Zero-dep two-layer DAG (`X01`/`X02`), cache isolation (`X07`), and 30-marker living docs (`X08`)      |

## 2. Node V8 Coverage

<!-- unit-cover-node.md -->
| File               |      Line % |   Branch % |     Funcs % | Uncovered Lines |
| :----------------- | ----------: | ---------: | ----------: | :-------------- |
| `shared.js`        |     100.00% |    100.00% |     100.00% | —               |
| `col.js`           |     100.00% |     97.44% |     100.00% | —               |
| `da.js`            |     100.00% |     97.30% |     100.00% | —               |
| `expr.js`          |     100.00% |     95.59% |     100.00% | —               |
| `ops.js`           |     100.00% |     95.38% |     100.00% | —               |
| `topology.js`      |     100.00% |     97.40% |     100.00% | —               |
| `ar.js`            |     100.00% |     96.47% |     100.00% | —               |
| `ssr.js`           |     100.00% |     96.75% |     100.00% | —               |
| `shared.js`        |     100.00% |    100.00% |     100.00% | —               |
| `op.js`            |     100.00% |    100.00% |     100.00% | —               |
| `scope.js`         |     100.00% |    100.00% |     100.00% | —               |
| `signal.js`        |     100.00% |     96.97% |     100.00% | —               |
| **all node files** | **100.00%** | **96.62%** | **100.00%** | —               |
<!-- /unit-cover-node.md -->

## 3. Browser V8 Coverage (CDP)

<!-- unit-cover-cdp.md -->
| File                      |      Line % |   Branch % |     Funcs % | Uncovered Lines |
| :------------------------ | ----------: | ---------: | ----------: | :-------------- |
| `src/davis/vis/area.js`   |     100.00% |    100.00% |     100.00% | —               |
| `src/davis/vis/bar.js`    |     100.00% |     96.30% |     100.00% | —               |
| `src/davis/vis/candle.js` |     100.00% |    100.00% |     100.00% | —               |
| `src/davis/vis/cursor.js` |     100.00% |    100.00% |     100.00% | —               |
| `src/davis/vis/geo.js`    |     100.00% |     98.85% |     100.00% | —               |
| `src/davis/vis/gov.js`    |     100.00% |     90.57% |     100.00% | —               |
| `src/davis/vis/graph.js`  |     100.00% |     95.28% |     100.00% | —               |
| `src/davis/vis/line.js`   |     100.00% |     96.55% |     100.00% | —               |
| `src/davis/vis/part.js`   |     100.00% |     97.20% |     100.00% | —               |
| `src/davis/vis/spark.js`  |     100.00% |    100.00% |     100.00% | —               |
| `src/davis/vis/store.js`  |     100.00% |     95.40% |     100.00% | —               |
| `src/davis/vis/vis.js`    |     100.00% |     98.88% |     100.00% | —               |
| `src/davis/vis/xy.js`     |     100.00% |     93.87% |     100.00% | —               |
| `src/layar/lay/lay.js`    |     100.00% |    100.00% |     100.00% | —               |
| `src/layar/lay/pane.js`   |     100.00% |    100.00% |     100.00% | —               |
| `src/layar/lay/split.js`  |     100.00% |     93.33% |     100.00% | —               |
| `src/layar/lay/stage.js`  |     100.00% |     97.24% |     100.00% | —               |
| `src/lmn/dom.js`          |     100.00% |     94.80% |     100.00% | —               |
| `src/lmn/gesture.js`      |     100.00% |     96.32% |     100.00% | —               |
| `src/lmn/hints.js`        |     100.00% |     96.00% |     100.00% | —               |
| `src/lmn/lmn.js`          |     100.00% |    100.00% |     100.00% | —               |
| `src/op/scheduler.js`     |     100.00% |     95.06% |     100.00% | —               |
| **all cdp files**         | **100.00%** | **95.87%** | **100.00%** | —               |
<!-- /unit-cover-cdp.md -->

## 4. Bundle Size Budgets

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
| `lmnop/davis` (`src/davis/davis.js`)         | `100,333 B` | `34,500 B` | **`30,328 B`** | `432,295 B` | `<= 36,000 B` |
| `lmnop/davis/da` (`src/davis/da/da.js`)      |  `37,290 B` | `12,841 B` | **`11,570 B`** | `172,206 B` | `<= 14,000 B` |
| `lmnop/davis/vis` (`src/davis/vis/vis.js`)   |  `64,525 B` | `22,825 B` | **`20,087 B`** | `271,412 B` | `<= 24,000 B` |
| `layar.css` (`src/layar/layar.css`)          |   `7,072 B` |  `1,896 B` |  **`1,661 B`** |  `16,830 B` |  `<= 2,500 B` |
| `davis.css` (`src/davis/davis.css`)          |   `2,617 B` |  `1,070 B` |    **`906 B`** |   `5,618 B` |  `<= 1,400 B` |
<!-- /bench-size.md -->

## 5. Benchmarks & Leak Gates

### Kernel (`lmn` + `op`) — CDP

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

### Stage (`lay` + `ar`) — CDP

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

### Node Microbenchmarks (`op`, `ssr`, `ar`)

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

<!-- bench-lmnop-ssr.md -->
| Workload                                     |          Throughput |    Elapsed | Detail                      |
| :------------------------------------------- | ------------------: | ---------: | :-------------------------- |
| 1. Template table render (1000 rows x 10)    |  `1,240,715 rows/s` |  `8.06 ms` | `bytes=135,703`             |
| 2. Clean text tree (10,000 nodes)            | `2,467,300 nodes/s` |  `4.05 ms` | `bytes=648,899`             |
| 3. XSS-escaped tree (10,000 nodes)           |   `795,060 nodes/s` | `12.58 ms` | `bytes=1,238,899`           |
| 4. Async op + ssr track() (2,000 reqs)       |     `283,616 req/s` |  `7.05 ms` | `bytes=105`                 |
| 5. ssr.stream() progressive TTFB (1000 rows) |  `1,037,211 rows/s` |  `0.96 ms` | `ttfb=0.00ms, bytes=67,810` |
<!-- /bench-lmnop-ssr.md -->

<!-- bench-layar-ar.md -->
| Workload                                       |         Throughput |    Elapsed | Detail               |
| :--------------------------------------------- | -----------------: | ---------: | :------------------- |
| 1. Cold hydrate + commit (1,000 panes)         |   `59,494 panes/s` | `16.81 ms` | `last=999`           |
| 2. Pool-shaped refresh (500 panes, limit=16)   |   `69,559 beats/s` |  `7.19 ms` | `peakInflight=16/16` |
| 3. AsyncIterable stream (2,500 chunks)         | `923,554 chunks/s` |  `2.71 ms` | `final=2500`         |
| 4. url extension parse & coerce (2,000 cycles) |     `75,207 ops/s` | `26.59 ms` | `limit=50`           |
<!-- /bench-layar-ar.md -->

### Davis (`da` + `vis`) — Stress & Leak Gates

<!-- bench-davis-vis.md -->
| Gate                                  | Status | Detail                                       |
| :------------------------------------ | :----- | :------------------------------------------- |
| 1. CDP 60x16 Compaction Teardown Race | PASS   | 720ms \| compactions=876 \| leaked=0         |
| 2. CDP 14.04M -> 10M Global Cap       | PASS   | 1754ms \| peak=9,369,138/10M \| tiers=12/6   |
| 3. CDP 50x Churn Post-GC Leak Gate    | PASS   | 534ms \| listeners=+0 \| heapDelta=0.06 MiB  |
| 4. CDP Sliding Idle + Frame P95       | PASS   | 954ms \| idleRetained=300->300 \| p95=6.91ms |
<!-- /bench-davis-vis.md -->

<!-- bench-davis-da.md -->
| Gate                               | Status | Detail                                          |
| :--------------------------------- | :----- | :---------------------------------------------- |
| 1. Node 500k fixed:4 + Slab Stream | PASS   | 382ms \| sum=5000000.0000 \| heapDelta=2.58 MiB |
| 2. Node Backpressure + 100x Abort  | PASS   | 37ms \| stalls=4 \| leaked=0                    |
<!-- /bench-davis-da.md -->

## 6. Test & Audit Matrix (Positive / Negative / Edge Cases)

### Kernel (`lmnop`)

<!-- unit-lmnop-op.md -->
| Runtime | Category                              | Verified Case                                                                                              |
| :------ | :------------------------------------ | :--------------------------------------------------------------------------------------------------------- |
| Node    | Positive                              | positive: op EventTarget state, diamond batching, Object.is memo, 1-arg bind & child lifetimes             |
| Node    | Negative / Guard, Edge / Race / Scale | negative/edge: op unkeyed scopes, abort:false, keyed race cancellation, timeouts & errors                  |
| Node    | Edge / Race / Scale                   | edge: seeded fuzz prototype-key safety and 200 concurrent lane storms                                      |
| Node    | Positive                              | positive: standalone op.state, op.bind (dynamic re-track + dispose), op.untrack & deleteProperty           |
| Node    | Negative / Guard, Edge / Race / Scale | negative/edge: self-trigger guard, batch error isolation, cycle breaker & bounded ssrMarkupCache           |
| Node    | Edge / Race / Scale                   | edge: dispose.mute(), debounce, and custom schedule                                                        |
| Node    | Negative / Guard                      | positive/negative: fail() codes, op/scheduler 6ms slice, op/stream health, lmn/template pool & hints.float |
| Node    | Positive                              | op/signal & op/scope direct subpath exports                                                                |
<!-- /unit-lmnop-op.md -->

<!-- unit-lmnop-ssr.md -->
| Runtime | Category                              | Verified Case                                                                                |
| :------ | :------------------------------------ | :------------------------------------------------------------------------------------------- |
| Node    | Negative / Guard                      | positive/negative: ssr source checks, SlotMap cloning, duplicate Node parity & async track() |
| Node    | Negative / Guard, Edge / Race / Scale | positive/negative: op.computed pull memoization, cycle guard & ssr.stream                    |
<!-- /unit-lmnop-ssr.md -->

<!-- unit-lmnop-lmn.md -->
| Runtime | Category | Verified Case |
| :------ | :------- | :------------ |
<!-- /unit-lmnop-lmn.md -->

<!-- unit-lmnop-runtime.md -->
| Runtime | Category            | Verified Case                                                                       |
| :------ | :------------------ | :---------------------------------------------------------------------------------- |
| CDP     | Negative / Guard    | negative: source validation & batch guards                                          |
| CDP     | Positive            | positive: symbol, attrs, TextNode reuse & event teardown                            |
| CDP     | Positive            | positive: markup cloning & SlotMaps                                                 |
| CDP     | Edge / Race / Scale | positive/edge: batch cloning, SVG/table namespaces & cache eviction                 |
| CDP     | Edge / Race / Scale | positive/edge: shimmer hydration & cross-realm iframe                               |
| CDP     | Edge / Race / Scale | positive/edge: lmn.list keyed reconciler (swap, LIS, replace & clear)               |
| CDP     | Positive            | positive: lmn.define() reparent-safe CE & lmn.announce() live regions               |
| CDP     | Negative / Guard    | negative: console.warn guards on invalid children & attrs                           |
| CDP     | Negative / Guard    | positive/negative: hints.features() snapshot & hints.supports() css/media/js probes |
| CDP     | Edge / Race / Scale | positive/edge: loop.frame() priority/budget, pressure(0..3), watch() & inspect()    |
| CDP     | Edge / Race / Scale | positive/edge: gesture() pan, 2-finger pinch/rotate, wheel, bounds & keyboard       |
<!-- /unit-lmnop-runtime.md -->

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
| Node    | Negative / Guard, Edge / Race / Scale | edge: hidden scheduleNext hibernation, aborted AsyncIterable return & pool queue elision      |
| Node    | Edge / Race / Scale                   | positive/edge: ar/solver 1D snap/collapse, T-junctions & non-shearing 4-way X-junctions       |
| Node    | Negative / Guard                      | ar/snapshot: encode/decode split trees & v1 snapshot guards                                   |
<!-- /unit-layar-ar.md -->

<!-- unit-layar-lay.md -->
| Runtime | Category            | Verified Case                                                                                               |
| :------ | :------------------ | :---------------------------------------------------------------------------------------------------------- |
| CDP     | Negative / Guard    | negative: empty sources, non-object source, empty refresh & kill guards                                     |
| CDP     | Edge / Race / Scale | positive: sync lifecycle, morph, kill, inspect, computed & CSS --lay-view                                   |
| CDP     | Edge / Race / Scale | positive/edge: flat-DOM split tiling, sash pointer/keyboard resize & collapse                               |
| CDP     | Edge / Race / Scale | edge: IntersectionObserver off-screen hibernation & animation pause                                         |
| CDP     | Edge / Race / Scale | edge: SSR host adoption & 1,000-pane scale mount & teardown                                                 |
| CDP     | Edge / Race / Scale | edge: fixed-size sash resize, ResizeObserver teardown, activeElement focus, hitTest miss & restore fallback |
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
| Node    | Negative / Guard, Edge / Race / Scale | edge/fuzz: seeded chunk-split invariance, join/expr validation guards & zero-leak quota gate                      |
| Node    | Edge / Race / Scale                   | positive/edge: da/{ring,align,decimate,topology} & vis/cursor sync + mobile thumb clearance                       |
| Node    | Negative / Guard, Edge / Race / Scale | positive/edge: topology multi-rank dummies, ports, TB direction, guards & hitGrid cell miss                       |
<!-- /unit-davis-da.md -->

<!-- unit-davis-vis.md -->
| Runtime | Category                              | Verified Case                                                                                       |
| :------ | :------------------------------------ | :-------------------------------------------------------------------------------------------------- |
| CDP     | Positive                              | positive: SVG chart suite, pointer/wheel/keyboard scrub & minimap                                   |
| CDP     | Positive                              | positive: Canvas chart suite, windowed pan/zoom, scrub & grid                                       |
| CDP     | Negative / Guard, Edge / Race / Scale | negative/edge: store growth/compaction, governor LRU/demotion, bad inputs & abort                   |
| CDP     | Positive                              | positive: multi-series vis.line 7-col scratch, bounds & theme repaint                               |
| CDP     | Negative / Guard                      | positive/negative: vis.geo(), underlay adoption, viewport/set/reset & vis.inspect()                 |
| CDP     | Edge / Race / Scale                   | positive/edge: H/M/L & N-line tooltips, formatX, 1 vs 2-finger touch, LIVE pill & tile underlay     |
| CDP     | Edge / Race / Scale                   | edge/leak: off-screen hibernation, geo 360-wrap pan/zoom, Canvas part scrub, self-LRU & 0-leak gate |
| CDP     | Edge / Race / Scale                   | positive/edge: vis/graph hybrid SVG/Canvas LOD, HitGrid & 5-rule event arbitration                  |
<!-- /unit-davis-vis.md -->
