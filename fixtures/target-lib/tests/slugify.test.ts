import { describe, expect, it } from "vitest";
import { slugify } from "../src/slugify.js";

describe("slugify", () => {
  it("normalizes unicode and punctuation", () => {
    expect(slugify("Café & Bar!!")).toBe("cafe-bar");
    expect(slugify("  Hello   World  ")).toBe("hello-world");
  });

  it("truncates cleanly at maxLength without trailing hyphen", () => {
    expect(slugify("night-shift-hackathon", 11)).toBe("night-shift");
    expect(slugify("night-shift-hackathon", 12)).toBe("night-shift");
  });

  it("handles empty string", () => {
    expect(slugify("")).toBe("");
    expect(slugify("---")).toBe("");
  });
});
