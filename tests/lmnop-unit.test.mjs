// @ts-check
import assert from "node:assert/strict";
import test from "node:test";
import { fail } from "../src/_shared.js";
import { collectTargetPaths, hopChildPath } from "../src/lmn/_shared.js";
import { float, shortcut } from "../src/lmn/hints.js";
import { ssr, lmn as ssrLmn } from "../src/lmn/ssr.js";
import { template } from "../src/lmn/template.js";
import { op } from "../src/op/op.js";
import { flush as flushSched, measure, mutate, pressure } from "../src/op/scheduler.js";
import { scope as runScope } from "../src/op/scope.js";
import { batch, effect, computed as sigComputed, signal as sigState } from "../src/op/signal.js";
import { stream } from "../src/op/stream.js";
import { cdpModule, runCdpUnits, withBrowser } from "./_lib.mjs";

/** @param {number} seed */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {{
 *   hints: typeof import("../src/lmn/hints.js").hints,
 *   scheduler: typeof import("../src/op/scheduler.js").scheduler,
 *   gesture: typeof import("../src/lmn/gesture.js").gesture,
 * }} deps
 */
function kernelBrowserUnit({ hints, scheduler: loop, gesture }) {
  /**
   * @param {unknown} actual
   * @param {unknown} expected
   * @param {string} [msg]
   */
  const assertEq = (actual, expected, msg = "") => {
    if (!Object.is(actual, expected)) {
      throw new Error(`Assertion failed (${msg}): ${String(actual)} !== ${String(expected)}`);
    }
  };
  const raf = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));

  return {
    async hintsFeaturesAndSupports() {
      const f = hints.features();
      assertEq(Object.isFrozen(f), true, "features snapshot is frozen");
      assertEq(typeof f.canvas2d, "boolean");
      assertEq(f.lanes === "native" || f.lanes === "poly", true);

      assertEq(hints.supports("css", "display: grid"), true);
      assertEq(hints.supports("css", "not-a-prop: ???"), false);
      assertEq(hints.supports("media", "(min-width: 0px)"), true);
      assertEq(hints.supports("js", " Promise"), false);
      assertEq(hints.supports("js", "AbortController.prototype"), true);
      assertEq(hints.supports("js", "AbortController..bad"), false);
      assertEq(hints.supports("js", "nonExistentGlobalXYZ.foo"), false);
      assertEq(hints.supports("js", ""), false);
      assertEq(hints.supports(/** @type {any} */ ("unknown"), "display:block"), false);

      const origMm = window.matchMedia;
      try {
        // @ts-expect-error test missing matchMedia branch
        window.matchMedia = undefined;
        assertEq(hints.features().reducedMotion, false);
        assertEq(hints.supports("media", "(min-width: 0px)"), false);
      } finally {
        window.matchMedia = origMm;
      }

      const origCss = globalThis.CSS;
      try {
        globalThis.CSS = /** @type {any} */ ({
          supports: (/** @type {string} */ prop, /** @type {string} */ val) =>
            prop === "display" && val === "grid-lanes",
        });
        assertEq(hints.features().lanes, "native");
        // @ts-expect-error test missing CSS global
        globalThis.CSS = undefined;
        assertEq(hints.features().lanes, "poly");
        assertEq(hints.supports("css", "display: block"), false);
      } finally {
        globalThis.CSS = origCss;
      }

      const bounds = { width: 360, height: 640 };
      const fm1 = hints.float({
        x: 100,
        y: 200,
        width: 80,
        height: 24,
        bounds,
        pointerType: "mouse",
      });
      assertEq(fm1.placement, "top");
      const fm2 = hints.float({
        x: 340,
        y: 10,
        width: 80,
        height: 24,
        bounds,
        pointerType: "mouse",
        offsetPx: 10,
      });
      assertEq(fm2.placement, "bottom");
      const ft1 = hints.float({
        x: 180,
        y: 300,
        width: 80,
        height: 24,
        bounds,
        pointerType: "touch",
        touchOffsetPx: 52,
      });
      assertEq(ft1.placement, "top");
      const ft2 = hints.float({
        x: 40,
        y: 20,
        width: 80,
        height: 24,
        bounds,
        pointerType: "touch",
        touchHeadroomPx: 64,
      });
      assertEq(ft2.placement, "right");
      const ft3 = hints.float({
        x: 320,
        y: 20,
        width: 80,
        height: 24,
        bounds,
        pointerType: "touch",
      });
      assertEq(ft3.placement, "left");

      const ab = new AbortController();
      ab.abort();
      hints.shortcut(window, { k: () => {} }, { signal: ab.signal })();
      let hits = 0;
      const scCtrl = new AbortController();
      const stopSc = hints.shortcut(
        document.body,
        {
          "[": () => {
            hits += 1;
          },
        },
        { signal: scCtrl.signal },
      );
      const inp = document.createElement("input");
      document.body.append(inp);
      inp.dispatchEvent(new KeyboardEvent("keydown", { key: "[", bubbles: true }));
      assertEq(hits, 0);
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "[", bubbles: true }));
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "x", bubbles: true }));
      assertEq(hits, 1);
      stopSc();
      hints.shortcut(document.body, { "]": () => {} })();
      inp.remove();

      const aEl = document.createElement("div");
      hints.aria(aEl, {
        role: "status",
        "aria-live": "polite",
        hidden: true,
        expanded: false,
        label: null,
      });
      assertEq(aEl.getAttribute("role"), "status");
      assertEq(aEl.getAttribute("aria-hidden"), "true");
      assertEq(aEl.hasAttribute("aria-expanded"), false);
    },

    async loopFramePressureWatchAndInspect() {
      assertEq(loop.pressure(/** @type {any} */ (-5)), 0);
      assertEq(loop.pressure(/** @type {any} */ (99)), 3);
      assertEq(loop.pressure(/** @type {any} */ (1.8)), 1);
      assertEq(loop.pressure(/** @type {any} */ (Number.NaN)), 0);

      const preAb = new AbortController();
      preAb.abort();
      let preRan = false;
      loop.frame(
        () => {
          preRan = true;
        },
        { signal: preAb.signal },
      )();
      assertEq(preRan, false);

      let cancelledRan = false;
      const cancelFn = loop.frame(() => {
        cancelledRan = true;
      });
      cancelFn();
      await raf();
      assertEq(cancelledRan, false);

      /** @type {string[]} */
      const order = [];
      loop.frame(() => order.push("low"), { priority: "low" });
      loop.frame(() => order.push("normal"));
      loop.frame(() => order.push("high"), { priority: "high" });
      await raf();
      assertEq(order.join(","), "high,normal,low");
      /** @type {string[]} */
      const mmOrder = [];
      loop.mutate(() => mmOrder.push("mut"));
      loop.measure(() => mmOrder.push("meas"));
      loop.flush(() => 0);
      assertEq(mmOrder.join(","), "meas,mut");

      // Cover measure/mutate cancel, pre-aborted signal, default flush(), and 6ms time-slice deferral
      loop.measure(() => {}, { signal: preAb.signal })();
      loop.mutate(() => {}, { signal: preAb.signal })();
      for (const badCall of [
        () => loop.measure(/** @type {any} */ (null)),
        () => loop.mutate(/** @type {any} */ (null)),
        () => loop.mutate(() => {}, /** @type {any} */ ({ priority: "urgent" })),
        () => loop.watch(/** @type {any} */ (null), () => {}),
        () => loop.watch(document.body, /** @type {any} */ (null)),
      ]) {
        let threw = false;
        try {
          badCall();
        } catch (e) {
          threw = e instanceof TypeError;
        }
        assertEq(threw, true, "scheduler invalid argument throws TypeError");
      }

      const liveAb = new AbortController();
      loop.measure(() => mmOrder.push("ab-meas"), { signal: liveAb.signal });
      loop.mutate(() => mmOrder.push("ab-mut"), { signal: liveAb.signal });
      const keepMeas = loop.measure(() => mmOrder.push("kept-meas"));
      void keepMeas;
      liveAb.abort();
      const cancelMeas = loop.measure(() => mmOrder.push("no-meas"));
      const cancelMut = loop.mutate(() => mmOrder.push("no-mut"));
      cancelMeas();
      cancelMut();
      loop.flush();
      assertEq(mmOrder.pop(), "kept-meas");

      // Fault isolation: throwing measure or mutate preserves subsequent queued tasks
      let survivedMeas = false;
      let survivedMut = false;
      loop.measure(() => {
        throw new Error("meas-boom");
      });
      loop.measure(() => {
        survivedMeas = true;
      });
      let measErr = false;
      try {
        loop.flush();
      } catch {
        measErr = true;
      }
      loop.flush();
      assertEq(measErr && survivedMeas, true, "surviving measure runs after throw");

      loop.mutate(() => {
        throw new Error("mut-boom");
      });
      loop.mutate(() => {
        survivedMut = true;
      });
      let mutErr = false;
      try {
        loop.flush();
      } catch {
        mutErr = true;
      }
      loop.flush();
      assertEq(mutErr && survivedMut, true, "surviving mutate runs after throw");
      let clk = 0;
      loop.measure(() => {
        clk += 7;
        mmOrder.push("m1");
      });
      loop.measure(() => {
        mmOrder.push("m2");
      });
      loop.mutate(() => {
        mmOrder.push("w1");
      });
      loop.flush(() => clk);
      loop.flush(() => 0);
      assertEq(mmOrder.join(","), "meas,mut,m1,m2,w1");

      loop.pressure(2);
      let t2Runs = 0;
      loop.frame(() => {
        t2Runs += 1;
        loop.frame(() => {
          t2Runs += 1;
        });
      });
      await raf();
      await raf();
      await raf();
      await raf();
      assertEq(t2Runs, 2);

      loop.pressure(3);
      let lowRan = false;
      let highRan = false;
      loop.frame(
        () => {
          lowRan = true;
        },
        { priority: "low" },
      );
      loop.frame(
        () => {
          highRan = true;
        },
        { priority: "high" },
      );
      await raf();
      assertEq(highRan, true);
      assertEq(lowRan, false);

      loop.pressure(0);
      await raf();
      await raf();
      assertEq(lowRan, true);

      let deferredRan = 0;
      loop.frame(
        (leftMs) => {
          const end = performance.now() + Math.max(0, leftMs - 0.25);
          while (performance.now() < end) {}
          deferredRan += 1;
        },
        { priority: "high" },
      );
      loop.frame(
        () => {
          const end = performance.now() + 9;
          while (performance.now() < end) {}
          deferredRan += 1;
        },
        { priority: "normal" },
      );
      loop.frame(
        () => {
          deferredRan += 1;
        },
        { priority: "normal" },
      );
      loop.frame(
        () => {
          deferredRan += 1;
        },
        { priority: "low" },
      );
      for (let i = 0; i < 8 && deferredRan < 4; i += 1) {
        await raf();
      }
      assertEq(deferredRan, 4);

      const origRaf = globalThis.requestAnimationFrame;
      try {
        // @ts-expect-error headless sync fallback
        globalThis.requestAnimationFrame = undefined;
        let syncBudget = 0;
        loop.frame((b) => {
          syncBudget = b;
        });
        assertEq(syncBudget, 6);
        let syncMeas = 0;
        loop.measure(() => {
          syncMeas += 1;
        })();
        assertEq(syncMeas, 1);
      } finally {
        globalThis.requestAnimationFrame = origRaf;
      }

      loop.watch(document.body, () => {}, { signal: preAb.signal })();
      const box = document.createElement("div");
      box.style.cssText = "position:fixed;top:9999px;width:40px;height:40px;";
      document.body.append(box);

      /** @type {Array<{ visible: boolean, tabVisible: boolean, active: boolean }>} */
      const states = [];
      loop.watch(box, (st) => states.push(st));
      const wCtrl = new AbortController();
      const unwatch = loop.watch(box, (st) => states.push(st), { signal: wCtrl.signal });
      await new Promise((r) => setTimeout(r, 30));

      let fakeVis = "hidden";
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => fakeVis,
      });
      try {
        assertEq(loop.pressure(), 0);
        document.dispatchEvent(new Event("visibilitychange"));
        document.dispatchEvent(new Event("visibilitychange"));
        fakeVis = "visible";
        document.dispatchEvent(new Event("visibilitychange"));
      } finally {
        Reflect.deleteProperty(document, "visibilityState");
      }

      const box2 = document.createElement("div");
      document.body.append(box2);
      const unwatch2 = loop.watch(box2, () => {});
      assertEq(loop.inspect().watchedElements, 2);
      unwatch2();
      box2.remove();
      assertEq(loop.inspect().watchedElements, 1);
      wCtrl.abort();
      unwatch();
      assertEq(loop.inspect().watchedElements, 0);
      box.remove();
      assertEq(
        states.some((x) => x.tabVisible === false),
        true,
      );
      // Cover pressure=2 odd-vsync reschedule with non-empty queue (line 70)
      // and ranAny + prio>0 + elapsed+0.5 > budgetMs deferral (lines 94-96)
      const rafStep = () => new Promise((r) => requestAnimationFrame(() => r(undefined)));
      let p2Ran = 0;
      loop.pressure(2);
      loop.frame(() => {
        p2Ran += 1;
      });
      await rafStep();
      await rafStep();
      if (p2Ran < 1) throw new Error("Expected pressure=2 queued task to flush");

      let p3SecondRan = 0;
      loop.pressure(3);
      loop.frame(
        () => {
          const spinUntil = performance.now() + 12;
          while (performance.now() < spinUntil) {}
        },
        { priority: "high" },
      );
      loop.frame(
        () => {
          p3SecondRan += 1;
        },
        { priority: "normal" },
      );
      await rafStep();
      await rafStep();
      loop.pressure(0);
      if (p3SecondRan < 1) throw new Error("Expected deferred normal task to run on next frame");
    },

    async gesturePanPinchWheelBoundsAndKeyboard() {
      const preAb = new AbortController();
      preAb.abort();
      const pad = document.createElement("div");
      pad.style.cssText = "position:fixed;left:0;top:0;width:240px;height:160px;";
      document.body.append(pad);
      for (const badGesture of [
        () => gesture(/** @type {any} */ (null), {}),
        () => gesture(/** @type {any} */ ({}), {}),
        () => gesture(pad, {}, /** @type {any} */ ({ pinchMode: "bogus" })),
        () => gesture(pad, {}, { zoomBounds: { min: -1, max: 2 } }),
        () => gesture(pad, {}, { zoomBounds: { min: 0, max: 0 } }),
        () => gesture(pad, {}, { zoomBounds: { min: 4, max: 2 } }),
        () =>
          gesture(
            pad,
            {},
            {
              zoomBounds: { min: Number.POSITIVE_INFINITY, max: Number.POSITIVE_INFINITY },
            },
          ),
      ]) {
        let gThrew = false;
        try {
          badGesture();
        } catch (e) {
          gThrew = e instanceof Error;
        }
        assertEq(gThrew, true, "invalid gesture config throws");
      }
      gesture(pad, {}, { zoomBounds: { min: 0.5 } })();
      gesture(pad, {}, { zoomBounds: { max: 2 } })();
      const noMoveDispose = gesture(pad, { onPan() {} });
      pad.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 77, clientX: 20, clientY: 20 }),
      );
      pad.dispatchEvent(
        new WheelEvent("wheel", { deltaX: 12, clientX: 20, clientY: 20, cancelable: true }),
      );
      pad.dispatchEvent(
        new WheelEvent("wheel", { deltaX: 12, clientX: 22, clientY: 20, cancelable: true }),
      );
      await raf();
      noMoveDispose();
      gesture(pad, {}, { signal: preAb.signal })();

      let activated = 0;
      let moves = 0;
      let leaves = 0;
      let resets = 0;
      /** @type {string[]} */
      const keys = [];
      /** @type {Array<any>} */
      const pans = [];
      /** @type {Array<any>} */
      const zooms = [];

      const ctrl = new AbortController();
      const dispose = gesture(
        pad,
        {
          onActivate: () => {
            activated += 1;
          },
          onMove: () => {
            moves += 1;
          },
          onLeave: () => {
            leaves += 1;
          },
          onReset: () => {
            resets += 1;
          },
          onKey: (e) => keys.push(e.key),
          onPan: (pn) => pans.push(pn),
          onZoom: (zm) => zooms.push(zm),
        },
        {
          signal: ctrl.signal,
          wheelPan: true,
          deadzone: 2,
          stopPropagation: true,
          bounds: { inset: 10, maxX: 80, maxY: 60, follow: "pan" },
          pinchMode: "all",
          zoomBounds: { min: 0.5, max: 2.5 },
        },
      );

      pad.style.width = "260px";
      await raf();

      pad.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 1,
          pointerType: "mouse",
          buttons: 1,
          clientX: 50,
          clientY: 50,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          pointerType: "mouse",
          buttons: 1,
          clientX: 80,
          clientY: 70,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 1,
          pointerType: "mouse",
          buttons: 0,
          clientX: 85,
          clientY: 75,
          bubbles: true,
        }),
      );
      await raf();
      pad.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, bubbles: true }));

      pad.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 2, clientX: 50, clientY: 50, bubbles: true }),
      );
      pad.dispatchEvent(new PointerEvent("pointerup", { pointerId: 2, bubbles: true }));

      for (const [id, x, y] of [
        [10, 60, 60],
        [11, 120, 60],
        [12, 90, 90],
      ]) {
        pad.dispatchEvent(
          new PointerEvent("pointerdown", {
            pointerId: id,
            pointerType: "touch",
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
      }
      for (const [id, x, y] of [
        [12, 95, 95],
        [10, 45, 50],
        [11, 145, 80],
      ]) {
        pad.dispatchEvent(
          new PointerEvent("pointermove", {
            pointerId: id,
            pointerType: "touch",
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
      }
      await raf();
      pad.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 10, bubbles: true }));
      pad.dispatchEvent(new PointerEvent("pointerup", { pointerId: 11, bubbles: true }));

      pad.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -80,
          ctrlKey: true,
          shiftKey: true,
          cancelable: true,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new WheelEvent("wheel", {
          deltaY: -100,
          ctrlKey: true,
          deltaMode: 1,
          cancelable: true,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new WheelEvent("wheel", {
          deltaX: 15,
          deltaY: 10,
          deltaMode: 2,
          cancelable: true,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new WheelEvent("wheel", {
          deltaX: 0,
          deltaY: 20,
          shiftKey: true,
          cancelable: true,
          bubbles: true,
        }),
      );
      await raf();

      pad.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 95,
          pointerType: "mouse",
          button: 2,
          clientX: 60,
          clientY: 60,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 96,
          pointerType: "mouse",
          button: 0,
          buttons: 1,
          clientX: 40,
          clientY: 40,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new PointerEvent("pointermove", {
          pointerId: 96,
          pointerType: "mouse",
          button: 0,
          buttons: 1,
          clientX: 65,
          clientY: 55,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 96,
          pointerType: "mouse",
          button: 0,
          clientX: 65,
          clientY: 55,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      pad.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 9,
          pointerType: "touch",
          clientX: 50,
          clientY: 50,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 9,
          pointerType: "touch",
          clientX: 50,
          clientY: 50,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 9,
          pointerType: "touch",
          clientX: 52,
          clientY: 51,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: 9,
          pointerType: "touch",
          clientX: 52,
          clientY: 51,
          bubbles: true,
        }),
      );
      pad.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      pad.dispatchEvent(new PointerEvent("pointerleave"));
      pad.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
      dispose();

      const pad2 = document.createElement("div");
      pad2.style.cssText = "position:fixed;left:0;top:0;width:200px;height:120px;";
      document.body.append(pad2);
      const d2 = gesture(
        pad2,
        { onPan: (pn) => pans.push(pn), onZoom: (zm) => zooms.push(zm) },
        { bounds: { follow: "pointer", inset: 8 }, pinchMode: "rotate", allowDefaultWheel: true },
      );
      // Coalesce multiple pointermoves + wheels in the SAME frame (hits pendingPan / pendingZoom accumulation)
      pad2.dispatchEvent(new PointerEvent("pointermove", { clientX: 140, clientY: 80 }));
      pad2.dispatchEvent(new PointerEvent("pointermove", { clientX: 175, clientY: 105 }));
      pad2.dispatchEvent(new WheelEvent("wheel", { deltaX: 25, deltaY: 2 }));
      pad2.dispatchEvent(new WheelEvent("wheel", { deltaX: 0, deltaY: 30, shiftKey: true }));
      pad2.dispatchEvent(new WheelEvent("wheel", { deltaY: -80, ctrlKey: true, shiftKey: true }));
      pad2.dispatchEvent(
        new WheelEvent("wheel", { deltaX: 90, deltaY: 10, metaKey: true, shiftKey: true }),
      );
      await raf();
      d2();

      // pinchMode: "zoom" + angle wraparound across +/-PI boundary + unbounded pan coalescing
      const pad3 = document.createElement("div");
      pad3.style.cssText = "position:fixed;left:0;top:0;width:220px;height:140px;";
      document.body.append(pad3);
      const d3 = gesture(
        pad3,
        { onPan: (pn) => pans.push(pn), onZoom: (zm) => zooms.push(zm) },
        { pinchMode: "zoom" },
      );
      // Start near +179 deg (p0 right, p1 left-down), cross to -179 deg (p1 left-up), then back -> hits da < -PI and da > PI
      pad3.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 31, clientX: 150, clientY: 70 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 32, clientX: 50, clientY: 72 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 32, clientX: 40, clientY: 68 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 32, clientX: 30, clientY: 74 }),
      );
      await raf();
      pad3.dispatchEvent(new PointerEvent("pointerup", { pointerId: 31 }));
      pad3.dispatchEvent(new PointerEvent("pointerup", { pointerId: 32 }));
      // Unbounded multi-event pan coalescing in a single frame
      pad3.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 33, clientX: 50, clientY: 50, buttons: 1 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 33, clientX: 70, clientY: 60, buttons: 1 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 33, clientX: 95, clientY: 80, buttons: 1 }),
      );
      await raf();
      // Vertical-only pan & wheel (dx === 0, dy !== 0) for gesture.js branch closure
      pad3.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 34, clientX: 50, clientY: 50, buttons: 1 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 34, clientX: 50, clientY: 85, buttons: 1 }),
      );
      pad3.dispatchEvent(
        new WheelEvent("wheel", { deltaX: 0, deltaY: 30, cancelable: true, bubbles: true }),
      );
      await raf();
      pad3.dispatchEvent(new PointerEvent("pointerup", { pointerId: 34 }));

      // Default pinchMode, zero-delta wheel (L344), deadzone pointermove (L176), wheelPan preventDefault (L380)
      const d4 = gesture(pad3, { onPan: (pn) => pans.push(pn) }, { wheelPan: true, deadzone: 6 });
      pad3.dispatchEvent(new WheelEvent("wheel", { deltaX: 0, deltaY: 0, cancelable: true }));
      pad3.dispatchEvent(new WheelEvent("wheel", { deltaX: 12, deltaY: 0, cancelable: true }));
      pad3.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 40, clientX: 50, clientY: 50, buttons: 1 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 40, clientX: 51, clientY: 51, buttons: 1 }),
      );
      pad3.dispatchEvent(new PointerEvent("pointerup", { pointerId: 40 }));
      await raf();
      d4();

      // queueZoom no-op (pinchMode:"rotate" + ctrlKey wheel -> L146), vertical follow:"pointer" (L276)
      const dRot = gesture(
        pad3,
        { onPan: (pn) => pans.push(pn), onZoom: (zm) => zooms.push(zm) },
        { pinchMode: "rotate", bounds: { follow: "pointer", inset: 4 } },
      );
      pad3.dispatchEvent(new WheelEvent("wheel", { deltaY: -60, ctrlKey: true, cancelable: true }));
      pad3.dispatchEvent(new PointerEvent("pointermove", { clientX: 110, clientY: 60 }));
      pad3.dispatchEvent(new PointerEvent("pointermove", { clientX: 110, clientY: 95 }));
      // Default horizontal wheel (wheelPan:false, allowDefaultWheel:false -> L380)
      pad3.dispatchEvent(new WheelEvent("wheel", { deltaX: 24, deltaY: 0, cancelable: true }));
      await raf();
      dRot();

      // Vertical-only 2-finger pinch pan (mdx === 0, mdy !== 0 -> L243)
      pad3.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 41, clientX: 80, clientY: 50 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 42, clientX: 140, clientY: 50 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 41, clientX: 80, clientY: 70 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 42, clientX: 140, clientY: 70 }),
      );
      await raf();
      pad3.dispatchEvent(new PointerEvent("pointerup", { pointerId: 41 }));
      pad3.dispatchEvent(new PointerEvent("pointerup", { pointerId: 42 }));

      // Detached 0x0 element (L18-19), missing getBoundingClientRect (L166, L214, L348),
      // minZoom:0 clamp (L139), and abort while flush is scheduled (L67)
      const detachedPad = document.createElement("div");
      Object.defineProperty(detachedPad, "getBoundingClientRect", {
        configurable: true,
        value: undefined,
      });
      const flAc = new AbortController();
      const dDet = gesture(
        detachedPad,
        { onMove: () => {}, onZoom: () => {} },
        { signal: flAc.signal, zoomBounds: { min: 0, max: 2 } },
      );
      detachedPad.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 71, clientX: 10, clientY: 10 }),
      );
      detachedPad.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 71, clientX: 20, clientY: 20 }),
      );
      detachedPad.dispatchEvent(
        new WheelEvent("wheel", { deltaY: 500, ctrlKey: true, cancelable: true }),
      );
      flAc.abort();
      await raf();
      dDet();

      // Sub-deadzone horizontal wheel & wheelPan, 0-delta Ctrl/Ctrl+Shift wheel,
      // and synchronous abort inside onActivate -> hits remaining gesture.js branches (>= 95%)
      const subAc = new AbortController();
      const dSub = gesture(
        pad3,
        {
          onActivate: () => {
            // Abort only when pointerId === 88
          },
          onPan: () => {},
          onZoom: () => {},
        },
        { signal: subAc.signal, deadzone: 10, wheelPan: false },
      );
      // 0-delta Ctrl+Shift+Wheel (deg === 0 -> L358 false) & 0-delta Ctrl+Wheel (factor === 1 -> L365 false)
      pad3.dispatchEvent(
        new WheelEvent("wheel", {
          deltaX: 0,
          deltaY: 0,
          ctrlKey: true,
          shiftKey: true,
          cancelable: true,
        }),
      );
      pad3.dispatchEvent(
        new WheelEvent("wheel", { deltaX: 0, deltaY: 0, ctrlKey: true, cancelable: true }),
      );
      // Sub-deadzone horizontal wheel (Math.abs(delta) < deadzone -> L379 false)
      pad3.dispatchEvent(new WheelEvent("wheel", { deltaX: 3, deltaY: 0, cancelable: true }));
      dSub();

      const dSubWp = gesture(pad3, {}, { deadzone: 10, wheelPan: true });
      // Sub-deadzone wheelPan (Math.hypot(dx, dy) < deadzone -> L372 false)
      pad3.dispatchEvent(new WheelEvent("wheel", { deltaX: 2, deltaY: 2, cancelable: true }));
      // Flush without handlers (onZoom/onPan/onMove undefined branches at L68, L76, L78)
      pad3.dispatchEvent(new WheelEvent("wheel", { deltaX: 30, deltaY: 0, cancelable: true }));
      pad3.dispatchEvent(new WheelEvent("wheel", { deltaY: -80, ctrlKey: true, cancelable: true }));
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 81, clientX: 40, clientY: 40 }),
      );
      await raf();
      dSubWp();

      // Zero-delta drag, zero-midpoint-shift pinch, zero-delta wheelPan (deadzone: 0), and maxZoom: 0 (L139 : 1)
      const dZero = gesture(
        pad3,
        { onPan: () => {}, onZoom: () => {} },
        { deadzone: 0, wheelPan: true, zoomBounds: { min: 0, max: 2 } },
      );
      // 1-finger 0-delta move (dx === 0 && dy === 0 with deadzone 0 -> L261 RHS false)
      pad3.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 92, clientX: 60, clientY: 60, buttons: 1 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 92, clientX: 60, clientY: 60, buttons: 1 }),
      );
      pad3.dispatchEvent(new PointerEvent("pointerup", { pointerId: 92 }));
      // 2-finger symmetric pinch around fixed midpoint (mdx === 0 && mdy === 0 -> L243 RHS false, plus maxZoom:0 -> L139 : 1)
      pad3.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 93, clientX: 80, clientY: 60 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointerdown", { pointerId: 94, clientX: 120, clientY: 60 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 93, clientX: 70, clientY: 60 }),
      );
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 94, clientX: 130, clientY: 60 }),
      );
      //Wait: move both symmetrically in a 2nd step or 0-delta move on 94 so midpoint doesn't move!
      pad3.dispatchEvent(
        new PointerEvent("pointermove", { pointerId: 94, clientX: 130, clientY: 60 }),
      );
      pad3.dispatchEvent(new PointerEvent("pointerup", { pointerId: 93 }));
      pad3.dispatchEvent(new PointerEvent("pointerup", { pointerId: 94 }));
      // wheelPan: true with deadzone: 0 and deltaX=0, deltaY=0 -> L372 RHS false
      pad3.dispatchEvent(new WheelEvent("wheel", { deltaX: 0, deltaY: 0, cancelable: true }));
      await raf();
      dZero();

      // pointerup on unknown pointerId (early return guard)
      pad3.dispatchEvent(new PointerEvent("pointerup", { pointerId: 999 }));
      d3();
      pad3.remove();
      pad.remove();
      pad2.remove();

      assertEq(activated >= 3, true);
      assertEq(moves >= 1, true);
      assertEq(leaves, 1);
      assertEq(resets >= 2, true);
      assertEq(keys[0], "ArrowRight");
      assertEq(pans.length >= 3, true);
      assertEq(zooms.length >= 2, true);
    },
  };
}

/** @param {typeof import("../src/lmnop.js")} deps */
function lmnBrowserUnit({ lmn, op }) {
  /**
   * @param {unknown} actual
   * @param {unknown} expected
   * @param {string} [msg]
   */
  const assertEq = (actual, expected, msg = "") => {
    if (!Object.is(actual, expected)) {
      throw new Error(`Assertion failed (${msg}): ${String(actual)} !== ${String(expected)}`);
    }
  };

  return {
    async sourceValidationAndBatchGuards() {
      const literalUndefinedTag = lmn("undefined", null, "valid-tag");
      assertEq(literalUndefinedTag.tagName, "UNDEFINED", "literal undefined tag");

      for (const bad of [undefined, null, "", "   ", 123, true, {}, Symbol("bad"), () => {}]) {
        let threw = false;
        try {
          lmn(/** @type {any} */ (bad));
        } catch (e) {
          threw = e instanceof TypeError;
        }
        assertEq(threw, true, "bad source must throw TypeError");
      }

      let emptyDoCalls = 0;
      const emptyBatch = lmn(
        /** @type {Element[]} */ ([]),
        {
          do() {
            emptyDoCalls += 1;
          },
        },
        "ignored",
      );
      assertEq(Array.isArray(emptyBatch) && emptyBatch.length === 0, true, "empty batch []");
      assertEq(emptyDoCalls, 0, "do() skipped on empty batch");

      let badBatchThrew = false;
      try {
        lmn(/** @type {any} */ ([lmn("span"), null]));
      } catch (e) {
        badBatchThrew = e instanceof TypeError;
      }
      assertEq(badBatchThrew, true, "batch with null element throws TypeError");
    },

    async symbolAttrsTextNodeReuseAndEventTeardown() {
      const icon = lmn("#icon-bolt", { class: "ic", width: 16 });
      const symEl = /** @type {Element} */ (document.getElementById("icon-bolt"));
      assertEq(lmn(symEl).tagName.toLowerCase(), "svg");
      assertEq(icon.namespaceURI, "http://www.w3.org/2000/svg");
      assertEq(icon.querySelector("use")?.getAttribute("href"), "#icon-bolt");

      let clicks = 0;
      await op(
        { key: "dom-card", state: { active: true, count: 1 } },
        async ({ state, signal, bind }) => {
          const card = /** @type {HTMLElement} */ (
            lmn(
              "div",
              {
                id: "c1",
                class: "base",
                "data-ready": true,
                "data-skip": false,
                do({ on, fx, evt }) {
                  const off = on(
                    "click",
                    () => {
                      clicks += 1;
                    },
                    { signal },
                  );
                  fx(/** @type {any} */ (null))();
                  let fxRan = 0;
                  const runFx = fx(() => {
                    fxRan += 1;
                  });
                  runFx();
                  runFx();
                  assertEq(fxRan, 1, "fx cleanup is idempotent");
                  let customDetail = "";
                  const offCustom = on("ping", (e) => {
                    customDetail = /** @type {CustomEvent} */ (e).detail;
                  });
                  evt("ping", "pong");
                  assertEq(customDetail, "pong", "evt dispatches CustomEvent");
                  offCustom();
                  return () => off();
                },
              },
              "init",
            )
          );

          const firstTextNode = card.firstChild;
          lmn(card, null, "mutated");
          lmn([card], null, "mutated");
          assertEq(card.firstChild === firstTextNode, true, "reused TextNode");
          assertEq(card.textContent, "mutated");

          const multiChild = lmn("div", null, [lmn("span", null, "a"), lmn("span", null, "b")]);
          lmn(multiChild, null, "collapsed");
          assertEq(multiChild.textContent, "collapsed");
          lmn(multiChild, null, [lmn("b", null, "replaced-node")]);
          assertEq(multiChild.firstElementChild?.tagName, "B");

          bind(
            () => !state.active,
            (hidden) => lmn(card, { hidden }),
          );
          card.click();
          assertEq(clicks, 1);
          state.active = false;
          await Promise.resolve();
          assertEq(card.hasAttribute("hidden"), true);

          await op({ key: "dom-card" });
          card.click();
          assertEq(clicks, 1, "aborted listener detached");
          let lateFx = 0;
          lmn(card, {
            do({ fx }) {
              lmn.dispose(card);
              fx(() => {
                lateFx += 1;
              })();
            },
          });
          assertEq(lateFx, 1, "fx after abort runs immediately");
          lmn.dispose(card);
        },
      );
    },

    async markupCloningAndSlotMaps() {
      const heroA = lmn('<section class="hero">hi</section>');
      const heroB = lmn('<section class="hero">hi</section>', { class: "override" });
      assertEq(heroA.tagName, "SECTION");
      assertEq(lmn("<x-item>hi</x-item>").tagName, "X-ITEM");
      assertEq(heroB.getAttribute("class"), "override");

      const topTpl1 = lmn(
        '<template><article class="t"><h3 class="hd" data-lmn="h"></h3></article></template>',
        null,
        { h: "One" },
      );
      const topTpl2 = lmn(
        '<template><article class="t"><h3 class="hd" data-lmn="h"></h3></article></template>',
        null,
        { h: "Two" },
      );
      assertEq(topTpl1.tagName, "ARTICLE");
      assertEq(topTpl1.querySelector("h3.hd")?.textContent, "One");
      assertEq(topTpl1.querySelector("[data-lmn]"), null);
      assertEq(topTpl2.querySelector("h3.hd")?.textContent, "Two");

      const nullProtoSlots = Object.assign(Object.create(null), {
        "item-1": "ok1-",
        'a"b\\c': "ok2",
        nonExistentSlot: "harmless",
      });
      const escapedSlots = lmn(
        '<div data-lmn="self-root"><span class="s1" data-lmn="item-1"></span><span class="s2" data-lmn="a&quot;b\\c"></span></div>',
        null,
        nullProtoSlots,
      );
      assertEq(escapedSlots.getAttribute("data-lmn"), "self-root");
      assertEq(escapedSlots.querySelector(".s1")?.textContent, "ok1-");
      assertEq(escapedSlots.querySelector(".s2")?.textContent, "ok2");

      const nestedSlots = lmn(
        '<div><section class="out" data-lmn="outer"><span data-lmn="inner"></span></section></div>',
        null,
        { inner: "first", outer: "overwritten" },
      );
      assertEq(nestedSlots.querySelector(".out")?.textContent, "overwritten");

      let combinedSeen = "";
      lmn(
        '<div><h4 data-lmn="a"></h4><p data-lmn="b"></p></div>',
        {
          do({ slots: { a, b } }) {
            combinedSeen = `${a[0].textContent}:${b.length}`;
            lmn(b, null, "from-do");
          },
        },
        { a: "from-map" },
      );
      assertEq(combinedSeen, "from-map:1");
      let liveSlotSeen = "";
      lmn(lmn("div", null, [lmn("span", { "data-lmn": "k" }, "v")]), {
        do({ slots: { k } }) {
          liveSlotSeen = k[0].textContent ?? "";
        },
      });
      assertEq(liveSlotSeen, "v");
    },

    async batchCloningAndSvgTableNamespaces() {
      const bCard1 = lmn('<div><span class="slot" data-lmn="badge"></span></div>');
      const bCard2 = lmn('<div><span class="slot" data-lmn="badge"></span></div>');
      const sharedBadge = lmn("b", { class: "pill" }, "NEW");
      lmn([bCard1, bCard2], { "data-batch-slot": true }, { badge: sharedBadge });
      assertEq(bCard1.querySelector("span.slot > b.pill")?.textContent, "NEW");
      assertEq(bCard2.querySelector("span.slot > b.pill")?.textContent, "NEW");
      assertEq(bCard1.querySelector("b.pill") !== bCard2.querySelector("b.pill"), true);

      const dupChip = lmn("i", null, "dup");
      const dupHost = lmn("div", null, [dupChip, dupChip]);
      assertEq(dupHost.querySelectorAll("i").length, 2);
      assertEq(dupHost.children[0] !== dupHost.children[1], true);

      const svg1 = lmn('<svg viewBox="0 0 10 10"><path d="M0 0"/></svg>');
      const svg2 = lmn('<svg viewBox="0 0 10 10"><path d="M0 0"/></svg>');
      assertEq(svg1.namespaceURI, "http://www.w3.org/2000/svg");
      assertEq(svg2.tagName.toLowerCase(), "svg");

      for (const tag of [
        "linearGradient",
        "clipPath",
        "foreignObject",
        "animate",
        "animateTransform",
        "animateMotion",
        "feGaussianBlur",
        "feDropShadow",
        "feMerge",
        "feMergeNode",
      ]) {
        const sNode = lmn(tag, { id: tag });
        assertEq(sNode.namespaceURI, "http://www.w3.org/2000/svg", `SVG NS for ${tag}`);
      }

      assertEq(lmn("<tr><td>A</td><td>B</td></tr>").tagName, "TR");
      assertEq(lmn("<td>cell</td>").tagName, "TD");
      assertEq(lmn("<tbody><tr><th>H</th></tr></tbody>").tagName, "TBODY");
      assertEq(lmn('<col span="2">').tagName, "COL");

      const pair = lmn("#tpl-pair", null, { icon: [lmn("b", null, "*")] });
      assertEq(pair.querySelectorAll("i.ic > b").length, 2);
      assertEq(lmn("#tpl-mixed", null, "extra").tagName, "DIV");
      assertEq(
        lmn(
          '<b></b><i data-lmn="s"></i>',
          {
            do({ slots: s }) {
              void s;
            },
          },
          { s: "ok" },
        ).tagName,
        "DIV",
      );
      assertEq(
        lmn("<div><i>1</i></div>", null, [lmn("u", null, "2")]).querySelectorAll("u").length,
        1,
      );

      const singleFrag = document.createDocumentFragment();
      singleFrag.append(document.createTextNode("  "), lmn("p", null, "frag-p"));
      assertEq(lmn(singleFrag, { "data-f": true }).tagName, "P");

      const multiFrag = document.createDocumentFragment();
      multiFrag.append(lmn("i", null, "1"), lmn("i", null, "2"));
      assertEq(lmn(multiFrag).tagName, "DIV");

      const singleArr = lmn([lmn("span")], { "data-one": true }, "uno");
      assertEq(singleArr.length, 1);
      const multiArr = lmn([lmn("span"), lmn("span")], { "data-two": true }, [
        lmn("em", null, "x"),
      ]);
      assertEq(multiArr[0].firstChild !== multiArr[1].firstChild, true);

      let missingThrew = false;
      try {
        lmn("#does-not-exist");
      } catch {
        missingThrew = true;
      }
      assertEq(missingThrew, true);

      for (let i = 0; i < 505; i += 1) {
        assertEq(lmn(`<i>${i}</i>`).textContent, String(i));
      }
    },

    async shimmerHydrationAndCrossRealmIframe() {
      await op({ key: "shimmer" }, ({ track }) => {
        const card = lmn("#shimmer-card", {
          do({ el, slots: { thumb, title, price } }) {
            assertEq(thumb[0].hasAttribute("data-lmn"), false, "data-lmn consumed");
            track(
              Promise.resolve().then(() => {
                lmn(thumb, { src: "/kopi.webp" });
                lmn(title, null, "Kopi Susu");
                lmn(price, null, "Rp 18.000");
                lmn(el, { "data-loading": false });
              }),
            );
          },
        });
        document.body.appendChild(card);
      });

      const abortCtrl = new AbortController();
      lmn("div", {
        async do() {
          await new Promise((_, rej) => {
            abortCtrl.signal.addEventListener("abort", () =>
              rej(new DOMException("aborted", "AbortError")),
            );
          });
        },
      });
      abortCtrl.abort();
      await Promise.resolve();

      let preHydrateTitle = "";
      const hydratedEl = lmn("#hydrated-card-1", {
        "data-hydrated": true,
        do({ slots: { title, price } }) {
          preHydrateTitle = title[0].textContent ?? "";
          lmn(price, null, "Rp 16.000");
        },
      });
      assertEq(preHydrateTitle, "Kopi Tubruk");
      assertEq(hydratedEl.querySelector("[data-lmn]"), null);
      assertEq(hydratedEl.querySelector("span")?.textContent, "Rp 16.000");

      const frame = /** @type {HTMLIFrameElement} */ (document.getElementById("sandbox-frame"));
      if (frame.contentDocument?.readyState !== "complete") {
        await new Promise((r) => frame.addEventListener("load", r, { once: true }));
      }
      const fDoc = /** @type {Document} */ (frame.contentDocument);
      const frameTarget = /** @type {Element} */ (fDoc.getElementById("frame-box"));
      const frameTarget2 = /** @type {Element} */ (fDoc.getElementById("frame-box-2"));
      assertEq(frameTarget instanceof window.Element, false);
      lmn(
        [frameTarget, frameTarget2],
        { "data-frame-hydrated": "yes" },
        { label: lmn("b", null, "CrossRealm") },
      );
      assertEq(frameTarget.querySelector("span > b")?.textContent, "CrossRealm");
      assertEq(frameTarget2.querySelector("span > b")?.textContent, "CrossRealm");
      assertEq(frameTarget2.querySelector("b")?.ownerDocument === fDoc, true);

      const fTpl = /** @type {HTMLTemplateElement} */ (fDoc.getElementById("frame-tpl"));
      const clonedInFrame = lmn(fTpl, { "data-ok": true });
      assertEq(clonedInFrame.ownerDocument === fDoc, true);
    },

    async keyedListReconciler() {
      let badThrew = false;
      try {
        lmn.list(
          /** @type {any} */ (null),
          [],
          (x) => x,
          () => lmn("li"),
        );
      } catch (e) {
        badThrew = e instanceof TypeError;
      }
      assertEq(badThrew, true, "lmn.list null parent throws TypeError");
      let dupThrew = false;
      try {
        lmn.list(
          lmn("ul"),
          [{ id: 1 }, { id: 1 }],
          (x) => x.id,
          () => lmn("li"),
        );
      } catch {
        dupThrew = true;
      }
      assertEq(dupThrew, true, "lmn.list duplicate keys throw Error");

      const ul = lmn("ul", null, "seed");
      /** @param {{ id: number, v: string }} it */
      const mk = (it) => lmn("li", { "data-id": it.id }, it.v);
      /** @param {Element} el @param {{ id: number, v: string }} it */
      const upd = (el, it) => {
        lmn(el, null, it.v);
      };
      const keyOf = (/** @type {{ id: number }} */ it) => it.id;

      // Fresh mount (clears seed text)
      const rowA = { id: 1, v: "a" };
      const rowB = { id: 2, v: "b" };
      const rowC = { id: 3, v: "c" };
      const rowD = { id: 4, v: "d" };
      lmn.list(ul, [rowA, rowB, rowC, rowD], keyOf, mk, upd);
      const n1 = ul.children[0];
      const n2 = ul.children[1];
      const n4 = ul.children[3];
      assertEq(ul.textContent, "abcd");

      // 2-node outer swap with interior mismatch ([4, 3, 2, 1]) + prefix/suffix 2-swap ([1, 4, 3, 2])
      lmn.list(ul, [rowD, rowC, rowB, rowA], keyOf, mk, upd);
      assertEq(ul.textContent, "dcba");
      lmn.list(ul, [rowA, { id: 4, v: "D" }, rowC, { id: 2, v: "B" }], keyOf, mk, upd);
      assertEq(ul.textContent, "aDcB");
      assertEq(ul.children[0] === n1 && ul.children[1] === n4 && ul.children[3] === n2, true);

      // Pure insertion in middle
      lmn.list(
        ul,
        [rowA, { id: 4, v: "D" }, { id: 5, v: "e" }, rowC, { id: 2, v: "B" }],
        keyOf,
        mk,
        upd,
      );
      assertEq(ul.textContent, "aDecB");

      // Pure removal from middle
      lmn.list(ul, [rowA, rowC, { id: 2, v: "B" }], keyOf, mk, upd);
      assertEq(ul.textContent, "acB");

      // General LIS reorder + new insertion + removal
      lmn.list(
        ul,
        [
          { id: 2, v: "b2" },
          { id: 6, v: "f" },
          { id: 1, v: "a2" },
          { id: 7, v: "g" },
          { id: 3, v: "c2" },
        ],
        keyOf,
        mk,
        upd,
      );
      assertEq(ul.textContent, "b2fa2gc2");
      assertEq(ul.children[2] === n1, true, "reused keyed node across LIS");

      // Reverse order LIS binary-search path ([3, 1, 7, 6, 2])
      lmn.list(
        ul,
        [
          { id: 3, v: "c3" },
          { id: 1, v: "a3" },
          { id: 7, v: "g2" },
          { id: 6, v: "f2" },
          { id: 2, v: "b3" },
        ],
        keyOf,
        mk,
        upd,
      );
      assertEq(ul.textContent, "c3a3g2f2b3");

      // Complete disjoint replacement fast-path (reusedCount === 0)
      lmn.list(
        ul,
        [
          { id: 10, v: "x" },
          { id: 11, v: "y" },
        ],
        keyOf,
        mk,
        upd,
      );
      assertEq(ul.textContent, "xy");

      // 2-item swap fast-path (dom.js L793-799) & array do:[fn1, fn2] (dom.js L377)
      lmn.list(ul, [rowA, rowB], keyOf, mk, upd);
      lmn.list(
        ul,
        [
          { id: 2, v: "B" },
          { id: 1, v: "A" },
        ],
        keyOf,
        mk,
        upd,
      );
      assertEq(ul.textContent, "BA");
      // 3-item outer swap with updated interior item -> hits dom.js L791-799
      lmn.list(ul, [rowA, rowB, rowC], keyOf, mk, upd);
      lmn.list(ul, [rowC, { id: 2, v: "B2" }, rowA], keyOf, mk, upd);
      assertEq(ul.textContent, "cB2a");
      // Non-AbortError rejection in async do() -> hits dom.js L360
      window.addEventListener("unhandledrejection", (e) => e.preventDefault(), { once: true });
      lmn("div", {
        async do() {
          throw new Error("do-non-abort");
        },
      });
      await Promise.resolve();
      let multiDo = 0;
      lmn("div", {
        do: [
          () => {
            multiDo += 1;
          },
          () => {
            multiDo += 1;
          },
        ],
      });
      assertEq(multiDo, 2);

      // LIS binary-search mid+1 & unused removal (lmn.js L707, L710, L905)
      lmn.list(
        ul,
        [1, 2, 3, 4, 5, 6].map((id) => ({ id, v: String(id) })),
        keyOf,
        mk,
        upd,
      );
      lmn.list(
        ul,
        [5, 2, 6, 3, 4, 1].map((id) => ({ id, v: String(id) })),
        keyOf,
        mk,
        upd,
      );
      lmn.list(
        ul,
        [2, 9, 3].map((id) => ({ id, v: String(id) })),
        keyOf,
        mk,
        upd,
      );
      // Template cache hit (L221), numeric/null children (L254, L283, L294), empty announce (L998)
      const dupTpl = /** @type {HTMLTemplateElement} */ (document.getElementById("tpl-pair"));
      lmn(dupTpl);
      lmn(dupTpl);
      lmn("span", null, 42);
      lmn("span", null, /** @type {any} */ (null));

      // Empty clear
      lmn.list(ul, [], keyOf, mk, upd);
      assertEq(ul.children.length, 0);
    },

    async defineAndAnnounce() {
      lmn.define("x-dom-probe");
      lmn.define("x-dom-probe");

      let tornDown = 0;
      const probe = /** @type {any} */ (document.createElement("x-dom-probe"));
      probe._teardown = () => {
        tornDown += 1;
      };
      const wrap = document.createElement("div");
      document.body.append(probe, wrap);
      wrap.append(probe);
      await Promise.resolve();
      assertEq(tornDown, 0, "reparenting does not trigger _teardown");

      wrap.remove();
      await Promise.resolve();
      assertEq(tornDown, 1, "genuine removal triggers _teardown");

      lmn.announce("first polite", { cooldown: 5000 });
      lmn.announce("throttled polite", { cooldown: 5000 });
      lmn.announce("urgent alert", { politeness: "assertive" });
      lmn.announce("urgent alert 2", { politeness: "assertive" });
      await Promise.resolve();

      const polite = document.querySelector('[aria-live="polite"]');
      const assertive = document.querySelector('[aria-live="assertive"]');
      assertEq(polite?.textContent, "first polite", "polite live region updated");
      assertEq(assertive?.textContent, "urgent alert 2", "assertive live region updated");
      lmn.announce("");
    },

    async consoleWarningsSerial() {
      /** @type {string[]} */
      const childWarnings = [];
      const prevWarn = console.warn;
      console.warn = (...a) => childWarnings.push(a.join(" "));
      let multiMarkup;
      let dateAsChild;
      try {
        multiMarkup = lmn(
          "<span>1</span><span>2</span>",
          null,
          /** @type {any} */ ([null, false, undefined, Symbol("sym"), new Map(), ["3"]]),
        );
        dateAsChild = lmn("p", null, /** @type {any} */ (new Date(0)));
        lmn(
          "div",
          /** @type {any} */ ({
            badObj: {},
            badFn: () => {},
            badSym: Symbol("a"),
            "invalid attr name": "1",
          }),
        );
      } finally {
        console.warn = prevWarn;
      }
      assertEq(multiMarkup.tagName, "DIV");
      assertEq(multiMarkup.childNodes.length, 8);
      assertEq(dateAsChild.childNodes.length, 1);
      assertEq(dateAsChild.textContent, "");
      assertEq(childWarnings.length, 10, "6 child warnings + 4 attr warnings");
    },
  };
}

test("lmnop (unit)", async (t) => {
  await t.test("op + ssr (Node)", async (t) => {
    await t.test(
      "positive: op EventTarget state, diamond batching, Object.is memo, 1-arg bind & child lifetimes",
      async () => {
        const parentAc = new AbortController();
        /** @type {string[]} */
        const renders = [];
        /** @type {string[]} */
        const pulses = [];
        let changeEvents = 0;
        let derivedRuns = 0;
        let effectLog = "";

        await op(
          {
            key: "profile-view",
            signal: parentAc.signal,
            state: { first: "Ada", last: "Lovelace", tab: "a" },
          },
          async ({ state, bind }) => {
            assert.equal(state instanceof EventTarget, true);
            assert.equal("first" in state, true);
            assert.equal("missing" in state, false);
            assert.deepEqual({ ...state }, { first: "Ada", last: "Lovelace", tab: "a" });

            bind(
              () => `${state.first} ${state.last}`,
              (full) => renders.push(full),
            );
            bind(
              () => state.tab === "z",
              () => {
                derivedRuns += 1;
              },
            );
            bind(() => {
              effectLog = `${state.tab}:${state.first}`;
            });

            assert.deepEqual(renders, ["Ada Lovelace"]);
            assert.equal(derivedRuns, 1);
            assert.equal(effectLog, "a:Ada");

            const onChange = () => {
              changeEvents += 1;
            };
            state.addEventListener("change:first", onChange, true);
            state.addEventListener("pulse", (e) => {
              pulses.push(/** @type {CustomEvent} */ (e).detail);
            });
            state.dispatchEvent(new CustomEvent("pulse", { detail: "p1" }));
            assert.deepEqual(pulses, ["p1"]);

            state.first = "Alan";
            state.first = "Alan";
            state.last = "Turing";
            state.tab = "b";
            await Promise.resolve();

            assert.deepEqual(renders, ["Ada Lovelace", "Alan Turing"]);
            assert.equal(derivedRuns, 1);
            assert.equal(effectLog, "b:Alan");
            assert.equal(changeEvents, 1);
            state.removeEventListener("change:first", onChange, true);

            state.tab = "z";
            await Promise.resolve();
            assert.equal(derivedRuns, 2);

            let childRenders = 0;
            await op({ key: "child-chip", state }, async ({ state: childState, abort }) => {
              await op({ key: "grand-chip" }, ({ state: lazyState, bind: childBind }) => {
                lazyState.prefix = "Dr.";
                childBind(
                  () => `${lazyState.prefix} ${childState.first}`,
                  () => {
                    childRenders += 1;
                  },
                );
              });
              assert.equal(childRenders, 1);
              abort("close-child");
            });

            state.first = "Katherine";
            await Promise.resolve();
            assert.equal(childRenders, 1);
          },
        );
        parentAc.abort();
      },
    );

    await t.test(
      "negative/edge: op unkeyed scopes, abort:false, keyed race cancellation, timeouts & errors",
      async () => {
        const [u1, u2] = await Promise.all([
          op(async () => new Promise((r) => setTimeout(() => r("u1"), 12))),
          op({ state: { v: 2 } }, async ({ state }) => `u${state.v}`),
        ]);
        assert.deepEqual([u1, u2], ["u1", "u2"]);

        const [na1, na2] = await Promise.all([
          op(
            { key: "shared-no-abort", abort: false },
            () => new Promise((r) => setTimeout(() => r("first"), 12)),
          ),
          op({ key: "shared-no-abort", abort: false }, async () => "second"),
        ]);
        assert.deepEqual([na1, na2], ["first", "second"]);

        const hanging = op(
          ({ signal }) => new Promise((r) => signal.addEventListener("abort", () => r("bye"))),
        );
        await op();
        assert.equal(await hanging, undefined);

        const dispatch = (
          /** @type {string} */ label,
          /** @type {number} */ ms,
          unabortable = false,
        ) =>
          op({ key: "search" }, ({ signal }) => {
            return new Promise((resolve, reject) => {
              const t = setTimeout(() => resolve(label), ms);
              if (!unabortable) {
                signal.addEventListener("abort", () => {
                  clearTimeout(t);
                  reject(new DOMException("Aborted", "AbortError"));
                });
              }
            });
          });

        const [r1, r2, r3] = await Promise.all([
          dispatch("s1", 30, true),
          dispatch("s2", 15, false),
          dispatch("s3", 2, false),
        ]);
        assert.deepEqual([r1, r2, r3], [undefined, undefined, "s3"]);

        const timedOut = await op(
          { key: "to", timeout: 12 },
          ({ signal }) =>
            new Promise((resolve) => {
              const t = setTimeout(() => resolve("late"), 80);
              signal.addEventListener("abort", () => clearTimeout(t));
            }),
        );
        assert.equal(timedOut, undefined);
        assert.equal(await op({ key: "to-ok", timeout: 200 }, async () => "fast"), "fast");

        const preAc = new AbortController();
        preAc.abort();
        assert.equal(await op({ signal: preAc.signal }, () => 1), undefined);

        const deadAc = new AbortController();
        await op({ signal: deadAc.signal, state: { v: 1 } }, ({ state, bind }) => {
          deadAc.abort();
          let ran = false;
          bind(
            () => state.v,
            () => {
              ran = true;
            },
          );
          assert.equal(ran, false);
        });

        assert.equal(
          await op({ key: "ab-throw" }, ({ abort, track }) => {
            abort();
            track(Promise.reject(new DOMException("late", "AbortError")));
            throw new Error("ignored-after-abort");
          }),
          undefined,
        );

        const joined = await op(({ track }) => {
          let flag = false;
          track(
            Promise.resolve().then(() => {
              flag = true;
            }),
          );
          return Promise.resolve().then(() => flag);
        });
        assert.equal(joined, true);

        await assert.rejects(
          () =>
            op(() => {
              throw new Error("sync-err");
            }),
          /sync-err/,
        );
        await assert.rejects(
          () =>
            op(async () => {
              throw new Error("async-err");
            }),
          /async-err/,
        );
        await assert.rejects(
          () =>
            op(({ track }) => {
              track(Promise.reject(new Error("tracked-boom")));
            }),
          /tracked-boom/,
        );
        await assert.rejects(() => op(/** @type {any} */ ("bad-opts")), TypeError);
        await assert.rejects(() => op(/** @type {any} */ ([]), () => 1), TypeError);
        await assert.rejects(() => op({ key: "k" }, /** @type {any} */ (123)), TypeError);
        await assert.rejects(() => op({ key: "" }, () => 1), TypeError);
        await assert.rejects(() => op({ key: /** @type {any} */ (42) }, () => 1), TypeError);
        await assert.rejects(() => op({ timeout: -5 }, () => 1), RangeError);
        await assert.rejects(() => op({ timeout: Number.NaN }, () => 1), RangeError);
        await assert.rejects(() => op({ timeout: /** @type {any} */ ("50") }, () => 1), RangeError);
      },
    );

    await t.test(
      "positive/negative: ssr source checks, SlotMap cloning, duplicate Node parity & async track()",
      async () => {
        assert.equal(String(ssr("undefined", null, "ok")), "<undefined>ok</undefined>");
        for (const bad of [undefined, null, "", "  ", 42, false, {}, Symbol("bad"), () => {}]) {
          assert.throws(() => ssr(/** @type {any} */ (bad)), TypeError);
        }

        assert.deepEqual(ssr([]), []);
        assert.throws(() => ssr(/** @type {any} */ ([ssr("span"), null])), TypeError);

        ssr.tpl(
          "product-card",
          '<template><!-- comment --><article class="card" data-base=\'1\' data-bare=yes><img data-lmn="img" /><h3 data-lmn="title"></h3><span data-lmn="price"></span><span data-lmn="price"></span></article></template>',
        );
        ssr.tpl("icon-star", '<symbol id="icon-star"><path d="M0 0"/></symbol>');

        let doRan = false;
        const card = ssr(
          "#product-card",
          {
            id: "c-42",
            "data-ssr": true,
            "data-skip": false,
            "data-q": '/a.webp?x=1&y="2"',
            do() {
              doRan = true;
            },
          },
          {
            title: 'Es <script>alert("1")</script>',
            price: [ssr("#icon-star", { class: "ic" }), " Rp 18.000"],
          },
        );
        assert.equal(doRan, false, "1-pass ssr ignores do()");

        const html = String(card);
        assert.match(
          html,
          /^<article class="card" data-base="1" data-bare="yes" id="c-42" data-ssr\b/,
        );
        assert.doesNotMatch(html, /data-skip/);
        assert.doesNotMatch(html, /<\/img>/);
        assert.match(
          html,
          /data-lmn="title">Es &lt;script&gt;alert\(&quot;1&quot;\)&lt;\/script&gt;<\/h3>/,
        );
        assert.match(
          html,
          /<svg aria-hidden="true" class="ic"><use href="#icon-star"><\/use><\/svg>/,
        );
        assert.equal(html.includes("Rp 18.000"), true);
        assert.match(html, /data-q="\/a\.webp\?x=1&amp;y=&quot;2&quot;"/);
        assert.doesNotMatch(html, /\bdo=/);

        const sCard1 = ssr('<div><span data-lmn="badge"></span></div>');
        const sCard2 = ssr('<div><span data-lmn="badge"></span></div>');
        const sBadge = ssr("b", null, "NEW");
        ssr([sCard1, sCard2], null, { badge: sBadge });
        assert.equal(String(sCard1), '<div><span data-lmn="badge"><b>NEW</b></span></div>');
        assert.equal(String(sCard2), '<div><span data-lmn="badge"><b>NEW</b></span></div>');

        const sDup = ssr("i", null, "x");
        assert.equal(String(ssr("div", null, [sDup, sDup])), "<div><i>x</i><i>x</i></div>");

        const cached1 = ssr(
          '<div class="box"><i class="ic" data-lmn="x"></i><i class="ic" data-lmn="x"></i></div>',
          null,
          { x: [ssr("b", null, "*")] },
        );
        const cached2 = ssr(
          '<div class="box"><i class="ic" data-lmn="x"></i><i class="ic" data-lmn="x"></i></div>',
        );
        assert.equal(
          String(cached1),
          '<div class="box"><i class="ic" data-lmn="x"><b>*</b></i><i class="ic" data-lmn="x"><b>*</b></i></div>',
        );
        assert.equal(
          String(cached2),
          '<div class="box"><i class="ic" data-lmn="x"></i><i class="ic" data-lmn="x"></i></div>',
        );

        assert.equal(String(ssr("<span>a</span>tail")), "<div><span>a</span>tail</div>");

        const child = ssr("em", null, "move-me");
        const p1 = ssr("div", null, [child]);
        const p2 = ssr("div", null, [child]);
        assert.equal(String(p1), "<div></div>");
        assert.equal(String(p2), "<div><em>move-me</em></div>");
        assert.equal(ssrLmn, ssr);
        const tree = { tag: "div", childNodes: [{ tag: "span", attr: "a", childNodes: [] }] };
        const paths = collectTargetPaths(
          tree,
          (/** @type {any} */ n) => Boolean(n.tag),
          (/** @type {any} */ n) => n.attr ?? null,
          true,
        );
        assert.equal(hopChildPath(tree, paths[0].path), tree.childNodes[0]);
        assert.equal(String(ssr(p1, null, "fast-one")), "<div>fast-one</div>");
        assert.equal(String(ssr([p1], null, "fast-arr")[0]), "<div>fast-arr</div>");

        const warnings = [];
        const origWarn = console.warn;
        console.warn = (...a) => warnings.push(a.join(" "));
        try {
          ssr(
            p2,
            null,
            /** @type {any} */ ([
              null,
              true,
              Symbol("s"),
              new Date(0),
              [ssr("u", null, "replaced")],
            ]),
          );
          ssr("div", { obj: {}, sym: Symbol("a"), "bad attr": "1" }, "");
        } finally {
          console.warn = origWarn;
        }
        assert.equal(String(p2), "<div><u>replaced</u></div>");
        assert.equal(/** @type {any} */ (p2).childNodes.length, 5);
        assert.equal(warnings.length, 7);

        const batch = ssr([ssr("span"), ssr("span")], { "data-b": true }, [ssr("i", null, "k")]);
        assert.equal(
          batch.map(String).join(""),
          "<span data-b><i>k</i></span><span data-b><i>k</i></span>",
        );

        ssr("div", {
          async do() {
            throw new DOMException("aborted", "AbortError");
          },
        });
        await Promise.resolve();

        ssr.tpl("#icon-star", null);
        assert.throws(() => ssr("#icon-star"), /not registered/);
      },
    );

    await t.test(
      "edge: seeded fuzz prototype-key safety and 200 concurrent lane storms",
      async () => {
        const rand = mulberry32(0x9e3779b9);
        await op({ state: { safe: 1 } }, async ({ state, bind }) => {
          let out = "";
          bind(() => {
            out = `${state.safe}:${state.constructor ?? ""}`;
          });
          Reflect.set(state, "__proto__", "p");
          Reflect.set(state, "constructor", "c");
          await Promise.resolve();
          assert.equal(/** @type {any} */ ({}).polluted, undefined);
          assert.equal(out, "1:c");
        });

        const lanes = ["a", "b", "c", "d"];
        /** @type {Record<string, number>} */
        const highest = { a: -1, b: -1, c: -1, d: -1 };
        let stale = 0;
        await Promise.all(
          Array.from({ length: 200 }, (_, seq) => {
            const lane = lanes[Math.floor(rand() * lanes.length)];
            return op({ key: `fz-${lane}` }, async ({ signal }) => {
              await new Promise((r) => {
                const t = setTimeout(r, Math.floor(rand() * 5));
                signal.addEventListener("abort", () => {
                  clearTimeout(t);
                  r(undefined);
                });
              });
              return seq;
            }).then((res) => {
              if (res !== undefined) {
                if (res < highest[lane]) stale += 1;
                highest[lane] = res;
              }
            });
          }),
        );
        await op();
        assert.equal(stale, 0);
      },
    );

    await t.test(
      "positive: standalone op.state, op.bind (dynamic re-track + dispose), op.untrack & deleteProperty",
      async () => {
        const rootAc = new AbortController();
        const scope = op.state({ window: "15m", lateKey: "v1" }, { signal: rootAc.signal });
        const paneAc = new AbortController();
        const pane = op.state({ unlocked: false, extra: "keep" }, { signal: paneAc.signal });
        const unguarded = op.state();

        let unguardedEvs = 0;
        unguarded.addEventListener(
          "change",
          () => {
            unguardedEvs += 1;
          },
          true,
        );
        unguarded.addEventListener("change:k", () => {});
        unguarded.k = 1;
        assert.equal(unguardedEvs, 1);

        let runs = 0;
        let observed = "";
        const dispose = op.bind(
          () => {
            runs += 1;
            const untrackRead = op.untrack(() => scope.window);
            observed = pane.unlocked
              ? `${untrackRead}:${scope.lateKey}`
              : `locked:${pane.extra ?? "none"}`;
          },
          { signal: paneAc.signal },
        );

        assert.equal(runs, 1);
        assert.equal(observed, "locked:keep");

        scope.window = "1h";
        scope.lateKey = "v2";
        await Promise.resolve();
        assert.equal(runs, 1);

        delete (/** @type {any} */ (pane).extra);
        delete (/** @type {any} */ (pane).neverExisted);
        await Promise.resolve();
        assert.equal(runs, 2);
        assert.equal(observed, "locked:none");

        pane.unlocked = true;
        await Promise.resolve();
        assert.equal(runs, 3);
        assert.equal(observed, "1h:v2");

        scope.lateKey = "v3";
        await Promise.resolve();
        assert.equal(runs, 4);
        assert.equal(observed, "1h:v3");

        pane.unlocked = false;
        await Promise.resolve();
        assert.equal(runs, 5);
        scope.lateKey = "v4";
        await Promise.resolve();
        assert.equal(runs, 5);

        dispose();
        dispose();
        pane.unlocked = true;
        await Promise.resolve();
        assert.equal(runs, 5);

        const dead = new AbortController();
        dead.abort();
        let deadRan = false;
        op.bind(
          () => {
            deadRan = true;
          },
          { signal: dead.signal },
        );
        assert.equal(deadRan, false);

        let derivedCount = 0;
        await op({ signal: rootAc.signal }, ({ bind }) => {
          const optAc = new AbortController();
          bind(
            () => scope.window,
            () => {
              derivedCount += 1;
            },
            { signal: optAc.signal },
          );
          optAc.abort();
        });
        scope.window = "24h";
        await Promise.resolve();
        assert.equal(derivedCount, 1);

        const abortedState = op.state({ x: 1 }, { signal: dead.signal });
        let abortedApplied = 0;
        op.bind(
          () => abortedState.x,
          () => {
            abortedApplied += 1;
          },
        );
        assert.equal(abortedApplied, 0);

        const standalone = op.state({ n: 1 });
        let standaloneHits = 0;
        const stopStandalone = op.bind(
          () => standalone.n > 0,
          () => {
            standaloneHits += 1;
          },
        );
        standalone.n = 2;
        await Promise.resolve();
        assert.equal(standaloneHits, 1);
        standalone.n = -1;
        await Promise.resolve();
        assert.equal(standaloneHits, 2);
        stopStandalone();

        paneAc.abort();
        rootAc.abort();
      },
    );

    await t.test(
      "negative/edge: self-trigger guard, batch error isolation, cycle breaker & bounded ssrMarkupCache",
      async () => {
        const selfState = op.state({ n: 0 });
        let selfRuns = 0;
        const stopSelf = op.bind(() => {
          selfRuns += 1;
          selfState.n = selfState.n + 1;
        });
        await Promise.resolve();
        assert.equal(selfRuns, 1);
        assert.equal(selfState.n, 1);
        stopSelf();

        const origListeners = process.listeners("uncaughtException");
        process.removeAllListeners("uncaughtException");
        /** @type {unknown[]} */
        const caught = [];
        const onUncaught = (/** @type {unknown} */ err) => caught.push(err);
        process.on("uncaughtException", onUncaught);

        try {
          const errState = op.state({ v: 0 });
          let siblingRan = 0;
          const d1 = op.bind(() => {
            if (errState.v > 0) throw new Error("effect-boom");
          });
          const d2 = op.bind(() => {
            void errState.v;
            siblingRan += 1;
          });
          errState.v = 1;
          await new Promise((r) => setTimeout(r, 10));
          assert.equal(siblingRan, 2);
          assert.equal(caught.length, 1);
          assert.match(String(caught[0]), /effect-boom/);
          d1();
          d2();

          const cyc = op.state({ a: 0, b: 0 });
          const c1 = op.bind(() => {
            if (cyc.a > 0) cyc.b = cyc.a;
          });
          const c2 = op.bind(() => {
            if (cyc.b > 0) cyc.a = cyc.b + 1;
          });
          cyc.a = 1;
          await new Promise((r) => setTimeout(r, 10));
          assert.equal(caught.length, 2);
          assert.equal(caught[1] instanceof RangeError, true);
          assert.match(String(caught[1]), /reactive cycle/);
          c1();
          c2();
        } finally {
          process.off("uncaughtException", onUncaught);
          for (const l of origListeners) process.on("uncaughtException", l);
        }

        for (let i = 0; i < 505; i += 1) {
          assert.equal(String(ssr(`<i>${i}</i>`)), `<i>${i}</i>`);
        }
      },
    );

    await t.test(
      "positive/negative: op.computed pull memoization, cycle guard & ssr.stream",
      async () => {
        assert.throws(() => op.computed(/** @type {any} */ (null)), TypeError);

        const ac = new AbortController();
        const st = op.state({ a: 2, b: 3, unused: 0 }, { signal: ac.signal });
        let evals = 0;
        const sum = op.computed(
          () => {
            evals += 1;
            return st.a + st.b;
          },
          { signal: ac.signal },
        );
        const parity = op.computed(() => (sum() % 2 === 0 ? "even" : "odd"));

        assert.equal(evals, 0, "lazy before first read");
        let seen = "";
        const stop = op.bind(() => {
          seen = `${sum()}:${parity()}`;
        });
        assert.equal(evals, 1);
        assert.equal(seen, "5:odd");

        // Multiple reads while clean hit cache
        assert.equal(sum(), 5);
        assert.equal(evals, 1);

        st.a = 4;
        st.b = 1; // sum is still 5!
        await Promise.resolve();
        assert.equal(evals, 2);
        assert.equal(seen, "5:odd");

        // Scoped ctx.computed + circular computed guard
        await op({ state: { x: 10 } }, ({ state, computed }) => {
          const dbl = computed(() => state.x * 2);
          assert.equal(dbl(), 20);
          /** @type {any} */
          let cyc;
          cyc = computed(() => cyc() + 1);
          assert.throws(() => cyc(), RangeError);
        });

        parity.dispose();
        parity.dispose();
        assert.equal(parity(), "odd");
        stop();
        ac.abort();

        // ssr.stream progressive chunks (functions, promises, arrays, iterables, async generators)
        async function* bodyGen() {
          yield ssr("li", null, "one");
          yield Promise.resolve(ssr("li", null, "two"));
        }
        const chunks = [];
        for await (const c of ssr.stream(() => [
          "<!doctype html>",
          [null, false, 42, new Set(["-ok-"])],
          bodyGen(),
        ])) {
          chunks.push(c);
        }
        assert.equal(chunks.join(""), "<!doctype html>42-ok-<li>one</li><li>two</li>");

        await assert.rejects(async () => {
          for await (const _ of ssr.stream({ badObj: true })) {
            // throws
          }
        }, TypeError);
      },
    );

    await t.test("edge: dispose.mute(), debounce, and custom schedule", async () => {
      const st = op.state({ a: 1, b: "x" });
      let selfRuns = 0;
      let siblingRuns = 0;

      const stopSelf = op.bind(() => {
        void st.a;
        void st.b;
        selfRuns += 1;
      });
      const stopSibling = op.bind(() => {
        void st.a;
        siblingRuns += 1;
      });

      const mutedVal = stopSelf.mute(() => {
        st.a = 2;
        return "ok";
      });
      assert.equal(mutedVal, "ok");
      await Promise.resolve();
      assert.equal(selfRuns, 1);
      assert.equal(siblingRuns, 2);

      st.b = "y";
      await Promise.resolve();
      assert.equal(selfRuns, 2);
      stopSelf();
      stopSibling();

      const dead = new AbortController();
      dead.abort();
      const deadStop = op.bind(() => {}, { signal: dead.signal });
      assert.equal(
        deadStop.mute(() => 42),
        42,
      );

      const q = op.state({ text: "" });
      /** @type {string[]} */
      const seen = [];
      let schedCalls = 0;
      const stopDebounced = op.bind(
        () => {
          seen.push(q.text);
        },
        {
          debounce: 20,
          schedule: (run) => {
            schedCalls += 1;
            run();
          },
        },
      );
      assert.deepEqual(seen, [""]);

      q.text = "a";
      await new Promise((r) => setTimeout(r, 8));
      q.text = "ab";
      await new Promise((r) => setTimeout(r, 8));
      q.text = "abc";
      await new Promise((r) => setTimeout(r, 35));
      assert.deepEqual(seen, ["", "abc"]);
      assert.equal(schedCalls, 1);

      q.text = "cancelled";
      stopDebounced();
      await new Promise((r) => setTimeout(r, 30));
      assert.deepEqual(seen, ["", "abc"]);
    });
    await t.test(
      "positive/negative: fail() codes, op/scheduler 6ms slice, op/stream health, lmn/template pool & hints.float",
      async () => {
        const err = fail("E_ARITY", "bad arity");
        assert.ok(err instanceof Error);
        assert.equal(err.code, "E_ARITY");
        assert.equal(err.message, "bad arity");

        /** @type {string[]} */
        const order = [];
        let now = 0;
        const origRaf = globalThis.requestAnimationFrame;
        globalThis.requestAnimationFrame = () => 1;
        try {
          measure(() => order.push("read"));
          mutate(() => {
            order.push("write1");
            now += 7;
          });
          mutate(() => order.push("write2"));
          flushSched(() => now);
          assert.deepEqual(order, ["read", "write1"]);
          flushSched(() => now);
          assert.deepEqual(order, ["read", "write1", "write2"]);
        } finally {
          globalThis.requestAnimationFrame = origRaf;
          pressure(0);
        }

        /** @type {string[]} */
        const events = [];
        const st = stream(null, { staleAfter: 20 });
        st.pipe((v) => events.push(`data:${v}`), {
          onStale: () => events.push("stale"),
          onGap: () => events.push("gap"),
          onClose: () => events.push("closed"),
        });
        st.push(1);
        assert.equal(st.health, "live");
        await new Promise((r) => setTimeout(r, 35));
        assert.equal(st.health, "stale");
        st.markGap();
        assert.equal(st.health, "gap");
        st.close();
        assert.equal(st.health, "closed");
        assert.deepEqual(events, ["data:1", "stale", "gap", "closed"]);

        assert.throws(() => stream(/** @type {any} */ ([1, 2])), TypeError);
        assert.throws(() => stream(null, { staleAfter: -1 }), RangeError);
        assert.throws(() => stream(null).pipe(/** @type {any} */ (null)), TypeError);
        const { resize: resizeFn } = await import("../src/lmn/resize.js");
        assert.throws(() => resizeFn(/** @type {any} */ (null), () => {}), TypeError);
        assert.throws(
          () => resizeFn(/** @type {any} */ ({ nodeType: 1 }), /** @type {any} */ (null)),
          TypeError,
        );
        assert.throws(
          () => template(/** @type {any} */ (null)),
          (e) => /** @type {any} */ (e).code === "E_BLUEPRINT",
        );
        assert.throws(
          () => template(() => /** @type {any} */ ({}), { maxIdle: -1 }),
          (e) => /** @type {any} */ (e).code === "E_BOUNDS",
        );
        let created = 0;
        const pool = template(
          () =>
            /** @type {any} */ ({
              id: ++created,
              removed: 0,
              remove() {
                this.removed += 1;
              },
            }),
          { maxIdle: 2 },
        );
        const a = pool.acquire("a");
        const b = pool.acquire("b");
        assert.equal(pool.active, 2);
        assert.equal(pool.acquire("a"), a);
        pool.retain(["b"]);
        assert.equal(pool.active, 1);
        assert.equal(pool.idle, 1);
        const c = pool.acquire("c");
        assert.equal(c, a);
        assert.equal(created, 2);
        pool.clear();
        assert.equal(pool.active, 0);
        assert.equal(pool.idle, 0);
        assert.ok(b);

        const bounds = { width: 360, height: 640 };
        const m = float({ x: 100, y: 200, width: 80, height: 24, bounds, pointerType: "mouse" });
        assert.equal(m.x, 112);
        assert.equal(m.y, 164);
        assert.equal(m.placement, "top");
        const tMid = float({ x: 180, y: 300, width: 80, height: 24, bounds, pointerType: "touch" });
        assert.equal(tMid.y, 300 - 52 - 24);
        assert.equal(tMid.placement, "top");
        const tTop = float({ x: 40, y: 30, width: 80, height: 24, bounds, pointerType: "touch" });
        assert.equal(tTop.y, 4);
        assert.equal(tTop.x, 96);
        assert.equal(tTop.placement, "right");

        const target = new EventTarget();
        let hits = 0;
        const stop = shortcut(target, { "[": () => (hits += 1) });
        target.dispatchEvent(Object.assign(new Event("keydown"), { key: "[" }));
        assert.equal(hits, 1);
        stop();
      },
    );
  });

  await t.test("op & ssr precision branches (Node)", async () => {
    // op.js: already-aborted bind (L311), dual-signal computed (L181), in-flight runOp abort wake (L689/L696)
    const ab = new AbortController();
    ab.abort();
    const st = op.state({ n: 1 });
    const stopDead = op.bind(
      () => st.n,
      () => {},
      { signal: ab.signal },
    );
    stopDead();

    const scAc = new AbortController();
    const optAc = new AbortController();
    const scoped = op.state({ a: 2 }, { signal: scAc.signal });
    const comp = op.computed(() => scoped.a * 3, { signal: optAc.signal });
    assert.equal(comp(), 6);
    optAc.abort();
    scoped.a = 4;
    scAc.abort();

    const runAc = new AbortController();
    const runP = op({ signal: runAc.signal }, async () => {
      await new Promise((r) => setTimeout(r, 40));
      return 42;
    });
    runAc.abort();
    await runP.catch(() => {});

    // ssr.js: SsrRaw.clone (L66), removeAttribute (L138/L361), slot fallback (L316/L321/L430), invalid child warn (L281)
    ssr.tpl("cov-raw", "<b>hi</b>");
    const rawNode = ssr("#cov-raw");
    ssr.tpl(
      "cov-fallback",
      '<div data-a="1"><section data-lmn="body"><span>fallback</span></section></div>',
    );
    const out1 = ssr("#cov-fallback", { "data-a": false, "data-b": null });
    assert.ok(String(out1).includes("fallback"));
    assert.ok(!String(out1).includes('data-a="1"'));
    const out2 = ssr("#cov-fallback", null, { body: rawNode });
    const out3 = ssr("#cov-fallback", null, { body: rawNode });
    assert.ok(String(out2).includes("<b>hi</b>") && String(out3).includes("<b>hi</b>"));
    const mutEl = ssr("div", { "data-a": "1" }, [rawNode, rawNode]);
    ssr(mutEl, { "data-a": false });
    assert.ok(!String(mutEl).includes("data-a"));

    // lmn.js L34: node without childNodes
    assert.deepEqual(
      collectTargetPaths(
        { tag: "div" },
        (/** @type {any} */ n) => Boolean(n.tag),
        () => null,
        true,
      ),
      [],
    );

    // op.js L224-226 (already-aborted computed signal) & L690-694 (sync abort + returned thenable)
    const deadComp = op.computed(() => 1, { signal: ab.signal });
    assert.equal(deadComp(), 1);
    const syncAbRes = await op(({ abort, track }) => {
      abort();
      track(Promise.reject(new DOMException("late", "AbortError")));
      return Promise.resolve(99);
    });
    assert.equal(syncAbRes, undefined);
    const origRej = process.listeners("unhandledRejection");
    process.removeAllListeners("unhandledRejection");
    const rejSeen = [];
    const onRej = (/** @type {unknown} */ err) => rejSeen.push(err);
    process.on("unhandledRejection", onRej);
    try {
      await op(({ abort, track }) => {
        abort();
        track(Promise.reject(new Error("post-abort-non-abort")));
      });
      await new Promise((r) => setTimeout(r, 5));
    } finally {
      process.off("unhandledRejection", onRej);
      for (const l of origRej) process.on("unhandledRejection", l);
    }
    assert.equal(rejSeen.length, 1);

    // ssr.js L194-195 (array with string/number), L282 (invalid slot val), L410 & L412-415 (compiled tpl bad attrs)
    assert.equal(String(ssr("div", null, ["a", 1])), "<div>a1</div>");
    const prevW = console.warn;
    console.warn = () => {};
    try {
      ssr("#cov-fallback", /** @type {any} */ ({ obj: {}, "bad attr": "1" }), {
        body: /** @type {any} */ ({ bad: 1 }),
      }).toString();
    } finally {
      console.warn = prevW;
    }
    const prevWarn = console.warn;
    console.warn = () => {};
    try {
      ssr("div", null, [/** @type {any} */ ({ invalid: true })]).toString();
    } finally {
      console.warn = prevWarn;
    }
  });

  await t.test("op/signal & op/scope direct subpath exports", async () => {
    const s = sigState({ n: 1 });
    const doubled = sigComputed(() => s.n * 2);
    /** @type {number[]} */
    const seen = [];
    const stop = effect(() => {
      seen.push(doubled());
    });
    batch(() => {
      s.n = 3;
    });
    await Promise.resolve();
    assert.deepEqual(seen, [2, 6]);
    stop();
    const res = await runScope(({ state }) => {
      state.ok = true;
      return state.ok;
    });
    assert.equal(res, true);
  });

  await t.test("lmn (CDP)", async (t) => {
    ssr.tpl(
      "ssr-card",
      '<template><article class="ssr-card"><h3 data-lmn="title"></h3><span data-lmn="price"></span></article></template>',
    );
    const serverHtml = String(
      ssr(
        "#ssr-card",
        { id: "hydrated-card-1", "data-ssr": true },
        { title: "Kopi Tubruk", price: "Rp 15.000" },
      ),
    );

    const pages = {
      "/lmn.html": `<!doctype html>
<html lang="en"><head><meta charset="utf-8"></head><body>
  <svg hidden>
    <symbol id="icon-bolt" viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></symbol>
  </svg>
  <template id="tpl-pair"><div class="pair"><i class="ic" data-lmn="icon"></i><i class="ic" data-lmn="icon"></i></div></template>
  <template id="tpl-mixed">prefix<span>inner</span></template>
  <template id="shimmer-card">
    <article class="card" data-loading>
      <img data-lmn="thumb"><h3 data-lmn="title">placeholder</h3>
      <span data-lmn="price"></span><span data-lmn="price"></span>
    </article>
  </template>
  <div id="ssr-mount">${serverHtml}</div>
  <iframe id="sandbox-frame" src="/frame.html"></iframe>
</body></html>`,
      "/frame.html": `<!doctype html><html><body>
    <div id="frame-box"><span data-lmn="label"></span></div>
    <div id="frame-box-2"><span data-lmn="label"></span></div>
    <template id="frame-tpl"><section class="in-frame">frame</section></template>
  </body></html>`,
      "/__cdp/lmn.mjs": cdpModule(lmnBrowserUnit, { "/src/lmnop.js": ["lmn", "op"] }),
      "/__cdp/runtime.mjs": cdpModule(kernelBrowserUnit, {
        "/src/lmn/hints.js": ["hints"],
        "/src/op/scheduler.js": ["scheduler"],
        "/src/lmn/gesture.js": ["gesture"],
      }),
    };

    await withBrowser(pages, async ({ openTab }) => {
      const tab = await openTab("/lmn.html", {
        coverageInclude: /^\/src\/(?:lmn\/(?:dom|lmn|hints|gesture)|op\/scheduler)\.js$/,
      });
      await runCdpUnits(t, tab, "/__cdp/lmn.mjs", [
        ["negative: source validation & batch guards", "sourceValidationAndBatchGuards"],
        [
          "positive: symbol, attrs, TextNode reuse & event teardown",
          "symbolAttrsTextNodeReuseAndEventTeardown",
        ],
        ["positive: markup cloning & SlotMaps", "markupCloningAndSlotMaps"],
        [
          "positive/edge: batch cloning, SVG/table namespaces & cache eviction",
          "batchCloningAndSvgTableNamespaces",
        ],
        [
          "positive/edge: shimmer hydration & cross-realm iframe",
          "shimmerHydrationAndCrossRealmIframe",
        ],
        [
          "positive/edge: lmn.list keyed reconciler (swap, LIS, replace & clear)",
          "keyedListReconciler",
        ],
        [
          "positive: lmn.define() reparent-safe CE & lmn.announce() live regions",
          "defineAndAnnounce",
        ],
        ["negative: console.warn guards on invalid children & attrs", "consoleWarningsSerial"],
      ]);

      await runCdpUnits(t, tab, "/__cdp/runtime.mjs", [
        [
          "positive/negative: hints.features() snapshot & hints.supports() css/media/js probes",
          "hintsFeaturesAndSupports",
        ],
        [
          "positive/edge: loop.frame() priority/budget, pressure(0..3), watch() & inspect()",
          "loopFramePressureWatchAndInspect",
        ],
        [
          "positive/edge: gesture() pan, 2-finger pinch/rotate, wheel, bounds & keyboard",
          "gesturePanPinchWheelBoundsAndKeyboard",
        ],
      ]);

      const cov = await tab.closeTab();
      /** @type {ReadonlyArray<[string, number]>} */
      const kernelExpected = [
        ["src/lmn/dom.js", 92],
        ["src/lmn/lmn.js", 92],
        ["src/lmn/hints.js", 90],
        ["src/op/scheduler.js", 94],
        ["src/lmn/gesture.js", 96],
      ];
      for (const [file, minBranch] of kernelExpected) {
        const stats = cov[file];
        assert.ok(stats, `Expected V8 coverage entry for ${file}`);
        assert.ok(
          stats.linePct >= 100 && stats.funcPct >= 100 && stats.branchPct >= minBranch,
          `${file} coverage below gate: expected lines>=100.00% funcs>=100.00% branches>=${minBranch.toFixed(2)}%, actual lines=${stats.linePct.toFixed(2)}% funcs=${stats.funcPct.toFixed(2)}% branches=${stats.branchPct.toFixed(2)}%`,
        );
      }
    });
  });
});
