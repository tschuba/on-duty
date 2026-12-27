// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

const box = (v: string) => `<input type="checkbox" name="permissions" value="${v}">`;
const DOM = `<form id="admin-permissions-form">${box("members:read")}${box("members:write")}${box("members:delete")}${box("cash:read")}<div data-scope id="scope"></div></form>`;
const $ = (sel: string) => document.querySelector(sel) as HTMLInputElement;
const toggle = (value: string, on: boolean) => {
  const el = $(`[value="${value}"]`);
  el.checked = on;
  el.dispatchEvent(new Event("change", { bubbles: true }));
};

describe("permission form", () => {
  beforeEach(async () => {
    vi.resetModules();
    delete (window as any).__permissionFormBound;
    document.body.innerHTML = DOM;
    await import("../browser/permission-form.js");
  });

  it("hides the scope on load without a members permission", () => {
    expect($("#scope").hidden).toBe(true);
  });

  it.each(["members:read", "members:write", "members:delete"])("%s shows the scope", (p) => {
    toggle(p, true);
    expect($("#scope").hidden).toBe(false);
    toggle(p, false);
    expect($("#scope").hidden).toBe(true);
  });

  it("other permissions leave it hidden, and it stays shown while one members permission is left", () => {
    toggle("cash:read", true);
    expect($("#scope").hidden).toBe(true);
    toggle("members:read", true);
    toggle("members:write", true);
    toggle("members:read", false);
    expect($("#scope").hidden).toBe(false);
  });

  it("shows the scope on load when a members permission is already checked", async () => {
    vi.resetModules();
    delete (window as any).__permissionFormBound;
    document.body.innerHTML = DOM.replace('value="members:write"', 'value="members:write" checked');
    await import("../browser/permission-form.js");
    expect($("#scope").hidden).toBe(false);
  });
});
