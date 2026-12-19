import { describe, expect, it } from "vitest";
import { normalizeEmail } from "../src/schemaGuard.js";

describe("schemaGuard", () => {
  it("normalizes a basic lowercase email", () => {
    expect(normalizeEmail("dev@example.com")).toBe("dev@example.com");
  });
  it("lowercases uppercase domain", () => {
    expect(normalizeEmail("dev@EXAMPLE.COM")).toBe("dev@example.com");
  });
  it("trims surrounding spaces", () => {
    expect(normalizeEmail("  user@domain.org  ")).toBe("user@domain.org");
  });
  it("rejects missing @ symbol", () => {
    expect(normalizeEmail("invalid-email")).toBeNull();
  });
  it("rejects multiple @ symbols", () => {
    expect(normalizeEmail("a@b@c.com")).toBeNull();
  });
  it("rejects domain without dot", () => {
    expect(normalizeEmail("user@localhost")).toBeNull();
  });
  it("rejects whitespace inside local part", () => {
    expect(normalizeEmail("bad user@example.com")).toBeNull();
  });
  it("rejects consecutive dots in domain", () => {
    expect(normalizeEmail("user@example..com")).toBeNull();
  });
});
