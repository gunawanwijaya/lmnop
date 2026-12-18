// @ts-check
import { stagePalette } from "../../extensions/layar/palette.js";
import { wmKeys, wmTheme } from "../../extensions/layar/wm.js";
import { carouselPane } from "../../extensions/lmnop/carousel.js";
import { ar, lay } from "../../src/layar/layar.js";
import { gesture } from "../../src/lmn/gesture.js";
import { lmn } from "../../src/lmn/lmn.js";
import { op } from "../../src/op/op.js";
import { segmented } from "../index.js";

const LAYOUT_KEY = "layar:demo:layout:v1";
const RSS_POOL = [
  {
    tag: "PROMO",
    headline: "QRIS 0% MDR Settlement for Micro-Merchants Extended",
    time: "just now",
  },
  { tag: "RSS/OPS", headline: "Jakarta Edge Gateway p95 Latency Holding at 14ms", time: "1m ago" },
  {
    tag: "FINANCE",
    headline: "Instant IDR Payout Window Open 24/7 Across BI-FAST",
    time: "3m ago",
  },
  {
    tag: "PROMO",
    headline: "Bundle Loyalty Points 2x Multiplier Every Weekday Morning",
    time: "6m ago",
  },
  {
    tag: "RSS/NEWS",
    headline: "Local-First POS Sync Verified Offline for 72 Hours",
    time: "9m ago",
  },
];

const loadSavedLayout = () => {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  const wm = op.state(
    {
      view: "workbench",
      role: "operator",
      forked: true,
      absorbed: false,
      activeFormTab: "formA",
      freeFormB: false,
      freeRect: { x: 220, y: 32, z: 26 },
      zoomedId: "",
      minimized: /** @type {Record<string, boolean>} */ ({}),
      diffLine: 1,
      lastBus: "Alt+Arrow focus · Alt+Z zoom · Ctrl+Z undo · drag grip to dock",
    },
    { signal },
  );

  const busTarget = new EventTarget();
  const bus = {
    /** @param {string} topic @param {unknown} detail */
    emit(topic, detail) {
      wm.lastBus = `${topic}(${JSON.stringify(detail)})`;
      busTarget.dispatchEvent(new CustomEvent(topic, { detail }));
    },
    /** @param {string} topic @param {(detail: any) => void} fn @param {AbortSignal} sig */
    on(topic, fn, sig) {
      busTarget.addEventListener(topic, (e) => fn(/** @type {CustomEvent} */ (e).detail), {
        signal: sig,
      });
    },
  };

  /** @type {import("../../src/layar/layar.d.ts").Stage<any> | null} */
  let stageRef = null;
  const syncLayout = () => stageRef?.layout();

  /** @param {HTMLElement} paneHost @param {string} id @param {import("../../src/layar/layar.d.ts").PaneContext["bind"]} bind */
  const bindSpatialHost = (paneHost, id, bind) => {
    bind(() => {
      paneHost.dataset.minimized = String(Boolean(wm.minimized[id]));
      const tabHidden =
        wm.absorbed && (id === "formA" || id === "formB") && wm.activeFormTab !== id;
      paneHost.dataset.tabHidden = String(tabHidden);
      paneHost.dataset.zoomed = String(wm.zoomedId === id);
      const isFree = id === "formB" && wm.freeFormB && !wm.absorbed && wm.zoomedId !== id;
      paneHost.dataset.free = String(isFree);
      if (isFree) {
        paneHost.style.setProperty("--lay-x", `${wm.freeRect.x}px`);
        paneHost.style.setProperty("--lay-y", `${wm.freeRect.y}px`);
        paneHost.style.setProperty("--lay-w", "360px");
        paneHost.style.setProperty("--lay-h", "265px");
        paneHost.style.setProperty("--lay-z", String(wm.freeRect.z));
      }
      queueMicrotask(syncLayout);
    });
  };

  /** @param {string} id @param {AbortSignal} sig @param {import("../../src/layar/layar.d.ts").PaneContext["bind"]} bind */
  const makeWindowActions = (id, sig, bind) => [
    lmn(
      "button",
      {
        type: "button",
        "data-lay-action": "dock",
        title: "Drag onto another pane edge to split or center to swap",
        do: ({ on }) => {
          on("pointerdown", (ev) => stageRef?.dock(id, /** @type {PointerEvent} */ (ev)), {
            signal: sig,
          });
        },
      },
      [lay.icon("dock")],
    ),
    lmn(
      "button",
      {
        type: "button",
        "data-lay-action": "pin",
        title: "Pin / unpin fixed pixel size",
        do: ({ on }) => {
          on("click", () => stageRef?.pin(id), { signal: sig });
        },
      },
      [lay.icon("pin")],
    ),
    lmn("button", {
      type: "button",
      title: "Toggle maximize (zoom)",
      do: [
        ({ on }) => {
          on(
            "click",
            () => {
              if (!stageRef) return;
              stageRef.zoom(id);
              wm.zoomedId = stageRef.dataset.zoomed ?? "";
            },
            { signal: sig },
          );
        },
        ({ el: b }) => {
          bind(() => {
            lmn(b, null, [lay.icon(wm.zoomedId === id ? "unzoom" : "zoom")]);
          });
        },
      ],
    }),
    lmn(
      "button",
      {
        type: "button",
        title: "Minimize to tray",
        do: ({ on }) => {
          on(
            "click",
            () => {
              if (wm.zoomedId === id) wm.zoomedId = "";
              wm.minimized = { ...wm.minimized, [id]: true };
            },
            { signal: sig },
          );
        },
      },
      [lay.icon("minimize")],
    ),
  ];

  /** @param {import("../../src/layar/layar.d.ts").PaneContext} ctx */
  const railPane = ({ host: paneHost, bind, scope, signal: sig }) => {
    bindSpatialHost(paneHost, "rail", bind);
    const orders = [
      { id: "ORD-8841", customer: "Alice Santoso", total: "Rp 1.250.000" },
      { id: "ORD-8842", customer: "Bob Wijaya", total: "Rp 3.480.000" },
      { id: "ORD-8843", customer: "Citra Kusuma", total: "Rp 890.000" },
      { id: "ORD-8844", customer: "Darmawan Putra", total: "Rp 5.120.000" },
    ];
    return lmn("div", { class: "pane-shell" }, [
      lmn("div", { class: "pane-chrome" }, [
        lmn("strong", null, "☰ Orders Rail"),
        lmn("div", { class: "pane-actions" }, makeWindowActions("rail", sig, bind)),
      ]),
      lmn("div", { class: "pane-body" }, [
        lmn("span", { class: "meta" }, "Click order to broadcast on bus:"),
        ...orders.map((ord) =>
          lmn(
            "button",
            {
              type: "button",
              class: "nav-item",
              do: ({ on }) => {
                on(
                  "click",
                  () => {
                    scope.orderId = ord.id;
                    bus.emit("order:select", ord);
                  },
                  { signal: sig },
                );
              },
            },
            [lmn("span", null, ord.id), lmn("small", { class: "meta" }, ord.customer)],
          ),
        ),
      ]),
    ]);
  };

  /** @param {"formA" | "formB"} paneId @param {string} badge */
  const makeFormPane =
    (paneId, badge) =>
    (
      /** @type {import("../../src/layar/layar.d.ts").PaneContext} */ {
        host: paneHost,
        state,
        scope,
        bind,
        signal: sig,
      },
    ) => {
      bindSpatialHost(paneHost, paneId, bind);
      if (paneId === "formA") {
        bus.on(
          "order:select",
          (ord) => {
            state.customer = ord.customer;
            state.amount = ord.total;
            state.dirty = true;
          },
          sig,
        );
      }
      /** @param {"formA" | "formB"} tabId @param {string} title */
      const makeTabBtn = (tabId, title) =>
        lmn("button", {
          type: "button",
          class: "pane-tab",
          do: [
            ({ on }) => {
              on(
                "click",
                () => {
                  wm.activeFormTab = tabId;
                },
                { signal: sig },
              );
            },
            ({ el: b }) => {
              bind(() => {
                b.hidden = !wm.absorbed && paneId !== tabId;
                b.dataset.active = String(!wm.absorbed || wm.activeFormTab === tabId);
                b.textContent =
                  paneId === tabId
                    ? `${tabId === "formB" && wm.freeFormB ? "⧉ " : ""}${title} (${state.customer})${state.dirty ? " ●" : ""}`
                    : title;
              });
            },
          ],
        });

      const chromeEl = lmn("div", { class: "pane-chrome" }, [
        lmn("div", { class: "pane-tabs" }, [
          makeTabBtn("formA", "Form A"),
          makeTabBtn("formB", "Form B"),
        ]),
        lmn("div", { class: "pane-actions" }, [
          ...(paneId === "formB"
            ? [
                lmn("button", {
                  type: "button",
                  do: [
                    ({ on }) => {
                      on(
                        "click",
                        () => {
                          wm.absorbed = false;
                          wm.zoomedId = "";
                          wm.freeFormB = !wm.freeFormB;
                          wm.freeRect = { ...wm.freeRect, z: wm.freeRect.z + 1 };
                        },
                        { signal: sig },
                      );
                    },
                    ({ el: b }) => {
                      bind(() => {
                        b.textContent = wm.freeFormB ? "Dock" : "Free";
                      });
                    },
                  ],
                }),
              ]
            : []),
          ...makeWindowActions(paneId, sig, bind),
        ]),
      ]);

      if (paneId === "formB") {
        gesture(
          chromeEl,
          {
            onPan({ dx, dy }) {
              if (!wm.freeFormB || wm.absorbed || wm.zoomedId === "formB") return;
              const stageEl = paneHost.parentElement;
              const maxX = Math.max(8, (stageEl?.clientWidth ?? 800) - paneHost.offsetWidth - 8);
              const maxY = Math.max(8, (stageEl?.clientHeight ?? 520) - paneHost.offsetHeight - 40);
              wm.freeRect = {
                x: Math.round(Math.min(maxX, Math.max(8, wm.freeRect.x + dx))),
                y: Math.round(Math.min(maxY, Math.max(8, wm.freeRect.y + dy))),
                z: wm.freeRect.z + 1,
              };
            },
          },
          { deadzone: 2, signal: sig },
        );
      }
      bind(() => {
        chromeEl.dataset.drag = String(paneId === "formB" && wm.freeFormB && !wm.absorbed);
      });

      const metaEl = lmn("span", { class: "meta" });
      bind(() => lmn(metaEl, null, `${badge} · ${scope.orderId} · role=${wm.role}`));

      const custIn = /** @type {HTMLInputElement} */ (
        lmn("input", {
          do: [
            ({ on }) => {
              on(
                "input",
                (e) => {
                  state.customer = /** @type {HTMLInputElement} */ (e.target).value;
                  state.dirty = true;
                },
                { signal: sig },
              );
            },
            ({ el }) => {
              const inp = /** @type {HTMLInputElement} */ (el);
              bind(() => {
                if (document.activeElement !== inp) inp.value = String(state.customer);
                inp.disabled = wm.role === "viewer";
              });
            },
          ],
        })
      );

      const amtIn = /** @type {HTMLInputElement} */ (
        lmn("input", {
          do: [
            ({ on }) => {
              on(
                "input",
                (e) => {
                  state.amount = /** @type {HTMLInputElement} */ (e.target).value;
                  state.dirty = true;
                },
                { signal: sig },
              );
            },
            ({ el }) => {
              const inp = /** @type {HTMLInputElement} */ (el);
              bind(() => {
                if (document.activeElement !== inp) inp.value = String(state.amount);
                inp.disabled = wm.role === "viewer";
              });
            },
          ],
        })
      );

      return lmn("div", { class: "pane-shell" }, [
        chromeEl,
        lmn("div", { class: "pane-body" }, [
          metaEl,
          lmn("label", { class: "field-row" }, [
            lmn("span", { class: "meta" }, "Customer Name (isolated instance state)"),
            custIn,
          ]),
          lmn("label", { class: "field-row" }, [
            lmn("span", { class: "meta" }, "Settlement Amount"),
            amtIn,
          ]),
          lmn(
            "button",
            {
              type: "button",
              class: "primary",
              do: [
                ({ on }) => {
                  on(
                    "click",
                    () => {
                      state.dirty = false;
                      bus.emit("form:saved", { paneId, customer: state.customer });
                    },
                    { signal: sig },
                  );
                },
                ({ el }) => {
                  const b = /** @type {HTMLButtonElement} */ (el);
                  bind(() => {
                    b.disabled = !state.dirty || wm.role === "viewer";
                  });
                },
              ],
            },
            "Commit Draft",
          ),
        ]),
      ]);
    };

  /** @param {import("../../src/layar/layar.d.ts").PaneContext} ctx */
  const syncDiffPane = ({ host: paneHost, bind, scope, expand, signal: sig }) => {
    bindSpatialHost(paneHost, "diff", bind);
    const leftLines = [
      '  "order_id": "ORD-8841",',
      '- "customer": "Alice Santoso",',
      '- "status": "pending",',
      '  "currency": "IDR",',
      '- "amount_minor": 1250000,',
      '  "channel": "qris",',
      '  "verify": "ed25519",',
    ];
    const rightLines = [
      '  "order_id": "ORD-8841",',
      '+ "customer": "Bob Wijaya",',
      '+ "status": "settled",',
      '  "currency": "IDR",',
      '+ "amount_minor": 3480000,',
      '  "channel": "qris",',
      '  "verify": "ed25519",',
    ];

    /** @param {string[]} lines */
    const makeCol = (lines) =>
      lmn(
        "div",
        { class: "diff-col" },
        lines.map((txt, idx) =>
          lmn(
            "div",
            {
              class: "diff-line",
              "data-mod": txt.startsWith("+") ? "add" : txt.startsWith("-") ? "del" : "",
              do: [
                ({ on }) => {
                  on(
                    "click",
                    () => {
                      wm.diffLine = idx;
                    },
                    { signal: sig },
                  );
                },
                ({ el }) => {
                  bind(() => {
                    el.dataset.active = String(wm.diffLine === idx);
                  });
                },
              ],
            },
            `${String(idx + 1).padStart(2, "0")} │ ${txt}`,
          ),
        ),
      );

    const colL = makeCol(leftLines);
    const colR = makeCol(rightLines);
    let locking = false;
    /** @param {HTMLElement} a @param {HTMLElement} b */
    const lockScroll = (a, b) =>
      a.addEventListener(
        "scroll",
        () => {
          if (locking) return;
          locking = true;
          b.scrollTop = a.scrollTop;
          b.scrollLeft = a.scrollLeft;
          requestAnimationFrame(() => {
            locking = false;
          });
        },
        { signal: sig },
      );
    lockScroll(colL, colR);
    lockScroll(colR, colL);

    const titleEl = lmn("strong");
    bind(() => lmn(titleEl, null, `⇄ Sync Diff (${scope.orderId} · L${wm.diffLine + 1})`));

    return lmn("div", { class: "pane-shell" }, [
      lmn("div", { class: "pane-chrome" }, [
        titleEl,
        lmn("div", { class: "pane-actions" }, [
          lmn(
            "button",
            {
              type: "button",
              title: "Expand left across Orders Rail (ctx.expand)",
              do: ({ on }) => {
                on("click", () => expand("left"), { signal: sig });
              },
            },
            "⤢",
          ),
          ...makeWindowActions("diff", sig, bind),
        ]),
      ]),
      lmn("div", { class: "diff-grid" }, [colL, colR]),
    ]);
  };

  /** @param {import("../../src/layar/layar.d.ts").PaneContext} ctx */
  const auditPane = ({ host: paneHost, bind, signal: sig }) => {
    bindSpatialHost(paneHost, "audit", bind);
    return lmn("div", { class: "pane-shell" }, [
      lmn("div", { class: "pane-chrome" }, [
        lmn("strong", null, "🛡 Supervisor Audit Split"),
        lmn("div", { class: "pane-actions" }, makeWindowActions("audit", sig, bind)),
      ]),
      lmn("div", { class: "pane-body" }, [
        lmn(
          "span",
          { class: "meta" },
          "Docked dynamically on Role Uplift without remounting surviving panes.",
        ),
        lmn("div", { class: "bar" }, [
          lmn(
            "button",
            {
              type: "button",
              class: "danger",
              do: ({ on }) => {
                on("click", () => stageRef?.kill("diff", "supervisor-halt"), { signal: sig });
              },
            },
            "Kill Sync-Diff Pane",
          ),
          lmn(
            "button",
            {
              type: "button",
              do: ({ on }) => {
                on("click", () => stageRef?.morph(buildSpec()), { signal: sig });
              },
            },
            "Revive via stage.morph()",
          ),
        ]),
      ]),
    ]);
  };

  /** @param {import("../../src/layar/layar.d.ts").PaneContext} ctx */
  const queueBoardPane = ({ host: paneHost, state, bind, signal: sig }) => {
    bindSpatialHost(paneHost, "queue", bind);
    const ticketEl = lmn("div", { class: "q-ticket" });
    const counterEl = lmn("strong");
    const listEl = lmn("div", { class: "q-list" });
    bind(() => lmn(ticketEl, null, String(state.current)));
    bind(() => lmn(counterEl, null, `Proceed to ${state.counter}`));
    bind(() => {
      lmn.list(
        listEl,
        /** @type {string[]} */ (state.waiting),
        (item) => item,
        (item) => {
          const [codeVal, deskVal] = String(item).split(" · ");
          return lmn("div", { class: "q-card" }, [
            lmn("strong", null, codeVal),
            lmn("span", { class: "meta" }, deskVal ?? ""),
          ]);
        },
      );
    });
    return lmn("div", { class: "pane-shell" }, [
      lmn("div", { class: "pane-chrome" }, [
        lmn("strong", null, "📺 Queue & Counter Signage"),
        lmn("div", { class: "pane-actions" }, [
          lmn(
            "button",
            {
              type: "button",
              do: ({ on }) => {
                on(
                  "click",
                  () => {
                    const n = Number(state.seq) + 1;
                    state.seq = n;
                    state.current = `A-${String(n).padStart(3, "0")}`;
                    state.counter = `Counter 0${(n % 4) + 1}`;
                    state.waiting = [
                      `A-${String(n + 1).padStart(3, "0")} · Counter 02`,
                      `B-${String(104 + (n % 9)).padStart(3, "0")} · Priority`,
                      `A-${String(n + 2).padStart(3, "0")} · Counter 04`,
                      `C-${String(41 + (n % 7)).padStart(3, "0")} · Pickup`,
                    ];
                  },
                  { signal: sig },
                );
              },
            },
            "Call Next",
          ),
          ...makeWindowActions("queue", sig, bind),
        ]),
      ]),
      lmn("div", { class: "pane-body" }, [
        lmn("div", { class: "q-hero" }, [
          lmn("span", { class: "meta" }, "NOW SERVING · TANAH ABANG HUB"),
          ticketEl,
          counterEl,
        ]),
        lmn("span", { class: "meta" }, "UPCOMING TICKETS"),
        listEl,
      ]),
    ]);
  };

  /** @param {import("../../src/layar/layar.d.ts").PaneContext} ctx */
  const weatherPane = ({ host: paneHost, state, bind, signal: sig }) => {
    bindSpatialHost(paneHost, "weather", bind);
    const gridEl = lmn("div", { class: "wx-grid" });
    bind(() => {
      lmn.list(
        gridEl,
        /** @type {Array<{ city: string, temp: number, cond: string }>} */ (state.cities),
        (c) => c.city,
        (c) =>
          lmn("div", { class: "wx-city" }, [
            lmn("small", { class: "meta" }, c.city),
            lmn("div", { class: "wx-temp" }, `${c.temp}°C`),
            lmn("small", { class: "meta" }, c.cond),
          ]),
      );
    });
    return lmn("div", { class: "pane-shell" }, [
      lmn("div", { class: "pane-chrome" }, [
        lmn("strong", null, "🌦 Regional Weather & Air Quality"),
        lmn("div", { class: "pane-actions" }, makeWindowActions("weather", sig, bind)),
      ]),
      lmn("div", { class: "pane-body" }, [gridEl]),
    ]);
  };

  /** @param {import("../../src/layar/layar.d.ts").PaneContext} ctx */
  const rssPromoPane = ({ host: paneHost, state, bind, signal: sig }) => {
    bindSpatialHost(paneHost, "rss", bind);
    const feedEl = lmn("div", { class: "rss-feed" });
    bind(() => {
      lmn.list(
        feedEl,
        /** @type {Array<{ tag: string, headline: string, time: string }>} */ (state.items),
        (it) => it.tag + it.headline,
        (it) =>
          lmn("div", { class: "rss-item" }, [
            lmn("small", { class: "meta" }, `${it.tag} · ${it.time}`),
            lmn("strong", null, it.headline),
          ]),
      );
    });
    return lmn("div", { class: "pane-shell" }, [
      lmn("div", { class: "pane-chrome" }, [
        lmn("strong", null, "📰 Live RSS & Promotional Bulletin"),
        lmn("div", { class: "pane-actions" }, makeWindowActions("rss", sig, bind)),
      ]),
      lmn("div", { class: "pane-body" }, [feedEl]),
    ]);
  };

  const MOUNTS = {
    rail: railPane,
    formA: makeFormPane("formA", "Primary"),
    formB: makeFormPane("formB", "Forked"),
    diff: syncDiffPane,
    audit: auditPane,
    queue: queueBoardPane,
    weather: weatherPane,
    rss: rssPromoPane,
  };

  /** @returns {any} */
  const buildSpec = () => ({
    views: {
      workbench: {
        rail: { index: 0, size: "220px" },
        formA: { index: 1, split: "right", of: "rail", ratio: 0.2, min: 170 },
        diff: { index: 2, split: "down", of: "formA", ratio: 0.54, min: 150 },
        ...(wm.forked
          ? { formB: { index: 3, split: "right", of: "formA", ratio: 0.5, min: 220 } }
          : {}),
        ...(wm.role === "supervisor"
          ? { audit: { index: 4, split: "down", of: "rail", ratio: 0.65, min: 140 } }
          : {}),
      },
      signage: {
        queue: { index: 0 },
        weather: { index: 1, split: "right", of: "queue", ratio: 0.56, min: 240 },
        promo: { index: 2, split: "down", of: "queue", ratio: 0.58, min: 150 },
        rss: { index: 3, split: "down", of: "weather", ratio: 0.44, min: 160 },
      },
      nested: {
        rail: { index: 0, size: "220px" },
        nestedStage: { index: 1, split: "right", of: "rail", min: 280 },
      },
      kiosk: { queue: { index: 0 }, weather: { index: 1 }, rss: { index: 2 } },
    },
    panes: {
      rail: { mount: MOUNTS.rail },
      formA: {
        mount: MOUNTS.formA,
        state: { customer: "Alice Santoso", amount: "Rp 1.250.000", dirty: false },
      },
      formB: {
        mount: MOUNTS.formB,
        state: { customer: "Bob Wijaya", amount: "Rp 3.480.000", dirty: true },
      },
      diff: { mount: MOUNTS.diff },
      audit: { mount: MOUNTS.audit },
      queue: {
        mount: MOUNTS.queue,
        state: {
          seq: 42,
          current: "A-042",
          counter: "Counter 03",
          waiting: [
            "A-043 · Counter 02",
            "B-107 · Priority",
            "A-044 · Counter 04",
            "C-046 · Pickup",
          ],
        },
      },
      weather: {
        mount: MOUNTS.weather,
        state: {
          cities: [
            { city: "Central Jakarta", temp: 31, cond: "Scattered Clouds · AQI 68" },
            { city: "Bandung", temp: 24, cond: "Light Rain · AQI 42" },
            { city: "Surabaya", temp: 33, cond: "Sunny · AQI 58" },
          ],
        },
      },
      nestedStage: {
        mount: {
          views: {
            sub: {
              subA: { index: 0 },
              subB: { index: 1, split: "down", of: "subA", ratio: 0.5, min: 110 },
            },
          },
          panes: {
            subA: {
              mount: (
                /** @type {import("../../src/layar/layar.d.ts").PaneContext} */ {
                  scope,
                  bind,
                  signal: sig,
                },
              ) => {
                const stEl = lmn("span", { class: "meta" });
                bind(() => lmn(stEl, null, `Active parent scope.orderId = ${scope.orderId}`));
                return lmn("div", { class: "pane-shell" }, [
                  lmn("div", { class: "pane-chrome" }, [
                    lmn("strong", null, "Nested Child A (shared scope)"),
                  ]),
                  lmn("div", { class: "pane-body" }, [
                    stEl,
                    lmn(
                      "button",
                      {
                        type: "button",
                        do: ({ on }) => {
                          on(
                            "click",
                            () => {
                              scope.orderId = "ORD-9999";
                            },
                            { signal: sig },
                          );
                        },
                      },
                      "Set scope.orderId = ORD-9999",
                    ),
                  ]),
                ]);
              },
            },
            subB: {
              mount: (
                /** @type {import("../../src/layar/layar.d.ts").PaneContext} */ { scope, bind },
              ) => {
                const stEl = lmn("span", { class: "meta" });
                bind(() =>
                  lmn(
                    stEl,
                    null,
                    `Mirroring scope.orderId = ${scope.orderId} · drag sash above without affecting parent rail.`,
                  ),
                );
                return lmn("div", { class: "pane-shell" }, [
                  lmn("div", { class: "pane-chrome" }, [
                    lmn("strong", null, "Nested Child B (independent sash)"),
                  ]),
                  lmn("div", { class: "pane-body" }, [stEl]),
                ]);
              },
            },
          },
        },
      },
      promo: {
        mount: /** @type {any} */ (carouselPane({ interval: 3000 })),
        state: {
          slides: [
            {
              badge: "QRIS 0% MDR",
              title: "Zero-Fee Micro-Merchant Settlement",
              subtitle: "Swipe, tap edges, or drag bottom scrubber",
            },
            {
              badge: "BI-FAST 24/7",
              title: "Instant IDR Treasury Payouts",
              subtitle: "Circular SVG ring auto-advances every 3.0s",
            },
            {
              badge: "OFFLINE POS",
              title: "72-Hour Local-First Ledger Sync",
              subtitle: "Hibernates cleanly when stage switches view",
            },
          ],
        },
      },
      rss: { mount: MOUNTS.rss, state: { items: RSS_POOL.slice(0, 4) } },
    },
  });

  const stage = lay(
    buildSpec(),
    {
      queue: ar(
        ({ state }) => {
          const n = Number(state.seq) + 1;
          return {
            seq: n,
            current: `A-${String(n).padStart(3, "0")}`,
            counter: `Counter 0${(n % 4) + 1}`,
            waiting: [
              `A-${String(n + 1).padStart(3, "0")} · Counter 02`,
              `B-${String(104 + (n % 9)).padStart(3, "0")} · Priority`,
              `A-${String(n + 2).padStart(3, "0")} · Counter 04`,
              `C-${String(41 + (n % 7)).padStart(3, "0")} · Pickup`,
            ],
          };
        },
        { every: 4500, immediate: false },
      ),
      rss: ar(
        ({ status }) => {
          const shift = status.tick % RSS_POOL.length;
          return { items: [...RSS_POOL.slice(shift), ...RSS_POOL.slice(0, shift)].slice(0, 4) };
        },
        { every: 3500, immediate: false },
      ),
    },
    {
      view: "workbench",
      scope: { orderId: "ORD-8841" },
      layout: loadSavedLayout(),
      transitions: true,
      announce: true,
      signal,
    },
  );
  stageRef = stage;

  let offTheme = stage.use(wmTheme("gapped"));
  /** @param {"i3" | "tmux" | "vscode"} preset */
  const mountKeymap = (preset) =>
    stage.use(
      wmKeys({
        preset,
        onChord({ active, label }) {
          wm.lastBus = active
            ? `⌨ ${label} — press h/j/k/l, %, ", z, =, {, }, Space`
            : `⌨ ${label}`;
        },
        onSplit() {
          if (!wm.forked) {
            wm.forked = true;
            stage.morph(buildSpec());
          }
        },
      }),
    );
  let offKeys = mountKeymap("i3");
  /** @type {import("../../extensions/layar/palette.js").PaletteHandle | null} */
  let paletteRef = null;
  const offPalette = stage.use(
    stagePalette({
      views: ["workbench", "signage", "nested", "kiosk"],
      onView: (v) => {
        wm.minimized = {};
        wm.zoomedId = "";
        wm.view = v;
      },
      onReady: (handle) => {
        paletteRef = handle;
      },
      onRun: (cmd) => {
        wm.lastBus = `⌘K -> ${cmd.label}`;
      },
      extra: [
        {
          id: "theme:tango",
          group: "Theme",
          label: "Apply Tango stage theme",
          run: () => {
            offTheme();
            offTheme = stage.use(wmTheme("tango"));
          },
        },
        {
          id: "theme:gapped",
          group: "Theme",
          label: "Apply Gapped stage theme",
          run: () => {
            offTheme();
            offTheme = stage.use(wmTheme("gapped"));
          },
        },
      ],
    }),
  );
  signal.addEventListener(
    "abort",
    () => {
      offTheme();
      offKeys();
      offPalette();
    },
    { once: true },
  );

  stage.addEventListener(
    "lay:layout",
    (ev) => {
      try {
        localStorage.setItem(LAYOUT_KEY, JSON.stringify(/** @type {CustomEvent} */ (ev).detail));
      } catch {}
    },
    { signal },
  );

  const hudEl = lmn("div", { class: "hud" });
  const busTag = lmn("span", { class: "tag push-end" });
  const trayEl = lmn("div", { class: "wm-tray" });

  /** @param {(view: string) => boolean} pred */
  const showWhen =
    (pred) =>
    (/** @type {{ el: Element }} */ { el }) => {
      op.bind(
        () => {
          /** @type {HTMLElement} */ (el).hidden = !pred(wm.view);
        },
        { signal },
      );
    };
  const workbenchOnly = showWhen((v) => v === "workbench");
  const tiledOnly = showWhen((v) => v !== "kiosk");

  const viewSeg = segmented({
    label: "View",
    ariaLabel: "Active View",
    value: /** @type {"workbench" | "signage" | "nested" | "kiosk"} */ ("workbench"),
    options: [
      { value: "workbench", label: "Workbench" },
      { value: "signage", label: "Signage" },
      { value: "nested", label: "Nested" },
      { value: "kiosk", label: "Kiosk" },
    ],
    onChange: (nextView) => {
      wm.minimized = {};
      wm.zoomedId = "";
      wm.view = nextView;
      stage.view = nextView;
    },
    signal,
  });

  const roleSeg = segmented({
    label: "Role",
    ariaLabel: "Role Uplift",
    value: /** @type {"operator" | "viewer" | "supervisor"} */ ("operator"),
    options: [
      { value: "operator", label: "Operator" },
      { value: "viewer", label: "Viewer" },
      { value: "supervisor", label: "Supervisor" },
    ],
    onChange: (val) => {
      wm.role = val;
      stage.morph(buildSpec());
    },
    do: workbenchOnly,
    signal,
  });

  const styleSeg = segmented({
    label: "Style",
    ariaLabel: "Stage Style Preset",
    value: /** @type {"gapped" | "hairline" | "tmux" | "tango"} */ ("gapped"),
    options: [
      { value: "gapped", label: "Gapped" },
      { value: "hairline", label: "Hairline" },
      { value: "tmux", label: "Tmux" },
      { value: "tango", label: "Tango" },
    ],
    onChange: (val) => {
      offTheme();
      offTheme = stage.use(wmTheme(val));
      wm.lastBus = `wmTheme("${val}") applied`;
    },
    do: tiledOnly,
    signal,
  });

  const keysSeg = segmented({
    label: "Keys",
    ariaLabel: "Tiling Keymap",
    value: /** @type {"i3" | "tmux" | "vscode"} */ ("i3"),
    options: [
      { value: "i3", label: "i3" },
      { value: "tmux", label: "tmux" },
      { value: "vscode", label: "VS Code" },
    ],
    onChange: (val) => {
      offKeys();
      offKeys = mountKeymap(val);
      wm.lastBus = `wmKeys("${val}") active`;
    },
    do: tiledOnly,
    signal,
  });

  const toolbar = lmn("div", { class: "bar wm-toolbar" }, [
    viewSeg,
    roleSeg,
    styleSeg,
    keysSeg,
    lmn(
      "button",
      {
        type: "button",
        do: [
          workbenchOnly,
          ({ on }) => {
            on(
              "click",
              () => {
                wm.forked = !wm.forked;
                if (!wm.forked) {
                  wm.absorbed = false;
                  wm.freeFormB = false;
                }
                stage.morph(buildSpec());
              },
              { signal },
            );
          },
        ],
      },
      "⫯ Fork Form",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: [
          workbenchOnly,
          ({ on }) => {
            on(
              "click",
              () => {
                if (!wm.forked) {
                  wm.forked = true;
                  stage.morph(buildSpec());
                }
                wm.freeFormB = false;
                wm.absorbed = !wm.absorbed;
              },
              { signal },
            );
          },
        ],
      },
      "⇤ Tabs",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: [
          workbenchOnly,
          ({ on }) => {
            on(
              "click",
              () => {
                if (!wm.forked) {
                  wm.forked = true;
                  stage.morph(buildSpec());
                }
                wm.absorbed = false;
                wm.freeFormB = !wm.freeFormB;
              },
              { signal },
            );
          },
        ],
      },
      "⧉ Free Form B",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: [
          workbenchOnly,
          ({ on }) => {
            on("click", () => stage.swap("formA", "formB"), { signal });
          },
        ],
      },
      "⇄ Swap",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: [
          tiledOnly,
          ({ on }) => {
            on("click", () => stage.equalize(), { signal });
          },
        ],
      },
      "⊞ Equalize",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: [
          tiledOnly,
          ({ on }) => {
            on("click", () => stage.undo(), { signal });
          },
        ],
      },
      "↶ Undo",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: [
          tiledOnly,
          ({ on }) => {
            on("click", () => stage.redo(), { signal });
          },
        ],
      },
      "↷ Redo",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: [
          tiledOnly,
          ({ on }) => {
            on(
              "click",
              () => {
                localStorage.removeItem(LAYOUT_KEY);
                stage.reset();
              },
              { signal },
            );
          },
        ],
      },
      "↺ Reset",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: ({ on }) => {
          on(
            "click",
            () => {
              const json = JSON.stringify(stage.serialize());
              navigator.clipboard?.writeText(json).catch(() => {});
              wm.lastBus = `copied layout (${json.length} B)`;
            },
            { signal },
          );
        },
      },
      "Copy JSON",
    ),
    lmn(
      "button",
      {
        type: "button",
        class: "primary",
        title: "Open command palette (Ctrl+K / Cmd+K)",
        do: ({ on }) => {
          on("click", () => paletteRef?.toggle(), { signal });
        },
      },
      "⌘K Palette",
    ),
    busTag,
  ]);

  host.append(hudEl, toolbar, lmn("div", { class: "wm-stage-wrap" }, [stage, trayEl]));

  const snap = stage.inspect({ every: 200, signal });
  op({ key: "lay-stage-hud", signal }, ({ bind, signal: s }) => {
    bind(() => {
      if (wm.view !== snap.view) wm.view = snap.view;
      if (
        wm.view === "workbench" ||
        wm.view === "signage" ||
        wm.view === "nested" ||
        wm.view === "kiosk"
      )
        viewSeg.setValue(wm.view);
      busTag.textContent = wm.lastBus;
      const minIds = Object.entries(wm.minimized)
        .filter(([, v]) => v)
        .map(([k]) => k);
      lmn.list(
        trayEl,
        minIds,
        (id) => id,
        (id) =>
          lmn(
            "button",
            {
              type: "button",
              do: ({ on }) => {
                on(
                  "click",
                  () => {
                    const next = { ...wm.minimized };
                    delete next[id];
                    wm.minimized = next;
                  },
                  { signal: s },
                );
              },
            },
            `▲ Restore ${id}`,
          ),
      );
      const c = snap.counts;
      const sashCount = stage.querySelectorAll(":scope > [data-lay-sash]").length;
      hudEl.textContent =
        `[lay] view=${snap.view} (tiled=${stage.dataset.tiled === "true"}, sashes=${sashCount}) · ` +
        `role=${wm.role} · mounted=${c.mounted} (vis=${c.visible}, hib=${c.hibernated}, killed=${c.killed})`;
    });
  });
}
