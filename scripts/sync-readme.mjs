// @ts-check
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDefinitions } from "./parser-definition.mjs";

const ROOT = process.cwd();
const README_PATH = resolve(ROOT, "README.md");
const QUALITY_PATH = resolve(ROOT, "QUALITY.md");
const EXERT_PATH = resolve(ROOT, ".exert.jsonl");
const SIZE_SCRIPT_PATH = resolve(ROOT, "tests/node-all-size.bench.mjs");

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
    dom: pick("dom"),
    op: pick("op"),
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
    "doc-exports.md",
    renderMarkdownTable(["Import Specifier", "Runtime Entry", "Type Declarations"], exportRows),
  );

  /** @type {Array<[string, string[]]>} */
  const defGroups = [
    ["doc-definitions-lmnop.md", ["src/dom.d.ts", "src/op.d.ts", "src/ssr.d.ts"]],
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

  const scriptsObj = /** @type {Record<string, string>} */ (pkg.scripts ?? {});
  const scriptRows = Object.entries(scriptsObj).map(([name, cmd]) => ({
    Script: name === "prepare" ? "`npm install` (`prepare`)" : `\`npm run ${name}\``,
    Command: `\`${cmd}\``,
  }));
  writeFragment("doc-scripts.md", renderMarkdownTable(["Script", "Command"], scriptRows));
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

    for (const m of content.matchAll(cdpUnitRe)) {
      const name = m[1].trim();
      buckets[`unit-${domain}-${cdpSub}.md`].push({
        Runtime: "CDP",
        Category: categorize(name),
        "Verified Case": name,
      });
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
  const expectedRule = `Minified+brotli bundles must stay <= ${budgets.lmnop} B (lmnop), <= ${budgets.dom} B (dom), <= ${budgets.op} B (op), <= ${budgets.layar} B (layar), <= ${budgets.lay} B (lay), and <= ${budgets.ar} B (ar) with external source maps under node_modules/.cache/lmnop/bundle/.`;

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

  const expectedBadge = `[![Brotli Budgets](https://img.shields.io/badge/brotli-%3C%3D${formatKB(budgets.dom)}%20dom%20%7C%20%3C%3D${formatKB(budgets.op)}%20op%20%7C%20%3C%3D${formatKB(budgets.layar)}%20layar-brightgreen)](#1-bundle-size-breakdown-bench-sizemd)`;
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

  const expectedX03 = `- **\`X03\` Brotli Budgets & External Maps:** \`lmnop <= ${budgets.lmnop.toLocaleString()} B\`, \`dom <= ${budgets.dom.toLocaleString()} B\`, \`op <= ${budgets.op.toLocaleString()} B\`, \`layar <= ${budgets.layar.toLocaleString()} B\`, \`lay <= ${budgets.lay.toLocaleString()} B\`, \`ar <= ${budgets.ar.toLocaleString()} B\` (minified + Brotli Q11) with external \`.map\` files under \`node_modules/.cache/lmnop/bundle/\`.`;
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
  const docs = [
    { name: "README.md", path: README_PATH, content: readme, mutated },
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
  ];

  /** @type {Set<string>} */
  const allMarkers = new Set();
  for (const doc of docs) {
    for (const m of doc.content.matchAll(markerRe)) {
      allMarkers.add(m[1]);
    }
  }

  const diskFragments = readdirSync(fragDir).filter((f) => f.endsWith(".md"));
  for (const file of diskFragments) {
    if (!allMarkers.has(file)) {
      throw new Error(
        `[X08] Fragment "${file}" exists in fragments/ but neither README.md nor QUALITY.md has a <!-- ${file} --><!-- /${file} --> marker.`,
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
            `[X08] Missing fragment "${markerName}". Run "npm run bench:all" before committing.`,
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
        (markerName.startsWith("unit-") && markerName !== "unit-cover-cdp.md") ||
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
      writeFileSync(doc.path, doc.content, "utf8");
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
