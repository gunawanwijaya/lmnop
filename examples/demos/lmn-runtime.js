// @ts-check
import { hints } from "../../src/lmn/hints.js";
import { lmn } from "../../src/lmn/lmn.js";
import { resize } from "../../src/lmn/resize.js";
import { template } from "../../src/lmn/template.js";

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  const pool = template(() => /** @type {HTMLElement} */ (lmn("span", { class: "probe-chip" })), {
    maxIdle: 8,
  });
  signal.addEventListener("abort", () => pool.clear(), { once: true });

  const poolHost = lmn("div", { class: "bar" });
  const poolMeta = lmn("div", { class: "meta" });
  const resizeMeta = lmn("div", { class: "meta" }, "ResizeObserver: measuring...");
  /** @type {string[]} */
  const activeKeys = [];
  let poolSeq = 0;
  let released = 0;

  const syncPoolMeta = () => {
    poolMeta.textContent = `[lmn/template] active=${pool.active} · released=${released} · totalAcquired=${poolSeq} (maxIdle=8)`;
  };

  const resizeBox = lmn(
    "div",
    {
      class: "probe-slot",
      do: ({ el }) => {
        resize(
          el,
          (b) => {
            resizeMeta.textContent = `[lmn/resize] ${Math.round(b.width)}×${Math.round(b.height)} px (drag bottom-right handle)`;
          },
          { signal },
        );
      },
    },
    [resizeMeta],
  );

  const touchFloat = hints.float({
    x: 160,
    y: 220,
    width: 96,
    height: 28,
    bounds: { width: 360, height: 480 },
    pointerType: "touch",
  });
  const feat = hints.features();
  syncPoolMeta();

  host.append(
    lmn("section", { class: "panel" }, [
      lmn("div", { class: "bar" }, [
        lmn("strong", null, "Template Pool, Singleton ResizeObserver & Platform Hints"),
        lmn(
          "button",
          {
            type: "button",
            class: "primary push-end",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  const id = `k${++poolSeq}`;
                  const el = pool.acquire(id);
                  el.textContent = `pooled #${poolSeq}`;
                  activeKeys.push(id);
                  poolHost.append(el);
                  syncPoolMeta();
                },
                { signal },
              );
            },
          },
          "Acquire",
        ),
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on(
                "click",
                () => {
                  const key = activeKeys.pop();
                  if (!key) return;
                  pool.release(key);
                  poolHost.lastElementChild?.remove();
                  released += 1;
                  syncPoolMeta();
                },
                { signal },
              );
            },
          },
          "Release",
        ),
      ]),
      poolHost,
      poolMeta,
      lmn("div", { class: "resize-track" }, [resizeBox]),
      lmn(
        "div",
        { class: "meta" },
        `[hints] lanes=${feat.lanes} · canvas2d=${feat.canvas2d} · touchFloat=(${touchFloat.x}, ${touchFloat.y}, ${touchFloat.placement})`,
      ),
    ]),
  );
}
