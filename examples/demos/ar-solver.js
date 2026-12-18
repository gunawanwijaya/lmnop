// @ts-check
import { findJunctions, solve1d, solveJunction } from "../../src/layar/ar/solver.js";
import { lmn } from "../../src/lmn/lmn.js";
import { op } from "../../src/op/op.js";

const W = 440;
const H = 240;
const SNAP_X = [140, 220, 300];

/** @param {"X" | "T"} mode */
const makePreset = (mode) =>
  mode === "X"
    ? [
        {
          id: "xTop",
          axis: /** @type {const} */ ("x"),
          pos: 220,
          start: 0,
          end: 120,
          minPos: 80,
          maxPos: 340,
          collapseThreshold: 92,
        },
        {
          id: "xBot",
          axis: /** @type {const} */ ("x"),
          pos: 220,
          start: 120,
          end: H,
          minPos: 120,
          maxPos: 300,
        },
        {
          id: "yMid",
          axis: /** @type {const} */ ("y"),
          pos: 120,
          start: 0,
          end: W,
          minPos: 60,
          maxPos: 185,
        },
      ]
    : [
        {
          id: "xRail",
          axis: /** @type {const} */ ("x"),
          pos: 160,
          start: 0,
          end: H,
          minPos: 70,
          maxPos: 310,
          collapseThreshold: 82,
        },
        {
          id: "yRight",
          axis: /** @type {const} */ ("y"),
          pos: 120,
          start: 160,
          end: W,
          minPos: 60,
          maxPos: 185,
        },
      ];

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  const stageHost = lmn("div", { class: "solver-stage" });
  const statusEl = lmn("div", { class: "meta" });

  op(
    {
      key: "ar-solver-demo",
      signal,
      state: {
        mode: /** @type {"X" | "T"} */ ("X"),
        sashes: makePreset("X"),
        altBypass: false,
        activeSashes: /** @type {Record<string, boolean>} */ ({}),
        snappedTo: /** @type {number | null} */ (null),
        collapsed: false,
        note: "Drag any divider or the center junction handle to move coupled sashes with 0 shear",
      },
    },
    ({ state: st, bind, signal: s }) => {
      let dragging = false;
      /** @type {AbortController | null} */
      let modeCtrl = null;
      /** @type {HTMLElement[]} */
      let paneEls = [];
      /** @type {Map<string, HTMLElement>} */
      let sashEls = new Map();
      /** @type {HTMLElement | null} */
      let guideEl = null;
      /** @type {HTMLElement | null} */
      let junctionEl = null;

      s.addEventListener("abort", () => modeCtrl?.abort(), { once: true });

      const clearHighlight = () => {
        if (dragging) return;
        if (Object.keys(st.activeSashes).length > 0) st.activeSashes = {};
      };
      stageHost.addEventListener("pointerleave", clearHighlight, { signal: s });
      stageHost.addEventListener("pointercancel", clearHighlight, { signal: s });

      /** @param {"X" | "T"} mode */
      function buildModeDom(mode) {
        modeCtrl?.abort();
        modeCtrl = new AbortController();
        const mSig = AbortSignal.any([s, modeCtrl.signal]);

        const paneIds = mode === "X" ? ["TL", "TR", "BL", "BR"] : ["Rail", "Top", "Bot"];
        paneEls = paneIds.map(
          () => /** @type {HTMLElement} */ (lmn("div", { class: "solver-pane" })),
        );
        guideEl = /** @type {HTMLElement} */ (lmn("div", { class: "solver-guide", hidden: true }));
        sashEls = new Map();

        const templateSashes = makePreset(mode);
        for (const tpl of templateSashes) {
          const el = /** @type {HTMLElement} */ (
            lmn("div", { class: "solver-sash", "data-axis": tpl.axis })
          );
          el.addEventListener(
            "pointerdown",
            (ev) => {
              ev.preventDefault();
              dragging = true;
              st.activeSashes = { [tpl.id]: true };
              const [startX, startY] = [ev.clientX, ev.clientY];
              const base = st.sashes.map((it) => ({ ...it }));
              const orig = base.find((it) => it.id === tpl.id);
              if (!orig) return;
              const dragCtrl = new AbortController();
              const dragSig = AbortSignal.any([mSig, dragCtrl.signal]);
              window.addEventListener(
                "pointermove",
                (mv) => {
                  const delta = orig.axis === "x" ? mv.clientX - startX : mv.clientY - startY;
                  const res = solve1d(orig, delta, {
                    snapTargets: orig.axis === "x" ? SNAP_X : [120],
                    snapPx: 6,
                    altKey: st.altBypass || mv.altKey,
                  });
                  st.snappedTo = orig.axis === "x" ? res.snappedTo : null;
                  st.collapsed = res.collapsed;
                  st.sashes = base.map((item) => {
                    if (item.id === orig.id) return { ...item, pos: res.pos };
                    if (st.mode === "T" && orig.id === "xRail" && item.id === "yRight") {
                      return { ...item, start: res.pos };
                    }
                    if (st.mode === "X" && orig.id === "yMid") {
                      if (item.id === "xTop") return { ...item, end: res.pos };
                      if (item.id === "xBot") return { ...item, start: res.pos };
                    }
                    return item;
                  });
                  st.note = `solve1d(${orig.id}) -> pos=${Math.round(res.pos)}px · snap=${res.snappedTo ?? "none"} · collapsed=${res.collapsed}`;
                },
                { signal: dragSig },
              );
              const stopDrag = () => {
                dragCtrl.abort();
                dragging = false;
                st.snappedTo = null;
                st.activeSashes = {};
              };
              window.addEventListener("pointerup", stopDrag, { signal: dragSig });
              window.addEventListener("pointercancel", stopDrag, { signal: dragSig });
            },
            { signal: mSig },
          );
          sashEls.set(tpl.id, el);
        }

        junctionEl = /** @type {HTMLElement} */ (
          lmn("div", {
            class: "solver-junction",
            title: "Drag intersection to resize coupled sashes (0 shear)",
          })
        );
        junctionEl.addEventListener(
          "pointerenter",
          () => {
            const j = findJunctions(st.sashes, 1)[0];
            if (!j) return;
            /** @type {Record<string, boolean>} */
            const map = {};
            for (const item of [...j.xSashes, ...j.ySashes]) map[item.id] = true;
            st.activeSashes = map;
          },
          { signal: mSig },
        );
        junctionEl.addEventListener("pointerleave", clearHighlight, { signal: mSig });
        junctionEl.addEventListener(
          "pointerdown",
          (ev) => {
            ev.preventDefault();
            const base = st.sashes.map((it) => ({ ...it }));
            const baseJ = findJunctions(base, 1)[0];
            if (!baseJ) return;
            dragging = true;
            if (junctionEl) junctionEl.dataset.dragging = "true";
            /** @type {Record<string, boolean>} */
            const map = {};
            for (const item of [...baseJ.xSashes, ...baseJ.ySashes]) map[item.id] = true;
            st.activeSashes = map;
            const [startX, startY] = [ev.clientX, ev.clientY];
            const dragCtrl = new AbortController();
            const dragSig = AbortSignal.any([mSig, dragCtrl.signal]);
            window.addEventListener(
              "pointermove",
              (mv) => {
                const res = solveJunction(baseJ, mv.clientX - startX, mv.clientY - startY);
                st.snappedTo = null;
                st.collapsed = false;
                st.sashes = base.map((item) => {
                  const nextPos = res.positions[item.id] ?? item.pos;
                  if (st.mode === "T" && item.id === "yRight") {
                    return { ...item, pos: nextPos, start: res.positions.xRail ?? item.start };
                  }
                  if (st.mode === "X" && item.id === "xTop") {
                    return { ...item, pos: nextPos, end: res.positions.yMid ?? item.end };
                  }
                  if (st.mode === "X" && item.id === "xBot") {
                    return { ...item, pos: nextPos, start: res.positions.yMid ?? item.start };
                  }
                  return { ...item, pos: nextPos };
                });
                st.note = `solveJunction(${baseJ.kind}) -> dx=${Math.round(res.dx)}, dy=${Math.round(res.dy)} · 0 shear`;
              },
              { signal: dragSig },
            );
            const stopDrag = () => {
              dragCtrl.abort();
              dragging = false;
              if (junctionEl) delete junctionEl.dataset.dragging;
              st.activeSashes = {};
            };
            window.addEventListener("pointerup", stopDrag, { signal: dragSig });
            window.addEventListener("pointercancel", stopDrag, { signal: dragSig });
          },
          { signal: mSig },
        );

        stageHost.replaceChildren(...paneEls, guideEl, ...sashEls.values(), junctionEl);
      }

      bind(
        () => st.mode,
        (mode) => buildModeDom(mode),
      );

      bind(() => {
        const sashes = st.sashes;
        const junctions = findJunctions(sashes, 1);
        const rects =
          st.mode === "X"
            ? [
                {
                  id: "TL",
                  x: 0,
                  y: 0,
                  w: sashes[0].pos,
                  h: sashes[2].pos,
                  col: st.collapsed && sashes[0].pos <= sashes[0].minPos,
                },
                {
                  id: "TR",
                  x: sashes[0].pos,
                  y: 0,
                  w: W - sashes[0].pos,
                  h: sashes[2].pos,
                  col: false,
                },
                {
                  id: "BL",
                  x: 0,
                  y: sashes[2].pos,
                  w: sashes[1].pos,
                  h: H - sashes[2].pos,
                  col: false,
                },
                {
                  id: "BR",
                  x: sashes[1].pos,
                  y: sashes[2].pos,
                  w: W - sashes[1].pos,
                  h: H - sashes[2].pos,
                  col: false,
                },
              ]
            : [
                {
                  id: "Rail",
                  x: 0,
                  y: 0,
                  w: sashes[0].pos,
                  h: H,
                  col: st.collapsed && sashes[0].pos <= sashes[0].minPos,
                },
                {
                  id: "Top",
                  x: sashes[0].pos,
                  y: 0,
                  w: W - sashes[0].pos,
                  h: sashes[1].pos,
                  col: false,
                },
                {
                  id: "Bot",
                  x: sashes[0].pos,
                  y: sashes[1].pos,
                  w: W - sashes[0].pos,
                  h: H - sashes[1].pos,
                  col: false,
                },
              ];

        rects.forEach((r, i) => {
          const el = paneEls[i];
          if (!el) return;
          el.dataset.collapsed = String(r.col);
          el.style.left = `${r.x + 3}px`;
          el.style.top = `${r.y + 3}px`;
          el.style.width = `${Math.max(0, r.w - 6)}px`;
          el.style.height = `${Math.max(0, r.h - 6)}px`;
          el.textContent = `${r.id} (${Math.round(r.w)}×${Math.round(r.h)})`;
        });

        if (guideEl) {
          guideEl.hidden = st.snappedTo === null;
          if (st.snappedTo !== null) guideEl.style.left = `${st.snappedTo}px`;
        }

        for (const sash of sashes) {
          const el = sashEls.get(sash.id);
          if (!el) continue;
          el.dataset.active = String(Boolean(st.activeSashes[sash.id]));
          if (sash.axis === "x") {
            el.style.left = `${sash.pos}px`;
            el.style.top = `${sash.start}px`;
            el.style.height = `${sash.end - sash.start}px`;
            el.style.width = "";
          } else {
            el.style.top = `${sash.pos}px`;
            el.style.left = `${sash.start}px`;
            el.style.width = `${sash.end - sash.start}px`;
            el.style.height = "";
          }
        }

        if (junctionEl) {
          const j = junctions[0];
          junctionEl.hidden = !j;
          if (j) {
            junctionEl.style.left = `${j.x}px`;
            junctionEl.style.top = `${j.y}px`;
          }
        }

        statusEl.textContent = `[ar/solver] mode=${st.mode}-junction · detected=${junctions.map((j) => j.kind).join(",") || "none"} · ${st.note}`;
      });

      const btnX = lmn(
        "button",
        {
          type: "button",
          do: [
            ({ on }) => {
              on(
                "click",
                () => {
                  st.mode = "X";
                  st.sashes = makePreset("X");
                  st.activeSashes = {};
                  st.collapsed = false;
                  st.snappedTo = null;
                },
                { signal: s },
              );
            },
            ({ el }) => {
              bind(() => el.classList.toggle("primary", st.mode === "X"));
            },
          ],
        },
        "X-Junction (4-way)",
      );
      const btnT = lmn(
        "button",
        {
          type: "button",
          do: [
            ({ on }) => {
              on(
                "click",
                () => {
                  st.mode = "T";
                  st.sashes = makePreset("T");
                  st.activeSashes = {};
                  st.collapsed = false;
                  st.snappedTo = null;
                },
                { signal: s },
              );
            },
            ({ el }) => {
              bind(() => el.classList.toggle("primary", st.mode === "T"));
            },
          ],
        },
        "T-Junction (3-way)",
      );

      host.append(
        lmn("section", { class: "panel" }, [
          lmn("strong", null, "Interactive T-Junction & 4-Way X-Junction Solver (layar/ar/solver)"),
          lmn("div", { class: "bar" }, [
            btnX,
            btnT,
            lmn("label", { class: "inline-ctrl" }, [
              lmn("input", {
                type: "checkbox",
                do: ({ on }) => {
                  on(
                    "change",
                    (e) => {
                      st.altBypass = /** @type {HTMLInputElement} */ (e.target).checked;
                    },
                    { signal: s },
                  );
                },
              }),
              "Alt bypass 6px snap",
            ]),
            lmn(
              "button",
              {
                type: "button",
                class: "push-end",
                do: ({ on }) => {
                  on(
                    "click",
                    () => {
                      st.sashes = makePreset(st.mode);
                      st.activeSashes = {};
                      st.collapsed = false;
                      st.snappedTo = null;
                    },
                    { signal: s },
                  );
                },
              },
              "Reset",
            ),
          ]),
          stageHost,
          statusEl,
        ]),
      );
    },
  );
}
