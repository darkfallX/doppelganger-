import { describe, expect, it } from "vitest";
import * as target from "../src/dateWindow.js";

describe("Doppelganger Suspected Bug Pin (dateWindow)", () => {
  // @doppelganger-suspected-bug (2 clean-room Twins agreed against Original)
  it.fails("exposes behavioural discrepancy confirmed by independent clean-room twins", () => {
    expect(() => (target as Record<string, Function>)["normalizeIsoDate"]("2026-02-30")).toThrow();
  });
});
