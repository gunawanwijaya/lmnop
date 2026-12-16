// @ts-check
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fail } from "../src/_shared.js";
import { float, shortcut } from "../src/lmn/hints.js";
import { template } from "../src/lmn/template.js";
import { flush, measure, mutate, pressure } from "../src/op/scheduler.js";
import { stream } from "../src/op/stream.js";

describe("slice 2A (lmnop core additions)", () => {
  it("fail() tags native Error with canonical LmnopErrorCode", () => {
    const err = fail("E_ARITY", "bad arity");
    assert.ok(err instanceof Error);
    assert.equal(err.code, "E_ARITY");
    assert.equal(err.message, "bad arity");
  });

  it("op/scheduler runs measure before mutate and time-slices at 6ms via flush(clock)", () => {
    /** @type {string[]} */
    const order = [];
    let now = 0;
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = () => 1;
    try {
      measure(() => order.push("read"));
      mutate(() => {
        order.push("write1");
        now += 7; // exceed 6ms budget so write2 spills to next flush
      });
      mutate(() => order.push("write2"));

      flush(() => now);
      assert.deepEqual(order, ["read", "write1"]);

      flush(() => now);
      assert.deepEqual(order, ["read", "write1", "write2"]);
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      pressure(0);
    }
  });

  it("op/stream tracks live -> stale -> gap -> closed transitions", async () => {
    /** @type {string[]} */
    const events = [];
    const s = stream(null, { staleAfterMs: 20 });
    s.pipe((v) => events.push(`data:${v}`), {
      onStale: () => events.push("stale"),
      onGap: () => events.push("gap"),
      onClose: () => events.push("closed"),
    });

    s.push(1);
    assert.equal(s.health, "live");
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(s.health, "stale");

    s.markGap();
    assert.equal(s.health, "gap");

    s.close();
    assert.equal(s.health, "closed");
    assert.deepEqual(events, ["data:1", "stale", "gap", "closed"]);
  });

  it("lmn/template pools and recycles keyed nodes and rejects invalid blueprints", () => {
    assert.throws(
      () => template(/** @type {any} */ (null)),
      (err) => /** @type {any} */ (err).code === "E_BLUEPRINT",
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
    assert.equal(c, a); // recycled from idle pool
    assert.equal(created, 2);
    pool.clear();
    assert.equal(pool.active, 0);
    assert.equal(pool.idle, 0);
    assert.ok(b);
  });

  it("hints.float clears mobile thumb pad and shifts laterally near top edge", () => {
    const bounds = { width: 360, height: 640 };

    // Mouse: tight 12px offset
    const m = float({ x: 100, y: 200, width: 80, height: 24, bounds, pointerType: "mouse" });
    assert.equal(m.x, 112);
    assert.equal(m.y, 164);
    assert.equal(m.placement, "top");

    // Touch in middle: elevated 52px above thumb pad
    const tMid = float({ x: 180, y: 300, width: 80, height: 24, bounds, pointerType: "touch" });
    assert.equal(tMid.y, 300 - 52 - 24);
    assert.equal(tMid.placement, "top");

    // Touch near top (< 64px headroom): does NOT flip below thumb; shifts laterally toward center
    const tTop = float({ x: 40, y: 30, width: 80, height: 24, bounds, pointerType: "touch" });
    assert.equal(tTop.y, 4);
    assert.equal(tTop.x, 96);
    assert.equal(tTop.placement, "right");

    // Shortcut ignores non-matching keys cleanly
    const target = new EventTarget();
    let hits = 0;
    const stop = shortcut(target, { "[": () => (hits += 1) });
    target.dispatchEvent(Object.assign(new Event("keydown"), { key: "[" }));
    assert.equal(hits, 1);
    stop();
  });
});
