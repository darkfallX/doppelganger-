import { describe, expect, it } from "vitest";
import * as target from "../src/naturalSort.js";

describe("Doppelganger Spec Protection (naturalSort)", () => {
  // @pins-current-behavior
  it("closes behavioural test gap on edge input", () => {
    expect((target as Record<string, Function>)["compareNatural"]("release-12", "Release-9")).toEqual(3);
  });
});
