import { describe, expect, it } from "vitest";
import { parseQuery, stringifyQuery } from "../src/queryCodec.js";

describe("queryCodec", () => {
  it("round-trips flat query objects", () => {
    const qs = stringifyQuery({ b: "two words", a: 1, skip: undefined });
    expect(qs).toBe("a=1&b=two%20words");
    expect(parseQuery(`?${qs}`)).toEqual({ a: "1", b: "two words" });
  });
});
