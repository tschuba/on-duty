// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const bound: Array<[string, EventListenerOrEventListenerObject]> = [];
let lg = true;
beforeEach(() => {
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation((type, fn, opts) => {
    bound.push([type, fn]);
    add(type, fn, opts);
  });
  vi.stubGlobal("matchMedia", () => ({ matches: lg }));
  vi.resetModules();
  document.body.innerHTML = `<input type="checkbox" id="nav-drawer">
    <ul id="nav-menu"><li><details><summary id="s">G</summary><ul><li><a id="l" href="#x">x</a></li></ul></details></li></ul>
    <summary id="outside"></summary>`;
});
afterEach(() => {
  for (const [t, fn] of bound.splice(0)) document.removeEventListener(t, fn);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function init() {
  const { initNavMenu } = await import("../browser/nav-menu.js");
  initNavMenu();
}
const drawer = () => document.getElementById("nav-drawer") as HTMLInputElement;

describe("nav menu", () => {
  it("expands a collapsed sidebar when a group summary is clicked (lg)", async () => {
    lg = true;
    await init();
    const change = vi.fn();
    drawer().addEventListener("change", change);
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.getElementById("s")!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(drawer().checked).toBe(true);
    expect(change).toHaveBeenCalled();
    expect(document.querySelector("details")!.open).toBe(true);
  });

  it("leaves summaries alone when the sidebar is open or below lg or outside the menu", async () => {
    lg = true;
    await init();
    drawer().checked = true;
    let ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.getElementById("s")!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    drawer().checked = false;
    ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.getElementById("outside")!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.getElementById("l")!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(drawer().checked).toBe(false);
  });

  it("does nothing below lg", async () => {
    lg = false;
    await init();
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    document.getElementById("s")!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });
});
