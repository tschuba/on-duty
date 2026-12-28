// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const bound: Array<[EventTarget, string, EventListenerOrEventListenerObject]> = [];
beforeEach(() => {
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation(((
    type: string,
    fn: EventListenerOrEventListenerObject,
  ) => {
    bound.push([document, type, fn]);
    add(type, fn);
  }) as typeof document.addEventListener);
  delete (window as unknown as Record<string, unknown>).__inspectionRowsBound;
  vi.resetModules();
  document.body.innerHTML = `
<datalist id="inspection-names"><option value="HU" data-interval="12"></option></datalist>
<div id="inspection-rows"></div>
<template id="inspection-row-template"><div data-inspection-row><input name="insp_name"><input name="insp_interval"><button data-inspection-remove><i></i></button></div></template>
<button data-inspection-add>+</button>`;
});
afterEach(() => {
  for (const [t, type, fn] of bound.splice(0)) t.removeEventListener(type, fn);
  vi.restoreAllMocks();
});

const q = <T extends Element>(s: string) => document.querySelector(s) as T;
const rows = () => document.querySelectorAll("[data-inspection-row]");

it("adds and removes rows", async () => {
  await import("../browser/inspection-rows.js");
  q("[data-inspection-add]").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  q("[data-inspection-add]").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(rows()).toHaveLength(2);
  q("[data-inspection-remove] i").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(rows()).toHaveLength(1);
});

it("prefills the interval from the datalist only when empty", async () => {
  await import("../browser/inspection-rows.js");
  q("[data-inspection-add]").dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const name = q<HTMLInputElement>("[name=insp_name]");
  const interval = q<HTMLInputElement>("[name=insp_interval]");
  name.value = " hu ";
  name.dispatchEvent(new Event("change", { bubbles: true }));
  expect(interval.value).toBe("12");
  interval.value = "6";
  name.dispatchEvent(new Event("change", { bubbles: true }));
  expect(interval.value).toBe("6");
});
