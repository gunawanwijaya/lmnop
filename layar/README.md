# layar (`lay` + `ar`)

Declarative multi-view spatial screen stage (`lmnop/lay`) and zero-DOM reactive async state relay (`lmnop/ar`), exported together from `lmnop/layar`.

## Subpath Exports

| Specifier     | Entry                  | Role                                                                                                |
| :------------ | :--------------------- | :-------------------------------------------------------------------------------------------------- |
| `lmnop/layar` | `./layar/src/layar.js` | Combined stage (`lay`) + async relay (`ar`)                                                         |
| `lmnop/lay`   | `./layar/src/lay.js`   | `<lay-ar>` stage, `LaySpec` merging, CSS `--lay-view`, `swap()`, `refresh()`, `destroy()`           |
| `lmnop/ar`    | `./layar/src/ar.js`    | Zero-DOM polling, `AsyncIterable` streaming, `backoff`/`jitter`/`onError`, `ar.limit()`, `ar.url()` |

## Test & Benchmark Results

### Node Relay Benchmarks (`bench-layar-ar.md`)

<!-- bench-layar-ar.md -->
| Workload                                     |       Throughput | Elapsed | Check              |
| :------------------------------------------- | ---------------: | ------: | :----------------- |
| 1. Cold hydrate + commit (1,000 panes)       |   29,779 panes/s | 33.6 ms | last=999           |
| 2. Pool-shaped refresh (500 panes, limit=16) |   28,629 beats/s | 17.5 ms | peakInflight=16/16 |
| 3. AsyncIterable stream (2,500 chunks)       | 323,217 chunks/s |  7.7 ms | final=2500         |
| 4. ar.url parse & coerce (2,000 cycles)      |     42,427 ops/s | 47.1 ms | limit=50           |
<!-- /bench-layar-ar.md -->

### Chromium CDP Stage Benchmarks (`bench-layar-lay.md`)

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

See full type contracts in [`layar/src/layar.d.ts`](./src/layar.d.ts) and kernel docs in [`../README.md`](../README.md).
