// @ts-check

/** @typedef {{ onResize: (box: import("./resize.d.ts").ResizeBox) => void, stop: () => void }} ResizeRec */

/** @type {Map<Element, ResizeRec>} */
const watched = new Map();
/** @type {ResizeObserver | null} */
let sharedRo = null;

/** @param {ResizeObserverEntry} entry @returns {import("./resize.d.ts").ResizeBox} */
function readBox(entry) {
  const cb = entry.contentBoxSize?.[0];
  const width = cb ? cb.inlineSize : entry.contentRect.width;
  const height = cb ? cb.blockSize : entry.contentRect.height;
  const dpb = entry.devicePixelContentBoxSize?.[0];
  const dpr = globalThis.devicePixelRatio || 1;
  const dprWidth = dpb ? dpb.inlineSize : Math.round(width * dpr);
  const dprHeight = dpb ? dpb.blockSize : Math.round(height * dpr);
  return { width, height, dprWidth, dprHeight };
}

function ensureRo() {
  if (!sharedRo && typeof ResizeObserver === "function") {
    sharedRo = new ResizeObserver((entries) => {
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        const rec = watched.get(entry.target);
        if (rec) rec.onResize(readBox(entry));
      }
    });
  }
  return sharedRo;
}

/**
 * Observe an element via a shared singleton ResizeObserver (contentBox + devicePixelContentBox).
 * @param {Element} el
 * @param {(box: import("./resize.d.ts").ResizeBox) => void} onResize
 * @param {import("./resize.d.ts").ResizeOptions} [opts]
 * @returns {() => void}
 */
export function resize(el, onResize, opts = {}) {
  if (!el || typeof el !== "object" || el.nodeType !== 1 || typeof onResize !== "function") {
    throw new TypeError("resize(el, onResize): expected DOM Element and callback");
  }
  if (opts.signal?.aborted) return () => {};
  const prev = watched.get(el);
  if (prev) prev.stop();

  const ro = ensureRo();
  /** @type {ResizeRec} */
  const rec = {
    onResize,
    stop: () => {
      watched.delete(el);
      sharedRo?.unobserve(el);
      opts.signal?.removeEventListener("abort", rec.stop);
      if (watched.size === 0 && sharedRo) {
        sharedRo.disconnect();
        sharedRo = null;
      }
    },
  };

  watched.set(el, rec);
  ro?.observe(el);
  opts.signal?.addEventListener("abort", rec.stop, { once: true });
  return rec.stop;
}
