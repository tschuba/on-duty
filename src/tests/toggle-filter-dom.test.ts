// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

describe("toggle filter", () => {
  beforeEach(() => {
    delete (window as any).__toggleFilterBound;
    vi.resetModules();
    document.body.innerHTML = `<input id="t" type="checkbox" data-href="/inventory?x=1"><input id="o" type="checkbox">`;
  });

  it("navigates to data-href on change and ignores other fields", async () => {
    const loc = { href: "/inventory" };
    Object.defineProperty(window, "location", { value: loc, configurable: true });
    await import("../browser/toggle-filter.js");
    document.getElementById("o")!.dispatchEvent(new Event("change", { bubbles: true }));
    expect(loc.href).toBe("/inventory");
    document.getElementById("t")!.dispatchEvent(new Event("change", { bubbles: true }));
    expect(loc.href).toBe("/inventory?x=1");
  });
});
