// @ts-check
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, resolve, sep } from "node:path";

/**
 * @typedef {{
 *   Nodes: number,
 *   JSEventListeners: number,
 *   JSHeapUsedSize: number,
 *   LayoutCount: number,
 *   RecalcStyleCount: number,
 * }} CdpSnapshot
 */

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
  return "text/plain; charset=utf-8";
}

/**
 * @param {string} projectRoot
 * @param {Record<string, string>} pages
 */
export function startLocalServer(projectRoot, pages) {
  const allowedRoots = ["src", "layar", "tests", "node_modules"].map((d) =>
    resolve(projectRoot, d),
  );
  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    if (Object.hasOwn(pages, reqUrl.pathname)) {
      res.writeHead(200, { "content-type": mimeFor(reqUrl.pathname) });
      res.end(pages[reqUrl.pathname]);
      return;
    }
    const targetPath = resolve(projectRoot, `.${reqUrl.pathname}`);
    if (allowedRoots.some((root) => targetPath.startsWith(`${root}${sep}`))) {
      try {
        const body = await readFile(targetPath);
        res.writeHead(200, { "content-type": mimeFor(targetPath) });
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

  await new Promise((ok, bad) => {
    ws.addEventListener("open", () => ok(undefined), { once: true });
    ws.addEventListener("error", () => bad(new Error("CDP WebSocket failed")), { once: true });
  });

  ws.addEventListener("message", (ev) => {
    const msg =
      /** @type {{ id?: number, result?: Record<string, unknown>, error?: { message?: string } }} */ (
        JSON.parse(String(ev.data))
      );
    if (typeof msg.id !== "number") return;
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
    close() {
      for (const entry of pending.values()) entry.reject(new Error("CDP closed"));
      pending.clear();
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
    uncoveredLineNums,
  };
}

/**
 * @template T
 * @param {Record<string, string>} pages
 * @param {(ctx: {
 *   chromeBin: string,
 *   origin: string,
 *   openTab: (entryPath: string, opts?: { coverage?: boolean }) => Promise<{
 *     evalPage: <R>(expr: string) => Promise<R>,
 *     callModule: <R>(moduleUrl: string, exportName?: string, ...args: unknown[]) => Promise<R>,
 *     snapshotMetrics: (gc?: boolean) => Promise<CdpSnapshot>,
 *     takeCoverage: (urlSuffix: string) => Promise<any>,
 *     closeTab: () => Promise<void>
 *   }>
 * }) => Promise<T>} fn
 */
export async function withChromiumBrowser(pages, fn) {
  const chromeBin = findChromeBinary();
  const profileDir = mkdtempSync(resolve(tmpdir(), "lmnop-cdp-"));
  const server = await startLocalServer(process.cwd(), pages);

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
  ];
  if (process.env.CI || process.env.CHROME_NO_SANDBOX === "1" || process.getuid?.() === 0) {
    args.push("--no-sandbox", "--disable-setuid-sandbox");
  }

  const proc = spawn(chromeBin, [...args, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  /** @type {Awaited<ReturnType<typeof connectCdp>> | null} */
  let cdp = null;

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

    cdp = await connectCdp(String(wsUrl));
    const client = cdp;

    /**
     * @param {string} entryPath
     * @param {{ coverage?: boolean }} [opts]
     */
    const openTab = async (entryPath, opts = {}) => {
      const created = await client.send("Target.createTarget", { url: "about:blank" });
      const targetId = String(created.targetId);
      const attached = await client.send("Target.attachToTarget", { targetId, flatten: true });
      const sessionId = String(attached.sessionId);

      await client.send("Runtime.enable", {}, sessionId);
      await client.send("Page.enable", {}, sessionId);
      if (opts.coverage !== false) {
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
          `import(${JSON.stringify(moduleUrl)}).then((m) => m[${JSON.stringify(exportName)}](...${JSON.stringify(callArgs)}))`,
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

      const closeTab = async () => {
        await client.send("Target.closeTarget", { targetId });
      };

      return { evalPage, callModule, snapshotMetrics, takeCoverage, closeTab };
    };

    return await fn({ chromeBin, origin: server.origin, openTab });
  } finally {
    cdp?.close();
    if (proc.exitCode === null) {
      proc.kill("SIGKILL");
      await new Promise((r) => proc.once("exit", r));
    }
    await server.close();
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  }
}
