// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const bound: Array<[string, EventListenerOrEventListenerObject]> = [];
beforeEach(() => {
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation(((
    type: string,
    fn: EventListenerOrEventListenerObject,
  ) => {
    bound.push([type, fn]);
    add(type, fn);
  }) as typeof document.addEventListener);
  delete (window as unknown as Record<string, unknown>).__inspectionHistoryFilterBound;
  vi.resetModules();
  document.body.innerHTML = `
<select id="inspection-history"><option value=""></option><option value="a">A</option></select>
<table><tr data-history-row="a"></tr><tr data-history-row="b"></tr></table>`;
});
afterEach(() => {
  for (const [type, fn] of bound.splice(0)) document.removeEventListener(type, fn);
  vi.restoreAllMocks();
});

it("hides history rows of other inspections and shows all again", async () => {
  await import("../browser/inspection-history-filter.js");
  const sel = document.getElementById("inspection-history") as HTMLSelectElement;
  const hidden = () =>
    [...document.querySelectorAll<HTMLElement>("[data-history-row]")].map((r) => r.hidden);
  sel.value = "a";
  sel.dispatchEvent(new Event("change", { bubbles: true }));
  expect(hidden()).toEqual([false, true]);
  sel.value = "";
  sel.dispatchEvent(new Event("change", { bubbles: true }));
  expect(hidden()).toEqual([false, false]);
});
