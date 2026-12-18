# Quality, Coverage & Audit Report

Single-file quality ledger for `lmnop` (`src/`, `layar/`, `davis/`), auto-synced via `npm run sync` and verified by `npm run check`.

## 1. Quality Gates

| Gate                  | Command                 | Enforcement                                                                                            |
| :-------------------- | :---------------------- | :----------------------------------------------------------------------------------------------------- |
| Lint & Format         | `npm run lint`          | Biome zero-warning check across workspace + LF-only line endings (`X05`)                               |
| Typecheck             | `npm run typecheck`     | 3-config `tsc` (`tsconfig.json`, `tsconfig.headless.json`, `tsconfig.js.json` + 1:1 `.d.ts` contracts) |
| Node V8 Coverage      | `npm run test:cov`      | **`100%` lines, `100%` functions, `>= 95%` branches** across all `12` Node modules (`X04`)             |
| Browser CDP Coverage  | `tests/*-unit.test.mjs` | **`100%` lines, `100%` functions, `>= 93%` aggregate branches** (`>= 90%..97%` per-file gates, `X04`)  |
| Bundle Size Budgets   | `npm run size`          | Brotli Q11 ceilings + external `.map` + `SHA256SUMS.txt` + multi-runtime smoke verify (`X03`)          |
| Workflow SHA Pinning  | `npm run actions:check` | All external GitHub Actions pinned to 40-char commit SHAs matching latest stable SemVer (`X06`)        |
| Repo & Doc Invariants | `npm run verify`        | Zero-dep two-layer DAG (`X01`/`X02`), cache isolation (`X07`), and 30-marker living docs (`X08`)       |

## 2. Node V8 Coverage

<!-- unit-cover-node.md -->
| File               |      Line % |   Branch % |     Funcs % | Uncovered Lines |
| :----------------- | ----------: | ---------: | ----------: | :-------------- |
| `shared.js`        |     100.00% |    100.00% |     100.00% | —               |
| `col.js`           |     100.00% |     97.44% |     100.00% | —               |
| `da.js`            |     100.00% |     97.67% |     100.00% | —               |
| `expr.js`          |     100.00% |     95.59% |     100.00% | —               |
| `ops.js`           |     100.00% |     95.38% |     100.00% | —               |
| `topology.js`      |     100.00% |     97.91% |     100.00% | —               |
| `ar.js`            |     100.00% |     96.69% |     100.00% | —               |
| `ssr.js`           |     100.00% |     96.75% |     100.00% | —               |
| `shared.js`        |     100.00% |    100.00% |     100.00% | —               |
| `op.js`            |     100.00% |    100.00% |     100.00% | —               |
| `scope.js`         |     100.00% |    100.00% |     100.00% | —               |
| `signal.js`        |     100.00% |     96.97% |     100.00% | —               |
| **all node files** | **100.00%** | **96.78%** | **100.00%** | —               |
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
| `src/davis/vis/gov.js`    |     100.00% |     95.00% |     100.00% | —               |
| `src/davis/vis/graph.js`  |     100.00% |     95.09% |     100.00% | —               |
| `src/davis/vis/line.js`   |     100.00% |     96.55% |     100.00% | —               |
| `src/davis/vis/part.js`   |     100.00% |     97.18% |     100.00% | —               |
| `src/davis/vis/spark.js`  |     100.00% |    100.00% |     100.00% | —               |
| `src/davis/vis/store.js`  |     100.00% |     95.40% |     100.00% | —               |
| `src/davis/vis/vis.js`    |     100.00% |     98.95% |     100.00% | —               |
| `src/davis/vis/xy.js`     |     100.00% |     93.87% |     100.00% | —               |
| `src/layar/lay/lay.js`    |     100.00% |    100.00% |     100.00% | —               |
| `src/layar/lay/pane.js`   |     100.00% |    100.00% |     100.00% | —               |
| `src/layar/lay/split.js`  |     100.00% |     93.33% |     100.00% | —               |
| `src/layar/lay/stage.js`  |     100.00% |     96.67% |     100.00% | —               |
| `src/lmn/dom.js`          |     100.00% |     94.80% |     100.00% | —               |
| `src/lmn/gesture.js`      |     100.00% |     96.59% |     100.00% | —               |
| `src/lmn/hints.js`        |     100.00% |     96.00% |     100.00% | —               |
| `src/lmn/lmn.js`          |     100.00% |    100.00% |     100.00% | —               |
| `src/op/scheduler.js`     |     100.00% |     96.84% |     100.00% | —               |
| **all cdp files**         | **100.00%** | **96.11%** | **100.00%** | —               |
<!-- /unit-cover-cdp.md -->

## 4. Bundle Size Budgets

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
| `lmnop/davis` (`src/davis/davis.js`)         | `101,906 B` | `34,925 B` | **`30,823 B`** | `437,100 B` | `<= 36,000 B` |
| `lmnop/davis/da` (`src/davis/da/da.js`)      |  `38,443 B` | `13,181 B` | **`11,878 B`** | `175,021 B` | `<= 14,000 B` |
| `lmnop/davis/vis` (`src/davis/vis/vis.js`)   |  `64,943 B` | `22,935 B` | **`20,183 B`** | `273,400 B` | `<= 24,000 B` |
| `layar.css` (`src/layar/layar.css`)          |   `7,224 B` |  `1,930 B` |  **`1,702 B`** |  `17,219 B` |  `<= 2,500 B` |
| `davis.css` (`src/davis/davis.css`)          |   `2,681 B` |  `1,090 B` |    **`921 B`** |   `5,731 B` |  `<= 1,400 B` |
<!-- /bench-size.md -->

## 5. Benchmarks & Leak Gates

### Kernel (`lmn` + `op`) — CDP

<!-- bench-lmnop-lmn.md -->
#### Core DOM & Race Storm

| Phase                                 |       Throughput |      Elapsed |  Nodes | Listeners |     Heap | Layouts |
| :------------------------------------ | ---------------: | -----------: | -----: | --------: | -------: | ------: |
| 0. Baseline (idle)                    |                — |            — |      7 |         0 | 0.53 MiB |       0 |
| 1. Burst prepend (25,000 rows)        |  `11,232 rows/s` | `2225.85 ms` | 175008 |         0 | 1.09 MiB |       1 |
| 2. async do(el) stream (100,000 rows) | `338,409 rows/s` |  `295.50 ms` |  35008 |         1 | 1.11 MiB |       2 |
| 3. State + do() click (10,000x10)     |  `359,273 upd/s` |  `278.34 ms` |  20007 |     10001 | 7.02 MiB |       1 |
| 4. Async race storm (2,500 ops)       |   `23,336 ops/s` |  `107.13 ms` |      8 |         3 | 0.97 MiB |       2 |
| 5. Post-teardown + GC                 |                — |            — |      7 |         0 | 0.95 MiB |       1 |

Post-GC verdict: `StaleRaceCommits=0 | Nodes=+0 | JSEventListeners=+0`

#### Krausest DOM Benchmark

| Operation        |       lmnop |     Vanilla |   Ratio |
| :--------------- | ----------: | ----------: | ------: |
| `create1k`       |  `28.37 ms` |  `27.63 ms` | `1.03x` |
| `replace1k`      |  `32.00 ms` |  `28.58 ms` | `1.12x` |
| `partialUpdate`  |   `3.47 ms` |   `3.06 ms` | `1.14x` |
| `selectRow`      |   `0.13 ms` |   `0.05 ms` | `1.00x` |
| `swapRows`       |   `1.93 ms` |   `2.19 ms` | `0.88x` |
| `removeRow`      |   `1.54 ms` |   `1.81 ms` | `0.85x` |
| `append1k`       |  `30.28 ms` |  `27.61 ms` | `1.10x` |
| `clear`          |   `4.95 ms` |   `4.95 ms` | `1.00x` |
| `create10k`      | `385.35 ms` | `291.22 ms` | `1.32x` |
| `Geometric mean` |           — |           — | `1.04x` |

#### Keyed List & SSR Hydration

| Workload                         |            lmnop |    Vanilla |   Ratio | Detail                                |
| :------------------------------- | ---------------: | ---------: | ------: | :------------------------------------ |
| lmn.list: mount1k                |       `23.01 ms` | `27.38 ms` | `0.84x` | `1,000 keyed rows (DocumentFragment)` |
| lmn.list: swapEnds (1k)          |        `1.06 ms` |  `0.91 ms` | `1.17x` | `2-node outer swap fast-path`         |
| lmn.list: reverse1k              |       `23.80 ms` | `27.00 ms` | `0.88x` | `worst-case LIS reorder`              |
| lmn.list: shuffle1k (seeded)     |       `20.50 ms` | `26.45 ms` | `0.77x` | `LIS minimal insertBefore moves`      |
| lmn.list: filter20% (1k -> 200)  |        `6.53 ms` |  `6.56 ms` | `0.99x` | `keyed node reuse verified`           |
| lmn.list: clear                  |        `0.50 ms` |  `0.52 ms` | `0.97x` | `textContent fast-clear`              |
| ssr -> lmn hydrate (2,000 cards) | `45,234 cards/s` |          — |       — | <code>44.22 ms &#124; Nodes=+0</code> |
<!-- /bench-lmnop-lmn.md -->

### Stage (`lay` + `ar`) — CDP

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

### Node Microbenchmarks (`op`, `ssr`, `ar`)

<!-- bench-lmnop-op.md -->
| Workload                                         |        Throughput |     Elapsed | Detail                        |
| :----------------------------------------------- | ----------------: | ----------: | :---------------------------- |
| 1. Wide fan-out (1->1000 x 50)                   |   `427,480 upd/s` | `116.96 ms` | `sink=1275000`                |
| 2. Diamond coalescing (4->1 x 2000)              |  `42,528 ticks/s` |  `47.03 ms` | `evals=2000/2000, last=20000` |
| 3. Dynamic branch switch (5000 ticks)            |  `81,628 ticks/s` |  `61.25 ms` | `last=5000`                   |
| 4. Scope create/bind/abort (5000)                |    `14,104 ops/s` | `354.50 ms` | `heapDelta=-1.97 MiB`         |
| 5. Keyed race storm (5000 ops, 4 lanes)          |    `85,230 ops/s` |  `58.66 ms` | `stale=0`                     |
| 6. Derived memo skip (1000 x 100)                | `1,547,359 chk/s` |  `64.63 ms` | `applies=199/199`             |
| 7. Standalone state/bind/dispose (10000)         |   `819,183 ops/s` |  `12.21 ms` | `heapDelta=4.85 MiB`          |
| 8. op.computed deep chain (100-deep x 1000)      |  `15,678 ticks/s` |  `63.78 ms` | `last=1100`                   |
| 9. op.computed diamond cutoff (4->1->100 x 1000) |  `19,570 ticks/s` |  `51.10 ms` | `applies=4000`                |
<!-- /bench-lmnop-op.md -->

<!-- bench-lmnop-ssr.md -->
| Workload                                     |        Throughput |    Elapsed | Detail                      |
| :------------------------------------------- | ----------------: | ---------: | :-------------------------- |
| 1. Template table render (1000 rows x 10)    |  `473,447 rows/s` | `21.12 ms` | `bytes=135,703`             |
| 2. Clean text tree (10,000 nodes)            | `648,372 nodes/s` | `15.42 ms` | `bytes=648,899`             |
| 3. XSS-escaped tree (10,000 nodes)           | `211,803 nodes/s` | `47.21 ms` | `bytes=1,238,899`           |
| 4. Async op + ssr track() (2,000 reqs)       |    `53,502 req/s` | `37.38 ms` | `bytes=105`                 |
| 5. ssr.stream() progressive TTFB (1000 rows) |  `238,122 rows/s` |  `4.20 ms` | `ttfb=0.02ms, bytes=67,810` |
<!-- /bench-lmnop-ssr.md -->

<!-- bench-layar-ar.md -->
| Workload                                       |         Throughput |     Elapsed | Detail               |
| :--------------------------------------------- | -----------------: | ----------: | :------------------- |
| 1. Cold hydrate + commit (1,000 panes)         |    `3,832 panes/s` | `260.99 ms` | `last=999`           |
| 2. Pool-shaped refresh (500 panes, limit=16)   |   `10,317 beats/s` |  `48.46 ms` | `peakInflight=16/16` |
| 3. AsyncIterable stream (2,500 chunks)         | `281,507 chunks/s` |   `8.88 ms` | `final=2500`         |
| 4. url extension parse & coerce (2,000 cycles) |     `24,587 ops/s` |  `81.34 ms` | `limit=50`           |
<!-- /bench-layar-ar.md -->

### Davis (`da` + `vis`) — Stress & Leak Gates

<!-- bench-davis-vis.md -->
| Gate                                  | Status | Detail                                        |
| :------------------------------------ | :----- | :-------------------------------------------- |
| 1. CDP 60x16 Compaction Teardown Race | PASS   | 2538ms \| compactions=876 \| leaked=0         |
| 2. CDP 14.04M -> 10M Global Cap       | PASS   | 5089ms \| peak=9,369,138/10M \| tiers=12/6    |
| 3. CDP 50x Churn Post-GC Leak Gate    | PASS   | 928ms \| listeners=+0 \| heapDelta=0.12 MiB   |
| 4. CDP Sliding Idle + Frame P95       | PASS   | 1153ms \| idleRetained=300->300 \| p95=4.34ms |
<!-- /bench-davis-vis.md -->

<!-- bench-davis-da.md -->
| Gate                               | Status | Detail                                          |
| :--------------------------------- | :----- | :---------------------------------------------- |
| 1. Node 500k fixed:4 + Slab Stream | PASS   | 816ms \| sum=5000000.0000 \| heapDelta=3.32 MiB |
| 2. Node Backpressure + 100x Abort  | PASS   | 62ms \| stalls=4 \| leaked=0                    |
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
