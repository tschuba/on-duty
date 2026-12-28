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
  spy(window);
  const w = window as unknown as Record<string, unknown>;
  for (const k of ["__batchAssignBound", "__fieldsPopoverBound", "__trixNoFilesBound"]) delete w[k];
  vi.resetModules();
});
afterEach(() => {
  for (const [t, type, fn, opts] of bound.splice(0)) {
    t.removeEventListener(type, fn, opts as EventListenerOptions);
  }
  vi.restoreAllMocks();
  localStorage.clear();
});

const q = <T extends Element>(s: string) => document.querySelector(s) as T;

describe("batch assignments", () => {
  const HTML = `
<div id="batch-assign-list" data-remove-label="Entfernen">
  <div data-assignment data-member-id="m1"><span>A</span><input class="assignment-qty" value="2"><button class="assignment-remove"></button></div>
</div>
<div id="batch-assign-search"><div data-picker><button class="picker-clear"></button></div></div>
<input id="inventory-assignments">`;

  async function load() {
    document.body.innerHTML = HTML;
    await import("../browser/batch-assignments.js");
  }
  const pick = (id: string, name: string) =>
    q("#batch-assign-search [data-picker]").dispatchEvent(
      new CustomEvent("picker:select", { bubbles: true, detail: { id, name } }),
    );
  const value = () => JSON.parse(q<HTMLInputElement>("#inventory-assignments").value);

  it("adds a picked member once, clears the picker and serializes", async () => {
    await load();
    const clear = vi.fn();
    q("#batch-assign-search .picker-clear").addEventListener("click", clear);
    pick("m2", "Bea");
    pick("m2", "Bea");
    expect(document.querySelectorAll("[data-assignment]")).toHaveLength(2);
    expect(value()).toEqual([
      { memberId: "m1", quantity: 2 },
      { memberId: "m2", quantity: 1 },
    ]);
    expect(clear).toHaveBeenCalledTimes(2);
    expect(q("[data-member-id=m2] .assignment-remove").getAttribute("aria-label")).toBe(
      "Entfernen",
    );
    expect(q("[data-member-id=m2] span").textContent).toBe("Bea");
  });

  it("escapes names as text", async () => {
    await load();
    pick("m3", "<b>x</b>");
    expect(q("[data-member-id=m3] span").innerHTML).toBe("&lt;b&gt;x&lt;/b&gt;");
  });

  it("updates on quantity input and removal", async () => {
    await load();
    const qty = q<HTMLInputElement>("[data-member-id=m1] .assignment-qty");
    qty.value = "0";
    qty.dispatchEvent(new Event("input", { bubbles: true }));
    expect(value()).toEqual([{ memberId: "m1", quantity: 1 }]);
    q<HTMLElement>(".assignment-remove").click();
    expect(value()).toEqual([]);
  });

  it("ignores picker events outside the batch search", async () => {
    await load();
    document.body.insertAdjacentHTML("beforeend", '<div id="other"></div>');
    q("#other").dispatchEvent(
      new CustomEvent("picker:select", { bubbles: true, detail: { id: "x", name: "X" } }),
    );
    expect(document.querySelectorAll("[data-assignment]")).toHaveLength(1);
  });

  it("does not bind twice when the script runs again", async () => {
    await load();
    vi.resetModules();
    await import("../browser/batch-assignments.js");
    pick("m2", "Bea");
    expect(document.querySelectorAll("[data-assignment]")).toHaveLength(2);
  });
});

describe("form fields popover", () => {
  const HTML = `<button popovertarget="fp">x</button>
<div id="fp" data-fields-popover><span data-arrow></span></div>`;

  async function load(open: boolean, width: number) {
    document.body.innerHTML = HTML;
    vi.spyOn(window, "innerWidth", "get").mockReturnValue(width);
    const pop = q<HTMLElement>("#fp");
    pop.matches = ((sel: string) => (sel === ":popover-open" ? open : false)) as typeof pop.matches;
    q("button").getBoundingClientRect = () =>
      ({ bottom: 40, left: 100, width: 20 }) as unknown as DOMRect;
    await import("../browser/form-fields-popover.js");
    return pop;
  }

  it("positions below the button when opened on wide screens", async () => {
    const pop = await load(true, 1024);
    pop.dispatchEvent(Object.assign(new Event("toggle"), { newState: "open" }));
    expect(pop.style.position).toBe("fixed");
    expect(pop.style.top).toBe("48px");
    expect(pop.style.left).toBe("100px");
    expect(q<HTMLElement>("[data-arrow]").style.left).not.toBe("");
  });

  it("clears inline styles on narrow screens (bottom sheet)", async () => {
    const pop = await load(true, 400);
    pop.style.top = "1px";
    pop.dispatchEvent(Object.assign(new Event("toggle"), { newState: "open" }));
    expect(pop.getAttribute("style")).toBeNull();
  });

  it("does nothing while closed", async () => {
    const pop = await load(false, 1024);
    pop.dispatchEvent(Object.assign(new Event("toggle"), { newState: "open" }));
    expect(pop.style.position).toBe("");
  });

  it("follows the button on scroll", async () => {
    const pop = await load(true, 1024);
    window.dispatchEvent(new Event("scroll"));
    expect(pop.style.top).toBe("48px");
  });
});

describe("page size restore", () => {
  async function load(url: string, saved: string | null) {
    document.body.innerHTML =
      '<script data-page-size-restore data-key="inventory_pageSize"></script>';
    if (saved) localStorage.setItem("inventory_pageSize", saved);
    const replace = vi.fn();
    vi.stubGlobal("location", { href: url, replace });
    await import("../browser/page-size-restore.js");
    vi.unstubAllGlobals();
    return replace;
  }

  it("reloads with the saved page size", async () => {
    const replace = await load("https://app.localhost/inventory?q=a", "50");
    expect(replace).toHaveBeenCalledWith("https://app.localhost/inventory?q=a&pageSize=50&page=1");
  });

  it("stays when the URL has a page size or nothing is saved", async () => {
    expect(await load("https://app.localhost/inventory?pageSize=10", "50")).not.toHaveBeenCalled();
    vi.resetModules();
    localStorage.clear();
    expect(await load("https://app.localhost/inventory", null)).not.toHaveBeenCalled();
  });
});

describe("trix no files", () => {
  it("prevents file accept once, even when the script runs again", async () => {
    await import("../browser/trix-no-files.js");
    vi.resetModules();
    await import("../browser/trix-no-files.js");
    const e = new Event("trix-file-accept", { cancelable: true });
    document.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(bound.filter(([, t]) => t === "trix-file-accept")).toHaveLength(1);
  });
});
