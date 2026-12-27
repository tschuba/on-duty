// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

const DOM = `<form id="f">
<div id="item-picker"><input type="hidden" name="inventoryItemId" value=""><input name="q" value="Zelt"></div>
<div id="lend-config" class="hidden"><div id="lend-config-max" class="hidden"></div>
<input type="checkbox" name="publicRequestable" value="1" checked></div>
<div id="borrower-picker"><input type="hidden" id="borrower-personId" name="borrowerPersonId" value="p1"></div>
<div id="borrower-fields" class="hidden">
<input id="borrower-firstName" name="firstName"><input id="borrower-lastName" name="lastName">
<input id="borrower-companyName" name="companyName"><input id="borrower-email" name="email"><input id="borrower-phone" name="phone"></div>
<input name="quantity" value="2"><input name="plannedFrom" value="2026-01-02"></form>`;
const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const emit = (root: string, type: string, detail?: object) =>
  $(root).dispatchEvent(new CustomEvent(type, { bubbles: true, detail }));

describe("loan form", () => {
  beforeEach(async () => {
    vi.resetModules();
    delete (window as any).__loanFormBound;
    document.body.innerHTML = DOM;
    await import("../browser/loan-form.js");
  });

  it("item without lending entry shows the config card and max field only for stock > 1", () => {
    emit("item-picker", "picker:select", { lendable: "0", stock: "5" });
    expect($("lend-config").classList.contains("hidden")).toBe(false);
    expect($("lend-config-max").classList.contains("hidden")).toBe(false);
    expect((document.querySelector("[name=quantity]") as HTMLInputElement).max).toBe("5");
    emit("item-picker", "picker:select", { lendable: "0", stock: "1" });
    expect($("lend-config-max").classList.contains("hidden")).toBe(true);
  });

  it("lendable item hides the config card, clear hides it too", () => {
    emit("item-picker", "picker:select", { lendable: "0", stock: "3" });
    emit("item-picker", "picker:select", { lendable: "1", stock: "3" });
    expect($("lend-config").classList.contains("hidden")).toBe(true);
    emit("item-picker", "picker:select", { lendable: "0", stock: "3" });
    emit("item-picker", "picker:clear");
    expect($("lend-config").classList.contains("hidden")).toBe(true);
  });

  it("create navigates to the inventory with the form state, minus item fields", () => {
    const loc = { href: "" };
    vi.stubGlobal("location", loc);
    emit("item-picker", "picker:create");
    const url = new URL(loc.href, "http://x");
    expect(url.pathname).toBe("/inventory/new");
    expect(url.searchParams.get("lendable")).toBe("1");
    const back = url.searchParams.get("returnTo")!;
    expect(back).toContain("/inventory/lending/loans/new?");
    expect(back).toContain("plannedFrom=2026-01-02");
    expect(back).toContain("borrowerPersonId=p1");
    expect(back.endsWith("item={id}")).toBe(true);
    for (const skipped of ["q=", "inventoryItemId", "publicRequestable"])
      expect(back).not.toContain(skipped);
    vi.unstubAllGlobals();
  });

  it("borrower select fills and shows the fields, clear empties and hides them", () => {
    emit("borrower-picker", "picker:select", {
      firstName: "Anna",
      lastName: "Alt",
      email: "a@x.de",
    });
    expect($("borrower-firstName").value).toBe("Anna");
    expect($("borrower-phone").value).toBe("");
    expect($("borrower-fields").classList.contains("hidden")).toBe(false);
    emit("borrower-picker", "picker:clear");
    expect($("borrower-firstName").value).toBe("");
    expect($("borrower-fields").classList.contains("hidden")).toBe(true);
  });

  it("borrower create resets the person id and shows empty fields", () => {
    emit("borrower-picker", "picker:select", { firstName: "Anna" });
    emit("borrower-picker", "picker:create");
    expect($("borrower-personId").value).toBe("");
    expect($("borrower-firstName").value).toBe("");
    expect($("borrower-fields").classList.contains("hidden")).toBe(false);
  });
});
