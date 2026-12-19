import { describe, expect, it } from "vitest";
import { allocateByWeights } from "../src/unitLedger.js";

describe("unitLedger", () => {
  it("returns empty array for empty weights", () => {
    expect(allocateByWeights(100, [])).toEqual([]);
  });
  it("splits evenly across equal weights", () => {
    expect(allocateByWeights(100, [1, 1])).toEqual([50, 50]);
  });
  it("distributes rounding remainder so shares sum to total", () => {
    const parts = allocateByWeights(100, [1, 1, 1], 2);
    expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 2);
    expect(parts).toEqual([33.34, 33.33, 33.33]);
  });
  it("allocates proportionally across unequal weights", () => {
    expect(allocateByWeights(10, [1, 3], 2)).toEqual([2.5, 7.5]);
  });
  it("handles zero decimals integer allocation", () => {
    expect(allocateByWeights(10, [1, 1, 1], 0)).toEqual([4, 3, 3]);
  });
  it("returns zeros when all weights are zero", () => {
    expect(allocateByWeights(50, [0, 0])).toEqual([0, 0]);
  });
  it("handles single weight", () => {
    expect(allocateByWeights(42.5, [5], 2)).toEqual([42.5]);
  });
  it("handles zero total", () => {
    expect(allocateByWeights(0, [1, 2, 3], 2)).toEqual([0, 0, 0]);
  });
});
