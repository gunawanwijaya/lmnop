// @ts-check
import { clampNum } from "./_shared.js";

const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);
const UNIT_RE = /^(\d+(?:\.\d+)?)(px|rem)$/;

/** @param {unknown} raw @returns {boolean} */
export function isValidCssSize(raw) {
  if (typeof raw !== "string") return false;
  const m = UNIT_RE.exec(raw.trim());
  if (!m) return false;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0;
}

/**
 * Encode a split tree into a compact, JSON-safe tuple.
 * @param {import("./snapshot.d.ts").SplitTreeNode} node
 * @returns {import("../layar.d.ts").SerializedSplitNode}
 */
export function encodeSplitTree(node) {
  if (node.kind === "leaf") return node.id;
  const weight = node.fixed
    ? node.fixed.side === "a"
      ? node.fixed.size
      : `-${node.fixed.size}`
    : Math.round(clampNum(node.ratio, 0.1, 0.9) * 10000) / 10000;
  return [node.axis, weight, encodeSplitTree(node.a), encodeSplitTree(node.b)];
}

/**
 * Validate and decode a serialized split tuple against an optional allowed-pane set.
 * @param {unknown} raw
 * @param {ReadonlySet<string> | null} [allowedIds]
 * @returns {import("./snapshot.d.ts").SplitTreeNode | null}
 */
export function decodeSplitTree(raw, allowedIds = null) {
  if (typeof raw === "string") {
    if (!raw || UNSAFE.has(raw)) return null;
    if (allowedIds && !allowedIds.has(raw)) return null;
    return { kind: "leaf", id: raw };
  }
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const [axis, weight, rawA, rawB] = raw;
  if (axis !== "x" && axis !== "y") return null;

  /** @type {{ side: "a" | "b", size: string } | null} */
  let fixed = null;
  let ratio = 0.5;
  if (typeof weight === "number") {
    if (!Number.isFinite(weight)) return null;
    ratio = clampNum(weight, 0.1, 0.9);
  } else if (typeof weight === "string") {
    const trailing = weight.startsWith("-");
    const size = trailing ? weight.slice(1) : weight;
    if (!isValidCssSize(size)) return null;
    fixed = { side: trailing ? "b" : "a", size };
  } else {
    return null;
  }

  const a = decodeSplitTree(rawA, allowedIds);
  const b = decodeSplitTree(rawB, allowedIds);
  if (!a || !b) return a ?? b;
  return { kind: "split", axis, ratio, fixed, a, b };
}

/**
 * Create a versioned, JSON-safe v1 layout snapshot.
 * @param {string} view
 * @param {Record<string, import("../layar.d.ts").SerializedSplitNode>} [trees]
 * @param {{ free?: import("../layar.d.ts").LayoutSnapshot["free"], minimized?: string[], zoomed?: string | null }} [extra]
 * @returns {import("../layar.d.ts").LayoutSnapshot}
 */
export function serializeSnapshot(view, trees = {}, extra = {}) {
  /** @type {Record<string, import("../layar.d.ts").SerializedSplitNode>} */
  const safeTrees = {};
  for (const [k, v] of Object.entries(trees)) {
    if (!UNSAFE.has(k)) safeTrees[k] = v;
  }
  return {
    v: 1,
    view,
    trees: safeTrees,
    ...(extra.free && Object.keys(extra.free).length > 0 ? { free: extra.free } : {}),
    ...(extra.minimized && extra.minimized.length > 0 ? { minimized: [...extra.minimized] } : {}),
    ...(extra.zoomed ? { zoomed: extra.zoomed } : {}),
  };
}

/**
 * Validate and sanitize an untrusted layout snapshot payload.
 * @param {unknown} raw
 * @returns {import("../layar.d.ts").LayoutSnapshot | null}
 */
export function hydrateSnapshot(raw) {
  if (!raw || typeof raw !== "object") return null;
  const obj = /** @type {Record<string, unknown>} */ (raw);
  if (obj.v !== 1 || !obj.trees || typeof obj.trees !== "object" || Array.isArray(obj.trees)) {
    return null;
  }
  /** @type {Record<string, import("../layar.d.ts").SerializedSplitNode>} */
  const trees = {};
  for (const [k, v] of Object.entries(/** @type {Record<string, unknown>} */ (obj.trees))) {
    if (UNSAFE.has(k)) continue;
    const decoded = decodeSplitTree(v);
    if (decoded) trees[k] = encodeSplitTree(decoded);
  }
  const view = typeof obj.view === "string" && !UNSAFE.has(obj.view) ? obj.view : "";
  const minimized = Array.isArray(obj.minimized)
    ? obj.minimized.filter((id) => typeof id === "string" && !UNSAFE.has(id))
    : undefined;
  const zoomed = typeof obj.zoomed === "string" && !UNSAFE.has(obj.zoomed) ? obj.zoomed : undefined;
  return serializeSnapshot(view, trees, { minimized, zoomed });
}

/**
 * Return true if `raw` is a valid v1 layout snapshot.
 * @param {unknown} raw
 * @returns {boolean}
 */
export function validateSnapshot(raw) {
  return hydrateSnapshot(raw) !== null;
}
