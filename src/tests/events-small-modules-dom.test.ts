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
  spy(document.body);
  delete (window as unknown as Record<string, unknown>).__rsvpSwap422Bound;
  delete (window as unknown as Record<string, unknown>).rsvpSel;
  vi.resetModules();
});
afterEach(() => {
  for (const [t, type, fn, opts] of bound.splice(0)) {
    t.removeEventListener(type, fn, opts as EventListenerOptions);
  }
  vi.restoreAllMocks();
  sessionStorage.clear();
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

describe("rsvp-swap-422", () => {
  it("lässt 422 im RSVP-Abschnitt tauschen, anderswo nicht", async () => {
    document.body.innerHTML = `<div id="rsvp-section"><button id="in"></button></div><button id="out"></button>`;
    await import("../browser/rsvp-swap-422");
    const fire = (id: string) => {
      const detail = {
        xhr: { status: 422 },
        requestConfig: { elt: document.getElementById(id) },
        shouldSwap: false,
        isError: true,
      };
      document.body.dispatchEvent(new CustomEvent("htmx:beforeSwap", { detail }));
      return detail;
    };
    expect(fire("in")).toMatchObject({ shouldSwap: true, isError: false });
    expect(fire("out")).toMatchObject({ shouldSwap: false, isError: true });
  });
});

describe("auto-show-modal", () => {
  it("öffnet den Dialog und bereinigt die URL", async () => {
    document.body.innerHTML = `<dialog id="d"></dialog><script data-auto-show-modal data-dialog-id="d"></script>`;
    const d = document.getElementById("d") as HTMLDialogElement;
    d.showModal = vi.fn();
    const rep = vi.spyOn(history, "replaceState");
    await import("../browser/auto-show-modal");
    expect(d.showModal).toHaveBeenCalled();
    expect(rep).toHaveBeenCalled();
  });
});

describe("rsvp-list", () => {
  const HTML = `<div id="rsvp-section"><h2><span data-rsvp-chevron></span>Anmeldungen</h2>
<div id="rsvp-list" hidden><table><tr data-id="a"><td id="c1">x</td></tr><tr data-id="b"><td>y</td></tr></table></div></div>
<script data-rsvp-list data-event-id="e1" data-section="rsvp-section"></script>`;
  it("klappt auf, merkt den Zustand und wählt Zeilen", async () => {
    document.body.innerHTML = HTML;
    await import("../browser/rsvp-list");
    const list = document.getElementById("rsvp-list") as HTMLElement;
    const h2 = document.querySelector("h2") as HTMLElement;
    expect(list.hidden).toBe(true);
    h2.click();
    expect(list.hidden).toBe(false);
    expect(sessionStorage.getItem("rsvpOpen:e1")).toBe("1");
    expect(h2.getAttribute("aria-expanded")).toBe("true");
    (document.getElementById("c1") as HTMLElement).click();
    expect(list.querySelector('tr[data-id="a"]')?.hasAttribute("data-selected")).toBe(true);
    (document.getElementById("c1") as HTMLElement).click();
    expect(list.querySelector("tr[data-selected]")).toBeNull();
  });
  it("startet geöffnet, wenn gemerkt", async () => {
    sessionStorage.setItem("rsvpOpen:e1", "1");
    document.body.innerHTML = HTML;
    await import("../browser/rsvp-list");
    expect((document.getElementById("rsvp-list") as HTMLElement).hidden).toBe(false);
  });
});
