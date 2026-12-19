import { describe, expect, it } from "vitest";
import { isDateInRangeUtc, normalizeIsoDate } from "../src/dateWindow.js";

describe("dateWindow", () => {
  it("normalizes standard ISO dates", () => {
    expect(normalizeIsoDate("2025-04-15")).toBe("2025-04-15");
  });
  it("trims surrounding whitespace", () => {
    expect(normalizeIsoDate(" 2026-12-01 ")).toBe("2026-12-01");
  });
  it("accepts valid leap day 2024-02-29", () => {
    expect(normalizeIsoDate("2024-02-29")).toBe("2024-02-29");
  });
  it("rejects malformed date format", () => {
    expect(() => normalizeIsoDate("2025/04/15")).toThrow(RangeError);
  });
  it("rejects month 13", () => {
    expect(() => normalizeIsoDate("2025-13-01")).toThrow(RangeError);
  });
  it("rejects day 00", () => {
    expect(() => normalizeIsoDate("2025-04-00")).toThrow(RangeError);
  });
  it("checks timestamp inside inclusive range", () => {
    expect(isDateInRangeUtc(Date.UTC(2025, 3, 15, 12, 0), "2025-04-01", "2025-04-30")).toBe(true);
  });
  it("checks timestamp outside range", () => {
    expect(isDateInRangeUtc(Date.UTC(2025, 4, 1, 0, 0), "2025-04-01", "2025-04-30")).toBe(false);
  });
});
