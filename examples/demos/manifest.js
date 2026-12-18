// @ts-check

/**
 * @typedef {{ id: string, label: string, desc: string, css?: string }} DemoTab
 * @typedef {{ id: string, label: string, title: string, sub: string, icon: "lmnop" | "layar" | "davis", tabs: readonly DemoTab[] }} DemoArea
 */

/** @type {readonly DemoArea[]} */
export const AREAS = Object.freeze([
  {
    id: "suite",
    label: "suite",
    title: "lmnop — Full Suite Showcase",
    sub: "Combined stage running lmn + op + lay + ar + da + vis alongside all 13 extensions & v1 schemas.",
    icon: "lmnop",
    tabs: [
      {
        id: "suite-stage",
        label: "Live Stage",
        desc: "6-pane live stage with lanes, workbench & executive views.",
      },
      {
        id: "suite-ext",
        label: "All 13 Extensions & Schemas",
        desc: "Interactive workspace for every extension module and v1 JSON schema.",
      },
    ],
  },
  {
    id: "lmn",
    label: "lmn",
    title: "lmnop / lmn",
    sub: "Zero-VDOM DOM, <template> pooling, ResizeObserver, SSR hydration, 2D gestures & hints.",
    icon: "lmnop",
    tabs: [
      {
        id: "lmn-dom",
        label: "SVG, Templates & CE",
        desc: "Animated SVG filters, keyed LIS lmn.list(), reparent-safe custom elements & announcer.",
      },
      {
        id: "lmn-ssr",
        label: "SSR & Hydration",
        desc: "Zero-DOM SSR rendering, 0-JSON in-place hydration & async ssr.stream().",
      },
      {
        id: "lmn-gesture",
        label: "2D Gestures",
        desc: "Frame-coalesced pan, wheel/pinch zoom & rotation.",
        css: "lmn-gesture.css",
      },
      {
        id: "lmn-runtime",
        label: "Pool, Resize & Hints",
        desc: "lmn/template object pool, singleton ResizeObserver & platform hints.",
      },
    ],
  },
  {
    id: "op",
    label: "op",
    title: "lmnop / op",
    sub: "Keyed concurrency lanes, reactive state, 6ms measure/mutate scheduler & stream health.",
    icon: "lmnop",
    tabs: [
      {
        id: "op-chat",
        label: "Keyed Lanes & Race Desk",
        desc: "Keyed op({ key }) race prevention, live in-flight lane waterfall, computed cart & timeout-guarded settlement.",
      },
      {
        id: "op-runtime",
        label: "Frame Matrix & SLA Watchdog",
        desc: "36-cell 6ms priority frame-slicer (P0-P3 load-shedding + watch hibernation) & 3-feed op/stream SLA monitor.",
      },
    ],
  },
  {
    id: "lay",
    label: "lay",
    title: "layar / lay",
    sub: "Flat-DOM spatial stage: fixed/ratio splits, magnetic docking, pin/zoom/undo & persistence.",
    icon: "layar",
    tabs: [
      {
        id: "lay-stage",
        label: "Spatial Stage",
        desc: "Tiled workbench, signage TV, nested <lay-ar>, kiosk, themes & keymaps.",
        css: "lay-stage.css",
      },
    ],
  },
  {
    id: "ar",
    label: "ar",
    title: "layar / ar",
    sub: "Async lifecycler, ar.limit() pool governor, fault backoff, URL sync & 1D/T/X-junction solver.",
    icon: "layar",
    tabs: [
      {
        id: "ar-pool",
        label: "Pool & Preemption",
        desc: "16-tile async generator pool with ar.limit(), chaos backoff & auto-hibernation.",
      },
      {
        id: "ar-solver",
        label: "T / X-Junction Solver",
        desc: "Zero-shear 1D snap, collapse & coupled T/X-junction seam solver.",
      },
    ],
  },
  {
    id: "da",
    label: "da",
    title: "davis / da",
    sub: "Declarative plan.json DAG, streaming HTTP/WS pipelines, TSDB ring, align, M4 & topology.",
    icon: "davis",
    tabs: [
      {
        id: "da-plan",
        label: "In-Memory DAG",
        desc: "Fixed-point groupBy, left join, rolling window & VisFrame pack.",
      },
      {
        id: "da-stream",
        label: "Streaming HTTP / WS",
        desc: "O(chunk) CSV, Wikimedia SSE & live BTC/USD OHLC candle streams.",
      },
      {
        id: "da-tsdb",
        label: "Ring, M4 & Topology",
        desc: "TSDB ring buffer, k-way align, M4 decimation & cyclic topology HitGrid.",
      },
    ],
  },
  {
    id: "vis",
    label: "vis",
    title: "davis / vis",
    sub: "Rank-inferred <da-vis> gallery, external-CSS Graph/UML Studio, LRU wallboard & primitives.",
    icon: "davis",
    tabs: [
      {
        id: "vis-gallery",
        label: "9-Mode Matrix",
        desc: "All 9 auto-inferred modes (SVG <= 512 pts vs HiDPI Canvas + Mercator tiles).",
      },
      {
        id: "vis-graph",
        label: "Graph & UML Studio",
        desc: "Hybrid SVG/Canvas LOD graph styled 100% via external CSS selectors.",
        css: "vis-graph.css",
      },
      {
        id: "vis-wallboard",
        label: "16-Chart Wallboard",
        desc: "Self-telemetry gauges & 12-interactive-chart LRU governor stress test.",
      },
      {
        id: "vis-primitives",
        label: "Cursor & Primitives",
        desc: "Thumb-safe vis/cursor plus direct part.js, xy.js & store.js verification.",
      },
    ],
  },
]);
