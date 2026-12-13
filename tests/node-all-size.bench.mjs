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
    b.onResolve({ filter: /\/src\/(dom|lmn|op|ssr)\.js$/ }, (args) => {
      const m = args.path.match(/\/src\/(dom|lmn|op|ssr)\.js$/);
      return { path: `lmnop/${m?.[1] ?? "op"}`, external: true };
    });
  },
};

const ENTRIES = [
  { name: "dom", label: "`lmnop/dom` (`src/dom.js`)", entry: "src/dom.js", budget: 6600 },
  { name: "op", label: "`lmnop/op` (`src/op.js`)", entry: "src/op.js", budget: 5700, stage: false },
  { name: "a11y", label: "`lmnop/a11y` (`src/a11y.js`)", entry: "src/a11y.js", budget: 4500 },
  {
    name: "lmnop",
    label: "`lmnop` (`src/lmnop.js`)",
    entry: "src/lmnop.js",
    budget: 16350,
    stage: false,
  },
  {
    name: "lay",
    label: "`lmnop/lay` (`layar/src/lay.js`)",
    entry: "layar/src/lay.js",
    budget: 7800,
    stage: true,
  },
  {
    name: "ar",
    label: "`lmnop/ar` (`layar/src/ar.js`)",
    entry: "layar/src/ar.js",
    budget: 6900,
    stage: true,
  },
  {
    name: "layar",
    label: "`lmnop/layar` (`layar/src/layar.js`)",
    entry: "layar/src/layar.js",
    budget: 13200,
    stage: true,
  },
  {
    name: "da",
    label: "`lmnop/da` (`davis/src/da.js`)",
    entry: "davis/src/da.js",
    budget: 54000,
    stage: true,
  },
  {
    name: "vis",
    label: "`lmnop/vis` (`davis/src/vis.js`)",
    entry: "davis/src/vis.js",
    budget: 66000,
    stage: true,
  },
  {
    name: "davis",
    label: "`lmnop/davis` (`davis/src/davis.js`)",
    entry: "davis/src/davis.js",
    budget: 114000,
    stage: true,
  },
  {
    name: "layar",
    label: "`lmnop/layar.css` (`layar/styles/layar.css`)",
    entry: "layar/styles/layar.css",
    budget: 2000,
  },
  {
    name: "davis",
    label: "`lmnop/davis.css` (`davis/styles/davis.css`)",
    entry: "davis/styles/davis.css",
    budget: 2000,
  },
];

/** @type {Array<Record<string, string>>} */
const cliRows = [];
/** @type {Array<Record<string, string>>} */
const mdRows = [];

for (const item of ENTRIES) {
  const isCss = item.entry.endsWith(".css");
  const outfile = resolve(bundleDir, `${item.name}.${isCss ? "min.css" : "min.js"}`);
  await build({
    entryPoints: [item.entry],
    outfile,
    bundle: true,
    minify: true,
    sourcemap: "external",
    ...(isCss
      ? { loader: { ".css": "css" } }
      : {
          format: "esm",
          target: "esnext",
          plugins: item.stage ? [externalKernelPlugin] : [],
        }),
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
