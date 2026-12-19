import { describe, expect, it } from "vitest";
import { clampRange } from "../src/clampRange.js";

describe("clampRange", () => {
  it("clamps inside bounds", () => {
    expect(clampRange(5, 0, 10)).toBe(5);
    expect(clampRange(-3, 0, 10)).toBe(0);
    expect(clampRange(99, 0, 10)).toBe(10);
  });
});
