// @ts-check
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDefinitions } from "./parser-definition.mjs";

const ROOT = process.cwd();
const README_PATH = resolve(ROOT, "README.md");
const EXERT_PATH = resolve(ROOT, ".exert.jsonl");
const SIZE_SCRIPT_PATH = resolve(ROOT, "tests/bench-size.mjs");
export const CACHE_ROOT = resolve(ROOT, "node_modules/.cache/lmnop");
export const FRAGMENTS_DIR = resolve(CACHE_ROOT, "fragments");

export function ensureFragmentsDir() {
  mkdirSync(FRAGMENTS_DIR, { recursive: true });
  return FRAGMENTS_DIR;
}

/**
 * Truncate `<filename>` inside `fragments/` at the start of a benchmark run
 * so an interrupted or crashed run leaves an empty file that `pre-commit` rejects.
 * @param {string} filename
 */
export function beginFragment(filename) {
  const dir = ensureFragmentsDir();
  writeFileSync(resolve(dir, filename), "", "utf8");
}

/**
 * Format Markdown snippet canonically with Biome and write `fragments/<filename>`.
 * @param {string} filename
 * @param {string} markdown
 */
export function writeFragment(filename, markdown) {
  const dir = ensureFragmentsDir();
  const biomeBin = resolve(
    ROOT,
    process.platform === "win32" ? "node_modules/.bin/biome.cmd" : "node_modules/.bin/biome",
  );
  const formatted = execFileSync(biomeBin, ["format", `--stdin-file-path=${filename}`], {
    input: `${markdown.trim()}\n`,
    encoding: "utf8",
  }).trim();
  writeFileSync(resolve(dir, filename), `${formatted}\n`, "utf8");
}

/**
 * Safely format a Markdown table cell for GFM.
 * @param {string | number} val
 * @returns {string}
 */
function escapeCell(val) {
  const singleLine = String(val ?? "")
    .replace(/\r?\n/g, " ")
    .replace(/\\\|/g, "|");

  return singleLine
    .split(/(`[^`]+`)/g)
    .map((part) => {
      if (part.startsWith("`") && part.endsWith("`")) {
        const inner = part.slice(1, -1);
        if (!inner.includes("|")) return part;
        return `<code>${inner
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/\|/g, "&#124;")}</code>`;
      }
      return part.replace(/\|/g, "\\|");
    })
    .join("");
}

/**
 * Render an array of row objects into a Markdown pipe table.
 * @param {string[]} columns
 * @param {Array<Record<string, string | number>>} rows
 * @param {Array<"left" | "right">} [align]
 * @returns {string}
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

/**
 * Parse canonical Brotli byte budgets from `tests/bench-size.mjs`.
 * @returns {{ lmn: number, op: number, ssr: number, index: number }}
 */
function readCanonicalBudgets() {
  const src = readFileSync(SIZE_SCRIPT_PATH, "utf8");
  const maxMatch = src.match(/MAX_BROTLI_BYTES\s*=\s*(\d+)/);
  const lmnMatch = src.match(/name:\s*"lmn"[\s\S]*?budget:\s*(\d+)/);
  const opMatch = src.match(/name:\s*"op"[\s\S]*?budget:\s*(\d+)/);
  const ssrMatch = src.match(/name:\s*"ssr"[\s\S]*?budget:\s*(\d+)/);
  if (!maxMatch || !lmnMatch || !opMatch || !ssrMatch) {
    throw new Error("[X08] Could not parse Brotli budgets from tests/bench-size.mjs.");
  }
  return {
    lmn: Number(lmnMatch[1]),
    op: Number(opMatch[1]),
    ssr: Number(ssrMatch[1]),
    index: Number(maxMatch[1]),
  };
}

/** @param {number} bytes */
function formatKB(bytes) {
  return `${Number((bytes / 1000).toFixed(2))}KB`;
}

function generateRepoFragments() {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));

  // 1. exports.md (from package.json "exports")
  const exportRows = Object.entries(pkg.exports ?? {}).map(([subpath, target]) => {
    const spec = subpath === "." ? pkg.name : `${pkg.name}/${subpath.slice(2)}`;
    const imp = typeof target === "string" ? target : target.import;
    const types = typeof target === "string" ? "—" : target.types;
    return {
      "Import Specifier": `\`${spec}\``,
      "Runtime Entry": `\`${imp}\``,
      "Type Declarations": `\`${types}\``,
    };
  });
  writeFragment(
    "exports.md",
    renderMarkdownTable(["Import Specifier", "Runtime Entry", "Type Declarations"], exportRows),
  );

  // 2. definitions.md (via scripts/parser-definition.mjs)
  const dtsText = readFileSync(resolve(ROOT, "src/index.d.ts"), "utf8");
  const defRows = parseDefinitions(dtsText);
  writeFragment(
    "definitions.md",
    renderMarkdownTable(["Symbol", "Kind", "Signature", "Description"], defRows),
  );

  // 3. scripts.md (from package.json "scripts")
  const scriptsObj = /** @type {Record<string, string>} */ (pkg.scripts ?? {});
  const scriptRows = Object.entries(scriptsObj).map(([name, cmd]) => ({
    Script: name === "prepare" ? "`npm install` (`prepare`)" : `\`npm run ${name}\``,
    Command: `\`${cmd}\``,
  }));
  writeFragment("scripts.md", renderMarkdownTable(["Script", "Command"], scriptRows));
}

/**
 * Sync or verify `.exert.jsonl` X03 rule against `tests/bench-size.mjs` budgets.
 * @param {{ lmn: number, op: number, ssr: number, index: number }} budgets
 * @param {boolean} write
 */
function syncExertBudgets(budgets, write) {
  if (!existsSync(EXERT_PATH)) return false;
  const raw = readFileSync(EXERT_PATH, "utf8");
  const lines = raw.trim().split("\n");
  const expectedRule = `Minified+brotli bundles must stay <= ${budgets.index} B (index), <= ${budgets.lmn} B (lmn), <= ${budgets.op} B (op), and <= ${budgets.ssr} B (ssr) with external source maps under node_modules/.cache/lmnop/bundle/.`;

  let changed = false;
  const nextLines = lines.map((line) => {
    const obj = JSON.parse(line);
    if (obj.id === "X03" && obj.rule !== expectedRule) {
      if (!write) {
        throw new Error(
          `[X08] .exert.jsonl X03 rule is out of sync with tests/bench-size.mjs budgets. Run "npm run sync".`,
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
    console.log("[sync-readme] updated .exert.jsonl X03 budgets from tests/bench-size.mjs");
  }
  return changed;
}

/**
 * Sync or check `README.md` and `.exert.jsonl` against `tests/bench-size.mjs` and `fragments/*.md`.
 * @param {{ write: boolean, requireAllBenchmarks: boolean }} opts
 */
export function syncReadme({ write, requireAllBenchmarks }) {
  const fragDir = ensureFragmentsDir();
  generateRepoFragments();

  const budgets = readCanonicalBudgets();
  syncExertBudgets(budgets, write);

  if (!existsSync(README_PATH)) {
    throw new Error("Missing README.md at repository root.");
  }
  let readme = readFileSync(README_PATH, "utf8");
  let mutated = false;

  // Sync Brotli Budgets badge in README.md
  const expectedBadge = `[![Brotli Budgets](https://img.shields.io/badge/brotli-%3C%3D${formatKB(budgets.lmn)}%20lmn%20%7C%20%3C%3D${formatKB(budgets.op)}%20op%20%7C%20%3C%3D${formatKB(budgets.ssr)}%20ssr-brightgreen)](#1-bundle-size-breakdown-bench-sizemd)`;
  const badgeRe = /\[!\[Brotli Budgets\]\([^)]+\)\]\(#1-bundle-size-breakdown-bench-sizemd\)/;
  if (badgeRe.test(readme) && !readme.includes(expectedBadge)) {
    if (!write) {
      throw new Error(
        `[X08] README.md Brotli Budgets badge is out of sync with tests/bench-size.mjs. Run "npm run sync".`,
      );
    }
    readme = readme.replace(badgeRe, expectedBadge);
    mutated = true;
  }

  // Sync X03 bullet in README.md
  const expectedX03 = `- **\`X03\` Brotli Budgets & External Maps:** \`index <= ${budgets.index.toLocaleString()} B\`, \`lmn <= ${budgets.lmn.toLocaleString()} B\`, \`op <= ${budgets.op.toLocaleString()} B\`, \`ssr <= ${budgets.ssr.toLocaleString()} B\` (minified + Brotli Q11) with external \`.map\` files under \`node_modules/.cache/lmnop/bundle/\`.`;
  const x03Re = /^- \*\*`X03` Brotli Budgets & External Maps:\*\* .+$/m;
  if (x03Re.test(readme) && !readme.includes(expectedX03)) {
    if (!write) {
      throw new Error(
        `[X08] README.md X03 Brotli Budgets line is out of sync with tests/bench-size.mjs. Run "npm run sync".`,
      );
    }
    readme = readme.replace(x03Re, expectedX03);
    mutated = true;
  }

  const markerRe = /<!--\s*([a-z0-9._-]+\.md)\s*-->([\s\S]*?)<!--\s*\/\1\s*-->/g;
  /** @type {Set<string>} */
  const readmeMarkers = new Set();
  for (const m of readme.matchAll(markerRe)) {
    readmeMarkers.add(m[1]);
  }

  const diskFragments = readdirSync(fragDir).filter((f) => f.endsWith(".md"));
  for (const file of diskFragments) {
    if (!readmeMarkers.has(file)) {
      throw new Error(
        `[X08] Fragment "${file}" exists in fragments/ but README.md has no <!-- ${file} --><!-- /${file} --> marker.`,
      );
    }
  }

  for (const markerName of readmeMarkers) {
    const fragPath = resolve(fragDir, markerName);
    const exists = existsSync(fragPath);

    if (!exists) {
      if (requireAllBenchmarks) {
        throw new Error(
          `[X08] Missing fragment "${markerName}". Run "npm run bench:all" before committing.`,
        );
      }
      const blockMatch = readme.match(
        new RegExp(`<!--\\s*${markerName}\\s*-->([\\s\\S]*?)<!--\\s*/${markerName}\\s*-->`),
      );
      if (!blockMatch?.[1]?.trim()) {
        throw new Error(`[X08] Empty marker <!-- ${markerName} --> in README.md.`);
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
    if (readme.includes(expectedBlock)) {
      continue;
    }

    // Timing benchmarks vary across machines/CI runs; in check mode, only enforce exact parity on deterministic fragments
    const isDeterministic =
      markerName === "exports.md" ||
      markerName === "definitions.md" ||
      markerName === "scripts.md" ||
      markerName === "bench-size.md";
    if (!write && !isDeterministic) {
      continue;
    }

    if (!write) {
      throw new Error(
        `[X08] README.md marker <!-- ${markerName} --> is out of sync with fragments/${markerName}. Run "npm run sync".`,
      );
    }

    const replaceRe = new RegExp(
      `<!--\\s*${markerName.replace(/\./g, "\\.")}\\s*-->[\\s\\S]*?<!--\\s*/${markerName.replace(/\./g, "\\.")}\\s*-->`,
    );
    readme = readme.replace(replaceRe, () => expectedBlock);
    mutated = true;
  }

  if (mutated) {
    writeFileSync(README_PATH, readme, "utf8");
    console.log("[sync-readme] updated README.md from fragments/*.md");
  } else {
    console.log(`[sync-readme] OK — ${readmeMarkers.size} markers verified.`);
  }
  return mutated;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const write = process.argv.includes("--write");
  const requireAllBenchmarks = process.argv.includes("--strict") || write;
  syncReadme({ write, requireAllBenchmarks });
}
