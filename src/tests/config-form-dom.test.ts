// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

const DOM = `<button id="config-save" disabled></button>
<form id="config-form">
  <input type="search" id="config-search">
  <input type="checkbox" id="config-filter">
  <table><tbody>
    <tr data-config-row data-writable="0"><td>ORG_URL</td><td></td></tr>
    <tr data-config-row data-writable="1"><td>ORG_NAME</td><td><input name="ORG_NAME" value="a"></td></tr>
    <tr data-config-row data-writable="1"><td>SESSION_LIFETIME</td><td></td></tr>
  </tbody></table>
</form>`;
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-config-row]")];
const hidden = () => rows().map((r) => r.hidden);

describe("config form", () => {
  beforeEach(async () => {
    vi.resetModules();
    document.body.innerHTML = DOM;
    await import("../browser/config-form.js");
  });

  it("enables save only while the form differs from its initial state", () => {
    const input = $<HTMLInputElement>("[name=ORG_NAME]");
    const save = $<HTMLButtonElement>("#config-save");
    input.value = "b";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(save.disabled).toBe(false);
    input.value = "a";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(save.disabled).toBe(true);
  });

  it("filters rows by search text", () => {
    const search = $<HTMLInputElement>("#config-search");
    search.value = " session ";
    search.dispatchEvent(new Event("input"));
    expect(hidden()).toEqual([true, true, false]);
  });

  it("hides read-only rows with the writable filter", () => {
    const f = $<HTMLInputElement>("#config-filter");
    f.checked = true;
    f.dispatchEvent(new Event("change"));
    expect(hidden()).toEqual([true, false, false]);
  });

  it("does not submit on Enter in the search field", () => {
    const e = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
    $("#config-search").dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
  });
});
