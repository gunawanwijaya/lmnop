// @ts-check
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { beginFragment, writeFragment } from "../scripts/sync-readme.mjs";
import { op, ssr } from "../src/lmnop.js";
import {
  cdpModule,
  flush,
  flushBenchTables,
  readIntFlag,
  recordReport,
  withBrowser,
} from "./_lib.test.mjs";

const BURST_ROWS = readIntFlag("burst", 25_000);
const STREAM_ROWS = readIntFlag("stream", 100_000);
const CHUNK_ROWS = readIntFlag("chunk", 2_500);
const WINDOW_ROWS = readIntFlag("window", 5_000);
const SIGNAL_SLOTS = readIntFlag("signals", 10_000);
const SIGNAL_TICKS = readIntFlag("ticks", 10);
const RACE_OPS = readIntFlag("races", 2_500);

/** @param {number} bytes */
const formatMiB = (bytes) => `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;

/** @param {typeof import("../src/lmnop.js")} deps */
function lmnBrowserBench({ lmn, op }) {
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
  const getRoot = () => {
    const el = document.getElementById("root");
    if (!el) throw new Error("Missing #root mount");
    return el;
  };
  const buildRowSlot = () => {
    const node = document.createElement("tr");
    const c0 = document.createElement("td");
    const t0 = document.createTextNode("");
    c0.appendChild(t0);
    const c1 = document.createElement("td");
    const t1 = document.createTextNode("");
    c1.appendChild(t1);
    const c2 = document.createElement("td");
    const t2 = document.createTextNode("");
    c2.appendChild(t2);
    node.append(c0, c1, c2);
    return { node, t0, t1, t2 };
  };
  /**
   * @param {{ t0: Text, t1: Text, t2: Text }} slot
   * @param {number} id
   */
  const updateRowSlot = (slot, id) => {
    slot.t0.nodeValue = String(id);
    slot.t1.nodeValue = `item-${id}`;
    slot.t2.nodeValue = String((id * 37) & 0xffff);
  };

  /** @type {((items: number[]) => void) | null} */
  let pushStreamChunk = null;
  /** @type {number[]} */
  let chunkBuffer = [];

  return {
    async mountEmpty() {
      pushStreamChunk = null;
      await op();
      getRoot().replaceChildren(lmn("div", { id: "idle" }));
      await nextFrame();
    },

    /** @param {number} totalRows */
    async runBurstPrepend(totalRows) {
      await op();
      const tbody = lmn("tbody");
      getRoot().replaceChildren(lmn("table", null, [tbody]));
      await nextFrame();

      const t0 = performance.now();
      const frag = document.createDocumentFragment();
      for (let i = 0; i < totalRows; i += 1) {
        const slot = buildRowSlot();
        updateRowSlot(slot, i);
        frag.appendChild(slot.node);
      }
      tbody.prepend(frag);
      await nextFrame();
      const elapsedMs = performance.now() - t0;
      return {
        elapsedMs,
        totalOps: totalRows,
        opsPerSec: Math.round((totalRows / elapsedMs) * 1000),
      };
    },

    /**
     * @param {number} maxLiveRows
     * @param {number} chunkRows
     */
    async initWindowedStream(maxLiveRows, chunkRows) {
      await op({ key: "bench" }, async () => {
        const tbody = lmn("tbody", {
          do(el) {
            const ring = new Array(maxLiveRows);
            let head = 0;
            const initFrag = document.createDocumentFragment();
            for (let i = 0; i < maxLiveRows; i += 1) {
              const slot = buildRowSlot();
              updateRowSlot(slot, i);
              ring[i] = slot;
              initFrag.appendChild(slot.node);
            }
            el.appendChild(initFrag);

            pushStreamChunk = (items) => {
              const take = Math.min(items.length, maxLiveRows);
              head = (((head - take) % maxLiveRows) + maxLiveRows) % maxLiveRows;
              const frag = document.createDocumentFragment();
              for (let i = 0; i < take; i += 1) {
                const slot = ring[(head + i) % maxLiveRows];
                updateRowSlot(slot, items[i]);
                frag.appendChild(slot.node);
              }
              el.insertBefore(frag, el.firstChild);
            };
          },
        });
        chunkBuffer = new Array(chunkRows);
        getRoot().replaceChildren(lmn("table", null, [tbody]));
      });
      await nextFrame();
    },

    /**
     * @param {number} startRow
     * @param {number} sliceRows
     * @param {number} chunkRows
     */
    runWindowSlice(startRow, sliceRows, chunkRows) {
      if (!pushStreamChunk) throw new Error("stream not initialized");
      let done = 0;
      const t0 = performance.now();
      while (done < sliceRows) {
        const batch = Math.min(chunkRows, sliceRows - done);
        const buf = batch === chunkBuffer.length ? chunkBuffer : new Array(batch);
        for (let i = 0; i < batch; i += 1) buf[i] = startRow + done + i;
        pushStreamChunk(buf);
        done += batch;
      }
      return performance.now() - t0;
    },

    async finishWindowedStream() {
      await nextFrame();
    },

    /**
     * @param {number} slotCount
     * @param {number} ticks
     */
    async runSignalsAndListeners(slotCount, ticks) {
      pushStreamChunk = null;
      let clicks = 0;
      const onClick = () => {
        clicks += 1;
      };
      return op({ key: "bench", state: { tick: 0 } }, async ({ state, signal, bind }) => {
        const host = lmn("div", { id: "sig-host" });
        const frag = document.createDocumentFragment();
        const readTick = () => state.tick;

        for (let i = 0; i < slotCount; i += 1) {
          const text = document.createTextNode("");
          bind(readTick, (v) => {
            text.nodeValue = String(v);
          });
          frag.appendChild(
            lmn(
              "button",
              {
                type: "button",
                do(el) {
                  el.addEventListener("click", onClick, { signal });
                },
              },
              text,
            ),
          );
        }
        host.appendChild(frag);
        getRoot().replaceChildren(host);
        await nextFrame();

        const t0 = performance.now();
        for (let t = 1; t <= ticks; t += 1) {
          state.tick = t;
          await Promise.resolve();
        }
        await nextFrame();
        const elapsedMs = performance.now() - t0;
        const totalOps = slotCount * ticks;
        return {
          elapsedMs,
          totalOps,
          opsPerSec: Math.round((totalOps / elapsedMs) * 1000),
          clicks,
        };
      });
    },

    /** @param {number} totalRaces */
    async runAsyncRaceStorm(totalRaces) {
      pushStreamChunk = null;
      const statusEl = lmn("output", { id: "race-out" });
      /** @type {any} */
      let raceState;

      await op({ key: "bench" });
      await op({ key: "race-ui", state: { winner: -1 } }, async ({ state, bind }) => {
        raceState = state;
        bind(
          () => state.winner,
          (v) => {
            lmn(statusEl, null, String(v));
          },
        );
        getRoot().replaceChildren(statusEl);
      });
      await nextFrame();

      let highestCommitted = -1;
      let staleCommits = 0;
      const pending = new Array(totalRaces);
      const t0 = performance.now();
      for (let seq = 0; seq < totalRaces; seq += 1) {
        const reverseDelayMs = ((totalRaces - 1 - seq) % 7) + 1;
        const unabortable = (seq & 3) === 0;
        pending[seq] = op({ key: "race-bench" }, ({ signal }) => {
          return new Promise((resolve, reject) => {
            const timer = setTimeout(() => resolve(seq), reverseDelayMs);
            if (!unabortable) {
              signal.addEventListener(
                "abort",
                () => {
                  clearTimeout(timer);
                  reject(new DOMException("Superseded", "AbortError"));
                },
                { once: true },
              );
            }
          });
        }).then((res) => {
          if (res !== undefined) {
            const val = Number(res);
            if (val < highestCommitted) staleCommits += 1;
            highestCommitted = val;
            raceState.winner = val;
          }
        });
      }

      await Promise.all(pending);
      await new Promise((r) => setTimeout(r, 12));
      await nextFrame();
      const elapsedMs = performance.now() - t0;
      if (statusEl.textContent !== String(totalRaces - 1)) staleCommits += 1;
      return {
        elapsedMs,
        totalOps: totalRaces,
        opsPerSec: Math.round((totalRaces / elapsedMs) * 1000),
        staleCommits,
      };
    },

    async teardownAll() {
      pushStreamChunk = null;
      await op();
      getRoot().replaceChildren(lmn("div", { id: "cleared" }));
      await nextFrame();
      await new Promise((r) => setTimeout(r, 0));
    },
  };
}

/** @param {typeof import("../src/lmnop.js")} deps */
function krausestBrowserBench({ lmn, op }) {
  const nextPaint = () =>
    new Promise((r) => requestAnimationFrame(() => setTimeout(() => r(undefined), 0)));
  const adjectives = [
    "pretty",
    "large",
    "big",
    "small",
    "tall",
    "short",
    "long",
    "handsome",
    "plain",
    "quaint",
    "clean",
    "elegant",
    "easy",
    "angry",
    "crazy",
    "helpful",
    "mushy",
    "odd",
    "unsightly",
    "adorable",
    "important",
    "inexpensive",
    "cheap",
    "expensive",
    "fancy",
  ];
  const colours = [
    "red",
    "yellow",
    "blue",
    "green",
    "pink",
    "brown",
    "purple",
    "brown",
    "white",
    "black",
    "orange",
  ];
  const nouns = [
    "table",
    "chair",
    "house",
    "bbq",
    "desk",
    "car",
    "pony",
    "cookie",
    "sandwich",
    "burger",
    "pizza",
    "mouse",
    "keyboard",
  ];
  let nextId = 1;
  /** @param {number} count */
  const buildData = (count) => {
    const out = new Array(count);
    for (let i = 0; i < count; i += 1) {
      out[i] = {
        id: nextId++,
        label: `${adjectives[(i * 7) % adjectives.length]} ${colours[(i * 5) % colours.length]} ${nouns[(i * 3) % nouns.length]}`,
      };
    }
    return out;
  };
  const getTbody = () => {
    const el = document.getElementById("tbody");
    if (!el) throw new Error("Missing #tbody mount");
    return el;
  };

  const createVanillaDriver = () => {
    const tbody = getTbody();
    /** @type {Array<{ tr: HTMLTableRowElement, a: HTMLAnchorElement, item: { id: number, label: string } }>} */
    let rows = [];
    /** @type {{ tr: HTMLTableRowElement, a: HTMLAnchorElement, item: { id: number, label: string } } | null} */
    let selected = null;
    /** @param {{ id: number, label: string }} item */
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
      create(/** @type {number} */ n) {
        rows = buildData(n).map(makeRow);
        const frag = document.createDocumentFragment();
        for (const r of rows) frag.appendChild(r.tr);
        tbody.replaceChildren(frag);
      },
      append(/** @type {number} */ n) {
        const added = buildData(n).map(makeRow);
        const frag = document.createDocumentFragment();
        for (const r of added) {
          rows.push(r);
          frag.appendChild(r.tr);
        }
        tbody.appendChild(frag);
      },
      partialUpdate() {
        for (let i = 0; i < rows.length; i += 10) {
          rows[i].item.label += " !!!";
          rows[i].a.textContent = rows[i].item.label;
        }
      },
      select(/** @type {number} */ idx) {
        if (selected) selected.tr.className = "";
        selected = rows[idx] ?? null;
        if (selected) selected.tr.className = "danger";
      },
      swap() {
        if (rows.length > 998) {
          const a = rows[1];
          const b = rows[998];
          const bNext = b.tr.nextSibling;
          tbody.insertBefore(b.tr, a.tr);
          tbody.insertBefore(a.tr, bNext);
          rows[1] = b;
          rows[998] = a;
        }
      },
      remove(/** @type {number} */ idx) {
        const [removed] = rows.splice(idx, 1);
        removed?.tr.remove();
      },
      clear() {
        rows = [];
        selected = null;
        tbody.textContent = "";
      },
    };
  };

  const createLmnopDriver = () => {
    const tbody = getTbody();
    /** @type {Array<{ tr: Element, a: Element, item: { id: number, label: string } }>} */
    let rows = [];
    /** @type {{ tr: Element, a: Element, item: { id: number, label: string } } | null} */
    let selected = null;
    const rowTpl = document.createElement("template");
    rowTpl.content.appendChild(
      lmn("tr", null, [
        lmn("td", { "data-lmn": "id" }),
        lmn("td", null, [lmn("a", { "data-lmn": "label" })]),
      ]),
    );
    /** @param {{ id: number, label: string }} item */
    const makeRow = (item) => {
      /** @type {Element | undefined} */
      let labelEl;
      const tr = lmn(rowTpl, {
        do(_el, slots) {
          lmn(slots.id, null, String(item.id));
          lmn(slots.label, null, item.label);
          labelEl = slots.label[0];
        },
      });
      return { tr, a: /** @type {Element} */ (labelEl), item };
    };
    return {
      create(/** @type {number} */ n) {
        rows = buildData(n).map(makeRow);
        const frag = document.createDocumentFragment();
        for (const r of rows) frag.appendChild(r.tr);
        tbody.replaceChildren(frag);
      },
      append(/** @type {number} */ n) {
        const added = buildData(n).map(makeRow);
        const frag = document.createDocumentFragment();
        for (const r of added) {
          rows.push(r);
          frag.appendChild(r.tr);
        }
        tbody.appendChild(frag);
      },
      partialUpdate() {
        for (let i = 0; i < rows.length; i += 10) {
          rows[i].item.label += " !!!";
          lmn(rows[i].a, null, rows[i].item.label);
        }
      },
      select(/** @type {number} */ idx) {
        if (selected) lmn(selected.tr, { class: false });
        selected = rows[idx] ?? null;
        if (selected) lmn(selected.tr, { class: "danger" });
      },
      swap() {
        if (rows.length > 998) {
          const a = rows[1];
          const b = rows[998];
          const bNext = b.tr.nextSibling;
          tbody.insertBefore(b.tr, a.tr);
          tbody.insertBefore(a.tr, bNext);
          rows[1] = b;
          rows[998] = a;
        }
      },
      remove(/** @type {number} */ idx) {
        const [removed] = rows.splice(idx, 1);
        removed?.tr.remove();
      },
      clear() {
        rows = [];
        selected = null;
        tbody.replaceChildren();
      },
    };
  };

  /** @param {() => void} fn */
  const measure = async (fn) => {
    const t0 = performance.now();
    fn();
    await nextPaint();
    return performance.now() - t0;
  };

  return {
    /** @param {"lmnop" | "vanilla"} mode */
    async runSuite(mode) {
      await op();
      const d = mode === "lmnop" ? createLmnopDriver() : createVanillaDriver();
      d.clear();
      await nextPaint();
      const res = {
        create1k: await measure(() => d.create(1000)),
        replace1k: await measure(() => d.create(1000)),
        partialUpdate: await measure(() => d.partialUpdate()),
        selectRow: await measure(() => d.select(5)),
        swapRows: await measure(() => d.swap()),
        removeRow: await measure(() => d.remove(5)),
        append1k: await measure(() => d.append(1000)),
        clear: await measure(() => d.clear()),
        create10k: await measure(() => d.create(10000)),
      };
      d.clear();
      await nextPaint();
      return res;
    },
  };
}

test("lmnop (bench)", async (t) => {
  t.after(flushBenchTables);

  await t.test("op (Node -> bench-lmnop-op.md)", async (t) => {
    beginFragment("bench-lmnop-op.md");
    /** @type {Array<{ Workload: string, Throughput: string, Elapsed: string, Check: string }>} */
    const rows = [];

    await t.test("1. Wide fan-out (1->1000 x 50)", async () => {
      const subsCount = 1_000;
      const ticks = 50;
      let sink = 0;
      let elapsedMs = 0;
      await op({ key: "bench-wide", state: { v: 0 } }, async ({ state, bind, abort }) => {
        for (let i = 0; i < subsCount; i += 1) {
          bind(
            () => state.v,
            (val) => {
              sink += Number(val);
            },
          );
        }
        const t0 = performance.now();
        for (let tick = 1; tick <= ticks; tick += 1) {
          state.v = tick;
          await flush();
        }
        elapsedMs = performance.now() - t0;
        abort();
      });
      rows.push({
        Workload: `1. Wide fan-out (1->${subsCount} x ${ticks})`,
        Throughput: `${Math.round(((subsCount * ticks) / elapsedMs) * 1000).toLocaleString()} upd/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `sink=${sink}`,
      });
    });

    await t.test("2. Diamond coalescing (4->1 x 2000)", async () => {
      const ticks = 2_000;
      let evals = 0;
      let last = 0;
      let elapsedMs = 0;
      await op(
        { key: "bench-diamond", state: { a: 0, b: 0, c: 0, d: 0 } },
        async ({ state, bind, abort }) => {
          bind(
            () => state.a + state.b + state.c + state.d,
            (val) => {
              evals += 1;
              last = Number(val);
            },
          );
          evals = 0;
          const t0 = performance.now();
          for (let tick = 1; tick <= ticks; tick += 1) {
            state.a = tick;
            state.b = tick * 2;
            state.c = tick * 3;
            state.d = tick * 4;
            await flush();
          }
          elapsedMs = performance.now() - t0;
          abort();
        },
      );
      rows.push({
        Workload: `2. Diamond coalescing (4->1 x ${ticks})`,
        Throughput: `${Math.round((ticks / elapsedMs) * 1000).toLocaleString()} ticks/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `evals=${evals}/${ticks}, last=${last}`,
      });
    });

    await t.test("3. Dynamic branch switch (5000 ticks)", async () => {
      const ticks = 5_000;
      let seen = 0;
      let elapsedMs = 0;
      await op(
        { key: "bench-dyn", state: { flag: true, a: 1, b: 2 } },
        async ({ state, bind, abort }) => {
          bind(
            () => (state.flag ? state.a : state.b),
            (v) => {
              seen = Number(v);
            },
          );
          const t0 = performance.now();
          for (let tick = 1; tick <= ticks; tick += 1) {
            state.flag = (tick & 1) === 0;
            if (state.flag) state.a = tick;
            else state.b = tick;
            await flush();
          }
          elapsedMs = performance.now() - t0;
          abort();
        },
      );
      rows.push({
        Workload: `3. Dynamic branch switch (${ticks} ticks)`,
        Throughput: `${Math.round((ticks / elapsedMs) * 1000).toLocaleString()} ticks/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `last=${seen}`,
      });
    });

    await t.test("4. Scope create/bind/abort (5000)", async () => {
      const cycles = 5_000;
      const heapBefore = process.memoryUsage().heapUsed;
      const t0 = performance.now();
      for (let i = 0; i < cycles; i += 1) {
        await op({ key: "bench-churn", state: { x: i } }, ({ state, bind, abort }) => {
          bind(
            () => state.x,
            () => {},
          );
          abort();
        });
      }
      const elapsedMs = performance.now() - t0;
      const deltaMiB = ((process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024)).toFixed(2);
      rows.push({
        Workload: `4. Scope create/bind/abort (${cycles})`,
        Throughput: `${Math.round((cycles / elapsedMs) * 1000).toLocaleString()} ops/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `heapDelta=${deltaMiB} MiB`,
      });
    });

    await t.test("5. Keyed race storm (5000 ops, 4 lanes)", async () => {
      const totalOps = 5_000;
      const lanes = ["r0", "r1", "r2", "r3"];
      /** @type {Record<string, number>} */
      const highest = Object.fromEntries(lanes.map((k) => [k, -1]));
      let stale = 0;
      const pending = new Array(totalOps);
      const t0 = performance.now();
      for (let i = 0; i < totalOps; i += 1) {
        const lane = lanes[i & 3];
        pending[i] = op({ key: lane }, async () => i).then((res) => {
          if (res !== undefined) {
            if (res < highest[lane]) stale += 1;
            highest[lane] = res;
          }
        });
      }
      await Promise.all(pending);
      const elapsedMs = performance.now() - t0;
      await op();
      assert.equal(stale, 0, `Stale race commits: ${stale}`);
      rows.push({
        Workload: `5. Keyed race storm (${totalOps} ops, 4 lanes)`,
        Throughput: `${Math.round((totalOps / elapsedMs) * 1000).toLocaleString()} ops/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `stale=${stale}`,
      });
    });

    await t.test("6. Derived memo skip (1000 x 100)", async () => {
      const selectors = 1_000;
      const switches = 100;
      let applies = 0;
      let elapsedMs = 0;
      await op({ key: "bench-memo", state: { selected: -1 } }, async ({ state, bind, abort }) => {
        for (let i = 0; i < selectors; i += 1) {
          bind(
            () => state.selected === i,
            () => {
              applies += 1;
            },
          );
        }
        applies = 0;
        const t0 = performance.now();
        for (let tick = 0; tick < switches; tick += 1) {
          state.selected = tick % selectors;
          await flush();
        }
        elapsedMs = performance.now() - t0;
        abort();
      });
      rows.push({
        Workload: `6. Derived memo skip (${selectors} x ${switches})`,
        Throughput: `${Math.round(((selectors * switches) / elapsedMs) * 1000).toLocaleString()} chk/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `applies=${applies}/${switches * 2 - 1}`,
      });
    });

    await t.test("7. Standalone state/bind/dispose (10000)", async () => {
      const cycles = 10_000;
      const shared = op.state({ v: 0 });
      const heapBefore = process.memoryUsage().heapUsed;
      const t0 = performance.now();
      for (let i = 0; i < cycles; i += 1) {
        const dispose = op.bind(() => {
          void shared.v;
        });
        if ((i & 63) === 0) {
          shared.v = i;
          await flush();
        }
        dispose();
      }
      const elapsedMs = performance.now() - t0;
      const deltaMiB = ((process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024)).toFixed(2);
      rows.push({
        Workload: `7. Standalone state/bind/dispose (${cycles})`,
        Throughput: `${Math.round((cycles / elapsedMs) * 1000).toLocaleString()} ops/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `heapDelta=${deltaMiB} MiB`,
      });
    });

    recordReport({
      title: "bench-node: op",
      columns: ["Workload", "Throughput", "Elapsed", "Check"],
      align: ["left", "right", "right", "left"],
      codeCols: ["Throughput", "Elapsed", "Check"],
      rows,
      fragment: "bench-lmnop-op.md",
    });
  });

  await t.test("ssr (Node -> bench-lmnop-ssr.md)", async (t) => {
    beginFragment("bench-lmnop-ssr.md");
    /** @type {Array<{ Workload: string, Throughput: string, Elapsed: string, Check: string }>} */
    const rows = [];

    await t.test("1. Template table render (1000 rows x 10)", () => {
      const rowCount = 1_000;
      const rounds = 10;
      ssr.tpl(
        "bench-row",
        '<template><tr class="row"><td data-lmn="id"></td><td data-lmn="name"></td><td data-lmn="price"></td></tr></template>',
      );
      let htmlLen = 0;
      const t0 = performance.now();
      for (let r = 0; r < rounds; r += 1) {
        const list = new Array(rowCount);
        for (let i = 0; i < rowCount; i += 1) {
          list[i] = ssr("#bench-row", {
            "data-idx": i,
            do(_el, { id, name, price }) {
              ssr(id, null, i + 1);
              ssr(name, null, `Kopi Susu #${i}`);
              ssr(price, null, "Rp 18.000");
            },
          });
        }
        htmlLen = String(ssr("table", null, [ssr("tbody", null, list)])).length;
      }
      const elapsedMs = performance.now() - t0;
      ssr.tpl("bench-row", null);
      rows.push({
        Workload: `1. Template table render (${rowCount} rows x ${rounds})`,
        Throughput: `${Math.round(((rowCount * rounds) / elapsedMs) * 1000).toLocaleString()} rows/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `bytes=${htmlLen.toLocaleString()}`,
      });
    });

    for (const [label, dirty] of /** @type {const} */ ([
      ["2. Clean text tree (10,000 nodes)", false],
      ["3. XSS-escaped tree (10,000 nodes)", true],
    ])) {
      await t.test(label, () => {
        const nodeCount = 10_000;
        const sample = dirty
          ? 'Es Kopi <script>alert("xss")</script> & "Gula Aren"'
          : "Es Kopi Susu Gula Aren 250ml";
        const t0 = performance.now();
        const items = new Array(nodeCount);
        for (let i = 0; i < nodeCount; i += 1) {
          items[i] = ssr("li", { class: "item", "data-id": i }, sample);
        }
        const html = String(ssr("ul", null, items));
        const elapsedMs = performance.now() - t0;
        rows.push({
          Workload: label,
          Throughput: `${Math.round((nodeCount / elapsedMs) * 1000).toLocaleString()} nodes/s`,
          Elapsed: `${elapsedMs.toFixed(1)} ms`,
          Check: `bytes=${html.length.toLocaleString()}`,
        });
      });
    }

    await t.test("4. Async op + ssr track() (2,000 reqs)", async () => {
      const requests = 2_000;
      ssr.tpl(
        "bench-card",
        '<template><article><h3 data-lmn="title"></h3><span data-lmn="price"></span></article></template>',
      );
      let lastLen = 0;
      const t0 = performance.now();
      for (let i = 0; i < requests; i += 1) {
        let page;
        await op({ key: "bench-ssr-req" }, ({ track }) => {
          page = ssr("#bench-card", {
            id: `c-${i}`,
            do(_el, { title, price }) {
              track(
                Promise.resolve().then(() => {
                  ssr(title, null, `Item ${i}`);
                  ssr(price, null, "Rp 20.000");
                }),
              );
            },
          });
        });
        lastLen = String(page).length;
      }
      const elapsedMs = performance.now() - t0;
      ssr.tpl("bench-card", null);
      rows.push({
        Workload: `4. Async op + ssr track() (${requests.toLocaleString()} reqs)`,
        Throughput: `${Math.round((requests / elapsedMs) * 1000).toLocaleString()} req/s`,
        Elapsed: `${elapsedMs.toFixed(1)} ms`,
        Check: `bytes=${lastLen}`,
      });
    });

    recordReport({
      title: "bench-node: ssr",
      columns: ["Workload", "Throughput", "Elapsed", "Check"],
      align: ["left", "right", "right", "left"],
      codeCols: ["Throughput", "Elapsed", "Check"],
      rows,
      fragment: "bench-lmnop-ssr.md",
    });
  });

  await t.test("lmn (CDP -> bench-lmnop-lmn.md)", async (t) => {
    beginFragment("bench-lmnop-lmn.md");
    const pages = {
      "/lmn-bench.html": '<!doctype html><html><body><div id="root"></div></body></html>',
      "/__cdp/lmn-bench.mjs": cdpModule(lmnBrowserBench, { "/src/lmnop.js": ["lmn", "op"] }),
      "/__krausest.html":
        '<!doctype html><html><body><table><tbody id="tbody"></tbody></table></body></html>',
      "/__cdp/krausest.mjs": cdpModule(krausestBrowserBench, { "/src/lmnop.js": ["lmn", "op"] }),
    };

    let lmnMd = "";
    let krausestMd = "";

    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/lmn-bench.html", { coverage: false });
      const mod = "/__cdp/lmn-bench.mjs";

      await tab.callModule(mod, "mountEmpty");
      const base = await tab.snapshotMetrics();
      let prevLayouts = base.LayoutCount;

      /** @type {Array<Record<string, string | number>>} */
      const rows = [
        {
          Phase: "0. Baseline (idle)",
          Throughput: "—",
          Elapsed: "—",
          Nodes: base.Nodes,
          Listeners: base.JSEventListeners,
          HeapUsed: formatMiB(base.JSHeapUsedSize),
          Layouts: 0,
        },
      ];

      /**
       * @param {string} phase
       * @param {string} throughput
       * @param {string} elapsed
       */
      const snapRow = async (phase, throughput, elapsed) => {
        const m = await tab.snapshotMetrics();
        const lDelta = Math.max(0, m.LayoutCount - prevLayouts);
        prevLayouts = m.LayoutCount;
        rows.push({
          Phase: phase,
          Throughput: throughput,
          Elapsed: elapsed,
          Nodes: m.Nodes,
          Listeners: m.JSEventListeners,
          HeapUsed: formatMiB(m.JSHeapUsedSize),
          Layouts: lDelta,
        });
        return m;
      };

      await t.test(`1. Burst prepend (${BURST_ROWS.toLocaleString()} rows)`, async () => {
        /** @type {{ elapsedMs: number, opsPerSec: number }} */
        const burst = await tab.callModule(mod, "runBurstPrepend", BURST_ROWS);
        await snapRow(
          `1. Burst prepend (${BURST_ROWS.toLocaleString()} rows)`,
          `${burst.opsPerSec.toLocaleString()} rows/s`,
          `${burst.elapsedMs.toFixed(1)} ms`,
        );
      });

      await t.test(`2. async do(el) stream (${STREAM_ROWS.toLocaleString()} rows)`, async () => {
        await tab.callModule(mod, "initWindowedStream", WINDOW_ROWS, CHUNK_ROWS);
        /** @type {number} */
        const streamMs = await tab.callModule(mod, "runWindowSlice", 0, STREAM_ROWS, CHUNK_ROWS);
        await tab.callModule(mod, "finishWindowedStream");
        const streamRate = Math.round((STREAM_ROWS / streamMs) * 1000);
        await snapRow(
          `2. async do(el) stream (${STREAM_ROWS.toLocaleString()} rows)`,
          `${streamRate.toLocaleString()} rows/s`,
          `${streamMs.toFixed(1)} ms`,
        );
      });

      await t.test(
        `3. State + do() click (${SIGNAL_SLOTS.toLocaleString()}x${SIGNAL_TICKS})`,
        async () => {
          /** @type {{ elapsedMs: number, opsPerSec: number }} */
          const sig = await tab.callModule(
            mod,
            "runSignalsAndListeners",
            SIGNAL_SLOTS,
            SIGNAL_TICKS,
          );
          await snapRow(
            `3. State + do() click (${SIGNAL_SLOTS.toLocaleString()}x${SIGNAL_TICKS})`,
            `${sig.opsPerSec.toLocaleString()} upd/s`,
            `${sig.elapsedMs.toFixed(1)} ms`,
          );
        },
      );

      let staleCommits = 0;
      await t.test(`4. Async race storm (${RACE_OPS.toLocaleString()} ops)`, async () => {
        /** @type {{ elapsedMs: number, opsPerSec: number, staleCommits: number }} */
        const race = await tab.callModule(mod, "runAsyncRaceStorm", RACE_OPS);
        staleCommits = race.staleCommits;
        await snapRow(
          `4. Async race storm (${RACE_OPS.toLocaleString()} ops)`,
          `${race.opsPerSec.toLocaleString()} ops/s`,
          `${race.elapsedMs.toFixed(1)} ms`,
        );
      });

      await t.test("5. Post-teardown + GC leak gate", async () => {
        await tab.callModule(mod, "teardownAll");
        const mPost = await snapRow("5. Post-teardown + GC", "—", "—");
        await tab.closeTab();

        const nDelta = mPost.Nodes - base.Nodes;
        const lDelta = mPost.JSEventListeners - base.JSEventListeners;
        const verdict = `StaleRaceCommits=${staleCommits} | Nodes=${nDelta >= 0 ? `+${nDelta}` : nDelta} | JSEventListeners=${lDelta >= 0 ? `+${lDelta}` : lDelta}`;

        assert.ok(
          staleCommits === 0 && nDelta <= 0 && lDelta <= 0,
          `Kernel CDP leak/race gate failed: ${verdict}`,
        );

        lmnMd = recordReport({
          title: "bench-lmnop-lmn: DOM & race storm",
          columns: ["Phase", "Throughput", "Elapsed", "Nodes", "Listeners", "HeapUsed", "Layouts"],
          align: ["left", "right", "right", "right", "right", "right", "right"],
          codeCols: ["Throughput", "Elapsed"],
          rows,
          verdict,
        });
      });

      await t.test("6. Krausest DOM benchmark (lmnop vs vanillajs)", async () => {
        const kTab = await openTab("/__krausest.html", { coverage: false });
        const kMod = "/__cdp/krausest.mjs";
        /** @param {"vanilla" | "lmnop"} mode */
        const runMode = (mode) =>
          /** @type {Promise<Record<string, number>>} */ (kTab.callModule(kMod, "runSuite", mode));

        await runMode("vanilla");
        await runMode("lmnop");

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
        const vRuns = Object.fromEntries(keys.map((k) => [k, /** @type {number[]} */ ([])]));
        /** @type {Record<string, number[]>} */
        const lRuns = Object.fromEntries(keys.map((k) => [k, /** @type {number[]} */ ([])]));

        for (let r = 0; r < 3; r += 1) {
          const v = await runMode("vanilla");
          const l = await runMode("lmnop");
          for (const k of keys) {
            vRuns[k].push(v[k]);
            lRuns[k].push(l[k]);
          }
        }
        await kTab.closeTab();

        /** @param {number[]} arr */
        const median = (arr) => [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)] ?? 0;
        let ratioProd = 1;
        const kRows = keys.map((k) => {
          const vMs = median(vRuns[k]);
          const lMs = median(lRuns[k]);
          const ratio = lMs / Math.max(vMs, 0.1);
          ratioProd *= ratio;
          return {
            Operation: k,
            "lmnop (ms)": lMs.toFixed(2),
            "vanillajs (ms)": vMs.toFixed(2),
            "Ratio (lmnop/vanilla)": `${ratio.toFixed(2)}x`,
          };
        });

        const geoMean = ratioProd ** (1 / keys.length);
        kRows.push({
          Operation: "Geometric mean",
          "lmnop (ms)": "—",
          "vanillajs (ms)": "—",
          "Ratio (lmnop/vanilla)": `${geoMean.toFixed(2)}x`,
        });

        krausestMd = recordReport({
          title: "bench-lmnop-lmn: krausest",
          columns: ["Operation", "lmnop (ms)", "vanillajs (ms)", "Ratio (lmnop/vanilla)"],
          align: ["left", "right", "right", "right"],
          codeCols: ["Operation", "lmnop (ms)", "vanillajs (ms)", "Ratio (lmnop/vanilla)"],
          rows: kRows,
        });
      });
    });

    writeFragment(
      "bench-lmnop-lmn.md",
      `#### Core DOM & Race Storm\n\n${lmnMd}\n\n#### Krausest DOM Benchmark\n\n${krausestMd}`,
    );
  });
});
