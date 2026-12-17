// @ts-check

/**
 * Built-in tiling stage visual presets mapping CSS custom properties (`--lay-*`).
 * Users can pass a preset name or any custom `Record<string, string>` token map to `wmTheme()`.
 * @type {Readonly<Record<"gapped" | "hairline" | "tmux" | "tango", Readonly<Record<string, string>>>>}
 */
export const WM_THEMES = Object.freeze({
  gapped: Object.freeze({
    "--lay-sash-gap": "6px",
    "--lay-stage-pad": "3px",
    "--lay-pane-radius": "6px",
    "--lay-pane-border": "1px solid var(--lay-border)",
    "--lay-pane-focus-border": "var(--lay-accent)",
    "--lay-sash-size": "0px",
    "--lay-sash-active-size": "4px",
    "--lay-sash-radius": "2px",
    "--lay-sash-idle": "transparent",
    "--lay-sash-hover": "var(--lay-accent)",
    "--lay-grip-opacity": "0.75",
    "--lay-cursor-x": "ew-resize",
    "--lay-cursor-y": "ns-resize",
    "--lay-cursor-xy": "move",
  }),
  hairline: Object.freeze({
    "--lay-sash-gap": "0px",
    "--lay-stage-pad": "0px",
    "--lay-pane-radius": "0px",
    "--lay-pane-border": "0px solid transparent",
    "--lay-pane-focus-border": "transparent",
    "--lay-sash-size": "1px",
    "--lay-sash-active-size": "3px",
    "--lay-sash-radius": "0px",
    "--lay-sash-idle": "var(--lay-border)",
    "--lay-sash-hover": "var(--lay-accent)",
    "--lay-grip-opacity": "0",
    "--lay-cursor-x": "ew-resize",
    "--lay-cursor-y": "ns-resize",
    "--lay-cursor-xy": "move",
  }),
  tmux: Object.freeze({
    "--lay-sash-gap": "0px",
    "--lay-stage-pad": "0px",
    "--lay-pane-radius": "0px",
    "--lay-pane-border": "1px solid #1e293b",
    "--lay-pane-focus-border": "#22c55e",
    "--lay-sash-size": "1px",
    "--lay-sash-active-size": "3px",
    "--lay-sash-radius": "0px",
    "--lay-sash-idle": "#334155",
    "--lay-sash-hover": "#22c55e",
    "--lay-grip-opacity": "0",
    "--lay-cursor-x": "ew-resize",
    "--lay-cursor-y": "ns-resize",
    "--lay-cursor-xy": "move",
  }),
  tango: Object.freeze({
    "--lay-stage-bg": "#2e3436",
    "--lay-sash-gap": "8px",
    "--lay-stage-pad": "4px",
    "--lay-pane-radius": "4px",
    "--lay-pane-border": "1px solid #555753",
    "--lay-pane-focus-border": "#fcaf3e",
    "--lay-sash-size": "0px",
    "--lay-sash-active-size": "4px",
    "--lay-sash-radius": "2px",
    "--lay-sash-idle": "transparent",
    "--lay-sash-hover": "#fcaf3e",
    "--lay-grip-color": "#babdb6",
    "--lay-grip-opacity": "0.85",
    "--lay-cursor-x": "ew-resize",
    "--lay-cursor-y": "ns-resize",
    "--lay-cursor-xy": "move",
  }),
});

/**
 * Apply a named visual preset (`"gapped"` | `"hairline"` | `"tmux"` | `"tango"`) or custom `--lay-*` token map
 * onto a `<lay-ar>` stage via `stage.use(wmTheme(...))`. Restores previous inline tokens on cleanup.
 * @param {"gapped" | "hairline" | "tmux" | "tango" | Readonly<Record<string, string>>} preset
 * @param {Readonly<Record<string, string>>} [overrides]
 * @returns {import("../../src/layar/layar.d.ts").StagePlugin}
 */
export function wmTheme(preset, overrides) {
  const base = typeof preset === "string" ? (WM_THEMES[preset] ?? WM_THEMES.gapped) : preset;
  const merged = overrides ? { ...base, ...overrides } : base;
  const presetName = typeof preset === "string" ? preset : "custom";

  return (stage) => {
    const prevTheme = stage.dataset.wmTheme;
    stage.dataset.wmTheme = presetName;
    /** @type {Array<[string, string]>} */
    const prevTokens = [];
    for (const [k, v] of Object.entries(merged)) {
      if (!k.startsWith("--")) continue;
      prevTokens.push([k, stage.style.getPropertyValue(k)]);
      stage.style.setProperty(k, String(v));
    }
    return () => {
      if (prevTheme) stage.dataset.wmTheme = prevTheme;
      else delete stage.dataset.wmTheme;
      for (const [k, old] of prevTokens) {
        if (old) stage.style.setProperty(k, old);
        else stage.style.removeProperty(k);
      }
    };
  };
}

/** @param {EventTarget | null} t */
function isEditableTarget(t) {
  if (!t || typeof t !== "object") return false;
  const el = /** @type {{ tagName?: string, isContentEditable?: boolean }} */ (t);
  if (el.isContentEditable) return true;
  const tag = typeof el.tagName === "string" ? el.tagName.toUpperCase() : "";
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** @type {Readonly<Record<string, import("../../src/layar/layar.d.ts").SplitDir>>} */
const DIR_KEYS = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
  h: "left",
  l: "right",
  k: "up",
  j: "down",
};

/**
 * Tiling window manager keyboard controller plugin for `stage.use(wmKeys(...))`.
 * Supports `"i3"` (`Alt+hjkl/Arrows/f/e/p/0/1..9`), `"tmux"` (`Ctrl+B` prefix chord + `hjkl/%/"/z/o/=/Space/u/r`),
 * and `"vscode"` (`Alt+Z` zoom, `Ctrl+Z` / `Ctrl+Shift+Z` undo/redo).
 * @param {{
 *   preset?: "i3" | "tmux" | "vscode",
 *   prefix?: string,
 *   prefixTimeout?: number,
 *   target?: EventTarget,
 *   onChord?: (state: { active: boolean, label: string }) => void,
 *   onSplit?: (dir: "right" | "down", focusedId: string | null) => void,
 * }} [options]
 * @returns {import("../../src/layar/layar.d.ts").StagePlugin}
 */
export function wmKeys(options = {}) {
  const preset = options.preset ?? "i3";
  const prefixKey = (options.prefix ?? "b").toLowerCase();
  const prefixTimeout = Math.max(100, options.prefixTimeout ?? 1500);

  return (stage) => {
    const target = options.target ?? globalThis.window;
    if (!target || typeof target.addEventListener !== "function") return;

    let prefixArmed = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let timer = null;

    /** @param {boolean} active @param {string} label */
    const setChord = (active, label) => {
      prefixArmed = active;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (active) {
        stage.dataset.wmPrefix = "true";
        timer = setTimeout(() => setChord(false, "idle"), prefixTimeout);
      } else {
        delete stage.dataset.wmPrefix;
      }
      options.onChord?.({ active, label });
    };

    const focusedOrFirst = () => {
      if (stage.dataset.focused) return stage.dataset.focused;
      const first = stage.querySelector("section[data-pane]");
      return first instanceof HTMLElement ? (first.dataset.pane ?? null) : null;
    };

    const cycleView = (/** @type {number} */ step) => {
      const snap = stage.inspect();
      if (snap.views.length < 2) return;
      const idx = Math.max(0, snap.views.indexOf(snap.view));
      stage.view = snap.views[(idx + step + snap.views.length) % snap.views.length];
    };

    const onKeyDown = (/** @type {Event} */ rawEv) => {
      const ev = /** @type {KeyboardEvent} */ (rawEv);
      if (isEditableTarget(ev.target)) return;
      const k = ev.key;
      const low = k.toLowerCase();

      if (preset === "tmux") {
        if (!prefixArmed) {
          if (ev.ctrlKey && !ev.altKey && !ev.metaKey && low === prefixKey) {
            ev.preventDefault();
            setChord(true, `PREFIX (Ctrl+${prefixKey.toUpperCase()})`);
          }
          return;
        }
        ev.preventDefault();
        const dir = DIR_KEYS[k] ?? DIR_KEYS[low];
        if (dir && k.length === 1 && k === k.toUpperCase() && k !== k.toLowerCase()) {
          const cur = focusedOrFirst();
          if (cur) stage.expand(cur, dir);
          setChord(false, `tmux:expand(${dir})`);
          return;
        }
        if (dir) {
          stage.focus(dir);
          setChord(false, `tmux:focus(${dir})`);
          return;
        }
        if (k === "z") {
          stage.zoom(stage.dataset.zoomed || focusedOrFirst());
          setChord(false, "tmux:zoom");
        } else if (k === "=") {
          stage.equalize();
          setChord(false, "tmux:equalize");
        } else if (k === " ") {
          cycleView(1);
          setChord(false, `tmux:view(${stage.view})`);
        } else if (k === "%" || k === '"') {
          const splitDir = k === "%" ? "right" : "down";
          options.onSplit?.(splitDir, focusedOrFirst());
          setChord(false, `tmux:split(${splitDir})`);
        } else if (k === "{" || k === "}") {
          const panes = [...stage.querySelectorAll("section[data-pane]")]
            .map((el) => /** @type {HTMLElement} */ (el).dataset.pane)
            .filter(Boolean);
          const cur = focusedOrFirst();
          const idx = cur ? panes.indexOf(cur) : -1;
          if (panes.length >= 2 && idx !== -1) {
            const other = panes[(idx + (k === "}" ? 1 : panes.length - 1)) % panes.length];
            if (cur && other) stage.swap(cur, other);
          }
          setChord(false, "tmux:swap");
        } else if (k === "u") {
          stage.undo();
          setChord(false, "tmux:undo");
        } else if (k === "r") {
          stage.redo();
          setChord(false, "tmux:redo");
        } else {
          setChord(false, "idle");
        }
        return;
      }

      if (preset === "i3") {
        if (ev.altKey && !ev.ctrlKey && !ev.metaKey) {
          const dir = DIR_KEYS[k] ?? DIR_KEYS[low];
          if (dir) {
            ev.preventDefault();
            const cur = focusedOrFirst();
            if (ev.shiftKey && cur) {
              stage.expand(cur, dir);
              options.onChord?.({ active: false, label: `i3:expand(${dir})` });
            } else {
              stage.focus(dir);
              options.onChord?.({ active: false, label: `i3:focus(${dir})` });
            }
            return;
          }
          if (low === "f" || low === "z") {
            ev.preventDefault();
            stage.zoom(stage.dataset.zoomed || focusedOrFirst());
            options.onChord?.({ active: false, label: "i3:zoom" });
          } else if (low === "e") {
            ev.preventDefault();
            stage.equalize();
            options.onChord?.({ active: false, label: "i3:equalize" });
          } else if (low === "p") {
            ev.preventDefault();
            const cur = focusedOrFirst();
            if (cur) stage.pin(cur);
            options.onChord?.({ active: false, label: "i3:pin" });
          } else if (k === "0") {
            ev.preventDefault();
            stage.reset();
            options.onChord?.({ active: false, label: "i3:reset" });
          } else if (k >= "1" && k <= "9") {
            const views = stage.inspect().views;
            const targetView = views[Number(k) - 1];
            if (targetView) {
              ev.preventDefault();
              stage.view = targetView;
              options.onChord?.({ active: false, label: `i3:view(${targetView})` });
            }
          }
          return;
        }
      }

      // Shared undo/redo & vscode Alt+Z / Ctrl+\
      if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && low === "z") {
        ev.preventDefault();
        if (ev.shiftKey) stage.redo();
        else stage.undo();
        options.onChord?.({ active: false, label: ev.shiftKey ? "redo" : "undo" });
      } else if (preset === "vscode" && ev.altKey && low === "z") {
        ev.preventDefault();
        stage.zoom(stage.dataset.zoomed || focusedOrFirst());
        options.onChord?.({ active: false, label: "vscode:zoom" });
      } else if (preset === "vscode" && (ev.ctrlKey || ev.metaKey) && k === "\\") {
        ev.preventDefault();
        options.onSplit?.("right", focusedOrFirst());
        options.onChord?.({ active: false, label: "vscode:split" });
      }
    };

    target.addEventListener("keydown", onKeyDown);
    return () => {
      if (timer !== null) clearTimeout(timer);
      delete stage.dataset.wmPrefix;
      target.removeEventListener("keydown", onKeyDown);
    };
  };
}

export default { WM_THEMES, wmTheme, wmKeys };
