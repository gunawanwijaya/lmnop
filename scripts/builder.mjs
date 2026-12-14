// @ts-check

const ESBUILD_VERSION = "0.28.2";
const KERNEL_EXTERNALS = ["dom", "lmn", "op", "ssr", "hints", "loop", "gesture"].map(
  (k) => `--external:./${k}.min.js`,
);

/**
 * Keep `name` and plain-digit `budget` keys intact — parsed by `readCanonicalBudgets()` in `sync-readme.mjs`.
 * @type {ReadonlyArray<{ name: string, spec: string, entry: string, out: string, sibling?: boolean, budget: number }>}
 */
const ENTRIES = [
  { name: "lmnop", spec: "lmnop", entry: "src/lmnop.js", out: "lmnop.min.js", budget: 16350 },
  { name: "dom", spec: "lmnop/dom", entry: "src/dom.js", out: "dom.min.js", budget: 6600 },
  { name: "lmn", spec: "lmnop/lmn", entry: "src/lmn.js", out: "lmn.min.js", budget: 6600 },
  { name: "op", spec: "lmnop/op", entry: "src/op.js", out: "op.min.js", budget: 5700 },
  { name: "ssr", spec: "lmnop/ssr", entry: "src/ssr.js", out: "ssr.min.js", budget: 5700 },
  { name: "hints", spec: "lmnop/hints", entry: "src/hints.js", out: "hints.min.js", budget: 1500 },
  { name: "loop", spec: "lmnop/loop", entry: "src/loop.js", out: "loop.min.js", budget: 2500 },
  {
    name: "gesture",
    spec: "lmnop/gesture",
    entry: "src/gesture.js",
    out: "gesture.min.js",
    budget: 3000,
  },
  {
    name: "layar",
    spec: "lmnop/layar",
    entry: "layar/src/layar.js",
    out: "layar.min.js",
    sibling: true,
    budget: 13200,
  },
  {
    name: "lay",
    spec: "lmnop/lay",
    entry: "layar/src/lay.js",
    out: "lay.min.js",
    sibling: true,
    budget: 20000,
  },
  {
    name: "ar",
    spec: "lmnop/ar",
    entry: "layar/src/ar.js",
    out: "ar.min.js",
    sibling: true,
    budget: 6900,
  },
  {
    name: "davis",
    spec: "lmnop/davis",
    entry: "davis/src/davis.js",
    out: "davis.min.js",
    sibling: true,
    budget: 114000,
  },
  {
    name: "da",
    spec: "lmnop/da",
    entry: "davis/src/da.js",
    out: "da.min.js",
    sibling: true,
    budget: 54000,
  },
  {
    name: "vis",
    spec: "lmnop/vis",
    entry: "davis/src/vis.js",
    out: "vis.min.js",
    sibling: true,
    budget: 66000,
  },
  {
    name: "layar-css",
    spec: "layar.css",
    entry: "layar/styles/layar.css",
    out: "layar.min.css",
    budget: 2000,
  },
  {
    name: "davis-css",
    spec: "davis.css",
    entry: "davis/styles/davis.css",
    out: "davis.min.css",
    budget: 2000,
  },
];

/**
 * Runtime-agnostic smoke verifier (0 `node:*` or npm imports — runs cleanly in Node, Deno, and Bun).
 * @param {URL} [bundleDir]
 */
export async function verifyBundles(
  bundleDir = new URL("../node_modules/.cache/lmnop/bundle/", import.meta.url),
) {
  const assert = (/** @type {unknown} */ ok, /** @type {string} */ msg) => {
    if (!ok) throw new Error(`[builder:verify] ${msg}`);
  };

  const root = await import(new URL("lmnop.min.js", bundleDir).href);
  const { loop } = await import(new URL("loop.min.js", bundleDir).href);
  const { op } = await import(new URL("op.min.js", bundleDir).href);
  const { ssr } = await import(new URL("ssr.min.js", bundleDir).href);
  const { ar } = await import(new URL("ar.min.js", bundleDir).href);
  const { da } = await import(new URL("da.min.js", bundleDir).href);

  assert(
    typeof root.lmn === "function" &&
      typeof root.op === "function" &&
      typeof root.ssr === "function" &&
      typeof root.hints === "object" &&
      typeof root.loop === "object" &&
      typeof root.gesture === "function",
    "lmnop.min.js barrel exports lmn, op, ssr, hints, loop, gesture",
  );

  assert(loop.pressure(2) === 2 && loop.inspect().pressure === 2, "loop.min.js pressure + inspect");
  assert(loop.pressure(0) === 0, "loop.min.js pressure reset");

  const st = op.state({ a: 2, b: 3 });
  const sum = op.computed(() => st.a + st.b);
  assert(sum() === 5, "op.computed initial");
  st.a = 10;
  assert(sum() === 13, "op.computed reactive update");
  assert((await op({ key: "smoke" }, async () => 42)) === 42, "op keyed lane");

  const html = String(ssr("div", { "data-k": "1" }, "<script>x</script>"));
  assert(html === '<div data-k="1">&lt;script&gt;x&lt;/script&gt;</div>', "ssr XSS escape");

  assert(
    typeof ar === "function" && typeof ar.limit === "function",
    "ar.min.js -> ./op.min.js link",
  );

  const plan = da(
    {
      version: 1,
      nodes: {
        s: { op: "source", bind: "rows", schema: { x: "f64", p: "fixed:2" } },
        a: { op: "assign", from: "s", cols: { doubled: ["add", "$p", "$p"] } },
      },
      outputs: { out: "a" },
    },
    { sources: { rows: [{ x: 1, p: "12.34" }] } },
  );
  const rows = await plan.collect("out");
  assert(rows[0]?.doubled === "24.68", "da.min.js fixed:2 DAG");

  console.log("[builder:verify] OK — minified bundles verified.");
}

/** @param {string} [customOutDir] */
export async function buildBundles(customOutDir) {
  const [{ execFileSync }, { createHash }, fs, path, zlib, syncMod] = await Promise.all([
    import("node:child_process"),
    import("node:crypto"),
    import("node:fs"),
    import("node:path"),
    import("node:zlib"),
    import("./sync-readme.mjs"),
  ]);

  const rootDir = process.cwd();
  const outDir = customOutDir ? path.resolve(customOutDir) : syncMod.BUNDLE_DIR;
  const binDir = path.join(syncMod.CACHE_ROOT, "bin");
  const stageDir = path.join(syncMod.CACHE_ROOT, "stage");

  /** @returns {string} */
  const ensureEsbuild = () => {
    if (process.env.ESBUILD_BINARY_PATH && fs.existsSync(process.env.ESBUILD_BINARY_PATH)) {
      return process.env.ESBUILD_BINARY_PATH;
    }
    const pkgMap = /** @type {Record<string, string>} */ ({
      "linux-x64": "linux-x64",
      "linux-arm64": "linux-arm64",
      "darwin-arm64": "darwin-arm64",
      "darwin-x64": "darwin-x64",
    });
    const key = `${process.platform}-${process.arch}`;
    const pkg = pkgMap[key];
    if (!pkg) throw new Error(`Unsupported platform for standalone esbuild binary: ${key}`);

    const binPath = path.join(binDir, `esbuild-${ESBUILD_VERSION}`);
    if (fs.existsSync(binPath)) return binPath;

    fs.mkdirSync(binDir, { recursive: true });
    const tgzUrl = `https://registry.npmjs.org/@esbuild/${pkg}/-/${pkg}-${ESBUILD_VERSION}.tgz`;
    const tmpPath = `${binPath}.tmp.${process.pid}`;
    execFileSync(
      "sh",
      [
        "-c",
        `curl -fsSL "${tgzUrl}" | tar -xzO package/bin/esbuild > "${tmpPath}" && chmod 755 "${tmpPath}" && mv "${tmpPath}" "${binPath}"`,
      ],
      { stdio: "inherit" },
    );
    return binPath;
  };

  const esbuildBin = ensureEsbuild();

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.rmSync(stageDir, { recursive: true, force: true });

  // Stage layar/src & davis/src rewriting ../../src/<k>.js -> ./<k>.min.js (preserved verbatim via KERNEL_EXTERNALS)
  for (const sub of ["layar/src", "davis/src"]) {
    const srcSub = path.join(rootDir, sub);
    if (!fs.existsSync(srcSub)) continue;
    const dstSub = path.join(stageDir, sub);
    fs.mkdirSync(dstSub, { recursive: true });
    for (const f of fs.readdirSync(srcSub)) {
      if (!f.endsWith(".js")) continue;
      const raw = fs.readFileSync(path.join(srcSub, f), "utf8");
      const rewritten = raw.replace(
        /(from\s+["'])(?:\.\.\/)+src\/(dom|lmn|op|ssr|hints|loop|gesture)\.js(["'])/g,
        "$1./$2.min.js$3",
      );
      fs.writeFileSync(path.join(dstSub, f), rewritten, "utf8");
    }
  }

  /**
   * @param {string} entry
   * @param {string} outfile
   * @param {boolean} [useStage]
   */
  const runEsbuild = (entry, outfile, useStage = false) => {
    const actualEntry = useStage ? path.join(stageDir, entry) : path.join(rootDir, entry);
    const args = [
      actualEntry,
      "--bundle",
      "--minify",
      "--sourcemap=external",
      "--format=esm",
      "--target=esnext",
      `--outfile=${outfile}`,
      ...(useStage ? KERNEL_EXTERNALS : []),
    ];
    execFileSync(esbuildBin, args, { stdio: "inherit" });

    if (useStage) {
      const mapPath = `${outfile}.map`;
      const mapJson = JSON.parse(fs.readFileSync(mapPath, "utf8"));
      if (Array.isArray(mapJson.sources)) {
        mapJson.sources = mapJson.sources.map(
          (/** @type {string} */ s, /** @type {number} */ i) => {
            const abs = path.resolve(path.dirname(outfile), s);
            if (!abs.startsWith(stageDir)) return s;
            const origAbs = path.join(rootDir, path.relative(stageDir, abs));
            if (Array.isArray(mapJson.sourcesContent) && fs.existsSync(origAbs)) {
              mapJson.sourcesContent[i] = fs.readFileSync(origAbs, "utf8");
            }
            return path.relative(path.dirname(outfile), origAbs).replaceAll("\\", "/");
          },
        );
        fs.writeFileSync(mapPath, JSON.stringify(mapJson), "utf8");
      }
    }
  };

  const fmt = (/** @type {number} */ n) => `${n.toLocaleString("en-US")} B`;
  /** @type {Array<Record<string, string>>} */
  const tableRows = [];
  /** @type {string[]} */
  const failures = [];

  try {
    for (const item of ENTRIES) {
      if (!fs.existsSync(path.join(rootDir, item.entry))) continue;
      const outfile = path.join(outDir, item.out);
      runEsbuild(item.entry, outfile, Boolean(item.sibling));

      const minBuf = fs.readFileSync(outfile);
      const mapBuf = fs.readFileSync(`${outfile}.map`);
      const gz = zlib.gzipSync(minBuf, { level: 9 }).byteLength;
      const br = zlib.brotliCompressSync(minBuf, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
      }).byteLength;

      tableRows.push({
        Bundle: `\`${item.spec}\` (\`${item.entry}\`)`,
        Minified: `\`${fmt(minBuf.byteLength)}\``,
        "Gzip (L9)": `\`${fmt(gz)}\``,
        "Brotli (Q11)": `**\`${fmt(br)}\`**`,
        "Source Map": `\`${fmt(mapBuf.byteLength)}\``,
        Budget: `\`<= ${fmt(item.budget)}\``,
      });

      if (br > item.budget) {
        failures.push(`${item.spec}: Brotli ${br} B exceeds budget ${item.budget} B`);
      }
    }

    for (const dir of ["extensions/layar", "extensions/davis"]) {
      if (!fs.existsSync(dir)) continue;
      for (const f of fs
        .readdirSync(dir)
        .filter((x) => x.endsWith(".js"))
        .sort()) {
        const base = path.basename(f, ".js");
        runEsbuild(path.join(dir, f), path.join(outDir, `${base}.min.js`), false);
      }
    }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }

  for (const dir of ["src", "layar/src", "davis/src"]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs
      .readdirSync(dir)
      .filter((x) => x.endsWith(".d.ts"))
      .sort()) {
      fs.copyFileSync(path.join(dir, f), path.join(outDir, f));
    }
  }

  const assets = fs
    .readdirSync(outDir)
    .filter((f) => /\.(?:min\.js|min\.css|map|d\.ts)$/.test(f))
    .sort();
  const sums = assets
    .map(
      (f) =>
        `${createHash("sha256")
          .update(fs.readFileSync(path.join(outDir, f)))
          .digest("hex")}  ${f}`,
    )
    .join("\n");
  fs.writeFileSync(path.join(outDir, "SHA256SUMS.txt"), `${sums}\n`, "utf8");

  const cols = ["Bundle", "Minified", "Gzip (L9)", "Brotli (Q11)", "Source Map", "Budget"];
  const md = syncMod.renderMarkdownTable(cols, tableRows, [
    "left",
    "right",
    "right",
    "right",
    "right",
    "right",
  ]);
  syncMod.writeFragment("bench-size.md", md);
  const plainRows = tableRows.map((r) => [
    r.Bundle.replace(/`/g, ""),
    r.Minified.replace(/`/g, ""),
    r["Gzip (L9)"].replace(/`/g, ""),
    r["Brotli (Q11)"].replace(/[*`]/g, ""),
    r["Source Map"].replace(/`/g, ""),
    r.Budget.replace(/`/g, ""),
  ]);
  const headers = ["bundle", "min", "gzip", "brotli", "map", "budget"];
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...plainRows.map((row) => row[i].length)),
  );
  const sep = "-".repeat(widths.reduce((acc, w) => acc + w, 0) + (widths.length - 1) * 3);
  const fmtRow = (/** @type {string[]} */ cells) =>
    cells.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join(" | ");

  console.info("ℹ start of bundle size report");
  console.info(`ℹ ${sep}`);
  console.info(`ℹ ${fmtRow(headers)}`);
  console.info(`ℹ ${sep}`);
  for (const row of plainRows) console.info(`ℹ ${fmtRow(row)}`);
  console.info(`ℹ ${sep}`);
  console.info(`ℹ emitted ${assets.length + 1} files -> ${outDir}`);
  console.info("ℹ end of bundle size report");

  if (failures.length > 0) {
    for (const err of failures) console.error(`[X03] ${err}`);
    throw new Error(`[X03] ${failures.length} bundle budget(s) exceeded.`);
  }
}

const rawArgs =
  /** @type {any} */ (globalThis).Deno?.args ??
  /** @type {any} */ (globalThis).process?.argv?.slice(2) ??
  [];
const verifyOnly = rawArgs.includes("verify") || rawArgs.includes("--verify");
const alsoVerify = rawArgs.includes("--check");
const posDir = rawArgs.find(
  (/** @type {string} */ a) => !a.startsWith("-") && a !== "verify" && a !== "build",
);

if (verifyOnly) {
  await verifyBundles(
    posDir ? new URL(`${posDir.replace(/\/?$/, "/")}`, import.meta.url) : undefined,
  );
} else {
  await buildBundles(posDir);
  if (alsoVerify) await verifyBundles();
}
