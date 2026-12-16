// @ts-check
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findJunctions, snap, solve1d, solveJunction } from "../src/layar/ar/solver.js";

describe("slice 2C (layar 1D, T-junction & 4-way X-junction solver)", () => {
  it("snap() aligns within snapPx=6 and bypasses when altKey=true or snapPx=0", () => {
    const s1 = snap(204, [200, 400], { snapPx: 6 });
    assert.equal(s1.pos, 200);
    assert.equal(s1.snappedTo, 200);

    const sAlt = snap(204, [200, 400], { snapPx: 6, altKey: true });
    assert.equal(sAlt.pos, 204);
    assert.equal(sAlt.snappedTo, null);

    const sOff = snap(204, [200, 400], { snapPx: 0 });
    assert.equal(sOff.pos, 204);
    assert.equal(sOff.snappedTo, null);
  });

  it("solve1d() clamps min/max, snaps to neighbor, and triggers collapse past threshold", () => {
    const sash = {
      id: "s1",
      axis: /** @type {const} */ ("x"),
      pos: 200,
      start: 0,
      end: 600,
      minPos: 120,
      maxPos: 500,
      collapseThreshold: 30,
    };

    const rSnap = solve1d(sash, 46, { snapTargets: [250], snapPx: 6 });
    assert.equal(rSnap.pos, 250);
    assert.equal(rSnap.snappedTo, 250);
    assert.equal(rSnap.collapsed, false);

    const rCollapse = solve1d(sash, -120); // raw = 80 < 120 - 30
    assert.equal(rCollapse.pos, 120);
    assert.equal(rCollapse.collapsed, true);
  });

  it("findJunctions() detects T-junctions and 4-way collinear X-junctions, and solveJunction() prevents shear", () => {
    const sashes = [
      // Top vertical sash (x=300, y: 0..300)
      {
        id: "xTop",
        axis: /** @type {const} */ ("x"),
        pos: 300,
        start: 0,
        end: 300,
        minPos: 150,
        maxPos: 450,
      },
      // Bottom vertical sash collinear within 0.5px (x=300.5, y: 300..600) with tighter maxPos=340
      {
        id: "xBot",
        axis: /** @type {const} */ ("x"),
        pos: 300.5,
        start: 300,
        end: 600,
        minPos: 200,
        maxPos: 340,
      },
      // Full horizontal sash (y=300, x: 0..800)
      {
        id: "yMid",
        axis: /** @type {const} */ ("y"),
        pos: 300,
        start: 0,
        end: 800,
        minPos: 120,
        maxPos: 480,
      },
    ];

    const junctions = findJunctions(sashes, 1);
    assert.equal(junctions.length, 1);
    assert.equal(junctions[0].kind, "X");
    assert.equal(junctions[0].xSashes.length, 2);
    assert.equal(junctions[0].ySashes.length, 1);

    // Dragging +100px right must clamp BOTH vertical sashes to xBot's tighter headroom (+39.5px) so the X never shears
    const solved = solveJunction(junctions[0], 100, -50);
    assert.equal(solved.dx, 39.5);
    assert.equal(solved.dy, -50);
    assert.equal(solved.positions.xTop, 339.5);
    assert.equal(solved.positions.xBot, 340);
    assert.equal(solved.positions.yMid, 250);
  });
});
