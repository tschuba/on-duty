// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

const kind = (k: string, checked = true) => `<div>
  <label><input type="checkbox" name="${k}" data-kind="${k}"${checked ? " checked" : ""}></label>
  <div><label><input type="text" name="title_${k}"></label></div>
</div>`;
const DOM = (a = true, b = true) =>
  `<form id="f">${kind("jubilee", a)}${kind("birthday", b)}</form>`;
const $ = (sel: string) => document.querySelector(sel) as HTMLInputElement;
const toggle = (name: string, on: boolean) => {
  $(`[name="${name}"]`).checked = on;
  $(`[name="${name}"]`).dispatchEvent(new Event("change", { bubbles: true }));
};
const hiddenTitle = (k: string) =>
  $(`[name="title_${k}"]`).closest("label")!.parentElement!.classList.contains("hidden");

const load = async (html: string) => {
  vi.resetModules();
  document.body.innerHTML = html;
  await import("../browser/anniversary-year-form.js");
};

describe("anniversary year form", () => {
  beforeEach(() => {
    delete (window as any).__anniversaryYearFormBound;
  });

  it("hides and disables the title of an unchecked kind on load", async () => {
    await load(DOM(true, false));
    expect($('[name="title_birthday"]').disabled).toBe(true);
    expect(hiddenTitle("birthday")).toBe(true);
    expect($('[name="title_jubilee"]').disabled).toBe(false);
    expect(hiddenTitle("jubilee")).toBe(false);
  });

  it("follows the toggle", async () => {
    await load(DOM());
    toggle("birthday", false);
    expect($('[name="title_birthday"]').disabled).toBe(true);
    expect(hiddenTitle("birthday")).toBe(true);
    toggle("birthday", true);
    expect($('[name="title_birthday"]').disabled).toBe(false);
    expect(hiddenTitle("birthday")).toBe(false);
  });

  it("keeps at least one toggle on", async () => {
    await load(DOM(true, false));
    toggle("jubilee", false);
    expect($('[name="birthday"]').checked).toBe(true);
    expect($('[name="title_birthday"]').disabled).toBe(false);
  });

  it("initialises a form that is loaded later (htmx overlay)", async () => {
    await load("");
    document.body.innerHTML = DOM(true, false);
    await import("../browser/anniversary-year-form.js"); // zweiter Lauf des Script-Tags
    vi.resetModules();
    await import("../browser/anniversary-year-form.js");
    expect($('[name="title_birthday"]').disabled).toBe(true);
    toggle("birthday", true);
    expect($('[name="title_birthday"]').disabled).toBe(false);
  });
});
