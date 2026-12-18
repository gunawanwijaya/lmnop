// @ts-check
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import {
  renderMarkdownTable,
  sweepTempArtifacts,
  syncFileMarkers,
  writeFragment,
} from "../.exert.mjs";

export { sweepTempArtifacts };

import { op } from "../src/op/op.js";

export const ON_REFRESH = Symbol.for("layar.onRefresh");

/** @param {number} ms */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const flush = () => Promise.resolve();

/**
 * @param {string} name
 * @param {number} fallback
 */
export function readIntFlag(name, fallback) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((arg) => arg.startsWith(prefix));
  if (!hit) return fallback;
  const parsed = Number.parseInt(hit.slice(prefix.length), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const CDP_COV_DIR = join(tmpdir(), "lmnop-cdp-cov");
const REPORT_DIR = join(tmpdir(), "lmnop-bench-tables");
let reportSeq = 0;

/**
 * @typedef {{
 *   Nodes: number,
 *   JSEventListeners: number,
 *   JSHeapUsedSize: number,
 *   LayoutCount: number,
 *   RecalcStyleCount: number,
 * }} CdpSnapshot
 */

/**
 * @typedef {{
 *   title: string,
 *   columns: string[],
 *   rows: Array<Record<string, string | number>>,
 *   align?: Array<"left" | "right">,
 *   codeCols?: string[],
 *   verdict?: string,
 *   fragment?: string,
 *   template?: (tableMd: string, ctx: { title: string, verdict?: string }) => string,
 *   syncTo?: Array<{ file: string, marker?: string, plain?: boolean }>,
 * }} ReportSpec
 */

/** @type {Array<{ title: string, columns: string[], rows: Array<Record<string, string | number>>, align?: Array<"left" | "right">, verdict?: string }>} */
const localReportQueue = [];

/** @type {Map<string, { val: number, unit: "rate" | "ms" }> | null} */
let cachedQualityBaseline = null;

/** @param {string} raw @param {string} col */
function parseBenchMetric(raw, col) {
  const clean = String(raw ?? "")
    .replace(/[`*]/g, "")
    .trim();
  if (!clean || clean === "—") return null;
  const rateM = clean.match(/^([0-9][0-9,]*(?:\.\d+)?)\s+[a-z]+\/s$/i);
  if (rateM)
    return { val: Number(rateM[1].replaceAll(",", "")), unit: /** @type {const} */ ("rate") };
  const msM = clean.match(/^([0-9][0-9,]*(?:\.\d+)?)\s*ms$/i);
  if (msM) return { val: Number(msM[1].replaceAll(",", "")), unit: /** @type {const} */ ("ms") };
  if (col.includes("(ms)")) {
    const num = Number(clean.replaceAll(",", ""));
    if (Number.isFinite(num)) return { val: num, unit: /** @type {const} */ ("ms") };
  }
  return null;
}

function loadQualityBaseline() {
  if (cachedQualityBaseline) return cachedQualityBaseline;
  /** @type {Map<string, { val: number, unit: "rate" | "ms" }>} */
  const map = new Map();
  let md = "";
  try {
    md = execFileSync("git", ["show", "HEAD:QUALITY.md"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    const localPath = resolve(process.cwd(), "QUALITY.md");
    if (existsSync(localPath)) md = readFileSync(localPath, "utf8");
  }
  const lines = md.split("\n");
  /** @type {string[]} */
  let cols = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith("|")) {
      cols = [];
      continue;
    }
    const cells = line
      .slice(1, -1)
      .split("|")
      .map((c) => c.replace(/[`*]/g, "").trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (cols.length === 0) {
      cols = cells;
      continue;
    }
    const rowKey = cells[0];
    if (!rowKey) continue;
    for (const metricCol of ["Throughput", "lmnop (ms)", "lmnop", "Metric"]) {
      const idx = cols.indexOf(metricCol);
      if (idx === -1) continue;
      const parsed = parseBenchMetric(cells[idx] ?? "", metricCol);
      if (parsed) {
        map.set(rowKey, parsed);
        break;
      }
    }
  }
  cachedQualityBaseline = map;
  return map;
}

/**
 * Print a table in the same `ℹ` style as Node's built-in coverage report.
 * @param {{ title: string, columns: string[], rows: Array<Record<string, string | number>>, align?: Array<"left" | "right">, verdict?: string }} item
 */
export function printReportTable({ title, columns, rows, align = [], verdict }) {
  let outCols = [...columns];
  let outAlign = [...align];
  let outRows = rows;
  const metricCol = ["Throughput", "lmnop (ms)", "lmnop", "Metric"].find((c) =>
    columns.includes(c),
  );
  const useColor = !process.env.NO_COLOR;

  /** @param {string} val @param {number} width */
  const colorDelta = (val, width) => {
    const padded = val.padStart(width);
    if (!useColor) return padded;
    const m = val.match(/^([+-]?\d+(?:\.\d+)?)%$/);
    if (!m) return `\x1b[2m${padded}\x1b[0m`;
    const pct = Number(m[1]);
    if (pct > 10) return `\x1b[32m${padded}\x1b[0m`;
    if (pct < -10) return `\x1b[31m${padded}\x1b[0m`;
    return `\x1b[2m${padded}\x1b[0m`;
  };

  /** @param {string} val @param {number} width @param {Record<string, string | number>} [row] */
  const colorRatio = (val, width, row) => {
    const padded = val.padStart(width);
    if (!useColor) return padded;
    const m = val.match(/^(\d+(?:\.\d+)?)x$/);
    if (!m) return `\x1b[2m${padded}\x1b[0m`;
    if (row) {
      const a = parseBenchMetric(String(row.lmnop ?? ""), "lmnop");
      const b = parseBenchMetric(String(row.Vanilla ?? ""), "Vanilla");
      if (a?.unit === "ms" && b?.unit === "ms" && Math.abs(a.val - b.val) < 0.25) {
        return `\x1b[2m${padded}\x1b[0m`;
      }
    }
    const r = Number(m[1]);
    if (r < 0.95) return `\x1b[32m${padded}\x1b[0m`;
    if (r > 1.05) return `\x1b[31m${padded}\x1b[0m`;
    return `\x1b[2m${padded}\x1b[0m`;
  };

  if (metricCol && !columns.includes("vs HEAD")) {
    const base = loadQualityBaseline();
    let matched = 0;
    const withDelta = rows.map((r) => {
      const key = String(r[columns[0]] ?? "")
        .replace(/[`*]/g, "")
        .trim();
      const prev = base.get(key);
      const cur = parseBenchMetric(String(r[metricCol] ?? ""), metricCol);
      let delta = "—";
      if (prev && cur && prev.unit === cur.unit && prev.val > 0) {
        const pct =
          (cur.unit === "ms" ? (prev.val - cur.val) / prev.val : (cur.val - prev.val) / prev.val) *
          100;
        delta = Math.abs(pct) < 0.05 ? "0.0%" : `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
        matched += 1;
      }
      return { ...r, "vs HEAD": delta };
    });
    if (matched > 0) {
      outCols = ["vs HEAD", ...outCols];
      outAlign = ["right", ...outAlign];
      outRows = withDelta;
    }
  }

  const ratioIdx = outCols.indexOf("Ratio");
  if (ratioIdx > 1) {
    const targetIdx = outCols[0] === "vs HEAD" ? 1 : 0;
    const [rCol] = outCols.splice(ratioIdx, 1);
    const [rAlign] = outAlign.splice(ratioIdx, 1);
    outCols.splice(targetIdx, 0, rCol);
    outAlign.splice(targetIdx, 0, rAlign ?? "right");
  }

  const widths = outCols.map((col) =>
    Math.max(col.length, ...outRows.map((r) => String(r[col] ?? "").length)),
  );

  /**
   * @param {string[]} cells
   * @param {boolean} [isHeader]
   * @param {Record<string, string | number>} [row]
   */
  const fmt = (cells, isHeader = false, row) =>
    cells
      .map((val, i) => {
        if (!isHeader && outCols[i] === "vs HEAD") return colorDelta(val, widths[i]);
        if (!isHeader && outCols[i] === "Ratio") return colorRatio(val, widths[i], row);
        return outAlign[i] === "right" ? val.padStart(widths[i]) : val.padEnd(widths[i]);
      })
      .join(" | ");

  const header = fmt(outCols, true);
  const bar = "-".repeat(header.length);

  console.log(`ℹ start of ${title}`);
  console.log(`ℹ ${bar}`);
  console.log(`ℹ ${header}`);
  console.log(`ℹ ${bar}`);
  for (const r of outRows) {
    console.log(
      `ℹ ${fmt(
        outCols.map((c) => String(r[c] ?? "")),
        false,
        r,
      )}`,
    );
  }
  console.log(`ℹ ${bar}`);
  if (verdict) console.log(`ℹ verdict: ${verdict}`);
  console.log(`ℹ end of ${title}`);
}

/**
 * Render and save a Markdown fragment (using `template` on save) and queue the clean CLI table.
 * @param {ReportSpec} spec
 */
export function recordReport(spec) {
  const {
    title,
    columns,
    rows,
    align = [],
    codeCols = [],
    verdict,
    fragment,
    template,
    syncTo,
  } = spec;

  const codeSet = new Set(codeCols);
  const mdRows = rows.map((r) =>
    Object.fromEntries(
      columns.map((c) => {
        const val = String(r[c] ?? "");
        const wrap = codeSet.has(c) && val !== "—" && val !== "";
        return [c, wrap ? `\`${val}\`` : val];
      }),
    ),
  );
  const applyTemplate = (/** @type {string} */ tableMd) =>
    template
      ? template(tableMd, { title, verdict })
      : verdict
        ? `${tableMd}\n\nPost-GC verdict: \`${verdict}\``
        : tableMd;

  const md = applyTemplate(renderMarkdownTable(columns, mdRows, align));

  if (fragment) {
    writeFragment(fragment, md);
    if (syncTo?.length) {
      const plainMd = applyTemplate(renderMarkdownTable(columns, rows, align));
      for (const target of syncTo) {
        syncFileMarkers(target.file, {
          [target.marker ?? fragment]: target.plain ? plainMd : md,
        });
      }
    }
  }

  const cliPayload = { title, columns, rows, align, verdict };
  if (process.env.BENCH_SUMMARY === "1") {
    mkdirSync(REPORT_DIR, { recursive: true });
    const slug = `${Date.now()}-${String(reportSeq++).padStart(2, "0")}-${title.replace(/[^a-z0-9]+/gi, "_")}.json`;
    writeFileSync(join(REPORT_DIR, slug), JSON.stringify(cliPayload));
    return md;
  }
  localReportQueue.push(cliPayload);
  return md;
}

export function flushBenchTables() {
  for (const item of localReportQueue.splice(0)) {
    printReportTable(item);
  }
}

/** @param {AbortSignal} sig */
export function arHarness(sig) {
  const ON_WAKE = Symbol.for("layar.wake");
  const ON_INSPECT = Symbol.for("lmnop.inspect");
  const state = op.state(
    {
      count: 0,
      plain: 0,
      nullProto: 0,
      multiA: 0,
      multiB: 0,
      stream: /** @type {number[]} */ ([]),
    },
    { signal: sig },
  );
  const scope = op.state(
    { service: "sla", window: "15m", limit: 10, live: true, q: "" },
    { signal: sig },
  );
  const view = op.state({ index: 0 }, { signal: sig });
  const status = op.state(
    {
      phase: "idle",
      busy: false,
      tick: 0,
      retries: 0,
      error: null,
    },
    { signal: sig },
  );
  /** @type {Set<() => Promise<void>>} */
  const refreshers = new Set();
  /** @type {Set<(vis: boolean) => void>} */
  const wakeListeners = new Set();
  /** @type {Map<string, () => unknown>} */
  const inspectors = new Map();
  let visible = true;
  const ctx = /** @type {any} */ ({
    id: "p1",
    host: null,
    state,
    scope,
    view,
    status,
    get visible() {
      return visible;
    },
    lmn: () => null,
    bind: (/** @type {() => any} */ g, /** @type {any} */ a, /** @type {any} */ o) =>
      typeof a === "function"
        ? op.bind(g, a, { ...o, signal: sig })
        : op.bind(g, { ...a, signal: sig }),
    computed: (/** @type {() => any} */ g, /** @type {any} */ o) =>
      op.computed(g, { ...o, signal: sig }),
    signal: sig,
    refresh: async () => {
      await Promise.all([...refreshers].map((fn) => fn()));
    },
    [ON_REFRESH]: (/** @type {() => Promise<void>} */ fn) => {
      refreshers.add(fn);
    },
    [ON_WAKE]: (/** @type {(vis: boolean) => void} */ fn) => {
      wakeListeners.add(fn);
    },
    [ON_INSPECT]: (/** @type {string} */ name, /** @type {() => unknown} */ fn) => {
      inspectors.set(name, fn);
    },
  });
  return {
    ctx,
    state,
    scope,
    status,
    setVisible: (/** @type {boolean} */ vis) => {
      visible = vis;
      for (const fn of wakeListeners) fn(vis);
    },
    inspectEngines: () => {
      /** @type {Record<string, unknown>} */
      const out = {};
      for (const [k, fn] of inspectors) out[k] = fn();
      return out;
    },
  };
}

/**
 * Run exported browser unit functions as individual Node subtests.
 * @param {{ test: (name: string, fn: () => Promise<any>) => Promise<void> }} t
 * @param {{ callModule: <R>(moduleUrl: string, exportName?: string, ...args: unknown[]) => Promise<R> }} tab
 * @param {string} modUrl
 * @param {Array<[string, string]>} units
 */
export async function runCdpUnits(t, tab, modUrl, units) {
  for (const [label, exportName] of units) {
    await t.test(label, async () => {
      await tab.callModule(modUrl, exportName);
    });
  }
}

/**
 * Serialize a static, typechecked browser factory function into a virtual ES module.
 * @param {Function} fn
 * @param {Record<string, string[]>} imports
 */
export function cdpModule(fn, imports) {
  const header = Object.entries(imports)
    .map(([spec, names]) => `import { ${names.join(", ")} } from ${JSON.stringify(spec)};`)
    .join("\n");
  const bindings = Object.values(imports).flat().join(", ");
  return `${header}\nexport default (${fn.toString()})({ ${bindings} });\n`;
}

/** @returns {string} */
export function findChromeBinary() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }
  const candidates =
    process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
      : process.platform === "win32"
        ? [
            "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
            "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          ]
        : ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"];

  for (const bin of candidates) {
    if (bin.includes(sep)) {
      if (existsSync(bin)) return bin;
      continue;
    }
    try {
      const resolved = execFileSync("which", [bin], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (resolved) return resolved;
    } catch {
      // continue
    }
  }
  throw new Error("No Chrome/Chromium binary found. Set CHROME_BIN=/path/to/chromium.");
}

/** @param {string} pathname */
function mimeFor(pathname) {
  const ext = extname(pathname);
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".js" || ext === ".mjs") return "text/javascript; charset=utf-8";
  if (ext === ".html") return "text/html; charset=utf-8";
  if (ext === ".css") return "text/css; charset=utf-8";
  if (ext === ".svg") return "image/svg+xml";
  if (ext === ".png") return "image/png";
  if (ext === ".ico") return "image/x-icon";
  return "text/plain; charset=utf-8";
}

/**
 * @param {string} projectRoot
 * @param {Record<string, string>} pages
 */
export function startLocalServer(projectRoot, pages) {
  const allowedRoots = [
    "src",
    "extensions",
    "schemas",
    "tests",
    "examples",
    "assets",
    "node_modules",
  ].map((d) => resolve(projectRoot, d));
  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    if (Object.hasOwn(pages, reqUrl.pathname)) {
      res.writeHead(200, {
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-embedder-policy": "require-corp",
        "content-type": mimeFor(reqUrl.pathname),
      });
      res.end(pages[reqUrl.pathname]);
      return;
    }
    const targetPath = resolve(projectRoot, `.${reqUrl.pathname}`);
    if (allowedRoots.some((root) => targetPath.startsWith(`${root}${sep}`))) {
      try {
        const body = await readFile(targetPath);
        res.writeHead(200, {
          "cross-origin-opener-policy": "same-origin",
          "cross-origin-embedder-policy": "require-corp",
          "content-type": mimeFor(targetPath),
        });
        res.end(body);
        return;
      } catch {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
    }
    res.writeHead(204);
    res.end();
  });

  return new Promise((resolvePromise, rejectPromise) => {
    server.once("error", rejectPromise);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        rejectPromise(new Error("Failed to bind loopback server"));
        return;
      }
      resolvePromise({
        origin: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((done) => server.close(() => done(undefined))),
      });
    });
  });
}

/** @param {string} wsUrl */
export async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;
  /** @type {Map<number, { resolve: (v: Record<string, unknown>) => void, reject: (e: Error) => void }>} */
  const pending = new Map();
  /** @type {Set<(msg: { method?: string, params?: Record<string, any>, sessionId?: string }) => void>} */
  const eventListeners = new Set();

  await new Promise((ok, bad) => {
    ws.addEventListener("open", () => ok(undefined), { once: true });
    ws.addEventListener("error", () => bad(new Error("CDP WebSocket failed")), { once: true });
  });

  ws.addEventListener("message", (ev) => {
    const msg =
      /** @type {{ id?: number, method?: string, params?: Record<string, any>, sessionId?: string, result?: Record<string, unknown>, error?: { message?: string } }} */ (
        JSON.parse(String(ev.data))
      );
    if (typeof msg.id !== "number") {
      for (const fn of eventListeners) fn(msg);
      return;
    }
    const entry = pending.get(msg.id);
    if (!entry) return;
    pending.delete(msg.id);
    if (msg.error) entry.reject(new Error(msg.error.message ?? "CDP error"));
    else entry.resolve(msg.result ?? {});
  });

  return {
    /**
     * @param {string} method
     * @param {Record<string, unknown>} [params]
     * @param {string} [sessionId]
     */
    send(method, params = {}, sessionId) {
      const id = nextId++;
      /** @type {Record<string, unknown>} */
      const payload = { id, method, params };
      if (sessionId) payload.sessionId = sessionId;
      return new Promise((resolveCmd, rejectCmd) => {
        pending.set(id, { resolve: resolveCmd, reject: rejectCmd });
        ws.send(JSON.stringify(payload));
      });
    },
    /** @param {(msg: { method?: string, params?: Record<string, any>, sessionId?: string }) => void} fn */
    onEvent(fn) {
      eventListeners.add(fn);
      return () => {
        eventListeners.delete(fn);
      };
    },
    close() {
      for (const entry of pending.values()) entry.reject(new Error("CDP closed"));
      pending.clear();
      eventListeners.clear();
      ws.close();
    },
  };
}

/**
 * @param {string} sourceText
 * @param {{ functions: Array<{ functionName: string, ranges: Array<{ startOffset: number, endOffset: number, count: number }> }> }} scriptCov
 */
export function computeV8Coverage(sourceText, scriptCov) {
  const len = sourceText.length;
  const coveredBytes = new Uint8Array(len);
  let totalFuncs = 0;
  let coveredFuncs = 0;
  let totalBranches = 0;
  let coveredBranches = 0;

  for (const fn of scriptCov.functions) {
    if (fn.functionName !== "") {
      totalFuncs += 1;
      if ((fn.ranges[0]?.count ?? 0) > 0) coveredFuncs += 1;
    }
    for (let i = 0; i < fn.ranges.length; i += 1) {
      const r = fn.ranges[i];
      if (i > 0) {
        totalBranches += 1;
        if (r.count > 0) coveredBranches += 1;
      }
      if (i === 0) {
        if (r.count > 0) coveredBytes.fill(1, r.startOffset, Math.min(len, r.endOffset));
      } else if (r.count === 0) {
        coveredBytes.fill(0, r.startOffset, Math.min(len, r.endOffset));
      } else {
        coveredBytes.fill(1, r.startOffset, Math.min(len, r.endOffset));
      }
    }
  }

  const lines = sourceText.split("\n");
  let offset = 0;
  let totalLines = 0;
  let coveredLines = 0;
  /** @type {number[]} */
  const uncoveredLineNums = [];
  let inBlockComment = false;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    const trimmed = line.trim();
    const start = offset;
    const end = offset + line.length;
    offset = end + 1;

    if (trimmed.startsWith("/*")) inBlockComment = true;
    const skip =
      inBlockComment ||
      trimmed === "" ||
      trimmed.startsWith("//") ||
      trimmed.startsWith("*") ||
      trimmed === "}" ||
      trimmed === ");" ||
      trimmed === "};";
    if (trimmed.endsWith("*/")) inBlockComment = false;
    if (skip) continue;

    totalLines += 1;
    let hit = false;
    for (let b = start; b < end; b += 1) {
      if (coveredBytes[b] === 1) {
        hit = true;
        break;
      }
    }
    if (hit) coveredLines += 1;
    else uncoveredLineNums.push(idx + 1);
  }

  return {
    linePct: totalLines ? (coveredLines / totalLines) * 100 : 100,
    funcPct: totalFuncs ? (coveredFuncs / totalFuncs) * 100 : 100,
    branchPct: totalBranches ? (coveredBranches / totalBranches) * 100 : 100,
    totalLines,
    coveredLines,
    totalFuncs,
    coveredFuncs,
    totalBranches,
    coveredBranches,
    uncoveredLineNums,
  };
}

/** @returns {Promise<{ chromeBin: string, wsUrl: string, close: () => Promise<void> }>} */
export async function startSharedBrowser() {
  const chromeBin = findChromeBinary();
  const profileDir = mkdtempSync(resolve(tmpdir(), "lmnop-cdp-"));
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-extensions",
    "--disable-sync",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--mute-audio",
    "--js-flags=--expose-gc",
    ...(process.env.BENCH_SUMMARY === "1"
      ? []
      : ["--disable-gpu-vsync", "--disable-frame-rate-limit"]),
  ];
  if (process.env.CI || process.env.CHROME_NO_SANDBOX === "1" || process.getuid?.() === 0) {
    args.push("--no-sandbox", "--disable-setuid-sandbox");
  }

  const proc = spawn(chromeBin, [...args, "about:blank"], {
    stdio: ["ignore", "ignore", "pipe"],
    env: { ...process.env, TMPDIR: profileDir, TMP: profileDir, TEMP: profileDir },
  });

  const close = async () => {
    if (proc.exitCode === null) {
      proc.kill("SIGTERM");
      await Promise.race([
        new Promise((r) => proc.once("exit", r)),
        new Promise((r) =>
          setTimeout(() => {
            if (proc.exitCode === null) proc.kill("SIGKILL");
            r(undefined);
          }, 250),
        ),
      ]);
      if (proc.exitCode === null) await new Promise((r) => proc.once("exit", r));
    }
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  };

  try {
    const wsUrl = await new Promise((ok, bad) => {
      let buf = "";
      const timer = setTimeout(() => bad(new Error(`CDP timeout (${chromeBin}):\n${buf}`)), 20_000);
      proc.once("error", (err) => {
        clearTimeout(timer);
        bad(err);
      });
      proc.once("exit", (code, sig) => {
        clearTimeout(timer);
        bad(new Error(`Chrome (${chromeBin}) exited early (code=${code}, sig=${sig}):\n${buf}`));
      });
      proc.stderr.on("data", (chunk) => {
        buf += String(chunk);
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m?.[1]) {
          clearTimeout(timer);
          ok(m[1]);
        }
      });
    });
    return { chromeBin, wsUrl: String(wsUrl), close };
  } catch (err) {
    await close();
    throw err;
  }
}

/**
 * @template T
 * @param {Record<string, string>} pages
 * @param {(ctx: {
 *   chromeBin: string,
 *   origin: string,
 *   openTab: (entryPath: string, opts?: { coverage?: boolean, autoReport?: boolean, coverageInclude?: RegExp }) => Promise<{
 *     evalPage: <R>(expr: string) => Promise<R>,
 *     callModule: <R>(moduleUrl: string, exportName?: string, ...args: unknown[]) => Promise<R>,
 *     snapshotMetrics: (gc?: boolean) => Promise<CdpSnapshot>,
 *     takeCoverage: (urlSuffix: string) => Promise<any>,
 *     reportCoverage: (include?: RegExp) => Promise<Record<string, ReturnType<typeof computeV8Coverage>>>,
 *     takeExceptions: () => string[],
 *     closeTab: () => Promise<Record<string, ReturnType<typeof computeV8Coverage>>>
 *   }>
 * }) => Promise<T>} fn
 */
export async function withBrowser(pages, fn) {
  const server = await startLocalServer(process.cwd(), pages);
  const sharedWs = process.env.LMNOP_CDP_WS_URL || "";
  const chrome = sharedWs
    ? { chromeBin: "shared", wsUrl: sharedWs, close: async () => {} }
    : await startSharedBrowser();
  const chromeBin = chrome.chromeBin;
  /** @type {Awaited<ReturnType<typeof connectCdp>> | null} */
  let cdp = null;
  let browserContextId = "";

  try {
    cdp = await connectCdp(chrome.wsUrl);
    if (sharedWs) {
      const ctxRes = await cdp.send("Target.createBrowserContext", {});
      browserContextId = String(ctxRes.browserContextId ?? "");
    }
    const client = cdp;
    const flagInclude = process.argv.find((a) => a.startsWith("--cdp-cov-include="))?.slice(18);
    const defaultInclude = flagInclude ? new RegExp(flagInclude) : /^\/src\/.*\.js$/;

    /**
     * @param {string} entryPath
     * @param {{ coverage?: boolean, autoReport?: boolean, coverageInclude?: RegExp }} [opts]
     */
    const openTab = async (entryPath, opts = {}) => {
      const covEnabled =
        opts.coverage !== false &&
        !process.argv.includes("--no-cdp-cov") &&
        process.env.CDP_COV !== "0";
      const created = await client.send(
        "Target.createTarget",
        browserContextId ? { url: "about:blank", browserContextId } : { url: "about:blank" },
      );
      const targetId = String(created.targetId);
      const attached = await client.send("Target.attachToTarget", { targetId, flatten: true });
      const sessionId = String(attached.sessionId);

      /** @type {string[]} */
      const exceptions = [];
      const offEvents = client.onEvent((msg) => {
        if (msg.sessionId !== sessionId || msg.method !== "Runtime.exceptionThrown") return;
        const det = msg.params?.exceptionDetails;
        exceptions.push(String(det?.exception?.description ?? det?.text ?? JSON.stringify(det)));
      });
      await client.send("Runtime.enable", {}, sessionId);
      await client.send("Page.enable", {}, sessionId);
      if (covEnabled) {
        await client.send("Profiler.enable", {}, sessionId);
        await client.send(
          "Profiler.startPreciseCoverage",
          { callCount: true, detailed: true },
          sessionId,
        );
      }

      let metricsEnabled = false;
      await client.send("Page.navigate", { url: `${server.origin}${entryPath}` }, sessionId);

      /**
       * @template R
       * @param {string} expression
       * @returns {Promise<R>}
       */
      const evalPage = async (expression) => {
        const out = await client.send(
          "Runtime.evaluate",
          { expression, awaitPromise: true, returnByValue: true },
          sessionId,
        );
        if (out.exceptionDetails) {
          throw new Error(`Browser exception: ${JSON.stringify(out.exceptionDetails)}`);
        }
        const resObj = /** @type {{ value?: R }} */ (out.result ?? {});
        return /** @type {R} */ (resObj.value);
      };

      await evalPage(`new Promise((ok) => {
        const check = () => {
          if (location.origin === ${JSON.stringify(server.origin)} && document.readyState === "complete") ok(true);
          else setTimeout(check, 5);
        };
        check();
      })`);

      /**
       * @template R
       * @param {string} moduleUrl
       * @param {string} [exportName]
       * @param {unknown[]} callArgs
       * @returns {Promise<R>}
       */
      const callModule = (moduleUrl, exportName = "runSuite", ...callArgs) =>
        evalPage(
          `import(${JSON.stringify(moduleUrl)}).then((m) => (m[${JSON.stringify(exportName)}] ?? m.default?.[${JSON.stringify(exportName)}])(...${JSON.stringify(callArgs)}))`,
        );

      /**
       * @param {boolean} [gc]
       * @returns {Promise<CdpSnapshot>}
       */
      const snapshotMetrics = async (gc = true) => {
        if (!metricsEnabled) {
          await client.send("Performance.enable", { timeDomain: "timeTicks" }, sessionId);
          await client.send("HeapProfiler.enable", {}, sessionId);
          metricsEnabled = true;
        }
        if (gc) {
          await client.send("HeapProfiler.collectGarbage", {}, sessionId);
          await evalPage("new Promise((r) => setTimeout(r, 12))");
          await client.send("HeapProfiler.collectGarbage", {}, sessionId);
        }
        const raw = await client.send("Performance.getMetrics", {}, sessionId);
        const list = /** @type {Array<{ name: string, value: number }>} */ (raw.metrics ?? []);
        /** @type {Record<string, number>} */
        const map = {};
        for (const item of list) map[item.name] = item.value;
        return {
          Nodes: map.Nodes ?? 0,
          JSEventListeners: map.JSEventListeners ?? 0,
          JSHeapUsedSize: map.JSHeapUsedSize ?? 0,
          LayoutCount: map.LayoutCount ?? 0,
          RecalcStyleCount: map.RecalcStyleCount ?? 0,
        };
      };

      /** @param {string} urlSuffix */
      const takeCoverage = async (urlSuffix) => {
        const snap = /** @type {{ result?: Array<any> }} */ (
          await client.send("Profiler.takePreciseCoverage", {}, sessionId)
        );
        return (snap.result ?? []).find((entry) => String(entry.url).endsWith(urlSuffix)) ?? null;
      };

      let reported = false;
      /** @param {RegExp} [include] */
      const reportCoverage = async (include = opts.coverageInclude ?? defaultInclude) => {
        /** @type {Record<string, ReturnType<typeof computeV8Coverage>>} */
        const out = {};
        if (!covEnabled) return out;
        reported = true;
        const snap = /** @type {{ result?: Array<any> }} */ (
          await client.send("Profiler.takePreciseCoverage", {}, sessionId)
        );
        for (const entry of snap.result ?? []) {
          const urlStr = String(entry.url ?? "");
          if (!urlStr.startsWith(`${server.origin}/`)) continue;
          const pathname = new URL(urlStr).pathname;
          if (!include.test(pathname)) continue;
          const relPath = pathname.slice(1);
          const src = await readFile(resolve(process.cwd(), relPath), "utf8");
          const stats = computeV8Coverage(src, entry);
          out[relPath] = stats;
          if (process.env.CDP_COV_DUMP === "1") {
            const lineAt = (/** @type {number} */ off) => {
              let ln = 1;
              for (let i = 0; i < off && i < src.length; i += 1) {
                if (src.charCodeAt(i) === 10) ln += 1;
              }
              return ln;
            };
            const lines = src.split("\n");
            /** @type {string[]} */
            const zFns = [];
            /** @type {string[]} */
            const zBrs = [];
            for (const fn of entry.functions ?? []) {
              const r0 = fn.ranges?.[0];
              if (fn.functionName && r0 && r0.count === 0) {
                const ln = lineAt(r0.startOffset);
                zFns.push(`L${ln} ${fn.functionName}: ${(lines[ln - 1] ?? "").trim()}`);
              }
              for (let i = 1; i < (fn.ranges?.length ?? 0); i += 1) {
                const rg = fn.ranges[i];
                if (rg.count === 0) {
                  const ln = lineAt(rg.startOffset);
                  const snip = src
                    .slice(rg.startOffset, Math.min(rg.endOffset, rg.startOffset + 65))
                    .replace(/\s+/g, " ");
                  zBrs.push(`L${ln}: ${snip}`);
                }
              }
            }
            console.log(`\n=== CDP ${relPath} (0-fn=${zFns.length}, 0-br=${zBrs.length}) ===`);
            for (const f of zFns) console.log("  [FN]", f);
            for (const b of zBrs) console.log("  [BR]", b);
          }
          mkdirSync(CDP_COV_DIR, { recursive: true });
          writeFileSync(
            join(CDP_COV_DIR, `${relPath.replaceAll("/", "__")}.json`),
            JSON.stringify({ file: relPath, ...stats }),
          );
          if (process.env.CDP_COV_SUMMARY !== "1") {
            console.log(
              `[cdp:cov] ${relPath} | lines=${stats.linePct.toFixed(2)}% | branches=${stats.branchPct.toFixed(2)}% | funcs=${stats.funcPct.toFixed(2)}% | uncovered=[${stats.uncoveredLineNums.join(",")}]`,
            );
          }
        }
        return out;
      };

      const takeExceptions = () => exceptions.splice(0);
      const closeTab = async () => {
        offEvents();
        const cov =
          covEnabled && opts.autoReport !== false && !reported ? await reportCoverage() : {};
        await client.send("Target.closeTarget", { targetId });
        return cov;
      };

      return {
        evalPage,
        callModule,
        snapshotMetrics,
        takeCoverage,
        reportCoverage,
        takeExceptions,
        closeTab,
      };
    };

    return await fn({ chromeBin, origin: server.origin, openTab });
  } finally {
    if (cdp && browserContextId) {
      await cdp.send("Target.disposeBrowserContext", { browserContextId }).catch(() => {});
    }
    cdp?.close();
    await chrome.close();
    await server.close();
  }
}

/** @param {number[]} nums */
function formatLineRanges(nums) {
  if (!nums.length) return "";
  /** @type {string[]} */
  const parts = [];
  let start = nums[0];
  let prev = nums[0];
  for (let i = 1; i < nums.length; i += 1) {
    if (nums[i] === prev + 1) {
      prev = nums[i];
    } else {
      parts.push(start === prev ? String(start) : `${start}-${prev}`);
      start = nums[i];
      prev = nums[i];
    }
  }
  parts.push(start === prev ? String(start) : `${start}-${prev}`);
  return parts.join(" ");
}

if (process.argv.includes("--clean")) {
  rmSync(CDP_COV_DIR, { recursive: true, force: true });
  rmSync(REPORT_DIR, { recursive: true, force: true });
  sweepTempArtifacts();
}

if (process.argv.includes("--report")) {
  if (existsSync(CDP_COV_DIR)) {
    const entries = readdirSync(CDP_COV_DIR)
      .filter((f) => f.endsWith(".json"))
      .map((f) => JSON.parse(readFileSync(join(CDP_COV_DIR, f), "utf8")))
      .sort((a, b) => a.file.localeCompare(b.file));

    if (entries.length > 0) {
      let totL = 0;
      let covL = 0;
      let totB = 0;
      let covB = 0;
      let totF = 0;
      let covF = 0;
      for (const e of entries) {
        totL += e.totalLines;
        covL += e.coveredLines;
        totB += e.totalBranches;
        covB += e.coveredBranches;
        totF += e.totalFuncs;
        covF += e.coveredFuncs;
      }
      const allL = totL ? (covL / totL) * 100 : 100;
      const allB = totB ? (covB / totB) * 100 : 100;
      const allF = totF ? (covF / totF) * 100 : 100;

      const nameW = Math.max(14, ...entries.map((e) => e.file.length));
      const bar = "-".repeat(nameW + 46);
      const useColor = !process.env.NO_COLOR;
      const info = useColor ? "\x1b[34mℹ\x1b[0m" : "ℹ";
      /** @param {number} n @param {number} gate */
      const padPct = (n, gate) => {
        const s = n.toFixed(2).padStart(6);
        if (!useColor) return s;
        if (n >= gate) return `\x1b[32m${s}\x1b[0m`;
        if (n >= 80) return `\x1b[33m${s}\x1b[0m`;
        return `\x1b[31m${s}\x1b[0m`;
      };

      console.log(`${info} start of cdp coverage report`);
      console.log(`${info} ${bar}`);
      console.log(
        `${info} ${"file".padEnd(nameW)} | line % | branch % | funcs % | uncovered lines`,
      );
      console.log(`${info} ${bar}`);
      for (const e of entries) {
        const unc = formatLineRanges(e.uncoveredLineNums);
        const uncCol = useColor && unc ? `\x1b[2m${unc}\x1b[0m` : unc;
        console.log(
          `${info} ${e.file.padEnd(nameW)} | ${padPct(e.linePct, 95)} |   ${padPct(e.branchPct, 90)} |  ${padPct(e.funcPct, 95)} | ${uncCol}`,
        );
      }
      console.log(`${info} ${bar}`);
      console.log(
        `${info} ${"all cdp files".padEnd(nameW)} | ${padPct(allL, 95)} |   ${padPct(allB, 90)} |  ${padPct(allF, 95)} |`,
      );
      console.log(`${info} ${bar}`);
      console.log(`${info} end of cdp coverage report`);

      const mdRows = [
        ...entries.map((e) => ({
          File: `\`${e.file}\``,
          "Line %": `${e.linePct.toFixed(2)}%`,
          "Branch %": `${e.branchPct.toFixed(2)}%`,
          "Funcs %": `${e.funcPct.toFixed(2)}%`,
          "Uncovered Lines": formatLineRanges(e.uncoveredLineNums) || "—",
        })),
        {
          File: "**all cdp files**",
          "Line %": `**${allL.toFixed(2)}%**`,
          "Branch %": `**${allB.toFixed(2)}%**`,
          "Funcs %": `**${allF.toFixed(2)}%**`,
          "Uncovered Lines": "—",
        },
      ];
      writeFragment(
        "unit-cover-cdp.md",
        renderMarkdownTable(["File", "Line %", "Branch %", "Funcs %", "Uncovered Lines"], mdRows, [
          "left",
          "right",
          "right",
          "right",
          "left",
        ]),
      );
    }
    rmSync(CDP_COV_DIR, { recursive: true, force: true });
  }

  if (existsSync(REPORT_DIR)) {
    const files = readdirSync(REPORT_DIR)
      .filter((f) => f.endsWith(".json"))
      .sort();
    for (const f of files) {
      printReportTable(JSON.parse(readFileSync(join(REPORT_DIR, f), "utf8")));
    }
    rmSync(REPORT_DIR, { recursive: true, force: true });
  }
  sweepTempArtifacts();
}

if (process.argv.includes("--tee-node-cov")) {
  const { renderMarkdownTable, writeFragment } = await import("../.exert.mjs");
  let raw = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    process.stdout.write(chunk);
    raw += chunk;
  }
  const { stripVTControlCharacters } = await import("node:util");
  const clean = stripVTControlCharacters(raw);
  const m = clean.match(/start of coverage report([\s\S]*?)end of coverage report/);
  if (m) {
    /** @type {string[]} */
    const stack = [];
    /** @type {Array<Record<string, string>>} */
    const rows = [];
    for (const line of m[1].split("\n")) {
      const stripped = line.replace(/^[^a-zA-Z0-9|/-]*\s*/, "");
      if (!stripped.includes("|") || stripped.startsWith("file ") || stripped.startsWith("---"))
        continue;
      const parts = stripped.split("|");
      if (parts.length < 5) continue;
      const rawName = parts[0];
      const indent = (rawName.match(/^\s*/) ?? [""])[0].length;
      const name = rawName.trim();
      const l = parts[1].trim();
      const b = parts[2].trim();
      const f = parts[3].trim();
      const u = parts[4].trim();
      if (!name) continue;
      if (!l && !b && !f) {
        stack.length = indent;
        stack[indent] = name;
        continue;
      }
      if (name === "all files") {
        rows.push({
          File: "**all node files**",
          "Line %": `**${l}%**`,
          "Branch %": `**${b}%**`,
          "Funcs %": `**${f}%**`,
          "Uncovered Lines": "—",
        });
      } else {
        const prefix = stack.slice(0, indent).filter(Boolean);
        const fullPath = [...prefix, name].join("/");
        rows.push({
          File: `\`${fullPath}\``,
          "Line %": `${l}%`,
          "Branch %": `${b}%`,
          "Funcs %": `${f}%`,
          "Uncovered Lines": u || "—",
        });
      }
    }
    if (rows.length > 0) {
      writeFragment(
        "unit-cover-node.md",
        renderMarkdownTable(["File", "Line %", "Branch %", "Funcs %", "Uncovered Lines"], rows, [
          "left",
          "right",
          "right",
          "right",
          "left",
        ]),
      );
    }
  }
}
