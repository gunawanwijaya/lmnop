// @ts-check
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
function verifyExertRules(stagedOnly = false) {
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

  for (const mod of ["src/lmn.js", "src/op.js", "src/ssr.js"]) {
    const code = readFileSync(resolve(ROOT, mod), "utf8");
    if (/^\s*import\s+.*from\s+["']\.\/(lmn|op|ssr)\.js["']/m.test(code)) {
      throw new Error(
        `[X01] Cross-import detected inside ${mod}; lmn, op, and ssr must stay decoupled.`,
      );
    }
    if (/from\s+["']node:|\bprocess\.|\bBuffer\b/.test(code)) {
      throw new Error(`[X02] Node-only builtin/global detected inside browser-safe ${mod}.`);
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

if (cmd === "install") {
  installHooks();
} else if (cmd === "verify") {
  verifyExertRules(false);
} else if (cmd === "pre-commit") {
  run("npm", ["run", "size"]);
  const updatedReadme = syncReadme({ write: true, requireAllBenchmarks: true });
  if (updatedReadme) {
    run("git", ["add", "--", "README.md"]);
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
