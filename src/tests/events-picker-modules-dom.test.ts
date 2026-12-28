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
const w = window as unknown as Record<string, unknown>;
beforeEach(() => {
  spy(window);
  spy(document);
  w.pickerAddChip = (root: HTMLElement, id: string, name: string) => {
    const c = document.createElement("span");
    c.setAttribute("data-chip", id);
    c.textContent = name;
    root.querySelector("[data-picker-chips]")?.appendChild(c);
    return true;
  };
  vi.resetModules();
});
afterEach(() => {
  for (const [t, type, fn, opts] of bound.splice(0)) {
    t.removeEventListener(type, fn, opts as EventListenerOptions);
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  delete w.pickerAddChip;
});

describe("event-form: Ganztägig und Dauer", () => {
  const HTML = `<input type="checkbox" id="event-allday">
<div id="event-durations"></div><button data-duration="2h" type="button"></button>
<input id="event-start" type="datetime-local" value="2026-11-15T18:00">
<div><label>Ende</label><input id="event-end" type="datetime-local" value="2026-11-15T20:00" data-label="Ende" data-label-optional="Ende (optional)"></div>`;
  it("schaltet Eingabetypen um und kürzt Werte", async () => {
    document.body.innerHTML = HTML;
    await import("../browser/event-form");
    const allDay = document.getElementById("event-allday") as HTMLInputElement;
    const start = document.getElementById("event-start") as HTMLInputElement;
    const end = document.getElementById("event-end") as HTMLInputElement;
    allDay.checked = true;
    allDay.dispatchEvent(new Event("change"));
    expect(start.type).toBe("date");
    expect(start.value).toBe("2026-11-15");
    expect(end.required).toBe(false);
    expect(document.getElementById("event-durations")?.hidden).toBe(true);
    expect(end.parentElement?.firstElementChild?.textContent).toBe("Ende (optional)");
    allDay.checked = false;
    allDay.dispatchEvent(new Event("change"));
    expect(end.required).toBe(true);
    expect(end.parentElement?.firstElementChild?.textContent).toBe("Ende*");
  });
  it("Dauer-Button setzt das Ende", async () => {
    document.body.innerHTML = HTML;
    await import("../browser/event-form");
    (document.querySelector("[data-duration]") as HTMLElement).click();
    const start = new Date("2026-11-15T18:00");
    start.setHours(start.getHours() + 2);
    const pad = (n: number) => String(n).padStart(2, "0");
    expect((document.getElementById("event-end") as HTMLInputElement).value).toBe(
      `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}T${pad(start.getHours())}:00`,
    );
  });
});

describe("event-form: Mitgliederauswahl", () => {
  it("Kategorie-Button fügt Treffer hinzu und entfernt sie wieder", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ json: async () => ({ active: [{ id: "m1", name: "Anna" }] }) })),
    );
    document.body.innerHTML = `<input type="radio" name="visibility" id="event-visibility-members" checked>
<div id="event-members"><div data-picker><span data-picker-chips></span></div>
<button data-status="active" data-label="Aktive" type="button"></button></div>
<span id="event-member-count" data-none="keine" data-one="einer" data-many="{n} Mitglieder"></span>
<button id="event-member-clear" type="button" data-confirm="sicher?"></button>`;
    await import("../browser/event-form");
    await new Promise((r) => setTimeout(r, 0));
    const btn = document.querySelector("[data-status]") as HTMLButtonElement;
    expect(btn.textContent).toBe("+ Aktive (1)");
    expect(document.getElementById("event-member-clear")?.hidden).toBe(true);
    btn.click();
    expect(document.querySelector('[data-chip="m1"]')?.textContent).toBe("Anna");
    expect(btn.textContent).toBe("× Aktive (1)");
    expect(document.getElementById("event-member-count")?.textContent).toBe("einer");
    btn.click();
    expect(document.querySelector('[data-chip="m1"]')).toBeNull();
    expect(document.getElementById("event-member-count")?.textContent).toBe("keine");
  });
});

describe("rsvp-filter", () => {
  it("Einladen und Ausladen halten Zeilen, Chips, Zähler und Warnung synchron", async () => {
    document.body.innerHTML = `<form id="event-form"></form><div id="event-members"><div data-picker><span data-picker-chips><span data-chip="m1"></span></span></div></div>
      <div id="rsvp-section"><h2><span class="badge">2</span></h2><span data-stat="open">2</span><input data-rsvp-filter>
      <table><tbody id="rsvp-rows"><tr data-id="m1" data-name="a"><td><button data-uninvite></button></td></tr><tr data-id="m2" data-name="b"></tr></tbody></table>
      <div id="rsvp-candidates"><table><tbody><tr data-cand="m3" data-full-name="Max Neu"></tr></tbody></table></div>
      <script data-rsvp-filter-init data-section="rsvp-section" data-edit=""></script></div>`;
    await import("../browser/rsvp-filter");
    const text = (sel: string) => document.querySelector(sel)?.textContent;
    const unload = () => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(unload()).toBe(false);

    // Suchfeld zu kurz: Kandidatenliste verschwindet sofort; Zeilen werden gefiltert
    const q = document.querySelector("[data-rsvp-filter]") as HTMLInputElement;
    q.value = "a";
    q.dispatchEvent(new Event("input"));
    expect(document.getElementById("rsvp-candidates")?.innerHTML).toBe("");
    expect((document.querySelector('tr[data-id="m2"]') as HTMLElement).hidden).toBe(true);
    q.value = "";
    q.dispatchEvent(new Event("input"));
    expect((document.querySelector('tr[data-id="m2"]') as HTMLElement).hidden).toBe(false);
    const cands = document.getElementById("rsvp-candidates") as HTMLElement;
    cands.innerHTML =
      '<table><tbody><tr data-cand="m3" data-full-name="Max Neu"></tr></tbody></table>';

    // Ausladen: Zeile und Chip weg, Zähler -1
    (document.querySelector("[data-uninvite]") as HTMLElement).click();
    expect(document.querySelector('#rsvp-rows tr[data-id="m1"]')).toBeNull();
    expect(document.querySelector('[data-chip="m1"]')).toBeNull();
    expect([text("#rsvp-section h2 .badge"), text("[data-stat=open]")]).toEqual(["1", "1"]);
    expect(unload()).toBe(true);

    // Einladen: Zeile kommt oben, Chip wird vorgemerkt, Kandidat verschwindet, Zähler +1
    const rows = document.getElementById("rsvp-rows") as HTMLElement;
    const tr = document.createElement("tr");
    tr.setAttribute("data-id", "m3");
    tr.setAttribute("data-name", "max neu");
    rows.prepend(tr);
    rows.dispatchEvent(
      new CustomEvent("htmx:afterSwap", { bubbles: true, detail: { target: rows } }),
    );
    expect(text('[data-chip="m3"]')).toBe("Max Neu");
    expect(document.querySelector('[data-cand="m3"]')).toBeNull();
    expect([text("#rsvp-section h2 .badge"), text("[data-stat=open]")]).toEqual(["2", "2"]);
  });
});
