// @ts-check

import { mkdirSync, writeFileSync } from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { build } from "esbuild";

const MAX_BROTLI_BYTES = 4096;

const result = await build({
  entryPoints: ["src/index.js"],
  bundle: true,
  minify: true,
  format: "esm",
  target: "esnext",
  write: false,
});

const out = result.outputFiles[0];
if (!out) {
  throw new Error("esbuild produced no output");
}

const rawBytes = out.contents.byteLength;
const gzipBytes = gzipSync(out.contents, { level: 9 }).byteLength;
const brotliBytes = brotliCompressSync(out.contents, {
  params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
}).byteLength;

mkdirSync(".cache/artifacts", { recursive: true });
writeFileSync(
  ".cache/artifacts/size.json",
  `${JSON.stringify({ minified: rawBytes, gzip: gzipBytes, brotli: brotliBytes, budget: MAX_BROTLI_BYTES }, null, 2)}\n`,
);

console.log(
  `[size] minified=${rawBytes} B | gzip=${gzipBytes} B | brotli=${brotliBytes} B (budget <= ${MAX_BROTLI_BYTES} B)`,
);

if (brotliBytes > MAX_BROTLI_BYTES) {
  throw new Error(`Bundle brotli size ${brotliBytes} B exceeds budget ${MAX_BROTLI_BYTES} B`);
}
