import { describe, expect, it } from "vitest";
import { fillReturnTo, returnToOf, safeReturnTo, withReturnTo } from "../lib/return-to.js";

describe("safeReturnTo", () => {
  it("accepts same-origin paths only", () => {
    expect(safeReturnTo("/inventory/x?a=1")).toBe("/inventory/x?a=1");
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "evil", "", undefined])
      expect(safeReturnTo(bad)).toBeUndefined();
  });
});

describe("fillReturnTo", () => {
  it("fills or drops the {id} parameter", () => {
    expect(fillReturnTo("/a/new?x=1&item={id}", "42")).toBe("/a/new?x=1&item=42");
    expect(fillReturnTo("/a/new?x=1&item={id}")).toBe("/a/new?x=1");
  });
});

describe("withReturnTo", () => {
  it("appends a validated returnTo and keeps the query", () => {
    expect(withReturnTo("/members/1/edit", "/donations?page=2")).toBe(
      "/members/1/edit?returnTo=%2Fdonations%3Fpage%3D2",
    );
    expect(withReturnTo("/a?x=1", "/b")).toBe("/a?x=1&returnTo=%2Fb");
    expect(withReturnTo("/a?x=1", "https://evil.com")).toBe("/a?x=1");
    expect(withReturnTo("/a", undefined)).toBe("/a");
  });
});

describe("returnToOf", () => {
  it("prefers the form field, falls back to the query, drops invalid values", () => {
    const c = (q?: string) => ({ req: { query: () => q } });
    expect(returnToOf(c("/q"), { returnTo: "/b" })).toBe("/b");
    expect(returnToOf(c("/q"))).toBe("/q");
    expect(returnToOf(c("//evil"), { returnTo: "x" })).toBeUndefined();
  });
});
