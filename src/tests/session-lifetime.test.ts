import { describe, expect, it } from "vitest";
import { parseSessionLifetime } from "../lib/session-lifetime.js";

describe("parseSessionLifetime", () => {
  it("treats plain numbers as minutes", () => {
    expect(parseSessionLifetime("30")).toBe(1800);
    expect(parseSessionLifetime("0")).toBe(0);
  });
  it("parses d/h/m/s suffixes into seconds", () => {
    expect(parseSessionLifetime("7d")).toBe(7 * 86400);
    expect(parseSessionLifetime("24h")).toBe(86400);
    expect(parseSessionLifetime("30m")).toBe(1800);
    expect(parseSessionLifetime("45s")).toBe(45);
  });
  it("falls back to 7 days for invalid or empty input", () => {
    const week = 7 * 86400;
    for (const v of ["", "  ", "abc", "7x", "d7", "1.5h", "-2h", "7 d"])
      expect(parseSessionLifetime(v)).toBe(week);
  });
});
