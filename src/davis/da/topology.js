// @ts-check

/**
 * Cyclic-safe Sugiyama-lite DAG & FSA layout solver with dummy-node lane routing,
 * barycenter crossing reduction, distributed fan-out/fan-in ports, and an O(1) spatial HitGrid.
 * @param {{ readonly nodes: readonly import("./topology.d.ts").TopologyNodeInput[], readonly edges: readonly import("./topology.d.ts").TopologyEdgeInput[] }} input
 * @param {import("./topology.d.ts").TopologyOptions} [opts]
 * @returns {import("./topology.d.ts").TopologyLayout}
 */
export function topology(input, opts = {}) {
  if (opts.direction !== undefined && opts.direction !== "LR" && opts.direction !== "TB") {
    throw new TypeError(
      `topology({ direction }): expected "LR" or "TB", got "${String(opts.direction)}"`,
    );
  }
  const dir = opts.direction === "TB" ? "TB" : "LR";
  const defW = typeof opts.nodeWidth === "number" && opts.nodeWidth > 0 ? opts.nodeWidth : 160;
  const defH = typeof opts.nodeHeight === "number" && opts.nodeHeight > 0 ? opts.nodeHeight : 56;
  const rankGap = typeof opts.rankGap === "number" && opts.rankGap >= 0 ? opts.rankGap : 64;
  const nodeGap = typeof opts.nodeGap === "number" && opts.nodeGap >= 0 ? opts.nodeGap : 28;

  const rawNodes = input?.nodes ?? [];
  const rawEdges = input?.edges ?? [];

  /** @type {Map<string, { id: string, width: number, height: number, label?: string, class?: string, attrs?: Readonly<Record<string, string | number | boolean | null>>, dummy?: boolean }>} */
  const nodeMap = new Map();
  for (let i = 0; i < rawNodes.length; i += 1) {
    const n = rawNodes[i];
    if (!n || typeof n.id !== "string" || nodeMap.has(n.id)) continue;
    nodeMap.set(n.id, {
      id: n.id,
      width: typeof n.width === "number" && n.width > 0 ? n.width : defW,
      height: typeof n.height === "number" && n.height > 0 ? n.height : defH,
      ...(typeof n.label === "string" ? { label: n.label } : {}),
      ...(typeof n.class === "string" ? { class: n.class } : {}),
      ...(n.attrs ? { attrs: n.attrs } : {}),
    });
  }

  /** @type {Map<string, string[]>} */
  const adj = new Map();
  for (const id of nodeMap.keys()) adj.set(id, []);

  /** @type {Array<{ id: string, from: string, to: string, backEdge: boolean, selfLoop: boolean, label?: string, arrow?: import("./topology.d.ts").EdgeArrow, class?: string, attrs?: Readonly<Record<string, string | number | boolean | null>> }>} */
  const edges = [];
  /** @type {Set<string>} */
  const selfLoopNodes = new Set();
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
      ...(typeof e.label === "string" ? { label: e.label } : {}),
      ...(e.arrow ? { arrow: e.arrow } : {}),
      ...(typeof e.class === "string" ? { class: e.class } : {}),
      ...(e.attrs ? { attrs: e.attrs } : {}),
    });
    if (selfLoop) {
      selfLoopNodes.add(e.from);
    } else {
      const list = /** @type {string[]} */ (adj.get(e.from));
      list.push(e.to);
    }
  }

  // 1. Greedy DFS cycle breaking (marks back-edges so cyclic FSAs always terminate)
  /** @type {Map<string, number>} */
  const color = new Map();
  /** @type {Set<string>} */
  const backEdgePairs = new Set();

  /** @param {string} u */
  const dfs = (u) => {
    color.set(u, 1);
    const nexts = /** @type {string[]} */ (adj.get(u));
    for (let i = 0; i < nexts.length; i += 1) {
      const v = nexts[i];
      const st = color.get(v) ?? 0;
      if (st === 1) backEdgePairs.add(`${u}\0${v}`);
      else if (st === 0) dfs(v);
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
    /** @type {string[]} */ (dagAdj.get(e.from)).push(e.to);
    indeg.set(e.to, /** @type {number} */ (indeg.get(e.to)) + 1);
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
    const rU = /** @type {number} */ (rankOf.get(u));
    const outs = /** @type {string[]} */ (dagAdj.get(u));
    for (let i = 0; i < outs.length; i += 1) {
      const v = outs[i];
      const nextR = Math.max(rankOf.get(v) ?? 0, rU + 1);
      rankOf.set(v, nextR);
      const nextDeg = /** @type {number} */ (indeg.get(v)) - 1;
      indeg.set(v, nextDeg);
      if (nextDeg === 0) queue.push(v);
    }
  }
  for (const id of nodeMap.keys()) {
    if (!rankOf.has(id)) rankOf.set(id, 0);
  }

  // 3. Insert virtual dummy nodes for multi-rank forward edges so paths route around pills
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

  /** @type {Map<string, string[]>} */
  const layerPrev = new Map();
  /** @type {Map<string, string[]>} */
  const layerNext = new Map();
  /** @param {string} u @param {string} v */
  const linkLayer = (u, v) => {
    let nxt = layerNext.get(u);
    if (!nxt) {
      nxt = [];
      layerNext.set(u, nxt);
    }
    nxt.push(v);
    let prv = layerPrev.get(v);
    if (!prv) {
      prv = [];
      layerPrev.set(v, prv);
    }
    prv.push(u);
  };

  /** @type {Map<number, string[]>} */
  const edgeDummies = new Map();
  let dummySeq = 0;
  for (let i = 0; i < edges.length; i += 1) {
    const e = edges[i];
    if (e.selfLoop || e.backEdge) continue;
    const rA = /** @type {number} */ (rankOf.get(e.from));
    const rB = /** @type {number} */ (rankOf.get(e.to));
    if (rB - rA <= 1) {
      linkLayer(e.from, e.to);
      continue;
    }
    /** @type {string[]} */
    const chain = [];
    let prevId = e.from;
    for (let r = rA + 1; r < rB; r += 1) {
      const dId = `\0d${dummySeq++}`;
      nodeMap.set(dId, { id: dId, width: 0, height: 0, dummy: true });
      rankOf.set(dId, r);
      /** @type {string[]} */ (layers.get(r)).push(dId);
      linkLayer(prevId, dId);
      chain.push(dId);
      prevId = dId;
    }
    linkLayer(prevId, e.to);
    edgeDummies.set(i, chain);
  }

  // 4. Two-pass barycenter crossing reduction (forward + backward sweep)
  /** @param {number} r @param {Map<string, string[]>} neighborMap */
  const sortLayerByBarycenter = (r, neighborMap) => {
    const ids = layers.get(r);
    if (!ids || ids.length <= 1) return;
    const refIds = layers.get(neighborMap === layerPrev ? r - 1 : r + 1) ?? [];
    /** @type {Map<string, number>} */
    const refOrder = new Map();
    for (let i = 0; i < refIds.length; i += 1) refOrder.set(refIds[i], i);
    /** @type {Map<string, number>} */
    const score = new Map();
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      const nbrs = neighborMap.get(id);
      if (!nbrs || nbrs.length === 0) {
        score.set(id, i);
        continue;
      }
      let sum = 0;
      let count = 0;
      for (let j = 0; j < nbrs.length; j += 1) {
        const pos = refOrder.get(nbrs[j]);
        if (pos !== undefined) {
          sum += pos;
          count += 1;
        }
      }
      score.set(id, count > 0 ? sum / count : i);
    }
    ids.sort((a, b) => (score.get(a) ?? 0) - (score.get(b) ?? 0));
  };
  for (let r = 1; r <= maxRank; r += 1) sortLayerByBarycenter(r, layerPrev);
  for (let r = maxRank - 1; r >= 0; r -= 1) sortLayerByBarycenter(r, layerNext);

  // 5. Assign finite coordinates (real nodes + dummy lane waypoints)
  /** @type {import("./topology.d.ts").PositionedNode[]} */
  const positioned = [];
  /** @type {Map<string, import("./topology.d.ts").PositionedNode>} */
  const posMap = new Map();
  /** @type {Map<string, readonly [number, number]>} */
  const dummyPos = new Map();
  let primaryCursor = 0;

  for (let r = 0; r <= maxRank; r += 1) {
    const ids = layers.get(r) ?? [];
    let layerDepth = 0;
    for (let o = 0; o < ids.length; o += 1) {
      const meta = nodeMap.get(ids[o]);
      if (meta && !meta.dummy) {
        layerDepth = Math.max(layerDepth, dir === "LR" ? meta.width : meta.height);
      }
    }
    let crossCursor = 0;
    let realOrder = 0;
    for (let o = 0; o < ids.length; o += 1) {
      const meta =
        /** @type {{ id: string, width: number, height: number, label?: string, class?: string, attrs?: Readonly<Record<string, string | number | boolean | null>>, dummy?: boolean }} */ (
          nodeMap.get(ids[o])
        );
      if (meta.dummy) {
        const wx = dir === "LR" ? primaryCursor + layerDepth * 0.5 : crossCursor;
        const wy = dir === "LR" ? crossCursor : primaryCursor + layerDepth * 0.5;
        dummyPos.set(meta.id, [wx, wy]);
        crossCursor += Math.max(12, Math.round(nodeGap * 0.5));
        continue;
      }
      const loopPad = selfLoopNodes.has(meta.id) ? 32 : 0;
      if (dir === "LR") crossCursor += loopPad;
      const x = dir === "LR" ? primaryCursor : crossCursor;
      const y = dir === "LR" ? crossCursor : primaryCursor;
      const p = {
        id: meta.id,
        x,
        y,
        width: meta.width,
        height: meta.height,
        rank: r,
        order: realOrder++,
        ...(meta.label !== undefined ? { label: meta.label } : {}),
        ...(meta.class !== undefined ? { class: meta.class } : {}),
        ...(meta.attrs !== undefined ? { attrs: meta.attrs } : {}),
      };
      positioned.push(p);
      posMap.set(meta.id, p);
      crossCursor +=
        (dir === "LR" ? meta.height : meta.width) + nodeGap + (dir === "TB" ? loopPad : 0);
    }
    primaryCursor += layerDepth + rankGap;
  }

  // 6. Distribute fan-out & fan-in ports along node borders so arrowheads never stack
  /** @type {Map<string, number[]>} */
  const outByNode = new Map();
  /** @type {Map<string, number[]>} */
  const inByNode = new Map();
  for (let i = 0; i < edges.length; i += 1) {
    const e = edges[i];
    if (e.selfLoop || e.backEdge) continue;
    let ol = outByNode.get(e.from);
    if (!ol) {
      ol = [];
      outByNode.set(e.from, ol);
    }
    ol.push(i);
    let il = inByNode.get(e.to);
    if (!il) {
      il = [];
      inByNode.set(e.to, il);
    }
    il.push(i);
  }

  /** @param {number} edgeIdx @param {boolean} isOut */
  const crossTargetOf = (edgeIdx, isOut) => {
    const chain = edgeDummies.get(edgeIdx);
    if (chain && chain.length > 0) {
      const pt = dummyPos.get(isOut ? chain[0] : chain[chain.length - 1]);
      if (pt) return dir === "LR" ? pt[1] : pt[0];
    }
    const e = edges[edgeIdx];
    const peer = /** @type {import("./topology.d.ts").PositionedNode} */ (
      posMap.get(isOut ? e.to : e.from)
    );
    return dir === "LR" ? peer.y + peer.height * 0.5 : peer.x + peer.width * 0.5;
  };

  /** @type {Map<number, number>} */
  const outOffset = new Map();
  /** @type {Map<number, number>} */
  const inOffset = new Map();
  /** @param {Map<string, number[]>} groups @param {Map<number, number>} offsets @param {boolean} isOut */
  const assignPorts = (groups, offsets, isOut) => {
    for (const [nodeId, list] of groups.entries()) {
      if (list.length <= 1) {
        offsets.set(list[0], 0);
        continue;
      }
      list.sort((a, b) => crossTargetOf(a, isOut) - crossTargetOf(b, isOut));
      const n = /** @type {import("./topology.d.ts").PositionedNode} */ (posMap.get(nodeId));
      const side = dir === "LR" ? n.height : n.width;
      const span = Math.min(side * 0.6, (list.length - 1) * 8);
      for (let k = 0; k < list.length; k += 1) {
        offsets.set(list[k], -span * 0.5 + (span * k) / (list.length - 1));
      }
    }
  };
  assignPorts(outByNode, outOffset, true);
  assignPorts(inByNode, inOffset, false);

  // 7. Route edge polylines through distributed ports & dummy waypoints
  let backLane = 0;
  /** @type {import("./topology.d.ts").RoutedEdge[]} */
  const routedEdges = edges.map((e, i) => {
    const a = /** @type {import("./topology.d.ts").PositionedNode} */ (posMap.get(e.from));
    const b = /** @type {import("./topology.d.ts").PositionedNode} */ (posMap.get(e.to));
    if (e.selfLoop) {
      if (dir === "LR") {
        const sx = a.x + a.width * 0.5;
        const sy = a.y;
        return {
          ...e,
          points: [
            [sx - 12, sy],
            [sx - 12, sy - 28],
            [sx + 12, sy - 28],
            [sx + 12, sy],
          ],
        };
      }
      const rx = a.x + a.width;
      const sy = a.y + a.height * 0.5;
      return {
        ...e,
        points: [
          [rx, sy - 10],
          [rx + 28, sy - 10],
          [rx + 28, sy + 10],
          [rx, sy + 10],
        ],
      };
    }
    const oOff = outOffset.get(i) ?? 0;
    const iOff = inOffset.get(i) ?? 0;
    const start =
      dir === "LR"
        ? /** @type {const} */ ([a.x + a.width, a.y + a.height * 0.5 + oOff])
        : /** @type {const} */ ([a.x + a.width * 0.5 + oOff, a.y + a.height]);
    const end =
      dir === "LR"
        ? /** @type {const} */ ([b.x, b.y + b.height * 0.5 + iOff])
        : /** @type {const} */ ([b.x + b.width * 0.5 + iOff, b.y]);

    if (e.backEdge) {
      const lane = backLane++;
      if (dir === "LR") {
        const arcY = -64 - lane * 22;
        return {
          ...e,
          points: [
            start,
            [start[0] + 24, start[1]],
            [start[0] + 24, arcY],
            [end[0] - 24, arcY],
            [end[0] - 24, end[1]],
            end,
          ],
        };
      }
      const arcX = -44 - lane * 22;
      return {
        ...e,
        points: [
          start,
          [start[0], start[1] + 24],
          [arcX, start[1] + 24],
          [arcX, end[1] - 24],
          [end[0], end[1] - 24],
          end,
        ],
      };
    }

    const chain = edgeDummies.get(i);
    if (chain && chain.length > 0) {
      /** @type {Array<readonly [number, number]>} */
      const pts = [start];
      for (let k = 0; k < chain.length; k += 1) {
        const dp = dummyPos.get(chain[k]);
        if (dp) pts.push(dp);
      }
      pts.push(end);
      return { ...e, points: pts };
    }
    const midX = (start[0] + end[0]) * 0.5;
    const midY = (start[1] + end[1]) * 0.5;
    return { ...e, points: [start, [midX, midY], end] };
  });

  // 8. Normalize bounds over all nodes & routed edge control points so loops never clip
  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;
  /** @param {number} px @param {number} py */
  const includePt = (px, py) => {
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  };
  for (let i = 0; i < positioned.length; i += 1) {
    const n = positioned[i];
    includePt(n.x, n.y);
    includePt(n.x + n.width, n.y + n.height);
  }
  for (let i = 0; i < routedEdges.length; i += 1) {
    const pts = routedEdges[i].points;
    for (let k = 0; k < pts.length; k += 1) includePt(pts[k][0], pts[k][1]);
  }
  const shiftX = -minX;
  const shiftY = -minY;
  if (shiftX > 0 || shiftY > 0) {
    for (let i = 0; i < positioned.length; i += 1) {
      const n = positioned[i];
      positioned[i] = { ...n, x: n.x + shiftX, y: n.y + shiftY };
    }
    for (let i = 0; i < routedEdges.length; i += 1) {
      const e = routedEdges[i];
      routedEdges[i] = {
        ...e,
        points: e.points.map(([px, py]) => /** @type {const} */ ([px + shiftX, py + shiftY])),
      };
    }
  }

  // 9. Build spatial HitGrid (O(1) cell lookup)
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
    bounds: { width: maxX + shiftX, height: maxY + shiftY },
    hitGrid,
    direction: dir,
  };
}
