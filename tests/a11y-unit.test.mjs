// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import { cdpModule, runCdpUnits, withBrowser } from "./_lib.test.mjs";

/** @param {{ a11y: typeof import("../src/a11y.js").a11y }} deps */
function a11yBrowserUnit({ a11y }) {
  const raf = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
  /** @param {number} ms */
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const getRoot = () => {
    const el = document.getElementById("root");
    if (!el) throw new Error("Missing #root");
    return el;
  };

  return {
    async frameAndPressure() {
      if (a11y.pressure(/** @type {any} */ (-5)) !== 0) throw new Error("clamp <0 failed");
      if (a11y.pressure(/** @type {any} */ (1.7)) !== 1) throw new Error("clamp 1.7 failed");
      if (a11y.pressure(/** @type {any} */ (99)) !== 3) throw new Error("clamp >3 failed");
      if (a11y.pressure(/** @type {any} */ ("bad")) !== 0) throw new Error("clamp NaN failed");

      const preAc = new AbortController();
      preAc.abort();
      let ranCancelled = 0;
      a11y.frame(
        () => {
          ranCancelled += 1;
        },
        { signal: preAc.signal },
      )();
      const liveAc = new AbortController();
      a11y.frame(
        () => {
          ranCancelled += 1;
        },
        { signal: liveAc.signal },
      );
      liveAc.abort();
      const origRaf = globalThis.requestAnimationFrame;
      try {
        // @ts-expect-error non-rAF fallback
        globalThis.requestAnimationFrame = undefined;
        a11y.frame(() => {})();
      } finally {
        globalThis.requestAnimationFrame = origRaf;
      }
      a11y.frame(
        () => {
          const end = performance.now() + 7.65;
          while (performance.now() < end) {}
        },
        { priority: "high" },
      );
      a11y.frame(() => {}, { priority: "normal" });
      await raf();
      await raf();
      const cancel = a11y.frame(() => {
        ranCancelled += 1;
      });
      cancel();
      await raf();
      if (ranCancelled !== 0) throw new Error("Cancelled frame should not run");

      /** @type {string[]} */
      const order = [];
      a11y.frame(() => order.push("low"), { priority: "low" });
      a11y.frame(() => order.push("normal"), { priority: "normal" });
      a11y.frame(
        () => {
          order.push("high");
          const end = performance.now() + 9;
          while (performance.now() < end) {}
        },
        { priority: "high" },
      );
      await raf();
      await raf();
      if (order[0] !== "high" || !order.includes("normal") || !order.includes("low")) {
        throw new Error(`Unexpected frame order: ${order.join(",")}`);
      }

      a11y.pressure(2);
      let t2Ran = false;
      a11y.frame(() => {
        t2Ran = true;
      });
      await raf();
      await raf();
      if (!t2Ran) throw new Error("Tier 2 task never ran");

      a11y.pressure(3);
      let lowRan = false;
      a11y.frame(
        () => {
          lowRan = true;
        },
        { priority: "low" },
      );
      await raf();
      await raf();
      if (lowRan) throw new Error("Tier 3 should park low-priority tasks");

      a11y.pressure(0);
      await raf();
      await raf();
      if (!lowRan) throw new Error("Low-priority task did not resume after pressure(0)");

      const snap = a11y.inspect();
      JSON.stringify(snap);
      if (snap.pressure !== 0 || snap.frameP95Ms < 0) {
        throw new Error("Invalid a11y.inspect() snapshot");
      }
    },

    async watchAndElementAndAnnounce() {
      const root = getRoot();

      a11y.defineElement("x-a11y-box");
      a11y.defineElement("x-a11y-box");
      const box = /** @type {HTMLElement & { _teardown?: () => void }} */ (
        document.createElement("x-a11y-box")
      );
      let tornDown = 0;
      box._teardown = () => {
        tornDown += 1;
      };
      root.append(box);
      const wrap = document.createElement("div");
      root.append(wrap);
      wrap.append(box);
      await Promise.resolve();
      if (tornDown !== 0) throw new Error("Reparent should not trigger teardown");

      const preAc = new AbortController();
      preAc.abort();
      a11y.watch(box, () => {}, { signal: preAc.signal })();
      const wAc = new AbortController();
      const origMM = window.matchMedia;
      /** @type {Array<() => void>} */
      const cbs = [];
      window.matchMedia = /** @type {any} */ (
        (/** @type {string} */ q) => ({
          media: q,
          matches: true,
          addEventListener: (/** @type {string} */ _e, /** @type {() => void} */ cb) =>
            cbs.push(cb),
          removeEventListener: () => {},
        })
      );
      try {
        a11y.watch(box, () => {}, { signal: wAc.signal });
        for (const cb of cbs) cb();
        wAc.abort();
      } finally {
        window.matchMedia = origMM;
      }

      /** @type {Array<{ visible: boolean, active: boolean }>} */
      const states = [];
      const stop1 = a11y.watch(box, (st) =>
        states.push({ visible: st.visible, active: st.active }),
      );
      const stop2 = a11y.watch(box, (st) =>
        states.push({ visible: st.visible, active: st.active }),
      );
      if (a11y.inspect().watchedElements !== 1) throw new Error("Expected 1 watched element");

      box.style.marginTop = "4000px";
      box.style.width = "10px";
      box.style.height = "10px";
      await wait(60);
      document.dispatchEvent(new Event("visibilitychange"));
      stop1();
      stop2();
      if (a11y.inspect().watchedElements !== 0) throw new Error("Expected 0 watched elements");

      box.remove();
      await Promise.resolve();
      if (Number(tornDown) !== 1) throw new Error("Disconnect should trigger teardown once");
      wrap.remove();

      a11y.announce("first polite", { cooldownMs: 5000 });
      a11y.announce("throttled polite", { cooldownMs: 5000 });
      a11y.announce("urgent alert", { politeness: "assertive" });
      await Promise.resolve();
      if (document.querySelectorAll('[role="status"]').length < 2) {
        throw new Error("Expected polite + assertive live regions");
      }
    },

    async gestureSuite() {
      const root = getRoot();
      const target = document.createElement("div");
      target.style.width = "200px";
      target.style.height = "100px";
      root.append(target);

      const preAc = new AbortController();
      preAc.abort();
      a11y.gesture(target, {}, { signal: preAc.signal })();

      let activates = 0,
        moves = 0,
        pans = 0,
        zooms = 0,
        leaves = 0,
        resets = 0,
        keys = 0;
      const ac = new AbortController();
      const stop = a11y.gesture(
        target,
        {
          onActivate: () => {
            activates += 1;
          },
          onMove: () => {
            moves += 1;
          },
          onPan: () => {
            pans += 1;
          },
          onZoom: () => {
            zooms += 1;
          },
          onLeave: () => {
            leaves += 1;
          },
          onReset: () => {
            resets += 1;
          },
          onKey: () => {
            keys += 1;
          },
        },
        { signal: ac.signal },
      );

      target.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 1, clientX: 20, clientY: 20 }),
      );
      target.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 1, clientX: 30, clientY: 25, buttons: 1 }),
      );
      target.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 1, clientX: 45, clientY: 30, buttons: 1 }),
      );
      await raf();
      target.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 1, clientX: 45, clientY: 30 }),
      );

      target.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 1, clientX: 20, clientY: 20 }),
      );
      target.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 2, clientX: 80, clientY: 20 }),
      );
      target.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 2, clientX: 120, clientY: 20 }),
      );
      await raf();
      target.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 2 }));
      target.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1 }));

      target.dispatchEvent(
        new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, cancelable: true }),
      );
      await raf();
      target.dispatchEvent(new WheelEvent("wheel", { deltaX: 40, cancelable: true }));
      await raf();
      target.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 9, clientX: 10, clientY: 10 }),
      );
      target.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 9, clientX: 10, clientY: 10 }),
      );
      target.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 9, clientX: 10, clientY: 10 }),
      );
      target.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 9,
          pointerType: "mouse",
          buttons: 0,
          clientX: 25,
          clientY: 15,
        }),
      );
      await raf();
      target.dispatchEvent(
        new PointerEvent("pointerup", { pointerId: 9, clientX: 25, clientY: 15 }),
      );
      target.dispatchEvent(
        new WheelEvent("wheel", { deltaY: 30, shiftKey: true, cancelable: true }),
      );
      await raf();
      target.dispatchEvent(new MouseEvent("dblclick"));
      target.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
      target.dispatchEvent(new PointerEvent("pointerleave"));

      stop();
      ac.abort();
      target.remove();

      if (
        activates < 2 ||
        moves < 1 ||
        pans < 2 ||
        zooms < 2 ||
        leaves !== 1 ||
        resets < 2 ||
        keys !== 1
      ) {
        throw new Error(
          `Gesture counts mismatch: act=${activates} mv=${moves} pan=${pans} zoom=${zooms} lv=${leaves} rst=${resets} key=${keys}`,
        );
      }
    },
  };
}

test("a11y (unit)", async (t) => {
  const pages = {
    "/__a11y_cov.html": '<!doctype html><meta charset="utf-8"><div id="root"></div>',
    "/__cdp/a11y.mjs": cdpModule(a11yBrowserUnit, { "/src/a11y.js": ["a11y"] }),
  };

  await withBrowser(pages, async ({ openTab }) => {
    const tab = await openTab("/__a11y_cov.html", {
      coverageInclude: /^\/src\/a11y\.js$/,
    });

    await runCdpUnits(t, tab, "/__cdp/a11y.mjs", [
      [
        "positive/edge: frame priority, over-budget deferral & pressure 0..3 recovery",
        "frameAndPressure",
      ],
      [
        "positive/edge: defineElement reparent safety, watch IO & announce throttle",
        "watchAndElementAndAnnounce",
      ],
      ["positive: gesture pan, 2-finger pinch, wheel zoom, reset & keyboard", "gestureSuite"],
    ]);

    const cov = await tab.closeTab();
    assert.ok(cov["src/a11y.js"], "Missing CDP coverage for src/a11y.js");
    assert.ok(
      cov["src/a11y.js"].linePct >= 95,
      `Expected >=95% line coverage for src/a11y.js, got ${cov["src/a11y.js"].linePct.toFixed(1)}%`,
    );
  });
});
