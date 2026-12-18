// @ts-check
import { lmn } from "../../src/lmn/lmn.js";
import { op } from "../../src/op/op.js";

/**
 * @typedef {{
 *   id: string,
 *   label: string,
 *   group?: string,
 *   shortcut?: string,
 *   keywords?: string,
 *   run: () => unknown,
 * }} PaletteCommand
 *
 * @typedef {{
 *   placeholder?: string,
 *   shortcut?: boolean,
 *   target?: EventTarget,
 *   mount?: Element,
 *   signal?: AbortSignal,
 *   onRun?: (cmd: PaletteCommand) => void,
 * }} PaletteOptions
 *
 * @typedef {{
 *   open: () => void,
 *   close: () => void,
 *   toggle: () => void,
 *   isOpen: () => boolean,
 *   setCommands: (commands: readonly PaletteCommand[]) => void,
 *   readonly element: HTMLDialogElement,
 *   dispose: () => void,
 *   [Symbol.dispose]: () => void,
 * }} PaletteHandle
 */

let styleInjected = false;
function ensurePaletteStyles() {
  if (styleInjected || typeof document === "undefined") return;
  styleInjected = true;
  const css = `
dialog.lay-palette {
  width: min(520px, calc(100vw - 2rem));
  padding: 0;
  border: 1px solid var(--border, light-dark(#cbd5e1, #24324d));
  border-radius: 12px;
  background: var(--panel, light-dark(#ffffff, #131c31));
  color: var(--ink, light-dark(#0f172a, #e2e8f0));
  box-shadow: 0 24px 64px rgb(0 0 0 / 0.35);
  overflow: hidden;
}
dialog.lay-palette::backdrop {
  background: rgb(15 23 42 / 0.45);
  backdrop-filter: blur(3px);
}
.lay-palette-head {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.65rem 0.85rem;
  border-bottom: 1px solid var(--border, light-dark(#cbd5e1, #24324d));
}
.lay-palette-input {
  flex: 1;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font: 0.92rem / 1.35 system-ui, -apple-system, sans-serif;
  padding: 0.15rem 0;
}
.lay-palette-kbd {
  padding: 0.12rem 0.42rem;
  border-radius: 5px;
  border: 1px solid var(--border, light-dark(#cbd5e1, #24324d));
  background: var(--surface, light-dark(#f1f5f9, #1e293b));
  color: var(--muted, light-dark(#475569, #94a3b8));
  font: 600 11px / 1.2 ui-monospace, monospace;
}
.lay-palette-list {
  list-style: none;
  margin: 0;
  padding: 0.4rem;
  max-height: 310px;
  overflow: auto;
  display: grid;
  gap: 0.25rem;
}
.lay-palette-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.65rem;
  padding: 0.48rem 0.65rem;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  font: 0.85rem / 1.3 system-ui, -apple-system, sans-serif;
}
.lay-palette-item[data-active="true"] {
  background: var(--accent-soft, rgb(56 189 248 / 0.15));
  border-color: var(--accent, #0284c7);
}
.lay-palette-group {
  margin-right: 0.45rem;
  color: var(--muted, light-dark(#475569, #94a3b8));
  font: 600 11px ui-monospace, monospace;
}
.lay-palette-empty {
  padding: 1rem;
  text-align: center;
  color: var(--muted, light-dark(#475569, #94a3b8));
  font-size: 0.84rem;
}
`;
  const styleEl = document.createElement("style");
  styleEl.dataset.layPalette = "1";
  styleEl.textContent = css;
  document.head?.append(styleEl);
}

/**
 * Score a command against a search query (subsequence fuzzy match, higher is better, -1 = miss).
 * @param {PaletteCommand} cmd
 * @param {string} rawQuery
 */
export function matchCommand(cmd, rawQuery) {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 1;
  const hay = `${cmd.group ?? ""} ${cmd.label} ${cmd.keywords ?? ""}`.toLowerCase();
  const exact = hay.indexOf(q);
  if (exact !== -1) return 100 - exact;
  let hi = 0;
  let score = 0;
  for (let qi = 0; qi < q.length; qi += 1) {
    const found = hay.indexOf(q[qi], hi);
    if (found === -1) return -1;
    score += found === hi ? 4 : 1;
    hi = found + 1;
  }
  return score;
}

/**
 * Create a lightweight `Ctrl+K` / `Cmd+K` command palette dialog powered by `lmn` & `op`.
 * @param {readonly PaletteCommand[]} initialCommands
 * @param {PaletteOptions} [opts]
 * @returns {PaletteHandle}
 */
export function commandPalette(initialCommands, opts = {}) {
  ensurePaletteStyles();
  const ctrl = new AbortController();
  const sig = opts.signal ? AbortSignal.any([ctrl.signal, opts.signal]) : ctrl.signal;

  const st = op.state(
    {
      open: false,
      query: "",
      activeIdx: 0,
      commands: [...initialCommands],
    },
    { signal: sig },
  );

  const inputEl = /** @type {HTMLInputElement} */ (
    lmn("input", {
      type: "search",
      class: "lay-palette-input",
      placeholder: opts.placeholder ?? "Type a command...",
      "aria-label": "Filter commands",
    })
  );
  const listEl = /** @type {HTMLUListElement} */ (
    lmn("ul", { class: "lay-palette-list", role: "listbox" })
  );
  const dialog = /** @type {HTMLDialogElement} */ (
    lmn("dialog", { class: "lay-palette", "aria-label": "Command Palette" }, [
      lmn("div", { class: "lay-palette-head" }, [
        inputEl,
        lmn("kbd", { class: "lay-palette-kbd" }, "ESC"),
      ]),
      listEl,
    ])
  );

  const getFiltered = () =>
    st.commands
      .map((cmd) => ({ cmd, score: matchCommand(cmd, st.query) }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.cmd);

  const close = () => {
    st.open = false;
    if (dialog.open) dialog.close();
  };

  /** @param {PaletteCommand} cmd */
  const execute = (cmd) => {
    close();
    opts.onRun?.(cmd);
    void cmd.run();
  };

  const open = () => {
    if (!dialog.isConnected && typeof document !== "undefined") {
      (opts.mount ?? document.body)?.append(dialog);
    }
    st.query = "";
    st.activeIdx = 0;
    st.open = true;
    inputEl.value = "";
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
    inputEl.focus();
  };

  const toggle = () => {
    if (st.open && dialog.open) close();
    else open();
  };

  inputEl.addEventListener(
    "input",
    () => {
      st.query = inputEl.value;
      st.activeIdx = 0;
    },
    { signal: sig },
  );

  dialog.addEventListener(
    "keydown",
    (ev) => {
      const items = getFiltered();
      if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (items.length > 0) st.activeIdx = (st.activeIdx + 1) % items.length;
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (items.length > 0) st.activeIdx = (st.activeIdx - 1 + items.length) % items.length;
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        const hit = items[st.activeIdx];
        if (hit) execute(hit);
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        close();
      }
    },
    { signal: sig },
  );

  dialog.addEventListener(
    "click",
    (ev) => {
      if (ev.target === dialog) close();
    },
    { signal: sig },
  );

  dialog.addEventListener(
    "close",
    () => {
      st.open = false;
    },
    { signal: sig },
  );

  if (opts.shortcut !== false) {
    const keyTarget = opts.target ?? globalThis.window;
    keyTarget?.addEventListener(
      "keydown",
      (e) => {
        const ev = /** @type {KeyboardEvent} */ (e);
        if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === "k") {
          ev.preventDefault();
          toggle();
        }
      },
      { signal: sig },
    );
  }

  op.bind(
    () => {
      const items = getFiltered();
      const active = Math.max(0, Math.min(items.length - 1, st.activeIdx));
      if (items.length === 0) {
        listEl.replaceChildren(lmn("li", { class: "lay-palette-empty" }, "No matching commands"));
        return;
      }
      listEl.replaceChildren(
        ...items.map((cmd, idx) =>
          lmn("li", { role: "option", "aria-selected": String(idx === active) }, [
            lmn(
              "button",
              {
                type: "button",
                class: "lay-palette-item",
                "data-active": String(idx === active),
                do: ({ on }) => {
                  on("mouseenter", () => {
                    st.activeIdx = idx;
                  });
                  on("click", () => execute(cmd));
                },
              },
              [
                lmn("span", null, [
                  ...(cmd.group ? [lmn("span", { class: "lay-palette-group" }, cmd.group)] : []),
                  cmd.label,
                ]),
                ...(cmd.shortcut ? [lmn("kbd", { class: "lay-palette-kbd" }, cmd.shortcut)] : []),
              ],
            ),
          ]),
        ),
      );
    },
    { signal: sig },
  );

  const dispose = () => {
    close();
    if (!ctrl.signal.aborted) ctrl.abort();
    dialog.remove();
  };

  return {
    open,
    close,
    toggle,
    isOpen: () => st.open && dialog.open,
    setCommands: (next) => {
      st.commands = [...next];
      st.activeIdx = 0;
    },
    get element() {
      return dialog;
    },
    dispose,
    [Symbol.dispose]: dispose,
  };
}

/**
 * `stage.use(...)` plugin that binds a `Ctrl+K` / `Cmd+K` command palette to a `<lay-ar>` stage.
 * @param {{
 *   views?: readonly string[],
 *   extra?: readonly PaletteCommand[],
 *   target?: EventTarget,
 *   placeholder?: string,
 *   onView?: (view: string) => void,
 *   onReady?: (handle: PaletteHandle) => void,
 *   onRun?: (cmd: PaletteCommand) => void,
 * }} [opts]
 */
export function stagePalette(opts = {}) {
  /** @param {import("../../src/layar/layar.d.ts").Stage<any>} stage */
  return (stage) => {
    const buildCommands = () => {
      /** @type {PaletteCommand[]} */
      const cmds = [];
      for (const v of opts.views ?? []) {
        cmds.push({
          id: `view:${v}`,
          group: "View",
          label: `Switch to ${v}`,
          keywords: `view layout ${v}`,
          run: () => {
            stage.view = v;
            opts.onView?.(v);
          },
        });
      }
      const snap = stage.inspect();
      for (const p of snap.panes) {
        cmds.push({
          id: `zoom:${p.id}`,
          group: "Pane",
          label: `Toggle zoom: ${p.id}`,
          keywords: `pane focus maximize ${p.id}`,
          run: () => stage.zoom(p.id),
        });
      }
      cmds.push(
        {
          id: "lay:equalize",
          group: "Layout",
          label: "Equalize splits",
          shortcut: "=",
          run: () => stage.equalize(),
        },
        {
          id: "lay:undo",
          group: "Layout",
          label: "Undo layout change",
          shortcut: "Ctrl+Z",
          run: () => stage.undo(),
        },
        {
          id: "lay:redo",
          group: "Layout",
          label: "Redo layout change",
          shortcut: "Ctrl+Shift+Z",
          run: () => stage.redo(),
        },
        { id: "lay:reset", group: "Layout", label: "Reset split ratios", run: () => stage.reset() },
      );
      if (opts.extra) cmds.push(...opts.extra);
      return cmds;
    };

    const handle = commandPalette(buildCommands(), {
      placeholder: opts.placeholder ?? "Jump to view, pane, or layout action...",
      target: opts.target,
      onRun: opts.onRun,
    });

    const origOpen = handle.open;
    handle.open = () => {
      handle.setCommands(buildCommands());
      origOpen();
    };
    opts.onReady?.(handle);
    return () => handle.dispose();
  };
}

export default { commandPalette, stagePalette, matchCommand };
