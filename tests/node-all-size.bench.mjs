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
import { printReportTable } from "./_lib.test.mjs";

const bundleDir = resolve(CACHE_ROOT, "bundle");
mkdirSync(bundleDir, { recursive: true });

beginFragment("bench-size.md");

/** @type {import("esbuild").Plugin} */
const externalKernelPlugin = {
  name: "external-kernel",
  setup(b) {
    b.onResolve({ filter: /\/src\/(lmn|op|ssr)\.js$/ }, (args) => {
      const m = args.path.match(/\/src\/(lmn|op|ssr)\.js$/);
      return { path: `lmnop/${m?.[1] ?? "op"}`, external: true };
    });
  },
};

const ENTRIES = [
  {
    name: "lmn",
    label: "`lmnop/lmn` (`src/lmn.js`)",
    entry: "src/lmn.js",
    budget: 2200,
    stage: false,
  },
  { name: "op", label: "`lmnop/op` (`src/op.js`)", entry: "src/op.js", budget: 1900, stage: false },
  {
    name: "ssr",
    label: "`lmnop/ssr` (`src/ssr.js`)",
    entry: "src/ssr.js",
    budget: 2200,
    stage: false,
  },
  {
    name: "lmnop",
    label: "`lmnop` (`src/lmnop.js`)",
    entry: "src/lmnop.js",
    budget: 5450,
    stage: false,
  },
  {
    name: "lay",
    label: "`lmnop/lay` (`layar/src/lay.js`)",
    entry: "layar/src/lay.js",
    budget: 2600,
    stage: true,
  },
  {
    name: "ar",
    label: "`lmnop/ar` (`layar/src/ar.js`)",
    entry: "layar/src/ar.js",
    budget: 2300,
    stage: true,
  },
  {
    name: "layar",
    label: "`lmnop/layar` (`layar/src/layar.js`)",
    entry: "layar/src/layar.js",
    budget: 4400,
    stage: true,
  },
  {
    name: "da",
    label: "`lmnop/da` (`davis/src/da.js`)",
    entry: "davis/src/da.js",
    budget: 18000,
    stage: true,
  },
  {
    name: "vis",
    label: "`lmnop/vis` (`davis/src/vis.js`)",
    entry: "davis/src/vis.js",
    budget: 22000,
    stage: true,
  },
  {
    name: "davis",
    label: "`lmnop/davis` (`davis/src/davis.js`)",
    entry: "davis/src/davis.js",
    budget: 38000,
    stage: true,
  },
];

/** @type {Array<Record<string, string>>} */
const cliRows = [];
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
    plugins: item.stage ? [externalKernelPlugin] : [],
  });

  const jsBuf = readFileSync(outfile);
  const mapBuf = readFileSync(`${outfile}.map`);
  const rawBytes = jsBuf.byteLength;
  const gzipBytes = gzipSync(jsBuf, { level: 9 }).byteLength;
  const brotliBytes = brotliCompressSync(jsBuf, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }).byteLength;

  if (brotliBytes > item.budget) {
    throw new Error(
      `[X03] ${item.name} brotli size ${brotliBytes} B exceeds budget ${item.budget} B`,
    );
  }

  cliRows.push({
    Entry: `${item.name} (${item.entry})`,
    Minified: `${rawBytes.toLocaleString()} B`,
    "Gzip (L9)": `${gzipBytes.toLocaleString()} B`,
    "Brotli (Q11)": `${brotliBytes.toLocaleString()} B`,
    "Source Map": `${mapBuf.byteLength.toLocaleString()} B`,
    Budget: `<= ${item.budget.toLocaleString()} B`,
  });

  mdRows.push({
    Entry: item.label,
    Minified: `\`${rawBytes.toLocaleString()} B\``,
    "Gzip (L9)": `\`${gzipBytes.toLocaleString()} B\``,
    "Brotli (Q11)": `**\`${brotliBytes.toLocaleString()} B\`**`,
    "Source Map": `\`${mapBuf.byteLength.toLocaleString()} B\``,
    Budget: `\`<= ${item.budget.toLocaleString()} B\``,
  });
}

printReportTable({
  title: "bundle size report",
  columns: ["Entry", "Minified", "Gzip (L9)", "Brotli (Q11)", "Source Map", "Budget"],
  align: ["left", "right", "right", "right", "right", "right"],
  rows: cliRows,
});

writeFragment(
  "bench-size.md",
  renderMarkdownTable(
    ["Entry", "Minified", "Gzip (L9)", "Brotli (Q11)", "Source Map", "Budget"],
    mdRows,
    ["left", "right", "right", "right", "right", "right"],
  ),
);
