// @ts-check
import { align } from "../../src/davis/da/align.js";
import { decimate } from "../../src/davis/da/decimate.js";
import { ring } from "../../src/davis/da/ring.js";
import { topology } from "../../src/davis/da/topology.js";
import { resolveVisThemeColor } from "../../src/davis/vis/xy.js";
import { lmn } from "../../src/lmn/lmn.js";

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  const r = ring(256, ["t", "val"], { timeUnit: "ms" });
  let t = Date.now();
  for (let i = 0; i < 160; i += 1) {
    t += 100;
    r.push(t, Math.sin(i * 0.2) * 10 + (i % 17 === 0 ? 18 : 0));
  }

  const m4Canvas = /** @type {HTMLCanvasElement} */ (
    lmn("canvas", { class: "m4-canvas", width: 480, height: 130 })
  );
  const tsPre = lmn("pre");

  const renderTs = () => {
    const f = r.toFrame();
    const n = f.shape[1];
    const xs = new Float64Array(n);
    const ys = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      xs[i] = f.data[i];
      ys[i] = (f.origins?.[1] ?? 0) + f.data[n + i];
    }
    const m4 = decimate(xs, ys, 32);
    const g = m4Canvas.getContext("2d");
    if (g && m4.length > 1) {
      const [w, h] = [m4Canvas.width, m4Canvas.height];
      g.clearRect(0, 0, w, h);
      const spanX = Math.max(1, m4.x[m4.length - 1] - m4.x[0]);
      let [minY, maxY] = [Infinity, -Infinity];
      for (let i = 0; i < m4.length; i += 1) {
        if (m4.y[i] < minY) minY = m4.y[i];
        if (m4.y[i] > maxY) maxY = m4.y[i];
      }
      const spanY = Math.max(1, maxY - minY);
      g.strokeStyle = resolveVisThemeColor(m4Canvas, "--vis-accent", "#38bdf8");
      g.lineWidth = 1.8;
      g.beginPath();
      for (let i = 0; i < m4.length; i += 1) {
        const px = 8 + ((m4.x[i] - m4.x[0]) / spanX) * (w - 16);
        const py = h - 10 - ((m4.y[i] - minY) / spanY) * (h - 20);
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.stroke();
    }
    const joined = align(
      [
        { name: "a", t: [1000, 3000], y: [1, 3] },
        { name: "b", t: [2000, 3000], y: [20, 30] },
      ],
      { fill: "prev" },
    );
    tsPre.textContent = JSON.stringify(
      {
        ringPoints: n,
        decimatedM4Points: m4.length,
        alignShape: joined.shape,
        alignCols: joined.cols,
      },
      null,
      2,
    );
  };

  const topo = topology({
    nodes: [
      { id: "ingest", width: 120, height: 36 },
      { id: "ring", width: 120, height: 36 },
      { id: "decimate", width: 120, height: 36 },
      { id: "vis", width: 120, height: 36 },
    ],
    edges: [
      { from: "ingest", to: "ring" },
      { from: "ring", to: "decimate" },
      { from: "decimate", to: "vis" },
      { from: "vis", to: "ingest" },
    ],
  });

  const topoPre = lmn(
    "pre",
    null,
    JSON.stringify(
      {
        bounds: topo.bounds,
        nodes: topo.nodes.map((n) => ({
          id: n.id,
          rank: n.rank,
          x: Math.round(n.x),
          y: Math.round(n.y),
        })),
        backEdges: topo.edges.filter((e) => e.backEdge).map((e) => `${e.from}->${e.to}`),
        hitAtFirstNode: topo.hitGrid.query(topo.nodes[0].x + 10, topo.nodes[0].y + 10)?.id ?? null,
      },
      null,
      2,
    ),
  );

  host.append(
    lmn("div", { class: "grid-2" }, [
      lmn("section", { class: "panel" }, [
        lmn("div", { class: "bar" }, [
          lmn("strong", null, "1. TSDB Ring + K-Way Align + M4 Decimate"),
          lmn(
            "button",
            {
              type: "button",
              class: "primary push-end",
              do: ({ on }) => {
                on(
                  "click",
                  () => {
                    for (let i = 0; i < 20; i += 1) {
                      t += 100;
                      r.push(t, Math.sin(t * 0.002) * 12);
                    }
                    renderTs();
                  },
                  { signal },
                );
              },
            },
            "Push 20 Samples",
          ),
        ]),
        m4Canvas,
        tsPre,
      ]),
      lmn("section", { class: "panel" }, [
        lmn("strong", null, "2. Cyclic-Safe Topology & HitGrid (da/topology)"),
        topoPre,
      ]),
    ]),
  );

  renderTs();
  window.addEventListener("lmnop:theme", renderTs, { signal });
}
