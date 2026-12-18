// @ts-check
import { lmn } from "../../src/lmn/lmn.js";

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  // 1. Standalone Animated SVG (SMIL + <feGaussianBlur> + <linearGradient>)
  const W = 600;
  const H = 140;
  const series = Array.from({ length: 24 }, (_, i) => 35 + ((i * 17) % 45));
  const area = lmn("path", { fill: "url(#lmn-grad)", opacity: "0.32" });
  const line = lmn("path", {
    fill: "none",
    stroke: "#38bdf8",
    "stroke-width": 3,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    filter: "url(#lmn-glow)",
  });
  const dot = lmn("circle", { r: 5, fill: "#38bdf8" }, [
    lmn("animate", {
      attributeName: "r",
      values: "4;7;4",
      dur: "1.2s",
      repeatCount: "indefinite",
    }),
  ]);
  const latestEl = lmn("strong", null, "0");

  const paintSvg = () => {
    const step = W / (series.length - 1);
    const d = series
      .map(
        (v, i) =>
          `${i ? "L" : "M"}${(i * step).toFixed(1)},${(H - (v / 100) * (H - 20) - 10).toFixed(1)}`,
      )
      .join(" ");
    const last = series.at(-1) ?? 50;
    lmn(line, { d });
    lmn(area, { d: `${d} L${W},${H} L0,${H} Z` });
    lmn(dot, { cx: W, cy: (H - (last / 100) * (H - 20) - 10).toFixed(1) });
    lmn(latestEl, null, `${Math.round(last * 10)} req/s`);
  };

  // 2. <template> Cloning, [data-lmn] Slots & Keyed LIS Reconciler
  const tpl = document.createElement("template");
  tpl.id = "lmn-demo-item-tpl";
  tpl.innerHTML =
    '<li class="todo-item"><input type="checkbox" data-lmn="chk"><span class="label" data-lmn="text"></span><button type="button" data-lmn="del">&times;</button></li>';

  let nextId = 1;
  let items = [
    { id: nextId++, text: "Clone <template> via lmn('#lmn-demo-item-tpl')", done: true },
    { id: nextId++, text: "Mutate single TextNode in place (0 allocations)", done: false },
    { id: nextId++, text: "Reorder keyed rows via lmn.list() LIS moves", done: false },
  ];
  const list = lmn("ul", { class: "todo-list" });
  const input = /** @type {HTMLInputElement} */ (
    lmn("input", {
      class: "todo-input",
      type: "text",
      placeholder: "Add keyed item via #lmn-demo-item-tpl...",
    })
  );

  const renderItems = () => {
    lmn.list(
      list,
      items,
      (it) => it.id,
      (it) =>
        lmn("#lmn-demo-item-tpl", {
          "data-done": it.done,
          do({ el: row, slots: { chk, text: lbl, del } }) {
            const box = /** @type {HTMLInputElement} */ (chk[0]);
            box.checked = it.done;
            box.addEventListener(
              "change",
              () => {
                it.done = box.checked;
                lmn(row, { "data-done": it.done });
              },
              { signal },
            );
            lmn(lbl, null, it.text);
            del[0].addEventListener(
              "click",
              () => {
                items = items.filter((x) => x.id !== it.id);
                renderItems();
              },
              { signal },
            );
          },
        }),
      (row, it) => lmn(row, { "data-done": it.done }),
    );
  };

  // 3. Reparent-safe Custom Element & Live Announcer
  if (!customElements.get("x-lmn-probe")) lmn.define("x-lmn-probe");
  let reparentCount = 0;
  let teardownCount = 0;
  const probeMeta = lmn("div", { class: "meta" }, "Reparent moves=0 · _teardown() calls=0");
  const syncProbeMeta = () =>
    lmn(probeMeta, null, `Reparent moves=${reparentCount} · _teardown() calls=${teardownCount}`);

  const slotA = lmn("div", { class: "probe-slot" });
  const slotB = lmn("div", { class: "probe-slot" });
  const probe = /** @type {HTMLElement & { _teardown?: () => void }} */ (
    lmn("x-lmn-probe", { class: "probe-chip" }, "Reparent-safe <x-lmn-probe>")
  );
  probe._teardown = () => {
    teardownCount += 1;
    syncProbeMeta();
  };
  slotA.append(probe);

  host.append(
    tpl,
    lmn("section", { class: "panel" }, [
      lmn("div", { class: "bar" }, [
        lmn("strong", null, "1. Standalone SVG + SMIL + Filters"),
        lmn("span", { class: "muted" }, ["Latest: ", latestEl]),
        lmn(
          "button",
          {
            type: "button",
            class: "push-end",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  series.shift();
                  series.push(15 + Math.random() * 75);
                  paintSvg();
                },
                { signal },
              );
            },
          },
          [lmn("#icon-spark", { width: 13, height: 13 }), "Push Sample"],
        ),
      ]),
      lmn("svg", { class: "chart", viewBox: `0 0 ${W} ${H}` }, [
        lmn("defs", null, [
          lmn("filter", { id: "lmn-glow" }, [
            lmn("feGaussianBlur", { stdDeviation: 3, result: "b" }),
            lmn("feMerge", null, [
              lmn("feMergeNode", { in: "b" }),
              lmn("feMergeNode", { in: "SourceGraphic" }),
            ]),
          ]),
          lmn("linearGradient", { id: "lmn-grad", x1: 0, y1: 0, x2: 0, y2: 1 }, [
            lmn("stop", { offset: "0%", "stop-color": "#38bdf8" }),
            lmn("stop", { offset: "100%", "stop-color": "#38bdf8", "stop-opacity": 0 }),
          ]),
        ]),
        area,
        line,
        dot,
      ]),
    ]),
    lmn("section", { class: "panel" }, [
      lmn("div", { class: "bar" }, [
        lmn("strong", null, "2. <template> Slots & Keyed LIS Reconciler (lmn.list)"),
        lmn(
          "button",
          {
            type: "button",
            class: "push-end",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  items = [...items].reverse();
                  renderItems();
                },
                { signal },
              );
            },
          },
          "Reverse Order",
        ),
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  items = [...items].sort((a, b2) => a.text.localeCompare(b2.text));
                  renderItems();
                },
                { signal },
              );
            },
          },
          "Sort A–Z",
        ),
      ]),
      lmn(
        "form",
        {
          class: "row",
          do: ({ on }) => {
            on(
              "submit",
              (e) => {
                e.preventDefault();
                if (!input.value.trim()) return;
                items = [...items, { id: nextId++, text: input.value.trim(), done: false }];
                input.value = "";
                renderItems();
              },
              { signal },
            );
          },
        },
        [input, lmn("button", { type: "submit", class: "primary" }, "Add")],
      ),
      list,
    ]),
    lmn("section", { class: "panel" }, [
      lmn("strong", null, "3. Reparent-Safe Custom Element (lmn.define) & Announcer"),
      lmn("div", { class: "bar" }, [
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  const target = probe.parentElement === slotA ? slotB : slotA;
                  target.append(probe);
                  reparentCount += 1;
                  syncProbeMeta();
                },
                { signal },
              );
            },
          },
          "Reparent <x-lmn-probe>",
        ),
        lmn(
          "button",
          {
            type: "button",
            do: ({ el: b, on }) => {
              on(
                "click",
                () => {
                  if (probe.isConnected) {
                    probe.remove();
                    b.textContent = "Re-mount <x-lmn-probe>";
                  } else {
                    slotA.append(probe);
                    b.textContent = "Remove (Triggers _teardown)";
                  }
                },
                { signal },
              );
            },
          },
          "Remove (Triggers _teardown)",
        ),
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on(
                "click",
                () => lmn.announce(`Polite status ping at ${new Date().toLocaleTimeString()}`),
                { signal },
              );
            },
          },
          "Announce Polite Status",
        ),
      ]),
      lmn("div", { class: "probe-row" }, [slotA, slotB]),
      probeMeta,
    ]),
  );

  paintSvg();
  renderItems();
}
