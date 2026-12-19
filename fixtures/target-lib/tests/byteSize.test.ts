import { describe, expect, it } from "vitest";
import { formatBytes } from "../src/byteSize.js";

describe("formatBytes", () => {
  it("formats SI and IEC units", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1500)).toBe("1.5 KB");
    expect(formatBytes(1536, true)).toBe("1.5 KiB");
    expect(formatBytes(-2048, true, 0)).toBe("-2 KiB");
  });

  it("handles non-finite input", () => {
    expect(formatBytes(Number.NaN)).toBe("0 B");
  });
});
