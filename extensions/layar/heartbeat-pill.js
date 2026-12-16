// @ts-check
/**
 * @param {import("../../src/layar/layar.d.ts").PaneContext<
 *   { service: string; up: boolean; rps: number },
 *   Record<string, unknown>,
 *   { index?: number; showTick?: boolean }
 * >} ctx
 * @returns {Element}
 */
export default function heartbeatPill({ lmn, bind, state, view, status }) {
  return lmn(
    "div",
    {
      class: "lay-heartbeat",
      do: (/** @type {Element} */ el) =>
        bind(() => {
          const node = /** @type {HTMLElement} */ (el);
          node.dataset.up = String(state.up && status.phase !== "error");
          node.dataset.pulse = String(status.busy);
        }),
    },
    [
      lmn("strong", {
        do: (/** @type {Element} */ el) =>
          bind(() => {
            el.textContent = state.service;
          }),
      }),
      lmn("span", {
        do: (/** @type {Element} */ el) =>
          bind(() => {
            const health = status.phase === "error" ? "DEGRADED" : state.up ? "UP" : "DOWN";
            const rps = `${state.rps.toFixed(1)} req/s`;
            el.textContent = view.showTick
              ? `${health} · ${rps} · #${status.tick}`
              : `${health} · ${rps}`;
          }),
      }),
    ],
  );
}
