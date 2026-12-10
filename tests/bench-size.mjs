// @ts-check

import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { build } from "esbuild";
import {
  beginFragment,
  CACHE_ROOT,
  renderMarkdownTable,
  writeFragment,
} from "../scripts/sync-readme.mjs";

const MAX_BROTLI_BYTES = 5120;
const bundleDir = resolve(CACHE_ROOT, "bundle");
mkdirSync(bundleDir, { recursive: true });

beginFragment("bench-size.md");

const ENTRIES = [
  { name: "lmn", label: "`lmnop/lmn` (`src/lmn.js`)", entry: "src/lmn.js", budget: 2100 },
  { name: "op", label: "`lmnop/op` (`src/op.js`)", entry: "src/op.js", budget: 1500 },
  { name: "ssr", label: "`lmnop/ssr` (`src/ssr.js`)", entry: "src/ssr.js", budget: 2200 },
  {
    name: "index",
    label: "`lmnop` (`src/index.js`)",
    entry: "src/index.js",
    budget: MAX_BROTLI_BYTES,
  },
];

/** @type {Array<Record<string, string>>} */
const mdRows = [];

for (const item of ENTRIES) {
  const outfile = resolve(bundleDir, `${item.name}.min.js`);
  await build({
    entryPoints: [item.entry],
    outfile,
    bundle: true,
    minify: true,
    sourcemap: "external",
    format: "esm",
    target: "esnext",
  });

  const jsBuf = readFileSync(outfile);
  const mapBuf = readFileSync(`${outfile}.map`);
  const rawBytes = jsBuf.byteLength;
  const gzipBytes = gzipSync(jsBuf, { level: 9 }).byteLength;
  const brotliBytes = brotliCompressSync(jsBuf, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).byteLength;

  console.log(
    `[size:${item.name}] minified=${rawBytes} B | gzip=${gzipBytes} B | brotli=${brotliBytes} B | map=${mapBuf.byteLength} B (budget <= ${item.budget} B)`,
  );

  if (brotliBytes > item.budget) {
    throw new Error(
      `[X03] ${item.name} brotli size ${brotliBytes} B exceeds budget ${item.budget} B`,
    );
  }

  mdRows.push({
    Entry: item.label,
    Minified: `\`${rawBytes.toLocaleString()} B\``,
    "Gzip (L9)": `\`${gzipBytes.toLocaleString()} B\``,
    "Brotli (Q11)": `**\`${brotliBytes.toLocaleString()} B\`**`,
    "Source Map": `\`${mapBuf.byteLength.toLocaleString()} B\``,
    Budget: `\`<= ${item.budget.toLocaleString()} B\``,
  });
}

writeFragment(
  "bench-size.md",
  renderMarkdownTable(
    ["Entry", "Minified", "Gzip (L9)", "Brotli (Q11)", "Source Map", "Budget"],
    mdRows,
    ["left", "right", "right", "right", "right", "right"],
  ),
);
