// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const BAR = (key: string) => `<div data-stats-bar data-key="${key}">
  <button type="button" data-stats-toggle aria-expanded="true"><span data-stats-summary class="hidden"></span></button>
  <div data-stats-body></div>
</div>`;
const $ = (s: string, root: ParentNode = document) => root.querySelector(s) as HTMLElement;
const bars = () => [...document.querySelectorAll<HTMLElement>("[data-stats-bar]")];

// Das Modul bindet an document; Handler früherer Tests würden sich sonst aufsummieren.
const handlers: EventListenerOrEventListenerObject[] = [];
beforeEach(() => {
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation((type, fn, opts) => {
    handlers.push(fn as EventListener);
    add(type, fn, opts);
  });
  localStorage.clear();
  delete (window as unknown as { __statsBarBound?: boolean }).__statsBarBound;
  vi.resetModules();
});

afterEach(() => {
  for (const fn of handlers.splice(0)) document.removeEventListener("click", fn);
  vi.restoreAllMocks();
});

async function load(html: string) {
  document.body.innerHTML = html;
  await import("../browser/stats-bar.js");
}

describe("stats bar", () => {
  it("stays expanded without a stored value", async () => {
    await load(BAR("a"));
    expect($("[data-stats-body]").hasAttribute("data-collapsed")).toBe(false);
    expect($("[data-stats-toggle]").getAttribute("aria-expanded")).toBe("true");
    expect($("[data-stats-summary]").classList.contains("hidden")).toBe(true);
  });

  it("applies the stored collapsed state on load (no flash)", async () => {
    localStorage.setItem("a", "0");
    await load(BAR("a") + BAR("b"));
    const [a, b] = bars();
    expect($("[data-stats-body]", a).hasAttribute("data-collapsed")).toBe(true);
    expect($("[data-stats-body]", a).hasAttribute("inert")).toBe(true);
    expect($("[data-stats-toggle]", a).getAttribute("aria-expanded")).toBe("false");
    expect($("[data-stats-summary]", a).classList.contains("flex")).toBe(true);
    expect($("[data-stats-body]", b).hasAttribute("data-collapsed")).toBe(false);
  });

  it("toggles one bar by click and remembers it", async () => {
    await load(BAR("a") + BAR("b"));
    const [a, b] = bars();
    $("[data-stats-toggle]", a).click();
    expect(localStorage.getItem("a")).toBe("0");
    expect($("[data-stats-body]", a).hasAttribute("data-collapsed")).toBe(true);
    expect($("[data-stats-body]", b).hasAttribute("data-collapsed")).toBe(false);
    $("[data-stats-toggle]", a).click();
    expect(localStorage.getItem("a")).toBe("1");
    expect($("[data-stats-body]", a).hasAttribute("inert")).toBe(false);
    expect($("[data-stats-summary]", a).classList.contains("hidden")).toBe(true);
  });

  it("ignores clicks elsewhere and binds the click handler only once", async () => {
    await load(BAR("a"));
    document.body.click();
    expect(localStorage.length).toBe(0);
    await import("../browser/stats-bar.js"); // cached, same module
    vi.resetModules();
    await import("../browser/stats-bar.js"); // reloaded, guard prevents a second handler
    $("[data-stats-toggle]").click();
    expect(localStorage.getItem("a")).toBe("0");
  });
});
