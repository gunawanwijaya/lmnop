// @ts-check
import { float } from "../../lmn/hints.js";

/**
 * Create a synchronized time-domain cursor bus (EventTarget + .x + mobile thumb-scrub clearance).
 * @param {string} [name]
 * @param {import("./cursor.d.ts").CursorOptions} [opts]
 * @returns {import("./cursor.d.ts").VisCursor}
 */
export function cursor(name = "default", opts = {}) {
  const offsetPx = typeof opts.offsetPx === "number" ? opts.offsetPx : 12;
  const touchOffsetPx = typeof opts.touchOffsetPx === "number" ? opts.touchOffsetPx : 52;
  const touchHeadroomPx = typeof opts.touchHeadroomPx === "number" ? opts.touchHeadroomPx : 64;

  const target = new EventTarget();
  /** @type {import("./cursor.d.ts").CursorSample} */
  let current = { x: null };
  /** @type {Set<(s: import("./cursor.d.ts").CursorSample) => void>} */
  const subs = new Set();

  /** @param {import("./cursor.d.ts").CursorSample} sample */
  const emit = (sample) => {
    current = sample;
    for (const fn of subs) fn(sample);
    target.dispatchEvent(new CustomEvent("change", { detail: sample }));
  };

  /** @param {{ readonly x: number, readonly y: number, readonly width: number, readonly height: number, readonly bounds: { readonly width: number, readonly height: number }, readonly pointerType?: string }} input */
  const place = (input) =>
    float({
      x: input.x,
      y: input.y,
      width: input.width,
      height: input.height,
      bounds: input.bounds,
      pointerType: input.pointerType ?? current.pointerType ?? "mouse",
      offsetPx,
      touchOffsetPx,
      touchHeadroomPx,
    });

  return /** @type {import("./cursor.d.ts").VisCursor} */ (
    Object.defineProperties(target, {
      name: { value: name, enumerable: true },
      x: {
        get: () => current.x,
        set: (val) => {
          current = { ...current, x: typeof val === "number" && Number.isFinite(val) ? val : null };
        },
        enumerable: true,
      },
      current: { get: () => current, enumerable: true },
      move: { value: (/** @type {import("./cursor.d.ts").CursorSample} */ sample) => emit(sample) },
      clear: { value: (/** @type {string | undefined} */ sourceId) => emit({ x: null, sourceId }) },
      subscribe: {
        value: (
          /** @type {(s: import("./cursor.d.ts").CursorSample) => void} */ fn,
          /** @type {{ readonly signal?: AbortSignal }} */ subOpts = {},
        ) => {
          if (subOpts.signal?.aborted) return () => {};
          subs.add(fn);
          const stop = () => {
            subs.delete(fn);
          };
          subOpts.signal?.addEventListener("abort", stop, { once: true });
          return stop;
        },
      },
      place: { value: place },
      render: {
        value: (
          /** @type {HTMLElement | null} */ crosshairEl,
          /** @type {HTMLElement | null} */ tooltipEl,
          /** @type {{ readonly xPx: number | null, readonly yPx?: number, readonly tooltipWidth?: number, readonly tooltipHeight?: number, readonly bounds?: { readonly width: number, readonly height: number }, readonly pointerType?: string }} */ pos,
        ) => {
          if (pos.xPx === null || !Number.isFinite(pos.xPx)) {
            if (crosshairEl) crosshairEl.hidden = true;
            if (tooltipEl) tooltipEl.hidden = true;
            return null;
          }
          if (crosshairEl) {
            crosshairEl.hidden = false;
            crosshairEl.style.transform = `translate3d(${Math.round(pos.xPx)}px, 0, 0)`;
          }
          if (!tooltipEl || !pos.bounds) return null;
          const placed = place({
            x: pos.xPx,
            y: pos.yPx ?? 0,
            width: pos.tooltipWidth ?? 96,
            height: pos.tooltipHeight ?? 28,
            bounds: pos.bounds,
            pointerType: pos.pointerType,
          });
          tooltipEl.hidden = false;
          tooltipEl.style.transform = `translate3d(${Math.round(placed.x)}px, ${Math.round(placed.y)}px, 0)`;
          return placed;
        },
      },
    })
  );
}
