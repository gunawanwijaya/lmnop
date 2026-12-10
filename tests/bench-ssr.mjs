// @ts-check
import { performance } from "node:perf_hooks";
import { beginFragment, renderMarkdownTable, writeFragment } from "../scripts/sync-readme.mjs";
import { op } from "../src/op.js";
import { ssr } from "../src/ssr.js";

/**
 * @typedef {{
 *   Workload: string,
 *   Throughput: string,
 *   Elapsed: string,
 *   Check: string,
 * }} SsrBenchRow
 */

/**
 * @param {number} rowCount
 * @param {number} rounds
 * @returns {SsrBenchRow}
 */
function benchCatalogTable(rowCount, rounds) {
  ssr.tpl(
    "bench-row",
    '<template><tr class="row"><td data-lmn="id"></td><td data-lmn="name"></td><td data-lmn="price"></td></tr></template>',
  );

  let htmlLen = 0;
  const t0 = performance.now();
  for (let r = 0; r < rounds; r += 1) {
    const rows = new Array(rowCount);
    for (let i = 0; i < rowCount; i += 1) {
      rows[i] = ssr("#bench-row", {
        "data-idx": i,
        do(_el, { id, name, price }) {
          ssr(id, null, i + 1);
          ssr(name, null, `Kopi Susu #${i}`);
          ssr(price, null, "Rp 18.000");
        },
      });
    }
    htmlLen = String(ssr("table", null, [ssr("tbody", null, rows)])).length;
  }
  const elapsedMs = performance.now() - t0;
  const totalRows = rowCount * rounds;
  ssr.tpl("bench-row", null);

  return {
    Workload: `1. Template table render (${rowCount} rows x ${rounds})`,
    Throughput: `${Math.round((totalRows / elapsedMs) * 1000).toLocaleString()} rows/s`,
    Elapsed: `${elapsedMs.toFixed(1)} ms`,
    Check: `bytes=${htmlLen.toLocaleString()}`,
  };
}

/**
 * @param {number} nodeCount
 * @param {boolean} dirty
 * @returns {SsrBenchRow}
 */
function benchSerialization(nodeCount, dirty) {
  const sample = dirty
    ? 'Es Kopi <script>alert("xss")</script> & "Gula Aren"'
    : "Es Kopi Susu Gula Aren 250ml";

  const t0 = performance.now();
  const items = new Array(nodeCount);
  for (let i = 0; i < nodeCount; i += 1) {
    items[i] = ssr("li", { class: "item", "data-id": i }, sample);
  }
  const html = String(ssr("ul", null, items));
  const elapsedMs = performance.now() - t0;

  return {
    Workload: dirty
      ? `3. XSS-escaped tree (${nodeCount.toLocaleString()} nodes)`
      : `2. Clean text tree (${nodeCount.toLocaleString()} nodes)`,
    Throughput: `${Math.round((nodeCount / elapsedMs) * 1000).toLocaleString()} nodes/s`,
    Elapsed: `${elapsedMs.toFixed(1)} ms`,
    Check: `bytes=${html.length.toLocaleString()}`,
  };
}

/**
 * @param {number} requests
 * @returns {Promise<SsrBenchRow>}
 */
async function benchAsyncOpHydration(requests) {
  ssr.tpl(
    "bench-card",
    '<template><article><h3 data-lmn="title"></h3><span data-lmn="price"></span></article></template>',
  );

  let lastLen = 0;
  const t0 = performance.now();
  for (let i = 0; i < requests; i += 1) {
    let page;
    await op({ key: "bench-ssr-req" }, ({ track }) => {
      page = ssr("#bench-card", {
        id: `c-${i}`,
        do(_el, { title, price }) {
          track(
            Promise.resolve().then(() => {
              ssr(title, null, `Item ${i}`);
              ssr(price, null, "Rp 20.000");
            }),
          );
        },
      });
    });
    lastLen = String(page).length;
  }
  const elapsedMs = performance.now() - t0;
  ssr.tpl("bench-card", null);

  return {
    Workload: `4. Async op + ssr track() (${requests.toLocaleString()} reqs)`,
    Throughput: `${Math.round((requests / elapsedMs) * 1000).toLocaleString()} req/s`,
    Elapsed: `${elapsedMs.toFixed(1)} ms`,
    Check: `bytes=${lastLen}`,
  };
}

async function main() {
  beginFragment("bench-ssr.md");

  const rows = [
    benchCatalogTable(1_000, 10),
    benchSerialization(10_000, false),
    benchSerialization(10_000, true),
    await benchAsyncOpHydration(2_000),
  ];

  console.table(rows);

  writeFragment(
    "bench-ssr.md",
    renderMarkdownTable(
      ["Workload", "Throughput", "Elapsed", "Check"],
      rows.map((r) => ({
        Workload: r.Workload,
        Throughput: `\`${r.Throughput}\``,
        Elapsed: `\`${r.Elapsed}\``,
        Check: `\`${r.Check}\``,
      })),
      ["left", "right", "right", "left"],
    ),
  );
}

await main();
