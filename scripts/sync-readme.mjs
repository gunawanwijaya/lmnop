// @ts-check
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDefinitions } from "./parser-definition.mjs";
import { CACHE_ROOT, ensureFragmentsDir, FRAGMENTS_DIR } from "./paths.mjs";

const ROOT = process.cwd();
const README_PATH = resolve(ROOT, "README.md");
const EXERT_PATH = resolve(ROOT, ".exert.jsonl");
const SIZE_SCRIPT_PATH = resolve(ROOT, "tests/node-all-size.bench.mjs");

export { CACHE_ROOT, ensureFragmentsDir, FRAGMENTS_DIR };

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

/** @param {string | number} val */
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
    if (!m) throw new Error(`[X08] Missing budget for "${name}" in tests/node-all-size.bench.mjs.`);
    return Number(m[1]);
  };
  return {
    lmn: pick("lmn"),
    op: pick("op"),
    ssr: pick("ssr"),
    lmnop: pick("lmnop"),
    lay: pick("lay"),
    ar: pick("ar"),
    layar: pick("layar"),
  };
}

/** @param {number} bytes */
function formatKB(bytes) {
  return `${Number((bytes / 1000).toFixed(2))}KB`;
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
    "exports.md",
    renderMarkdownTable(["Import Specifier", "Runtime Entry", "Type Declarations"], exportRows),
  );

  const kernelDts = readFileSync(resolve(ROOT, "src/lmnop.d.ts"), "utf8");
  writeFragment(
    "definitions.md",
    renderMarkdownTable(
      ["Symbol", "Kind", "Signature", "Description"],
      parseDefinitions(kernelDts, "src/lmnop.d.ts"),
    ),
  );

  const layarDtsPath = resolve(ROOT, "layar/src/layar.d.ts");
  if (existsSync(layarDtsPath)) {
    const layarDts = readFileSync(layarDtsPath, "utf8");
    writeFragment(
      "definitions-layar.md",
      renderMarkdownTable(
        ["Symbol", "Kind", "Signature", "Description"],
        parseDefinitions(layarDts, "layar/src/layar.d.ts"),
      ),
    );
  }

  const scriptsObj = /** @type {Record<string, string>} */ (pkg.scripts ?? {});
  const scriptRows = Object.entries(scriptsObj).map(([name, cmd]) => ({
    Script: name === "prepare" ? "`npm install` (`prepare`)" : `\`npm run ${name}\``,
    Command: `\`${cmd}\``,
  }));
  writeFragment("scripts.md", renderMarkdownTable(["Script", "Command"], scriptRows));
}

/**
 * @param {ReturnType<typeof readCanonicalBudgets>} budgets
 * @param {boolean} write
 */
function syncExertBudgets(budgets, write) {
  if (!existsSync(EXERT_PATH)) return false;
  const raw = readFileSync(EXERT_PATH, "utf8");
  const lines = raw.trim().split("\n");
  const expectedRule = `Minified+brotli bundles must stay <= ${budgets.lmnop} B (lmnop), <= ${budgets.lmn} B (lmn), <= ${budgets.op} B (op), <= ${budgets.ssr} B (ssr), <= ${budgets.layar} B (layar), <= ${budgets.lay} B (lay), and <= ${budgets.ar} B (ar) with external source maps under node_modules/.cache/lmnop/bundle/.`;

  let changed = false;
  const nextLines = lines.map((line) => {
    const obj = JSON.parse(line);
    if (obj.id === "X03" && obj.rule !== expectedRule) {
      if (!write) {
        throw new Error(
          `[X08] .exert.jsonl X03 rule is out of sync with tests/node-all-size.bench.mjs budgets. Run "npm run sync".`,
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
    console.log(
      "[sync-readme] updated .exert.jsonl X03 budgets from tests/node-all-size.bench.mjs",
    );
  }
  return changed;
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
  let readme = readFileSync(README_PATH, "utf8");
  let mutated = false;

  const expectedBadge = `[![Brotli Budgets](https://img.shields.io/badge/brotli-%3C%3D${formatKB(budgets.lmn)}%20lmn%20%7C%20%3C%3D${formatKB(budgets.op)}%20op%20%7C%20%3C%3D${formatKB(budgets.ssr)}%20ssr%20%7C%20%3C%3D${formatKB(budgets.layar)}%20layar-brightgreen)](#1-bundle-size-breakdown-bench-sizemd)`;
  const badgeRe = /\[!\[Brotli Budgets\]\([^)]+\)\]\(#1-bundle-size-breakdown-bench-sizemd\)/;
  if (badgeRe.test(readme) && !readme.includes(expectedBadge)) {
    if (!write) {
      throw new Error(
        `[X08] README.md Brotli Budgets badge is out of sync with tests/node-all-size.bench.mjs. Run "npm run sync".`,
      );
    }
    readme = readme.replace(badgeRe, expectedBadge);
    mutated = true;
  }

  const expectedX03 = `- **\`X03\` Brotli Budgets & External Maps:** \`lmnop <= ${budgets.lmnop.toLocaleString()} B\`, \`lmn <= ${budgets.lmn.toLocaleString()} B\`, \`op <= ${budgets.op.toLocaleString()} B\`, \`ssr <= ${budgets.ssr.toLocaleString()} B\`, \`layar <= ${budgets.layar.toLocaleString()} B\`, \`lay <= ${budgets.lay.toLocaleString()} B\`, \`ar <= ${budgets.ar.toLocaleString()} B\` (minified + Brotli Q11) with external \`.map\` files under \`node_modules/.cache/lmnop/bundle/\`.`;
  const x03Re = /^- \*\*`X03` Brotli Budgets & External Maps:\*\* .+$/m;
  if (x03Re.test(readme) && !readme.includes(expectedX03)) {
    if (!write) {
      throw new Error(
        `[X08] README.md X03 Brotli Budgets line is out of sync with tests/node-all-size.bench.mjs. Run "npm run sync".`,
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

    const isDeterministic =
      markerName === "exports.md" ||
      markerName === "definitions.md" ||
      markerName === "definitions-layar.md" ||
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
