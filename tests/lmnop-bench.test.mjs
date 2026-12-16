// @ts-check
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import test from "node:test";

import { beginFragment, writeFragment } from "../scripts/sync-readme.mjs";
import { ssr } from "../src/lmn/ssr.js";
import { op } from "../src/op/op.js";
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

/**
 * Run 1 warmup pass + `rounds` measured passes and return the median-elapsed sample.
 * @template {{ elapsedMs: number }} T
 * @param {() => T | Promise<T>} fn
 * @param {number} [rounds]
 * @returns {Promise<T>}
 */
async function benchMedian(fn, rounds = 7) {
  await fn();
  await fn();
  /** @type {T[]} */
  const samples = [];
  for (let i = 0; i < rounds; i += 1) {
    samples.push(await fn());
  }
  samples.sort((a, b) => a.elapsedMs - b.elapsedMs);
  return samples[Math.floor(samples.length / 2)];
}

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
        tbody.textContent = "";
      },
    };
  };

  /** @param {() => void} fn */
  const measure = async (fn) => {
    await nextPaint();
    const t0 = performance.now();
    fn();
    void document.body.offsetHeight;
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
        selectRow: await measure(() => {
          for (let i = 0; i < 50; i += 1) d.select((i * 19) % 1000);
        }),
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

/** @param {typeof import("../src/lmnop.js")} deps */
function listAndHydrationBrowserBench({ lmn }) {
  const nextPaint = () =>
    new Promise((r) => requestAnimationFrame(() => setTimeout(() => r(undefined), 0)));

  /** @param {number} seed */
  const mulberry32 = (seed) => {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  /** @param {() => void} fn */
  const measure = async (fn) => {
    await nextPaint();
    const t0 = performance.now();
    fn();
    void document.body.offsetHeight;
    return performance.now() - t0;
  };

  return {
    async runListRound() {
      const ul = document.getElementById("list-root");
      if (!ul) throw new Error("Missing #list-root");

      const items = Array.from({ length: 1000 }, (_, i) => ({ id: i, label: `row-${i}` }));
      const swapped = [...items];
      swapped[0] = items[999];
      swapped[999] = items[0];
      const reversed = [...items].reverse();
      const shuffled = [...items];
      const rand = mulberry32(0x12345678);
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = shuffled[i];
        shuffled[i] = shuffled[j];
        shuffled[j] = tmp;
      }
      const filtered = items.filter((_, i) => i % 5 === 0);

      /** @param {{ id: number }} it */
      const keyOf = (it) => it.id;
      /** @param {{ id: number, label: string }} it */
      const mk = (it) => lmn("li", null, it.label);
      /** @param {Element} el @param {{ id: number, label: string }} it */
      const upd = (el, it) => {
        lmn(el, null, it.label);
      };

      lmn.list(ul, [], keyOf, mk, upd);
      await nextPaint();

      const mount1k = await measure(() => lmn.list(ul, items, keyOf, mk, upd));
      const node0 = ul.children[0];
      const swapEnds = await measure(() => lmn.list(ul, swapped, keyOf, mk, upd));
      const reverse1k = await measure(() => lmn.list(ul, reversed, keyOf, mk, upd));
      const shuffle1k = await measure(() => lmn.list(ul, shuffled, keyOf, mk, upd));
      const filter20 = await measure(() => lmn.list(ul, filtered, keyOf, mk, upd));
      const reusedOk = ul.children[0] === node0 && ul.children.length === 200;
      const clear = await measure(() => lmn.list(ul, [], keyOf, mk, upd));

      return { mount1k, swapEnds, reverse1k, shuffle1k, filter20, clear, reusedOk };
    },

    async runVanillaListRound() {
      const ul = document.getElementById("list-root");
      if (!ul) throw new Error("Missing #list-root");

      const items = Array.from({ length: 1000 }, (_, i) => ({ id: i, label: `row-${i}` }));
      const swapped = [...items];
      swapped[0] = items[999];
      swapped[999] = items[0];
      const reversed = [...items].reverse();
      const shuffled = [...items];
      const rand = mulberry32(0x12345678);
      for (let i = shuffled.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = shuffled[i];
        shuffled[i] = shuffled[j];
        shuffled[j] = tmp;
      }
      const filtered = items.filter((_, i) => i % 5 === 0);
      const keepIds = new Set(filtered.map((x) => x.id));

      /** @type {Map<number, HTMLLIElement>} */
      const byId = new Map();
      ul.textContent = "";
      await nextPaint();

      const mount1k = await measure(() => {
        const frag = document.createDocumentFragment();
        for (const it of items) {
          const li = document.createElement("li");
          li.textContent = it.label;
          byId.set(it.id, li);
          frag.appendChild(li);
        }
        ul.appendChild(frag);
      });
      const swapEnds = await measure(() => {
        const a = byId.get(0);
        const b = byId.get(999);
        if (a && b) {
          const bNext = b.nextSibling;
          ul.insertBefore(b, a);
          ul.insertBefore(a, bNext);
        }
      });
      const reverse1k = await measure(() => {
        for (const it of reversed) {
          const el = byId.get(it.id);
          if (el) ul.appendChild(el);
        }
      });
      const shuffle1k = await measure(() => {
        for (const it of shuffled) {
          const el = byId.get(it.id);
          if (el) ul.appendChild(el);
        }
      });
      const filter20 = await measure(() => {
        for (const [id, el] of byId) {
          if (!keepIds.has(id)) el.remove();
        }
        for (const it of filtered) {
          const el = byId.get(it.id);
          if (el) ul.appendChild(el);
        }
      });
      const clear = await measure(() => {
        ul.textContent = "";
        byId.clear();
      });
      return { mount1k, swapEnds, reverse1k, shuffle1k, filter20, clear };
    },

    /** @param {number} count */
    async runHydration(count) {
      const root = document.getElementById("hyd-root");
      if (root) root.hidden = false;
      await nextPaint();
      const t0 = performance.now();
      for (let i = 0; i < count; i += 1) {
        lmn(`#hc-${i}`, {
          "data-hydrated": true,
          do(_el, { price }) {
            lmn(price, null, "Rp 19.500");
          },
        });
      }
      await nextPaint();
      const elapsedMs = performance.now() - t0;
      const remainingSlots = document.querySelectorAll("[data-lmn]").length;
      return { elapsedMs, count, remainingSlots };
    },
  };
}

test("lmnop (bench)", async (t) => {
  t.after(flushBenchTables);

  await t.test("op (Node -> bench-lmnop-op.md)", async (t) => {
    beginFragment("bench-lmnop-op.md");
    /** @type {Array<{ Workload: string, Throughput: string, Elapsed: string, Detail: string }>} */
    const rows = [];

    await t.test("1. Wide fan-out (1->1000 x 50)", async () => {
      const subsCount = 1_000;
      const ticks = 50;
      const { elapsedMs, sink } = await benchMedian(async () => {
        let s = 0;
        let ms = 0;
        await op({ key: "bench-wide", state: { v: 0 } }, async ({ state, bind, abort }) => {
          for (let i = 0; i < subsCount; i += 1) {
            bind(
              () => state.v,
              (val) => {
                s += Number(val);
              },
            );
          }
          const t0 = performance.now();
          for (let tick = 1; tick <= ticks; tick += 1) {
            state.v = tick;
            await flush();
          }
          ms = performance.now() - t0;
          abort();
        });
        return { elapsedMs: ms, sink: s };
      });
      rows.push({
        Workload: `1. Wide fan-out (1->${subsCount} x ${ticks})`,
        Throughput: `${Math.round(((subsCount * ticks) / elapsedMs) * 1000).toLocaleString()} upd/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `sink=${sink}`,
      });
    });

    await t.test("2. Diamond coalescing (4->1 x 2000)", async () => {
      const ticks = 2_000;
      const { elapsedMs, evals, last } = await benchMedian(async () => {
        let ev = 0;
        let l = 0;
        let ms = 0;
        await op(
          { key: "bench-diamond", state: { a: 0, b: 0, c: 0, d: 0 } },
          async ({ state, bind, abort }) => {
            bind(
              () => state.a + state.b + state.c + state.d,
              (val) => {
                ev += 1;
                l = Number(val);
              },
            );
            ev = 0;
            const t0 = performance.now();
            for (let tick = 1; tick <= ticks; tick += 1) {
              state.a = tick;
              state.b = tick * 2;
              state.c = tick * 3;
              state.d = tick * 4;
              await flush();
            }
            ms = performance.now() - t0;
            abort();
          },
        );
        return { elapsedMs: ms, evals: ev, last: l };
      });
      rows.push({
        Workload: `2. Diamond coalescing (4->1 x ${ticks})`,
        Throughput: `${Math.round((ticks / elapsedMs) * 1000).toLocaleString()} ticks/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `evals=${evals}/${ticks}, last=${last}`,
      });
    });

    await t.test("3. Dynamic branch switch (5000 ticks)", async () => {
      const ticks = 5_000;
      const { elapsedMs, seen } = await benchMedian(async () => {
        let s = 0;
        let ms = 0;
        await op(
          { key: "bench-dyn", state: { flag: true, a: 1, b: 2 } },
          async ({ state, bind, abort }) => {
            bind(
              () => (state.flag ? state.a : state.b),
              (v) => {
                s = Number(v);
              },
            );
            const t0 = performance.now();
            for (let tick = 1; tick <= ticks; tick += 1) {
              state.flag = (tick & 1) === 0;
              if (state.flag) state.a = tick;
              else state.b = tick;
              await flush();
            }
            ms = performance.now() - t0;
            abort();
          },
        );
        return { elapsedMs: ms, seen: s };
      });
      rows.push({
        Workload: `3. Dynamic branch switch (${ticks} ticks)`,
        Throughput: `${Math.round((ticks / elapsedMs) * 1000).toLocaleString()} ticks/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `last=${seen}`,
      });
    });

    await t.test("4. Scope create/bind/abort (5000)", async () => {
      const cycles = 5_000;
      const heapBefore = process.memoryUsage().heapUsed;
      const { elapsedMs } = await benchMedian(async () => {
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
        return { elapsedMs: performance.now() - t0 };
      });
      const deltaMiB = ((process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024)).toFixed(2);
      rows.push({
        Workload: `4. Scope create/bind/abort (${cycles})`,
        Throughput: `${Math.round((cycles / elapsedMs) * 1000).toLocaleString()} ops/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `heapDelta=${deltaMiB} MiB`,
      });
    });

    await t.test("5. Keyed race storm (5000 ops, 4 lanes)", async () => {
      const totalOps = 5_000;
      const lanes = ["r0", "r1", "r2", "r3"];
      const { elapsedMs, stale } = await benchMedian(async () => {
        /** @type {Record<string, number>} */
        const highest = Object.fromEntries(lanes.map((k) => [k, -1]));
        let st = 0;
        const pending = new Array(totalOps);
        const t0 = performance.now();
        for (let i = 0; i < totalOps; i += 1) {
          const lane = lanes[i & 3];
          pending[i] = op({ key: lane }, async () => i).then((res) => {
            if (res !== undefined) {
              if (res < highest[lane]) st += 1;
              highest[lane] = res;
            }
          });
        }
        await Promise.all(pending);
        const ms = performance.now() - t0;
        await op();
        return { elapsedMs: ms, stale: st };
      });
      assert.equal(stale, 0, `Stale race commits: ${stale}`);
      rows.push({
        Workload: `5. Keyed race storm (${totalOps} ops, 4 lanes)`,
        Throughput: `${Math.round((totalOps / elapsedMs) * 1000).toLocaleString()} ops/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `stale=${stale}`,
      });
    });

    await t.test("6. Derived memo skip (1000 x 100)", async () => {
      const selectors = 1_000;
      const switches = 100;
      const { elapsedMs, applies } = await benchMedian(async () => {
        let app = 0;
        let ms = 0;
        await op({ key: "bench-memo", state: { selected: -1 } }, async ({ state, bind, abort }) => {
          for (let i = 0; i < selectors; i += 1) {
            bind(
              () => state.selected === i,
              () => {
                app += 1;
              },
            );
          }
          app = 0;
          const t0 = performance.now();
          for (let tick = 0; tick < switches; tick += 1) {
            state.selected = tick % selectors;
            await flush();
          }
          ms = performance.now() - t0;
          abort();
        });
        return { elapsedMs: ms, applies: app };
      });
      rows.push({
        Workload: `6. Derived memo skip (${selectors} x ${switches})`,
        Throughput: `${Math.round(((selectors * switches) / elapsedMs) * 1000).toLocaleString()} chk/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `applies=${applies}/${switches * 2 - 1}`,
      });
    });

    await t.test("7. Standalone state/bind/dispose (10000)", async () => {
      const cycles = 10_000;
      const heapBefore = process.memoryUsage().heapUsed;
      const { elapsedMs } = await benchMedian(async () => {
        const shared = op.state({ v: 0 });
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
        return { elapsedMs: performance.now() - t0 };
      });
      const deltaMiB = ((process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024)).toFixed(2);
      rows.push({
        Workload: `7. Standalone state/bind/dispose (${cycles})`,
        Throughput: `${Math.round((cycles / elapsedMs) * 1000).toLocaleString()} ops/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `heapDelta=${deltaMiB} MiB`,
      });
    });

    await t.test("8. op.computed deep chain (100-deep x 1000)", async () => {
      const depth = 100;
      const ticks = 1_000;
      const { elapsedMs, last } = await benchMedian(async () => {
        let l = 0;
        let ms = 0;
        await op(
          { key: "bench-comp-deep", state: { v: 0 } },
          async ({ state, computed, bind, abort }) => {
            /** @type {import("../src/op/op.d.ts").ComputedSignal<number>} */
            let cur = computed(() => state.v + 1);
            for (let i = 1; i < depth; i += 1) {
              const prev = cur;
              cur = computed(() => prev() + 1);
            }
            bind(cur, (val) => {
              l = val;
            });
            const t0 = performance.now();
            for (let tick = 1; tick <= ticks; tick += 1) {
              state.v = tick;
              await flush();
            }
            ms = performance.now() - t0;
            abort();
          },
        );
        return { elapsedMs: ms, last: l };
      });
      assert.equal(last, ticks + depth);
      rows.push({
        Workload: `8. op.computed deep chain (${depth}-deep x ${ticks})`,
        Throughput: `${Math.round((ticks / elapsedMs) * 1000).toLocaleString()} ticks/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `last=${last}`,
      });
    });

    await t.test("9. op.computed diamond cutoff (4->1->100 x 1000)", async () => {
      const ticks = 1_000;
      const fanOut = 100;
      const { elapsedMs, applies } = await benchMedian(async () => {
        let app = 0;
        let ms = 0;
        await op(
          { key: "bench-comp-cut", state: { a: 0, b: 0, c: 0, d: 0 } },
          async ({ state, computed, bind, abort }) => {
            const sum = computed(() => state.a + state.b + state.c + state.d);
            const bucket = computed(() => Math.floor(sum() / 100));
            for (let i = 0; i < fanOut; i += 1) {
              bind(bucket, () => {
                app += 1;
              });
            }
            app = 0;
            const t0 = performance.now();
            for (let tick = 1; tick <= ticks; tick += 1) {
              state.a = tick;
              state.b = tick;
              state.c = tick;
              state.d = tick;
              await flush();
            }
            ms = performance.now() - t0;
            abort();
          },
        );
        return { elapsedMs: ms, applies: app };
      });
      rows.push({
        Workload: `9. op.computed diamond cutoff (4->1->${fanOut} x ${ticks})`,
        Throughput: `${Math.round((ticks / elapsedMs) * 1000).toLocaleString()} ticks/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `applies=${applies}`,
      });
    });

    recordReport({
      title: "bench-node: op",
      columns: ["Workload", "Throughput", "Elapsed", "Detail"],
      align: ["left", "right", "right", "left"],
      codeCols: ["Throughput", "Elapsed", "Detail"],
      rows,
      fragment: "bench-lmnop-op.md",
    });
  });

  await t.test("ssr (Node -> bench-lmnop-ssr.md)", async (t) => {
    beginFragment("bench-lmnop-ssr.md");
    /** @type {Array<{ Workload: string, Throughput: string, Elapsed: string, Detail: string }>} */
    const rows = [];

    await t.test("1. Template table render (1000 rows x 10)", async () => {
      const rowCount = 1_000;
      const rounds = 10;
      ssr.tpl(
        "bench-row",
        '<template><tr class="row"><td data-lmn="id"></td><td data-lmn="name"></td><td data-lmn="price"></td></tr></template>',
      );
      const { elapsedMs, htmlLen } = await benchMedian(() => {
        let len = 0;
        const t0 = performance.now();
        for (let r = 0; r < rounds; r += 1) {
          const list = new Array(rowCount);
          for (let i = 0; i < rowCount; i += 1) {
            list[i] = ssr(
              "#bench-row",
              { "data-idx": i },
              { id: i + 1, name: `Kopi Susu #${i}`, price: "Rp 18.000" },
            );
          }
          len = String(ssr("table", null, [ssr("tbody", null, list)])).length;
        }
        return { elapsedMs: performance.now() - t0, htmlLen: len };
      });
      ssr.tpl("bench-row", null);
      rows.push({
        Workload: `1. Template table render (${rowCount} rows x ${rounds})`,
        Throughput: `${Math.round(((rowCount * rounds) / elapsedMs) * 1000).toLocaleString()} rows/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `bytes=${htmlLen.toLocaleString()}`,
      });
    });

    for (const [label, dirty] of /** @type {const} */ ([
      ["2. Clean text tree (10,000 nodes)", false],
      ["3. XSS-escaped tree (10,000 nodes)", true],
    ])) {
      await t.test(label, async () => {
        const nodeCount = 10_000;
        const sample = dirty
          ? 'Es Kopi <script>alert("xss")</script> & "Gula Aren"'
          : "Es Kopi Susu Gula Aren 250ml";
        const { elapsedMs, bytes } = await benchMedian(() => {
          const t0 = performance.now();
          const items = new Array(nodeCount);
          for (let i = 0; i < nodeCount; i += 1) {
            items[i] = ssr("li", { class: "item", "data-id": i }, sample);
          }
          const html = String(ssr("ul", null, items));
          return { elapsedMs: performance.now() - t0, bytes: html.length };
        });
        rows.push({
          Workload: label,
          Throughput: `${Math.round((nodeCount / elapsedMs) * 1000).toLocaleString()} nodes/s`,
          Elapsed: `${elapsedMs.toFixed(2)} ms`,
          Detail: `bytes=${bytes.toLocaleString()}`,
        });
      });
    }

    await t.test("4. Async op + ssr track() (2,000 reqs)", async () => {
      const requests = 2_000;
      ssr.tpl(
        "bench-card",
        '<template><article><h3 data-lmn="title"></h3><span data-lmn="price"></span></article></template>',
      );
      const { elapsedMs, lastLen } = await benchMedian(async () => {
        let len = 0;
        const t0 = performance.now();
        for (let i = 0; i < requests; i += 1) {
          const page = await op({ key: "bench-ssr-req" }, async () => {
            const data = await Promise.resolve({ title: `Item ${i}`, price: "Rp 20.000" });
            return ssr("#bench-card", { id: `c-${i}` }, data);
          });
          len = String(page).length;
        }
        return { elapsedMs: performance.now() - t0, lastLen: len };
      });
      ssr.tpl("bench-card", null);
      rows.push({
        Workload: `4. Async op + ssr track() (${requests.toLocaleString()} reqs)`,
        Throughput: `${Math.round((requests / elapsedMs) * 1000).toLocaleString()} req/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `bytes=${lastLen}`,
      });
    });

    await t.test("5. ssr.stream() progressive TTFB (1000 rows)", async () => {
      const batches = 10;
      const perBatch = 100;
      const totalRows = batches * perBatch;
      ssr.tpl(
        "stream-row",
        '<template><tr><td data-lmn="id"></td><td data-lmn="name"></td></tr></template>',
      );
      const { elapsedMs, ttfbMs, bytes } = await benchMedian(async () => {
        async function* rowBatches() {
          for (let b = 0; b < batches; b += 1) {
            await Promise.resolve();
            const out = new Array(perBatch);
            for (let i = 0; i < perBatch; i += 1) {
              const id = b * perBatch + i;
              out[i] = ssr("#stream-row", null, { id, name: `Row #${id}` });
            }
            yield out;
          }
        }
        const t0 = performance.now();
        let ttfb = -1;
        let len = 0;
        for await (const chunk of ssr.stream([
          "<table><tbody>",
          rowBatches(),
          "</tbody></table>",
        ])) {
          if (ttfb < 0) ttfb = performance.now() - t0;
          len += chunk.length;
        }
        return { elapsedMs: performance.now() - t0, ttfbMs: ttfb, bytes: len };
      });
      ssr.tpl("stream-row", null);
      rows.push({
        Workload: `5. ssr.stream() progressive TTFB (${totalRows} rows)`,
        Throughput: `${Math.round((totalRows / elapsedMs) * 1000).toLocaleString()} rows/s`,
        Elapsed: `${elapsedMs.toFixed(2)} ms`,
        Detail: `ttfb=${ttfbMs.toFixed(2)}ms, bytes=${bytes.toLocaleString()}`,
      });
    });

    recordReport({
      title: "bench-node: ssr",
      columns: ["Workload", "Throughput", "Elapsed", "Detail"],
      align: ["left", "right", "right", "left"],
      codeCols: ["Throughput", "Elapsed", "Detail"],
      rows,
      fragment: "bench-lmnop-ssr.md",
    });
  });

  await t.test("lmn (CDP -> bench-lmnop-lmn.md)", async (t) => {
    beginFragment("bench-lmnop-lmn.md");

    const HYD_COUNT = 2_000;
    ssr.tpl(
      "hyd-card",
      '<template><article class="card"><h3 data-lmn="title"></h3><span data-lmn="price"></span></article></template>',
    );
    const hydCards = new Array(HYD_COUNT);
    for (let i = 0; i < HYD_COUNT; i += 1) {
      hydCards[i] = ssr(
        "#hyd-card",
        { id: `hc-${i}`, "data-ssr": true },
        { title: `Item #${i}`, price: "Rp 18.000" },
      );
    }
    const hydHtml = hydCards.map(String).join("");
    ssr.tpl("hyd-card", null);

    const pages = {
      "/lmn-bench.html": '<!doctype html><html><body><div id="root"></div></body></html>',
      "/__cdp/lmn-bench.mjs": cdpModule(lmnBrowserBench, { "/src/lmnop.js": ["lmn", "op"] }),
      "/__krausest.html":
        '<!doctype html><html><body><table><tbody id="tbody"></tbody></table></body></html>',
      "/__cdp/krausest.mjs": cdpModule(krausestBrowserBench, { "/src/lmnop.js": ["lmn", "op"] }),
      "/__list-hyd.html": `<!doctype html><html><body><ul id="list-root"></ul><div id="hyd-root" hidden>${hydHtml}</div></body></html>`,
      "/__cdp/list-hyd.mjs": cdpModule(listAndHydrationBrowserBench, { "/src/lmnop.js": ["lmn"] }),
    };

    let lmnMd = "";
    let krausestMd = "";
    let listHydMd = "";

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
          Heap: formatMiB(base.JSHeapUsedSize),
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
          Heap: formatMiB(m.JSHeapUsedSize),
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
          `${burst.elapsedMs.toFixed(2)} ms`,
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
          `${streamMs.toFixed(2)} ms`,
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
            `${sig.elapsedMs.toFixed(2)} ms`,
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
          `${race.elapsedMs.toFixed(2)} ms`,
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
          columns: ["Phase", "Throughput", "Elapsed", "Nodes", "Listeners", "Heap", "Layouts"],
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

        for (let r = 0; r < 5; r += 1) {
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
          const ratio = Math.abs(lMs - vMs) < 0.25 ? 1 : Math.max(lMs, 0.01) / Math.max(vMs, 0.01);
          ratioProd *= ratio;
          return {
            Operation: k,
            lmnop: `${lMs.toFixed(2)} ms`,
            Vanilla: `${vMs.toFixed(2)} ms`,
            Ratio: `${ratio.toFixed(2)}x`,
          };
        });

        const geoMean = ratioProd ** (1 / keys.length);
        kRows.push({
          Operation: "Geometric mean",
          lmnop: "—",
          Vanilla: "—",
          Ratio: `${geoMean.toFixed(2)}x`,
        });

        krausestMd = recordReport({
          title: "bench-lmnop-lmn: krausest",
          columns: ["Operation", "lmnop", "Vanilla", "Ratio"],
          align: ["left", "right", "right", "right"],
          codeCols: ["Operation", "lmnop", "Vanilla", "Ratio"],
          rows: kRows,
        });
      });

      await t.test("7. Keyed lmn.list & SSR hydration (CDP)", async () => {
        const lhTab = await openTab("/__list-hyd.html", { coverage: false });
        const lhMod = "/__cdp/list-hyd.mjs";

        await lhTab.callModule(lhMod, "runVanillaListRound");
        await lhTab.callModule(lhMod, "runListRound");
        const listKeys = ["mount1k", "swapEnds", "reverse1k", "shuffle1k", "filter20", "clear"];
        /** @type {Record<string, number[]>} */
        const lRuns = Object.fromEntries(listKeys.map((k) => [k, /** @type {number[]} */ ([])]));
        /** @type {Record<string, number[]>} */
        const vRuns = Object.fromEntries(listKeys.map((k) => [k, /** @type {number[]} */ ([])]));
        let reusedOk = true;
        for (let r = 0; r < 5; r += 1) {
          /** @type {Record<string, any>} */
          const vOut = await lhTab.callModule(lhMod, "runVanillaListRound");
          /** @type {Record<string, any>} */
          const lOut = await lhTab.callModule(lhMod, "runListRound");
          reusedOk = reusedOk && Boolean(lOut.reusedOk);
          for (const k of listKeys) {
            vRuns[k].push(Number(vOut[k]));
            lRuns[k].push(Number(lOut[k]));
          }
        }
        assert.equal(reusedOk, true, "lmn.list must reuse keyed DOM nodes across reorders");

        const beforeHyd = await lhTab.snapshotMetrics();
        /** @type {{ elapsedMs: number, count: number, remainingSlots: number }} */
        const hyd = await lhTab.callModule(lhMod, "runHydration", HYD_COUNT);
        const afterHyd = await lhTab.snapshotMetrics();
        await lhTab.closeTab();

        assert.equal(hyd.remainingSlots, 0, "SSR hydration must consume all [data-lmn] attributes");
        const nodeDelta = afterHyd.Nodes - beforeHyd.Nodes;
        assert.ok(nodeDelta <= 0, `SSR hydration must not recreate DOM nodes (delta=${nodeDelta})`);

        /** @param {number[]} arr */
        const median = (arr) => [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)] ?? 0;
        /** @param {string} workload @param {string} key @param {string} detail */
        const makeRow = (workload, key, detail) => {
          const lMs = median(lRuns[key]);
          const vMs = median(vRuns[key]);
          return {
            Workload: workload,
            lmnop: `${lMs.toFixed(2)} ms`,
            Vanilla: `${vMs.toFixed(2)} ms`,
            Ratio: `${(lMs / Math.max(vMs, 0.1)).toFixed(2)}x`,
            Detail: detail,
          };
        };

        const lhRows = [
          makeRow("lmn.list: mount1k", "mount1k", "1,000 keyed rows (DocumentFragment)"),
          makeRow("lmn.list: swapEnds (1k)", "swapEnds", "2-node outer swap fast-path"),
          makeRow("lmn.list: reverse1k", "reverse1k", "worst-case LIS reorder"),
          makeRow("lmn.list: shuffle1k (seeded)", "shuffle1k", "LIS minimal insertBefore moves"),
          makeRow("lmn.list: filter20% (1k -> 200)", "filter20", "keyed node reuse verified"),
          makeRow("lmn.list: clear", "clear", "textContent fast-clear"),
          {
            Workload: `ssr -> lmn hydrate (${HYD_COUNT.toLocaleString()} cards)`,
            lmnop: `${Math.round((HYD_COUNT / hyd.elapsedMs) * 1000).toLocaleString()} cards/s`,
            Vanilla: "—",
            Ratio: "—",
            Detail: `${hyd.elapsedMs.toFixed(2)} ms | Nodes=${nodeDelta >= 0 ? `+${nodeDelta}` : nodeDelta}`,
          },
        ];

        listHydMd = recordReport({
          title: "bench-lmnop-lmn: list & hydration",
          columns: ["Workload", "lmnop", "Vanilla", "Ratio", "Detail"],
          align: ["left", "right", "right", "right", "left"],
          codeCols: ["lmnop", "Vanilla", "Ratio", "Detail"],
          rows: lhRows,
        });
      });
    });

    writeFragment(
      "bench-lmnop-lmn.md",
      `#### Core DOM & Race Storm\n\n${lmnMd}\n\n#### Krausest DOM Benchmark\n\n${krausestMd}\n\n#### Keyed List & SSR Hydration\n\n${listHydMd}`,
    );
  });
});
