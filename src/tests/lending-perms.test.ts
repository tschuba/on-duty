import { describe, it, expect } from "vitest";
import { canReadLending } from "../lib/lending-perms.js";

describe("canReadLending", () => {
  it("accepts lending:read", () => expect(canReadLending(new Set(["lending:read"]))).toBe(true));
  it("accepts lending:manage alone (schließt Lesen ein)", () =>
    expect(canReadLending(new Set(["lending:manage"]))).toBe(true));
  it("rejects unrelated permissions", () =>
    expect(canReadLending(new Set(["inventory:read", "cash:manage"]))).toBe(false));
  it("rejects an empty set", () => expect(canReadLending(new Set())).toBe(false));
});
