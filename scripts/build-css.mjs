import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const outDir = process.argv[2] ?? "node_modules/.cache/lmnop/bundle";
const entries = [
  ["layar/styles/layar.css", "layar.min.css"],
  ["davis/styles/davis.css", "davis.min.css"],
];

mkdirSync(outDir, { recursive: true });

for (const [entry, outName] of entries) {
  await build({
    entryPoints: [entry],
    outfile: join(outDir, outName),
    bundle: true,
    minify: true,
    sourcemap: "external",
    loader: { ".css": "css" },
  });
}
