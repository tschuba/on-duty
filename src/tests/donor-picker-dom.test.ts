// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

const FIELDS = ["firstName", "lastName", "street", "houseNumber", "zip", "city", "companyName"];
const DOM = `<div id="donor-picker"><div data-picker id="p"></div><input id="donor-personId" value="x">
<div id="donor-fields" class="hidden">${FIELDS.map((f) => `<input id="donor-${f}" value="old">`).join("")}</div></div>`;
const $ = (id: string) => document.getElementById(id) as HTMLInputElement;
const emit = (type: string, detail?: object) =>
  $("p").dispatchEvent(new CustomEvent(type, { bubbles: true, detail }));

describe("donor picker", () => {
  beforeEach(async () => {
    vi.resetModules();
    delete (window as any).__donorPickerBound;
    document.body.innerHTML = DOM;
    await import("../browser/donor-picker.js");
  });

  it("select fills fields and shows them", () => {
    emit("picker:select", { firstName: "Anna", city: "Ort" });
    expect($("donor-firstName").value).toBe("Anna");
    expect($("donor-city").value).toBe("Ort");
    expect($("donor-street").value).toBe("");
    expect($("donor-fields").classList.contains("hidden")).toBe(false);
  });

  it("create clears person id and shows empty fields", () => {
    emit("picker:create");
    expect($("donor-personId").value).toBe("");
    expect($("donor-lastName").value).toBe("");
    expect($("donor-fields").classList.contains("hidden")).toBe(false);
  });

  it("clear hides fields", () => {
    emit("picker:select", { firstName: "A" });
    emit("picker:clear");
    expect($("donor-fields").classList.contains("hidden")).toBe(true);
  });

  it("ignores events outside the donor picker", () => {
    document.body.insertAdjacentHTML("beforeend", `<div id="other"></div>`);
    document
      .getElementById("other")!
      .dispatchEvent(new CustomEvent("picker:clear", { bubbles: true }));
    expect($("donor-fields").classList.contains("hidden")).toBe(true);
  });
});
