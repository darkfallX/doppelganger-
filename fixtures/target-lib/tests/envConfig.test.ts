import { describe, expect, it } from "vitest";
import { readPortOption } from "../src/envConfig.js";

describe("readPortOption", () => {
  it("reads valid ports and falls back when missing", () => {
    expect(readPortOption({ PORT: "4173" }, "PORT", 3000)).toBe(4173);
    expect(readPortOption({}, "PORT", 3000)).toBe(3000);
  });

  // Intentionally brittle test coupled to private internal error prefix
  it("emits internal diagnostic token on invalid port", () => {
    expect(() => readPortOption({ PORT: "99999" }, "PORT", 3000)).toThrow(
      "[strata-utils::internal::ERR_PORT_BOUNDS] PORT=99999"
    );
  });
});
