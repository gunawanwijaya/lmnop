// @ts-check
/**
 * @type {import("../src/index.d.ts").LayarWidget<
 *   { service: string; up: boolean; rps: number },
 *   Record<string, unknown>,
 *   { index?: number; showLatency?: boolean }
 * >}
 */
export default function heartbeatPill({ lmn, bind, state, view, status }) {
  return lmn(
    "div",
    {
      class: "lay-heartbeat",
      do: (el) =>
        bind(() => {
          const node = /** @type {HTMLElement} */ (el);
          node.dataset.up = String(state.up && status.phase !== "error");
          node.dataset.pulse = String(status.inflight);
        }),
    },
    [
      lmn("strong", {
        do: (el) =>
          bind(() => {
            el.textContent = state.service;
          }),
      }),
      lmn("span", {
        do: (el) =>
          bind(() => {
            const health = status.phase === "error" ? "DEGRADED" : state.up ? "UP" : "DOWN";
            const rps = `${state.rps.toFixed(1)} req/s`;
            el.textContent = view.showLatency
              ? `${health} · ${rps} · #${status.tick} (${status.latencyMs}ms)`
              : `${health} · ${rps}`;
          }),
      }),
    ],
  );
}
