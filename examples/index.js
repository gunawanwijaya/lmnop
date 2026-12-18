// @ts-check
import { lmn } from "../src/lmn/lmn.js";
import { AREAS } from "./demos/manifest.js";

/**
 * @template {string} T
 * @typedef {{ value: T, label: string, title?: string }} SegOption
 */

/**
 * Create a 1-click inline segmented pill group powered by `lmn()` patching & `do` listeners.
 * @template {string} T
 * @param {{
 *   label?: string,
 *   ariaLabel: string,
 *   options: readonly SegOption<T>[],
 *   value: T,
 *   onChange: (value: T) => void,
 *   signal?: AbortSignal,
 *   do?: any,
 * }} opts
 */
export function segmented(opts) {
  let cur = opts.value;
  /** @type {Map<T, HTMLButtonElement>} */
  const btnMap = new Map();

  /** @param {T} next */
  const setValue = (next) => {
    cur = next;
    for (const [val, btn] of btnMap) {
      lmn(btn, { "aria-pressed": String(val === cur) });
    }
  };

  const buttons = opts.options.map((opt) => {
    const btn = /** @type {HTMLButtonElement} */ (
      lmn(
        "button",
        {
          type: "button",
          class: "seg-btn",
          "aria-pressed": String(opt.value === cur),
          ...(opt.title ? { title: opt.title } : {}),
          do: ({ on }) => {
            on(
              "click",
              () => {
                if (cur === opt.value) return;
                setValue(opt.value);
                opts.onChange(opt.value);
              },
              { signal: opts.signal },
            );
          },
        },
        opt.label,
      )
    );
    btnMap.set(opt.value, btn);
    return btn;
  });

  return Object.assign(
    lmn(
      "div",
      {
        class: "seg-group",
        role: "group",
        "aria-label": opts.ariaLabel,
        ...(opts.do ? { do: opts.do } : {}),
      },
      [...(opts.label ? [lmn("span", { class: "seg-label" }, opts.label)] : []), ...buttons],
    ),
    {
      setValue,
      getValue: () => cur,
    },
  );
}

const ICONS = {
  light:
    '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>',
  system:
    '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8m-4-4v4"/></svg>',
  dark: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
};

/** @type {Map<string, string>} */
const iconCache = new Map();
/** @type {Map<string, string>} */
const sourceCache = new Map();
let currentIcon = "../assets/lmnop-icon.svg";

/** @param {string} mode */
async function syncFaviconTheme(mode) {
  const link = /** @type {HTMLLinkElement | null} */ (document.getElementById("ex-favicon"));
  if (!link) return;
  if (mode === "system") {
    lmn(link, { href: currentIcon });
    return;
  }
  try {
    let raw = iconCache.get(currentIcon);
    if (!raw) {
      const res = await fetch(currentIcon);
      if (!res.ok) return;
      raw = await res.text();
      iconCache.set(currentIcon, raw);
    }
    const themed =
      mode === "dark"
        ? raw.replace("@media (prefers-color-scheme: dark)", "@media all")
        : raw.replace("@media (prefers-color-scheme: dark)", "@media not all");
    lmn(link, { href: `data:image/svg+xml;utf8,${encodeURIComponent(themed)}` });
  } catch {}
}

/** @param {string} mode */
function applyTheme(mode) {
  lmn(document.documentElement, { "data-theme": mode });
  lmn(document.body, { "data-theme": mode });
  void syncFaviconTheme(mode);
}

/** @param {string} rawHash */
function resolveRoute(rawHash) {
  const clean = rawHash.replace(/^#\/?/, "").trim();
  const [rawArea, rawTab] = clean.split("/");
  const area = AREAS.find((a) => a.id === rawArea) ?? AREAS[0];
  const tab = area.tabs.find((t) => t.id === rawTab) ?? area.tabs[0];
  return { area, tab };
}

/** @param {string} relPath */
async function fetchSource(relPath) {
  const hit = sourceCache.get(relPath);
  if (hit !== undefined) return hit;
  const res = await fetch(relPath);
  if (!res.ok) return `// ${relPath} (HTTP ${res.status})`;
  const txt = await res.text();
  sourceCache.set(relPath, txt);
  return txt;
}

const appRoot = typeof document !== "undefined" ? document.getElementById("app") : null;
if (appRoot) {
  const savedTheme = localStorage.getItem("lmnop-theme") || "system";
  applyTheme(savedTheme);

  const brandIcon = /** @type {HTMLImageElement} */ (
    lmn("img", { class: "ex-brand-icon", src: currentIcon, alt: "" })
  );
  const heroTitle = lmn("h1", null, "");
  const heroSub = lmn("p", null, "");
  /** @type {Map<string, HTMLAnchorElement>} */
  const areaLinks = new Map();

  const header = lmn("header", { class: "ex-chrome" }, [
    lmn("nav", { class: "ex-nav" }, [
      lmn("a", { class: "ex-brand", href: "#suite/suite-stage" }, [brandIcon, "lmnop v0.5.0"]),
      lmn(
        "div",
        { class: "ex-links" },
        AREAS.map((a) => {
          const link = /** @type {HTMLAnchorElement} */ (
            lmn("a", { href: `#${a.id}/${a.tabs[0].id}` }, a.label)
          );
          areaLinks.set(a.id, link);
          return link;
        }),
      ),
      lmn(
        "fieldset",
        {
          id: "ex-theme",
          class: "ex-theme",
          "aria-label": "Theme",
          do: ({ on }) => {
            on("change", (ev) => {
              const input = /** @type {HTMLInputElement | null} */ (ev.target);
              if (!input?.value) return;
              applyTheme(input.value);
              localStorage.setItem("lmnop-theme", input.value);
              window.dispatchEvent(new CustomEvent("lmnop:theme", { detail: input.value }));
            });
          },
        },
        /** @type {const} */ (["light", "system", "dark"]).map((mode) =>
          lmn("label", { title: `${mode} theme` }, [
            lmn("input", {
              type: "radio",
              name: "ex-theme",
              value: mode,
              checked: savedTheme === mode,
            }),
            lmn(ICONS[mode]),
          ]),
        ),
      ),
    ]),
    lmn("div", { class: "ex-hero" }, [heroTitle, heroSub]),
  ]);

  const subtabsEl = lmn("div", { class: "ex-subtabs", role: "tablist", "aria-label": "Demos" });
  const descEl = lmn("p", { class: "ex-desc" });
  const previewHost = lmn("div", { class: "ex-stage" });
  const codePre = lmn("pre", { class: "ex-code-pre" });
  const copyBtn = /** @type {HTMLButtonElement} */ (
    lmn(
      "button",
      {
        type: "button",
        do: ({ el, on }) => {
          on("click", async () => {
            try {
              await navigator.clipboard.writeText(codePre.textContent ?? "");
              lmn(el, null, "Copied!");
              setTimeout(() => {
                lmn(el, null, "Copy");
              }, 1200);
            } catch {}
          });
        },
      },
      "Copy",
    )
  );
  const codeWrap = lmn("div", { class: "ex-code-wrap", hidden: true }, [
    lmn("div", { class: "bar" }, [lmn("span", { class: "meta" }, "Source"), copyBtn]),
    codePre,
  ]);

  /** @type {import("./demos/manifest.js").DemoTab} */
  let activeTab = AREAS[0].tabs[0];
  /** @type {AbortController | null} */
  let activeCtrl = null;
  let mountSeq = 0;

  const btnPreview = /** @type {HTMLButtonElement} */ (
    lmn("button", { type: "button", class: "ex-view-btn", "aria-pressed": "true" }, "Preview")
  );
  const btnJs = /** @type {HTMLButtonElement} */ (
    lmn("button", { type: "button", class: "ex-view-btn", "aria-pressed": "false" }, "JS")
  );
  const btnCss = /** @type {HTMLButtonElement} */ (
    lmn("button", { type: "button", class: "ex-view-btn", "aria-pressed": "false" }, "CSS")
  );

  /** @param {"preview" | "js" | "css"} next */
  const setView = async (next) => {
    lmn(btnPreview, { "aria-pressed": String(next === "preview") });
    lmn(btnJs, { "aria-pressed": String(next === "js") });
    lmn(btnCss, { "aria-pressed": String(next === "css") });
    lmn(previewHost, { hidden: next !== "preview" });
    lmn(codeWrap, { hidden: next === "preview" });
    if (next === "preview") {
      requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
      return;
    }
    const path =
      next === "js"
        ? `./demos/${activeTab.id}.js`
        : activeTab.css
          ? `./demos/${activeTab.css}`
          : "";
    lmn(
      codePre,
      null,
      path
        ? await fetchSource(path)
        : "/* This demo uses only base layar.css + davis.css — zero custom CSS required. */",
    );
  };

  lmn(btnPreview, {
    do: ({ on }) => {
      on("click", () => void setView("preview"));
    },
  });
  lmn(btnJs, {
    do: ({ on }) => {
      on("click", () => void setView("js"));
    },
  });
  lmn(btnCss, {
    do: ({ on }) => {
      on("click", () => void setView("css"));
    },
  });

  const workspace = lmn("div", { class: "ex-workspace" }, [
    lmn("div", { class: "ex-bar" }, [
      subtabsEl,
      lmn("div", { class: "ex-views" }, [btnPreview, btnJs, btnCss]),
    ]),
    descEl,
    previewHost,
    codeWrap,
  ]);

  document.body.prepend(header);
  appRoot.append(workspace);

  const renderRoute = async () => {
    const seq = ++mountSeq;
    const { area, tab } = resolveRoute(location.hash);
    activeTab = tab;

    activeCtrl?.abort();
    const ctrl = new AbortController();
    activeCtrl = ctrl;

    currentIcon = `../assets/${area.icon}-icon.svg`;
    lmn(brandIcon, { src: currentIcon });
    void syncFaviconTheme(document.documentElement.dataset.theme || "system");
    document.title = `${area.title} — ${tab.label}`;
    lmn(document.body, { "data-area": area.id, "data-demo": tab.id });
    lmn(heroTitle, null, area.title);
    lmn(heroSub, null, area.sub);
    lmn(descEl, null, tab.desc);
    lmn(btnCss, { hidden: !tab.css });

    for (const [id, link] of areaLinks) {
      lmn(link, { "aria-current": id === area.id ? "page" : "false" });
    }

    subtabsEl.replaceChildren(
      ...area.tabs.map((t) =>
        lmn(
          "button",
          {
            type: "button",
            class: "ex-tab-btn",
            role: "tab",
            "aria-selected": String(t.id === tab.id),
            do: ({ on }) => {
              on("click", () => {
                location.hash = `#${area.id}/${t.id}`;
              });
            },
          },
          t.label,
        ),
      ),
    );

    previewHost.replaceChildren();
    lmn(previewHost, { "data-demo": tab.id });
    await setView("preview");

    try {
      const mod = await import(`./demos/${tab.id}.js`);
      if (seq !== mountSeq || ctrl.signal.aborted) return;
      if (typeof mod.mount === "function") {
        await mod.mount(previewHost, ctrl.signal);
      }
    } catch (err) {
      if (seq !== mountSeq || ctrl.signal.aborted) return;
      previewHost.replaceChildren(
        lmn("section", { class: "panel" }, [
          lmn("strong", null, `${tab.label} (${tab.id}.js)`),
          lmn(
            "p",
            { class: "meta" },
            `Module pending or failed to load: ${err instanceof Error ? err.message : String(err)}`,
          ),
        ]),
      );
    }
  };

  window.addEventListener("hashchange", () => void renderRoute());
  window.addEventListener("pagehide", () => activeCtrl?.abort());
  if (!location.hash) {
    history.replaceState(null, "", `#${AREAS[0].id}/${AREAS[0].tabs[0].id}`);
  }
  void renderRoute();
}
