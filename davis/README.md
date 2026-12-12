# davis (`da` + `vis`)

Streaming columnar DAG data engine (`lmnop/da`) and multi-tier SVG/Canvas visual governor (`lmnop/vis`), exported together from `lmnop/davis`.

## Subpath Exports

| Specifier     | Entry                  | Role                                                                                                                        |
| :------------ | :--------------------- | :-------------------------------------------------------------------------------------------------------------------------- |
| `lmnop/davis` | `./davis/src/davis.js` | Combined `da` + `vis` + `infer` + shared `FRAME_TAG` / `QUOTA_TAG` / `OPEN_TAG`                                             |
| `lmnop/da`    | `./davis/src/da.js`    | `plan.json` DAG execution, `fixed:0..18` decimal math, `Response.clone()`, `plan.all()`, `da.quota()`                       |
| `lmnop/vis`   | `./davis/src/vis.js`   | `<da-vis>` 8-mode renderer (`bins`, `pie`, `line`, `scatter`, `area`, `spans`, `candle`, `grid`), LRU & `8 ms` frame budget |

## Test & Stress Results

### Stress, Backpressure, Leak & Frame Budget (`tests/davis-bench.test.mjs`)

<!-- stress-davis.md -->
| Gate                                  | Status | Detail                                          |
| :------------------------------------ | :----- | :---------------------------------------------- |
| 1. CDP 60x16 Compaction Teardown Race | PASS   | 731ms \| compactions=876 \| leaked=0            |
| 2. CDP 14.04M -> 10M Global Cap       | PASS   | 1739ms \| peak=9,369,138/10M \| tiers=12/6      |
| 3. CDP 50x Churn Post-GC Leak Gate    | PASS   | 417ms \| listeners=+0 \| heapDelta=0.06 MiB     |
| 4. CDP Sliding Idle + Frame P95       | PASS   | 885ms \| idleRetained=300->300 \| p95=7.7ms     |
| 1. Node 500k fixed:4 + Slab Stream    | PASS   | 372ms \| sum=5000000.0000 \| heapDelta=5.53 MiB |
| 2. Node Backpressure + 100x Abort     | PASS   | 37ms \| stalls=4 \| leaked=0                    |
<!-- /stress-davis.md -->

See full type declarations in [`./src/davis.d.ts`](./src/davis.d.ts) and interactive demo in [`../examples/davis-vis.html`](../examples/davis-vis.html).
