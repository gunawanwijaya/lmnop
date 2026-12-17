// @ts-check

/**
 * Create a native Error tagged with a canonical LmnopErrorCode.
 * @param {"E_ARITY" | "E_SCHEMA" | "E_BOUNDS" | "E_VIEW" | "E_BLUEPRINT"} code
 * @param {string} msg
 * @returns {import("./lmnop.d.ts").LmnopError}
 */
export function fail(code, msg) {
  return /** @type {import("./lmnop.d.ts").LmnopError} */ (Object.assign(new Error(msg), { code }));
}

/**
 * True for plain objects (`{}` or `Object.create(null)`), rejecting primitives,
 * arrays, dates/maps, and realm nodes so they never masquerade as a map.
 * @param {unknown} val
 * @param {(v: unknown) => boolean} isRealmNode
 * @returns {val is Record<string, unknown>}
 */
export function isPlainMap(val, isRealmNode) {
  if (!val || typeof val !== "object" || isRealmNode(val) || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === null || proto === Object.prototype;
}

/**
 * Walk a node tree once to record child-index paths for all descendant `[data-lmn]` elements.
 * @param {any} root
 * @param {(node: any) => boolean} isEl
 * @param {(el: any, name: string) => string | null} readAttr
 * @param {boolean} rootIsSingleEl
 * @returns {Array<{ key: string, path: number[] }>}
 */
export function collectTargetPaths(root, isEl, readAttr, rootIsSingleEl) {
  /** @type {Array<{ key: string, path: number[] }>} */
  const targets = [];
  /** @param {any} cur @param {number[]} path @param {boolean} isRoot */
  const walk = (cur, path, isRoot) => {
    if (!isRoot && isEl(cur)) {
      const key = readAttr(cur, "data-lmn");
      if (key !== null) targets.push({ key, path });
    }
    const kids = cur.childNodes;
    if (!kids) return;
    for (let i = 0; i < kids.length; i += 1) {
      const k = kids[i];
      if (isEl(k)) walk(k, [...path, i], false);
    }
  };
  walk(root, [], rootIsSingleEl);
  return targets;
}

/**
 * Follow a precomputed integer `childNodes` path from `root` in O(depth).
 * @param {any} root
 * @param {readonly number[]} path
 * @returns {any}
 */
export function hopChildPath(root, path) {
  let cur = root;
  for (let i = 0; i < path.length; i += 1) {
    cur = cur.childNodes[path[i]];
  }
  return cur;
}

export const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
