// @ts-check
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDefinitions } from "./parser-definition.mjs";

const ROOT = process.cwd();
const README_PATH = resolve(ROOT, "README.md");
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
 * Safely format a Markdown table cell for GFM:
 * - Converts inline `` `code` `` spans containing `|` into `<code>...</code>` with `&#124;`
 *   so GFM does not split the table cell or display a literal `\|` backslash inside code.
 * - Escapes any remaining bare `|` outside code spans.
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
 * Sync or check `README.md` against `node_modules/.cache/lmnop/fragments/*.md`.
 * @param {{ write: boolean, requireAllBenchmarks: boolean }} opts
 */
export function syncReadme({ write, requireAllBenchmarks }) {
  const fragDir = ensureFragmentsDir();
  generateRepoFragments();

  if (!existsSync(README_PATH)) {
    throw new Error("Missing README.md at repository root.");
  }
  let readme = readFileSync(README_PATH, "utf8");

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

  let mutated = false;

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
