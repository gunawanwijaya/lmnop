// @ts-check

import { isElement } from "./_shared.js";

/** @type {WeakMap<Element, Array<{ key: unknown, el: Element, item: any }>>} */
const listRegistry = new WeakMap();

/** @param {Int32Array} arr @returns {Int32Array} */
function computeLis(arr) {
  const n = arr.length;
  const p = new Int32Array(n);
  /** @type {number[]} */
  const tails = [];
  for (let i = 0; i < n; i += 1) {
    const v = arr[i];
    if (v < 0) continue;
    if (tails.length === 0 || arr[tails[tails.length - 1]] < v) {
      p[i] = tails.length > 0 ? tails[tails.length - 1] : -1;
      tails.push(i);
      continue;
    }
    let lo = 0;
    let hi = tails.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (arr[tails[mid]] < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) p[i] = tails[lo - 1];
    tails[lo] = i;
  }
  let u = tails.length;
  const res = new Int32Array(u);
  let cur = u > 0 ? tails[u - 1] : -1;
  while (u > 0) {
    u -= 1;
    res[u] = cur;
    cur = p[cur];
  }
  return res;
}

/**
 * Zero-VDOM keyed list reconciler (head/tail prefix-suffix + 2-node swap + LIS minimal `insertBefore` moves).
 * @template TItem
 * @template {Element} [TParent=Element]
 * @template {Element} [TRow=Element]
 * @param {TParent} parent
 * @param {readonly TItem[]} items
 * @param {(item: TItem, index: number) => unknown} keyFn
 * @param {(item: TItem, index: number) => TRow} createFn
 * @param {(el: TRow, item: TItem, index: number) => void} [updateFn]
 * @returns {TParent}
 */
export function reconcileList(parent, items, keyFn, createFn, updateFn) {
  if (!isElement(parent)) {
    throw new TypeError("lmn.list(parent, ...): parent must be a DOM Element");
  }
  const doc = parent.ownerDocument || document;
  const nextLen = items.length;
  const prev = listRegistry.get(parent);

  if (nextLen === 0) {
    if (!prev || prev.length > 0 || parent.firstChild !== null) parent.textContent = "";
    listRegistry.set(parent, []);
    return parent;
  }

  const nextKeys = new Array(nextLen);
  const seenKeys = new Set();
  for (let i = 0; i < nextLen; i += 1) {
    const k = keyFn(items[i], i);
    if (seenKeys.has(k)) {
      throw new Error(`lmn.list: duplicate key "${String(k)}" at index ${i}`);
    }
    seenKeys.add(k);
    nextKeys[i] = k;
  }

  if (!prev || prev.length === 0) {
    if (parent.firstChild !== null) parent.textContent = "";
    /** @type {Array<{ key: unknown, el: Element, item: any }>} */
    const fresh = new Array(nextLen);
    const frag = doc.createDocumentFragment();
    for (let i = 0; i < nextLen; i += 1) {
      const item = items[i];
      const key = nextKeys[i];
      const el = createFn(item, i);
      fresh[i] = { key, el, item };
      frag.appendChild(el);
    }
    parent.appendChild(frag);
    listRegistry.set(parent, fresh);
    return parent;
  }

  const prevLen = prev.length;
  /** @type {Array<{ key: unknown, el: Element, item: any }>} */
  const next = new Array(nextLen);

  let oldStart = 0;
  let newStart = 0;
  let oldEnd = prevLen - 1;
  let newEnd = nextLen - 1;

  while (oldStart <= oldEnd && newStart <= newEnd) {
    const item = items[newStart];
    const key = nextKeys[newStart];
    const oldRec = prev[oldStart];
    if (!Object.is(oldRec.key, key)) break;
    if (updateFn && !Object.is(oldRec.item, item)) {
      updateFn(/** @type {TRow} */ (oldRec.el), item, newStart);
    }
    next[newStart] = { key, el: oldRec.el, item };
    oldStart += 1;
    newStart += 1;
  }

  while (oldStart <= oldEnd && newStart <= newEnd) {
    const item = items[newEnd];
    const key = nextKeys[newEnd];
    const oldRec = prev[oldEnd];
    if (!Object.is(oldRec.key, key)) break;
    if (updateFn && !Object.is(oldRec.item, item)) {
      updateFn(/** @type {TRow} */ (oldRec.el), item, newEnd);
    }
    next[newEnd] = { key, el: oldRec.el, item };
    oldEnd -= 1;
    newEnd -= 1;
  }

  if (oldStart > oldEnd) {
    if (newStart <= newEnd) {
      const anchor = newEnd + 1 < nextLen ? next[newEnd + 1].el : null;
      const frag = doc.createDocumentFragment();
      for (let i = newStart; i <= newEnd; i += 1) {
        const item = items[i];
        const key = nextKeys[i];
        const el = createFn(item, i);
        next[i] = { key, el, item };
        frag.appendChild(el);
      }
      parent.insertBefore(frag, anchor);
    }
    listRegistry.set(parent, next);
    return parent;
  }

  if (newStart > newEnd) {
    for (let i = oldStart; i <= oldEnd; i += 1) prev[i].el.remove();
    listRegistry.set(parent, next);
    return parent;
  }

  if (
    oldEnd - oldStart === newEnd - newStart &&
    Object.is(prev[oldStart].key, nextKeys[newEnd]) &&
    Object.is(prev[oldEnd].key, nextKeys[newStart])
  ) {
    const aRec = prev[oldStart];
    const bRec = prev[oldEnd];
    const bNext = bRec.el.nextSibling;
    parent.insertBefore(bRec.el, aRec.el);
    parent.insertBefore(aRec.el, bNext);
    const itemStart = items[newStart];
    const itemEnd = items[newEnd];
    if (updateFn) {
      if (!Object.is(bRec.item, itemStart))
        updateFn(/** @type {TRow} */ (bRec.el), itemStart, newStart);
      if (!Object.is(aRec.item, itemEnd)) updateFn(/** @type {TRow} */ (aRec.el), itemEnd, newEnd);
    }
    next[newStart] = { key: bRec.key, el: bRec.el, item: itemStart };
    next[newEnd] = { key: aRec.key, el: aRec.el, item: itemEnd };
    oldStart += 1;
    newStart += 1;
    oldEnd -= 1;
    newEnd -= 1;
    while (oldStart <= oldEnd) {
      const it = items[newStart];
      const ky = nextKeys[newStart];
      const rc = prev[oldStart];
      if (!Object.is(rc.key, ky)) break;
      if (updateFn && !Object.is(rc.item, it)) updateFn(/** @type {TRow} */ (rc.el), it, newStart);
      next[newStart] = { key: ky, el: rc.el, item: it };
      oldStart += 1;
      newStart += 1;
    }
    if (oldStart > oldEnd && newStart > newEnd) {
      listRegistry.set(parent, next);
      return parent;
    }
  }

  /** @type {Map<unknown, number>} */
  const oldKeyToIdx = new Map();
  for (let i = oldStart; i <= oldEnd; i += 1) oldKeyToIdx.set(prev[i].key, i);

  const midLen = newEnd - newStart + 1;
  const sources = new Int32Array(midLen);
  sources.fill(-1);
  let moved = false;
  let maxOldIdxSeen = -1;
  let reusedCount = 0;

  for (let i = 0; i < midLen; i += 1) {
    const newIdx = newStart + i;
    const item = items[newIdx];
    const key = nextKeys[newIdx];
    const oldIdx = oldKeyToIdx.get(key);
    if (oldIdx !== undefined) {
      oldKeyToIdx.delete(key);
      sources[i] = oldIdx;
      reusedCount += 1;
      if (oldIdx < maxOldIdxSeen) moved = true;
      else maxOldIdxSeen = oldIdx;
      const oldRec = prev[oldIdx];
      if (updateFn && !Object.is(oldRec.item, item)) {
        updateFn(/** @type {TRow} */ (oldRec.el), item, newIdx);
      }
      next[newIdx] = { key, el: oldRec.el, item };
    } else {
      const el = createFn(item, newIdx);
      next[newIdx] = { key, el, item };
    }
  }

  if (reusedCount === 0 && oldStart === 0 && oldEnd === prevLen - 1) {
    const frag = doc.createDocumentFragment();
    for (let i = 0; i < nextLen; i += 1) frag.appendChild(next[i].el);
    parent.replaceChildren(frag);
    listRegistry.set(parent, next);
    return parent;
  }

  for (const unusedIdx of oldKeyToIdx.values()) prev[unusedIdx].el.remove();

  const seq = moved ? computeLis(sources) : null;
  let seqPtr = seq ? seq.length - 1 : -1;

  for (let i = midLen - 1; i >= 0; i -= 1) {
    const newIdx = newStart + i;
    const anchor = newIdx + 1 < nextLen ? next[newIdx + 1].el : null;
    if (sources[i] === -1) {
      parent.insertBefore(next[newIdx].el, anchor);
    } else if (moved) {
      if (seqPtr >= 0 && seq && i === seq[seqPtr]) seqPtr -= 1;
      else parent.insertBefore(next[newIdx].el, anchor);
    }
  }

  listRegistry.set(parent, next);
  return parent;
}
