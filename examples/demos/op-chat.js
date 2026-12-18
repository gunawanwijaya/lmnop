// @ts-check
import { lmn } from "../../src/lmn/lmn.js";
import { op } from "../../src/op/op.js";
import { segmented } from "../index.js";

/**
 * @typedef {{
 *   sku: string,
 *   name: string,
 *   cat: "coffee" | "pastry" | "merch",
 *   price: number,
 *   shardMs: number,
 * }} CatalogItem
 * @typedef {{
 *   id: number,
 *   key: string,
 *   label: string,
 *   budgetMs: number,
 *   elapsedMs: number,
 *   status: "running" | "preempted" | "committed" | "timeout" | "stale-bug",
 * }} LaneEntry
 */

/** @type {readonly CatalogItem[]} */
const CATALOG = Object.freeze([
  { sku: "kopi-susu", name: "Kopi Susu Gula Aren", cat: "coffee", price: 18_000, shardMs: 110 },
  { sku: "kopi-tubruk", name: "Kopi Tubruk Aceh Gayo", cat: "coffee", price: 15_000, shardMs: 240 },
  { sku: "kopi-bali", name: "Cold Brew Kopi Bali", cat: "coffee", price: 28_000, shardMs: 190 },
  { sku: "croissant", name: "Butter Kouign-Amann", cat: "pastry", price: 24_000, shardMs: 150 },
  { sku: "pisang-keju", name: "Pisang Bakar Keju", cat: "pastry", price: 19_000, shardMs: 210 },
  { sku: "tumbler", name: "Insulated Field Tumbler", cat: "merch", price: 95_000, shardMs: 160 },
]);

/** @param {number} n */
const fmtIdr = (n) => `Rp ${n.toLocaleString("id-ID")}`;

/** @param {number} ms @param {AbortSignal} [sig] */
const sleep = (ms, sig) =>
  new Promise((resolve, reject) => {
    if (sig?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    };
    const t = setTimeout(() => {
      sig?.removeEventListener("abort", onAbort);
      resolve(undefined);
    }, ms);
    sig?.addEventListener("abort", onAbort, { once: true });
  });

/** @param {string} q @param {"all" | "coffee" | "pastry" | "merch"} cat */
function filterCatalog(q, cat) {
  const needle = q.trim().toLowerCase();
  return CATALOG.filter(
    (it) =>
      (cat === "all" || it.cat === cat) &&
      (!needle || it.name.toLowerCase().includes(needle) || it.sku.includes(needle)),
  );
}

/**
 * Keyed concurrency & reactive order desk demonstrating race-free `op({ key })` preemption,
 * parallel per-SKU reservation lanes, `op.computed()` totals, and timeout-guarded streaming checkout.
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  const hudEl = lmn("div", { class: "hud" });
  const raceAlert = lmn("div", { class: "op-race-banner", "data-kind": "ok" });
  const catalogList = lmn("div", { class: "op-catalog-grid" });
  const laneList = lmn("div", { class: "op-lane-list" });
  const cartSummaryEl = lmn("div", { class: "op-cart-bar" });
  const receiptPre = lmn(
    "pre",
    { class: "op-receipt" },
    "// Click 'Settle Cart (Stream)' or 'Test 350ms Timeout' to stream a keyed checkout lane.",
  );
  const searchInput = /** @type {HTMLInputElement} */ (
    lmn("input", {
      type: "search",
      class: "op-search-input",
      placeholder: "Search SKU (e.g. kopi susu)...",
      "aria-label": "Search catalog",
    })
  );

  let laneSeq = 0;

  op(
    {
      key: "op-desk-root",
      signal,
      state: {
        mode: /** @type {"keyed" | "unkeyed"} */ ("keyed"),
        query: "",
        appliedQuery: "",
        category: /** @type {"all" | "coffee" | "pastry" | "merch"} */ ("all"),
        results: /** @type {readonly CatalogItem[]} */ (CATALOG),
        cart: /** @type {Record<string, number>} */ ({ "kopi-susu": 2, croissant: 1 }),
        holdingSku: /** @type {Record<string, boolean>} */ ({}),
        lanes: /** @type {readonly LaneEntry[]} */ ([]),
        committed: 0,
        preempted: 0,
        staleBugs: 0,
        settling: false,
      },
    },
    ({ state, bind, computed, signal: rootSig }) => {
      const totals = computed(() => {
        let count = 0;
        let subtotal = 0;
        for (const item of CATALOG) {
          const qty = state.cart[item.sku] ?? 0;
          count += qty;
          subtotal += qty * item.price;
        }
        const tax = Math.round(subtotal * 0.11);
        return { count, subtotal, tax, total: subtotal + tax };
      });

      /**
       * @param {string} key
       * @param {string} label
       * @param {number} budgetMs
       */
      const beginLane = (key, label, budgetMs) => {
        const id = ++laneSeq;
        const entry = /** @type {LaneEntry} */ ({
          id,
          key,
          label,
          budgetMs,
          elapsedMs: 0,
          status: "running",
        });
        state.lanes = [entry, ...state.lanes].slice(0, 8);
        return id;
      };

      /** @param {number} id @param {LaneEntry["status"]} status @param {number} t0 */
      const settleLane = (id, status, t0) => {
        const elapsedMs = Math.round(performance.now() - t0);
        state.lanes = state.lanes.map((l) => (l.id === id ? { ...l, status, elapsedMs } : l));
        if (status === "committed") state.committed += 1;
        else if (status === "preempted" || status === "timeout") state.preempted += 1;
        else if (status === "stale-bug") state.staleBugs += 1;
      };

      /** @param {string} q @param {number} [forcedMs] */
      const runCatalogQuery = async (q, forcedMs) => {
        const cat = state.category;
        const latency = forcedMs ?? (q.trim().length <= 1 ? 560 : q.trim().length <= 3 ? 340 : 115);
        const laneId = beginLane("op:catalog", `query="${q || "*"}" (${cat})`, latency);
        const t0 = performance.now();

        if (state.mode === "unkeyed") {
          try {
            await sleep(latency, rootSig);
          } catch {
            return;
          }
          const rows = filterCatalog(q, cat);
          state.results = rows;
          state.appliedQuery = q;
          const isStale = state.query !== q;
          settleLane(laneId, isStale ? "stale-bug" : "committed", t0);
          return;
        }

        let timedOut = false;
        const out = await op({ key: "op:catalog", signal: rootSig }, async ({ signal: lSig }) => {
          try {
            await sleep(latency, lSig);
            return filterCatalog(q, cat);
          } catch (err) {
            timedOut = err instanceof DOMException && err.name === "TimeoutError";
            throw err;
          }
        });

        if (out === undefined) {
          settleLane(laneId, timedOut ? "timeout" : "preempted", t0);
          return;
        }
        state.results = out;
        state.appliedQuery = q;
        settleLane(laneId, "committed", t0);
      };

      /** @param {CatalogItem} item @param {number} delta */
      const adjustSku = async (item, delta) => {
        const nextQty = Math.max(0, (state.cart[item.sku] ?? 0) + delta);
        state.cart = { ...state.cart, [item.sku]: nextQty };
        state.holdingSku = { ...state.holdingSku, [item.sku]: true };

        const laneKey = `op:hold:${item.sku}`;
        const laneId = beginLane(laneKey, `${item.sku} -> qty ${nextQty}`, item.shardMs);
        const t0 = performance.now();

        const res = await op({ key: laneKey, signal: rootSig }, async ({ signal: hSig }) => {
          await sleep(item.shardMs, hSig);
          return nextQty;
        });

        if (res === undefined) {
          settleLane(laneId, "preempted", t0);
          return;
        }
        state.holdingSku = { ...state.holdingSku, [item.sku]: false };
        settleLane(laneId, "committed", t0);
      };

      /** @param {boolean} forceTimeout */
      const runCheckoutStream = async (forceTimeout) => {
        const snap = totals();
        const timeoutMs = forceTimeout ? 350 : 4000;
        const stepMs = forceTimeout ? 190 : 120;
        const laneId = beginLane(
          "op:checkout",
          forceTimeout ? "settle (350ms SLA timeout test)" : `settle (${fmtIdr(snap.total)})`,
          forceTimeout ? 350 : stepMs * 4,
        );
        const t0 = performance.now();
        state.settling = true;
        lmn(receiptPre, null, `[op:checkout] opening lane (timeout=${timeoutMs}ms)...\n`);

        const steps = [
          `1/4 TLS 1.3 merchant gateway handshake (${snap.count} items)`,
          `2/4 Hold verified: subtotal ${fmtIdr(snap.subtotal)} + PPN ${fmtIdr(snap.tax)}`,
          `3/4 QRIS switch capture ${fmtIdr(snap.total)}`,
          `4/4 Ledger receipt #${1000 + laneId} committed`,
        ];

        const ok = await op(
          { key: "op:checkout", timeout: timeoutMs, signal: rootSig },
          async ({ signal: cSig }) => {
            for (const line of steps) {
              await sleep(stepMs, cSig);
              lmn(receiptPre, null, `${receiptPre.textContent}${line}\n`);
            }
            return true;
          },
        );

        state.settling = false;
        if (ok === undefined) {
          const kind = forceTimeout ? "timeout" : "preempted";
          settleLane(laneId, kind, t0);
          lmn(
            receiptPre,
            null,
            `${receiptPre.textContent}[op:checkout] ${kind === "timeout" ? "ABORTED by native AbortSignal.timeout(350)" : "ABORTED cleanly via op({ key: 'op:checkout' })"}\n`,
          );
          return;
        }
        settleLane(laneId, "committed", t0);
      };

      const simulateTypeRace = async () => {
        /** @type {readonly [string, number][]} */
        const strokes = [
          ["k", 620],
          ["ko", 340],
          ["kopi susu", 110],
        ];
        for (let i = 0; i < strokes.length; i += 1) {
          if (rootSig.aborted) return;
          const [q, ms] = strokes[i];
          searchInput.value = q;
          state.query = q;
          void runCatalogQuery(q, ms);
          if (i < strokes.length - 1) {
            try {
              await sleep(45, rootSig);
            } catch {
              return;
            }
          }
        }
      };

      lmn(searchInput, {
        do: ({ on }) => {
          on(
            "input",
            () => {
              state.query = searchInput.value;
              void runCatalogQuery(state.query);
            },
            { signal: rootSig },
          );
        },
      });

      const modeSeg = segmented({
        label: "Concurrency",
        ariaLabel: "Concurrency mode",
        value: /** @type {"keyed" | "unkeyed"} */ ("keyed"),
        options: [
          { value: "keyed", label: "Keyed op({ key }) (Race-Safe)" },
          { value: "unkeyed", label: "Unkeyed Raw Async (Stale Bug)" },
        ],
        onChange: (v) => {
          state.mode = v;
          void runCatalogQuery(state.query);
        },
        signal: rootSig,
      });

      const catSeg = segmented({
        label: "Filter",
        ariaLabel: "Catalog category",
        value: /** @type {"all" | "coffee" | "pastry" | "merch"} */ ("all"),
        options: [
          { value: "all", label: "All (6)" },
          { value: "coffee", label: "Coffee" },
          { value: "pastry", label: "Pastry" },
          { value: "merch", label: "Merch" },
        ],
        onChange: (v) => {
          state.category = v;
          void runCatalogQuery(state.query);
        },
        signal: rootSig,
      });

      bind(() => {
        const active = state.lanes.filter((l) => l.status === "running").length;
        const t = totals();
        lmn(
          hudEl,
          null,
          `[op] mode=${state.mode} · inFlight=${active} · committed=${state.committed} · preempted=${state.preempted} · staleOverwrites=${state.staleBugs} | [op.computed] cart=${t.count} items (${fmtIdr(t.total)})`,
        );

        const mismatch =
          state.appliedQuery !== state.query &&
          !state.lanes.some((l) => l.key === "op:catalog" && l.status === "running");
        lmn(
          raceAlert,
          { "data-kind": mismatch ? "err" : "ok" },
          mismatch
            ? `STALE OVERWRITE BUG: Search box is "${state.query}", yet slower 620ms response for "${state.appliedQuery}" (${state.results.length} items) arrived last and overwrote the UI! Switch back to Keyed op({ key }).`
            : `Synced: input="${state.query || "*"}" -> ${state.results.length} SKU(s) rendered (${state.preempted} stale/timed-out lane(s) cancelled cleanly).`,
        );
      });

      bind(() => {
        const items = state.results;
        const cart = state.cart;
        const holds = state.holdingSku;
        catalogList.replaceChildren(
          ...items.map((item) => {
            const qty = cart[item.sku] ?? 0;
            const holding = Boolean(holds[item.sku]);
            return lmn(
              "article",
              { class: "op-sku-card", "data-holding": holding ? "true" : "false" },
              [
                lmn("div", { class: "op-sku-head" }, [
                  lmn("strong", null, item.name),
                  lmn("span", { class: "tag" }, item.cat),
                ]),
                lmn(
                  "div",
                  { class: "meta" },
                  `${fmtIdr(item.price)} · lane key="op:hold:${item.sku}" (${item.shardMs}ms)`,
                ),
                lmn("div", { class: "bar" }, [
                  lmn(
                    "button",
                    {
                      type: "button",
                      disabled: qty === 0,
                      do: ({ on }) => {
                        on("click", () => void adjustSku(item, -1), { signal: rootSig });
                      },
                    },
                    "-1",
                  ),
                  lmn("strong", { class: "op-qty-pill" }, `Qty: ${qty}`),
                  lmn(
                    "button",
                    {
                      type: "button",
                      class: "primary",
                      do: ({ on }) => {
                        on("click", () => void adjustSku(item, 1), { signal: rootSig });
                      },
                    },
                    "+1 Reserve",
                  ),
                  lmn(
                    "span",
                    { class: "meta push-end" },
                    holding ? "syncing hold..." : fmtIdr(qty * item.price),
                  ),
                ]),
              ],
            );
          }),
        );
      });

      bind(() => {
        laneList.replaceChildren(
          ...state.lanes.map((ln) => {
            const pct =
              ln.status === "running"
                ? 62
                : Math.min(100, Math.max(16, Math.round((ln.elapsedMs / 650) * 100)));
            return lmn("div", { class: "op-lane-row", "data-status": ln.status }, [
              lmn("div", { class: "op-lane-top" }, [
                lmn("code", null, `#${ln.id} ${ln.key}`),
                lmn("span", { class: "meta" }, ln.label),
                lmn(
                  "strong",
                  { class: "op-lane-badge" },
                  ln.status === "running"
                    ? `IN-FLIGHT (${ln.budgetMs}ms)`
                    : `${ln.status.toUpperCase()} · ${ln.elapsedMs}ms`,
                ),
              ]),
              lmn("div", { class: "op-lane-track" }, [
                lmn("div", { class: "op-lane-fill", style: `width:${pct}%` }),
              ]),
            ]);
          }),
        );
      });

      bind(() => {
        const t = totals();
        cartSummaryEl.replaceChildren(
          lmn(
            "div",
            { class: "meta" },
            `Subtotal ${fmtIdr(t.subtotal)} + 11% PPN ${fmtIdr(t.tax)} = `,
          ),
          lmn("strong", null, `${fmtIdr(t.total)} (${t.count} items)`),
        );
      });

      host.append(
        hudEl,
        lmn("section", { class: "panel" }, [
          lmn("div", { class: "bar" }, [
            modeSeg,
            lmn(
              "button",
              {
                type: "button",
                class: "primary",
                do: ({ on }) => {
                  on("click", () => void simulateTypeRace(), { signal: rootSig });
                },
              },
              "⚡ Simulate Fast-Type Race (620ms -> 340ms -> 110ms)",
            ),
            lmn(
              "button",
              {
                type: "button",
                class: "push-end",
                do: ({ on }) => {
                  on(
                    "click",
                    () => {
                      void op({ key: "op:catalog" });
                      void op({ key: "op:checkout" });
                    },
                    { signal: rootSig },
                  );
                },
              },
              "Abort Active Lanes",
            ),
          ]),
          raceAlert,
          lmn("div", { class: "grid-2" }, [
            lmn("div", { class: "stack" }, [
              lmn("div", { class: "bar" }, [searchInput, catSeg]),
              catalogList,
            ]),
            lmn("div", { class: "stack" }, [
              lmn("strong", null, "Live Keyed Lane Waterfall (latest 8 op() scopes)"),
              laneList,
              lmn("div", { class: "bar" }, [
                cartSummaryEl,
                lmn(
                  "button",
                  {
                    type: "button",
                    class: "primary push-end",
                    do: ({ on }) => {
                      on("click", () => void runCheckoutStream(false), { signal: rootSig });
                    },
                  },
                  "Settle Cart (Stream)",
                ),
                lmn(
                  "button",
                  {
                    type: "button",
                    class: "danger",
                    do: ({ on }) => {
                      on("click", () => void runCheckoutStream(true), { signal: rootSig });
                    },
                  },
                  "Test 350ms Timeout",
                ),
              ]),
              receiptPre,
            ]),
          ]),
        ]),
      );

      void runCatalogQuery("");
    },
  );
}
