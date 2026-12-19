import { describe, expect, it } from "vitest";
import { matchesCronUtc } from "../src/cronWindow.js";

describe("matchesCronUtc", () => {
  it("matches weekday business hours using step minutes", () => {
    // Wed 2026-12-16 10:15 UTC (dow = 3)
    const ts = Date.UTC(2026, 11, 16, 10, 15);
    expect(matchesCronUtc("*/15 9-17 * * 1-5", ts)).toBe(true);
    expect(matchesCronUtc("*/15 11-17 * * 1-5", ts)).toBe(false);
  });

  it("rejects malformed patterns", () => {
    expect(() => matchesCronUtc("* * *", Date.UTC(2026, 0, 1))).toThrow();
  });
});
