import { describe, expect, it } from "vitest";
import { formatDuration, parseDuration } from "../src/duration.js";

describe("duration", () => {
  it("parses simple compound durations", () => {
    expect(parseDuration("1h 30m")).toBe(5_400_000);
    expect(parseDuration("45s")).toBe(45_000);
  });

  it("formats durations cleanly", () => {
    expect(formatDuration(3_661_000)).toBe("1h 1m 1s");
  });
});
