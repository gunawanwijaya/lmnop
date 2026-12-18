// @ts-check
import { lmn } from "../../src/lmn/lmn.js";
import { ssr } from "../../src/lmn/ssr.js";
import { op } from "../../src/op/op.js";

/**
 * @param {HTMLElement} host
 * @param {AbortSignal} signal
 */
export function mount(host, signal) {
  ssr.tpl(
    "lmn-sku",
    '<template><article class="ssr-card"><h4 data-lmn="title"></h4><div data-lmn="price"></div><button type="button" data-lmn="buy">Add (+1)</button></article></template>',
  );
  const ssrHtml = String(
    ssr(
      "#lmn-sku",
      { id: "lmn-hydrated-sku", "data-ssr": true },
      { title: 'Kopi Susu <img src=x onerror="alert(1)">', price: "Qty: 1 · Rp 18.000" },
    ),
  );
  const ssrMount = lmn("div");
  ssrMount.innerHTML = ssrHtml;
  const ssrPost = lmn("pre", null, "// Click Hydrate to adopt DOM & strip data-lmn");
  const ssrStreamOut = lmn("pre", null, "// Click Stream Chunks to test ssr.stream()");
  const ssrLiveStream = lmn("div", { class: "ssr-live-stream" }, [
    lmn("span", { class: "meta" }, "Live DOM stream output appears here as chunks arrive..."),
  ]);

  host.append(
    lmn("section", { class: "panel" }, [
      lmn("div", { class: "bar" }, [
        lmn("strong", null, "Zero-DOM SSR, 0-JSON Hydration & ssr.stream()"),
        lmn(
          "button",
          {
            type: "button",
            class: "primary push-end",
            do: ({ el: btn, on }) => {
              on(
                "click",
                () => {
                  /** @type {HTMLButtonElement} */ (btn).disabled = true;
                  lmn("#lmn-hydrated-sku", {
                    "data-hydrated": true,
                    do({ slots: { price, buy } }) {
                      return op(
                        { key: "lmn-sku-hyd", signal, state: { qty: 1 } },
                        ({ state, signal: s, bind }) => {
                          bind(
                            () =>
                              `Qty: ${state.qty} · Rp ${(state.qty * 18_000).toLocaleString("id-ID")}`,
                            (txt) => lmn(price, null, txt),
                          );
                          lmn(buy, {
                            do: ({ on: onBuy }) => {
                              onBuy(
                                "click",
                                () => {
                                  state.qty += 1;
                                },
                                { signal: s },
                              );
                            },
                          });
                        },
                      );
                    },
                  });
                  ssrPost.textContent = `// Hydrated in-place:\n${ssrMount.innerHTML}`;
                },
                { signal },
              );
            },
          },
          "Hydrate via lmn()",
        ),
        lmn(
          "button",
          {
            type: "button",
            do: ({ on }) => {
              on(
                "click",
                async () => {
                  ssrStreamOut.textContent = "";
                  ssrLiveStream.replaceChildren();
                  async function* gen() {
                    yield ssr("div", { class: "tag" }, "chunk 1: shell mounted");
                    for (let i = 1; i <= 4; i += 1) {
                      await new Promise((r) => setTimeout(r, 160));
                      yield ssr(
                        "div",
                        { class: "event-row", "data-row": i },
                        `row #${i} streamed live`,
                      );
                    }
                  }
                  for await (const c of ssr.stream(gen())) {
                    if (signal.aborted) return;
                    ssrStreamOut.textContent += `${c}\n`;
                    ssrLiveStream.append(lmn(c));
                  }
                },
                { signal },
              );
            },
          },
          "Stream Chunks",
        ),
      ]),
      lmn("div", { class: "grid-2" }, [
        lmn("pre", null, ssrHtml),
        lmn("div", { class: "stack" }, [ssrMount, ssrPost]),
      ]),
      lmn("div", { class: "grid-2" }, [ssrStreamOut, ssrLiveStream]),
    ]),
  );
}
