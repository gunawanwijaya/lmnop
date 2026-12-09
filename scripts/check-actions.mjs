// @ts-check
import { execFile } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const WORKFLOWS_DIR = resolve(process.cwd(), ".github/workflows");
const WRITE_MODE = process.argv.includes("--write");

const USES_LINE_RE =
  /^(\s*(?:-\s*)?uses:\s*)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?)@([^\s#]+)(?:\s*#\s*(\S+).*)?$/;
const TAG_LINE_RE = /^([0-9a-f]{40})\trefs\/tags\/(v?(\d+)\.(\d+)\.(\d+))(\^\{\})?$/;
const SHA_RE = /^[0-9a-f]{40}$/;

/**
 * Resolve the latest stable SemVer tag and commit SHA from GitHub via `git ls-remote --tags`.
 * Dereferences annotated tag objects (`^{}`) to the underlying commit SHA required by Actions.
 * @param {string} repo
 * @returns {Promise<{ tag: string, sha: string }>}
 */
async function fetchLatestRemoteTag(repo) {
  const { stdout } = await execFileAsync(
    "git",
    ["ls-remote", "--tags", `https://github.com/${repo}.git`],
    { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
  );

  /** @type {Map<string, { tag: string, major: number, minor: number, patch: number, sha: string, deref: boolean }>} */
  const versions = new Map();

  for (const rawLine of stdout.split("\n")) {
    const match = rawLine.trim().match(TAG_LINE_RE);
    if (!match) continue;
    const [, sha, tag, maj, min, pat, derefSuffix] = match;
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

  const sorted = [...versions.values()].sort(
    (a, b) => b.major - a.major || b.minor - a.minor || b.patch - a.patch,
  );

  const latest = sorted[0];
  if (!latest) {
    throw new Error(`No stable SemVer tags found on remote https://github.com/${repo}.git`);
  }

  return { tag: latest.tag, sha: latest.sha };
}

async function main() {
  const entries = await readdir(WORKFLOWS_DIR);
  const ymlFiles = entries.filter((f) => f.endsWith(".yml") || f.endsWith(".yaml")).sort();

  /** @type {Map<string, string>} */
  const fileContents = new Map();
  /** @type {Set<string>} */
  const uniqueRepos = new Set();

  for (const file of ymlFiles) {
    const fullPath = resolve(WORKFLOWS_DIR, file);
    const content = await readFile(fullPath, "utf8");
    fileContents.set(fullPath, content);

    for (const line of content.split("\n")) {
      const m = line.match(USES_LINE_RE);
      if (!m) continue;
      const actionPath = m[2];
      if (actionPath.startsWith("./") || actionPath.startsWith("docker://")) continue;
      const repo = actionPath.split("/").slice(0, 2).join("/");
      uniqueRepos.add(repo);
    }
  }

  /** @type {Map<string, { tag: string, sha: string }>} */
  const remoteLatest = new Map();
  await Promise.all(
    [...uniqueRepos].map(async (repo) => {
      const latest = await fetchLatestRemoteTag(repo);
      remoteLatest.set(repo, latest);
    }),
  );

  /** @type {string[]} */
  const errors = [];

  for (const [fullPath, content] of fileContents.entries()) {
    const lines = content.split("\n");
    let changed = false;

    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(USES_LINE_RE);
      if (!m) continue;

      const [, prefix, actionPath, pinnedRef, commentTag] = m;
      if (actionPath.startsWith("./") || actionPath.startsWith("docker://")) continue;

      const repo = actionPath.split("/").slice(0, 2).join("/");
      const latest = remoteLatest.get(repo);
      if (!latest) continue;

      if (WRITE_MODE) {
        const nextLine = `${prefix}${actionPath}@${latest.sha} # ${latest.tag}`;
        if (lines[i] !== nextLine) {
          lines[i] = nextLine;
          changed = true;
        }
        continue;
      }

      const loc = `${fullPath}:${i + 1} (${actionPath})`;
      if (!SHA_RE.test(pinnedRef)) {
        errors.push(`${loc} must be pinned to a 40-char commit SHA (found "${pinnedRef}")`);
      } else if (pinnedRef !== latest.sha) {
        errors.push(
          `${loc} pinned SHA ${pinnedRef.slice(0, 12)} (${commentTag ?? "no-tag"}) != remote latest ${latest.tag} (${latest.sha.slice(0, 12)})`,
        );
      } else if (commentTag !== latest.tag) {
        errors.push(
          `${loc} version comment "${commentTag ?? ""}" != remote latest tag "${latest.tag}"`,
        );
      }
    }

    if (WRITE_MODE && changed) {
      await writeFile(fullPath, lines.join("\n"), "utf8");
    }
  }

  if (WRITE_MODE) {
    for (const [repo, latest] of [...remoteLatest.entries()].sort()) {
      console.log(`[actions:pin] ${repo} -> ${latest.sha} # ${latest.tag}`);
    }
    return;
  }

  if (errors.length > 0) {
    console.error("[actions:check] FAILED — workflow pins out of sync with remote latest:");
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    console.error('\nRun "npm run actions:pin" locally to update pins to remote latest.');
    process.exitCode = 1;
    return;
  }

  console.log(`[actions:check] OK — ${uniqueRepos.size} external actions pinned to remote latest.`);
}

await main();
