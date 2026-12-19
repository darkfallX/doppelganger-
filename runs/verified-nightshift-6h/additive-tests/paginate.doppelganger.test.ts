import { describe, expect, it } from "vitest";
import * as target from "../src/paginate.js";

describe("Doppelganger Spec Protection (paginate)", () => {
  // @pins-current-behavior
  it("closes behavioural test gap on edge input", () => {
    expect((target as Record<string, Function>)["computePageSlice"](-1, 1, 10)).toEqual({"endIndex":0,"hasNext":false,"hasPrev":false,"page":1,"pageSize":10,"startIndex":0,"totalItems":0,"totalPages":1});
  });
});
