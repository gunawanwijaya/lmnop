// @ts-check
import { isValidCssSize } from "../ar/snapshot.js";

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * @typedef {{ kind: "leaf", id: string } | {
 *   kind: "split",
 *   key: string,
 *   axis: "x" | "y",
 *   initRatio: number,
 *   fixed?: { side: "a" | "b", size: string } | null,
 *   min: number,
 *   primaryId: string,
 *   a: SplitNode,
 *   b: SplitNode,
 * }} SplitNode
 */

/** @param {number} v @param {number} lo @param {number} hi */
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** @param {number} n */
export const fmtNum = (n) => String(Math.round(n * 10000) / 10000);
/** @param {number} n */
export const fmtPct = (n) => `${fmtNum(n)}%`;

/**
 * Parse a positive CSS `px` or `rem` length into pixels, or `null` if invalid.
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseUnitPx(raw) {
  if (!isValidCssSize(raw)) return null;
  const s = /** @type {string} */ (raw).trim();
  const val = Number.parseFloat(s);
  if (s.endsWith("px")) return val;
  const docEl = globalThis.document?.documentElement;
  const rootFs = docEl ? Number.parseFloat(getComputedStyle(docEl).fontSize) : 16;
  return val * (Number.isFinite(rootFs) && rootFs > 0 ? rootFs : 16);
}

/**
 * Find the innermost split node directly owning `paneId` on side `"a"` or `"b"`.
 * @param {SplitNode} node
 * @param {string} paneId
 * @returns {{ node: Extract<SplitNode, { kind: "split" }>, side: "a" | "b" } | null}
 */
export function findOwnerSplit(node, paneId) {
  if (node.kind === "leaf") return null;
  if (node.a.kind === "leaf" && node.a.id === paneId) return { node, side: "a" };
  if (node.b.kind === "leaf" && node.b.id === paneId) return { node, side: "b" };
  return findOwnerSplit(node.a, paneId) ?? findOwnerSplit(node.b, paneId);
}

/**
 * Insert `id` as a split of `anchor` in `dir`; returns `[tree, inserted]`.
 * @param {SplitNode} node
 * @param {string} anchor
 * @param {string} id
 * @param {import("../layar.d.ts").SplitDir} dir
 * @param {number} defRatio
 * @param {number} min
 * @param {string} key
 * @param {{ side: "a" | "b", size: string } | null} [fixed]
 * @returns {[SplitNode, boolean]}
 */
export function insertSplitLeaf(node, anchor, id, dir, defRatio, min, key, fixed = null) {
  if (node.kind === "leaf") {
    if (node.id !== anchor) return [node, false];
    const firstNew = dir === "left" || dir === "up";
    const leaf = /** @type {SplitNode} */ ({ kind: "leaf", id });
    return [
      {
        kind: "split",
        key,
        axis: dir === "left" || dir === "right" ? "x" : "y",
        initRatio: clamp(defRatio, 0.1, 0.9),
        min,
        fixed,
        primaryId: firstNew ? id : anchor,
        a: firstNew ? leaf : node,
        b: firstNew ? node : leaf,
      },
      true,
    ];
  }
  const [nextA, hitA] = insertSplitLeaf(node.a, anchor, id, dir, defRatio, min, key, fixed);
  if (hitA) return [{ ...node, a: nextA }, true];
  const [nextB, hitB] = insertSplitLeaf(node.b, anchor, id, dir, defRatio, min, key, fixed);
  if (hitB) return [{ ...node, b: nextB }, true];
  return [node, false];
}

/**
 * Prune leaves not matching `keep`, collapsing single-child splits.
 * @param {SplitNode} node
 * @param {(id: string) => boolean} keep
 * @returns {SplitNode | null}
 */
export function filterTree(node, keep) {
  if (node.kind === "leaf") return keep(node.id) ? node : null;
  const a = filterTree(node.a, keep);
  const b = filterTree(node.b, keep);
  if (!a || !b) return a ?? b;
  return a === node.a && b === node.b ? node : { ...node, a, b };
}

/** @param {SplitNode} node @param {string} id @returns {boolean} */
export function hasLeaf(node, id) {
  return node.kind === "leaf" ? node.id === id : hasLeaf(node.a, id) || hasLeaf(node.b, id);
}

/**
 * Swap leaf IDs `a` and `b` anywhere in a split tree without remounting DOM nodes.
 * @param {SplitNode} node
 * @param {string} a
 * @param {string} b
 * @returns {SplitNode}
 */
export function swapSplitLeaves(node, a, b) {
  if (node.kind === "leaf") {
    if (node.id === a) return { ...node, id: b };
    if (node.id === b) return { ...node, id: a };
    return node;
  }
  const nextA = swapSplitLeaves(node.a, a, b);
  const nextB = swapSplitLeaves(node.b, a, b);
  return nextA === node.a && nextB === node.b ? node : { ...node, a: nextA, b: nextB };
}

/**
 * Encode a SplitNode into a compact, versioned JSON tuple.
 * @param {SplitNode} node
 * @param {(s: Extract<SplitNode, { kind: "split" }>) => number} readRatio
 * @param {(s: Extract<SplitNode, { kind: "split" }>) => { side: "a" | "b", size: string } | null} readFixed
 * @returns {import("../layar.d.ts").SerializedSplitNode}
 */
export function encodeSplitTree(node, readRatio, readFixed) {
  if (node.kind === "leaf") return node.id;
  const fixed = readFixed(node);
  const weight = fixed
    ? fixed.side === "a"
      ? fixed.size
      : `-${fixed.size}`
    : Math.round(readRatio(node) * 10000) / 10000;
  return [
    node.axis,
    weight,
    encodeSplitTree(node.a, readRatio, readFixed),
    encodeSplitTree(node.b, readRatio, readFixed),
  ];
}

/**
 * Validate and decode a serialized split tuple into a SplitNode.
 * @param {unknown} raw
 * @param {string} viewName
 * @param {import("../layar.d.ts").ViewSpec} viewDef
 * @param {string} path
 * @returns {SplitNode | null}
 */
export function decodeSplitTree(raw, viewName, viewDef, path) {
  if (typeof raw === "string") {
    if (!raw || UNSAFE_KEYS.has(raw) || !(raw in viewDef)) return null;
    return { kind: "leaf", id: raw };
  }
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const [axis, ratio, rawA, rawB] = raw;
  if (axis !== "x" && axis !== "y") return null;
  /** @type {{ side: "a" | "b", size: string } | null} */
  let fixed = null;
  let initRatio = 0.5;
  if (typeof ratio === "number") {
    if (!Number.isFinite(ratio)) return null;
    initRatio = clamp(ratio, 0.1, 0.9);
  } else if (typeof ratio === "string") {
    const trailing = ratio.startsWith("-");
    const rawSize = trailing ? ratio.slice(1) : ratio;
    if (parseUnitPx(rawSize) === null) return null;
    fixed = { side: trailing ? "b" : "a", size: rawSize };
  } else {
    return null;
  }
  const a = decodeSplitTree(rawA, viewName, viewDef, `${path}0`);
  const b = decodeSplitTree(rawB, viewName, viewDef, `${path}1`);
  if (!a || !b) return a ?? b;
  const primaryId = a.kind === "leaf" ? a.id : b.kind === "leaf" ? b.id : viewName;
  const minRaw = a.kind === "leaf" ? viewDef[a.id]?.min : undefined;
  return {
    kind: "split",
    key: `${viewName}:r:${path}`,
    axis,
    initRatio,
    min: typeof minRaw === "number" && minRaw >= 0 ? minRaw : 120,
    fixed,
    primaryId,
    a,
    b,
  };
}

/**
 * Collect all leaf IDs in a split tree.
 * @param {SplitNode} node
 * @param {Set<string>} out
 */
export function collectLeaves(node, out) {
  if (node.kind === "leaf") out.add(node.id);
  else {
    collectLeaves(node.a, out);
    collectLeaves(node.b, out);
  }
}

/**
 * Set every non-pinned split node's ratio in `node` to `ratio`.
 * @param {SplitNode} node
 * @param {Map<string, number>} ratios
 * @param {number} ratio
 * @param {(s: Extract<SplitNode, { kind: "split" }>) => { side: "a" | "b", size: string } | null} readFixed
 */
export function setTreeRatios(node, ratios, ratio, readFixed) {
  if (node.kind === "leaf") return;
  if (!readFixed(node)) ratios.set(node.key, ratio);
  setTreeRatios(node.a, ratios, ratio, readFixed);
  setTreeRatios(node.b, ratios, ratio, readFixed);
}

/**
 * Promote `paneId` across the nearest adjacent perpendicular split in `dir`; returns `[tree, moved]`.
 * @param {SplitNode} node
 * @param {string} paneId
 * @param {import("../layar.d.ts").SplitDir} dir
 * @returns {[SplitNode, boolean]}
 */
export function expandSplitLeaf(node, paneId, dir) {
  if (node.kind === "leaf") return [node, false];
  const [nextA, hitA] = expandSplitLeaf(node.a, paneId, dir);
  if (hitA) return [{ ...node, a: nextA }, true];
  const [nextB, hitB] = expandSplitLeaf(node.b, paneId, dir);
  if (hitB) return [{ ...node, b: nextB }, true];

  const axis = dir === "left" || dir === "right" ? "x" : "y";
  if (node.axis !== axis) return [node, false];
  const fromB = dir === "left" || dir === "up";
  const sub = fromB ? node.b : node.a;
  const other = fromB ? node.a : node.b;
  if (sub.kind !== "split" || sub.axis === axis || !hasLeaf(sub, paneId)) return [node, false];

  const inSubA = hasLeaf(sub.a, paneId);
  const keep = inSubA ? sub.a : sub.b;
  const sibling = inSubA ? sub.b : sub.a;
  const merged = fromB ? { ...node, a: other, b: sibling } : { ...node, a: sibling, b: other };
  return [inSubA ? { ...sub, a: keep, b: merged } : { ...sub, a: merged, b: keep }, true];
}
