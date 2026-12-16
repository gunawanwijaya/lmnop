// @ts-check
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { align } from "../src/davis/da/align.js";
import { decimate } from "../src/davis/da/decimate.js";
import { ring } from "../src/davis/da/ring.js";
import { topology } from "../src/davis/da/topology.js";

describe("slice 2B-1 (davis headless TSDB & topology engines)", () => {
  it("da/ring handles BigInt ts_ns, stringified numbers, wrap rebasing, gap/stale, and clock skew", () => {
    const r = ring(4, ["t", "rps"], { timeUnit: "ns" });
    const base = 1_700_000_000_000_000_000n;
    r.push(base, "10.5");
    r.push(base + 500_000n, 20); // +0.5ms
    r.push(base + 200_000n, 999); // backward skew -> dropped
    r.push(base + 1_000_000n, 30);
    r.gap(base + 1_500_000n);
    assert.equal(r.health, "gap");
    r.push(base + 2_000_000n, 40); // wraps capacity=4
    assert.equal(r.length, 4);
    assert.equal(r.health, "live");

    const f = r.toFrame();
    assert.deepEqual(f.shape, [2, 4]);
    const x0 = f.origins ? f.origins[0] + f.data[0] : f.data[0];
    const x3 = f.origins ? f.origins[0] + f.data[3] : f.data[3];
    assert.ok(Math.abs(x3 - x0 - 1.5) < 1e-3);
    assert.ok(Number.isNaN(f.data[4 + 2])); // gap NaN preserved

    r.stale(base + 2_500_000n);
    assert.equal(r.health, "stale");
    r.clear();
    assert.equal(r.length, 0);
  });

  it("da/align joins unaligned multi-series streams with nan and prev fill policies", () => {
    const s1 = { name: "a", t: [1000, 3000], y: [10, 30] };
    const s2 = { name: "b", t: [2000, 3000], y: [200, 300] };

    const fNan = align([s1, s2], { fill: "nan", timeUnit: "ms" });
    assert.deepEqual(fNan.shape, [3, 3]);
    assert.deepEqual(fNan.cols, ["t", "a", "b"]);
    assert.ok(Number.isNaN(fNan.data[3 + 1])); // series a missing at t=2000
    assert.ok(Number.isNaN(fNan.data[6 + 0])); // series b missing at t=1000

    const fPrev = align([s1, s2], { fill: "prev", timeUnit: "ms" });
    const aAt2000 = (fPrev.origins?.[1] ?? 0) + fPrev.data[3 + 1];
    assert.equal(aAt2000, 10);
  });

  it("da/decimate bounds vertices to <= 4 * width while preserving extreme spikes and NaN gaps", () => {
    const N = 4000;
    const xs = new Float64Array(N);
    const ys = new Float64Array(N);
    for (let i = 0; i < N; i += 1) {
      xs[i] = i;
      ys[i] = Math.sin(i * 0.05);
    }
    ys[1234] = 9999; // sharp positive spike
    ys[2500] = -8888; // sharp negative spike
    ys[3000] = Number.NaN; // explicit gap

    const out = decimate(xs, ys, 100);
    assert.ok(out.length <= 400);
    let hasPeak = false;
    let hasTrough = false;
    let hasGap = false;
    for (let i = 0; i < out.length; i += 1) {
      if (out.y[i] === 9999) hasPeak = true;
      if (out.y[i] === -8888) hasTrough = true;
      if (Number.isNaN(out.y[i])) hasGap = true;
    }
    assert.equal(hasPeak, true);
    assert.equal(hasTrough, true);
    assert.equal(hasGap, true);
  });

  it("da/topology terminates on cyclic FSAs + self-loops and resolves hits via HitGrid", () => {
    const layout = topology({
      nodes: [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "island" }],
      edges: [
        { from: "a", to: "b" },
        { from: "b", to: "c" },
        { from: "c", to: "a" }, // cycle back-edge
        { from: "b", to: "b" }, // self-loop
      ],
    });
    assert.equal(layout.nodes.length, 4);
    for (const n of layout.nodes) {
      assert.ok(Number.isFinite(n.x) && Number.isFinite(n.y));
    }
    assert.ok(layout.edges.some((e) => e.backEdge));
    assert.ok(layout.edges.some((e) => e.selfLoop));

    const n0 = layout.nodes[0];
    const hit = layout.hitGrid.query(n0.x + 10, n0.y + 10);
    assert.equal(hit?.id, n0.id);
    assert.equal(layout.hitGrid.query(-500, -500), null);
  });
});
