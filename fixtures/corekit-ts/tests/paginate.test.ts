import { describe, expect, it } from "vitest";
import { computePageSlice } from "../src/paginate.js";

describe("paginate", () => {
  it("computes first page bounds", () => {
    expect(computePageSlice(25, 1, 10)).toEqual({
      page: 1,
      pageSize: 10,
      totalItems: 25,
      totalPages: 3,
      startIndex: 0,
      endIndex: 10,
      hasPrev: false,
      hasNext: true,
    });
  });
  it("computes middle page bounds", () => {
    const res = computePageSlice(25, 2, 10);
    expect(res.startIndex).toBe(10);
    expect(res.endIndex).toBe(20);
    expect(res.hasPrev).toBe(true);
    expect(res.hasNext).toBe(true);
  });
  it("computes partial final page bounds", () => {
    const res = computePageSlice(25, 3, 10);
    expect(res.startIndex).toBe(20);
    expect(res.endIndex).toBe(25);
    expect(res.hasNext).toBe(false);
  });
  it("handles exact multiple of pageSize", () => {
    const res = computePageSlice(20, 2, 10);
    expect(res.totalPages).toBe(2);
    expect(res.endIndex).toBe(20);
  });
  it("handles single item collection", () => {
    const res = computePageSlice(1, 1, 10);
    expect(res.totalPages).toBe(1);
    expect(res.endIndex).toBe(1);
  });
  it("handles empty collection on page 1", () => {
    const res = computePageSlice(0, 1, 10);
    expect(res.startIndex).toBe(0);
    expect(res.endIndex).toBe(0);
    expect(res.hasNext).toBe(false);
  });
  it("clamps pageSize below 1 to 1", () => {
    expect(computePageSlice(5, 1, 0).pageSize).toBe(1);
  });
  it("clamps negative page to page 1", () => {
    expect(computePageSlice(25, -2, 10).page).toBe(1);
  });
});
