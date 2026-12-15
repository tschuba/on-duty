import { describe, it, expect } from "vitest";
import { safeEqual } from "../lib/secure-compare.js";

describe("safeEqual", () => {
  it("matches equal strings", () => expect(safeEqual("secret-123", "secret-123")).toBe(true));
  it("rejects different strings of equal length", () =>
    expect(safeEqual("secret-123", "secret-124")).toBe(false));
  it("rejects different lengths without throwing", () => expect(safeEqual("a", "abc")).toBe(false));
  it("handles empty strings", () => expect(safeEqual("", "")).toBe(true));
});

describe("safeEqual padding", () => {
  it("rejects a prefix of the secret", () => expect(safeEqual("secret", "secret-123")).toBe(false));
  it("rejects trailing NUL padding", () => expect(safeEqual("secret", "secret\0\0")).toBe(false));
  it("handles multibyte characters", () => expect(safeEqual("pässword", "pässword")).toBe(true));
});
