// @ts-check
import { lmn, op } from "../src/lmnop.js";

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));

function getRoot() {
  const el = document.getElementById("root");
  if (!el) throw new Error("Missing #root mount");
  return el;
}

function buildRowSlot() {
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
}

/**
 * @param {{ t0: Text, t1: Text, t2: Text }} slot
 * @param {number} id
 */
function updateRowSlot(slot, id) {
  slot.t0.nodeValue = String(id);
  slot.t1.nodeValue = `item-${id}`;
  slot.t2.nodeValue = String((id * 37) & 0xffff);
}

/** @type {((items: number[]) => void) | null} */
let pushStreamChunk = null;
/** @type {number[]} */
let chunkBuffer = [];

export async function mountEmpty() {
  pushStreamChunk = null;
  await op();
  getRoot().replaceChildren(lmn("div", { id: "idle" }));
  await nextFrame();
}

/** @param {number} totalRows */
export async function runBurstPrepend(totalRows) {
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
}

/**
 * @param {number} maxLiveRows
 * @param {number} chunkRows
 */
export async function initWindowedStream(maxLiveRows, chunkRows) {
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
}

/**
 * @param {number} startRow
 * @param {number} sliceRows
 * @param {number} chunkRows
 */
export function runWindowSlice(startRow, sliceRows, chunkRows) {
  if (!pushStreamChunk) throw new Error("stream not initialized");
  let done = 0;
  const t0 = performance.now();

  while (done < sliceRows) {
    const batch = Math.min(chunkRows, sliceRows - done);
    const buf = batch === chunkBuffer.length ? chunkBuffer : new Array(batch);
    for (let i = 0; i < batch; i += 1) {
      buf[i] = startRow + done + i;
    }
    pushStreamChunk(buf);
    done += batch;
  }
  return performance.now() - t0;
}

export async function finishWindowedStream() {
  await nextFrame();
}

/**
 * @param {number} slotCount
 * @param {number} ticks
 */
export async function runSignalsAndListeners(slotCount, ticks) {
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
      const row = lmn(
        "button",
        {
          type: "button",
          do(el) {
            el.addEventListener("click", onClick, { signal });
          },
        },
        text,
      );
      frag.appendChild(row);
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
}

/** @param {number} totalRaces */
export async function runAsyncRaceStorm(totalRaces) {
  pushStreamChunk = null;
  /** @type {Element} */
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

  if (statusEl.textContent !== String(totalRaces - 1)) {
    staleCommits += 1;
  }

  return {
    elapsedMs,
    totalOps: totalRaces,
    opsPerSec: Math.round((totalRaces / elapsedMs) * 1000),
    staleCommits,
  };
}

export async function teardownAll() {
  pushStreamChunk = null;
  await op();
  getRoot().replaceChildren(lmn("div", { id: "cleared" }));
  await nextFrame();
  await new Promise((r) => setTimeout(r, 0));
}
