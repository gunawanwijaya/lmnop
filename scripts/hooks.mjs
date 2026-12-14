// @ts-check
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { syncReadme } from "./sync-readme.mjs";

const ROOT = process.cwd();
const GIT_DIR = resolve(ROOT, ".git");
const HOOK_STAGES = ["pre-commit", "commit-msg", "pre-push"];

/**
 * @param {string} bin
 * @param {string[]} args
 */
function run(bin, args) {
  execFileSync(bin, args, { cwd: ROOT, stdio: "inherit" });
}

/**
 * @param {boolean} [stagedOnly]
 * @returns {string[]}
 */
function listGitFiles(stagedOnly = false) {
  const args = stagedOnly
    ? ["diff", "--cached", "--name-only", "--diff-filter=ACMR"]
    : ["ls-files"];
  const out = execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
  return out ? out.split("\n").filter(Boolean) : [];
}

function installHooks() {
  if (!existsSync(GIT_DIR)) return;
  const hooksDir = resolve(GIT_DIR, "hooks");
  mkdirSync(hooksDir, { recursive: true });

  for (const stage of HOOK_STAGES) {
    const hookFile = resolve(hooksDir, stage);
    const script = `#!/bin/sh\nset -e\nexec node scripts/hooks.mjs ${stage} "$@"\n`;
    writeFileSync(hookFile, script, "utf8");
    chmodSync(hookFile, 0o755);
  }
  console.log(`[hooks] installed ${HOOK_STAGES.join(", ")} -> scripts/hooks.mjs`);
}

/** @param {boolean} [stagedOnly] */
export function verifyExertRules(stagedOnly = false) {
  const exertPath = resolve(ROOT, ".exert.jsonl");
  if (!existsSync(exertPath)) {
    throw new Error("Missing .exert.jsonl policy file at repository root.");
  }

  const rules = readFileSync(exertPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line, idx) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new Error(`Malformed JSON on .exert.jsonl line ${idx + 1}`);
      }
    });

  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8"));
  if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
    throw new Error(
      `[X01] Runtime dependencies are forbidden in lmnop (found ${Object.keys(pkg.dependencies).join(", ")})`,
    );
  }
  if (pkg.sideEffects !== false) {
    throw new Error("[X01] package.json must set sideEffects: false");
  }
  if (
    (pkg.files ?? []).some(
      (/** @type {string} */ f) => f.includes("widget") || f.includes("extension"),
    )
  ) {
    throw new Error("[X01] extensions/ must remain dangling (excluded from package.json files)");
  }

  // Layer 1 (Kernel): lmn & op are zero-import; dom & ssr may import ./lmn.js only; 0 Node builtins
  for (const mod of [
    "src/lmn.js",
    "src/dom.js",
    "src/op.js",
    "src/ssr.js",
    "src/hints.js",
    "src/loop.js",
    "src/gesture.js",
  ]) {
    const code = readFileSync(resolve(ROOT, mod), "utf8");
    const allowCore = (mod === "src/dom.js" || mod === "src/ssr.js") && true;
    const allowOp = mod === "src/gesture.js";
    for (const m of code.matchAll(/^\s*import\s+.*from\s+["']([^"']+)["']/gm)) {
      if (
        (allowCore && m[1] !== "./lmn.js") ||
        (allowOp && m[1] !== "./loop.js") ||
        (!allowCore && !allowOp)
      ) {
        throw new Error(`[X01] Disallowed import "${m[1]}" inside kernel ${mod}.`);
      }
    }
    if (/from\s+["']node:|\bprocess\.|\bBuffer\b/.test(code)) {
      throw new Error(`[X02] Node-only builtin/global detected inside browser-safe ${mod}.`);
    }
  }

  // Layer 2 (Stage): lay & ar may import kernel only, 0 cross-imports between lay & ar, ar stays zero-DOM
  for (const mod of ["layar/src/ar.js", "layar/src/lay.js"]) {
    const code = readFileSync(resolve(ROOT, mod), "utf8");
    if (/^\s*import\s+.*from\s+["']\.\/(ar|lay)\.js["']/m.test(code)) {
      throw new Error(`[X01] Cross-import detected inside ${mod}; lay and ar must stay decoupled.`);
    }
    if (/from\s+["']node:|\bprocess\.|\bBuffer\b/.test(code)) {
      throw new Error(`[X02] Node-only builtin/global detected inside browser-safe ${mod}.`);
    }
  }

  const arCode = readFileSync(resolve(ROOT, "layar/src/ar.js"), "utf8");
  if (
    /(?:lmn|dom)\.js["']/.test(arCode) ||
    /\b(window\.|document\.|HTMLElement|customElements|ResizeObserver)\b/.test(arCode)
  ) {
    throw new Error("[X01] layar/src/ar.js must remain zero-DOM.");
  }

  // Layer 2 (Davis): da* & vis* must stay browser-safe, decoupled, and da* zero-DOM
  const davisDir = resolve(ROOT, "davis/src");
  if (existsSync(davisDir)) {
    for (const file of readdirSync(davisDir)) {
      if (!file.endsWith(".js")) continue;
      const code = readFileSync(resolve(davisDir, file), "utf8");
      if (/from\s+["']node:|\bprocess\.|\bBuffer\b/.test(code)) {
        throw new Error(
          `[X02] Node-only builtin/global detected inside browser-safe davis/src/${file}.`,
        );
      }
      if (file === "da.js" || file.startsWith("da-")) {
        if (/vis(-[a-z]+)?\.js["']/.test(code)) {
          throw new Error(`[X01] Cross-import to vis detected inside davis/src/${file}.`);
        }
        if (
          /(?:lmn|dom)\.js["']/.test(code) ||
          /\b(window\.|document\.|HTMLElement|customElements|ResizeObserver)\b/.test(code)
        ) {
          throw new Error(`[X01] davis/src/${file} must remain zero-DOM.`);
        }
      }
      if ((file === "vis.js" || file.startsWith("vis-")) && /da(-[a-z]+)?\.js["']/.test(code)) {
        throw new Error(`[X01] Cross-import to da detected inside davis/src/${file}.`);
      }
    }
  }

  for (const extSub of ["extensions/layar", "extensions/davis"]) {
    const extDir = resolve(ROOT, extSub);
    if (!existsSync(extDir)) continue;
    for (const file of readdirSync(extDir)) {
      if (!file.endsWith(".js")) continue;
      const wSrc = readFileSync(resolve(extDir, file), "utf8");
      if (/^\s*import\s+/m.test(wSrc)) {
        throw new Error(`[X01] ${extSub}/${file} must remain dangling (zero runtime imports).`);
      }
    }
  }

  const files = existsSync(GIT_DIR) ? listGitFiles(stagedOnly) : [];
  for (const rel of files) {
    const abs = resolve(ROOT, rel);
    if (!existsSync(abs)) continue;
    const buf = readFileSync(abs);
    if (buf.includes(0x00)) continue;
    if (buf.includes(0x0d)) {
      throw new Error(`[X05] CRLF (\\r) detected in "${rel}". Convert line endings to LF.`);
    }
  }

  for (const banned of [".cache", "coverage"]) {
    if (existsSync(resolve(ROOT, banned))) {
      throw new Error(
        `[X07] Ephemeral directory "./${banned}" found at root; use node_modules/.cache/lmnop/.`,
      );
    }
  }

  // [X04] Enforce package.json CLI gate flags + cached V8 coverage fragment thresholds
  const testCovCmd = String(pkg.scripts?.["test:cov"] ?? "");
  if (
    !testCovCmd.includes("--test-coverage-lines=100") ||
    !testCovCmd.includes("--test-coverage-functions=100") ||
    !testCovCmd.includes("--test-coverage-branches=95")
  ) {
    throw new Error(
      "[X04] package.json test:cov must enforce --test-coverage-lines=100 --test-coverage-functions=100 --test-coverage-branches=95.",
    );
  }
  const fragRoot = resolve(ROOT, "node_modules/.cache/lmnop/fragments");
  for (const [fragName, isNode] of /** @type {const} */ ([
    ["unit-cover-node.md", true],
    ["unit-cover-cdp.md", false],
  ])) {
    const fp = resolve(fragRoot, fragName);
    if (!existsSync(fp)) continue;
    for (const line of readFileSync(fp, "utf8").split("\n")) {
      if (!line.startsWith("|") || line.includes("---")) continue;
      const cells = line.split("|").map((c) => c.trim());
      if (cells.length < 5) continue;
      const fileKey = cells[1].replace(/[`*]/g, "").trim();
      const lPct = Number.parseFloat(cells[2].replace(/[*%]/g, ""));
      const bPct = Number.parseFloat(cells[3].replace(/[*%]/g, ""));
      const fPct = Number.parseFloat(cells[4].replace(/[*%]/g, ""));
      if (Number.isNaN(lPct) || Number.isNaN(bPct) || Number.isNaN(fPct)) continue;
      if (lPct < 100 || fPct < 100) {
        throw new Error(
          `[X04] ${fragName} "${fileKey}" must maintain 100% lines & 100% functions (got lines=${lPct}%, funcs=${fPct}%).`,
        );
      }
      const minB = isNode ? 95 : fileKey.startsWith("all ") ? 93 : 90;
      if (bPct < minB) {
        throw new Error(
          `[X04] ${fragName} "${fileKey}" branch coverage ${bPct}% is below gate ${minB}%.`,
        );
      }
    }
  }

  if (!stagedOnly) {
    syncReadme({ write: false, requireAllBenchmarks: false });
  }

  console.log(`[exert] verified ${rules.length} rules (${stagedOnly ? "staged" : "workspace"}).`);
}

/** @param {string | undefined} msgFile */
function checkCommitMsg(msgFile) {
  if (!msgFile || !existsSync(msgFile)) return;
  const raw = readFileSync(msgFile, "utf8");
  if (raw.includes("\r")) {
    throw new Error("[X05] Commit message contains CRLF line endings.");
  }
  const subject = raw
    .split("\n")
    .find((line) => line.trim() && !line.startsWith("#"))
    ?.trim();
  if (!subject || subject.length < 4) {
    throw new Error("Commit message subject must be at least 4 characters.");
  }
  if (subject.length > 88) {
    throw new Error(`Commit subject exceeds 88 chars (${subject.length}).`);
  }
}

const cmd = process.argv[2] ?? "verify";

if (import.meta.url === `file://${process.argv[1]}`) {
  if (cmd === "install") {
    installHooks();
  } else if (cmd === "verify") {
    verifyExertRules(false);
  } else if (cmd === "pre-commit") {
    run("npm", ["run", "size"]);
    const updatedReadme = syncReadme({ write: true, requireAllBenchmarks: true });
    if (updatedReadme) {
      run("git", [
        "add",
        "--",
        ...["README.md", "QUALITY.md", "layar/README.md", "davis/README.md"].filter((f) =>
          existsSync(resolve(ROOT, f)),
        ),
      ]);
    }
    verifyExertRules(true);
    const staged = listGitFiles(true).filter((f) => /\.(?:m?js|d\.ts|json|html|md)$/.test(f));
    if (staged.length > 0) {
      run("npx", ["biome", "check", "--write", ...staged]);
      run("git", ["add", "--", ...staged]);
    }
    run("npm", ["run", "typecheck"]);
  } else if (cmd === "commit-msg") {
    checkCommitMsg(process.argv[3]);
  } else if (cmd === "pre-push") {
    run("npm", ["run", "actions:check"]);
    run("npm", ["run", "check"]);
  } else {
    throw new Error(`Unknown hooks command "${cmd}"`);
  }
}
