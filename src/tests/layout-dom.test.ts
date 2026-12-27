// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const $ = (s: string) => document.querySelector(s) as HTMLElement;
const toasts = () => document.querySelectorAll("#toast-container > div");

// Das Modul bindet an document; Handler früherer Tests würden sich sonst aufsummieren.
const bound: Array<[string, EventListenerOrEventListenerObject, unknown]> = [];
const bodyBound: typeof bound = [];
beforeEach(() => {
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation((type, fn, opts) => {
    bound.push([type, fn, opts]);
    add(type, fn, opts);
  });
  const addBody = document.body.addEventListener.bind(document.body);
  vi.spyOn(document.body, "addEventListener").mockImplementation((type, fn, opts) => {
    bodyBound.push([type, fn, opts]);
    addBody(type, fn, opts);
  });
  vi.useFakeTimers();
  vi.resetModules();
  document.cookie = "flash=; Max-Age=0; path=/";
  document.cookie = "draft-clear=; Max-Age=0; path=/";
  sessionStorage.clear();
  localStorage.clear();
  delete document.body.dataset.layoutInit;
});

afterEach(() => {
  for (const [t, fn, o] of bound.splice(0)) document.removeEventListener(t, fn, o as boolean);
  for (const [t, fn, o] of bodyBound.splice(0))
    document.body.removeEventListener(t, fn, o as boolean);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function load(html = "") {
  document.body.innerHTML = `<div id="toast-container"></div>${html}`;
  await import("../browser/layout.js");
}
const toast = (message: string, type?: string) =>
  document.body.dispatchEvent(new CustomEvent("showToast", { detail: { message, type } }));

describe("toast", () => {
  it("renders types and exposes window.showToast", async () => {
    await load();
    toast("a", "error");
    toast("b", "info");
    toast("c");
    const [e, i, s] = [...toasts()];
    expect(e.className).toContain("alert-error");
    expect(e.getAttribute("role")).toBe("alert");
    expect(i.className).toContain("alert-info");
    expect(s.className).toContain("alert-success");
    (window as unknown as { showToast: (m: string) => void }).showToast("d");
    expect(toasts().length).toBe(4);
  });

  it("expires after 3s, errors after 10s, pauses on hover, closes on click", async () => {
    await load();
    toast("ok");
    toast("bad", "error");
    vi.advanceTimersByTime(3001);
    expect(toasts().length).toBe(1);
    vi.advanceTimersByTime(7000);
    expect(toasts().length).toBe(0);

    toast("hover");
    const el = toasts()[0];
    el.dispatchEvent(new Event("mouseenter"));
    vi.advanceTimersByTime(5000);
    expect(toasts().length).toBe(1);
    el.dispatchEvent(new Event("mouseleave"));
    vi.advanceTimersByTime(3001);
    expect(toasts().length).toBe(0);

    toast("focus");
    toasts()[0].dispatchEvent(new Event("focusin"));
    vi.advanceTimersByTime(5000);
    expect(toasts().length).toBe(1);
    toasts()[0].dispatchEvent(new Event("click"));
    expect(toasts().length).toBe(0);
  });

  it("reads and clears the flash cookie", async () => {
    document.cookie = `flash=${encodeURIComponent(JSON.stringify({ message: "Saved", type: "success" }))}; path=/`;
    await load();
    expect(toasts()[0].textContent).toBe("Saved");
    expect(document.cookie).not.toMatch(/flash=[^;]/);
  });

  it("ignores a broken flash cookie", async () => {
    document.cookie = "flash=%7Bbroken; path=/";
    await load();
    expect(toasts().length).toBe(0);
  });

  it("is idempotent when the module runs twice", async () => {
    await load();
    vi.resetModules();
    await import("../browser/layout.js");
    toast("once");
    expect(toasts().length).toBe(1);
  });
});

describe("discard button", () => {
  // happy-dom liefert option.defaultSelected nicht; im Browser spiegelt es das selected-Attribut.
  beforeEach(() => {
    Object.defineProperty(HTMLOptionElement.prototype, "defaultSelected", {
      configurable: true,
      get(this: HTMLOptionElement) {
        return this.hasAttribute("selected");
      },
    });
  });
  afterEach(() => {
    delete (HTMLOptionElement.prototype as { defaultSelected?: boolean }).defaultSelected;
  });
  const FORM = `<form id="f">
    <input id="t" name="t" value="a">
    <input id="c" type="checkbox" name="c">
    <input type="radio" name="r" id="r1" checked><input type="radio" name="r" id="r2">
    <select id="s" name="s"><option value="1" selected>1</option><option value="2">2</option></select>
    <input id="file" type="file" name="file">
  </form><button data-discard="f" class="hidden"></button>`;
  const hidden = () => $("[data-discard]").classList.contains("hidden");
  const fire = (id: string, type = "input") =>
    $(`#${id}`).dispatchEvent(new Event(type, { bubbles: true }));

  it("shows on text change and hides when restored", async () => {
    await load(FORM);
    ($("#t") as HTMLInputElement).value = "b";
    fire("t");
    expect(hidden()).toBe(false);
    ($("#t") as HTMLInputElement).value = "a";
    fire("t");
    expect(hidden()).toBe(true);
  });

  it("detects checkbox, radio and select changes", async () => {
    await load(FORM);
    ($("#c") as HTMLInputElement).checked = true;
    fire("c", "change");
    expect(hidden()).toBe(false);
    ($("#c") as HTMLInputElement).checked = false;
    fire("c", "change");
    expect(hidden()).toBe(true);
    ($("#r2") as HTMLInputElement).checked = true;
    fire("r2", "change");
    expect(hidden()).toBe(false);
    ($("#r1") as HTMLInputElement).checked = true;
    fire("r1", "change");
    expect(hidden()).toBe(true);
    ($("#s") as HTMLSelectElement).value = "2";
    fire("s", "change");
    expect(hidden()).toBe(false);
  });

  it("ignores file inputs and hides on reset", async () => {
    await load(FORM);
    fire("file", "change");
    expect(hidden()).toBe(true);
    ($("#t") as HTMLInputElement).value = "b";
    fire("t");
    expect(hidden()).toBe(false);
    $("#f").dispatchEvent(new Event("reset", { bubbles: true }));
    expect(hidden()).toBe(true);
  });
});

describe("link memory", () => {
  const click = (el: HTMLElement) => {
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    el.dispatchEvent(ev);
  };

  it("saves the list filter and restores it on data-keep-filter links", async () => {
    window.history.pushState({}, "", "/list?q=x");
    await load(`<div data-page-search></div><a id="a" data-keep-filter href="/other">x</a>`);
    expect(sessionStorage.getItem("filter:/list")).toBe("?q=x");
    sessionStorage.setItem("filter:/other", "?f=1");
    click($("#a"));
    expect(($("#a") as HTMLAnchorElement).search).toBe("?f=1");
  });

  it("does not save without a filter element and keeps explicit queries", async () => {
    window.history.pushState({}, "", "/plain?z=1");
    await load(`<a id="a" data-keep-filter href="/other?x=2">x</a>`);
    expect(sessionStorage.getItem("filter:/plain")).toBeNull();
    sessionStorage.setItem("filter:/other", "?f=1");
    click($("#a"));
    expect(($("#a") as HTMLAnchorElement).search).toBe("?x=2");
  });

  it("appends returnTo once", async () => {
    window.history.pushState({}, "", "/here?a=1");
    await load(
      `<a id="a" data-return href="/there">x</a><a id="b" data-return href="/there?returnTo=%2Fx">y</a>`,
    );
    click($("#a"));
    expect(new URLSearchParams(($("#a") as HTMLAnchorElement).search).get("returnTo")).toBe(
      "/here?a=1",
    );
    click($("#b"));
    expect(new URLSearchParams(($("#b") as HTMLAnchorElement).search).get("returnTo")).toBe("/x");
  });

  it("appends from to help links outside /help only", async () => {
    window.history.pushState({}, "", "/members?p=2");
    await load(`<a id="a" href="/help/foo">h</a>`);
    click($("#a"));
    expect(new URLSearchParams(($("#a") as HTMLAnchorElement).search).get("from")).toBe(
      "/members?p=2",
    );
    window.history.pushState({}, "", "/help/bar");
    await load(`<a id="a" href="/help/foo">h</a>`);
    click($("#a"));
    expect(($("#a") as HTMLAnchorElement).search).toBe("");
  });
});

describe("required star and draft", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
  });

  it("adds a star to required floating-label fields once, also after htmx:load", async () => {
    await load(`<label class="floating-label"><input id="a" required placeholder="Name"></label>
      <label class="floating-label"><input id="b" placeholder="Opt"></label>`);
    expect(document.querySelectorAll(".req-star").length).toBe(1);
    expect($(".req-star i").textContent).toBe("Name");
    const box = document.createElement("div");
    box.innerHTML = `<label class="floating-label"><input required placeholder="New"></label>`;
    document.body.append(box);
    box.dispatchEvent(new Event("htmx:load", { bubbles: true }));
    box.dispatchEvent(new Event("htmx:load", { bubbles: true }));
    expect(document.querySelectorAll(".req-star").length).toBe(2);
  });

  it("clears the member draft named in the draft-clear cookie", async () => {
    localStorage.setItem("member-draft:42", "x");
    document.cookie = "draft-clear=42; path=/";
    await load();
    expect(localStorage.getItem("member-draft:42")).toBeNull();
    expect(document.cookie).not.toMatch(/draft-clear=[^;]/);
  });
});
