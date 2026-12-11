// @ts-check
import { beginFragment, renderMarkdownTable, writeFragment } from "../scripts/sync-readme.mjs";
import { withChromiumBrowser } from "./_cdp.mjs";

const PAGE = '<!doctype html><html><body><table><tbody id="tbody"></tbody></table></body></html>';

beginFragment("bench-krausest.md");

await withChromiumBrowser({ "/__krausest.html": PAGE }, async ({ openTab }) => {
  const tab = await openTab("/__krausest.html", { coverage: false });

  /** @param {"vanilla" | "lmnop"} mode */
  const runMode = (mode) =>
    /** @type {Promise<Record<string, number>>} */ (
      tab.callModule("/tests/browser-lmnop-krausest.bench.mjs", "runSuite", mode)
    );

  // Warmup JIT & DOM layout
  await runMode("vanilla");
  await runMode("lmnop");

  const keys = [
    "create1k",
    "replace1k",
    "partialUpdate",
    "selectRow",
    "swapRows",
    "removeRow",
    "append1k",
    "clear",
    "create10k",
  ];
  /** @type {Record<string, number[]>} */
  const vRuns = Object.fromEntries(keys.map((k) => [k, /** @type {number[]} */ ([])]));
  /** @type {Record<string, number[]>} */
  const lRuns = Object.fromEntries(keys.map((k) => [k, /** @type {number[]} */ ([])]));

  for (let r = 0; r < 3; r += 1) {
    const v = await runMode("vanilla");
    const l = await runMode("lmnop");
    for (const k of keys) {
      vRuns[k].push(v[k]);
      lRuns[k].push(l[k]);
    }
  }
  await tab.closeTab();

  /** @param {number[]} arr */
  const median = (arr) => [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)] ?? 0;
  let ratioProd = 1;
  const rows = keys.map((k) => {
    const vMs = median(vRuns[k]);
    const lMs = median(lRuns[k]);
    const ratio = lMs / Math.max(vMs, 0.1);
    ratioProd *= ratio;
    return {
      Operation: `\`${k}\``,
      "lmnop (ms)": `\`${lMs.toFixed(2)}\``,
      "vanillajs (ms)": `\`${vMs.toFixed(2)}\``,
      "Ratio (lmnop/vanilla)": `\`${ratio.toFixed(2)}x\``,
    };
  });

  const geoMean = ratioProd ** (1 / keys.length);
  console.table(rows);
  console.log(`[krausest] Geometric mean slowdown vs vanillajs: ${geoMean.toFixed(2)}x`);

  writeFragment(
    "bench-krausest.md",
    renderMarkdownTable(
      ["Operation", "lmnop (ms)", "vanillajs (ms)", "Ratio (lmnop/vanilla)"],
      [
        ...rows,
        {
          Operation: "**Geometric mean**",
          "lmnop (ms)": "—",
          "vanillajs (ms)": "—",
          "Ratio (lmnop/vanilla)": `**\`${geoMean.toFixed(2)}x\`**`,
        },
      ],
      ["left", "right", "right", "right"],
    ),
  );
});
