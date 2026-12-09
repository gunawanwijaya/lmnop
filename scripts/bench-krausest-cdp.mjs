// @ts-check
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, resolve, sep } from "node:path";

/** @returns {string} */
function findChromeBinary() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const candidates =
    process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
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
      // try next
    }
  }
  throw new Error("No Chrome/Chromium binary found. Set CHROME_BIN=/path/to/chromium.");
}

const KRAUSEST_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>lmnop vs vanillajs (Krausest-style)</title></head>
<body>
  <table><tbody id="tbody"></tbody></table>
  <script type="module">
    import { lmn, op } from "/src/index.js";

    const tbody = document.getElementById("tbody");
    const nextPaint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

    const adjectives = ["pretty","large","big","small","tall","short","long","handsome","plain","quaint","clean","elegant","easy","angry","crazy","helpful","mushy","odd","unsightly","adorable","important","inexpensive","cheap","expensive","fancy"];
    const colours = ["red","yellow","blue","green","pink","brown","purple","brown","white","black","orange"];
    const nouns = ["table","chair","house","bbq","desk","car","pony","cookie","sandwich","burger","pizza","mouse","keyboard"];

    let nextId = 1;
    function buildData(count) {
      const out = new Array(count);
      for (let i = 0; i < count; i += 1) {
        out[i] = {
          id: nextId++,
          label: adjectives[(i * 7) % adjectives.length] + " " + colours[(i * 5) % colours.length] + " " + nouns[(i * 3) % nouns.length],
        };
      }
      return out;
    }

    function createVanillaDriver() {
      let rows = [];
      let selected = null;
      const makeRow = (item) => {
        const tr = document.createElement("tr");
        const td1 = document.createElement("td");
        td1.textContent = String(item.id);
        const td2 = document.createElement("td");
        const a = document.createElement("a");
        a.textContent = item.label;
        td2.appendChild(a);
        tr.append(td1, td2);
        return { tr, a, item };
      };
      return {
        create(n) {
          rows = buildData(n).map(makeRow);
          const frag = document.createDocumentFragment();
          for (const r of rows) frag.appendChild(r.tr);
          tbody.replaceChildren(frag);
        },
        append(n) {
          const added = buildData(n).map(makeRow);
          const frag = document.createDocumentFragment();
          for (const r of added) { rows.push(r); frag.appendChild(r.tr); }
          tbody.appendChild(frag);
        },
        partialUpdate() {
          for (let i = 0; i < rows.length; i += 10) {
            rows[i].item.label += " !!!";
            rows[i].a.textContent = rows[i].item.label;
          }
        },
        select(idx) {
          if (selected) selected.tr.className = "";
          selected = rows[idx] ?? null;
          if (selected) selected.tr.className = "danger";
        },
        swap() {
          if (rows.length > 998) {
            const a = rows[1], b = rows[998];
            const bNext = b.tr.nextSibling;
            tbody.insertBefore(b.tr, a.tr);
            tbody.insertBefore(a.tr, bNext);
            rows[1] = b; rows[998] = a;
          }
        },
        remove(idx) {
          const [removed] = rows.splice(idx, 1);
          removed?.tr.remove();
        },
        clear() {
          rows = [];
          selected = null;
          tbody.textContent = "";
        },
      };
    }

    function createLmnopDriver() {
      let rows = [];
      let selected = null;
      const rowTpl = document.createElement("template");
      rowTpl.content.appendChild(
        lmn("tr", null, [
          lmn("td", { "data-lmn": "id" }),
          lmn("td", null, [lmn("a", { "data-lmn": "label" })]),
        ]),
      );

      const makeRow = (item) => {
        let labelEl;
        const tr = lmn(rowTpl, {
          do(_el, slots) {
            lmn(slots.id, null, String(item.id));
            lmn(slots.label, null, item.label);
            labelEl = slots.label[0];
          },
        });
        return { tr, a: labelEl, item };
      };

      return {
        create(n) {
          rows = buildData(n).map(makeRow);
          const frag = document.createDocumentFragment();
          for (const r of rows) frag.appendChild(r.tr);
          tbody.replaceChildren(frag);
        },
        append(n) {
          const added = buildData(n).map(makeRow);
          const frag = document.createDocumentFragment();
          for (const r of added) { rows.push(r); frag.appendChild(r.tr); }
          tbody.appendChild(frag);
        },
        partialUpdate() {
          for (let i = 0; i < rows.length; i += 10) {
            rows[i].item.label += " !!!";
            lmn(rows[i].a, null, rows[i].item.label);
          }
        },
        select(idx) {
          if (selected) lmn(selected.tr, { class: false });
          selected = rows[idx] ?? null;
          if (selected) lmn(selected.tr, { class: "danger" });
        },
        swap() {
          if (rows.length > 998) {
            const a = rows[1], b = rows[998];
            const bNext = b.tr.nextSibling;
            tbody.insertBefore(b.tr, a.tr);
            tbody.insertBefore(a.tr, bNext);
            rows[1] = b; rows[998] = a;
          }
        },
        remove(idx) {
          const [removed] = rows.splice(idx, 1);
          removed?.tr.remove();
        },
        clear() {
          rows = [];
          selected = null;
          tbody.replaceChildren();
        },
      };
    }

    async function measure(fn) {
      const t0 = performance.now();
      fn();
      await nextPaint();
      return performance.now() - t0;
    }

    window.__runSuite = async (mode) => {
      await op();
      const d = mode === "lmnop" ? createLmnopDriver() : createVanillaDriver();
      d.clear();
      await nextPaint();

      const res = {};
      res.create1k = await measure(() => d.create(1000));
      res.replace1k = await measure(() => d.create(1000));
      res.partialUpdate = await measure(() => d.partialUpdate());
      res.selectRow = await measure(() => d.select(5));
      res.swapRows = await measure(() => d.swap());
      res.removeRow = await measure(() => d.remove(5));
      res.append1k = await measure(() => d.append(1000));
      res.clear = await measure(() => d.clear());
      res.create10k = await measure(() => d.create(10000));
      d.clear();
      await nextPaint();
      return res;
    };
  </script>
</body>
</html>`;

/**
 * @param {string} projectRoot
 * @returns {Promise<{ origin: string, close: () => Promise<void> }>}
 */
async function startServer(projectRoot) {
  const srcRoot = resolve(projectRoot, "src");
  const server = createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    if (reqUrl.pathname === "/__krausest.html") {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(KRAUSEST_HTML);
      return;
    }
    if (reqUrl.pathname.startsWith("/src/")) {
      const targetPath = resolve(projectRoot, `.${reqUrl.pathname}`);
      if (!targetPath.startsWith(`${srcRoot}${sep}`)) {
        res.writeHead(403);
        res.end();
        return;
      }
      const body = await readFile(targetPath);
      res.writeHead(200, {
        "content-type":
          extname(targetPath) === ".js" ? "text/javascript; charset=utf-8" : "text/plain",
      });
      res.end(body);
      return;
    }
    res.writeHead(204);
    res.end();
  });

  await new Promise((ok) => {
    server.listen(0, "127.0.0.1", () => ok(undefined));
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Failed to bind server");
  return {
    origin: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise((ok) => server.close(() => ok(undefined))),
  };
}

/** @param {string} wsUrl */
async function connectCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;
  /** @type {Map<number, { resolve: (v: Record<string, unknown>) => void, reject: (e: Error) => void }>} */
  const pending = new Map();
  await new Promise((ok, bad) => {
    ws.addEventListener("open", () => ok(undefined), { once: true });
    ws.addEventListener("error", () => bad(new Error("CDP connect failed")), { once: true });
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
     * @returns {Promise<Record<string, unknown>>}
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
      ws.close();
    },
  };
}

async function main() {
  const chromeBin = findChromeBinary();
  const profileDir = mkdtempSync(resolve(tmpdir(), "lmnop-krausest-"));
  const server = await startServer(process.cwd());
  const args = [
    "--headless=new",
    "--remote-debugging-port=0",
    `--user-data-dir=${profileDir}`,
    "--no-first-run",
    "--disable-extensions",
    "--mute-audio",
  ];
  if (process.env.CI || process.env.CHROME_NO_SANDBOX === "1" || process.getuid?.() === 0) {
    args.push("--no-sandbox");
  }
  const proc = spawn(chromeBin, [...args, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  /** @type {Awaited<ReturnType<typeof connectCdp>> | null} */
  let cdp = null;

  try {
    const wsUrl = await new Promise((ok, bad) => {
      let buf = "";
      const timer = setTimeout(() => bad(new Error("Timed out waiting for CDP")), 10_000);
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
    const created = await client.send("Target.createTarget", {
      url: `${server.origin}/__krausest.html`,
    });
    const attached = await client.send("Target.attachToTarget", {
      targetId: String(created.targetId),
      flatten: true,
    });
    const sessionId = String(attached.sessionId);
    await client.send("Runtime.enable", {}, sessionId);

    /**
     * @param {string} expression
     * @returns {Promise<Record<string, number>>}
     */
    const evalPage = async (expression) => {
      for (let i = 0; i < 40; i += 1) {
        const probe = await client.send(
          "Runtime.evaluate",
          { expression: "Boolean(window.__runSuite)", returnByValue: true },
          sessionId,
        );
        const probeRes = /** @type {{ value?: unknown } | undefined} */ (probe.result);
        if (probeRes?.value === true) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      const out = await client.send(
        "Runtime.evaluate",
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      );
      if (out.exceptionDetails) throw new Error(JSON.stringify(out.exceptionDetails));
      const resultObj = /** @type {{ value?: unknown } | undefined} */ (out.result);
      return /** @type {Record<string, number>} */ (resultObj?.value);
    };

    // Warmup both drivers, then run 3 interleaved rounds and take medians
    await evalPage('window.__runSuite("vanilla")');
    await evalPage('window.__runSuite("lmnop")');

    const keys = [
      "create1k",
      "replace1k",
      "partialUpdate",
      "selectRow",
      "swapRows",
      "removeRow",
      "append1k",
      "clear",
      "create10k",
    ];
    /** @type {Record<string, number[]>} */
    const vRuns = Object.fromEntries(keys.map((k) => [k, []]));
    /** @type {Record<string, number[]>} */
    const lRuns = Object.fromEntries(keys.map((k) => [k, []]));

    for (let r = 0; r < 3; r += 1) {
      const v = await evalPage('window.__runSuite("vanilla")');
      const l = await evalPage('window.__runSuite("lmnop")');
      for (const k of keys) {
        vRuns[k].push(v[k]);
        lRuns[k].push(l[k]);
      }
    }

    /** @param {number[]} arr */
    const median = (arr) => [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)];
    let ratioProd = 1;
    const rows = keys.map((k) => {
      const vMs = median(vRuns[k]);
      const lMs = median(lRuns[k]);
      const ratio = lMs / Math.max(vMs, 0.1);
      ratioProd *= ratio;
      return {
        Operation: k,
        "lmnop (ms)": Number(lMs.toFixed(2)),
        "vanilla (ms)": Number(vMs.toFixed(2)),
        "Ratio (lmnop/vanilla)": `${ratio.toFixed(2)}x`,
      };
    });

    const geoMean = ratioProd ** (1 / keys.length);
    console.table(rows);
    console.log(`[krausest] Geometric mean slowdown vs vanillajs: ${geoMean.toFixed(2)}x`);

    mkdirSync(".cache/artifacts", { recursive: true });
    writeFileSync(
      ".cache/artifacts/bench-krausest.json",
      `${JSON.stringify({ timestamp: new Date().toISOString(), geoMean, rows }, null, 2)}\n`,
    );
  } finally {
    cdp?.close();
    if (proc.exitCode === null) {
      proc.kill("SIGKILL");
      await new Promise((r) => proc.once("exit", r));
    }
    await server.close();
    rmSync(profileDir, { recursive: true, force: true });
  }
}

await main();
