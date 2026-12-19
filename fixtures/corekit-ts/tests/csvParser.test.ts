import { describe, expect, it } from "vitest";
import { parseCsvLine } from "../src/csvParser.js";

describe("csvParser", () => {
  it("returns empty array for empty line", () => {
    expect(parseCsvLine("")).toEqual([]);
  });
  it("splits simple comma fields", () => {
    expect(parseCsvLine("alpha,beta,gamma")).toEqual(["alpha", "beta", "gamma"]);
  });
  it("preserves comma inside quoted field", () => {
    expect(parseCsvLine('"hello, world",42')).toEqual(["hello, world", "42"]);
  });
  it("unescapes doubled quotes inside quoted field", () => {
    expect(parseCsvLine('"say ""hi""",ok')).toEqual(['say "hi"', "ok"]);
  });
  it("handles single unquoted value", () => {
    expect(parseCsvLine("solo")).toEqual(["solo"]);
  });
  it("preserves empty middle field", () => {
    expect(parseCsvLine("a,,c")).toEqual(["a", "", "c"]);
  });
  it("preserves empty trailing field", () => {
    expect(parseCsvLine("a,b,")).toEqual(["a", "b", ""]);
  });
  it("handles quoted empty string", () => {
    expect(parseCsvLine('"",x')).toEqual(["", "x"]);
  });
});
