// @ts-check
import { gesture } from "../../src/lmn/gesture.js";
import { lmn } from "../../src/lmn/lmn.js";
import { op } from "../../src/op/op.js";
import { frame } from "../../src/op/scheduler.js";

/**
 * @typedef {{
 *   id?: string | number,
 *   title: string,
 *   subtitle?: string,
 *   badge?: string,
 *   bg?: string,
 *   image?: string,
 *   content?: Element | string,
 * }} CarouselSlide
 *
 * @typedef {{
 *   index?: number,
 *   interval?: number | false,
 *   loop?: boolean,
 *   tapZones?: boolean,
 *   signal?: AbortSignal,
 *   onChange?: (index: number, slide: CarouselSlide) => void,
 * }} CarouselOptions
 *
 * @typedef {HTMLElement & {
 *   next: () => number,
 *   prev: () => number,
 *   go: (index: number) => number,
 *   play: () => void,
 *   pause: () => void,
 *   setSlides: (slides: readonly CarouselSlide[]) => void,
 *   readonly index: number,
 *   readonly playing: boolean,
 *   dispose: () => void,
 *   [Symbol.dispose]: () => void,
 * }} CarouselElement
 */

let styleInjected = false;
function ensureCarouselStyles() {
  if (styleInjected || typeof document === "undefined") return;
  styleInjected = true;
  const css = `
.lmn-carousel {
  position: relative;
  overflow: hidden;
  border-radius: var(--lmn-carousel-radius, 10px);
  border: 1px solid var(--border, #24324d);
  background: var(--code-bg, #090e1a);
  color: var(--ink, #e2e8f0);
  user-select: none;
  touch-action: pan-y;
  outline: none;
  min-height: var(--lmn-carousel-h, 210px);
  display: flex;
  flex-direction: column;
}
.lmn-carousel:focus-visible {
  outline: 2px solid var(--accent, #38bdf8);
}
.lmn-carousel-track {
  flex: 1;
  display: flex;
  width: 100%;
  min-height: inherit;
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}
.lmn-carousel[data-dragging="true"] .lmn-carousel-track {
  transition: none;
}
.lmn-carousel-slide {
  color: #f8fafc;
  flex: 0 0 100%;
  width: 100%;
  position: relative;
  padding: 1.1rem 1.2rem 2.35rem;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 0.3rem;
  background-size: cover;
  background-position: center;
}
.lmn-carousel-badge {
  align-self: flex-start;
  padding: 0.14rem 0.5rem;
  border-radius: 999px;
  font: 600 10.5px ui-monospace, monospace;
  background: rgb(15 23 42 / 0.68);
  color: #38bdf8;
  border: 1px solid rgb(56 189 248 / 0.45);
}
.lmn-carousel-title {
  margin: 0;
  font-size: 1.05rem;
  font-weight: 700;
  text-shadow: 0 1px 8px rgb(0 0 0 / 0.45);
}
.lmn-carousel-sub {
  margin: 0;
  font-size: 0.82rem;
  color: rgb(248 250 252 / 0.88);
}
.lmn-carousel-hud {
  position: absolute;
  top: 0.65rem;
  right: 0.65rem;
  z-index: 4;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}
.lmn-carousel-count {
  padding: 0.15rem 0.48rem;
  border-radius: 999px;
  background: rgb(15 23 42 / 0.68);
  color: #e2e8f0;
  font: 600 11px ui-monospace, monospace;
}
.lmn-carousel-ring-btn {
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 999px;
  border: 0;
  background: rgb(15 23 42 / 0.68);
  color: #e2e8f0;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.lmn-carousel-ring-svg {
  width: 24px;
  height: 24px;
  transform: rotate(-90deg);
}
.lmn-carousel-scrubber {
  position: absolute;
  left: 0.75rem;
  right: 0.75rem;
  bottom: 0.55rem;
  height: 18px;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  touch-action: none;
}
.lmn-carousel-seg {
  flex: 1;
  height: 3px;
  border-radius: 999px;
  background: rgb(255 255 255 / 0.28);
  overflow: hidden;
  transition: height 120ms ease, background-color 120ms ease;
}
.lmn-carousel-scrubber:hover .lmn-carousel-seg,
.lmn-carousel[data-scrubbing="true"] .lmn-carousel-seg {
  height: 5px;
}
.lmn-carousel-seg-fill {
  height: 100%;
  width: 0%;
  background: var(--accent, #38bdf8);
}
`;
  const styleEl = document.createElement("style");
  styleEl.dataset.lmnCarousel = "1";
  styleEl.textContent = css;
  document.head?.append(styleEl);
}

const RING_R = 9.5;
const RING_C = 2 * Math.PI * RING_R;

/**
 * Create a zero-VDOM interactive carousel with edge-tap navigation, 1-finger swipe,
 * Instagram-style segmented post scrubber, and SVG circular countdown ring.
 * @param {readonly CarouselSlide[]} initialSlides
 * @param {CarouselOptions} [options]
 * @returns {CarouselElement}
 */
export function carousel(initialSlides, options = {}) {
  ensureCarouselStyles();
  const ctrl = new AbortController();
  if (options.signal) {
    if (options.signal.aborted) ctrl.abort();
    else {
      options.signal.addEventListener("abort", () => dispose(), {
        once: true,
        signal: ctrl.signal,
      });
    }
  }

  const loop = options.loop !== false;
  const tapZones = options.tapZones !== false;
  const intervalMs =
    options.interval === false ? 0 : Math.max(400, Number(options.interval ?? 3600));

  const st = op.state(
    {
      slides: [...initialSlides],
      idx: Math.max(0, Math.min(Math.max(0, initialSlides.length - 1), options.index ?? 0)),
      playing: intervalMs > 0,
      held: false,
      progress: 0,
      dragPx: 0,
    },
    { signal: ctrl.signal },
  );

  const track = /** @type {HTMLElement} */ (lmn("div", { class: "lmn-carousel-track" }));
  const countBadge = /** @type {HTMLElement} */ (lmn("span", { class: "lmn-carousel-count" }));
  const ringCircle = /** @type {SVGCircleElement} */ (
    lmn("circle", {
      cx: 12,
      cy: 12,
      r: RING_R,
      fill: "none",
      stroke: "var(--accent, #38bdf8)",
      "stroke-width": 2.2,
      "stroke-linecap": "round",
      "stroke-dasharray": RING_C.toFixed(2),
      "stroke-dashoffset": RING_C.toFixed(2),
    })
  );
  const ringBtn = /** @type {HTMLButtonElement} */ (
    lmn(
      "button",
      {
        type: "button",
        class: "lmn-carousel-ring-btn",
        "aria-label": "Toggle autoplay countdown",
        hidden: intervalMs <= 0,
        do: ({ on }) =>
          on(
            "click",
            (ev) => {
              ev.stopPropagation();
              st.playing = !st.playing;
              if (st.playing) scheduleTick();
            },
            { signal: ctrl.signal },
          ),
      },
      [
        lmn("svg", { class: "lmn-carousel-ring-svg", viewBox: "0 0 24 24" }, [
          lmn("circle", {
            cx: 12,
            cy: 12,
            r: RING_R,
            fill: "none",
            stroke: "rgb(255 255 255 / 0.22)",
            "stroke-width": 2.2,
          }),
          ringCircle,
        ]),
      ],
    )
  );

  const scrubber = /** @type {HTMLElement} */ (
    lmn("div", {
      class: "lmn-carousel-scrubber",
      role: "slider",
      "aria-label": "Scrub slides",
      "aria-valuemin": "1",
    })
  );

  const root = /** @type {CarouselElement} */ (
    /** @type {unknown} */ (
      lmn(
        "section",
        {
          class: "lmn-carousel",
          tabindex: "0",
          "aria-roledescription": "carousel",
        },
        [track, lmn("div", { class: "lmn-carousel-hud" }, [countBadge, ringBtn]), scrubber],
      )
    )
  );

  /** @type {HTMLElement[]} */
  let segFills = [];

  const rebuildDom = () => {
    const list = st.slides;
    track.replaceChildren(
      ...list.map((s, i) => {
        const bgStyle = s.image
          ? `background-image:linear-gradient(180deg,rgb(9 14 26 / 0.15),rgb(9 14 26 / 0.82)),url("${s.image}");`
          : `background:${s.bg ?? `linear-gradient(135deg, hsl(${(i * 68 + 200) % 360} 72% 24%), hsl(${(i * 68 + 245) % 360} 68% 14%))`};`;
        /** @type {Array<Element | string>} */
        const kids = [];
        if (s.badge) kids.push(lmn("span", { class: "lmn-carousel-badge" }, s.badge));
        kids.push(lmn("h4", { class: "lmn-carousel-title" }, s.title));
        if (s.subtitle) kids.push(lmn("p", { class: "lmn-carousel-sub" }, s.subtitle));
        if (s.content) kids.push(s.content);
        return lmn(
          "article",
          {
            class: "lmn-carousel-slide",
            "data-slide": String(i),
            style: bgStyle,
          },
          kids,
        );
      }),
    );

    segFills = [];
    scrubber.replaceChildren(
      ...list.map((_, i) => {
        const fill = /** @type {HTMLElement} */ (lmn("div", { class: "lmn-carousel-seg-fill" }));
        segFills.push(fill);
        return lmn("div", { class: "lmn-carousel-seg", "data-seg": String(i) }, [fill]);
      }),
    );
    scrubber.setAttribute("aria-valuemax", String(Math.max(1, list.length)));
  };

  /** @param {number} targetIdx */
  const go = (targetIdx) => {
    const total = st.slides.length;
    if (total === 0) return 0;
    const nextIdx = loop
      ? ((targetIdx % total) + total) % total
      : Math.max(0, Math.min(total - 1, targetIdx));
    const changed = nextIdx !== st.idx;
    st.idx = nextIdx;
    st.progress = 0;
    st.dragPx = 0;
    if (changed) options.onChange?.(nextIdx, st.slides[nextIdx]);
    if (st.playing) scheduleTick();
    return nextIdx;
  };

  const next = () => go(st.idx + 1);
  const prev = () => go(st.idx - 1);

  const scrubAtClientX = (/** @type {number} */ clientX) => {
    const total = st.slides.length;
    if (total <= 1) return;
    const rect = scrubber.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const ratio = Math.max(0, Math.min(0.9999, (clientX - rect.left) / width));
    go(Math.floor(ratio * total));
  };

  scrubber.addEventListener(
    "pointerdown",
    (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      st.held = true;
      root.dataset.scrubbing = "true";
      scrubAtClientX(ev.clientX);
      const onMove = (/** @type {PointerEvent} */ mv) => scrubAtClientX(mv.clientX);
      const onUp = () => {
        st.held = false;
        delete root.dataset.scrubbing;
        globalThis.removeEventListener?.("pointermove", onMove);
        globalThis.removeEventListener?.("pointerup", onUp);
        if (st.playing) scheduleTick();
      };
      globalThis.addEventListener?.("pointermove", onMove, { signal: ctrl.signal });
      globalThis.addEventListener?.("pointerup", onUp, { once: true, signal: ctrl.signal });
    },
    { signal: ctrl.signal },
  );

  let downTime = 0;
  let movedPx = 0;

  root.addEventListener(
    "pointerdown",
    (ev) => {
      if (ev.button !== 0) return;
      downTime = performance.now();
      movedPx = 0;
      st.held = true;
    },
    { signal: ctrl.signal },
  );

  const releaseHold = (/** @type {PointerEvent} */ ev) => {
    if (!st.held) return;
    st.held = false;
    delete root.dataset.dragging;
    const width = Math.max(1, root.clientWidth || 320);
    if (Math.abs(st.dragPx) > width * 0.16) {
      go(st.dragPx < 0 ? st.idx + 1 : st.idx - 1);
    } else {
      st.dragPx = 0;
      if (
        tapZones &&
        movedPx < 8 &&
        performance.now() - downTime < 350 &&
        !(
          ev.target instanceof Element && ev.target.closest("button,a,input,.lmn-carousel-scrubber")
        )
      ) {
        const rect = root.getBoundingClientRect();
        const rel = rect.width > 0 ? (ev.clientX - rect.left) / rect.width : 0.5;
        if (rel <= 0.28) prev();
        else if (rel >= 0.72) next();
      }
    }
    if (st.playing) scheduleTick();
  };

  root.addEventListener("pointerup", releaseHold, { signal: ctrl.signal });
  root.addEventListener(
    "pointercancel",
    () => {
      st.held = false;
      st.dragPx = 0;
      delete root.dataset.dragging;
    },
    { signal: ctrl.signal },
  );

  gesture(
    root,
    {
      onPan({ dx }) {
        movedPx += Math.abs(dx);
        root.dataset.dragging = "true";
        st.dragPx += dx;
      },
    },
    { deadzone: 4, signal: ctrl.signal },
  );

  root.addEventListener(
    "keydown",
    (ev) => {
      if (ev.key === "ArrowRight") {
        ev.preventDefault();
        next();
      } else if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        prev();
      } else if (ev.key === " ") {
        ev.preventDefault();
        st.playing = !st.playing;
        if (st.playing) scheduleTick();
      }
    },
    { signal: ctrl.signal },
  );

  let lastNow = 0;
  /** @type {(() => void) | null} */
  let cancelRaf = null;

  const scheduleTick = () => {
    if (cancelRaf || ctrl.signal.aborted || intervalMs <= 0 || !st.playing || st.held) return;
    lastNow = performance.now();
    cancelRaf = frame(
      () => {
        cancelRaf = null;
        if (ctrl.signal.aborted || !st.playing || st.held || st.slides.length <= 1) return;
        const now = performance.now();
        const dt = Math.min(120, Math.max(0, now - lastNow));
        lastNow = now;
        const nextProg = st.progress + dt / intervalMs;
        if (nextProg >= 1) {
          if (!loop && st.idx >= st.slides.length - 1) {
            st.progress = 1;
            st.playing = false;
            return;
          }
          next();
        } else {
          st.progress = nextProg;
          scheduleTick();
        }
      },
      { priority: "low", signal: ctrl.signal },
    );
  };

  rebuildDom();

  op.bind(
    () => {
      const total = st.slides.length;
      const idx = st.idx;
      const pct = -idx * 100;
      track.style.transform =
        st.dragPx !== 0
          ? `translate3d(calc(${pct}% + ${Math.round(st.dragPx)}px), 0, 0)`
          : `translate3d(${pct}%, 0, 0)`;
      countBadge.textContent = total > 0 ? `${idx + 1}/${total}` : "0/0";
      scrubber.setAttribute("aria-valuenow", String(idx + 1));

      const dashOff = RING_C * (1 - Math.max(0, Math.min(1, st.progress)));
      ringCircle.setAttribute("stroke-dashoffset", dashOff.toFixed(2));
      ringBtn.dataset.playing = String(st.playing);

      for (let i = 0; i < segFills.length; i += 1) {
        const w = i < idx ? 100 : i === idx ? Math.round(st.progress * 100) : 0;
        segFills[i].style.width = `${w}%`;
      }
    },
    { signal: ctrl.signal },
  );

  const dispose = () => {
    cancelRaf?.();
    cancelRaf = null;
    if (!ctrl.signal.aborted) ctrl.abort();
  };

  /** @type {CarouselElement & { _teardown?: () => void }} */ (root)._teardown = dispose;

  Object.defineProperties(root, {
    next: { value: next },
    prev: { value: prev },
    go: { value: go },
    play: {
      value: () => {
        if (intervalMs <= 0) return;
        st.playing = true;
        scheduleTick();
      },
    },
    pause: {
      value: () => {
        st.playing = false;
        cancelRaf?.();
        cancelRaf = null;
      },
    },
    setSlides: {
      value: (/** @type {readonly CarouselSlide[]} */ nextSlides) => {
        st.slides = [...nextSlides];
        st.idx = Math.min(st.idx, Math.max(0, st.slides.length - 1));
        st.progress = 0;
        rebuildDom();
      },
    },
    index: { get: () => st.idx },
    playing: { get: () => st.playing },
    dispose: { value: dispose },
    [Symbol.dispose]: { value: dispose },
  });

  if (st.playing) scheduleTick();
  return root;
}

/**
 * Drop-in `layar` `PaneMount` adapter wrapping `carousel()`.
 * Automatically pauses the circular countdown ring when the pane hibernates off-screen.
 * @param {CarouselOptions & { slides?: readonly CarouselSlide[] }} [opts]
 * @returns {import("../../src/layar/layar.d.ts").PaneMount<{ slides?: readonly CarouselSlide[] }>}
 */
export function carouselPane(opts = {}) {
  return (ctx) => {
    const initial = ctx.state?.slides ?? opts.slides ?? [];
    const el = carousel(initial, { ...opts, signal: ctx.signal });
    el.style.height = "100%";
    el.style.border = "0";
    el.style.borderRadius = "0";
    ctx.bind(
      () => ctx.state?.slides,
      (slides) => {
        if (Array.isArray(slides)) el.setSlides(slides);
      },
    );
    ctx.bind(
      () => ctx.visible,
      (vis) => {
        if (vis) el.play();
        else el.pause();
      },
    );
    return el;
  };
}

export default carousel;
