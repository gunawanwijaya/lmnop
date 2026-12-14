// @ts-check
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDefinitions } from "./parser-definition.mjs";

const ROOT = process.cwd();
const README_PATH = resolve(ROOT, "README.md");
const QUALITY_PATH = resolve(ROOT, "QUALITY.md");
const EXTRA_DOCS = ["layar/README.md", "davis/README.md"];
const EXERT_PATH = resolve(ROOT, ".exert.jsonl");
const SIZE_SCRIPT_PATH = resolve(ROOT, "scripts/builder.mjs");

const BIOME_BIN = resolve(
  ROOT,
  process.platform === "win32" ? "node_modules/.bin/biome.cmd" : "node_modules/.bin/biome",
);

export const CACHE_ROOT = resolve(ROOT, "node_modules/.cache/lmnop");
export const FRAGMENTS_DIR = resolve(CACHE_ROOT, "fragments");
export const BUNDLE_DIR = resolve(CACHE_ROOT, "bundle");

export function ensureFragmentsDir() {
  mkdirSync(FRAGMENTS_DIR, { recursive: true });
  return FRAGMENTS_DIR;
}

export function ensureBundleDir() {
  mkdirSync(BUNDLE_DIR, { recursive: true });
  return BUNDLE_DIR;
}

/** @param {string} filename */
export function beginFragment(filename) {
  const dir = ensureFragmentsDir();
  writeFileSync(resolve(dir, filename), "", "utf8");
}

/**
 * @param {string} filename
 * @param {string} markdown
 */
export function writeFragment(filename, markdown) {
  const dir = ensureFragmentsDir();
  const formatted = execFileSync(BIOME_BIN, ["format", `--stdin-file-path=${filename}`], {
    input: `${markdown.trim()}\n`,
    encoding: "utf8",
  }).trim();
  writeFileSync(resolve(dir, filename), `${formatted}\n`, "utf8");
}

/** @param {string | number} val */
function escapeCell(val) {
  const singleLine = String(val ?? "")
    .replace(/\r?\n/g, " ")
    .replace(/\\\|/g, "|")
    .trim();

  const toCodeHtml = (/** @type {string} */ raw) =>
    `<code>${raw
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\|/g, "&#124;")
      .replace(/`/g, "&#96;")
      .replace(/\$/g, "&#36;")}</code>`;

  if (singleLine.startsWith("`") && singleLine.endsWith("`") && singleLine.length >= 2) {
    const inner = singleLine.slice(1, -1);
    if (inner.includes("|") || inner.includes("`") || inner.includes("$")) {
      return toCodeHtml(inner);
    }
    return singleLine;
  }

  return singleLine
    .split(/(`[^`]+`)/g)
    .map((part) => {
      if (part.startsWith("`") && part.endsWith("`")) {
        const inner = part.slice(1, -1);
        if (!inner.includes("|") && !inner.includes("$")) return part;
        return toCodeHtml(inner);
      }
      return part.replace(/\|/g, "\\|");
    })
    .join("");
}

/**
 * @param {string[]} columns
 * @param {Array<Record<string, string | number>>} rows
 * @param {Array<"left" | "right">} [align]
 */
export function renderMarkdownTable(columns, rows, align = []) {
  const sep = columns.map((_, i) => (align[i] === "right" ? "---:" : ":---"));
  const lines = [
    `| ${columns.map(escapeCell).join(" | ")} |`,
    `| ${sep.join(" | ")} |`,
    ...rows.map((r) => `| ${columns.map((c) => escapeCell(r[c] ?? "")).join(" | ")} |`),
  ];
  return lines.join("\n");
}

function readCanonicalBudgets() {
  const src = readFileSync(SIZE_SCRIPT_PATH, "utf8");
  /** @param {string} name */
  const pick = (name) => {
    const m = src.match(new RegExp(`name:\\s*"${name}"[\\s\\S]*?budget:\\s*(\\d+)`));
    if (!m) throw new Error(`[X08] Missing budget for "${name}" in scripts/builder.mjs.`);
    return Number(m[1]);
  };
  return {
    dom: pick("dom"),
    op: pick("op"),
    hints: pick("hints"),
    loop: pick("loop"),
    gesture: pick("gesture"),
    lmnop: pick("lmnop"),
    lay: pick("lay"),
    ar: pick("ar"),
    layar: pick("layar"),
    da: pick("da"),
    vis: pick("vis"),
    davis: pick("davis"),
  };
}

/**
 * @typedef {{ minified: number, gzip: number, brotli: number, map: number, budget: number }} SizeEntry
 */

/**
 * Parse actual Minified / Gzip / Brotli / Source Map / Budget bytes from fragments/bench-size.md.
 * @returns {Record<string, SizeEntry> | null}
 */
function readActualSizes() {
  const p = resolve(FRAGMENTS_DIR, "bench-size.md");
  if (!existsSync(p)) return null;
  const text = readFileSync(p, "utf8");
  /** @type {Record<string, SizeEntry>} */
  const out = {};
  const rowRe =
    /\|\s*`lmnop(?:\/([a-z0-9]+))?`\s*\([^)]+\)\s*\|\s*`([\d,]+)\s*B`\s*\|\s*`([\d,]+)\s*B`\s*\|\s*\*\*`([\d,]+)\s*B`\*\*\s*\|\s*`([\d,]+)\s*B`\s*\|\s*`<=\s*([\d,]+)\s*B`\s*\|/g;
  for (const m of text.matchAll(rowRe)) {
    const key = m[1] ?? "lmnop";
    const num = (/** @type {string} */ s) => Number(s.replace(/,/g, ""));
    out[key] = {
      minified: num(m[2]),
      gzip: num(m[3]),
      brotli: num(m[4]),
      map: num(m[5]),
      budget: num(m[6]),
    };
  }
  return Object.keys(out).length >= 9 ? out : null;
}

/**
 * @typedef {{ line: number, branch: number, funcs: number }} CovEntry
 */

/**
 * Parse CDP & optional Node V8 coverage fragments (`unit-cover-cdp.md`, `unit-cover-node.md`).
 * @returns {{ cdp: Record<string, CovEntry> | null, node: Record<string, CovEntry> | null }}
 */
function readCoverageStats() {
  /** @param {string} frag */
  const parseTable = (frag) => {
    const p = resolve(FRAGMENTS_DIR, frag);
    if (!existsSync(p)) return null;
    const text = readFileSync(p, "utf8");
    /** @type {Record<string, CovEntry>} */
    const map = {};
    for (const line of text.split("\n")) {
      if (!line.startsWith("|") || line.includes("---")) continue;
      const cells = line.split("|").map((c) => c.trim());
      if (cells.length < 5) continue;
      const key = cells[1].replace(/[`*]/g, "").trim();
      const l = Number.parseFloat(cells[2].replace(/[*%]/g, ""));
      const b = Number.parseFloat(cells[3].replace(/[*%]/g, ""));
      const f = Number.parseFloat(cells[4].replace(/[*%]/g, ""));
      if (!Number.isNaN(l) && !Number.isNaN(b) && !Number.isNaN(f)) {
        map[key] = { line: l, branch: b, funcs: f };
      }
    }
    return Object.keys(map).length > 0 ? map : null;
  };
  return {
    cdp: parseTable("unit-cover-cdp.md"),
    node: parseTable("unit-cover-node.md"),
  };
}

/** @param {number} bytes */
function formatKB(bytes) {
  return `${Number((bytes / 1000).toFixed(2))}KB`;
}

/** @param {number} bytes */
function formatFixedKB(bytes) {
  return (bytes / 1000).toFixed(2);
}

/**
 * Compute `[min..max]%` or single `XX.X%` line coverage range across matching file keys.
 * @param {Record<string, CovEntry> | null} table
 * @param {(file: string) => boolean} pred
 * @param {number} [digits]
 * @returns {string | null}
 */
function formatCovRange(table, pred, digits = 2) {
  if (!table) return null;
  const vals = Object.entries(table)
    .filter(([k]) => !k.startsWith("all ") && pred(k))
    .map(([, v]) => v.line);
  if (vals.length === 0) return null;
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  return Math.abs(hi - lo) < 0.005
    ? `${hi.toFixed(digits)}%`
    : `${lo.toFixed(digits)}–${hi.toFixed(digits)}%`;
}

/**
 * Compute unweighted mean line coverage across matching file keys (for compact shields badges).
 * @param {Record<string, CovEntry> | null} table
 * @param {(file: string) => boolean} pred
 * @returns {string | null}
 */
function formatCovMean(table, pred) {
  if (!table) return null;
  const vals = Object.entries(table)
    .filter(([k]) => !k.startsWith("all ") && pred(k))
    .map(([, v]) => v.line);
  if (vals.length === 0) return null;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return `${avg.toFixed(1)}%`;
}

function generateRepoFragments() {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));

  const exportRows = Object.entries(pkg.exports ?? {}).map(([subpath, target]) => {
    const spec = subpath === "." ? pkg.name : `${pkg.name}/${subpath.slice(2)}`;
    const imp = typeof target === "string" ? target : (target.import ?? target.default);
    const types = typeof target === "string" ? "—" : target.types;
    return {
      "Import Specifier": `\`${spec}\``,
      "Runtime Entry": `\`${imp}\``,
      "Type Declarations": `\`${types}\``,
    };
  });
  writeFragment(
    "doc-exports.md",
    renderMarkdownTable(["Import Specifier", "Runtime Entry", "Type Declarations"], exportRows),
  );

  /** @type {Array<[string, string[]]>} */
  const defGroups = [
    [
      "doc-definitions-lmnop.md",
      [
        "src/dom.d.ts",
        "src/op.d.ts",
        "src/ssr.d.ts",
        "src/hints.d.ts",
        "src/loop.d.ts",
        "src/gesture.d.ts",
      ],
    ],
    ["doc-definitions-layar.md", ["layar/src/layar.d.ts"]],
    ["doc-definitions-davis.md", ["davis/src/davis.d.ts"]],
  ];
  for (const [frag, files] of defGroups) {
    const rows = files.flatMap((p) => {
      const full = resolve(ROOT, p);
      return existsSync(full) ? parseDefinitions(readFileSync(full, "utf8"), p) : [];
    });
    if (rows.length > 0) {
      writeFragment(
        frag,
        renderMarkdownTable(["Symbol", "Kind", "Signature", "Description"], rows),
      );
    }
  }

  for (const obsolete of ["doc-scripts.md", "stress-davis.md"]) {
    rmSync(resolve(FRAGMENTS_DIR, obsolete), { force: true });
  }
  generateUnitAuditFragments();
}

function generateUnitAuditFragments() {
  const testDir = resolve(ROOT, "tests");
  const nodeTestRe = /await\s+t\.test\(\s*["`]([^"`\n]+)["`]/g;
  const cdpUnitRe =
    /\[\s*["`]((?:positive|negative|edge)[^"`\n]+)["`]\s*,\s*["`][a-zA-Z0-9_]+["`]\s*,?\s*\]/g;

  /** @param {string} name */
  const categorize = (name) => {
    const lower = name.toLowerCase();
    /** @type {string[]} */
    const tags = [];
    if (
      /negative|error|guard|invalid|unsafe|__proto__|missing|throw|reject|bad|abort|timeout|breaker/.test(
        lower,
      )
    ) {
      tags.push("Negative / Guard");
    }
    if (
      /edge|race|storm|fuzz|cycle|cap|quota|stall|hwm|compaction|evict|flush|limit|preempt/.test(
        lower,
      )
    ) {
      tags.push("Edge / Race / Scale");
    }
    return tags.length ? tags.join(", ") : "Positive";
  };

  /** @type {Record<string, Array<Record<string, string>>>} */
  const buckets = {
    "unit-lmnop-op.md": [],
    "unit-lmnop-ssr.md": [],
    "unit-lmnop-lmn.md": [],
    "unit-lmnop-runtime.md": [],
    "unit-layar-ar.md": [],
    "unit-layar-lay.md": [],
    "unit-davis-da.md": [],
    "unit-davis-vis.md": [],
  };

  for (const [domain, nodeSub, cdpSub] of [
    ["lmnop", "op", "lmn"],
    ["layar", "ar", "lay"],
    ["davis", "da", "vis"],
  ]) {
    const file = `${domain}-unit.test.mjs`;
    const full = resolve(testDir, file);
    if (!existsSync(full)) continue;
    const content = readFileSync(full, "utf8");

    for (const m of content.matchAll(nodeTestRe)) {
      const name = m[1].trim();
      if (/\((Node|CDP)\)$/.test(name)) continue;
      const key =
        domain === "lmnop" && /\bssr\b/i.test(name)
          ? "unit-lmnop-ssr.md"
          : `unit-${domain}-${nodeSub}.md`;
      buckets[key].push({ Runtime: "Node", Category: categorize(name), "Verified Case": name });
    }

    const cdpSlice =
      domain === "lmnop" && content.includes('"/__cdp/runtime.mjs"')
        ? content.slice(0, content.indexOf('"/__cdp/runtime.mjs"'))
        : content;
    for (const m of cdpSlice.matchAll(cdpUnitRe)) {
      const name = m[1].trim();
      buckets[`unit-${domain}-${cdpSub}.md`].push({
        Runtime: "CDP",
        Category: categorize(name),
        "Verified Case": name,
      });
    }
  }

  const lmnopFull = resolve(testDir, "lmnop-unit.test.mjs");
  if (existsSync(lmnopFull)) {
    const raw = readFileSync(lmnopFull, "utf8");
    const runtimeIdx = raw.indexOf('"/__cdp/runtime.mjs"');
    if (runtimeIdx !== -1) {
      for (const m of raw.slice(runtimeIdx).matchAll(cdpUnitRe)) {
        buckets["unit-lmnop-runtime.md"].push({
          Runtime: "CDP",
          Category: categorize(m[1]),
          "Verified Case": m[1],
        });
      }
    }
  }

  for (const [frag, rows] of Object.entries(buckets)) {
    writeFragment(frag, renderMarkdownTable(["Runtime", "Category", "Verified Case"], rows));
  }
}

/**
 * @param {ReturnType<typeof readCanonicalBudgets>} budgets
 * @param {boolean} write
 */
function syncExertBudgets(budgets, write) {
  if (!existsSync(EXERT_PATH)) return false;
  const raw = readFileSync(EXERT_PATH, "utf8");
  const lines = raw.trim().split("\n");
  const expectedRule =
    `Minified+brotli bundles must stay <= ${budgets.lmnop} B (lmnop), <= ${budgets.dom} B (dom), ` +
    `<= ${budgets.op} B (op), <= ${budgets.hints} B (hints), <= ${budgets.loop} B (loop), <= ${budgets.gesture} B (gesture), <= ${budgets.layar} B (layar), <= ${budgets.lay} B (lay), ` +
    `<= ${budgets.ar} B (ar), <= ${budgets.davis} B (davis), <= ${budgets.da} B (da), ` +
    `and <= ${budgets.vis} B (vis) with external source maps under node_modules/.cache/lmnop/bundle/.`;

  let changed = false;
  const nextLines = lines.map((line) => {
    const obj = JSON.parse(line);
    if (obj.id === "X03" && obj.rule !== expectedRule) {
      if (!write) {
        throw new Error(
          `[X08] .exert.jsonl X03 rule is out of sync with scripts/builder.mjs budgets. Run "npm run sync".`,
        );
      }
      obj.rule = expectedRule;
      changed = true;
      return JSON.stringify(obj);
    }
    return line;
  });

  if (changed) {
    writeFileSync(EXERT_PATH, `${nextLines.join("\n")}\n`, "utf8");
    console.log("[sync-readme] updated .exert.jsonl X03 budgets from scripts/builder.mjs");
  }
  return changed;
}

/**
 * Apply deterministic regex replacement with `[X08]` drift detection when `write === false`.
 * @param {{ name: string, content: string, mutated: boolean }} doc
 * @param {RegExp} re
 * @param {string} expected
 * @param {string} label
 * @param {boolean} write
 * @param {boolean} strictVerify
 */
function applyRule(doc, re, expected, label, write, strictVerify) {
  const m = doc.content.match(re);
  if (!m) return false;
  const norm = (/** @type {string} */ s) =>
    s.startsWith("|")
      ? s
          .split("|")
          .map((c) => c.trim())
          .join(" | ")
          .trim()
      : s;
  if (norm(m[0]) === norm(expected)) return false;
  if (!write) {
    if (!strictVerify) return false;
    throw new Error(`[X08] ${doc.name} ${label} is out of sync. Run "npm run sync".`);
  }
  doc.content = doc.content.replace(re, () => expected);
  doc.mutated = true;
  return true;
}

/**
 * Sync badges, X03 budget prose, and per-suite Brotli + V8 coverage rows across all READMEs.
 * @param {Array<{ name: string, path: string, content: string, mutated: boolean }>} docs
 * @param {ReturnType<typeof readCanonicalBudgets>} budgets
 * @param {Record<string, SizeEntry> | null} sizes
 * @param {{ cdp: Record<string, CovEntry> | null, node: Record<string, CovEntry> | null }} cov
 * @param {boolean} write
 */
function syncDocMetadata(docs, budgets, sizes, cov, write) {
  let anyMutated = false;
  const findDoc = (/** @type {string} */ name) => docs.find((d) => d.name === name);

  const rootDoc = findDoc("README.md");
  if (rootDoc) {
    // 1. Root Brotli Budgets badge & X03 bullet (deterministic from scripts/builder.mjs)
    const expectedBrotliBadge =
      `[![Brotli Budgets](https://img.shields.io/badge/brotli-` +
      `%3C%3D${formatKB(budgets.lmnop)}%20lmnop%20%7C%20` +
      `%3C%3D${formatKB(budgets.layar)}%20layar%20%7C%20` +
      `%3C%3D${formatKB(budgets.davis)}%20davis-brightgreen)](#1-bundle-size-breakdown-bench-sizemd)`;
    anyMutated =
      applyRule(
        rootDoc,
        /\[!\[Brotli Budgets\]\([^)]+\)\]\(#1-bundle-size-breakdown-bench-sizemd\)/,
        expectedBrotliBadge,
        "Brotli Budgets badge",
        write,
        true,
      ) || anyMutated;

    const expectedX03 =
      `- **\`X03\` Brotli Budgets & External Maps:** ` +
      `\`lmnop <= ${budgets.lmnop.toLocaleString()} B\`, \`dom <= ${budgets.dom.toLocaleString()} B\`, ` +
      `\`op <= ${budgets.op.toLocaleString()} B\`, \`hints <= ${budgets.hints.toLocaleString()} B\`, \`loop <= ${budgets.loop.toLocaleString()} B\`, \`gesture <= ${budgets.gesture.toLocaleString()} B\`, \`layar <= ${budgets.layar.toLocaleString()} B\`, ` +
      `\`lay <= ${budgets.lay.toLocaleString()} B\`, \`ar <= ${budgets.ar.toLocaleString()} B\`, ` +
      `\`davis <= ${budgets.davis.toLocaleString()} B\`, \`da <= ${budgets.da.toLocaleString()} B\`, ` +
      `\`vis <= ${budgets.vis.toLocaleString()} B\` (minified + Brotli Q11) with external \`.map\` files under \`node_modules/.cache/lmnop/bundle/\`.`;
    anyMutated =
      applyRule(
        rootDoc,
        /^- \*\*`X03` Brotli Budgets & External Maps:\*\* .+$/m,
        expectedX03,
        "X03 Brotli Budgets line",
        write,
        true,
      ) || anyMutated;

    // 2. Root Coverage badge (synced when Node + CDP coverage summaries exist)
    const nodeAll = cov.node?.["all node files"]?.line ?? cov.node?.["all files"]?.line;
    const cdpAll = cov.cdp?.["all cdp files"]?.line;
    if (nodeAll !== undefined && cdpAll !== undefined) {
      const expectedCovBadge =
        `[![Coverage](https://img.shields.io/badge/V8%20coverage-` +
        `${nodeAll.toFixed(1)}%25%20Node%20%7C%20${cdpAll.toFixed(1)}%25%20CDP-brightgreen)](./QUALITY.md)`;
      anyMutated =
        applyRule(
          rootDoc,
          /\[!\[Coverage\]\([^)]+\)\]\(\.\/QUALITY\.md\)/,
          expectedCovBadge,
          "Coverage badge",
          write,
          false,
        ) || anyMutated;
    } else if (cdpAll !== undefined) {
      const expectedCovBadge =
        `[![Coverage](https://img.shields.io/badge/V8%20coverage-` +
        `%3E%3D95%25%20Node%20%7C%20${cdpAll.toFixed(1)}%25%20CDP-brightgreen)](./QUALITY.md)`;
      anyMutated =
        applyRule(
          rootDoc,
          /\[!\[Coverage\]\([^)]+\)\]\(\.\/QUALITY\.md\)/,
          expectedCovBadge,
          "Coverage badge",
          write,
          false,
        ) || anyMutated;
    }

    // 3. Root Suite At-a-Glance Brotli + Coverage cells
    if (sizes) {
      const kernelNodeRange = formatCovRange(
        cov.node,
        (k) => /^(?:src\/)?(?:lmn|op|ssr)\.js$/.test(k),
        1,
      );
      const kernelCdpRange = formatCovRange(
        cov.cdp,
        (k) => /^src\/(?:dom|hints|loop|gesture)\.js$/.test(k),
        1,
      );
      const kernelCovCell =
        kernelNodeRange && kernelCdpRange
          ? `\`>= 95%\` (**\`${kernelNodeRange}\`** Node · **\`${kernelCdpRange}\`** CDP)`
          : `\`>= 95%\` lines Node + CDP`;

      const a11yNote = sizes.loop
        ? `, \`hints ${formatFixedKB(sizes.hints.brotli)}\`, \`loop ${formatFixedKB(sizes.loop.brotli)}\`, \`gesture ${formatFixedKB(sizes.gesture.brotli)}\``
        : "";
      const expectedKernelRow =
        `| **Kernel (\`src/\`)** _(this doc)_ | \`lmnop\`, \`dom\`, \`op\`, \`ssr\`, \`a11y\` | \`0\` external (\`dom\`/\`ssr\` -> \`./lmn.js\`) | ` +
        `**\`${formatFixedKB(sizes.lmnop.brotli)} KB\`** / \`<= ${formatFixedKB(budgets.lmnop)} KB\` (\`dom ${formatFixedKB(sizes.dom.brotli)}\`, \`op ${formatFixedKB(sizes.op.brotli)}\`${a11yNote}) | ` +
        `${kernelCovCell} |`;
      anyMutated =
        applyRule(
          rootDoc,
          /^\| \*\*Kernel \(`src\/`\)\*\* _\(this doc\)_\s*\| .+$/m,
          expectedKernelRow,
          "At-a-Glance Kernel row",
          write,
          true,
        ) || anyMutated;

      const layCov = cov.cdp?.["layar/src/lay.js"]?.line;
      const arCov = (cov.node?.["ar.js"] ?? cov.node?.["layar/src/ar.js"])?.line;
      const layarCovCell =
        layCov !== undefined && arCov !== undefined
          ? `\`>= 95%\` (**\`${layCov.toFixed(1)}%\`** \`lay\` CDP · **\`${arCov.toFixed(1)}%\`** \`ar\` Node)`
          : layCov !== undefined
            ? `\`>= 95%\` (**\`${layCov.toFixed(1)}%\`** \`lay\` CDP · \`>= 95%\` \`ar\` Node)`
            : `\`>= 95%\` lines Node + CDP`;

      const expectedLayarRow =
        `| **Spatial Stage ([\`layar/\`](./layar/README.md))** | \`layar\`, \`lay\`, \`ar\` | \`lay\` -> \`dom\` + \`op\` + \`a11y\` · \`ar\` -> \`op\` only | ` +
        `**\`${formatFixedKB(sizes.layar.brotli)} KB\`** / \`<= ${formatFixedKB(budgets.layar)} KB\` (\`lay ${formatFixedKB(sizes.lay.brotli)}\`, \`ar ${formatFixedKB(sizes.ar.brotli)}\`) | ` +
        `${layarCovCell} |`;
      anyMutated =
        applyRule(
          rootDoc,
          /^\| \*\*Spatial Stage \(\[`layar\/`\]\(\.\/layar\/README\.md\)\)\*\*\s*\| .+$/m,
          expectedLayarRow,
          "At-a-Glance Layar row",
          write,
          true,
        ) || anyMutated;

      const daRange = formatCovRange(cov.node, (k) => /^(?:davis\/src\/)?da(?:-|\.js$)/.test(k), 1);
      const visRange = formatCovRange(cov.cdp, (k) => k.startsWith("davis/src/vis"), 1);
      const davisCovCell =
        daRange && visRange
          ? `\`>= 95%\` (**\`${daRange}\`** \`da\` · **\`${visRange}\`** \`vis\`)`
          : visRange
            ? `\`>= 95%\` (\`>= 95%\` \`da\` · **\`${visRange}\`** \`vis\`)`
            : `\`>= 95%\` lines Node + CDP`;

      const expectedDavisRow =
        `| **Data & Vis ([\`davis/\`](./davis/README.md))** | \`davis\`, \`da\`, \`vis\` | \`da\` -> \`op\` only · \`vis\` -> \`dom\` + \`a11y\` | ` +
        `**\`${formatFixedKB(sizes.davis.brotli)} KB\`** / \`<= ${formatFixedKB(budgets.davis)} KB\` (\`da ${formatFixedKB(sizes.da.brotli)}\`, \`vis ${formatFixedKB(sizes.vis.brotli)}\`) | ` +
        `${davisCovCell} |`;
      anyMutated =
        applyRule(
          rootDoc,
          /^\| \*\*Data & Vis \(\[`davis\/`\]\(\.\/davis\/README\.md\)\)\*\*\s*\| .+$/m,
          expectedDavisRow,
          "At-a-Glance Davis row",
          write,
          true,
        ) || anyMutated;
    }
  }

  // 4. layar/README.md badges & per-module Brotli/Coverage rows
  const layarDoc = findDoc("layar/README.md");
  if (layarDoc) {
    if (sizes) {
      const expectedLayarBrotli =
        `[![Brotli](https://img.shields.io/badge/brotli-` +
        `${formatFixedKB(sizes.lay.brotli)}KB%20lay%20%7C%20` +
        `${formatFixedKB(sizes.ar.brotli)}KB%20ar%20%7C%20` +
        `${formatFixedKB(sizes.layar.brotli)}KB%20layar-brightgreen)](#benchmarks-coverage--bundle-budgets)`;
      anyMutated =
        applyRule(
          layarDoc,
          /\[!\[Brotli\]\([^)]+\)\]\(#benchmarks-coverage--bundle-budgets\)/,
          expectedLayarBrotli,
          "Brotli badge",
          write,
          true,
        ) || anyMutated;
    }

    const layC = cov.cdp?.["layar/src/lay.js"];
    const arC = cov.node?.["ar.js"] ?? cov.node?.["layar/src/ar.js"];
    if (layC && arC) {
      const expectedLayarCovBadge =
        `[![V8 Coverage](https://img.shields.io/badge/V8%20coverage-` +
        `${layC.line.toFixed(1)}%25%20lay%20%7C%20${arC.line.toFixed(1)}%25%20ar-brightgreen)](../QUALITY.md)`;
      anyMutated =
        applyRule(
          layarDoc,
          /\[!\[V8 Coverage\]\([^)]+\)\]\(\.\.\/QUALITY\.md\)/,
          expectedLayarCovBadge,
          "V8 Coverage badge",
          write,
          false,
        ) || anyMutated;
    } else if (layC) {
      const expectedLayarCovBadge =
        `[![V8 Coverage](https://img.shields.io/badge/V8%20coverage-` +
        `${layC.line.toFixed(1)}%25%20lay%20%7C%20%3E%3D95%25%20ar-brightgreen)](../QUALITY.md)`;
      anyMutated =
        applyRule(
          layarDoc,
          /\[!\[V8 Coverage\]\([^)]+\)\]\(\.\.\/QUALITY\.md\)/,
          expectedLayarCovBadge,
          "V8 Coverage badge",
          write,
          false,
        ) || anyMutated;
    }

    if (sizes) {
      const layCovStr = layC
        ? `**\`${layC.line.toFixed(2)}%\`** / \`${layC.branch.toFixed(2)}%\` / \`${layC.funcs.toFixed(2)}%\``
        : `\`: >= 95%\``;
      const arCovStr = arC
        ? `**\`${arC.line.toFixed(2)}%\`** / \`${arC.branch.toFixed(2)}%\` / \`${arC.funcs.toFixed(2)}%\``
        : `\`>= 95%\``;

      anyMutated =
        applyRule(
          layarDoc,
          /^\| \*\*`lmnop\/lay`\*\* .*$/m,
          `| **\`lmnop/lay\`** | Browser / DOM (\`<lay-ar>\`) | \`src/dom.js\`, \`src/op.js\`, \`src/a11y.js\` | **\`0\`** | **\`${sizes.lay.brotli.toLocaleString()} B\`** (\`<= ${budgets.lay.toLocaleString()} B\`) | ${layCovStr} |`,
          "lmnop/lay summary row",
          write,
          false,
        ) || anyMutated;

      anyMutated =
        applyRule(
          layarDoc,
          /^\| \*\*`lmnop\/ar`\*\* .*$/m,
          `| **\`lmnop/ar\`** | Any JS runtime (Browser, Workers, Node) | \`src/op.js\` (**\`0\`** DOM) | **\`0\`** | **\`${sizes.ar.brotli.toLocaleString()} B\`** (\`<= ${budgets.ar.toLocaleString()} B\`) | ${arCovStr} |`,
          "lmnop/ar summary row",
          write,
          false,
        ) || anyMutated;

      anyMutated =
        applyRule(
          layarDoc,
          /^\| \*\*`lmnop\/layar`\*\* .*$/m,
          `| **\`lmnop/layar\`** | Browser / DOM (barrel re-export) | \`lay.js\` + \`ar.js\` | Barrel only | **\`${sizes.layar.brotli.toLocaleString()} B\`** (\`<= ${budgets.layar.toLocaleString()} B\`) | Covered via \`lay\` + \`ar\` |`,
          "lmnop/layar summary row",
          write,
          true,
        ) || anyMutated;

      const layBenchCov = layC
        ? `\`${layC.line.toFixed(2)}%\` / \`${layC.branch.toFixed(2)}%\` / \`${layC.funcs.toFixed(2)}%\` (CDP)`
        : `\`>= 95%\` (CDP)`;
      const arBenchCov = arC
        ? `\`${arC.line.toFixed(2)}%\` / \`${arC.branch.toFixed(2)}%\` / \`${arC.funcs.toFixed(2)}%\` (Node)`
        : `\`>= 95%\` (Node)`;

      anyMutated =
        applyRule(
          layarDoc,
          /^\| `lmnop\/lay` \(`layar\/src\/lay\.js`\)\s*\| .+$/m,
          `| \`lmnop/lay\` (\`layar/src/lay.js\`) | \`${sizes.lay.minified.toLocaleString()} B\` | \`${sizes.lay.gzip.toLocaleString()} B\` | **\`${sizes.lay.brotli.toLocaleString()} B\`** | \`<= ${budgets.lay.toLocaleString()} B\` | ${layBenchCov} |`,
          "lay budget table row",
          write,
          false,
        ) || anyMutated;

      anyMutated =
        applyRule(
          layarDoc,
          /^\| `lmnop\/ar` \(`layar\/src\/ar\.js`\)\s*\| .+$/m,
          `| \`lmnop/ar\` (\`layar/src/ar.js\`) | \`${sizes.ar.minified.toLocaleString()} B\` | \`${sizes.ar.gzip.toLocaleString()} B\` | **\`${sizes.ar.brotli.toLocaleString()} B\`** | \`<= ${budgets.ar.toLocaleString()} B\` | ${arBenchCov} |`,
          "ar budget table row",
          write,
          false,
        ) || anyMutated;

      anyMutated =
        applyRule(
          layarDoc,
          /^\| `lmnop\/layar` \(`layar\/src\/layar\.js`\)\s*\| .+$/m,
          `| \`lmnop/layar\` (\`layar/src/layar.js\`) | \`${sizes.layar.minified.toLocaleString()} B\` | \`${sizes.layar.gzip.toLocaleString()} B\` | **\`${sizes.layar.brotli.toLocaleString()} B\`** | \`<= ${budgets.layar.toLocaleString()} B\` | Combined barrel (\`lay\` + \`ar\`) |`,
          "layar budget table row",
          write,
          true,
        ) || anyMutated;
    }
  }

  // 5. davis/README.md badges & per-module Brotli/Coverage rows
  const davisDoc = findDoc("davis/README.md");
  if (davisDoc) {
    if (sizes) {
      const expectedDavisBrotli =
        `[![Brotli](https://img.shields.io/badge/brotli-` +
        `${formatFixedKB(sizes.da.brotli)}KB%20da%20%7C%20` +
        `${formatFixedKB(sizes.vis.brotli)}KB%20vis%20%7C%20` +
        `${formatFixedKB(sizes.davis.brotli)}KB%20davis-brightgreen)](#benchmarks-coverage--bundle-budgets)`;
      anyMutated =
        applyRule(
          davisDoc,
          /\[!\[Brotli\]\([^)]+\)\]\(#benchmarks-coverage--bundle-budgets\)/,
          expectedDavisBrotli,
          "Brotli badge",
          write,
          true,
        ) || anyMutated;
    }

    const daMean = formatCovMean(cov.node, (k) => /^(?:davis\/src\/)?da(?:-|\.js$)/.test(k));
    const visMean = formatCovMean(cov.cdp, (k) => k.startsWith("davis/src/vis"));
    if (daMean && visMean) {
      const expectedDavisCovBadge =
        `[![V8 Coverage](https://img.shields.io/badge/V8%20coverage-` +
        `${encodeURIComponent(daMean)}%20da%20%7C%20${encodeURIComponent(visMean)}%20vis-brightgreen)](../QUALITY.md)`;
      anyMutated =
        applyRule(
          davisDoc,
          /\[!\[V8 Coverage\]\([^)]+\)\]\(\.\.\/QUALITY\.md\)/,
          expectedDavisCovBadge,
          "V8 Coverage badge",
          write,
          false,
        ) || anyMutated;
    } else if (visMean) {
      const expectedDavisCovBadge =
        `[![V8 Coverage](https://img.shields.io/badge/V8%20coverage-` +
        `%3E%3D95%25%20da%20%7C%20${encodeURIComponent(visMean)}%20vis-brightgreen)](../QUALITY.md)`;
      anyMutated =
        applyRule(
          davisDoc,
          /\[!\[V8 Coverage\]\([^)]+\)\]\(\.\.\/QUALITY\.md\)/,
          expectedDavisCovBadge,
          "V8 Coverage badge",
          write,
          false,
        ) || anyMutated;
    }

    if (sizes) {
      const daRange = formatCovRange(cov.node, (k) => /^(?:davis\/src\/)?da(?:-|\.js$)/.test(k), 2);
      const visRange = formatCovRange(cov.cdp, (k) => k.startsWith("davis/src/vis"), 2);

      anyMutated =
        applyRule(
          davisDoc,
          /^\| \*\*`lmnop\/da`\*\* .*$/m,
          `| **\`lmnop/da\`** | Any JS runtime (Browser, Workers, Node) | \`src/op.js\` (**\`0\`** DOM) | **\`0\`** | **\`${sizes.da.brotli.toLocaleString()} B\`** (\`<= ${budgets.da.toLocaleString()} B\`) | **\`${daRange ?? ">= 95.00%"}\`** (Node V8) |`,
          "lmnop/da summary row",
          write,
          false,
        ) || anyMutated;

      anyMutated =
        applyRule(
          davisDoc,
          /^\| \*\*`lmnop\/vis`\*\* .*$/m,
          `| **\`lmnop/vis\`** | Browser / DOM (\`<da-vis>\`) | \`src/dom.js\`, \`src/a11y.js\` | **\`0\`** | **\`${sizes.vis.brotli.toLocaleString()} B\`** (\`<= ${budgets.vis.toLocaleString()} B\`) | **\`${visRange ?? ">= 95.00%"}\`** (CDP V8) |`,
          "lmnop/vis summary row",
          write,
          false,
        ) || anyMutated;

      anyMutated =
        applyRule(
          davisDoc,
          /^\| \*\*`lmnop\/davis`\*\* .*$/m,
          `| **\`lmnop/davis\`** | Browser / DOM (barrel re-export) | \`da.js\` + \`vis.js\` | Barrel only | **\`${sizes.davis.brotli.toLocaleString()} B\`** (\`<= ${budgets.davis.toLocaleString()} B\`) | Covered via \`da\` + \`vis\` |`,
          "lmnop/davis summary row",
          write,
          true,
        ) || anyMutated;

      anyMutated =
        applyRule(
          davisDoc,
          /^\| `lmnop\/da` \(`davis\/src\/da\.js`\)\s*\| .+$/m,
          `| \`lmnop/da\` (\`davis/src/da.js\`) | \`${sizes.da.minified.toLocaleString()} B\` | \`${sizes.da.gzip.toLocaleString()} B\` | **\`${sizes.da.brotli.toLocaleString()} B\`** | \`<= ${budgets.da.toLocaleString()} B\` | \`${daRange ?? ">= 95.00%"}\` (\`da*.js\` Node) |`,
          "da budget table row",
          write,
          false,
        ) || anyMutated;

      anyMutated =
        applyRule(
          davisDoc,
          /^\| `lmnop\/vis` \(`davis\/src\/vis\.js`\)\s*\| .+$/m,
          `| \`lmnop/vis\` (\`davis/src/vis.js\`) | \`${sizes.vis.minified.toLocaleString()} B\` | \`${sizes.vis.gzip.toLocaleString()} B\` | **\`${sizes.vis.brotli.toLocaleString()} B\`** | \`<= ${budgets.vis.toLocaleString()} B\` | \`${visRange ?? ">= 95.00%"}\` (\`vis*.js\` CDP) |`,
          "vis budget table row",
          write,
          false,
        ) || anyMutated;

      anyMutated =
        applyRule(
          davisDoc,
          /^\| `lmnop\/davis` \(`davis\/src\/davis\.js`\)\s*\| .+$/m,
          `| \`lmnop/davis\` (\`davis/src/davis.js\`) | \`${sizes.davis.minified.toLocaleString()} B\` | \`${sizes.davis.gzip.toLocaleString()} B\` | **\`${sizes.davis.brotli.toLocaleString()} B\`** | \`<= ${budgets.davis.toLocaleString()} B\` | Combined barrel (\`da\` + \`vis\`) |`,
          "davis budget table row",
          write,
          true,
        ) || anyMutated;

      anyMutated =
        applyRule(
          davisDoc,
          /`[\d.]+ KB` standalone `da` in Workers\/Node; `[\d.]+ KB` standalone `vis`/,
          `\`${formatFixedKB(sizes.da.brotli)} KB\` standalone \`da\` in Workers/Node; \`${formatFixedKB(sizes.vis.brotli)} KB\` standalone \`vis\``,
          "Rationale standalone KB",
          write,
          true,
        ) || anyMutated;
    }
  }

  return anyMutated;
}

/** @param {{ write: boolean, requireAllBenchmarks: boolean }} opts */
export function syncReadme({ write, requireAllBenchmarks }) {
  const fragDir = ensureFragmentsDir();
  generateRepoFragments();

  const budgets = readCanonicalBudgets();
  syncExertBudgets(budgets, write);

  if (!existsSync(README_PATH)) {
    throw new Error("Missing README.md at repository root.");
  }

  const markerRe = /<!--\s*([a-z0-9._-]+\.md)\s*-->([\s\S]*?)<!--\s*\/\1\s*-->/g;
  const docs = [
    {
      name: "README.md",
      path: README_PATH,
      content: readFileSync(README_PATH, "utf8"),
      mutated: false,
    },
    ...(existsSync(QUALITY_PATH)
      ? [
          {
            name: "QUALITY.md",
            path: QUALITY_PATH,
            content: readFileSync(QUALITY_PATH, "utf8"),
            mutated: false,
          },
        ]
      : []),
    ...EXTRA_DOCS.filter((rel) => existsSync(resolve(ROOT, rel))).map((rel) => ({
      name: rel,
      path: resolve(ROOT, rel),
      content: readFileSync(resolve(ROOT, rel), "utf8"),
      mutated: false,
    })),
  ];

  const sizes = readActualSizes();
  const cov = readCoverageStats();
  let mutated = syncDocMetadata(docs, budgets, sizes, cov, write);

  /** @type {Set<string>} */
  const allMarkers = new Set();
  for (const doc of docs) {
    for (const m of doc.content.matchAll(markerRe)) {
      allMarkers.add(m[1]);
    }
  }

  const diskFragments = readdirSync(fragDir).filter((f) => f.endsWith(".md"));
  for (const file of diskFragments) {
    if (file === "unit-cover-node.md" && !allMarkers.has(file)) continue;
    if (!allMarkers.has(file)) {
      throw new Error(
        `[X08] Fragment "${file}" exists in fragments/ but no tracked README/QUALITY doc has a <!-- ${file} --><!-- /${file} --> marker.`,
      );
    }
  }

  let totalVerified = 0;
  for (const doc of docs) {
    /** @type {Set<string>} */
    const docMarkers = new Set();
    for (const m of doc.content.matchAll(markerRe)) docMarkers.add(m[1]);
    totalVerified += docMarkers.size;

    for (const markerName of docMarkers) {
      const fragPath = resolve(fragDir, markerName);
      const exists = existsSync(fragPath);

      if (!exists) {
        if (requireAllBenchmarks) {
          throw new Error(
            `[X08] Missing fragment "${markerName}". Run "npm run bench" before committing.`,
          );
        }
        const blockMatch = doc.content.match(
          new RegExp(
            `<!--\\s*${markerName.replace(/\./g, "\\.")}\\s*-->([\\s\\S]*?)<!--\\s*/${markerName.replace(/\./g, "\\.")}\\s*-->`,
          ),
        );
        if (!blockMatch?.[1]?.trim()) {
          throw new Error(`[X08] Empty marker <!-- ${markerName} --> in ${doc.name}.`);
        }
        continue;
      }

      const body = readFileSync(fragPath, "utf8").trim();
      if (!body) {
        throw new Error(
          `[X08] Fragment "${markerName}" is empty (benchmark in progress or failed). Run the benchmark first.`,
        );
      }

      const expectedBlock = `<!-- ${markerName} -->\n${body}\n<!-- /${markerName} -->`;
      if (doc.content.includes(expectedBlock)) {
        continue;
      }

      const isDeterministic =
        markerName.startsWith("doc-") ||
        (markerName.startsWith("unit-") &&
          markerName !== "unit-cover-cdp.md" &&
          markerName !== "unit-cover-node.md") ||
        markerName === "bench-size.md";
      if (!write && !isDeterministic) {
        continue;
      }

      if (!write) {
        throw new Error(
          `[X08] ${doc.name} marker <!-- ${markerName} --> is out of sync with fragments/${markerName}. Run "npm run sync".`,
        );
      }

      const replaceRe = new RegExp(
        `<!--\\s*${markerName.replace(/\./g, "\\.")}\\s*-->[\\s\\S]*?<!--\\s*/${markerName.replace(/\./g, "\\.")}\\s*-->`,
      );
      doc.content = doc.content.replace(replaceRe, () => expectedBlock);
      doc.mutated = true;
      mutated = true;
    }

    if (doc.mutated) {
      const formatted = execFileSync(BIOME_BIN, ["format", `--stdin-file-path=${doc.path}`], {
        input: doc.content,
        encoding: "utf8",
      });
      writeFileSync(doc.path, formatted, "utf8");
      console.log(`[sync-readme] updated ${doc.name} from fragments/*.md`);
    }
  }

  if (!mutated) {
    console.log(`[sync-readme] OK — ${totalVerified} markers verified.`);
  }
  return mutated;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const write = process.argv.includes("--write");
  const requireAllBenchmarks = process.argv.includes("--strict") || write;
  syncReadme({ write, requireAllBenchmarks });
}

/**
 * Replace named <!-- marker -->...<!-- /marker --> blocks inside a target markdown file.
 * @param {string} filePath
 * @param {Record<string, string>} blocks
 */
export function syncFileMarkers(filePath, blocks) {
  let content = readFileSync(filePath, "utf8");
  for (const [marker, body] of Object.entries(blocks)) {
    const openTag = `<!-- ${marker} -->`;
    const closeTag = `<!-- /${marker} -->`;
    const startIdx = content.indexOf(openTag);
    const endIdx = content.indexOf(closeTag);
    if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
      throw new Error(`Missing or malformed markers ${openTag} ... ${closeTag} in ${filePath}`);
    }
    const before = content.slice(0, startIdx + openTag.length);
    const after = content.slice(endIdx);
    content = `${before}\n${body.trim()}\n${after}`;
  }
  const formatted = execFileSync(BIOME_BIN, ["format", `--stdin-file-path=${filePath}`], {
    input: content,
    encoding: "utf8",
  });
  writeFileSync(filePath, formatted);
}
