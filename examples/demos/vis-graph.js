// @ts-check

import { topology } from "../../src/davis/da/topology.js";
import { graph } from "../../src/davis/vis/graph.js";
import { lmn } from "../../src/lmn/lmn.js";
import { segmented } from "../index.js";

/** @typedef {"forward" | "reverse" | "both" | "none"} EdgeArrow */
/** @typedef {Record<string, string | number | boolean | null>} AttrBag */
/** @typedef {{ id: string, label?: string, width?: number, height?: number, class?: string, attrs?: AttrBag }} StudioNode */
/** @typedef {{ id: string, from: string, to: string, label?: string, arrow?: EdgeArrow, class?: string, attrs?: AttrBag }} StudioEdge */
/** @typedef {{ stereo: string, fields: string[], methods: string[] }} UmlSpec */

const ARROW_CYCLE = /** @type {const} */ (["forward", "reverse", "both", "none"]);
const ARROW_GLYPH = { forward: "→", reverse: "←", both: "↔", none: "—" };
const NODE_CLS_OPTS = [
  ["", "Style: (default)"],
  ["dg-c-sky", "Style: .dg-c-sky"],
  ["dg-c-emerald", "Style: .dg-c-emerald"],
  ["dg-c-violet", "Style: .dg-c-violet"],
  ["dg-c-amber", "Style: .dg-c-amber"],
  ["dg-c-pink", "Style: .dg-c-pink"],
  ["dg-c-orange", "Style: .dg-c-orange"],
];
const EDGE_CLS_OPTS = [
  ["", "Edge CSS: (default)"],
  ["dg-e-sky", "Edge CSS: .dg-e-sky"],
  ["dg-e-emerald", "Edge CSS: .dg-e-emerald"],
  ["dg-e-violet", "Edge CSS: .dg-e-violet"],
  ["dg-e-amber", "Edge CSS: .dg-e-amber"],
  ["dg-e-pink", "Edge CSS: .dg-e-pink"],
  ["dg-e-orange", "Edge CSS: .dg-e-orange"],
];

/** @param {string} raw @returns {AttrBag | undefined} */
function parseAttrPairs(raw) {
  /** @type {AttrBag} */
  const out = {};
  for (const part of raw.split(",")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = v === "true" ? true : v === "false" ? false : v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** @param {AttrBag | undefined} attrs */
const formatAttrPairs = (attrs) =>
  attrs
    ? Object.entries(attrs)
        .map(([k, v]) => `${k}=${v}`)
        .join(", ")
    : "";

/** @param {string} name @returns {{ nodes: StudioNode[], edges: StudioEdge[], uml: Map<string, UmlSpec> }} */
function presetData(name) {
  /** @type {Map<string, UmlSpec>} */
  const uml = new Map();
  if (name === "uml") {
    /** @type {Array<[string, string, string, string, string[], string[]]>} */
    const specs = [
      [
        "customer",
        "Customer",
        "dg-uml dg-c-sky uml-entity",
        "<<entity>>",
        ["+ id: uuid", "+ email: string"],
        ["+ placeOrder()"],
      ],
      [
        "order",
        "Order",
        "dg-uml dg-c-violet uml-entity",
        "<<entity>>",
        ["+ id: uuid", "+ status: State", "+ totalCents: i64"],
        ["+ submit()", "+ cancel()"],
      ],
      [
        "item",
        "LineItem",
        "dg-uml dg-c-emerald uml-value",
        "<<value>>",
        ["+ sku: string", "+ qty: i32", "+ priceCents: i64"],
        ["+ subtotal()"],
      ],
      [
        "payment",
        "Payment",
        "dg-uml dg-c-amber uml-service",
        "<<service>>",
        ["+ ref: string", "+ settled: bool"],
        ["+ capture()", "+ refund()"],
      ],
      [
        "ledger",
        "LedgerEntry",
        "dg-uml dg-c-pink uml-entity",
        "<<entity>>",
        ["+ seq: i64", "+ debit: i64", "+ credit: i64"],
        ["+ verify()"],
      ],
    ];
    const nodes = specs.map(([id, label, cls, stereo, fields, methods]) => {
      uml.set(id, { stereo, fields, methods });
      return {
        id,
        label,
        class: cls,
        attrs: { "data-stereo": stereo.replace(/[<>]/g, "") },
        width: 190,
        height: 44 + (fields.length + methods.length) * 16 + 14,
      };
    });
    /** @type {StudioEdge[]} */
    const edges = [
      {
        id: "e1",
        from: "customer",
        to: "order",
        label: "1..* places",
        arrow: "forward",
        class: "dg-e-sky",
      },
      { id: "e2", from: "order", to: "item", label: "has *", arrow: "both", class: "dg-e-emerald" },
      {
        id: "e3",
        from: "order",
        to: "payment",
        label: "settles",
        arrow: "forward",
        class: "dg-e-amber",
      },
      {
        id: "e4",
        from: "payment",
        to: "ledger",
        label: "posts",
        arrow: "reverse",
        class: "dg-e-pink",
      },
      {
        id: "e5",
        from: "ledger",
        to: "order",
        label: "reconcile",
        arrow: "both",
        class: "dg-e-violet",
      },
      {
        id: "e6",
        from: "payment",
        to: "payment",
        label: "retry",
        arrow: "forward",
        class: "dg-e-orange",
      },
    ];
    return { nodes, edges, uml };
  }
  if (name === "stress") {
    /** @type {StudioNode[]} */
    const nodes = [];
    /** @type {StudioEdge[]} */
    const edges = [];
    let ei = 0;
    for (let r = 0; r < 10; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const id = `n${r}_${c}`;
        nodes.push({
          id,
          label: `R${r}·L${c}`,
          width: 112,
          height: 40,
          class: c % 2 === 0 ? undefined : "dg-c-sky",
        });
        if (r + 1 < 10) {
          edges.push({ id: `e${ei++}`, from: id, to: `n${r + 1}_${c}` });
          if (c % 2 === 0) edges.push({ id: `e${ei++}`, from: id, to: `n${r + 1}_${(c + 1) % 8}` });
        }
        if (r === 0 && c === 0)
          edges.push({ id: `e${ei++}`, from: id, to: "n3_0", label: "skip", arrow: "forward" });
      }
    }
    edges.push({
      id: `e${ei++}`,
      from: "n9_0",
      to: "n0_0",
      label: "back",
      arrow: "forward",
      class: "dg-e-amber",
    });
    edges.push({ id: `e${ei++}`, from: "n2_2", to: "n2_2", label: "self", arrow: "forward" });
    return { nodes, edges, uml };
  }
  if (name === "cards") {
    return {
      nodes: [
        { id: "queue", label: "Queue", width: 170, height: 52, class: "dg-c-sky" },
        { id: "worker-a", label: "Worker A", width: 170, height: 52, class: "dg-c-emerald" },
        { id: "worker-b", label: "Worker B", width: 170, height: 52, class: "dg-c-violet" },
        { id: "sink", label: "Sink", width: 170, height: 52, class: "dg-c-pink" },
      ],
      edges: [
        { id: "e1", from: "queue", to: "worker-a", label: "shard-0", arrow: "forward" },
        { id: "e2", from: "queue", to: "worker-b", label: "shard-1", arrow: "forward" },
        { id: "e3", from: "worker-a", to: "sink", label: "ack", arrow: "forward" },
        { id: "e4", from: "worker-b", to: "sink", label: "ack", arrow: "forward" },
        {
          id: "e5",
          from: "sink",
          to: "queue",
          label: "requeue",
          arrow: "both",
          class: "dg-e-amber",
        },
      ],
      uml,
    };
  }
  return {
    nodes: [
      {
        id: "ingest",
        label: "Ingest",
        width: 132,
        height: 48,
        class: "dg-c-sky",
        attrs: { "data-stage": "entry" },
      },
      { id: "parse", label: "Parse", width: 132, height: 48 },
      { id: "validate", label: "Validate", width: 132, height: 48, class: "dg-c-amber" },
      { id: "enrich", label: "Enrich", width: 132, height: 48, class: "dg-c-emerald" },
      { id: "index", label: "Index", width: 132, height: 48, class: "dg-c-violet" },
      {
        id: "publish",
        label: "Publish",
        width: 132,
        height: 48,
        class: "dg-c-pink",
        attrs: { "data-stage": "exit" },
      },
    ],
    edges: [
      { id: "e1", from: "ingest", to: "parse", label: "raw", arrow: "forward" },
      { id: "e2", from: "parse", to: "validate", label: "ast", arrow: "forward" },
      { id: "e3", from: "parse", to: "enrich", label: "meta", arrow: "forward" },
      { id: "e4", from: "ingest", to: "publish", label: "fast-path", arrow: "forward" },
      { id: "e5", from: "validate", to: "index", label: "ok", arrow: "forward" },
      { id: "e6", from: "enrich", to: "index", label: "ctx", arrow: "both" },
      { id: "e7", from: "index", to: "publish", label: "commit", arrow: "forward" },
      {
        id: "e8",
        from: "publish",
        to: "ingest",
        label: "retry-loop",
        arrow: "forward",
        class: "dg-e-amber",
      },
      { id: "e9", from: "validate", to: "validate", label: "self", arrow: "forward" },
    ],
    uml,
  };
}

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  let preset = "cyclic";
  let selectable = false;
  /** @type {"LR" | "TB"} */
  let direction = "LR";
  let forceCanvas = false;
  let connectMode = false;
  /** @type {string | null} */
  let connectFrom = null;
  /** @type {string | null} */
  let editNodeId = "ingest";
  let edgeSeq = 100;
  let nodeSeq = 1;
  let focusIdx = 0;
  let lastSelect = "none";
  let lastHit = "move pointer over stage";
  const cardCounts = new Map();
  let state = presetData(preset);
  /** @type {import("../../src/davis/vis/graph.d.ts").VisGraphElement | null} */
  let activeGraph = null;
  let rafQueued = false;

  const hudEl = lmn("div", { class: "hud" });
  const stageEl = lmn("div", { class: "dg-stage" });
  const edgeListEl = lmn("div", { class: "dg-edges" });
  const inspectEl = lmn("pre", { class: "dg-pre" });
  const hitEl = lmn("pre", { class: "dg-pre" });

  const nodeLabelIn = /** @type {HTMLInputElement} */ (
    lmn("input", { type: "text", placeholder: "Node label", "aria-label": "Selected node label" })
  );
  const nodeClassSel = /** @type {HTMLSelectElement} */ (
    lmn(
      "select",
      { "aria-label": "Node CSS preset" },
      NODE_CLS_OPTS.map(([v, label]) => lmn("option", { value: v }, label)),
    )
  );
  const nodeClassIn = /** @type {HTMLInputElement} */ (
    lmn("input", {
      type: "text",
      placeholder: "class (e.g. dg-c-sky)",
      "aria-label": "Selected node CSS classes",
    })
  );
  const nodeAttrsIn = /** @type {HTMLInputElement} */ (
    lmn("input", {
      type: "text",
      placeholder: "data-stage=entry",
      "aria-label": "Selected node data attributes",
    })
  );
  const edgeLabelIn = /** @type {HTMLInputElement} */ (
    lmn("input", {
      type: "text",
      value: "uses",
      placeholder: "Edge label",
      "aria-label": "New edge label",
    })
  );
  const edgeArrowSel = /** @type {HTMLSelectElement} */ (
    lmn("select", { "aria-label": "New edge arrow mode" }, [
      lmn("option", { value: "forward", selected: true }, "→ forward"),
      lmn("option", { value: "reverse" }, "← reverse"),
      lmn("option", { value: "both" }, "↔ bidi"),
      lmn("option", { value: "none" }, "— none"),
    ])
  );
  const edgeClassSel = /** @type {HTMLSelectElement} */ (
    lmn(
      "select",
      { "aria-label": "New edge CSS preset" },
      EDGE_CLS_OPTS.map(([v, label]) => lmn("option", { value: v }, label)),
    )
  );
  const edgeClassIn = /** @type {HTMLInputElement} */ (
    lmn("input", {
      type: "text",
      placeholder: "edge class (e.g. dg-e-amber)",
      "aria-label": "New edge CSS classes",
    })
  );
  const nodeTargetTag = lmn("span", { class: "tag" }, "Node: ingest");
  const connectBtn = /** @type {HTMLButtonElement} */ (
    lmn("button", { type: "button" }, "Connect nodes: OFF")
  );

  nodeClassSel.addEventListener(
    "change",
    () => {
      const base = nodeClassIn.value.split(/\s+/).filter((t) => t && !t.startsWith("dg-c-"));
      if (nodeClassSel.value) base.push(nodeClassSel.value);
      nodeClassIn.value = base.join(" ");
    },
    { signal },
  );
  edgeClassSel.addEventListener(
    "change",
    () => {
      const base = edgeClassIn.value.split(/\s+/).filter((t) => t && !t.startsWith("dg-e-"));
      if (edgeClassSel.value) base.push(edgeClassSel.value);
      edgeClassIn.value = base.join(" ");
    },
    { signal },
  );

  const buildTopo = () =>
    topology(
      { nodes: state.nodes, edges: state.edges },
      { direction, rankGap: preset === "stress" ? 56 : 96, nodeGap: preset === "stress" ? 22 : 52 },
    );

  function syncInspector() {
    const n = state.nodes.find((it) => it.id === editNodeId);
    nodeTargetTag.textContent = n ? `Node: ${n.id}` : "Node: (click one)";
    nodeLabelIn.value = n ? (n.label ?? n.id) : "";
    nodeClassIn.value = n?.class ?? "";
    nodeAttrsIn.value = formatAttrPairs(n?.attrs);
    nodeClassSel.value = (n?.class ?? "").split(/\s+/).find((t) => t.startsWith("dg-c-")) ?? "";
    edgeListEl.replaceChildren(
      ...state.edges.slice(0, 32).map((e) =>
        lmn("div", { class: "dg-edge-row" }, [
          lmn(
            "span",
            { title: `${e.from} ${e.to}` },
            `${e.from} ${ARROW_GLYPH[e.arrow ?? "forward"]} ${e.to}${e.label ? ` (${e.label})` : ""}${e.class ? ` .${e.class}` : ""}`,
          ),
          lmn(
            "button",
            {
              type: "button",
              title: "Cycle arrow direction",
              do: ({ on }) => {
                on(
                  "click",
                  () => {
                    e.arrow =
                      ARROW_CYCLE[
                        (ARROW_CYCLE.indexOf(e.arrow ?? "forward") + 1) % ARROW_CYCLE.length
                      ];
                    refreshGraph(false);
                  },
                  { signal },
                );
              },
            },
            "⇄",
          ),
          lmn(
            "button",
            {
              type: "button",
              title: "Remove edge",
              do: ({ on }) => {
                on(
                  "click",
                  () => {
                    state.edges = state.edges.filter((x) => x.id !== e.id);
                    refreshGraph(false);
                  },
                  { signal },
                );
              },
            },
            "×",
          ),
        ]),
      ),
    );
  }

  function updateHud() {
    rafQueued = false;
    if (!activeGraph || signal.aborted) return;
    const snap = activeGraph.inspect();
    const layout = /** @type {import("../../src/davis/da/topology.d.ts").TopologyLayout} */ (
      activeGraph.data
    );
    const connHint = connectMode
      ? connectFrom
        ? ` | CONNECT target for ${connectFrom}`
        : " | CONNECT pick source"
      : "";
    hudEl.textContent = `[graph] preset=${preset} dir=${layout.direction ?? direction} lod=${snap.lod} scale=${snap.scale} nodes=${snap.nodes} dom=${snap.activeDomNodes} culled=${snap.culled} edges=${snap.edges} | select=${lastSelect}${connHint}`;
    inspectEl.textContent = JSON.stringify(
      { direction: layout.direction, bounds: layout.bounds, inspect: snap },
      null,
      2,
    );
    hitEl.textContent = lastHit;
  }

  function scheduleHud() {
    if (rafQueued || signal.aborted) return;
    rafQueued = true;
    requestAnimationFrame(updateHud);
  }

  /** @param {boolean} shouldFit */
  function refreshGraph(shouldFit) {
    if (!activeGraph) return;
    activeGraph.data = buildTopo();
    if (shouldFit) activeGraph.fit();
    syncInspector();
    scheduleHud();
  }

  function mountGraph() {
    if (activeGraph) {
      activeGraph.dispose();
      activeGraph = null;
    }
    connectFrom = null;
    focusIdx = 0;
    const useUml = preset === "uml";
    const useCards = preset === "cards";
    const g = graph(buildTopo(), {
      ariaLabel: `Interactive ${preset} topology graph`,
      selectable,
      signal,
      lodScale: 0.35,
      maxDomNodes: forceCanvas ? 0 : 300,
      cullMargin: 48,
      minScale: 0.12,
      maxScale: 3,
      ...(useUml
        ? {
            nodeTemplate: () =>
              /** @type {HTMLElement} */ (
                lmn("div", { class: "dg-uml" }, [
                  lmn("div", { class: "dg-uml-head", "data-role": "head" }, [
                    lmn("span", { class: "dg-uml-stereo", "data-role": "stereo" }),
                    lmn("span", { "data-role": "name" }),
                  ]),
                  lmn("div", { class: "dg-uml-sec", "data-role": "fields" }),
                  lmn("div", { class: "dg-uml-sec", "data-role": "methods" }),
                ])
              ),
            patchNode: (el, node) => {
              const spec = state.uml.get(node.id);
              const stereo = el.querySelector('[data-role="stereo"]');
              const name = el.querySelector('[data-role="name"]');
              const fields = el.querySelector('[data-role="fields"]');
              const methods = el.querySelector('[data-role="methods"]');
              if (name) name.textContent = node.label ?? node.id;
              if (stereo) stereo.textContent = spec?.stereo ?? "<<node>>";
              if (fields)
                fields.replaceChildren(...(spec?.fields ?? []).map((f) => lmn("div", null, f)));
              if (methods)
                methods.replaceChildren(...(spec?.methods ?? []).map((m) => lmn("div", null, m)));
            },
          }
        : useCards
          ? {
              nodeTemplate: () =>
                /** @type {HTMLElement} */ (
                  lmn("div", {}, [
                    lmn("span", { class: "dg-card-title", "data-role": "title" }),
                    lmn(
                      "button",
                      {
                        type: "button",
                        class: "dg-card-btn",
                        "data-role": "act",
                        do: ({ on }) => {
                          on(
                            "click",
                            (ev) => {
                              const btnEl = /** @type {HTMLElement | null} */ (ev.currentTarget);
                              const id = btnEl
                                ?.closest("[data-node-id]")
                                ?.getAttribute("data-node-id");
                              if (!id) return;
                              const next = (cardCounts.get(id) ?? 0) + 1;
                              cardCounts.set(id, next);
                              if (btnEl) btnEl.textContent = `+1 (${next})`;
                              lastSelect = `button:${id} -> ${next}`;
                              scheduleHud();
                            },
                            { signal },
                          );
                        },
                      },
                      "+1 (0)",
                    ),
                  ])
                ),
              patchNode: (el, node) => {
                const title = el.querySelector('[data-role="title"]');
                const btn = el.querySelector('[data-role="act"]');
                if (title) title.textContent = node.label ?? node.id;
                if (btn) btn.textContent = `+1 (${cardCounts.get(node.id) ?? 0})`;
              },
            }
          : {}),
    });

    g.addEventListener(
      "vis:select",
      (ev) => {
        const id = /** @type {CustomEvent<{ id?: string }>} */ (ev).detail?.id;
        if (!id) return;
        if (connectMode) {
          if (!connectFrom) {
            connectFrom = id;
            lastSelect = `connect-from:${id}`;
          } else {
            state.edges.push({
              id: `u${edgeSeq++}`,
              from: connectFrom,
              to: id,
              label: edgeLabelIn.value.trim() || undefined,
              arrow: /** @type {EdgeArrow} */ (edgeArrowSel.value),
              class: edgeClassIn.value.trim() || undefined,
            });
            lastSelect = `${connectFrom}->${id}`;
            connectFrom = null;
            refreshGraph(false);
          }
        } else {
          editNodeId = id;
          lastSelect = id;
          syncInspector();
        }
        scheduleHud();
      },
      { signal },
    );

    g.addEventListener(
      "pointermove",
      (ev) => {
        const pe = /** @type {PointerEvent} */ (ev);
        const rect = g.getBoundingClientRect();
        const snap = g.inspect();
        const gx = (pe.clientX - rect.left - snap.tx) / snap.scale;
        const gy = (pe.clientY - rect.top - snap.ty) / snap.scale;
        const hit = /** @type {import("../../src/davis/da/topology.d.ts").TopologyLayout} */ (
          g.data
        ).hitGrid.query(gx, gy);
        lastHit = JSON.stringify(
          {
            world: [Math.round(gx), Math.round(gy)],
            hit: hit ? { id: hit.id, label: hit.label, rank: hit.rank } : null,
          },
          null,
          2,
        );
        scheduleHud();
      },
      { signal },
    );
    for (const evt of ["pointerup", "wheel", "keydown"])
      g.addEventListener(evt, scheduleHud, { signal });

    stageEl.replaceChildren(g);
    activeGraph = g;
    if (preset !== "stress" || forceCanvas) {
      g.fit();
      requestAnimationFrame(() => {
        if (activeGraph === g && !signal.aborted) g.fit();
      });
    }
    syncInspector();
    scheduleHud();
  }

  connectBtn.addEventListener(
    "click",
    () => {
      connectMode = !connectMode;
      connectFrom = null;
      connectBtn.textContent = connectMode ? "Connect nodes: ON" : "Connect nodes: OFF";
      connectBtn.classList.toggle("dg-btn-active", connectMode);
      scheduleHud();
    },
    { signal },
  );

  const topBar = lmn("div", { class: "dg-bar" }, [
    segmented({
      label: "Preset",
      ariaLabel: "Graph preset",
      value: /** @type {"cyclic" | "uml" | "stress" | "cards"} */ ("cyclic"),
      options: [
        { value: "cyclic", label: "Cyclic" },
        { value: "uml", label: "UML" },
        { value: "stress", label: "80-Node" },
        { value: "cards", label: "Cards" },
      ],
      onChange: (val) => {
        preset = val;
        state = presetData(preset);
        editNodeId = state.nodes[0]?.id ?? null;
        mountGraph();
      },
      signal,
    }),
    segmented({
      label: "Dir",
      ariaLabel: "Layout direction",
      value: /** @type {"LR" | "TB"} */ ("LR"),
      options: [
        { value: "LR", label: "LR" },
        { value: "TB", label: "TB" },
      ],
      onChange: (val) => {
        direction = val;
        refreshGraph(preset !== "stress" || forceCanvas);
      },
      signal,
    }),
    lmn(
      "button",
      {
        type: "button",
        do: ({ on }) => {
          on(
            "click",
            (ev) => {
              selectable = !selectable;
              /** @type {HTMLButtonElement} */ (ev.currentTarget).textContent = selectable
                ? "Text Select: On"
                : "Text Select: Off";
              mountGraph();
            },
            { signal },
          );
        },
      },
      "Text Select: Off",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: ({ on }) => {
          on(
            "click",
            (ev) => {
              forceCanvas = !forceCanvas;
              /** @type {HTMLButtonElement} */ (ev.currentTarget).textContent = forceCanvas
                ? "LOD: Forced Canvas"
                : "LOD: Auto";
              mountGraph();
            },
            { signal },
          );
        },
      },
      "LOD: Auto",
    ),
    lmn(
      "button",
      {
        type: "button",
        class: "primary",
        do: ({ on }) => {
          on(
            "click",
            () => {
              activeGraph?.fit();
              scheduleHud();
            },
            { signal },
          );
        },
      },
      "Fit (0/f)",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: ({ on }) => {
          on(
            "click",
            () => {
              if (!activeGraph || activeGraph.data.nodes.length === 0) return;
              activeGraph.focus(
                activeGraph.data.nodes[focusIdx++ % activeGraph.data.nodes.length].id,
              );
              scheduleHud();
            },
            { signal },
          );
        },
      },
      "Cycle focus()",
    ),
    lmn(
      "button",
      {
        type: "button",
        do: ({ on }) => {
          on(
            "click",
            () => {
              const id = `node-${nodeSeq++}`;
              const cls = NODE_CLS_OPTS[1 + ((nodeSeq - 2) % (NODE_CLS_OPTS.length - 1))][0];
              state.nodes.push({
                id,
                label: `Node ${nodeSeq - 1}`,
                width: preset === "uml" ? 190 : 132,
                height: preset === "uml" ? 90 : 48,
                class: preset === "uml" ? `dg-uml uml-custom ${cls}` : cls,
              });
              if (preset === "uml") {
                state.uml.set(id, {
                  stereo: "<<custom>>",
                  fields: ["+ id: string"],
                  methods: ["+ run()"],
                });
              }
              editNodeId = id;
              refreshGraph(true);
            },
            { signal },
          );
        },
      },
      "+ Add node",
    ),
    connectBtn,
  ]);

  const editPanels = lmn("div", { class: "dg-panels" }, [
    lmn("div", { class: "dg-box" }, [
      nodeTargetTag,
      lmn("div", { class: "dg-bar" }, [nodeLabelIn, nodeClassSel]),
      lmn("div", { class: "dg-bar" }, [nodeClassIn, nodeAttrsIn]),
      lmn("div", { class: "dg-bar" }, [
        lmn(
          "button",
          {
            type: "button",
            class: "primary",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  const n = state.nodes.find((it) => it.id === editNodeId);
                  if (!n) return;
                  n.label = nodeLabelIn.value.trim() || n.id;
                  n.class = nodeClassIn.value.trim() || undefined;
                  n.attrs = parseAttrPairs(nodeAttrsIn.value);
                  refreshGraph(false);
                },
                { signal },
              );
            },
          },
          "Apply CSS / attrs",
        ),
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  const n = state.nodes.find((it) => it.id === editNodeId);
                  if (!n) return;
                  n.class = undefined;
                  n.attrs = undefined;
                  refreshGraph(false);
                },
                { signal },
              );
            },
          },
          "Clear",
        ),
      ]),
      lmn("span", { class: "tag" }, "New edge (Connect mode — external CSS)"),
      lmn("div", { class: "dg-bar" }, [edgeLabelIn, edgeArrowSel, edgeClassSel, edgeClassIn]),
    ]),
    lmn("div", { class: "dg-box" }, [
      lmn("span", { class: "tag" }, "Edges (⇄ flip/bidi, × remove)"),
      edgeListEl,
    ]),
  ]);

  const debugPanel = lmn("details", { class: "dg-debug" }, [
    lmn("summary", null, "Layout, inspect() & hitGrid.query() Debug"),
    lmn("div", { class: "dg-panels" }, [
      lmn("div", { class: "dg-box" }, [
        lmn("span", { class: "tag" }, "layout + inspect()"),
        inspectEl,
      ]),
      lmn("div", { class: "dg-box" }, [
        lmn("span", { class: "tag" }, "hitGrid.query(x, y)"),
        hitEl,
      ]),
    ]),
  ]);

  host.append(
    lmn("section", { class: "panel dg-shell" }, [hudEl, topBar, stageEl, editPanels, debugPanel]),
  );

  window.addEventListener(
    "lmnop:theme",
    () => {
      if (activeGraph) {
        activeGraph.data = { ...activeGraph.data };
        scheduleHud();
      }
    },
    { signal },
  );
  signal.addEventListener("abort", () => activeGraph?.dispose(), { once: true });
  mountGraph();
}
