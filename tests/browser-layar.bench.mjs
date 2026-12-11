// @ts-check
import { ar, lay } from "../layar/src/layar.js";

/** @type {import("../layar/src/layar.d.ts").LayElement<any> | null} */
let activeStage = null;

function getApp() {
  const el = document.getElementById("app");
  if (!el) throw new Error("Missing #app mount");
  return el;
}

export async function warmup() {
  const w = lay(
    { views: { v: { a: {} } }, panes: { a: { use: ({ lmn }) => lmn("span") } } },
    { a: ar(() => ({})) },
  );
  getApp().replaceChildren(w);
  await w.ready;
  w.destroy();
  w.remove();
}

/** @param {number} count */
export async function mountStage(count) {
  /** @type {Record<string, import("../layar/src/layar.d.ts").LayPaneSpec>} */
  const panes = {};
  /** @type {import("../layar/src/layar.d.ts").LayViewSpec} */
  const full = { $display: "grid" };
  /** @type {import("../layar/src/layar.d.ts").LayViewSpec} */
  const half = { $display: "grid" };
  const halfLimit = Math.floor(count / 2);

  for (let i = 0; i < count; i += 1) {
    const id = `p${i}`;
    full[id] = { index: i };
    if (i < halfLimit) half[id] = { index: halfLimit - 1 - i };
    panes[id] = {
      state: { n: i },
      use: ({ lmn, bind, scope, state }) =>
        lmn("span", {
          do: (el) =>
            bind(() => {
              el.textContent = `${state.n}:${scope.tick}`;
            }),
        }),
    };
  }

  const t0 = performance.now();
  const stage = lay({ views: { full, half }, panes }, {}, { view: "full", scope: { tick: 0 } });
  getApp().replaceChildren(stage);
  await stage.ready;
  const elapsedMs = performance.now() - t0;
  activeStage = stage;
  return elapsedMs;
}

/** @param {number} ticks */
export async function fanOutScope(ticks) {
  if (!activeStage) throw new Error("Stage not mounted");
  const t0 = performance.now();
  for (let t = 1; t <= ticks; t += 1) {
    activeStage.scope.tick = t;
    await Promise.resolve();
  }
  return performance.now() - t0;
}

/** @param {number} expectedRemaining */
export async function morphViewHalf(expectedRemaining) {
  if (!activeStage) throw new Error("Stage not mounted");
  const t0 = performance.now();
  activeStage.view = "half";
  await Promise.resolve();
  const elapsedMs = performance.now() - t0;
  const left = activeStage.querySelectorAll(":scope > [data-pane]").length;
  if (left !== expectedRemaining) {
    throw new Error(`Expected ${expectedRemaining} panes after morph, got ${left}`);
  }
  return elapsedMs;
}

/** @param {number} races */
export async function runArRaceStorm(races) {
  if (activeStage) {
    activeStage.destroy();
    activeStage.remove();
    activeStage = null;
  }

  let committed = -1;
  let stale = 0;
  /** @type {(() => void) | null} */
  let onFinalCommit = null;
  const finalSettled = new Promise((ok) => {
    onFinalCommit = () => ok(undefined);
  });

  const stage = lay(
    { views: { v: { race: {} } }, panes: { race: { state: { v: 0 } } } },
    {
      race: ar(
        async ({ scope, signal }) => {
          const target = scope.gen;
          await new Promise((ok, bad) => {
            const t = setTimeout(ok, 2);
            signal.addEventListener(
              "abort",
              () => {
                clearTimeout(t);
                bad(signal.reason);
              },
              { once: true },
            );
          });
          return { v: target };
        },
        {
          reduce(st, raw) {
            if (raw.v < committed) stale += 1;
            committed = raw.v;
            st.v = raw.v;
            if (raw.v === races) onFinalCommit?.();
          },
        },
      ),
    },
    { scope: { gen: 0 } },
  );
  getApp().replaceChildren(stage);
  await stage.ready;

  const t0 = performance.now();
  for (let g = 1; g <= races; g += 1) {
    stage.scope.gen = g;
    await Promise.resolve();
  }
  await Promise.race([finalSettled, new Promise((r) => setTimeout(r, 2_000))]);
  const elapsedMs = performance.now() - t0;
  if (committed !== races) stale += 1;

  stage.destroy();
  stage.remove();
  return { elapsedMs, stale };
}
