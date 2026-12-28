// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const HTML = (qty: string, single = "") => `
<input id="inventory-quantity" value="${qty}">
<div data-numlist>
  <div data-numlist-single><input value="${single}"></div>
  <div data-numlist-multi class="hidden">
    <div data-chip-input><span data-chip="7"><input type="hidden" value="7"></span></div>
  </div>
</div>`;
const q = <T extends Element>(s: string) => document.querySelector(s) as T;

const bound: Array<[string, EventListenerOrEventListenerObject]> = [];
beforeEach(() => {
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation((type, fn, opts) => {
    bound.push([type, fn]);
    add(type, fn, opts);
  });
  const w = window as unknown as Record<string, unknown>;
  delete w.__numListBound;
  delete w.chipAdd;
  delete w.chipRefresh;
  vi.resetModules();
});
afterEach(() => {
  for (const [t, fn] of bound.splice(0)) document.removeEventListener(t, fn);
  vi.restoreAllMocks();
});

async function load(html: string) {
  document.body.innerHTML = html;
  await import("../browser/inventory-num-lists.js");
}

describe("inventory number lists", () => {
  it("shows the single field for quantity 1", async () => {
    await load(HTML("1"));
    expect(q("[data-numlist-single]").classList.contains("hidden")).toBe(false);
    expect(q("[data-numlist-multi]").classList.contains("hidden")).toBe(true);
    expect(q<HTMLInputElement>("[data-numlist-single] input").disabled).toBe(false);
    expect(q<HTMLInputElement>("[data-chip] input").disabled).toBe(true);
  });

  it("switches to chips for quantity > 1 and hands over the single value", async () => {
    const chipAdd = vi.fn();
    const chipRefresh = vi.fn();
    Object.assign(window, { chipAdd, chipRefresh });
    await load(HTML("1", "42"));
    const qty = q<HTMLInputElement>("#inventory-quantity");
    qty.value = "3";
    qty.dispatchEvent(new Event("input", { bubbles: true }));
    expect(q("[data-numlist-multi]").classList.contains("hidden")).toBe(false);
    expect(q<HTMLInputElement>("[data-numlist-single] input").disabled).toBe(true);
    expect(q<HTMLInputElement>("[data-chip] input").disabled).toBe(false);
    expect(chipAdd).toHaveBeenCalledWith(q("[data-chip-input]"), "42");
    expect(chipRefresh).toHaveBeenCalled();
  });

  it("takes the first chip back into the single field", async () => {
    await load(HTML("3"));
    const qty = q<HTMLInputElement>("#inventory-quantity");
    qty.value = "1";
    qty.dispatchEvent(new Event("input", { bubbles: true }));
    expect(q<HTMLInputElement>("[data-numlist-single] input").value).toBe("7");
  });

  it("syncs again for a freshly loaded form without double binding", async () => {
    await load(HTML("1"));
    document.body.innerHTML = HTML("2");
    vi.resetModules();
    await import("../browser/inventory-num-lists.js");
    expect(q("[data-numlist-multi]").classList.contains("hidden")).toBe(false);
    expect(bound.filter(([t]) => t === "input")).toHaveLength(1);
  });
});
