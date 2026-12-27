// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const $ = (s: string) => document.querySelector(s) as HTMLElement;
const input = (id: string) => document.getElementById(id) as HTMLInputElement;

const NAVBAR = `
<button data-gs-sbtn><span data-gs-sdot class="hidden"></span></button>
<button data-gs-filter class="hidden btn-ghost"><span data-gs-fcount class="hidden"></span></button>
<label>
  <span data-gs-globalico></span>
  <button data-gs-pageico data-idle="Diese Seite" data-reset="Zurücksetzen" class="hidden"></button>
  <a data-gs-chip class="hidden"><span data-gs-chip-t></span></a>
  <input id="gs-input" data-page-text="Diese Seite"><kbd data-gs-mod>Strg K</kbd>
</label>
<div id="gs-results"></div>
<dialog id="gs-dialog"><label>
  <span data-gs-globalico></span>
  <button data-gs-pageico data-idle="Diese Seite" data-reset="Zurücksetzen" class="hidden"></button>
  <a data-gs-chip class="hidden"><span data-gs-chip-t></span></a>
  <input id="gs-input-m"></label><div id="gs-results-m"></div></dialog>`;
const PAGE = `<form id="pf"><input data-page-search data-label="Mitglieder" value="abc"></form>
<a data-page-chip href="/members">Mitglieder</a>
<dialog data-page-filter data-count="2"></dialog>`;

const bound: Array<[string, EventListenerOrEventListenerObject, unknown]> = [];
beforeEach(() => {
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation((type, fn, opts) => {
    bound.push([type, fn, opts]);
    add(type, fn, opts);
  });
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: matchesLg, media: q }));
  vi.resetModules();
});
afterEach(() => {
  for (const [t, fn, o] of bound.splice(0)) document.removeEventListener(t, fn, o as boolean);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
let matchesLg = true;

async function load(html: string) {
  document.body.innerHTML = html;
  // showModal/close fehlen in happy-dom teilweise
  const d = document.getElementById("gs-dialog") as HTMLDialogElement | null;
  if (d) {
    Object.defineProperty(d, "open", { configurable: true, get: () => d.hasAttribute("open") });
    d.showModal = () => d.setAttribute("open", "");
    d.close = () => {
      d.removeAttribute("open");
      d.dispatchEvent(new Event("close"));
    };
  }
  const f = document.querySelector("[data-page-filter]") as HTMLDialogElement | null;
  if (f) f.showModal = vi.fn();
  const { initGlobalSearch } = await import("../browser/global-search.js");
  initGlobalSearch();
}
const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  el.dispatchEvent(
    new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true, ...init }),
  );

describe("global search", () => {
  it("does nothing without the search markup", async () => {
    await load("<p>x</p>");
    expect(key(document.body, "k", { ctrlKey: true })).toBe(true);
  });

  it("shows initial page state: icons, chip, search button dot, filter count", async () => {
    await load(NAVBAR + PAGE);
    expect($("[data-gs-pageico]").classList.contains("hidden")).toBe(false);
    expect($("[data-gs-globalico]").classList.contains("hidden")).toBe(true);
    expect(input("gs-input").value).toBe("abc");
    expect(($("[data-gs-chip]") as HTMLAnchorElement).classList.contains("hidden")).toBe(false);
    expect($("[data-gs-chip-t]").textContent).toBe("Mitglieder");
    expect($("[data-gs-pageico]").hasAttribute("data-on")).toBe(true);
    expect($("[data-gs-sbtn]").classList.contains("btn-primary")).toBe(true);
    expect($("[data-gs-sdot]").classList.contains("hidden")).toBe(false);
    expect($("[data-gs-filter]").classList.contains("hidden")).toBe(false);
    expect($("[data-gs-filter]").classList.contains("btn-primary")).toBe(true);
    expect($("[data-gs-fcount]").textContent).toBe("2");
  });

  it("shows the global icon and no filter on pages without page search", async () => {
    await load(NAVBAR);
    expect($("[data-gs-globalico]").classList.contains("hidden")).toBe(false);
    expect($("[data-gs-pageico]").classList.contains("hidden")).toBe(true);
    expect($("[data-gs-filter]").classList.contains("hidden")).toBe(true);
    expect($("[data-gs-sbtn]").classList.contains("btn-primary")).toBe(false);
  });

  it("Ctrl+K focuses the desktop field, again blurs it", async () => {
    matchesLg = true;
    await load(NAVBAR);
    key(document.body, "k", { ctrlKey: true });
    expect(document.activeElement).toBe(input("gs-input"));
    key(document.body, "k", { metaKey: true });
    expect(document.activeElement).not.toBe(input("gs-input"));
  });

  it("opens the mobile dialog via Ctrl+K, the search button and /, closes via toggle", async () => {
    matchesLg = false;
    await load(NAVBAR);
    key(document.body, "k", { ctrlKey: true });
    expect((document.getElementById("gs-dialog") as HTMLDialogElement).hasAttribute("open")).toBe(
      true,
    );
    key(document.body, "k", { ctrlKey: true });
    expect((document.getElementById("gs-dialog") as HTMLDialogElement).hasAttribute("open")).toBe(
      false,
    );
    $("[data-gs-sbtn]").click();
    expect((document.getElementById("gs-dialog") as HTMLDialogElement).hasAttribute("open")).toBe(
      true,
    );
    (document.getElementById("gs-dialog") as HTMLDialogElement).close();
    input("gs-input-m").blur(); // Browser setzt den Fokus nach dem Schließen zurück
    key(document.body, "/");
    expect((document.getElementById("gs-dialog") as HTMLDialogElement).hasAttribute("open")).toBe(
      true,
    );
  });

  it("/ focuses the field but not while typing in another input", async () => {
    matchesLg = true;
    await load(`${NAVBAR}<input id="other">`);
    const other = input("other");
    other.focus();
    expect(key(other, "/")).toBe(true);
    other.blur();
    expect(key(document.body, "/")).toBe(false);
    expect(document.activeElement).toBe(input("gs-input"));
  });

  it("clears on Escape", async () => {
    await load(NAVBAR);
    const i = input("gs-input");
    i.value = "x";
    document.getElementById("gs-results")!.innerHTML = "<a data-gs-item></a>";
    key(i, "Escape");
    expect(i.value).toBe("");
    expect(document.getElementById("gs-results")!.innerHTML).toBe("");
  });

  it("navigates results with arrows and clicks the selected one on Enter", async () => {
    await load(NAVBAR);
    const r = document.getElementById("gs-results")!;
    r.innerHTML = `<a data-gs-item aria-selected="false" id="a"></a><a data-gs-item aria-selected="false" id="b"></a>`;
    for (const a of r.children) (a as HTMLElement).scrollIntoView = () => {};
    const click = vi.fn((e: Event) => e.preventDefault());
    r.querySelector("#a")!.addEventListener("click", click);
    key(input("gs-input"), "ArrowDown");
    expect(r.querySelector("#a")!.getAttribute("aria-selected")).toBe("true");
    key(input("gs-input"), "ArrowDown");
    expect(r.querySelector("#b")!.getAttribute("aria-selected")).toBe("true");
    key(input("gs-input"), "ArrowUp");
    key(input("gs-input"), "Enter");
    expect(click).toHaveBeenCalled();
  });

  it("adds a 'this page' entry for typed text and applies it on click", async () => {
    await load(NAVBAR + PAGE);
    const i = input("gs-input");
    const form = $("#pf") as HTMLFormElement;
    form.requestSubmit = vi.fn();
    i.value = "neu";
    i.dispatchEvent(new Event("input", { bubbles: true }));
    const entry = document.querySelector("#gs-results [data-gs-page]") as HTMLElement;
    expect(entry.textContent).toContain("Diese Seite: «neu»");
    expect(entry.textContent).toContain("Mitglieder");
    entry.click();
    expect(($("[data-page-search]") as HTMLInputElement).value).toBe("neu");
    expect(form.requestSubmit).toHaveBeenCalled();
  });

  it("resets the page search via the active page icon", async () => {
    await load(NAVBAR + PAGE);
    const form = $("#pf") as HTMLFormElement;
    form.requestSubmit = vi.fn();
    $("[data-gs-pageico]").click();
    expect(($("[data-page-search]") as HTMLInputElement).value).toBe("");
    expect(input("gs-input").value).toBe("");
    expect(form.requestSubmit).toHaveBeenCalled();
  });

  it("client page search filters via input event without submit", async () => {
    await load(`${NAVBAR}<input data-page-search data-client data-label="L" value="">`);
    const ps = $("[data-page-search]") as HTMLInputElement;
    const seen = vi.fn();
    ps.addEventListener("input", seen);
    const i = input("gs-input");
    i.value = "k";
    i.dispatchEvent(new Event("input", { bubbles: true }));
    (document.querySelector("[data-gs-page]") as HTMLElement).click();
    expect(ps.value).toBe("k");
    expect(seen).toHaveBeenCalled();
  });

  it("opens the filter dialog", async () => {
    await load(NAVBAR + PAGE);
    $("[data-gs-filter]").click();
    expect(($("[data-page-filter]") as HTMLDialogElement).showModal).toHaveBeenCalled();
  });

  it("suppresses the global request for the prefilled page term", async () => {
    await load(NAVBAR + PAGE);
    const ev = new CustomEvent("htmx:configRequest", {
      detail: { elt: input("gs-input") },
      cancelable: true,
    });
    document.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    input("gs-input").dataset.gsPre = "other";
    const ev2 = new CustomEvent("htmx:configRequest", {
      detail: { elt: input("gs-input") },
      cancelable: true,
    });
    document.dispatchEvent(ev2);
    expect(ev2.defaultPrevented).toBe(false);
  });

  it("re-prefills the mobile input and clears results when the dialog closes", async () => {
    await load(NAVBAR + PAGE);
    input("gs-input-m").value = "zzz";
    document.getElementById("gs-results-m")!.innerHTML = "x";
    (document.getElementById("gs-dialog") as HTMLDialogElement).close();
    expect(input("gs-input-m").value).toBe("abc");
    expect(document.getElementById("gs-results-m")!.innerHTML).toBe("");
  });
});
