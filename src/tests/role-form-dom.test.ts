// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const FORM = (allows: Record<string, boolean>, selected: string, checked: boolean) => `
<select id="role-type-select" data-allows='${JSON.stringify(allows)}'>
  <option value="a"${selected === "a" ? " selected" : ""}>A</option>
  <option value="b"${selected === "b" ? " selected" : ""}>B</option>
</select>
<input id="role-grants-active" type="checkbox"${checked ? " checked" : ""}>
<span id="role-grants-hint" class="hidden"></span>`;
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const bound: Array<[string, EventListenerOrEventListenerObject]> = [];
beforeEach(() => {
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation((type, fn, opts) => {
    bound.push([type, fn]);
    add(type, fn, opts);
  });
  delete (window as unknown as { __roleFormBound?: boolean }).__roleFormBound;
  vi.resetModules();
});
afterEach(() => {
  for (const [t, fn] of bound.splice(0)) document.removeEventListener(t, fn);
  vi.restoreAllMocks();
});

async function load(html: string) {
  document.body.innerHTML = html;
  await import("../browser/role-form.js");
}

describe("role form", () => {
  it("keeps the toggle for a type that allows it", async () => {
    await load(FORM({ a: true, b: false }, "a", true));
    expect(el<HTMLInputElement>("role-grants-active").disabled).toBe(false);
    expect(el<HTMLInputElement>("role-grants-active").checked).toBe(true);
    expect(el("role-grants-hint").classList.contains("hidden")).toBe(true);
  });

  it("clears, disables and explains it for a type that does not", async () => {
    await load(FORM({ a: true, b: false }, "b", true));
    expect(el<HTMLInputElement>("role-grants-active").disabled).toBe(true);
    expect(el<HTMLInputElement>("role-grants-active").checked).toBe(false);
    expect(el("role-grants-hint").classList.contains("hidden")).toBe(false);
  });

  it("follows type changes", async () => {
    await load(FORM({ a: true, b: false }, "a", true));
    const sel = el<HTMLSelectElement>("role-type-select");
    sel.value = "b";
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    expect(el<HTMLInputElement>("role-grants-active").disabled).toBe(true);
    sel.value = "a";
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    expect(el<HTMLInputElement>("role-grants-active").disabled).toBe(false);
    expect(el("role-grants-hint").classList.contains("hidden")).toBe(true);
  });

  it("syncs again when the script runs for a freshly loaded form (overlay) without double binding", async () => {
    await load(FORM({ a: true, b: false }, "a", false));
    document.body.innerHTML = FORM({ a: true, b: false }, "b", true);
    vi.resetModules();
    await import("../browser/role-form.js");
    expect(el<HTMLInputElement>("role-grants-active").disabled).toBe(true);
    const sel = el<HTMLSelectElement>("role-type-select");
    const before = vi.spyOn(el("role-grants-hint").classList, "toggle");
    sel.value = "a";
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    expect(before).toHaveBeenCalledTimes(1);
  });

  it("does nothing without the form and tolerates broken JSON", async () => {
    await load("<p>x</p>");
    vi.resetModules();
    await load(
      `<select id="role-type-select" data-allows="{oops"></select><input id="role-grants-active" type="checkbox" checked><span id="role-grants-hint"></span>`,
    );
    expect(el<HTMLInputElement>("role-grants-active").disabled).toBe(true);
  });
});
