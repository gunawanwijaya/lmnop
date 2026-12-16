// @ts-check

/**
 * Cyclic-safe Sugiyama-lite DAG & FSA layout solver with greedy feedback-arc cycle breaking
 * and an O(1) spatial HitGrid for pointer hit-testing.
 * @param {{ readonly nodes: readonly import("./topology.d.ts").TopologyNodeInput[], readonly edges: readonly import("./topology.d.ts").TopologyEdgeInput[] }} input
 * @param {import("./topology.d.ts").TopologyOptions} [opts]
 * @returns {import("./topology.d.ts").TopologyLayout}
 */
export function topology(input, opts = {}) {
  const dir = opts.direction === "TB" ? "TB" : "LR";
  const defW = typeof opts.nodeWidth === "number" && opts.nodeWidth > 0 ? opts.nodeWidth : 160;
  const defH = typeof opts.nodeHeight === "number" && opts.nodeHeight > 0 ? opts.nodeHeight : 56;
  const rankGap = typeof opts.rankGap === "number" && opts.rankGap >= 0 ? opts.rankGap : 64;
  const nodeGap = typeof opts.nodeGap === "number" && opts.nodeGap >= 0 ? opts.nodeGap : 28;

  const rawNodes = input?.nodes ?? [];
  const rawEdges = input?.edges ?? [];

  /** @type {Map<string, { id: string, width: number, height: number }>} */
  const nodeMap = new Map();
  for (let i = 0; i < rawNodes.length; i += 1) {
    const n = rawNodes[i];
    if (!n || typeof n.id !== "string" || nodeMap.has(n.id)) continue;
    nodeMap.set(n.id, {
      id: n.id,
      width: typeof n.width === "number" && n.width > 0 ? n.width : defW,
      height: typeof n.height === "number" && n.height > 0 ? n.height : defH,
    });
  }

  /** @type {Map<string, string[]>} */
  const adj = new Map();
  for (const id of nodeMap.keys()) adj.set(id, []);

  /** @type {Array<{ id: string, from: string, to: string, backEdge: boolean, selfLoop: boolean }>} */
  const edges = [];
  for (let i = 0; i < rawEdges.length; i += 1) {
    const e = rawEdges[i];
    if (!e || !nodeMap.has(e.from) || !nodeMap.has(e.to)) continue;
    const selfLoop = e.from === e.to;
    edges.push({
      id: e.id ?? `${e.from}->${e.to}#${i}`,
      from: e.from,
      to: e.to,
      backEdge: false,
      selfLoop,
    });
    if (!selfLoop) adj.get(e.from)?.push(e.to);
  }

  // 1. Greedy DFS cycle breaking (marks back-edges so cyclic FSAs always terminate)
  /** @type {Map<string, number>} */
  const color = new Map();
  /** @type {Set<string>} */
  const backEdgePairs = new Set();

  /** @param {string} u */
  const dfs = (u) => {
    color.set(u, 1);
    const nexts = adj.get(u) ?? [];
    for (let i = 0; i < nexts.length; i += 1) {
      const v = nexts[i];
      const st = color.get(v) ?? 0;
      if (st === 1) {
        backEdgePairs.add(`${u}\0${v}`);
      } else if (st === 0) {
        dfs(v);
      }
    }
    color.set(u, 2);
  };
  for (const id of nodeMap.keys()) {
    if ((color.get(id) ?? 0) === 0) dfs(id);
  }

  // 2. Acyclic longest-path rank assignment (Kahn topological order)
  /** @type {Map<string, string[]>} */
  const dagAdj = new Map();
  /** @type {Map<string, number>} */
  const indeg = new Map();
  for (const id of nodeMap.keys()) {
    dagAdj.set(id, []);
    indeg.set(id, 0);
  }
  for (let i = 0; i < edges.length; i += 1) {
    const e = edges[i];
    if (e.selfLoop) continue;
    if (backEdgePairs.has(`${e.from}\0${e.to}`)) {
      e.backEdge = true;
      continue;
    }
    dagAdj.get(e.from)?.push(e.to);
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  }

  /** @type {string[]} */
  const queue = [];
  /** @type {Map<string, number>} */
  const rankOf = new Map();
  for (const [id, deg] of indeg.entries()) {
    if (deg === 0) {
      queue.push(id);
      rankOf.set(id, 0);
    }
  }

  let qHead = 0;
  while (qHead < queue.length) {
    const u = queue[qHead++];
    const rU = rankOf.get(u) ?? 0;
    const outs = dagAdj.get(u) ?? [];
    for (let i = 0; i < outs.length; i += 1) {
      const v = outs[i];
      const nextR = Math.max(rankOf.get(v) ?? 0, rU + 1);
      rankOf.set(v, nextR);
      const nextDeg = (indeg.get(v) ?? 1) - 1;
      indeg.set(v, nextDeg);
      if (nextDeg === 0) queue.push(v);
    }
  }
  for (const id of nodeMap.keys()) {
    if (!rankOf.has(id)) rankOf.set(id, 0);
  }

  // 3. Group by rank & assign finite coordinates
  /** @type {Map<number, string[]>} */
  const layers = new Map();
  let maxRank = 0;
  for (const [id, r] of rankOf.entries()) {
    if (r > maxRank) maxRank = r;
    let list = layers.get(r);
    if (!list) {
      list = [];
      layers.set(r, list);
    }
    list.push(id);
  }

  /** @type {import("./topology.d.ts").PositionedNode[]} */
  const positioned = [];
  /** @type {Map<string, import("./topology.d.ts").PositionedNode>} */
  const posMap = new Map();
  let primaryCursor = 0;
  let maxW = 0;
  let maxH = 0;

  for (let r = 0; r <= maxRank; r += 1) {
    const ids = layers.get(r) ?? [];
    let layerDepth = 0;
    let crossCursor = 0;
    for (let o = 0; o < ids.length; o += 1) {
      const meta = /** @type {{ id: string, width: number, height: number }} */ (
        nodeMap.get(ids[o])
      );
      const x = dir === "LR" ? primaryCursor : crossCursor;
      const y = dir === "LR" ? crossCursor : primaryCursor;
      const p = {
        id: meta.id,
        x,
        y,
        width: meta.width,
        height: meta.height,
        rank: r,
        order: o,
      };
      positioned.push(p);
      posMap.set(meta.id, p);
      if (x + meta.width > maxW) maxW = x + meta.width;
      if (y + meta.height > maxH) maxH = y + meta.height;
      crossCursor += (dir === "LR" ? meta.height : meta.width) + nodeGap;
      layerDepth = Math.max(layerDepth, dir === "LR" ? meta.width : meta.height);
    }
    primaryCursor += layerDepth + rankGap;
  }

  // 4. Route edge polylines
  /** @type {import("./topology.d.ts").RoutedEdge[]} */
  const routedEdges = edges.map((e) => {
    const a = /** @type {import("./topology.d.ts").PositionedNode} */ (posMap.get(e.from));
    const b = /** @type {import("./topology.d.ts").PositionedNode} */ (posMap.get(e.to));
    if (e.selfLoop) {
      const sx = a.x + a.width * 0.5;
      const sy = a.y;
      return {
        ...e,
        points: [
          [sx - 12, sy],
          [sx, sy - 24],
          [sx + 12, sy],
        ],
      };
    }
    const start =
      dir === "LR"
        ? /** @type {const} */ ([a.x + a.width, a.y + a.height * 0.5])
        : /** @type {const} */ ([a.x + a.width * 0.5, a.y + a.height]);
    const end =
      dir === "LR"
        ? /** @type {const} */ ([b.x, b.y + b.height * 0.5])
        : /** @type {const} */ ([b.x + b.width * 0.5, b.y]);
    const midX = (start[0] + end[0]) * 0.5;
    const midY = (start[1] + end[1]) * 0.5;
    return {
      ...e,
      points: e.backEdge
        ? [start, [midX, Math.min(start[1], end[1]) - 28], end]
        : [start, [midX, midY], end],
    };
  });

  // 5. Build spatial HitGrid (O(1) cell lookup)
  const cellSize = Math.max(64, Math.round(Math.max(defW, defH)));
  /** @type {Map<string, import("./topology.d.ts").PositionedNode[]>} */
  const cells = new Map();
  for (let i = 0; i < positioned.length; i += 1) {
    const n = positioned[i];
    const x0 = Math.floor(n.x / cellSize);
    const x1 = Math.floor((n.x + n.width) / cellSize);
    const y0 = Math.floor(n.y / cellSize);
    const y1 = Math.floor((n.y + n.height) / cellSize);
    for (let cx = x0; cx <= x1; cx += 1) {
      for (let cy = y0; cy <= y1; cy += 1) {
        const key = `${cx},${cy}`;
        let bucket = cells.get(key);
        if (!bucket) {
          bucket = [];
          cells.set(key, bucket);
        }
        bucket.push(n);
      }
    }
  }

  /** @type {import("./topology.d.ts").HitGrid} */
  const hitGrid = {
    query(x, y) {
      const bucket = cells.get(`${Math.floor(x / cellSize)},${Math.floor(y / cellSize)}`);
      if (!bucket) return null;
      for (let i = bucket.length - 1; i >= 0; i -= 1) {
        const n = bucket[i];
        if (x >= n.x && x <= n.x + n.width && y >= n.y && y <= n.y + n.height) return n;
      }
      return null;
    },
  };

  return {
    nodes: positioned,
    edges: routedEdges,
    bounds: { width: maxW, height: maxH },
    hitGrid,
  };
}
