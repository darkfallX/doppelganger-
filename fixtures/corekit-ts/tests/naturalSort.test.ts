import { describe, expect, it } from "vitest";
import { compareNatural } from "../src/naturalSort.js";

describe("naturalSort", () => {
  it("orders item2 before item10", () => {
    expect(compareNatural("item2", "item10")).toBeLessThan(0);
  });
  it("orders item10 after item2", () => {
    expect(compareNatural("item10", "item2")).toBeGreaterThan(0);
  });
  it("returns 0 for identical strings", () => {
    expect(compareNatural("release-12", "release-12")).toBe(0);
  });
  it("orders pure alphabetic strings", () => {
    expect(compareNatural("alpha", "beta")).toBeLessThan(0);
  });
  it("orders multi-segment versions naturally", () => {
    expect(compareNatural("v1.2.9", "v1.2.11")).toBeLessThan(0);
  });
  it("orders shorter prefix before longer string", () => {
    expect(compareNatural("file1", "file1a")).toBeLessThan(0);
  });
  it("sorts an array of filenames naturally", () => {
    expect(["img12.png", "img2.png", "img1.png"].sort(compareNatural)).toEqual([
      "img1.png",
      "img2.png",
      "img12.png",
    ]);
  });
  it("handles empty strings cleanly", () => {
    expect(compareNatural("", "a")).toBeLessThan(0);
  });
});
