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

## 2. Browser V8 Coverage (CDP)

<!-- unit-cover-cdp.md -->
| File                     |     Line % |   Branch % |    Funcs % | Uncovered Lines                                                |
| :----------------------- | ---------: | ---------: | ---------: | :------------------------------------------------------------- |
| `davis/src/vis-gov.js`   |     95.52% |     71.28% |     90.00% | 202-203 230-232 313 412-415 432-434                            |
| `davis/src/vis-part.js`  |     95.00% |     79.26% |    100.00% | 327-328 330-333 335-345 368                                    |
| `davis/src/vis-store.js` |     95.34% |     75.62% |    100.00% | 64 106-107 232-234 281-282 299 301-302 304-305 318-319 331-332 |
| `davis/src/vis-xy.js`    |    100.00% |     95.51% |    100.00% | —                                                              |
| `davis/src/vis.js`       |     98.94% |     76.02% |     86.00% | 257 702-705 847 867-868                                        |
| `layar/src/lay.js`       |    100.00% |     90.58% |    100.00% | —                                                              |
| `src/dom.js`             |     98.63% |     91.76% |    100.00% | 323 448 735-737 740-741                                        |
| **all cdp files**        | **97.74%** | **82.83%** | **94.41%** | —                                                              |
<!-- /unit-cover-cdp.md -->

## 3. Bundle Size Budgets

<!-- bench-size.md -->
| Entry                                |   Minified |  Gzip (L9) |   Brotli (Q11) |  Source Map |         Budget |
| :----------------------------------- | ---------: | ---------: | -------------: | ----------: | -------------: |
| `lmnop/dom` (`src/dom.js`)           | `11,137 B` |  `4,472 B` |  **`4,009 B`** |  `51,398 B` |   `<= 6,600 B` |
| `lmnop/op` (`src/op.js`)             |  `5,544 B` |  `2,456 B` |  **`2,257 B`** |  `33,266 B` |   `<= 5,700 B` |
| `lmnop` (`src/lmnop.js`)             | `24,548 B` |  `9,011 B` |  **`8,099 B`** | `114,740 B` |  `<= 16,350 B` |
| `lmnop/lay` (`layar/src/lay.js`)     |  `5,518 B` |  `2,551 B` |  **`2,294 B`** |  `24,753 B` |   `<= 7,800 B` |
| `lmnop/ar` (`layar/src/ar.js`)       |  `5,412 B` |  `2,519 B` |  **`2,276 B`** |  `25,631 B` |   `<= 6,900 B` |
| `lmnop/layar` (`layar/src/layar.js`) | `10,963 B` |  `4,689 B` |  **`4,247 B`** |  `50,302 B` |  `<= 13,200 B` |
| `lmnop/da` (`davis/src/da.js`)       | `25,945 B` |  `9,525 B` |  **`8,614 B`** | `119,303 B` |  `<= 54,000 B` |
| `lmnop/vis` (`davis/src/vis.js`)     | `39,784 B` | `14,242 B` | **`12,796 B`** | `160,133 B` |  `<= 66,000 B` |
| `lmnop/davis` (`davis/src/davis.js`) | `65,784 B` | `23,054 B` | **`20,579 B`** | `279,252 B` | `<= 114,000 B` |
<!-- /bench-size.md -->

## 4. Benchmarks & Leak Gates

### Kernel (`lmn` + `op`) — CDP

<!-- bench-lmnop-lmn.md -->
#### Core DOM & Race Storm

| Phase                                 |       Throughput |    Elapsed |  Nodes | Listeners |     Heap | Layouts |
| :------------------------------------ | ---------------: | ---------: | -----: | --------: | -------: | ------: |
| 0. Baseline (idle)                    |                — |          — |      7 |         0 | 0.53 MiB |       0 |
| 1. Burst prepend (25,000 rows)        |  `28,945 rows/s` | `863.7 ms` | 175008 |         0 | 1.16 MiB |       1 |
| 2. async do(el) stream (100,000 rows) | `697,837 rows/s` | `143.3 ms` |  35008 |         1 | 1.11 MiB |       2 |
| 3. State + do() click (10,000x10)     |  `657,462 upd/s` | `152.1 ms` |  20007 |     10001 | 6.57 MiB |       1 |
| 4. Async race storm (2,500 ops)       |   `45,620 ops/s` |  `54.8 ms` |      8 |         3 | 0.82 MiB |       2 |
| 5. Post-teardown + GC                 |                — |          — |      7 |         0 | 0.80 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`

#### Krausest DOM Benchmark

| Operation        |       lmnop |     Vanilla |   Ratio |
| :--------------- | ----------: | ----------: | ------: |
| `create1k`       |  `34.80 ms` |  `34.90 ms` | `1.00x` |
| `replace1k`      |  `24.90 ms` |  `24.40 ms` | `1.02x` |
| `partialUpdate`  |   `3.40 ms` |   `3.80 ms` | `0.89x` |
| `selectRow`      |   `4.10 ms` |   `2.30 ms` | `1.78x` |
| `swapRows`       |  `19.00 ms` |  `19.60 ms` | `0.97x` |
| `removeRow`      |  `18.20 ms` |  `18.40 ms` | `0.99x` |
| `append1k`       |  `30.70 ms` |  `30.80 ms` | `1.00x` |
| `clear`          |   `3.40 ms` |   `3.90 ms` | `0.87x` |
| `create10k`      | `233.30 ms` | `199.80 ms` | `1.17x` |
| `Geometric mean` |           — |           — | `1.05x` |

#### Keyed List & SSR Hydration

| Workload                         |            lmnop |    Vanilla |   Ratio | Detail                                |
| :------------------------------- | ---------------: | ---------: | ------: | :------------------------------------ |
| lmn.list: mount1k                |       `37.40 ms` | `35.90 ms` | `1.04x` | `1,000 keyed rows (DocumentFragment)` |
| lmn.list: swapEnds (1k)          |        `2.60 ms` |  `2.30 ms` | `1.13x` | `2-node outer swap fast-path`         |
| lmn.list: reverse1k              |       `26.30 ms` | `25.70 ms` | `1.02x` | `worst-case LIS reorder`              |
| lmn.list: shuffle1k (seeded)     |       `16.20 ms` | `18.10 ms` | `0.90x` | `LIS minimal insertBefore moves`      |
| lmn.list: filter20% (1k -> 200)  |       `10.60 ms` | `10.40 ms` | `1.02x` | `keyed node reuse verified`           |
| lmn.list: clear                  |       `12.10 ms` | `13.20 ms` | `0.92x` | `textContent fast-clear`              |
| ssr -> lmn hydrate (2,000 cards) | `73,801 cards/s` |          — |       — | <code>27.1 ms &#124; Nodes=+0</code>  |
<!-- /bench-lmnop-lmn.md -->

### Stage (`lay` + `ar`) — CDP

<!-- bench-layar-lay.md -->
| Phase                        |       Throughput |   Elapsed | Nodes | Listeners | HeapUsed | Layouts |
| :--------------------------- | ---------------: | --------: | ----: | --------: | -------: | ------: |
| 0. Baseline (idle)           |                — |         — |     6 |         0 | 0.57 MiB |       0 |
| 1. Mount stage (1,000 panes) | `17,544 panes/s` | `57.0 ms` |  3008 |      3002 | 3.79 MiB |       1 |
| 2. Scope fan-out (1,000x10)  |  `295,858 upd/s` | `33.8 ms` | 13008 |      3002 | 5.29 MiB |       1 |
| 3. View morph (1,000 -> 500) | `99,010 panes/s` | `10.1 ms` | 13009 |      3002 | 7.03 MiB |       1 |
| 4. ar race storm (500 ops)   |   `35,211 ops/s` | `14.2 ms` | 13012 |      4513 | 7.04 MiB |       2 |
| 5. Post-teardown + GC        |                — |         — |     6 |         0 | 0.81 MiB |       0 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`
<!-- /bench-layar-lay.md -->

### Node Microbenchmarks (`op`, `ssr`, `ar`)

<!-- bench-lmnop-op.md -->
| Workload                                         |        Throughput |   Elapsed | Detail                        |
| :----------------------------------------------- | ----------------: | --------: | :---------------------------- |
| 1. Wide fan-out (1->1000 x 50)                   | `3,047,693 upd/s` | `16.4 ms` | `sink=1275000`                |
| 2. Diamond coalescing (4->1 x 2000)              | `377,063 ticks/s` |  `5.3 ms` | `evals=2000/2000, last=20000` |
| 3. Dynamic branch switch (5000 ticks)            | `795,226 ticks/s` |  `6.3 ms` | `last=5000`                   |
| 4. Scope create/bind/abort (5000)                |   `152,542 ops/s` | `32.8 ms` | `heapDelta=-0.22 MiB`         |
| 5. Keyed race storm (5000 ops, 4 lanes)          |   `146,892 ops/s` | `34.0 ms` | `stale=0`                     |
| 6. Derived memo skip (1000 x 100)                | `3,657,932 chk/s` | `27.3 ms` | `applies=199/199`             |
| 7. Standalone state/bind/dispose (10000)         |   `885,976 ops/s` | `11.3 ms` | `heapDelta=-9.90 MiB`         |
| 8. op.computed deep chain (100-deep x 1000)      |  `45,428 ticks/s` | `22.0 ms` | `last=1100`                   |
| 9. op.computed diamond cutoff (4->1->100 x 1000) |  `54,762 ticks/s` | `18.3 ms` | `applies=4000`                |
<!-- /bench-lmnop-op.md -->

<!-- bench-lmnop-ssr.md -->
| Workload                                     |          Throughput |   Elapsed |    Ratio | Detail                      |
| :------------------------------------------- | ------------------: | --------: | -------: | :-------------------------- |
| 1. Template table render (1000 rows x 10)    |    `788,571 rows/s` | `12.7 ms` | `11.04x` | `bytes=135,703`             |
| 2. Clean text tree (10,000 nodes)            | `1,337,335 nodes/s` |  `7.5 ms` | `12.50x` | `bytes=648,899`             |
| 3. XSS-escaped tree (10,000 nodes)           |   `840,891 nodes/s` | `11.9 ms` |  `0.98x` | `bytes=1,238,899`           |
| 4. Async op + ssr track() (2,000 reqs)       |     `214,515 req/s` |  `9.3 ms` | `26.77x` | `bytes=105`                 |
| 5. ssr.stream() progressive TTFB (1000 rows) |    `776,344 rows/s` |  `1.3 ms` |        — | `ttfb=0.18ms, bytes=67,810` |
<!-- /bench-lmnop-ssr.md -->

<!-- bench-layar-ar.md -->
| Workload                                     |         Throughput |   Elapsed | Check                |
| :------------------------------------------- | -----------------: | --------: | :------------------- |
| 1. Cold hydrate + commit (1,000 panes)       |   `29,779 panes/s` | `33.6 ms` | `last=999`           |
| 2. Pool-shaped refresh (500 panes, limit=16) |   `28,629 beats/s` | `17.5 ms` | `peakInflight=16/16` |
| 3. AsyncIterable stream (2,500 chunks)       | `323,217 chunks/s` |  `7.7 ms` | `final=2500`         |
| 4. ar.url parse & coerce (2,000 cycles)      |     `42,427 ops/s` | `47.1 ms` | `limit=50`           |
<!-- /bench-layar-ar.md -->

### Davis (`da` + `vis`) — Stress & Leak Gates

<!-- bench-davis-vis.md -->
| Gate                                  | Status | Detail                                      |
| :------------------------------------ | :----- | :------------------------------------------ |
| 1. CDP 60x16 Compaction Teardown Race | PASS   | 731ms \| compactions=876 \| leaked=0        |
| 2. CDP 14.04M -> 10M Global Cap       | PASS   | 1739ms \| peak=9,369,138/10M \| tiers=12/6  |
| 3. CDP 50x Churn Post-GC Leak Gate    | PASS   | 417ms \| listeners=+0 \| heapDelta=0.06 MiB |
| 4. CDP Sliding Idle + Frame P95       | PASS   | 885ms \| idleRetained=300->300 \| p95=7.7ms |
<!-- /bench-davis-vis.md -->

<!-- bench-davis-da.md -->
| Gate                               | Status | Detail                                          |
| :--------------------------------- | :----- | :---------------------------------------------- |
| 1. Node 500k fixed:4 + Slab Stream | PASS   | 372ms \| sum=5000000.0000 \| heapDelta=5.53 MiB |
| 2. Node Backpressure + 100x Abort  | PASS   | 37ms \| stalls=4 \| leaked=0                    |
<!-- /bench-davis-da.md -->

## 5. Test & Audit Matrix (Positive / Negative / Edge Cases)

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
| Runtime | Category                              | Verified Case                                                                        |
| :------ | :------------------------------------ | :----------------------------------------------------------------------------------- |
| Node    | Negative / Guard                      | negative/positive: validation, pre-abort, plain/null-proto commits, **proto** guard  |
| Node    | Negative / Guard, Edge / Race / Scale | edge/negative: self-write retention, multi-relay refresh, throwing reducer isolation |
| Node    | Negative / Guard, Edge / Race / Scale | edge: unabortable timeout, trailing debounce, tracked preemption                     |
| Node    | Negative / Guard, Edge / Race / Scale | edge: ar.limit(max) FIFO pool & aborted queued beat elision                          |
| Node    | Negative / Guard, Edge / Race / Scale | negative/edge: onError retry-after, false circuit-breaker, throwing handler recovery |
| Node    | Edge / Race / Scale                   | edge: dynamic heartbeat, backoff, visibilitychange pause & catch-up                  |
| Node    | Edge / Race / Scale                   | positive/edge: immediate:false lazy subscription & AsyncIterable cleanup             |
| Node    | Edge / Race / Scale                   | positive/edge: ar.url coercion, path-param elision, popstate reset, push mode        |
<!-- /unit-layar-ar.md -->

<!-- unit-layar-lay.md -->
| Runtime | Category            | Verified Case                                                  |
| :------ | :------------------ | :------------------------------------------------------------- |
| CDP     | Negative / Guard    | negative: empty sources, data: URL blocked, empty views        |
| CDP     | Edge / Race / Scale | edge: pre-boot view supersession race (0 zombies)              |
| CDP     | Edge / Race / Scale | positive: lifecycle, SSR adopt, SVG gradients, swap, CSS morph |
| CDP     | Edge / Race / Scale | edge: 1,000-pane scale mount & teardown                        |
| CDP     | Edge / Race / Scale | edge: fetch 503 retry, resolve(), 130-URL eviction             |
<!-- /unit-layar-lay.md -->

### Data & Visualization (`davis`)

<!-- unit-davis-da.md -->
| Runtime | Category                              | Verified Case                                                                                 |
| :------ | :------------------------------------ | :-------------------------------------------------------------------------------------------- |
| Node    | Negative / Guard, Edge / Race / Scale | negative: validate() catches syntax, schema, cycle, missing refs & dead hints                 |
| Node    | Positive                              | positive: dtypes, fixed:0..18 math, casts, conditionals, comparisons & expressions            |
| Node    | Positive                              | positive: plan.all() + Response.clone(), via, fillNull, window, groupBy, sortBy, mux & concat |
| Node    | Negative / Guard, Edge / Race / Scale | positive/negative: diamond multicast, grid/cols pack, da.frame, errors & quota                |
| Node    | Negative / Guard, Edge / Race / Scale | negative/edge: unsafe keys, invalid expr, .with(), limit abort, multicast & sortBy caps       |
| Node    | Negative / Guard, Edge / Race / Scale | edge: active RS abort, batchRows flushes, multicast HWM backpressure, quota stall             |
<!-- /unit-davis-da.md -->

<!-- unit-davis-vis.md -->
| Runtime | Category                              | Verified Case                                                                     |
| :------ | :------------------------------------ | :-------------------------------------------------------------------------------- |
| CDP     | Positive                              | positive: SVG chart suite, pointer/wheel/keyboard scrub & minimap                 |
| CDP     | Positive                              | positive: Canvas chart suite, windowed pan/zoom, scrub & grid                     |
| CDP     | Negative / Guard, Edge / Race / Scale | negative/edge: store growth/compaction, governor LRU/demotion, bad inputs & abort |
<!-- /unit-davis-vis.md -->
