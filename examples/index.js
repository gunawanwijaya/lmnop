// @ts-check
import { lmn } from "../src/dom.js";

/**
 * Composable `do` helper for `lmn(target, { do: on("click", fn, { signal }) })`
 * or multi-event maps `on({ input: fnA, blur: fnB }, { signal })`.
 * @template {Element} [T=HTMLElement]
 * @param {string | Record<string, (ev: any) => void>} typeOrMap
 * @param {((ev: any) => void) | AddEventListenerOptions} [handlerOrOpts]
 * @param {AddEventListenerOptions} [opts]
 * @returns {(el: T) => void}
 */
export function on(typeOrMap, handlerOrOpts, opts) {
  return (el) => {
    if (typeof typeOrMap === "string") {
      if (typeof handlerOrOpts === "function") {
        el.addEventListener(typeOrMap, handlerOrOpts, opts);
      }
      return;
    }
    const mapOpts = typeof handlerOrOpts === "object" ? handlerOrOpts : undefined;
    for (const [ev, fn] of Object.entries(typeOrMap)) {
      el.addEventListener(ev, fn, mapOpts);
    }
  };
}

/**
 * Compose multiple `do(el, targets)` callbacks on a single `lmn()` call.
 * @template {Element} [T=HTMLElement]
 * @param {Array<(el: T, targets: import("../src/dom.d.ts").LmnTargets<T>) => unknown>} fns
 * @returns {(el: T, targets: import("../src/dom.d.ts").LmnTargets<T>) => void}
 */
export function compose(...fns) {
  return (el, targets) => {
    for (let i = 0; i < fns.length; i += 1) fns[i](el, targets);
  };
}

/** @type {ReadonlyArray<{ file: string, slug: string, label: string, title: string, sub: string }>} */
const PAGES = [
  {
    file: "index.html",
    slug: "index",
    label: "suite",
    title: "lmnop — Full Suite Showcase",
    sub: "Live combined stage running lmn + op + ssr + hints + loop + gesture + lay + ar + da + vis together.",
  },
  {
    file: "lmnop-lmn.html",
    slug: "lmnop-lmn",
    label: "lmnop-lmn",
    title: "lmnop / lmn",
    sub: "Zero-VDOM DOM, <template> slots, in-place TextNode updates & standalone SMIL SVG.",
  },
  {
    file: "lmnop-op.html",
    slug: "lmnop-op",
    label: "lmnop-op",
    title: "lmnop / op",
    sub: "Keyed concurrency lanes, AbortSignal preemption, reactive state & streaming chat.",
  },
  {
    file: "lmnop-ssr.html",
    slug: "lmnop-ssr",
    label: "lmnop-ssr",
    title: "lmnop / ssr",
    sub: "Zero-DOM HTML serialization with XSS escaping and 0-JSON [data-lmn] client hydration.",
  },
  {
    file: "lmnop-gesture.html",
    slug: "lmnop-gesture",
    label: "lmnop-gesture",
    title: "lmnop / gesture",
    sub: "Frame-coalesced 2D pan, pinch-zoom/rotate, wheel, keyboard & local item capture.",
  },
  {
    file: "lmnop-loop.html",
    slug: "lmnop-loop",
    label: "lmnop-loop",
    title: "lmnop / loop + hints",
    sub: "Frame-budget scheduler, adaptive pressure 0..3, watch() visibility & hints.features() probes.",
  },
  {
    file: "layar-lay.html",
    slug: "layar-lay",
    label: "layar-lay",
    title: "layar / lay",
    sub: "Flat-DOM spatial stage: fixed/ratio splits, magnetic docking, pin/zoom/undo, persistence & nested stages.",
  },
  {
    file: "layar-ar.html",
    slug: "layar-ar",
    label: "layar-ar",
    title: "layar / ar",
    sub: "Async lifecycler, ar.limit() pool governor, scanline preemption, fault backoff & two-way URL sync.",
  },
  {
    file: "davis-da.html",
    slug: "davis-da",
    label: "davis-da",
    title: "davis / da",
    sub: "Declarative plan.json DAG normalization over in-memory JSON and remote ReadableStreams.",
  },
  {
    file: "davis-vis.html",
    slug: "davis-vis",
    label: "davis-vis",
    title: "davis / vis",
    sub: "Rank-inferred 9-mode <da-vis> gallery, 12-chart LRU governor & OTel self-telemetry.",
  },
];

const ICONS = {
  light:
    '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>',
  system:
    '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8m-4-4v4"/></svg>',
  dark: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
};

const rawFile = location.pathname.split("/").pop() || "index.html";
const current = PAGES.find((p) => p.file === rawFile) ?? PAGES[0];
const suiteKey = current.slug.startsWith("layar-")
  ? "layar"
  : current.slug.startsWith("davis-")
    ? "davis"
    : "lmnop";
const iconFile = `../assets/${suiteKey}-icon.svg`;
/** @type {string | null} */
let rawIconSvg = null;

/**
 * Morph the static tab favicon SVG colors when the user overrides Light / Dark theme in-page.
 * @param {string} mode
 */
const syncFaviconTheme = async (mode) => {
  const link = /** @type {HTMLLinkElement | null} */ (document.getElementById("ex-favicon"));
  if (!link) return;
  if (mode === "system") {
    link.href = iconFile;
    return;
  }
  try {
    if (!rawIconSvg) {
      const res = await fetch(iconFile);
      if (!res.ok) return;
      rawIconSvg = await res.text();
    }
    const themed =
      mode === "dark"
        ? rawIconSvg.replace("@media (prefers-color-scheme: dark)", "@media all")
        : rawIconSvg.replace("@media (prefers-color-scheme: dark)", "@media not all");
    link.href = `data:image/svg+xml;utf8,${encodeURIComponent(themed)}`;
  } catch {}
};

const applyTheme = (/** @type {string} */ mode) => {
  document.documentElement.dataset.theme = mode;
  document.body.dataset.theme = mode;
  void syncFaviconTheme(mode);
};
const saved = localStorage.getItem("lmnop-theme") || "system";

document.body.dataset.page = current.slug;
applyTheme(saved);
document.title = current.title;

const header = lmn("header", { class: "ex-chrome" }, [
  lmn("nav", { class: "ex-nav" }, [
    lmn("a", { class: "ex-brand", href: "./index.html" }, [
      lmn("img", { class: "ex-brand-icon", src: iconFile, alt: "" }),
      "lmnop v0.5.0",
    ]),
    lmn(
      "div",
      { class: "ex-links" },
      PAGES.map((p) =>
        lmn(
          "a",
          {
            href: `./${p.file}`,
            "aria-current": p.file === current.file ? "page" : false,
          },
          p.label,
        ),
      ),
    ),
    lmn(
      "fieldset",
      {
        id: "ex-theme",
        class: "ex-theme",
        "aria-label": "Theme",
        do: on("change", (ev) => {
          const input = /** @type {HTMLInputElement} */ (ev.target);
          if (!input?.value) return;
          applyTheme(input.value);
          localStorage.setItem("lmnop-theme", input.value);
          window.dispatchEvent(new CustomEvent("lmnop:theme", { detail: input.value }));
        }),
      },
      /** @type {const} */ (["light", "system", "dark"]).map((mode) =>
        lmn("label", { title: `${mode} theme` }, [
          lmn("input", {
            type: "radio",
            name: "ex-theme",
            value: mode,
            checked: saved === mode,
          }),
          lmn(ICONS[mode]),
        ]),
      ),
    ),
  ]),
  lmn("div", { class: "ex-hero" }, [lmn("h1", null, current.title), lmn("p", null, current.sub)]),
]);

document.body.prepend(header);
