// @ts-check
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cursor } from "../src/davis/vis/cursor.js";

describe("slice 2B-2 (davis vis/cursor sync & thumb-scrub clearance)", () => {
  it("broadcasts synchronized x positions across subscribers and clears cleanly", () => {
    const bus = cursor("telemetry", { touchOffsetPx: 52, touchHeadroomPx: 64 });
    /** @type {Array<number | null>} */
    const seenA = [];
    /** @type {Array<number | null>} */
    const seenB = [];

    const ac = new AbortController();
    const unsubA = bus.subscribe((s) => seenA.push(s.x));
    bus.subscribe((s) => seenB.push(s.x), { signal: ac.signal });

    bus.move({ x: 1000, pointerType: "touch", sourceId: "c1" });
    assert.deepEqual(seenA, [1000]);
    assert.deepEqual(seenB, [1000]);

    ac.abort();
    bus.clear("c1");
    assert.deepEqual(seenA, [1000, null]);
    assert.deepEqual(seenB, [1000]);
    unsubA();
  });

  it("applies mobile thumb-scrub clearance (52px above thumb, lateral shift near top) and translate3d render", () => {
    const bus = cursor("mobile", { offsetPx: 12, touchOffsetPx: 52, touchHeadroomPx: 64 });
    const bounds = { width: 390, height: 240 };

    const touchPos = bus.place({
      x: 200,
      y: 180,
      width: 90,
      height: 26,
      bounds,
      pointerType: "touch",
    });
    assert.equal(touchPos.y, 180 - 52 - 26);
    assert.equal(touchPos.placement, "top");

    const topTouch = bus.place({
      x: 50,
      y: 24,
      width: 90,
      height: 26,
      bounds,
      pointerType: "touch",
    });
    assert.equal(topTouch.y, 4);
    assert.equal(topTouch.placement, "right");

    const crosshair = /** @type {any} */ ({ hidden: true, style: { transform: "" } });
    const tooltip = /** @type {any} */ ({ hidden: true, style: { transform: "" } });
    const placed = bus.render(crosshair, tooltip, {
      xPx: 150.4,
      yPx: 160,
      tooltipWidth: 80,
      tooltipHeight: 24,
      bounds,
      pointerType: "touch",
    });
    assert.ok(placed);
    assert.equal(crosshair.hidden, false);
    assert.equal(crosshair.style.transform, "translate3d(150px, 0, 0)");
    assert.equal(tooltip.hidden, false);
    assert.ok(tooltip.style.transform.startsWith("translate3d("));

    assert.equal(bus.render(crosshair, tooltip, { xPx: null }), null);
    assert.equal(crosshair.hidden, true);
    assert.equal(tooltip.hidden, true);
  });
});
