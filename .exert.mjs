// @ts-check

// ============================================================================
// .exert.mjs — Unified Policy, Build, Test, Sync, Hook & MCP Engine for lmnop
// Zero static top-level `node:*` imports so `verify-bundles` runs unmodified
// across Node >= 24, Deno 2, and Bun (JavaScriptCore).
// ============================================================================

const ESBUILD_VERSION = "0.28.2";
const EXERT_VERSION = "0.5.2";
const EXERT_REPO = "gunawanwijaya/exert";
const ESBUILD_BIN_SHA256 = /** @type {Record<string, string>} */ ({
  "linux-x64": "e1698a3d5c6c0798fee4fd3b5cc816651f460c63d390a7a26ea4beb0b1884100",
});
const EXERT_BIN_SHA256 = /** @type {Record<string, string>} */ ({
  "linux-x64": "0a5dc38dd6234ebb46357c2a72a40299f09d16e6a39ad39211bad3a4b3e767f4",
});
const ADMIN_UI_SHA256 = "01823972d254718d1dabdf61668c8a7c940961e296a6c17c5b5389b61ec688b7";

/**
 * Verify a binary/UI artifact SHA-256 digest; fail closed on mismatch or unpinned platform.
 * @param {typeof import("node:crypto")} cryptoMod
 * @param {typeof import("node:fs")} fsMod
 * @param {string} filePath
 * @param {string | undefined} expected
 * @param {string} label
 */
function assertSha256(cryptoMod, fsMod, filePath, expected, label) {
  const actual = cryptoMod.createHash("sha256").update(fsMod.readFileSync(filePath)).digest("hex");
  if (expected) {
    if (actual !== expected) {
      throw new Error(`[security] ${label} SHA-256 mismatch: expected ${expected}, got ${actual}`);
    }
    return;
  }
  if (process.env.EXERT_ALLOW_UNPINNED_BIN !== "1") {
    throw new Error(
      `[security] ${label} has no pinned SHA-256 (got ${actual}). Pin it or set EXERT_ALLOW_UNPINNED_BIN=1.`,
    );
  }
}
const KERNEL_EXTERNALS = [
  "lmn",
  "op",
  "ssr",
  "hints",
  "scheduler",
  "gesture",
  "resize",
  "template",
  "stream",
].map((k) => `--external:./${k}.min.js`);

let quietStdout = false;
/** @param {...unknown} args */
function infoLog(...args) {
  if (!quietStdout) console.info(...args);
}

/**
 * @typedef {{
 *   message: string,
 *   path?: Array<string | number>,
 *   extensions?: Record<string, unknown>,
 * }} ExertErrorItem
 *
 * @typedef {{
 *   data?: Record<string, unknown> | null,
 *   errors?: ExertErrorItem[],
 *   extensions: Record<string, unknown>,
 * }} ExertEnvelope
 *
 * @typedef {{
 *   kind: "rule",
 *   id: string,
 *   scope: string,
 *   check: string,
 *   rule: string,
 * }} ExertRuleRow
 *
 * @typedef {{
 *   kind: "bundle",
 *   name: string,
 *   spec: string,
 *   entry: string,
 *   out: string,
 *   sibling?: boolean,
 *   budget: number,
 * }} ExertBundleRow
 *
 * @typedef {{
 *   kind: "coverage",
 *   runtime: "node" | "cdp",
 *   include?: string[],
 *   file?: string,
 *   lines: number,
 *   funcs: number,
 *   branches: number,
 * }} ExertCoverageRow
 */

// ----------------------------------------------------------------------------
// 1. Runtime-Agnostic Bundle Smoke Verifier (Node, Deno, Bun)
// ----------------------------------------------------------------------------

/** @param {URL} [bundleDir] */
export async function verifyBundles(
  bundleDir = new URL("./node_modules/.cache/lmnop/bundle/", import.meta.url),
) {
  const assert = (/** @type {unknown} */ ok, /** @type {string} */ msg) => {
    if (!ok) throw new Error(`[exert:verify-bundles] ${msg}`);
  };

  const root = await import(new URL("lmnop.min.js", bundleDir).href);
  const { hints } = await import(new URL("hints.min.js", bundleDir).href);
  const { gesture } = await import(new URL("gesture.min.js", bundleDir).href);
  const schedMod = await import(new URL("scheduler.min.js", bundleDir).href);
  const sched = schedMod.scheduler ?? schedMod;
  const { op } = await import(new URL("op.min.js", bundleDir).href);
  const { ssr } = await import(new URL("ssr.min.js", bundleDir).href);
  const { ar } = await import(new URL("ar.min.js", bundleDir).href);
  const { da } = await import(new URL("da.min.js", bundleDir).href);

  assert(
    typeof root.lmn === "function" &&
      typeof root.op === "function" &&
      typeof hints === "object" &&
      typeof gesture === "function",
    "lmnop.min.js + subpath bundles export lmn, op, hints, gesture",
  );
  assert(
    sched.pressure(2) === 2 && sched.inspect().pressure === 2,
    "scheduler.min.js pressure + inspect",
  );
  assert(sched.pressure(0) === 0, "scheduler.min.js pressure reset");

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

  infoLog("[exert:verify-bundles] OK — minified bundles verified.");
  return { verified: true, bundles: 8 };
}

// ----------------------------------------------------------------------------
// 2. Pure Markdown & TypeScript .d.ts Definition Helpers
// ----------------------------------------------------------------------------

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

/** @param {string} text */
const compactCode = (text) => text.replace(/\s+/g, " ").trim();

/** @param {string | undefined} rawDoc */
function cleanJsDoc(rawDoc) {
  if (!rawDoc) return "";
  return rawDoc
    .split("\n")
    .map((line) => line.replace(/^\s*\*\s?/, "").trim())
    .filter((line) => line && !line.startsWith("@"))
    .join(" ");
}

/** @param {string} text @param {number} openIdx */
function findClosingBrace(text, openIdx) {
  let depth = 0;
  let inStr = "";
  for (let i = openIdx; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inStr) {
      if (ch === "\\") i += 1;
      else if (ch === inStr) inStr = "";
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      const end = text.indexOf("\n", i + 2);
      if (end === -1) break;
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      inStr = ch;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return text.length - 1;
}

/** @param {string} text @param {number} startIdx @param {string} target */
function scanTopLevel(text, startIdx, target) {
  let brace = 0;
  let paren = 0;
  let angle = 0;
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    const prev = text[i - 1];
    if (ch === target && brace === 0 && paren === 0 && angle === 0) return i;
    if (ch === "{") brace += 1;
    else if (ch === "}") brace = Math.max(0, brace - 1);
    else if (ch === "(") paren += 1;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "<") angle += 1;
    else if (ch === ">" && prev !== "=") angle = Math.max(0, angle - 1);
  }
  return text.length;
}

/** @param {string} blockText */
function parseInterfaceBody(blockText) {
  /** @type {string[]} */
  const summaryTokens = [];
  /** @type {Array<{ name: string, signature: string, doc: string }>} */
  const methods = [];
  /** @type {string[]} */
  const rawMembers = [];
  let start = 0;
  let brace = 0;
  let paren = 0;
  let angle = 0;
  for (let i = 0; i < blockText.length; i += 1) {
    const ch = blockText[i];
    const next = blockText[i + 1];
    const prev = blockText[i - 1];
    if (ch === "/" && next === "*") {
      const end = blockText.indexOf("*/", i + 2);
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      const end = blockText.indexOf("\n", i + 2);
      if (end === -1) break;
      i = end;
      continue;
    }
    if (ch === "{") brace += 1;
    else if (ch === "}") brace = Math.max(0, brace - 1);
    else if (ch === "(") paren += 1;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "<") angle += 1;
    else if (ch === ">" && prev !== "=") angle = Math.max(0, angle - 1);
    else if (ch === ";" && brace === 0 && paren === 0 && angle === 0) {
      rawMembers.push(blockText.slice(start, i));
      start = i + 1;
    }
  }

  for (const chunk of rawMembers) {
    const docMatch = chunk.match(/\/\*\*([\s\S]*?)\*\//);
    const doc = cleanJsDoc(docMatch?.[1]);
    const codeOnly = compactCode(
      chunk
        .replace(/\/\*\*[\s\S]*?\*\//g, "")
        .replace(/\/\/[^\n]*/g, "")
        .replace(/^\s*readonly\s+/, ""),
    );
    if (!codeOnly) continue;
    if (codeOnly.startsWith("[")) {
      summaryTokens.push("[key]");
    } else if (codeOnly.startsWith("(") || codeOnly.startsWith("<")) {
      summaryTokens.push("()");
    } else {
      const nameMatch = codeOnly.match(/^([A-Za-z0-9_$]+)\??\s*(.*)$/);
      if (!nameMatch) continue;
      const [, mName, rest] = nameMatch;
      if (rest.startsWith("(") || rest.startsWith("<")) {
        let pIdx = 0;
        if (rest.startsWith("<")) {
          let d = 0;
          for (let j = 0; j < rest.length; j += 1) {
            if (rest[j] === "<") d += 1;
            else if (rest[j] === ">" && rest[j - 1] !== "=") {
              d -= 1;
              if (d === 0) {
                pIdx = j + 1;
                break;
              }
            }
          }
        }
        const afterGen = rest.slice(pIdx).trim();
        const openP = afterGen.indexOf("(");
        let closeP = -1;
        let pd = 0;
        for (let j = openP; j < afterGen.length; j += 1) {
          if (afterGen[j] === "(") pd += 1;
          else if (afterGen[j] === ")") {
            pd -= 1;
            if (pd === 0) {
              closeP = j;
              break;
            }
          }
        }
        const params = openP !== -1 && closeP !== -1 ? afterGen.slice(openP + 1, closeP) : "";
        const ret = closeP !== -1 ? afterGen.slice(closeP + 1).replace(/^\s*:\s*/, "") : "void";
        summaryTokens.push(`${mName}()`);
        methods.push({
          name: mName,
          signature: `(${compactCode(params)}) => ${compactCode(ret)}`,
          doc,
        });
      } else {
        summaryTokens.push(mName);
      }
    }
  }
  return { summary: `{ ${[...new Set(summaryTokens)].join(", ")} }`, methods };
}

/** @param {string} srcText @param {string} [fileLabel] */
export function parseDefinitions(srcText, fileLabel = "src/lmnop.d.ts") {
  /** @type {Map<string, string>} */
  const constTypeToName = new Map();
  for (const m of srcText.matchAll(
    /export\s+(?:declare\s+)?const\s+([A-Za-z0-9_$]+)\s*:\s*([A-Za-z0-9_$]+)\s*;/g,
  )) {
    constTypeToName.set(m[2], m[1]);
  }
  /** @type {Array<{ Symbol: string, Kind: string, Signature: string, Description: string }>} */
  const rows = [];
  const topExportRe =
    /(?:\/\*\*([\s\S]*?)\*\/\s*)?export\s+(?:declare\s+)?(type|interface|const|function)\s+([A-Za-z0-9_$]+)/g;

  let match = topExportRe.exec(srcText);
  while (match !== null) {
    const doc = cleanJsDoc(match[1]);
    const kind = match[2];
    const name = match[3];
    const afterNameIdx = topExportRe.lastIndex;

    if (kind === "type") {
      const eqIdx = scanTopLevel(srcText, afterNameIdx, "=");
      const typeParams = compactCode(srcText.slice(afterNameIdx, eqIdx));
      const endIdx = scanTopLevel(srcText, eqIdx + 1, ";");
      const body = srcText.slice(eqIdx + 1, endIdx);
      rows.push({
        Symbol: `\`${name}${typeParams}\``,
        Kind: "`type`",
        Signature: `\`${compactCode(body)}\``,
        Description: doc || fileLabel,
      });
      topExportRe.lastIndex = endIdx + 1;
    } else if (kind === "interface") {
      const openIdx = scanTopLevel(srcText, afterNameIdx, "{");
      const rawHeader = compactCode(srcText.slice(afterNameIdx, openIdx));
      const headerExtra = rawHeader.startsWith("<")
        ? rawHeader.slice(0, rawHeader.lastIndexOf(">") + 1)
        : "";
      const closeIdx = findClosingBrace(srcText, openIdx);
      const inner = srcText.slice(openIdx + 1, closeIdx);
      const parsed = parseInterfaceBody(inner);
      rows.push({
        Symbol: `\`${name}${headerExtra}\``,
        Kind: "`interface`",
        Signature: `\`${parsed.summary}\``,
        Description: doc || fileLabel,
      });
      const ownerConst = constTypeToName.get(name);
      if (ownerConst) {
        for (const method of parsed.methods) {
          rows.push({
            Symbol: `\`${ownerConst}.${method.name}\``,
            Kind: "`method`",
            Signature: `\`${method.signature}\``,
            Description: method.doc || fileLabel,
          });
        }
      }
      topExportRe.lastIndex = closeIdx + 1;
    } else if (kind === "const") {
      const colonIdx = srcText.indexOf(":", afterNameIdx);
      const endIdx = scanTopLevel(srcText, colonIdx + 1, ";");
      const body = srcText.slice(colonIdx + 1, endIdx);
      rows.push({
        Symbol: `\`${name}\``,
        Kind: "`const`",
        Signature: `\`${compactCode(body)}\``,
        Description: doc || fileLabel,
      });
      topExportRe.lastIndex = endIdx + 1;
    } else if (kind === "function") {
      const endIdx = scanTopLevel(srcText, afterNameIdx, ";");
      const body = srcText.slice(afterNameIdx, endIdx);
      rows.push({
        Symbol: `\`${name}\``,
        Kind: "`function`",
        Signature: `\`${compactCode(body)}\``,
        Description: doc || fileLabel,
      });
      topExportRe.lastIndex = endIdx + 1;
    }
    match = topExportRe.exec(srcText);
  }
  return rows;
}

// ----------------------------------------------------------------------------
// 3. Lazy Node Builtins & `.exert.jsonl` Config Loader
// ----------------------------------------------------------------------------

function syncNodeBuiltins() {
  const getMod = /** @type {any} */ (globalThis).process?.getBuiltinModule;
  const fs = /** @type {typeof import("node:fs")} */ (getMod("node:fs"));
  const path = /** @type {typeof import("node:path")} */ (getMod("node:path"));
  const cp = /** @type {typeof import("node:child_process")} */ (getMod("node:child_process"));
  const root = process.cwd();
  const cacheRoot = path.resolve(root, "node_modules/.cache/lmnop");
  const binDir = path.resolve(root, "node_modules/.bin");
  const fragmentsDir = path.resolve(cacheRoot, "fragments");
  const bundleDir = path.resolve(cacheRoot, "bundle");
  const binExt = process.platform === "win32" ? ".cmd" : "";
  const biomeBin = path.resolve(binDir, `biome${binExt}`);
  const tscBin = path.resolve(binDir, `tsc${binExt}`);
  return { fs, path, cp, root, cacheRoot, binDir, fragmentsDir, bundleDir, biomeBin, tscBin };
}

async function loadNodeDeps() {
  const [crypto, fsp, http, os, util, zlib] = await Promise.all([
    import("node:crypto"),
    import("node:fs/promises"),
    import("node:http"),
    import("node:os"),
    import("node:util"),
    import("node:zlib"),
  ]);
  return { ...syncNodeBuiltins(), crypto, fsp, http, os, util, zlib };
}

export function loadExertConfig() {
  const { fs, path, root } = syncNodeBuiltins();
  const exertPath = path.resolve(root, ".exert.jsonl");
  if (!fs.existsSync(exertPath)) {
    throw new Error("Missing .exert.jsonl policy file at repository root.");
  }
  const rows = fs
    .readFileSync(exertPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line, idx) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new Error(`Malformed JSON in .exert.jsonl:${idx + 1}`);
      }
    });

  /** @type {ExertRuleRow[]} */
  const rules = rows
    .filter((r) => r.kind === "gate" || r.kind === "rule")
    .map((r) =>
      r.kind === "rule"
        ? r
        : {
            kind: "rule",
            id: String(r.id).split(".")[0].toUpperCase(),
            scope: String(r.id).split(".")[1] ?? "gate",
            check: Array.isArray(r.cmd) && r.cmd[2] === "rule" ? String(r.cmd[3]) : String(r.id),
            rule: String(r.desc ?? ""),
          },
    );
  const bundlesFact = rows.find((r) => r.kind === "fact" && r.id === "cfg_bundles");
  const covFact = rows.find((r) => r.kind === "fact" && r.id === "cfg_coverage");
  const healthFact = rows.find((r) => r.kind === "fact" && r.id === "cfg_code_health");
  /** @type {ExertBundleRow[]} */
  const bundles = Array.isArray(bundlesFact?.default)
    ? bundlesFact.default.map((/** @type {Record<string, unknown>} */ b) => ({
        kind: "bundle",
        ...b,
      }))
    : rows.filter((r) => r.kind === "bundle");
  /** @type {ExertCoverageRow[]} */
  const coverage = Array.isArray(covFact?.default)
    ? covFact.default.map((/** @type {Record<string, unknown>} */ c) => ({
        kind: "coverage",
        ...c,
      }))
    : rows.filter((r) => r.kind === "coverage");
  const codeHealth =
    healthFact?.default && typeof healthFact.default === "object" ? healthFact.default : null;
  return { rows, rules, bundles, coverage, codeHealth };
}

/** @param {string} filename */
export function beginFragment(filename) {
  const { fs, path, fragmentsDir } = syncNodeBuiltins();
  fs.mkdirSync(fragmentsDir, { recursive: true });
  fs.writeFileSync(path.resolve(fragmentsDir, filename), "", "utf8");
}

/** @param {string} filename @param {string} markdown */
export function writeFragment(filename, markdown) {
  const { cp, fs, path, fragmentsDir, biomeBin } = syncNodeBuiltins();
  fs.mkdirSync(fragmentsDir, { recursive: true });
  const formatted = cp
    .execFileSync(biomeBin, ["format", `--stdin-file-path=${filename}`], {
      input: `${markdown.trim()}\n`,
      encoding: "utf8",
    })
    .trim();
  fs.writeFileSync(path.resolve(fragmentsDir, filename), `${formatted}\n`, "utf8");
}

/** @param {string} filePath @param {Record<string, string>} blocks */
export function syncFileMarkers(filePath, blocks) {
  const { cp, fs, path, root, biomeBin } = syncNodeBuiltins();
  const resolved = fs.existsSync(path.resolve(root, filePath))
    ? path.resolve(root, filePath)
    : filePath === "layar/README.md"
      ? path.resolve(root, "docs/layar.md")
      : filePath === "davis/README.md"
        ? path.resolve(root, "docs/davis.md")
        : path.resolve(root, filePath);
  if (!fs.existsSync(resolved)) return;
  let content = fs.readFileSync(resolved, "utf8");
  for (const [marker, body] of Object.entries(blocks)) {
    const openTag = `<!-- ${marker} -->`;
    const closeTag = `<!-- /${marker} -->`;
    const startIdx = content.indexOf(openTag);
    const endIdx = content.indexOf(closeTag);
    if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) continue;
    content = `${content.slice(0, startIdx + openTag.length)}\n${body.trim()}\n${content.slice(endIdx)}`;
  }
  const formatted = cp.execFileSync(biomeBin, ["format", `--stdin-file-path=${resolved}`], {
    input: content,
    encoding: "utf8",
  });
  fs.writeFileSync(resolved, formatted, "utf8");
}

// ----------------------------------------------------------------------------
// 4. Child Process Runner & Diagnostic Parser
// ----------------------------------------------------------------------------

/**
 * @param {string} bin
 * @param {string[]} args
 * @param {{ env?: NodeJS.ProcessEnv, input?: string }} [opts]
 */
function runCaptureAsync(bin, args, opts = {}) {
  const { cp, root } = syncNodeBuiltins();
  return new Promise((resolve) => {
    const child = cp.spawn(bin, args, {
      cwd: root,
      env: opts.env ?? process.env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    if (opts.input !== undefined) child.stdin.write(opts.input);
    child.stdin.end();
    child.on("close", (code) => {
      if (!quietStdout && opts.input === undefined) {
        if (stdout) process.stdout.write(stdout);
        if (stderr) process.stderr.write(stderr);
      }
      resolve({ status: code ?? 1, stdout, stderr, combined: `${stdout}\n${stderr}`.trim() });
    });
    child.on("error", (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      resolve({ status: 1, stdout, stderr: msg, combined: msg });
    });
  });
}

/** @param {string} text */
function stripAnsi(text) {
  const esc = String.fromCharCode(27);
  if (!text.includes(esc)) return text;
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === esc && text[i + 1] === "[") {
      i += 2;
      while (i < text.length && !(text[i] >= "@" && text[i] <= "~")) i += 1;
      continue;
    }
    out += text[i];
  }
  return out;
}

/** @param {string} stage @param {string} code @param {string} output @returns {ExertErrorItem[]} */
function parseStageErrors(stage, code, output) {
  const clean = stripAnsi(output);
  /** @type {ExertErrorItem[]} */
  const items = [];
  for (const line of clean.split("\n")) {
    const tsMatch = line.match(/^([^(\s]+)\((\d+),(\d+)\):\s*error\s+(TS\d+):\s*(.+)$/);
    const tsColon = line.match(/^([^:\s]+):(\d+):(\d+)\s*-\s*error\s+(TS\d+):\s*(.+)$/);
    const m = tsMatch ?? tsColon;
    if (m) {
      items.push({
        message: m[5].trim(),
        path: [stage, m[1]],
        extensions: { code, tsCode: m[4], file: m[1], line: Number(m[2]), col: Number(m[3]) },
      });
    }
  }
  if (items.length > 0) return items;
  const lines = clean
    .split("\n")
    .map((l) => l.trimEnd())
    .filter(Boolean);
  if (stage === "cov" || stage === "test") {
    const failIdx = lines.findIndex((l) => l.includes("failing tests:"));
    const covIdx = lines.findIndex((l) => l.includes("start of coverage report"));
    /** @type {string[]} */
    const parts = [];
    if (failIdx !== -1) {
      const covLines = lines.filter((l) => l.startsWith("[cdp:cov]"));
      if (covLines.length > 0 && lines.slice(failIdx).some((l) => l.includes("target gate"))) {
        parts.push(...covLines);
      }
      parts.push(...lines.slice(failIdx, failIdx + 40));
    } else if (covIdx !== -1) {
      const covSlice = lines.slice(covIdx);
      parts.push(
        ...(covSlice.length <= 45 ? covSlice : [...covSlice.slice(0, 35), ...covSlice.slice(-10)]),
      );
    }
    if (parts.length > 0) {
      return [{ message: parts.join("\n"), path: [stage], extensions: { code } }];
    }
  }
  const tail = lines.slice(-25).join("\n");
  return [{ message: tail || `${stage} failed`, path: [stage], extensions: { code } }];
}

// ----------------------------------------------------------------------------
// 5. Core Stage Implementations
// ----------------------------------------------------------------------------

/** @param {boolean} write */
async function stageLint(write) {
  const { biomeBin } = syncNodeBuiltins();
  const args = ["check", "--error-on-warnings", ...(write ? ["--write"] : []), ".", ".exert.mjs"];
  const res = await runCaptureAsync(biomeBin, args);
  return {
    ok: res.status === 0,
    data: { ok: res.status === 0, mode: write ? "write" : "check" },
    errors: res.status === 0 ? [] : parseStageErrors("lint", "X05", res.combined),
  };
}

async function stageTypecheck() {
  const { tscBin } = syncNodeBuiltins();
  const configs = ["tsconfig.json", "tsconfig.headless.json", "tsconfig.js.json"];
  /** @type {ExertErrorItem[]} */
  const errors = [];
  for (const cfg of configs) {
    const res = await runCaptureAsync(tscBin, ["-p", cfg]);
    if (res.status !== 0) errors.push(...parseStageErrors("typecheck", "X05", res.combined));
  }
  return {
    ok: errors.length === 0,
    data: { ok: errors.length === 0, configs },
    errors,
  };
}

async function stageTest() {
  const { fs, path, root } = syncNodeBuiltins();
  const files = fs
    .readdirSync(path.resolve(root, "tests"))
    .filter((f) => f.endsWith("-unit.test.mjs"))
    .sort()
    .map((f) => `tests/${f}`);
  const res = await runCaptureAsync(process.execPath, ["--test", ...files]);
  return {
    ok: res.status === 0,
    data: { ok: res.status === 0, suites: files.length, files },
    errors: res.status === 0 ? [] : parseStageErrors("test", "X04", res.combined),
  };
}

async function stageCov() {
  const { fs, path, root } = syncNodeBuiltins();
  const { coverage } = loadExertConfig();
  const nodeCfg = coverage.find((c) => c.runtime === "node") ?? {
    include: [
      "src/_shared.js",
      "src/op/op.js",
      "src/lmn/ssr.js",
      "src/layar/ar/ar.js",
      "src/davis/da/*.js",
    ],
    lines: 100,
    funcs: 100,
    branches: 95,
  };
  const files = fs
    .readdirSync(path.resolve(root, "tests"))
    .filter((f) => f.endsWith("-unit.test.mjs"))
    .sort()
    .map((f) => `tests/${f}`);

  await runCaptureAsync(process.execPath, ["tests/_lib.mjs", "--clean"]);
  const covArgs = [
    "--test",
    "--experimental-test-coverage",
    ...(nodeCfg.include ?? []).map((g) => `--test-coverage-include=${g}`),
    `--test-coverage-lines=${nodeCfg.lines}`,
    `--test-coverage-functions=${nodeCfg.funcs}`,
    `--test-coverage-branches=${nodeCfg.branches}`,
    ...files,
  ];
  const res = await runCaptureAsync(process.execPath, covArgs, {
    env: {
      ...process.env,
      CDP_COV_SUMMARY: "1",
      ...(quietStdout ? {} : { FORCE_COLOR: "1" }),
    },
  });
  await Promise.all([
    runCaptureAsync(process.execPath, ["tests/_lib.mjs", "--tee-node-cov"], {
      input: `${res.stdout}\n${res.stderr}`,
    }),
    runCaptureAsync(process.execPath, ["tests/_lib.mjs", "--report"]),
  ]);

  return {
    ok: res.status === 0,
    data: {
      ok: res.status === 0,
      suites: files.length,
      gates: { lines: nodeCfg.lines, funcs: nodeCfg.funcs, branches: nodeCfg.branches },
    },
    errors: res.status === 0 ? [] : parseStageErrors("cov", "X04", res.combined),
  };
}

async function stageBench() {
  const { fs, os, path, root } = await loadNodeDeps();
  const files = fs
    .readdirSync(path.resolve(root, "tests"))
    .filter((f) => f.endsWith("-bench.test.mjs"))
    .sort()
    .map((f) => `tests/${f}`);
  const envConc = Number.parseInt(process.env.BENCH_CONCURRENCY ?? "", 10);
  const conc =
    Number.isFinite(envConc) && envConc > 0
      ? envConc
      : Math.max(1, Math.min(files.length, Math.floor(os.availableParallelism() / 2)));

  await runCaptureAsync(process.execPath, ["tests/_lib.mjs", "--clean"]);
  const res = await runCaptureAsync(
    process.execPath,
    ["--test", `--test-concurrency=${conc}`, ...files],
    { env: { ...process.env, BENCH_SUMMARY: "1" } },
  );
  await runCaptureAsync(process.execPath, ["tests/_lib.mjs", "--report"]);

  return {
    ok: res.status === 0,
    data: { ok: res.status === 0, suites: files.length, concurrency: conc, files },
    errors: res.status === 0 ? [] : parseStageErrors("bench", "X08", res.combined),
  };
}

/** @param {string} [customOutDir] */
export async function buildBundles(customOutDir) {
  const { cp, crypto, fs, fsp, path, util, zlib, root, cacheRoot, bundleDir } =
    await loadNodeDeps();
  const execFileAsync = util.promisify(cp.execFile);
  const gzipAsync = util.promisify(zlib.gzip);
  const brotliAsync = util.promisify(zlib.brotliCompress);
  const { bundles } = loadExertConfig();
  const outDir = customOutDir ? path.resolve(customOutDir) : bundleDir;
  const binDir = path.resolve(root, "node_modules/.bin");
  const stageDir = path.join(cacheRoot, "stage");

  const ensureEsbuild = async () => {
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
    const expectedSha = process.env.ESBUILD_BINARY_SHA256 || ESBUILD_BIN_SHA256[key];
    if (fs.existsSync(binPath)) {
      assertSha256(crypto, fs, binPath, expectedSha, `esbuild-${ESBUILD_VERSION} (${key})`);
      return binPath;
    }
    fs.mkdirSync(binDir, { recursive: true });
    const tgzUrl = `https://registry.npmjs.org/@esbuild/${pkg}/-/${pkg}-${ESBUILD_VERSION}.tgz`;
    const dl = await fetch(tgzUrl, { headers: { "User-Agent": "lmnop-exert" } });
    if (!dl.ok) {
      throw new Error(`[esbuild:bin] Download failed for ${tgzUrl} (HTTP ${dl.status})`);
    }
    const tmpPath = `${binPath}.tmp.${process.pid}`;
    const tgzPath = `${tmpPath}.tgz`;
    const extractDir = `${tmpPath}.dir`;
    fs.writeFileSync(tgzPath, new Uint8Array(await dl.arrayBuffer()));
    fs.mkdirSync(extractDir, { recursive: true });
    try {
      cp.execFileSync("tar", ["-xzf", tgzPath, "-C", extractDir], {
        stdio: quietStdout ? "pipe" : "inherit",
      });
      const extracted = path.join(extractDir, "package", "bin", "esbuild");
      if (!fs.existsSync(extracted)) {
        throw new Error(`[esbuild:bin] Missing package/bin/esbuild inside ${tgzUrl}`);
      }
      assertSha256(crypto, fs, extracted, expectedSha, `esbuild-${ESBUILD_VERSION} (${key})`);
      fs.copyFileSync(extracted, tmpPath);
      fs.chmodSync(tmpPath, 0o755);
      fs.renameSync(tmpPath, binPath);
    } finally {
      fs.rmSync(tmpPath, { force: true });
      fs.rmSync(tgzPath, { force: true });
      fs.rmSync(extractDir, { recursive: true, force: true });
    }
    return binPath;
  };

  const esbuildBin = await ensureEsbuild();
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.rmSync(stageDir, { recursive: true, force: true });

  /** @param {string} srcDir @param {string} dstDir */
  const stageTree = (srcDir, dstDir) => {
    if (!fs.existsSync(srcDir)) return;
    fs.mkdirSync(dstDir, { recursive: true });
    for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const sPath = path.join(srcDir, ent.name);
      const dPath = path.join(dstDir, ent.name);
      if (ent.isDirectory()) stageTree(sPath, dPath);
      else if (ent.name.endsWith(".js")) {
        const raw = fs.readFileSync(sPath, "utf8");
        const rewritten = raw.replace(
          /(from\s+["'])(?:\.\.\/)+(?:lmn|op)\/(lmn|op|ssr|hints|scheduler|gesture|resize|template|stream)\.js(["'])/g,
          "$1./$2.min.js$3",
        );
        fs.writeFileSync(dPath, rewritten, "utf8");
      }
    }
  };
  fs.mkdirSync(path.join(stageDir, "src/lmn"), { recursive: true });
  fs.copyFileSync(path.join(root, "src/_shared.js"), path.join(stageDir, "src/_shared.js"));
  fs.copyFileSync(path.join(root, "src/lmn/_shared.js"), path.join(stageDir, "src/lmn/_shared.js"));
  stageTree(path.join(root, "src/layar"), path.join(stageDir, "src/layar"));
  stageTree(path.join(root, "src/davis"), path.join(stageDir, "src/davis"));

  /** @param {Array<{ entry: string, out: string }>} items @param {boolean} [useStage] */
  const runEsbuildBatch = async (items, useStage = false) => {
    if (items.length === 0) return;
    const entryArgs = items.map((it) => {
      const actualEntry = useStage ? path.join(stageDir, it.entry) : path.join(root, it.entry);
      const outName = it.out.replace(/\.(?:js|css)$/, "");
      return `${outName}=${actualEntry}`;
    });
    const args = [
      ...entryArgs,
      "--bundle",
      "--minify",
      "--sourcemap=external",
      "--format=esm",
      "--target=esnext",
      `--outdir=${outDir}`,
      ...(useStage ? KERNEL_EXTERNALS : []),
    ];
    await execFileAsync(esbuildBin, args, { cwd: root, maxBuffer: 16 * 1024 * 1024 });

    if (useStage) {
      await Promise.all(
        items.map(async (it) => {
          const outfile = path.join(outDir, it.out);
          const mapPath = `${outfile}.map`;
          const mapJson = JSON.parse(await fsp.readFile(mapPath, "utf8"));
          if (Array.isArray(mapJson.sources)) {
            mapJson.sources = mapJson.sources.map(
              (/** @type {string} */ srcRel, /** @type {number} */ i) => {
                const abs = path.resolve(path.dirname(outfile), srcRel);
                if (!abs.startsWith(stageDir)) return srcRel;
                const origAbs = path.join(root, path.relative(stageDir, abs));
                if (Array.isArray(mapJson.sourcesContent) && fs.existsSync(origAbs)) {
                  mapJson.sourcesContent[i] = fs.readFileSync(origAbs, "utf8");
                }
                return path.relative(path.dirname(outfile), origAbs).replaceAll("\\", "/");
              },
            );
            await fsp.writeFile(mapPath, JSON.stringify(mapJson), "utf8");
          }
        }),
      );
    }
  };

  const fmt = (/** @type {number} */ n) => `${n.toLocaleString("en-US")} B`;
  /** @type {Array<Record<string, string>>} */
  const tableRows = [];
  /** @type {Array<{ name: string, spec: string, minified: number, gzip: number, brotli: number, budget: number, headroom: number }>} */
  const metrics = [];
  /** @type {ExertErrorItem[]} */
  const failures = [];

  try {
    const activeBundles = bundles.filter((item) => fs.existsSync(path.join(root, item.entry)));
    const kernelJs = activeBundles.filter((b) => !b.sibling && b.entry.endsWith(".js"));
    const siblingJs = activeBundles.filter((b) => Boolean(b.sibling) && b.entry.endsWith(".js"));
    const cssItems = activeBundles.filter((b) => b.entry.endsWith(".css"));
    /** @type {Array<{ entry: string, out: string }>} */
    const extItems = [];
    for (const dir of ["extensions/lmnop", "extensions/layar", "extensions/davis"]) {
      if (!fs.existsSync(dir)) continue;
      for (const f of fs
        .readdirSync(dir)
        .filter((x) => x.endsWith(".js"))
        .sort()) {
        const base = path.basename(f, ".js");
        extItems.push({ entry: path.join(dir, f), out: `${base}.min.js` });
      }
    }

    await runEsbuildBatch(kernelJs, false);
    await runEsbuildBatch(siblingJs, true);
    await runEsbuildBatch(cssItems, false);
    await runEsbuildBatch(extItems, false);

    const builtBundles = await Promise.all(
      activeBundles.map(async (item) => {
        const outfile = path.join(outDir, item.out);
        const [minBuf, mapBuf] = await Promise.all([
          fsp.readFile(outfile),
          fsp.readFile(`${outfile}.map`),
        ]);
        const [gzBuf, brBuf] = await Promise.all([
          gzipAsync(minBuf, { level: 9 }),
          brotliAsync(minBuf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } }),
        ]);
        return {
          item,
          minLen: minBuf.byteLength,
          mapLen: mapBuf.byteLength,
          gz: gzBuf.byteLength,
          br: brBuf.byteLength,
        };
      }),
    );

    for (const { item, minLen, mapLen, gz, br } of builtBundles) {
      metrics.push({
        name: item.name,
        spec: item.spec,
        minified: minLen,
        gzip: gz,
        brotli: br,
        budget: item.budget,
        headroom: item.budget - br,
      });

      tableRows.push({
        Bundle: `\`${item.spec}\` (\`${item.entry}\`)`,
        Minified: `\`${fmt(minLen)}\``,
        "Gzip (L9)": `\`${fmt(gz)}\``,
        "Brotli (Q11)": `**\`${fmt(br)}\`**`,
        "Source Map": `\`${fmt(mapLen)}\``,
        Budget: `\`<= ${fmt(item.budget)}\``,
      });

      if (br > item.budget) {
        failures.push({
          message: `${item.spec}: Brotli ${br} B exceeds budget ${item.budget} B`,
          path: ["size", item.name],
          extensions: { code: "X03", brotli: br, budget: item.budget },
        });
      }
    }
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }

  /** @param {string} dir */
  const copyDtsTree = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) copyDtsTree(full);
      else if (ent.name.endsWith(".d.ts")) fs.copyFileSync(full, path.join(outDir, ent.name));
    }
  };
  copyDtsTree(path.join(root, "src"));

  const assets = fs
    .readdirSync(outDir)
    .filter((f) => /\.(?:min\.js|min\.css|map|d\.ts)$/.test(f))
    .sort();
  const sums = assets
    .map(
      (f) =>
        `${crypto
          .createHash("sha256")
          .update(fs.readFileSync(path.join(outDir, f)))
          .digest("hex")}  ${f}`,
    )
    .join("\n");
  fs.writeFileSync(path.join(outDir, "SHA256SUMS.txt"), `${sums}\n`, "utf8");

  const cols = ["Bundle", "Minified", "Gzip (L9)", "Brotli (Q11)", "Source Map", "Budget"];
  writeFragment(
    "bench-size.md",
    renderMarkdownTable(cols, tableRows, ["left", "right", "right", "right", "right", "right"]),
  );

  if (!quietStdout) {
    const strip = (/** @type {string} */ s) => s.replaceAll("`", "").replaceAll("*", "");
    const plainRows = tableRows.map((r) => [
      strip(r.Bundle),
      strip(r.Minified),
      strip(r["Gzip (L9)"]),
      strip(r["Brotli (Q11)"]),
      strip(r["Source Map"]),
      strip(r.Budget),
    ]);
    const headers = ["bundle", "min", "gzip", "brotli", "map", "budget"];
    const widths = headers.map((h, i) =>
      Math.max(h.length, ...plainRows.map((row) => row[i].length)),
    );
    const sep = "-".repeat(widths.reduce((acc, w) => acc + w, 0) + (widths.length - 1) * 3);
    const fmtRow = (/** @type {string[]} */ cells) =>
      cells.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join(" | ");
    infoLog("ℹ start of bundle size report");
    infoLog(`ℹ ${sep}`);
    infoLog(`ℹ ${fmtRow(headers)}`);
    infoLog(`ℹ ${sep}`);
    for (const row of plainRows) infoLog(`ℹ ${fmtRow(row)}`);
    infoLog(`ℹ ${sep}`);
    infoLog(`ℹ emitted ${assets.length + 1} files -> ${outDir}`);
    infoLog("ℹ end of bundle size report");
  }

  return { emitted: assets.length + 1, bundles: metrics, failures };
}

/** @param {{ write: boolean, requireAllBenchmarks: boolean }} opts */
export async function syncReadme({ write, requireAllBenchmarks }) {
  const { cp, fs, path, root, fragmentsDir, biomeBin } = await loadNodeDeps();
  fs.mkdirSync(fragmentsDir, { recursive: true });
  /** @type {Array<{ name: string, md: string }>} */
  const batchFrags = [];
  /** @param {string} name @param {string} md */
  const stageFragment = (name, md) => {
    batchFrags.push({ name, md: md.trim() });
  };

  const pkg = JSON.parse(fs.readFileSync(path.resolve(root, "package.json"), "utf8"));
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
  stageFragment(
    "doc-exports.md",
    renderMarkdownTable(["Import Specifier", "Runtime Entry", "Type Declarations"], exportRows),
  );

  /** @type {Array<[string, string[]]>} */
  const defGroups = [
    [
      "doc-definitions-lmnop.md",
      [
        "src/lmn/dom.d.ts",
        "src/lmn/resize.d.ts",
        "src/lmn/template.d.ts",
        "src/op/op.d.ts",
        "src/op/stream.d.ts",
        "src/lmn/ssr.d.ts",
        "src/lmn/hints.d.ts",
        "src/op/scheduler.d.ts",
        "src/lmn/gesture.d.ts",
      ],
    ],
    ["doc-definitions-layar.md", ["src/layar/layar.d.ts"]],
    ["doc-definitions-davis.md", ["src/davis/davis.d.ts"]],
  ];
  for (const [frag, files] of defGroups) {
    const rows = files.flatMap((p) => {
      const full = path.resolve(root, p);
      return fs.existsSync(full) ? parseDefinitions(fs.readFileSync(full, "utf8"), p) : [];
    });
    if (rows.length > 0) {
      stageFragment(
        frag,
        renderMarkdownTable(["Symbol", "Kind", "Signature", "Description"], rows),
      );
    }
  }

  // Regenerate unit-*.md audit tables from tests/*-unit.test.mjs
  {
    const testDir = path.resolve(root, "tests");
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
      const full = path.resolve(testDir, `${domain}-unit.test.mjs`);
      if (!fs.existsSync(full)) continue;
      const content = fs.readFileSync(full, "utf8");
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
        buckets[`unit-${domain}-${cdpSub}.md`].push({
          Runtime: "CDP",
          Category: categorize(m[1].trim()),
          "Verified Case": m[1].trim(),
        });
      }
    }
    const lmnopFull = path.resolve(testDir, "lmnop-unit.test.mjs");
    if (fs.existsSync(lmnopFull)) {
      const raw = fs.readFileSync(lmnopFull, "utf8");
      const rIdx = raw.indexOf('"/__cdp/runtime.mjs"');
      if (rIdx !== -1) {
        for (const m of raw.slice(rIdx).matchAll(cdpUnitRe)) {
          buckets["unit-lmnop-runtime.md"].push({
            Runtime: "CDP",
            Category: categorize(m[1].trim()),
            "Verified Case": m[1].trim(),
          });
        }
      }
    }
    for (const [frag, rows] of Object.entries(buckets)) {
      stageFragment(frag, renderMarkdownTable(["Runtime", "Category", "Verified Case"], rows));
    }
  }

  if (batchFrags.length > 0) {
    const combined = batchFrags
      .map(({ name, md }) => `<!-- __FRAG__:${name} -->\n\n${md}\n\n<!-- /__FRAG__:${name} -->`)
      .join("\n\n");
    const formatted = cp.execFileSync(biomeBin, ["format", "--stdin-file-path=fragments.md"], {
      input: `${combined}\n`,
      encoding: "utf8",
    });
    for (const { name } of batchFrags) {
      const open = `<!-- __FRAG__:${name} -->`;
      const close = `<!-- /__FRAG__:${name} -->`;
      const sIdx = formatted.indexOf(open);
      const eIdx = formatted.indexOf(close, sIdx + open.length);
      if (sIdx === -1 || eIdx === -1) {
        throw new Error(`[exert:sync] Failed to extract formatted fragment "${name}"`);
      }
      const body = formatted.slice(sIdx + open.length, eIdx).trim();
      fs.writeFileSync(path.resolve(fragmentsDir, name), `${body}\n`, "utf8");
    }
  }

  const docTargets = ["README.md", "QUALITY.md", "docs/lmnop.md", "docs/layar.md", "docs/davis.md"]
    .filter((rel) => fs.existsSync(path.resolve(root, rel)))
    .map((rel) => ({
      name: rel,
      path: path.resolve(root, rel),
      content: fs.readFileSync(path.resolve(root, rel), "utf8"),
      mutated: false,
    }));

  const markerRe = /<!--\s*([a-z0-9._-]+\.md)\s*-->([\s\S]*?)<!--\s*\/\1\s*-->/g;
  let totalVerified = 0;
  /** @type {string[]} */
  const updatedDocs = [];

  for (const doc of docTargets) {
    /** @type {Set<string>} */
    const docMarkers = new Set();
    for (const m of doc.content.matchAll(markerRe)) docMarkers.add(m[1]);
    totalVerified += docMarkers.size;

    for (const markerName of docMarkers) {
      const fragPath = path.resolve(fragmentsDir, markerName);
      if (!fs.existsSync(fragPath)) {
        if (requireAllBenchmarks) {
          throw new Error(
            `[X08] Missing fragment "${markerName}". Run "npm run bench" and "npm run size" first.`,
          );
        }
        continue;
      }
      const body = fs.readFileSync(fragPath, "utf8").trim();
      if (!body) continue;

      const expectedBlock = `<!-- ${markerName} -->\n${body}\n<!-- /${markerName} -->`;
      if (doc.content.includes(expectedBlock)) continue;

      const isDeterministic =
        markerName.startsWith("doc-") ||
        (markerName.startsWith("unit-") &&
          markerName !== "unit-cover-cdp.md" &&
          markerName !== "unit-cover-node.md") ||
        markerName === "bench-size.md";
      if (!write && !isDeterministic) continue;
      if (!write) {
        throw new Error(
          `[X08] ${doc.name} marker <!-- ${markerName} --> is out of sync. Run "npm run sync".`,
        );
      }
      const replaceRe = new RegExp(
        `<!--\\s*${markerName.replace(/\./g, "\\.")}\\s*-->[\\s\\S]*?<!--\\s*/${markerName.replace(/\./g, "\\.")}\\s*-->`,
      );
      doc.content = doc.content.replace(replaceRe, () => expectedBlock);
      doc.mutated = true;
    }

    if (doc.mutated) {
      const formatted = cp.execFileSync(biomeBin, ["format", `--stdin-file-path=${doc.path}`], {
        input: doc.content,
        encoding: "utf8",
      });
      fs.writeFileSync(doc.path, formatted, "utf8");
      updatedDocs.push(doc.name);
      infoLog(`[exert:sync] updated ${doc.name}`);
    }
  }

  if (updatedDocs.length === 0) infoLog(`[exert:sync] OK — ${totalVerified} markers verified.`);
  return { markersVerified: totalVerified, updatedDocs };
}

/**
 * Verify examples/ manifest parity, extension coverage, CSS imports, and relative import resolution.
 * @param {typeof import("node:fs")} fs
 * @param {typeof import("node:path")} path
 * @param {string} root
 */
async function verifyExamplesFreshness(fs, path, root) {
  const { pathToFileURL } = await import("node:url");
  const exDir = path.resolve(root, "examples");
  const demosDir = path.resolve(exDir, "demos");
  const manifestPath = path.resolve(demosDir, "manifest.js");
  if (!fs.existsSync(manifestPath)) {
    throw new Error("[X01] Missing examples/demos/manifest.js.");
  }
  const rootEntries = fs
    .readdirSync(exDir)
    .filter((f) => !f.startsWith("."))
    .sort();
  if (rootEntries.join(",") !== "demos,index.css,index.html,index.js") {
    throw new Error(
      `[X01] examples/ root must contain only index.html, index.js, index.css, and demos/ (found: ${rootEntries.join(", ")}).`,
    );
  }
  const { AREAS } =
    /** @type {{ AREAS: readonly import("./examples/demos/manifest.js").DemoArea[] }} */ (
      await import(`${pathToFileURL(manifestPath).href}?t=${Date.now()}`)
    );
  const indexCss = fs.readFileSync(path.resolve(exDir, "index.css"), "utf8");
  /** @type {Set<string>} */
  const expectedJs = new Set(["manifest.js"]);
  /** @type {Set<string>} */
  const expectedCss = new Set();

  for (const area of AREAS) {
    for (const tab of area.tabs) {
      const jsFile = `${tab.id}.js`;
      expectedJs.add(jsFile);
      const jsAbs = path.resolve(demosDir, jsFile);
      if (!fs.existsSync(jsAbs)) {
        throw new Error(
          `[X01] Manifest tab "${area.id}/${tab.id}" missing examples/demos/${jsFile}.`,
        );
      }
      const src = fs.readFileSync(jsAbs, "utf8");
      if (!/export\s+(?:async\s+)?function\s+mount\b/.test(src)) {
        throw new Error(`[X01] examples/demos/${jsFile} must export function mount(host, signal).`);
      }
      if (tab.css) {
        expectedCss.add(tab.css);
        if (!fs.existsSync(path.resolve(demosDir, tab.css))) {
          throw new Error(
            `[X01] Manifest tab "${area.id}/${tab.id}" missing examples/demos/${tab.css}.`,
          );
        }
        if (!indexCss.includes(`./demos/${tab.css}`)) {
          throw new Error(`[X01] examples/index.css must @import "./demos/${tab.css}".`);
        }
      }
    }
  }

  for (const file of fs.readdirSync(demosDir)) {
    if (file.endsWith(".js") && !expectedJs.has(file)) {
      throw new Error(
        `[X01] Orphan demo module examples/demos/${file} not registered in manifest.js.`,
      );
    }
    if (file.endsWith(".css") && !expectedCss.has(file)) {
      throw new Error(
        `[X01] Orphan demo stylesheet examples/demos/${file} not referenced in manifest.js.`,
      );
    }
  }

  /** @type {Set<string>} */
  const usedExtensions = new Set();
  const jsToCheck = [
    path.resolve(exDir, "index.js"),
    ...Array.from(expectedJs, (f) => path.resolve(demosDir, f)),
  ];
  for (const abs of jsToCheck) {
    const clean = fs.readFileSync(abs, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of clean.matchAll(/(?:^|\n)\s*import\s+[\s\S]*?\s+from\s+["'](\.[^"']+)["']/g)) {
      const resolved = path.resolve(path.dirname(abs), m[1]);
      if (!fs.existsSync(resolved)) {
        throw new Error(`[X01] Broken relative import "${m[1]}" in ${path.relative(root, abs)}.`);
      }
      const rel = path.relative(root, resolved).split(path.sep).join("/");
      if (rel.startsWith("extensions/")) usedExtensions.add(rel);
    }
  }

  for (const extSub of ["extensions/lmnop", "extensions/layar", "extensions/davis"]) {
    const extDir = path.resolve(root, extSub);
    if (!fs.existsSync(extDir)) continue;
    for (const file of fs.readdirSync(extDir)) {
      if (!file.endsWith(".js")) continue;
      const rel = `${extSub}/${file}`;
      if (!usedExtensions.has(rel)) {
        throw new Error(
          `[X01] Extension "${rel}" is not exercised by any demo in examples/demos/.`,
        );
      }
    }
  }
}

/** @param {boolean} [stagedOnly] @param {string} [onlyCheck] @param {{ skipDocMarkers?: boolean }} [opts] */
export async function verifyExertRules(stagedOnly = false, onlyCheck, opts = {}) {
  const { cp, fs, path, root } = await loadNodeDeps();
  const { rules } = loadExertConfig();
  const pkg = JSON.parse(fs.readFileSync(path.resolve(root, "package.json"), "utf8"));

  /** @type {Record<string, () => Promise<void> | void>} */
  const handlers = {
    async dag() {
      if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
        throw new Error("[X01] Runtime dependencies are forbidden in lmnop.");
      }
      if (pkg.sideEffects !== false) {
        throw new Error("[X01] package.json must set sideEffects: false.");
      }
      if (
        (pkg.files ?? []).some(
          (/** @type {string} */ f) => f.includes("widget") || f.includes("extension"),
        )
      ) {
        throw new Error("[X01] extensions/ must remain excluded from package.json files.");
      }
      for (const headlessFile of [
        "src/layar/ar/ar.js",
        "src/layar/ar/model.js",
        "src/layar/ar/snapshot.js",
        "src/layar/ar/solver.js",
        "src/davis/_quota.js",
      ]) {
        const code = fs.readFileSync(path.resolve(root, headlessFile), "utf8");
        if (
          /(?:lmn|dom)\.js["']/.test(code) ||
          /\b(window\.|document\.|HTMLElement|customElements|ResizeObserver)\b/.test(code)
        ) {
          throw new Error(`[X01] ${headlessFile} must remain zero-DOM.`);
        }
      }
      for (const f of fs.readdirSync(path.resolve(root, "src/davis/da"))) {
        if (!f.endsWith(".js")) continue;
        const code = fs.readFileSync(path.resolve(root, "src/davis/da", f), "utf8");
        if (/\.\.\/vis\//.test(code)) {
          throw new Error(`[X01] Cross-import to vis detected in src/davis/da/${f}.`);
        }
      }
      for (const f of fs.readdirSync(path.resolve(root, "src/davis/vis"))) {
        if (!f.endsWith(".js")) continue;
        const code = fs
          .readFileSync(path.resolve(root, "src/davis/vis", f), "utf8")
          .replace(/\/\*[\s\S]*?\*\//g, "");
        for (const m of code.matchAll(/^\s*import\s+.*from\s+["']([^"']+)["']/gm)) {
          if (m[1].includes("../da/") && !(f === "graph.js" && m[1] === "../da/topology.js")) {
            throw new Error(`[X01] Cross-import to da detected in src/davis/vis/${f} (${m[1]}).`);
          }
        }
      }
      for (const extSub of ["extensions/lmnop", "extensions/layar", "extensions/davis"]) {
        const extDir = path.resolve(root, extSub);
        if (!fs.existsSync(extDir)) continue;
        for (const file of fs.readdirSync(extDir)) {
          if (!file.endsWith(".js")) continue;
          const wSrc = fs.readFileSync(path.resolve(extDir, file), "utf8");
          for (const m of wSrc.matchAll(/^\s*import\s+.*from\s+["']([^"']+)["']/gm)) {
            if (!m[1].startsWith("../../src/") && !m[1].startsWith("./")) {
              throw new Error(`[X01] Disallowed external import "${m[1]}" in ${extSub}/${file}.`);
            }
          }
        }
      }
      await verifyExamplesFreshness(fs, path, root);
      /** @param {string} relDir */
      const scanQuotaBoundary = (relDir) => {
        const abs = path.resolve(root, relDir);
        if (!fs.existsSync(abs)) return;
        for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
          const childRel = `${relDir}/${ent.name}`;
          if (ent.isDirectory()) {
            scanQuotaBoundary(childRel);
            continue;
          }
          if (
            !(ent.name.endsWith(".js") || ent.name.endsWith(".d.ts")) ||
            childRel === "src/davis/_quota.js"
          ) {
            continue;
          }
          const code = fs
            .readFileSync(path.resolve(root, childRel), "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/(^|[^:])\/\/.*$/gm, "$1");
          const leak = code.match(/\bQ_[A-Z0-9_]+\b|\bAtomics\s*\./);
          if (leak) {
            throw new Error(
              `[X01] Quota ledger leak "${leak[0]}" in ${childRel}; use src/davis/_quota.js helpers.`,
            );
          }
        }
      };
      scanQuotaBoundary("src");
    },
    "no-node-builtins"() {
      /** @param {string} relDir */
      const scan = (relDir) => {
        const abs = path.resolve(root, relDir);
        if (!fs.existsSync(abs)) return;
        for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
          const childRel = `${relDir}/${ent.name}`;
          if (ent.isDirectory()) scan(childRel);
          else if (ent.name.endsWith(".js")) {
            const code = fs.readFileSync(path.resolve(root, childRel), "utf8");
            if (/from\s+["']node:|\bprocess\.|\bBuffer\b/.test(code)) {
              throw new Error(`[X02] Node-only builtin/global detected inside ${childRel}.`);
            }
          }
        }
      };
      scan("src");
      scan("extensions");
    },
    "size-budgets"() {},
    "coverage-gates"() {
      const { coverage } = loadExertConfig();
      const nodeCfg = coverage.find((c) => c.runtime === "node");
      const cdpMap = new Map(
        coverage.filter((c) => c.runtime === "cdp" && c.file).map((c) => [String(c.file), c]),
      );
      const fragRoot = path.resolve(root, "node_modules/.cache/lmnop/fragments");
      for (const [fragName, isNode] of /** @type {const} */ ([
        ["unit-cover-node.md", true],
        ["unit-cover-cdp.md", false],
      ])) {
        const fp = path.resolve(fragRoot, fragName);
        if (!fs.existsSync(fp)) continue;
        for (const line of fs.readFileSync(fp, "utf8").split("\n")) {
          if (!line.startsWith("|") || line.includes("---")) continue;
          const cells = line.split("|").map((c) => c.trim());
          if (cells.length < 5) continue;
          const fileKey = cells[1].replace(/[`*]/g, "").trim();
          const lPct = Number.parseFloat(cells[2].replace(/[*%]/g, ""));
          const bPct = Number.parseFloat(cells[3].replace(/[*%]/g, ""));
          const fPct = Number.parseFloat(cells[4].replace(/[*%]/g, ""));
          if (Number.isNaN(lPct) || Number.isNaN(bPct) || Number.isNaN(fPct)) continue;
          const rule = isNode ? nodeCfg : cdpMap.get(fileKey);
          const minL = rule?.lines ?? 100;
          const minF = rule?.funcs ?? 100;
          const minB = rule?.branches ?? (isNode ? 95 : fileKey.startsWith("all ") ? 93 : 90);
          if (lPct < minL || fPct < minF || bPct < minB) {
            throw new Error(
              `[X04] ${fragName} "${fileKey}" below gate (lines=${lPct}%/${minL}%, funcs=${fPct}%/${minF}%, branches=${bPct}%/${minB}%).`,
            );
          }
        }
      }
    },
    "lf-and-types"() {
      const gitDir = path.resolve(root, ".git");
      if (!fs.existsSync(gitDir)) return;
      const args = stagedOnly
        ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR"]
        : ["ls-files"];
      const out = cp.execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
      for (const rel of out ? out.split("\n").filter(Boolean) : []) {
        const abs = path.resolve(root, rel);
        if (!fs.existsSync(abs)) continue;
        const buf = fs.readFileSync(abs);
        if (!buf.includes(0x00) && buf.includes(0x0d)) {
          throw new Error(`[X05] CRLF (\\r) detected in "${rel}". Convert line endings to LF.`);
        }
      }
    },
    "sha-actions"() {},
    "cache-clean"() {
      for (const banned of [".cache", "coverage", ".exert", "scripts"]) {
        if (fs.existsSync(path.resolve(root, banned))) {
          throw new Error(`[X07] Disallowed legacy/ephemeral directory "./${banned}" at root.`);
        }
      }
    },
    async "doc-markers"() {
      if (!stagedOnly && !opts.skipDocMarkers) {
        await syncReadme({ write: false, requireAllBenchmarks: false });
      }
    },
    "code-health"() {
      const { codeHealth } = loadExertConfig();
      const cfg = Object.assign(
        {
          cloneWindowTokens: 75,
          maxClonePct: 5.7,
          maxBraceDepth: 11,
          maxFunctionLines: 260,
          maxFunctionBranches: 65,
          maxFileLines: 2450,
          maxFanOut: 14,
          forbidCycles: true,
          forbidOrphanFiles: true,
        },
        codeHealth ?? {},
      );
      const kwSet = new Set([
        "async",
        "await",
        "break",
        "case",
        "catch",
        "class",
        "const",
        "continue",
        "default",
        "delete",
        "do",
        "else",
        "export",
        "extends",
        "finally",
        "for",
        "from",
        "function",
        "if",
        "import",
        "in",
        "instanceof",
        "let",
        "new",
        "of",
        "return",
        "static",
        "super",
        "switch",
        "this",
        "throw",
        "try",
        "typeof",
        "var",
        "void",
        "while",
        "yield",
      ]);
      const rePre = new Set([
        "(",
        "[",
        "{",
        ",",
        ";",
        ":",
        "=",
        "?",
        "!",
        "&",
        "|",
        "^",
        "~",
        "+",
        "-",
        "*",
        "/",
        "%",
        "<",
        ">",
        "return",
        "throw",
        "case",
        "in",
        "of",
        "typeof",
        "void",
        "delete",
        "await",
        "yield",
      ]);
      const branchWords = new Set(["if", "for", "while", "case", "catch"]);
      const branchOps = new Set(["?", "&&", "||", "??"]);

      /** @param {string} src */
      const lexTokens = (src) => {
        /** @type {Array<{ kind: string, raw: string, norm: string, line: number }>} */
        const out = [];
        let idx = 0;
        let ln = 1;
        let prev = ";";
        const len = src.length;
        while (idx < len) {
          const c = src[idx];
          if (c === "\n") {
            ln += 1;
            idx += 1;
            continue;
          }
          if (c === " " || c === "\t" || c === "\r") {
            idx += 1;
            continue;
          }
          if (c === "/" && src[idx + 1] === "/") {
            idx += 2;
            while (idx < len && src[idx] !== "\n") idx += 1;
            continue;
          }
          if (c === "/" && src[idx + 1] === "*") {
            idx += 2;
            while (idx < len && !(src[idx] === "*" && src[idx + 1] === "/")) {
              if (src[idx] === "\n") ln += 1;
              idx += 1;
            }
            idx += 2;
            continue;
          }
          if (c === '"' || c === "'" || c === "`") {
            const q = c;
            const sLn = ln;
            idx += 1;
            while (idx < len && src[idx] !== q) {
              if (src[idx] === "\\") {
                if (src[idx + 1] === "\n") ln += 1;
                idx += 2;
                continue;
              }
              if (src[idx] === "\n") ln += 1;
              idx += 1;
            }
            idx += 1;
            out.push({ kind: "str", raw: q, norm: "$STR", line: sLn });
            prev = "$STR";
            continue;
          }
          if (c === "/" && src[idx + 1] !== "=" && rePre.has(prev)) {
            const sLn = ln;
            idx += 1;
            let cls = false;
            while (idx < len) {
              if (src[idx] === "\\") {
                idx += 2;
                continue;
              }
              if (src[idx] === "[") cls = true;
              else if (src[idx] === "]") cls = false;
              else if (src[idx] === "/" && !cls) {
                idx += 1;
                break;
              } else if (src[idx] === "\n") {
                ln += 1;
                break;
              }
              idx += 1;
            }
            while (idx < len && /[a-z]/i.test(src[idx])) idx += 1;
            out.push({ kind: "re", raw: "/re/", norm: "$RE", line: sLn });
            prev = "$RE";
            continue;
          }
          if ((c >= "0" && c <= "9") || (c === "." && src[idx + 1] >= "0" && src[idx + 1] <= "9")) {
            const sLn = ln;
            while (idx < len && /[0-9a-fA-FxXoObBn._eE+-]/.test(src[idx])) {
              if ((src[idx] === "+" || src[idx] === "-") && !/[eE]/.test(src[idx - 1])) break;
              idx += 1;
            }
            out.push({ kind: "num", raw: "0", norm: "$NUM", line: sLn });
            prev = "$NUM";
            continue;
          }
          if (/[A-Za-z_$]/.test(c)) {
            const st = idx;
            while (idx < len && /[A-Za-z0-9_$]/.test(src[idx])) idx += 1;
            const w = src.slice(st, idx);
            out.push({
              kind: kwSet.has(w) ? "kw" : "id",
              raw: w,
              norm: kwSet.has(w) ? w : "$ID",
              line: ln,
            });
            prev = w;
            continue;
          }
          const t3 = src.slice(idx, idx + 3);
          const t2 = src.slice(idx, idx + 2);
          let op = c;
          if (["===", "!==", "...", ">>>", "**=", "&&=", "||=", "??="].includes(t3)) op = t3;
          else if (
            [
              "==",
              "!=",
              "<=",
              ">=",
              "=>",
              "&&",
              "||",
              "??",
              "?.",
              "++",
              "--",
              "+=",
              "-=",
              "*=",
              "/=",
              "%=",
              "<<",
              ">>",
              "**",
            ].includes(t2)
          ) {
            op = t2;
          }
          idx += op.length;
          out.push({ kind: "op", raw: op, norm: op, line: ln });
          prev = op;
        }
        return out;
      };

      /** @param {string} relDir @returns {string[]} */
      const collectJs = (relDir) => {
        const abs = path.resolve(root, relDir);
        if (!fs.existsSync(abs)) return [];
        /** @type {string[]} */
        const acc = [];
        for (const ent of fs.readdirSync(abs, { withFileTypes: true })) {
          const child = `${relDir}/${ent.name}`;
          if (ent.isDirectory()) acc.push(...collectJs(child));
          else if (ent.name.endsWith(".js")) acc.push(child);
        }
        return acc.sort();
      };

      const allSrc = collectJs("src");
      const allExt = collectJs("extensions");
      const winSize = Number(cfg.cloneWindowTokens) || 75;
      let totalToks = 0;
      /** @type {Map<string, Uint8Array>} */
      const dupMasks = new Map();
      /** @type {Map<string, { file: string, idx: number, line: number }>} */
      const seenWins = new Map();
      /** @type {string[]} */
      const sampleClones = [];
      /** @type {Map<string, string[]>} */
      const adj = new Map();

      const importRe = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["'](\.[^"']+\.js)["']/g;

      for (const rel of [...allSrc, ...allExt]) {
        const raw = fs.readFileSync(path.resolve(root, rel), "utf8");
        const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
        /** @type {Set<string>} */
        const depSet = new Set();
        for (const m of stripped.matchAll(importRe)) {
          const targetRel = path
            .relative(root, path.resolve(root, path.dirname(rel), m[1]))
            .replaceAll("\\", "/");
          depSet.add(targetRel);
        }
        const deps = [...depSet];
        adj.set(rel, deps);

        if (!rel.startsWith("src/")) continue;

        if (deps.length > cfg.maxFanOut) {
          throw new Error(
            `[X09] ${rel} exceeds maxFanOut (${deps.length} > ${cfg.maxFanOut} local imports).`,
          );
        }

        const lineCount = raw.split("\n").length;
        if (lineCount > cfg.maxFileLines) {
          throw new Error(
            `[X09] ${rel} exceeds maxFileLines (${lineCount} > ${cfg.maxFileLines}).`,
          );
        }

        const toks = lexTokens(raw);
        totalToks += toks.length;
        dupMasks.set(rel, new Uint8Array(toks.length));

        let depth = 0;
        /** @type {Array<{ startLine: number, baseDepth: number, branches: number }>} */
        const fnStack = [];

        for (let i = 0; i < toks.length; i += 1) {
          const t = toks[i];
          if (t.raw === "{") {
            depth += 1;
            if (depth > cfg.maxBraceDepth) {
              throw new Error(
                `[X09] ${rel}:${t.line} exceeds maxBraceDepth (${depth} > ${cfg.maxBraceDepth}).`,
              );
            }
            let k = i - 1;
            let parenBal = 0;
            let isFn = false;
            while (k >= 0 && toks[k].line >= t.line - 6) {
              if (toks[k].raw === ")") parenBal += 1;
              else if (toks[k].raw === "(") {
                parenBal -= 1;
                if (parenBal === 0) {
                  const prevTok = toks[k - 1];
                  const prev2Tok = toks[k - 2];
                  const prevKind = prevTok?.raw;
                  if (
                    prevKind === "=>" ||
                    prevKind === "function" ||
                    (prevTok?.kind === "id" && prev2Tok?.raw === "function") ||
                    (prevTok?.kind === "id" &&
                      !["if", "for", "while", "switch", "catch"].includes(prevKind ?? ""))
                  ) {
                    isFn = true;
                  }
                  break;
                }
              }
              k -= 1;
            }
            if (isFn) {
              fnStack.push({ startLine: t.line, baseDepth: depth, branches: 1 });
            }
          } else if (t.raw === "}") {
            for (let sIdx = fnStack.length - 1; sIdx >= 0; sIdx -= 1) {
              if (fnStack[sIdx].baseDepth === depth) {
                const fn = fnStack.splice(sIdx, 1)[0];
                const fnLines = t.line - fn.startLine + 1;
                if (fnLines > cfg.maxFunctionLines) {
                  throw new Error(
                    `[X09] ${rel}:${fn.startLine} exceeds maxFunctionLines (${fnLines} > ${cfg.maxFunctionLines}).`,
                  );
                }
                if (fn.branches > cfg.maxFunctionBranches) {
                  throw new Error(
                    `[X09] ${rel}:${fn.startLine} exceeds maxFunctionBranches (${fn.branches} > ${cfg.maxFunctionBranches}).`,
                  );
                }
                break;
              }
            }
            depth = Math.max(0, depth - 1);
          } else if (branchWords.has(t.raw) || branchOps.has(t.raw)) {
            if (fnStack.length > 0) fnStack[fnStack.length - 1].branches += 1;
          }
        }

        for (let i = 0; i <= toks.length - winSize; i += 1) {
          const sig = toks
            .slice(i, i + winSize)
            .map((t) => t.norm)
            .join(" ");
          const prev = seenWins.get(sig);
          if (prev && (prev.file !== rel || Math.abs(prev.idx - i) >= winSize)) {
            const mA = /** @type {Uint8Array} */ (dupMasks.get(prev.file));
            const mB = /** @type {Uint8Array} */ (dupMasks.get(rel));
            for (let k = 0; k < winSize; k += 1) {
              mA[prev.idx + k] = 1;
              mB[i + k] = 1;
            }
            if (sampleClones.length < 3) {
              sampleClones.push(`${prev.file}:${prev.line} ~ ${rel}:${toks[i].line}`);
            }
          } else if (!prev) {
            seenWins.set(sig, { file: rel, idx: i, line: toks[i].line });
          }
        }
      }

      let dupCount = 0;
      for (const mask of dupMasks.values()) {
        for (let i = 0; i < mask.length; i += 1) dupCount += mask[i];
      }
      const clonePct = Number(((dupCount / Math.max(1, totalToks)) * 100).toFixed(2));
      if (clonePct > cfg.maxClonePct) {
        const detail = sampleClones.length > 0 ? ` Top clones: ${sampleClones.join(", ")}` : "";
        throw new Error(
          `[X09] Structural clone ratio ${clonePct}% exceeds maxClonePct (${cfg.maxClonePct}%).${detail}`,
        );
      }

      if (cfg.forbidCycles) {
        /** @type {Map<string, 1 | 2>} */
        const color = new Map();
        /** @type {string[]} */
        const stack = [];
        /** @param {string} u */
        const dfs = (u) => {
          color.set(u, 1);
          stack.push(u);
          for (const v of adj.get(u) ?? []) {
            const c = color.get(v);
            if (c === 1) {
              const cycle = [...stack.slice(stack.indexOf(v)), v].join(" -> ");
              throw new Error(`[X09] Circular import detected: ${cycle}`);
            }
            if (!c && adj.has(v)) dfs(v);
          }
          stack.pop();
          color.set(u, 2);
        };
        for (const node of adj.keys()) {
          if (!color.has(node)) dfs(node);
        }
      }

      if (cfg.forbidOrphanFiles) {
        /** @type {Set<string>} */
        const reachable = new Set();
        /** @type {string[]} */
        const queue = [...allExt];
        for (const val of Object.values(pkg.exports ?? {})) {
          const imp = typeof val === "string" ? val : (val?.import ?? val?.default);
          if (typeof imp === "string" && imp.endsWith(".js")) {
            queue.push(imp.replace(/^\.\//, ""));
          }
        }
        while (queue.length > 0) {
          const cur = /** @type {string} */ (queue.pop());
          if (reachable.has(cur)) continue;
          reachable.add(cur);
          for (const nxt of adj.get(cur) ?? []) {
            if (!reachable.has(nxt)) queue.push(nxt);
          }
        }
        for (const srcRel of allSrc) {
          if (!reachable.has(srcRel)) {
            throw new Error(
              `[X09] Orphan module "${srcRel}" is unreachable from package.json exports.`,
            );
          }
        }
      }
    },
  };

  /** @type {string[]} */
  const checked = [];
  const targetRules = onlyCheck
    ? rules.filter((r) => r.check === onlyCheck || r.id === onlyCheck)
    : rules;
  if (onlyCheck && targetRules.length === 0) {
    throw new Error(`Unknown rule check "${onlyCheck}"`);
  }
  for (const r of targetRules) {
    const fn = handlers[r.check];
    if (!fn) throw new Error(`Unknown rule check handler "${r.check}" for ${r.id}`);
    await fn();
    checked.push(r.id);
  }

  if (!onlyCheck) {
    const vDeps = syncNodeBuiltins();
    verifySecuritySinks(vDeps.fs, vDeps.path, vDeps.root);
    verifySubpathDtsParity(vDeps.fs, vDeps.path, vDeps.root);
  }
  infoLog(
    `[exert:verify] verified ${checked.length} rules (${stagedOnly ? "staged" : "workspace"}).`,
  );
  return { rulesVerified: checked.length, ids: checked };
}

/**
 * Fail closed on unsafe DOM/code-exec/dynamic-RegExp/cleartext sinks in browser-facing sources.
 * @param {typeof import("node:fs")} fsMod
 * @param {typeof import("node:path")} pathMod
 * @param {string} rootDir
 */
function verifySecuritySinks(fsMod, pathMod, rootDir) {
  const skip = new Set(["node_modules", ".git", "dist", "coverage", ".exert"]);
  const allow = new Set([
    'src/davis/vis/xy.js::colorProbe.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;";',
  ]);
  const sinkRe =
    /\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write|dangerouslySetInnerHTML|setHTMLUnsafe|srcdoc|innerText|outerText)\b|\beval\s*\(|\bnew\s+Function\s*\(|\bnew\s+RegExp\s*\(|setAttribute\s*\(\s*["']style["']|style\.cssText\s*=|http:\/\/(?!www\.w3\.org|localhost|127\.0\.0\.1)/;

  /**
   * @param {string} dir
   * @param {RegExp} fileRe
   * @param {string[]} out
   * @returns {string[]}
   */
  const walk = (dir, fileRe, out) => {
    const abs = pathMod.join(rootDir, dir);
    if (!fsMod.existsSync(abs)) return out;
    for (const ent of fsMod.readdirSync(abs, { withFileTypes: true })) {
      if (skip.has(ent.name)) continue;
      const rel = pathMod.posix.join(dir, ent.name);
      if (ent.isDirectory()) walk(rel, fileRe, out);
      else if (fileRe.test(ent.name)) out.push(rel);
    }
    return out;
  };

  const files = [...walk("src", /\.js$/, []), ...walk("extensions", /\.(?:js|mjs)$/, [])].sort();
  /** @type {string[]} */
  const violations = [];
  for (const rel of files) {
    const lines = fsMod.readFileSync(pathMod.join(rootDir, rel), "utf8").split("\n");
    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) continue;
      if (allow.has(`${rel}::${trimmed}`)) continue;
      if (sinkRe.test(lines[i])) {
        violations.push(`${rel}:${i + 1}: ${trimmed.slice(0, 120)}`);
      }
    }
  }
  if (violations.length > 0) {
    throw new Error(`[security] Unsafe sink(s) detected:\n  ${violations.join("\n  ")}`);
  }
}

/**
 * Verify 1:1 value-export parity between every package.json JS entry and its .d.ts file.
 * @param {typeof import("node:fs")} fsMod
 * @param {typeof import("node:path")} pathMod
 * @param {string} rootDir
 */
function verifySubpathDtsParity(fsMod, pathMod, rootDir) {
  /** @param {string} raw */
  const stripComments = (raw) => raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  /** @param {string} raw */
  const parseBraces = (raw) =>
    stripComments(raw)
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((entry) => {
        const isType = /^type\s+/.test(entry);
        const clean = entry.replace(/^type\s+/, "").trim();
        const [orig, alias] = clean.split(/\s+as\s+/).map((part) => part.trim());
        return { isType, orig, exported: alias || orig };
      });
  /**
   * @param {string} fromFile
   * @param {string} spec
   * @param {boolean} dtsMode
   * @returns {string | null}
   */
  const resolveRel = (fromFile, spec, dtsMode) => {
    if (!spec.startsWith(".")) return null;
    const norm = pathMod.posix.normalize(pathMod.posix.join(pathMod.posix.dirname(fromFile), spec));
    const normAbs = pathMod.join(rootDir, norm);
    if (fsMod.existsSync(normAbs) && fsMod.statSync(normAbs).isFile()) {
      if (!dtsMode || norm.endsWith(".d.ts")) return norm;
    }
    if (dtsMode && norm.endsWith(".js")) {
      const dts = norm.replace(/\.js$/, ".d.ts");
      if (fsMod.existsSync(pathMod.join(rootDir, dts))) return dts;
    }
    if (dtsMode && fsMod.existsSync(pathMod.join(rootDir, `${norm}.d.ts`))) return `${norm}.d.ts`;
    if (!dtsMode && fsMod.existsSync(pathMod.join(rootDir, `${norm}.js`))) return `${norm}.js`;
    return null;
  };
  /**
   * @param {string} file
   * @param {Set<string>} seen
   * @returns {Set<string>}
   */
  const parseJsValues = (file, seen) => {
    /** @type {Set<string>} */
    const out = new Set();
    const abs = pathMod.join(rootDir, file);
    if (seen.has(file) || !fsMod.existsSync(abs)) return out;
    seen.add(file);
    const code = fsMod.readFileSync(abs, "utf8");
    for (const m of code.matchAll(
      /^export\s+(?:async\s+)?(?:function\s*\*?|const|let|var|class)\s+([A-Za-z0-9_$]+)/gm,
    )) {
      out.add(m[1]);
    }
    for (const m of code.matchAll(
      /^export\s*\*\s*as\s+([A-Za-z0-9_$]+)\s+from\s*["']([^"']+)["']/gm,
    )) {
      out.add(m[1]);
    }
    for (const m of code.matchAll(/^export\s*\*\s*from\s*["']([^"']+)["']/gm)) {
      const target = resolveRel(file, m[1], false);
      if (target) for (const v of parseJsValues(target, seen)) out.add(v);
    }
    for (const m of code.matchAll(/^export\s*\{([^}]*)\}(?:\s*from\s*["']([^"']+)["'])?/gm)) {
      for (const item of parseBraces(m[1])) {
        if (!item.isType) out.add(item.exported);
      }
    }
    return out;
  };
  /**
   * @param {string} file
   * @param {Set<string>} seen
   * @returns {{ values: Set<string>, types: Set<string> }}
   */
  const parseDtsExports = (file, seen) => {
    /** @type {Set<string>} */
    const values = new Set();
    /** @type {Set<string>} */
    const types = new Set();
    const abs = pathMod.join(rootDir, file);
    if (seen.has(file) || !fsMod.existsSync(abs)) return { values, types };
    seen.add(file);
    const code = fsMod.readFileSync(abs, "utf8");
    for (const m of code.matchAll(
      /^(?:export\s+)?(?:declare\s+)?(?:type|interface)\s+([A-Za-z0-9_$]+)/gm,
    )) {
      types.add(m[1]);
    }
    for (const m of code.matchAll(/^import\s+type\s*\{([^}]*)\}\s*from\s*["'][^"']+["']/gm)) {
      for (const item of parseBraces(m[1])) types.add(item.exported);
    }
    for (const m of code.matchAll(/^import\s*\{([^}]*)\}\s*from\s*["'][^"']+["']/gm)) {
      for (const item of parseBraces(m[1])) if (item.isType) types.add(item.exported);
    }
    for (const m of code.matchAll(
      /^export\s+(?:declare\s+)?(?:async\s+)?(?:function|const|let|var|class|enum|namespace)\s+([A-Za-z0-9_$]+)/gm,
    )) {
      values.add(m[1]);
    }
    for (const m of code.matchAll(
      /^export\s*\*\s*as\s+([A-Za-z0-9_$]+)\s+from\s*["']([^"']+)["']/gm,
    )) {
      values.add(m[1]);
    }
    for (const m of code.matchAll(/^export\s*\*\s*from\s*["']([^"']+)["']/gm)) {
      const target = resolveRel(file, m[1], true);
      if (target) {
        const sub = parseDtsExports(target, seen);
        for (const v of sub.values) values.add(v);
        for (const t of sub.types) types.add(t);
      }
    }
    for (const m of code.matchAll(/^export\s*\{([^}]*)\}(?:\s*from\s*["']([^"']+)["'])?/gm)) {
      const target = m[2] ? resolveRel(file, m[2], true) : null;
      const sub = target ? parseDtsExports(target, new Set(seen)) : null;
      for (const item of parseBraces(m[1])) {
        if (item.isType) {
          types.add(item.exported);
          continue;
        }
        if (sub) {
          if (sub.values.has(item.orig)) values.add(item.exported);
          else if (sub.types.has(item.orig)) types.add(item.exported);
          else values.add(item.exported);
        } else if (!types.has(item.orig)) {
          values.add(item.exported);
        }
      }
    }
    return { values, types };
  };

  const pkg = JSON.parse(fsMod.readFileSync(pathMod.join(rootDir, "package.json"), "utf8"));
  /** @type {string[]} */
  const drift = [];
  for (const [spec, val] of Object.entries(pkg.exports ?? {})) {
    if (!val || typeof val !== "object" || !val.import || !val.types) continue;
    const jsFile = String(val.import).replace(/^\.\//, "");
    const dtsFile = String(val.types).replace(/^\.\//, "");
    if (!jsFile.endsWith(".js")) continue;
    const jsVals = parseJsValues(jsFile, new Set());
    const dtsVals = parseDtsExports(dtsFile, new Set()).values;
    const onlyJs = [...jsVals].filter((n) => !dtsVals.has(n)).sort();
    const onlyDts = [...dtsVals].filter((n) => !jsVals.has(n)).sort();
    if (onlyJs.length || onlyDts.length) {
      drift.push(`${spec}: onlyInJs=[${onlyJs.join(",")}] onlyInDts=[${onlyDts.join(",")}]`);
    }
  }
  if (drift.length > 0) {
    throw new Error(`[X08] .js/.d.ts value-export parity drift:\n  ${drift.join("\n  ")}`);
  }
}

/** @param {boolean} writeMode */
async function checkActions(writeMode) {
  const { cp, fsp, path, util, root } = await loadNodeDeps();
  const execFileAsync = util.promisify(cp.execFile);
  const wfDir = path.resolve(root, ".github/workflows");
  const usesRe =
    /^(\s*(?:-\s*)?uses:\s*)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?)@([^\s#]+)(?:\s*#\s*(\S+).*)?$/;
  const tagRe = /^([0-9a-f]{40})\trefs\/tags\/(v?(\d+)\.(\d+)\.(\d+))(\^\{\})?$/;
  const shaRe = /^[0-9a-f]{40}$/;

  const entries = await fsp.readdir(wfDir);
  const ymlFiles = entries.filter((f) => f.endsWith(".yml") || f.endsWith(".yaml")).sort();
  /** @type {Map<string, string>} */
  const fileContents = new Map();
  /** @type {Set<string>} */
  const uniqueRepos = new Set();

  for (const file of ymlFiles) {
    const full = path.resolve(wfDir, file);
    const content = await fsp.readFile(full, "utf8");
    fileContents.set(full, content);
    for (const line of content.split("\n")) {
      const m = line.match(usesRe);
      if (m && !m[2].startsWith("./") && !m[2].startsWith("docker://")) {
        uniqueRepos.add(m[2].split("/").slice(0, 2).join("/"));
      }
    }
  }

  /** @type {Map<string, { tag: string, sha: string }>} */
  const remoteLatest = new Map();
  await Promise.all(
    [...uniqueRepos].map(async (repo) => {
      const { stdout } = await execFileAsync(
        "git",
        ["ls-remote", "--tags", `https://github.com/${repo}.git`],
        { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
      );
      /** @type {Map<string, { tag: string, major: number, minor: number, patch: number, sha: string, deref: boolean }>} */
      const versions = new Map();
      for (const rawLine of stdout.split("\n")) {
        const m = rawLine.trim().match(tagRe);
        if (!m) continue;
        const [, sha, tag, maj, min, pat, derefSuffix] = m;
        const isDeref = derefSuffix === "^{}";
        const prev = versions.get(tag);
        if (!prev || (isDeref && !prev.deref)) {
          versions.set(tag, {
            tag,
            major: Number(maj),
            minor: Number(min),
            patch: Number(pat),
            sha,
            deref: isDeref,
          });
        }
      }
      const latest = [...versions.values()].sort(
        (a, b) => b.major - a.major || b.minor - a.minor || b.patch - a.patch,
      )[0];
      if (!latest) throw new Error(`No SemVer tags found for ${repo}`);
      remoteLatest.set(repo, { tag: latest.tag, sha: latest.sha });
    }),
  );

  /** @type {ExertErrorItem[]} */
  const errors = [];
  for (const [fullPath, content] of fileContents.entries()) {
    const lines = content.split("\n");
    let changed = false;
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(usesRe);
      if (!m || m[2].startsWith("./") || m[2].startsWith("docker://")) continue;
      const [, prefix, actionPath, pinnedRef, commentTag] = m;
      const latest = remoteLatest.get(actionPath.split("/").slice(0, 2).join("/"));
      if (!latest) continue;
      if (writeMode) {
        const nextLine = `${prefix}${actionPath}@${latest.sha} # ${latest.tag}`;
        if (lines[i] !== nextLine) {
          lines[i] = nextLine;
          changed = true;
        }
        continue;
      }
      const rel = path.relative(root, fullPath);
      if (!shaRe.test(pinnedRef)) {
        errors.push({
          message: `${rel}:${i + 1} (${actionPath}) must be pinned to a 40-char SHA`,
          path: ["actions", rel],
          extensions: { code: "X06", line: i + 1 },
        });
      } else if (pinnedRef !== latest.sha || commentTag !== latest.tag) {
        errors.push({
          message: `${rel}:${i + 1} (${actionPath}) ${pinnedRef.slice(0, 12)} (${commentTag ?? ""}) != ${latest.tag} (${latest.sha.slice(0, 12)})`,
          path: ["actions", rel],
          extensions: {
            code: "X06",
            line: i + 1,
            expectedTag: latest.tag,
            expectedSha: latest.sha,
          },
        });
      }
    }
    if (writeMode && changed) await fsp.writeFile(fullPath, lines.join("\n"), "utf8");
  }

  if (errors.length === 0) {
    infoLog(`[exert:actions] OK — ${uniqueRepos.size} external actions pinned.`);
  }
  return {
    ok: errors.length === 0,
    data: {
      ok: errors.length === 0,
      actions: uniqueRepos.size,
      mode: writeMode ? "write" : "check",
    },
    errors,
  };
}

// ----------------------------------------------------------------------------
// 6. Unified `{ data, errors, extensions }` Pipeline Executor
// ----------------------------------------------------------------------------

export function sweepTempArtifacts() {
  const g = /** @type {any} */ (globalThis);
  if (g.Deno) return;
  const getMod = g.process?.getBuiltinModule;
  if (typeof getMod !== "function") return;
  const fs = /** @type {typeof import("node:fs")} */ (getMod("node:fs"));
  const os = /** @type {typeof import("node:os")} */ (getMod("node:os"));
  const path = /** @type {typeof import("node:path")} */ (getMod("node:path"));
  let base = "";
  /** @type {string[]} */
  let entries = [];
  try {
    base = os.tmpdir();
    entries = fs.readdirSync(base);
  } catch {
    return;
  }
  for (const name of entries) {
    if (/^(?:\.?org\.chromium\.Chromium|lmnop-cdp-|mcp-)/.test(name)) {
      try {
        fs.rmSync(path.join(base, name), {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 30,
        });
      } catch {
        // Ignore entries owned by other OS users
      }
    }
  }
}

/**
 * @param {string[]} stages
 * @param {{ write?: boolean, strict?: boolean, outDir?: string }} [opts]
 * @returns {Promise<ExertEnvelope>}
 */
export async function executeStages(stages, opts = {}) {
  try {
    return await runStagesInternal(stages, opts);
  } finally {
    if (stages.some((st) => st === "test" || st === "cov" || st === "bench")) {
      sweepTempArtifacts();
    }
  }
}

/**
 * @param {string[]} stages
 * @param {{ write?: boolean, strict?: boolean, outDir?: string }} [opts]
 * @returns {Promise<ExertEnvelope>}
 */
async function runStagesInternal(stages, opts = {}) {
  const t0 = performance.now();
  /** @type {Record<string, unknown>} */
  const data = {};
  /** @type {ExertErrorItem[]} */
  const errors = [];
  let ranSync = false;
  /** @type {Record<string, number>} */
  const stageMs = {};

  /** @param {string} stage */
  const execOne = async (stage) => {
    const st0 = performance.now();
    /** @type {ExertErrorItem[]} */
    const stageErrs = [];
    try {
      if (stage === "lint") {
        const r = await stageLint(Boolean(opts.write));
        data.lint = r.data;
        stageErrs.push(...r.errors);
      } else if (stage === "typecheck") {
        const r = await stageTypecheck();
        data.typecheck = r.data;
        stageErrs.push(...r.errors);
      } else if (stage === "test") {
        const r = await stageTest();
        data.test = r.data;
        stageErrs.push(...r.errors);
      } else if (stage === "cov") {
        const r = await stageCov();
        data.cov = r.data;
        stageErrs.push(...r.errors);
      } else if (stage === "build" || stage === "size") {
        const b = await buildBundles(opts.outDir);
        const v = stage === "size" ? await verifyBundles() : null;
        data[stage] = { emitted: b.emitted, verified: Boolean(v), bundles: b.bundles };
        stageErrs.push(...b.failures);
      } else if (stage === "verify-bundles") {
        data.verifyBundles = await verifyBundles(
          opts.outDir ? new URL(`${opts.outDir.replace(/\/?$/, "/")}`, import.meta.url) : undefined,
        );
      } else if (stage === "sync") {
        data.sync = await syncReadme({
          write: Boolean(opts.write),
          requireAllBenchmarks: Boolean(opts.strict),
        });
        ranSync = true;
      } else if (stage === "verify") {
        const exertBin = await ensureExert();
        data.verify = {
          ...(await verifyExertRules(false, undefined, { skipDocMarkers: ranSync })),
          exertBin,
        };
      } else if (stage === "actions") {
        const r = await checkActions(Boolean(opts.write));
        data.actions = r.data;
        stageErrs.push(...r.errors);
      } else if (stage === "bench") {
        const r = await stageBench();
        data.bench = r.data;
        stageErrs.push(...r.errors);
      } else {
        stageErrs.push({
          message: `Unknown stage "${stage}"`,
          path: [stage],
          extensions: { code: "E_STAGE" },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const codeMatch = msg.match(/\[(X\d+)\]/);
      stageErrs.push({
        message: msg,
        path: [stage],
        extensions: { code: codeMatch?.[1] ?? "E_EXEC" },
      });
    }
    stageMs[stage] = Math.round(performance.now() - st0);
    return stageErrs;
  };

  const ordered = [...stages];
  const canOverlapActions = !opts.write && ordered.length > 1 && ordered.includes("actions");
  if (canOverlapActions) {
    ordered.splice(ordered.indexOf("actions"), 1);
  }

  /** @type {string[][]} */
  const waves = [];
  if (!opts.write && ordered.includes("lint") && ordered.includes("size")) {
    const rest = ordered.filter((st) => st !== "lint" && st !== "size");
    waves.push(["lint", "size"], ...rest.map((st) => [st]));
  } else {
    for (const st of ordered) waves.push([st]);
  }

  /** @type {Promise<ExertErrorItem[]> | null} */
  let actionsPromise = null;

  for (const wave of waves) {
    if (
      canOverlapActions &&
      actionsPromise === null &&
      wave.some((st) => st === "bench" || st === "cov" || st === "test")
    ) {
      actionsPromise = execOne("actions");
    }
    const lists = await Promise.all(wave.map((st) => execOne(st)));
    for (const list of lists) errors.push(...list);
    if (errors.length > 0) break;
  }

  if (canOverlapActions) {
    if (errors.length === 0 && actionsPromise === null) {
      actionsPromise = execOne("actions");
    }
    if (actionsPromise !== null) {
      errors.push(...(await actionsPromise));
    }
  }

  const runtime = /** @type {any} */ (globalThis).Deno
    ? "deno"
    : /** @type {any} */ (globalThis).Bun
      ? "bun"
      : "node";

  return {
    ...(errors.length > 0 ? { errors } : { data }),
    extensions: {
      stages,
      ok: errors.length === 0,
      runtime,
      elapsedMs: Math.round(performance.now() - t0),
      stageMs,
    },
  };
}

// ----------------------------------------------------------------------------
// 7. Read-Only Query Engine & Stdio JSON-RPC 2.0 MCP Server (`exert.mjs mcp`)
// ----------------------------------------------------------------------------

/**
 * @param {{ topic?: string, filter?: string }} q
 * @returns {ExertEnvelope}
 */
export function executeQuery(q = {}) {
  const t0 = performance.now();
  const { fs, path, root, fragmentsDir } = syncNodeBuiltins();
  const topic = q.topic ?? "rules";
  const needle = (q.filter ?? "").toLowerCase();
  const cfg = loadExertConfig();
  /** @type {Record<string, unknown>} */
  const data = {};

  if (topic === "rules" || topic === "all") {
    data.rules = cfg.rules.filter(
      (r) =>
        !needle ||
        r.id.toLowerCase().includes(needle) ||
        r.scope.toLowerCase().includes(needle) ||
        r.rule.toLowerCase().includes(needle),
    );
  }
  if (topic === "bundles" || topic === "all") {
    data.bundles = cfg.bundles.filter(
      (b) =>
        !needle || b.name.toLowerCase().includes(needle) || b.spec.toLowerCase().includes(needle),
    );
  }
  if (topic === "coverage" || topic === "all") {
    data.coverage = cfg.coverage.filter(
      (c) => !needle || c.runtime.includes(needle) || (c.file ?? "").toLowerCase().includes(needle),
    );
  }
  if (topic === "exports" || topic === "all") {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(root, "package.json"), "utf8"));
    data.exports = Object.entries(pkg.exports ?? {}).filter(
      ([k]) => !needle || k.toLowerCase().includes(needle),
    );
  }
  if (topic === "types") {
    const dtsFiles = [
      "src/lmn/dom.d.ts",
      "src/op/op.d.ts",
      "src/lmn/ssr.d.ts",
      "src/lmn/hints.d.ts",
      "src/op/scheduler.d.ts",
      "src/lmn/gesture.d.ts",
      "src/layar/layar.d.ts",
      "src/davis/davis.d.ts",
    ];
    const defs = dtsFiles.flatMap((rel) => {
      const full = path.resolve(root, rel);
      return fs.existsSync(full) ? parseDefinitions(fs.readFileSync(full, "utf8"), rel) : [];
    });
    data.types = defs.filter(
      (d) =>
        !needle ||
        d.Symbol.toLowerCase().includes(needle) ||
        d.Description.toLowerCase().includes(needle),
    );
  }
  if (topic === "status") {
    const frags = fs.existsSync(fragmentsDir)
      ? fs
          .readdirSync(fragmentsDir)
          .filter((f) => f.endsWith(".md"))
          .sort()
      : [];
    data.status = { fragments: frags, count: frags.length };
  }

  return {
    data,
    extensions: {
      op: "query",
      topic,
      filter: q.filter ?? null,
      elapsedMs: Math.round(performance.now() - t0),
    },
  };
}

async function runMcpServer() {
  quietStdout = true;
  let useContentLength = false;
  let buf = Buffer.alloc(0);

  /** @param {Record<string, unknown>} msg */
  const send = (msg) => {
    const json = JSON.stringify(msg);
    if (useContentLength) {
      const byteLen = Buffer.byteLength(json, "utf8");
      process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
    } else {
      process.stdout.write(`${json}\n`);
    }
  };

  /** @param {Record<string, any>} req */
  const handleRpc = async (req) => {
    const { id, method, params } = req;
    if (method === "notifications/initialized" || id === undefined) return;
    if (method === "initialize") {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: params?.protocolVersion ?? "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "lmnop-exert", version: "0.6.0" },
        },
      });
      return;
    }
    if (method === "ping") {
      send({ jsonrpc: "2.0", id, result: {} });
      return;
    }
    if (method === "tools/list") {
      send({
        jsonrpc: "2.0",
        id,
        result: {
          tools: [
            {
              name: "exert_query",
              description:
                "Query .exert.jsonl rules, Brotli budgets, coverage floors, package exports, or .d.ts type symbols in {data, errors, extensions} format.",
              inputSchema: {
                type: "object",
                properties: {
                  topic: {
                    type: "string",
                    enum: ["rules", "bundles", "coverage", "exports", "types", "status", "all"],
                  },
                  filter: { type: "string" },
                },
              },
            },
            {
              name: "exert_verify",
              description:
                "Run lmnop verification gates (lint, typecheck, test, cov, size, sync, verify, actions) and return {data, errors, extensions}.",
              inputSchema: {
                type: "object",
                properties: {
                  stages: {
                    type: "array",
                    items: {
                      type: "string",
                      enum: [
                        "lint",
                        "typecheck",
                        "test",
                        "cov",
                        "size",
                        "sync",
                        "verify",
                        "actions",
                      ],
                    },
                  },
                  write: { type: "boolean" },
                },
              },
            },
          ],
        },
      });
      return;
    }
    if (method === "tools/call") {
      const toolName = params?.name;
      const args = params?.arguments ?? {};
      if (toolName === "exert_query") {
        const env = executeQuery(args);
        send({
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: JSON.stringify(env) }], isError: false },
        });
        return;
      }
      if (toolName === "exert_verify") {
        const stages =
          Array.isArray(args.stages) && args.stages.length > 0 ? args.stages : ["verify"];
        const env = await executeStages(stages, { write: Boolean(args.write) });
        send({
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(env) }],
            isError: Boolean(env.errors?.length),
          },
        });
        return;
      }
      send({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Unknown tool "${String(toolName)}"` },
      });
      return;
    }
    send({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unknown method "${String(method)}"` },
    });
  };

  process.stdin.on("data", (chunk) => {
    const bytes = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
    buf = Buffer.concat([buf, bytes]);
    while (buf.length > 0) {
      const head = buf.subarray(0, Math.min(buf.length, 64)).toString("utf8");
      if (head.startsWith("Content-Length:")) {
        useContentLength = true;
        const sepIdx = buf.indexOf("\r\n\r\n");
        if (sepIdx === -1) break;
        const headerStr = buf.subarray(0, sepIdx).toString("utf8");
        const m = headerStr.match(/Content-Length:\s*(\d+)/i);
        const len = m ? Number(m[1]) : 0;
        const bodyEnd = sepIdx + 4 + len;
        if (buf.length < bodyEnd) break;
        const body = buf.subarray(sepIdx + 4, bodyEnd).toString("utf8");
        buf = buf.subarray(bodyEnd);
        void handleRpc(JSON.parse(body));
      } else {
        const nlIdx = buf.indexOf("\n");
        if (nlIdx === -1) break;
        const line = buf.subarray(0, nlIdx).toString("utf8").trim();
        buf = buf.subarray(nlIdx + 1);
        if (line) void handleRpc(JSON.parse(line));
      }
    }
  });
}

// ----------------------------------------------------------------------------
// 8. Git Hooks & Static Dev Server
// ----------------------------------------------------------------------------

async function runHooksSubcommand(/** @type {string[]} */ args) {
  const { cp, fs, path, root, biomeBin } = await loadNodeDeps();
  const sub = args[0] ?? "verify";
  const gitDir = path.resolve(root, ".git");
  const run = (/** @type {string} */ b, /** @type {string[]} */ a) =>
    cp.execFileSync(b, a, { cwd: root, stdio: quietStdout ? "pipe" : "inherit" });

  if (sub === "install") {
    if (!fs.existsSync(gitDir)) return { installed: false };
    const hooksDir = path.resolve(gitDir, "hooks");
    fs.mkdirSync(hooksDir, { recursive: true });
    const templates = {
      "pre-commit":
        '#!/bin/sh\nout=$(node .exert.mjs exert -s dev -e pre_commit </dev/null 2>&1) || { printf "%s\\n" "$out" >&2; exit 1; }\n',
      "commit-msg": '#!/bin/sh\nset -e\nexec node .exert.mjs hooks commit-msg "$@"\n',
      "pre-push":
        '#!/bin/sh\nout=$(node .exert.mjs exert -s verified -e pre_push </dev/null 2>&1) || { printf "%s\\n" "$out" >&2; exit 1; }\n',
    };
    for (const [stage, body] of Object.entries(templates)) {
      const hookFile = path.resolve(hooksDir, stage);
      fs.writeFileSync(hookFile, body, "utf8");
      fs.chmodSync(hookFile, 0o755);
    }
    infoLog("[exert:hooks] installed pre-commit, commit-msg, pre-push -> .exert.mjs");
    return { installed: true, hooks: ["pre-commit", "commit-msg", "pre-push"] };
  }
  if (sub === "pre-commit") {
    const b = await buildBundles();
    if (b.failures.length > 0) throw new Error(b.failures[0].message);
    await verifyBundles();
    const syncRes = await syncReadme({ write: true, requireAllBenchmarks: false });
    if (syncRes.updatedDocs.length > 0) run("git", ["add", "--", ...syncRes.updatedDocs]);
    await verifyExertRules(true);
    const out = cp
      .execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR"], {
        cwd: root,
        encoding: "utf8",
      })
      .trim();
    const staged = (out ? out.split("\n") : []).filter((f) =>
      /\.(?:m?js|d\.ts|css|json|html|md)$/.test(f),
    );
    if (staged.length > 0) {
      run(biomeBin, ["check", "--error-on-warnings", "--write", ...staged]);
      run("git", ["add", "--", ...staged]);
    }
    const tc = await stageTypecheck();
    if (!tc.ok) throw new Error(tc.errors[0]?.message ?? "Typecheck failed");
    return { hook: "pre-commit", ok: true };
  }
  if (sub === "commit-msg") {
    const msgFile = args[1];
    if (!msgFile || !fs.existsSync(msgFile)) return { hook: "commit-msg", ok: true };
    const raw = fs.readFileSync(msgFile, "utf8");
    if (raw.includes("\r")) throw new Error("[X05] Commit message contains CRLF.");
    const subject = raw
      .split("\n")
      .find((l) => l.trim() && !l.startsWith("#"))
      ?.trim();
    if (!subject || subject.length < 4) throw new Error("Commit subject must be >= 4 chars.");
    if (subject.length > 88)
      throw new Error(`Commit subject exceeds 88 chars (${subject.length}).`);
    return { hook: "commit-msg", ok: true };
  }
  if (sub === "pre-push") {
    const env = await executeStages(
      ["actions", "lint", "typecheck", "cov", "size", "sync", "verify"],
      {
        write: false,
      },
    );
    if (env.errors?.length) throw new Error(env.errors[0].message);
    return { hook: "pre-push", ok: true };
  }
  return verifyExertRules(false);
}

/**
 * Auto-download and cache the native Rust `exert` binary + `admin.min.html` UI
 * into `node_modules/.bin/` (mirrors `ensureEsbuild()`).
 */
export async function ensureExert() {
  const { cp, fs, path, binDir } = syncNodeBuiltins();
  const crypto = await import("node:crypto");
  const isWin = process.platform === "win32";
  const key = `${process.platform}-${process.arch}`;
  const usingCustomBin = Boolean(
    process.env.EXERT_BINARY_PATH && fs.existsSync(process.env.EXERT_BINARY_PATH),
  );
  const usingCustomUi = Boolean(
    process.env.EXERT_UI_FILE && fs.existsSync(process.env.EXERT_UI_FILE),
  );
  const binPath = usingCustomBin
    ? /** @type {string} */ (process.env.EXERT_BINARY_PATH)
    : path.join(binDir, `exert-${EXERT_VERSION}${isWin ? ".exe" : ""}`);
  const uiPath = usingCustomUi
    ? /** @type {string} */ (process.env.EXERT_UI_FILE)
    : path.join(binDir, `admin-${EXERT_VERSION}.min.html`);
  const expectedBinSha = process.env.EXERT_BINARY_SHA256 || EXERT_BIN_SHA256[key];
  const expectedUiSha = process.env.EXERT_UI_SHA256 || ADMIN_UI_SHA256;

  const hasBin = fs.existsSync(binPath);
  const hasUi = fs.existsSync(uiPath);
  if (hasBin && !usingCustomBin) {
    assertSha256(crypto, fs, binPath, expectedBinSha, `exert-${EXERT_VERSION} (${key})`);
  }
  if (hasUi && !usingCustomUi) {
    assertSha256(crypto, fs, uiPath, expectedUiSha, `admin-${EXERT_VERSION}.min.html`);
  }
  if (hasBin && hasUi) return { binPath, uiPath };

  fs.mkdirSync(binDir, { recursive: true });
  const ghToken = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  /** @type {Record<string, string>} */
  const relHeaders = { Accept: "application/vnd.github+json", "User-Agent": "lmnop-exert" };
  if (ghToken) relHeaders.Authorization = `Bearer ${ghToken}`;
  const relUrl = `https://api.github.com/repos/${EXERT_REPO}/releases/tags/v${EXERT_VERSION}`;
  const relRes = await fetch(relUrl, { headers: relHeaders });
  if (!relRes.ok) {
    throw new Error(
      `[exert:bin] Failed to query release v${EXERT_VERSION} (HTTP ${relRes.status})`,
    );
  }
  const rel = /** @type {{ assets?: Array<{ name: string, browser_download_url: string }> }} */ (
    await relRes.json()
  );
  const assets = rel.assets ?? [];

  if (!hasBin) {
    const platRe =
      process.platform === "linux"
        ? /linux/i
        : process.platform === "darwin"
          ? /darwin|macos|apple/i
          : /win/i;
    const archRe = process.arch === "arm64" ? /arm64|aarch64/i : /x64|x86_64|amd64/i;
    const binAsset = assets.find(
      (a) =>
        /^exert/i.test(a.name) &&
        platRe.test(a.name) &&
        archRe.test(a.name) &&
        !/.(?:sha256|sig|wasm|html|txt|json|d.ts)$/i.test(a.name),
    );
    if (!binAsset) {
      throw new Error(
        `[exert:bin] No release asset for ${process.platform}-${process.arch} in [${assets.map((a) => a.name).join(", ")}]`,
      );
    }
    infoLog(`[exert:bin] downloading ${binAsset.name} -> ${binPath}`);
    const dl = await fetch(binAsset.browser_download_url, {
      headers: { "User-Agent": "lmnop-exert" },
    });
    if (!dl.ok)
      throw new Error(`[exert:bin] Download failed for ${binAsset.name} (HTTP ${dl.status})`);
    const bytes = new Uint8Array(await dl.arrayBuffer());
    const tmpPath = `${binPath}.tmp.${process.pid}`;

    if (/.(?:tar.gz|tgz)$/i.test(binAsset.name)) {
      const tgzPath = `${tmpPath}.tgz`;
      const extractDir = `${tmpPath}.dir`;
      fs.writeFileSync(tgzPath, bytes);
      fs.mkdirSync(extractDir, { recursive: true });
      try {
        cp.execFileSync("tar", ["-xzf", tgzPath, "-C", extractDir], {
          stdio: quietStdout ? "pipe" : "inherit",
        });
        /** @param {string} dir @returns {string | null} */
        const findBin = (dir) => {
          for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            const full = path.join(dir, ent.name);
            if (ent.isDirectory()) {
              const hit = findBin(full);
              if (hit) return hit;
            } else if (ent.name === (isWin ? "exert.exe" : "exert")) {
              return full;
            }
          }
          return null;
        };
        const extracted = findBin(extractDir);
        if (!extracted)
          throw new Error(`[exert:bin] Could not locate exert binary inside ${binAsset.name}`);
        fs.copyFileSync(extracted, tmpPath);
      } finally {
        fs.rmSync(tgzPath, { force: true });
        fs.rmSync(extractDir, { recursive: true, force: true });
      }
    } else {
      fs.writeFileSync(tmpPath, bytes);
    }
    try {
      assertSha256(crypto, fs, tmpPath, expectedBinSha, `exert-${EXERT_VERSION} (${key})`);
      if (!isWin) fs.chmodSync(tmpPath, 0o755);
      fs.renameSync(tmpPath, binPath);
    } finally {
      fs.rmSync(tmpPath, { force: true });
    }
  }

  if (!hasUi) {
    const uiAsset = assets.find((a) => /admin.min.html$/i.test(a.name));
    if (!uiAsset) {
      throw new Error(`[exert:bin] Release v${EXERT_VERSION} missing admin.min.html asset`);
    }
    infoLog(`[exert:bin] downloading ${uiAsset.name} -> ${uiPath}`);
    const dl = await fetch(uiAsset.browser_download_url, {
      headers: { "User-Agent": "lmnop-exert" },
    });
    if (!dl.ok) {
      throw new Error(`[exert:bin] Download failed for ${uiAsset.name} (HTTP ${dl.status})`);
    }
    const tmpUi = `${uiPath}.tmp.${process.pid}`;
    try {
      fs.writeFileSync(tmpUi, new Uint8Array(await dl.arrayBuffer()));
      assertSha256(crypto, fs, tmpUi, expectedUiSha, `admin-${EXERT_VERSION}.min.html`);
      fs.renameSync(tmpUi, uiPath);
    } finally {
      fs.rmSync(tmpUi, { force: true });
    }
  }

  return { binPath, uiPath: fs.existsSync(uiPath) ? uiPath : null };
}

/** @param {string[]} args */
async function runExertBin(args) {
  const { cp, root } = syncNodeBuiltins();
  const { binPath, uiPath } = await ensureExert();
  const res = cp.spawnSync(binPath, args, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ...(uiPath ? { EXERT_UI_FILE: uiPath } : {}) },
  });
  process.exitCode = res.status ?? 1;
}

async function runServe() {
  const { fsp, http, os, path, root } = await loadNodeDeps();
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? "0.0.0.0";
  /** @type {Record<string, string>} */
  const mime = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".ico": "image/x-icon",
    ".wasm": "application/wasm",
    ".txt": "text/plain; charset=utf-8",
  };
  const server = http.createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const rawPath = (req.url ?? "/").split("?")[0];
      if (rawPath === "/") {
        res.writeHead(302, { Location: "/examples/" }).end();
        return;
      }
      const rel = decodeURIComponent(rawPath).replace(/^\/+/, "");
      let filePath = path.resolve(root, rel || "examples/index.html");
      if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
        res.writeHead(403).end("Forbidden");
        return;
      }
      const info = await fsp.stat(filePath).catch(() => null);
      if (info?.isDirectory()) filePath = path.resolve(filePath, "index.html");
      const body = await fsp.readFile(filePath);
      const type = mime[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
      res.writeHead(200, { "Content-Type": type }).end(body);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not Found");
    }
  });
  server.listen(port, host, () => {
    console.log(`[exert:serve] http://localhost:${port}/examples/`);
    for (const addrs of Object.values(os.networkInterfaces())) {
      for (const addr of addrs ?? []) {
        if (addr.family === "IPv4" && !addr.internal) {
          console.log(`[exert:serve] http://${addr.address}:${port}/examples/`);
        }
      }
    }
  });
}

// ----------------------------------------------------------------------------
// 9. CLI Router
// ----------------------------------------------------------------------------

const rawArgs =
  /** @type {any} */ (globalThis).Deno?.args ??
  /** @type {any} */ (globalThis).process?.argv?.slice(2) ??
  [];
const isDirectMain = (() => {
  const g = /** @type {any} */ (globalThis);
  if (g.Deno) return import.meta.main === true;
  if (g.process?.argv?.[1]) {
    return import.meta.url.endsWith(
      String(g.process.argv[1]).replaceAll("\\", "/").split("/").pop() ?? ".exert.mjs",
    );
  }
  return false;
})();

if (isDirectMain) {
  void (async () => {
    const jsonMode = rawArgs.includes("--json");
    quietStdout = jsonMode;
    const cleanArgs = rawArgs.filter((/** @type {string} */ a) => a !== "--json");
    const [cmd = "help", ...rest] = cleanArgs;

    /** @param {ExertEnvelope} env */
    const finish = (env) => {
      if (jsonMode) {
        process.stdout.write(`${JSON.stringify(env)}\n`);
      } else if (env.errors?.length) {
        for (const err of env.errors) {
          const loc = err.extensions?.file
            ? ` (${err.extensions.file}:${err.extensions.line}:${err.extensions.col})`
            : "";
          console.error(`✖ [${err.extensions?.code ?? "ERR"}]${loc} ${err.message}`);
        }
      } else {
        console.info(
          `✔ [exert] ${Array.isArray(env.extensions.stages) ? env.extensions.stages.join(" -> ") : cmd} (${env.extensions.elapsedMs}ms)`,
        );
      }
      if (env.errors?.length) process.exitCode = 1;
    };

    if (cmd === "mcp") {
      await runExertBin(["serve", "--stdio", ...rest]);
    } else if (cmd === "mcp-local") {
      await runMcpServer();
    } else if (cmd === "admin") {
      await runExertBin(["serve", "--http", ...rest]);
    } else if (cmd === "exert") {
      await runExertBin(rest);
    } else if (cmd === "rule") {
      const checkName = rest.find((/** @type {string} */ a) => !a.startsWith("-"));
      const t0 = performance.now();
      try {
        const res = await verifyExertRules(false, checkName);
        finish({
          data: res,
          extensions: {
            stages: [`rule:${checkName ?? "all"}`],
            ok: true,
            elapsedMs: Math.round(performance.now() - t0),
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const codeMatch = msg.match(/\[(X\d+)\]/);
        finish({
          errors: [
            {
              message: msg,
              path: ["rule", checkName ?? "all"],
              extensions: { code: codeMatch?.[1] ?? "E_RULE" },
            },
          ],
          extensions: {
            stages: [`rule:${checkName ?? "all"}`],
            ok: false,
            elapsedMs: Math.round(performance.now() - t0),
          },
        });
      }
    } else if (cmd === "serve") {
      await runServe();
    } else if (cmd === "query") {
      const topic = rest.find((/** @type {string} */ a) => !a.startsWith("-")) ?? "rules";
      const filterArg = rest.find((/** @type {string} */ a) => a.startsWith("--filter="));
      const env = executeQuery({ topic, filter: filterArg?.slice(9) });
      if (jsonMode) process.stdout.write(`${JSON.stringify(env)}\n`);
      else console.log(JSON.stringify(env, null, 2));
    } else if (cmd === "hooks") {
      const t0 = performance.now();
      try {
        const res = await runHooksSubcommand(rest);
        finish({
          data: { hooks: res },
          extensions: {
            stages: [`hooks:${rest[0] ?? "verify"}`],
            ok: true,
            elapsedMs: Math.round(performance.now() - t0),
          },
        });
      } catch (err) {
        finish({
          data: null,
          errors: [{ message: err instanceof Error ? err.message : String(err), path: ["hooks"] }],
          extensions: {
            stages: [`hooks:${rest[0] ?? "verify"}`],
            ok: false,
            elapsedMs: Math.round(performance.now() - t0),
          },
        });
      }
    } else if (cmd === "check") {
      finish(
        await executeStages(["lint", "typecheck", "cov", "size", "sync", "verify"], {
          write: rest.includes("--write"),
        }),
      );
    } else if (cmd === "ci") {
      finish(
        await executeStages(
          ["actions", "bench", "lint", "typecheck", "cov", "size", "sync", "verify"],
          {
            write: false,
            strict: true,
          },
        ),
      );
    } else if (
      [
        "lint",
        "typecheck",
        "test",
        "cov",
        "build",
        "size",
        "verify-bundles",
        "bench",
        "sync",
        "verify",
        "actions",
      ].includes(cmd)
    ) {
      const posDir = rest.find((/** @type {string} */ a) => !a.startsWith("-"));
      finish(
        await executeStages([cmd], {
          write: rest.includes("--write"),
          strict: rest.includes("--strict"),
          outDir: posDir,
        }),
      );
    } else {
      console.log(
        "Usage: node .exert.mjs <lint|typecheck|test|cov|build|size|verify-bundles|bench|sync|verify|actions|check|ci|query|hooks|serve|mcp> [--write] [--json]",
      );
      if (cmd !== "help" && cmd !== "--help") process.exitCode = 1;
    }
  })().catch((err) => {
    console.error(err instanceof Error ? err.stack || err.message : String(err));
    process.exitCode = 1;
  });
}
