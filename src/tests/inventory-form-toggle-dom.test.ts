// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const bound: Array<[EventTarget, string, EventListenerOrEventListenerObject, unknown]> = [];
function spy(target: EventTarget) {
  const add = target.addEventListener.bind(target);
  vi.spyOn(target, "addEventListener").mockImplementation(((
    type: string,
    fn: EventListenerOrEventListenerObject,
    opts?: unknown,
  ) => {
    bound.push([target, type, fn, opts]);
    add(type, fn, opts as AddEventListenerOptions);
  }) as typeof target.addEventListener);
}
beforeEach(() => {
  spy(document);
  delete (window as unknown as Record<string, unknown>).__inventoryFormToggleBound;
  vi.resetModules();
});
afterEach(() => {
  for (const [t, type, fn, opts] of bound.splice(0)) {
    t.removeEventListener(type, fn, opts as EventListenerOptions);
  }
  vi.restoreAllMocks();
});

const q = <T extends Element>(s: string) => document.querySelector(s) as T;

const HTML = `
<input type="checkbox" name="enabledFields" value="quantity" data-key="quantity" checked>
<input type="checkbox" name="enabledFields" value="numbers" data-key="numbers" data-free="1">
<input type="number" id="inventory-quantity" value="3">
<div id="single" data-field="quantity" data-show-batch="false"></div>
<div id="batch" data-field="quantity" data-show-batch="true"></div>
<div id="numbers" data-field="numbers" data-section="numbers"></div>
<span data-count-badge="num"></span>
<div data-section="num"><input name="num" value="a"><input name="num" value=" "></div>`;

async function load() {
  document.body.innerHTML = HTML;
  await import("../browser/inventory-form-toggle.js");
}

describe("inventory form toggle", () => {
  it("shows batch fields for quantity > 1 and hides fields of disabled sections", async () => {
    await load();
    expect(q("#batch").classList.contains("hidden")).toBe(false);
    expect(q("#single").classList.contains("hidden")).toBe(true);
    expect(q("#numbers").classList.contains("hidden")).toBe(true);
  });

  it("updates on quantity input", async () => {
    await load();
    const qty = q<HTMLInputElement>("#inventory-quantity");
    qty.value = "1";
    qty.dispatchEvent(new Event("input", { bubbles: true }));
    expect(q("#batch").classList.contains("hidden")).toBe(true);
    expect(q("#single").classList.contains("hidden")).toBe(false);
  });

  it("resets stale quantity to 1 when the quantity field is off", async () => {
    document.body.innerHTML = HTML;
    q<HTMLInputElement>("input[value=quantity]").checked = false;
    await import("../browser/inventory-form-toggle.js");
    expect(q<HTMLInputElement>("#inventory-quantity").value).toBe("1");
  });

  it("toggles sections and marks new ones on checkbox change", async () => {
    await load();
    const cb = q<HTMLInputElement>("input[value=numbers]");
    cb.checked = true;
    cb.dispatchEvent(new Event("change", { bubbles: true }));
    expect(q("#numbers").classList.contains("hidden")).toBe(false);
    expect(q("#numbers").classList.contains("field-new")).toBe(true);
  });

  it("renders the count badge as n/quantity", async () => {
    await load();
    expect(q("[data-count-badge]").textContent).toBe("1/3");
  });
});
