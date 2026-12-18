// @ts-check
import { gesture } from "../../src/lmn/gesture.js";
import { lmn } from "../../src/lmn/lmn.js";
import { op } from "../../src/op/op.js";

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  const stage = lmn("div", { class: "stage" }, [
    lmn("div", { class: "stage-grid" }),
    lmn("div", { class: "reticle" }),
  ]);
  const caption = lmn("div", { class: "meta" });

  op(
    {
      key: "lmn-gesture-demo",
      signal,
      state: { x: 0, y: 0, zoom: 1, rot: 0, note: "drag, wheel, pinch, or dblclick" },
    },
    ({ state, bind, signal: s }) => {
      bind(() => {
        caption.textContent = `pos=(${state.x.toFixed(0)}, ${state.y.toFixed(0)}) · zoom=${state.zoom.toFixed(2)}x · rot=${state.rot.toFixed(0)}° · ${state.note}`;
        stage.style.transform = `translate(${state.x}px, ${state.y}px) rotate(${state.rot.toFixed(1)}deg) scale(${state.zoom})`;
      });

      const pad = lmn(
        "div",
        {
          class: "gesture-pad",
          tabindex: "0",
          do: ({ el }) => {
            gesture(
              el,
              {
                onPan({ dx, dy }) {
                  state.x = Math.max(-160, Math.min(160, state.x + dx));
                  state.y = Math.max(-90, Math.min(90, state.y + dy));
                  state.note = "pan";
                },
                onZoom({ factor, angle }) {
                  state.zoom = Math.max(0.5, Math.min(3, state.zoom / factor));
                  if (angle) state.rot = (state.rot + angle + 360) % 360;
                  state.note = "zoom/rotate";
                },
                onReset() {
                  state.x = 0;
                  state.y = 0;
                  state.zoom = 1;
                  state.rot = 0;
                  state.note = "reset";
                },
              },
              { wheelPan: true, deadzone: 2, pinchMode: "all", signal: s },
            );
          },
        },
        [lmn("div", { class: "gesture-bounds" }), stage],
      );

      host.append(
        lmn("section", { class: "panel" }, [
          lmn("div", { class: "bar" }, [
            lmn("strong", null, "Frame-Coalesced 2D Gestures (lmn/gesture)"),
            lmn(
              "button",
              {
                type: "button",
                class: "push-end",
                do: ({ on }) => {
                  on(
                    "click",
                    () => {
                      state.x = 0;
                      state.y = 0;
                      state.zoom = 1;
                      state.rot = 0;
                      state.note = "reset";
                    },
                    { signal: s },
                  );
                },
              },
              "Reset Transform",
            ),
          ]),
          pad,
          caption,
        ]),
      );
    },
  );
}
