import { describe, expect, it } from "vitest";
import * as target from "../src/unitLedger.js";

describe("Doppelganger Spec Protection (unitLedger)", () => {
  // @pins-current-behavior
  it("closes behavioural test gap on edge input", () => {
    expect((target as Record<string, Function>)["allocateByWeights"](2, [1,1,1])).toEqual([0.67,0.67,0.66]);
  });
});
