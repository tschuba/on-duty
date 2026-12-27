// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Der Kalender selbst ist Fremdcode: ersetzt durch eine Attrappe, die Optionen und Aufrufe festhält.
type Opts = {
  onClickDate: (self: { context: { selectedDates: string[] } }) => void;
  onCreateDateEls: (self: unknown, el: HTMLElement) => void;
  onClickArrow: (self: { selectedYear: number; selectedMonth: number }) => void;
  enableDates: string[];
};
const state: { opts?: Opts; set: ReturnType<typeof vi.fn>; init: ReturnType<typeof vi.fn> } = {
  set: vi.fn(),
  init: vi.fn(),
};
vi.mock("vanilla-calendar-pro", () => ({
  months: {},
  Calendar: class {
    constructor(_el: HTMLElement, opts: Opts) {
      state.opts = opts;
    }
    init = state.init;
    set = state.set;
  },
}));

const CFG = {
  days: ["2026-11-03", "2026-12-05"],
  months: ["2026-11", "2026-12", "2027-01"],
  focus: "2026-11",
  base: "/events",
  tags: ["drill"],
  dayColors: { "2026-11-03": { c: "primary", l: "Übung" } },
};
const ROW = (m: string, d: string) => `<tr data-month="${m}" data-date="${d}"><td>${d}</td></tr>`;
const DOM = `<div id="ev-wrap" data-m="list" data-dc="1">
  <button id="ev-switch" class="btn btn-soft"><span data-ev-icon></span></button>
  <div><div id="ev-calendar"></div></div>
  <table><tbody id="ev-rows">${ROW("2026-11", "2026-11-03")}${ROW("2026-12", "2026-12-05")}</tbody></table>
</div>
<script type="application/json" id="ev-data">${JSON.stringify(CFG)}</script>`;

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

let desktop = true;
const fetchMock = vi.fn(async (url: string) => ({
  ok: true,
  text: async () => ROW(String(url).split("rows=")[1].split("&")[0], "2027-01-10"),
}));

beforeEach(async () => {
  desktop = true;
  localStorage.clear();
  history.replaceState(null, "", "/events");
  document.body.innerHTML = DOM;
  vi.resetModules();
  state.set.mockClear();
  state.init.mockClear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("1024") ? desktop : false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
  await import("../browser/events-calendar.js");
  await flush();
});
afterEach(() => vi.unstubAllGlobals());

describe("events calendar", () => {
  it("initialises the calendar and does not rewrite the URL on first load", () => {
    expect(state.init).toHaveBeenCalledOnce();
    expect(state.opts?.enableDates).toEqual(CFG.days);
    expect(location.search).toBe("");
    expect($("#ev-wrap").dataset.dc).toBe("1");
  });

  it("the switch toggles the side calendar on desktop and remembers it", () => {
    $("#ev-switch").click();
    expect($("#ev-wrap").dataset.dc).toBe("0");
    expect(localStorage.getItem("ev-cal")).toBe("0");
    expect($("#ev-switch").getAttribute("aria-pressed")).toBe("false");
    expect($("[data-ev-icon]").className).toContain("[tabler--calendar]");
    $("#ev-switch").click();
    expect($("#ev-wrap").dataset.dc).toBe("1");
    expect($("[data-ev-icon]").className).toContain("calendar-off");
  });

  it("the switch flips between list and calendar on mobile", () => {
    desktop = false;
    $("#ev-switch").click();
    expect($("#ev-wrap").dataset.m).toBe("cal");
    expect($("#ev-switch").getAttribute("aria-pressed")).toBe("true");
    $("#ev-switch").click();
    expect($("#ev-wrap").dataset.m).toBe("list");
  });

  it("clicking a day switches to the list, jumps there and writes ?month", async () => {
    $("#ev-wrap").dataset.m = "cal";
    state.opts?.onClickDate({ context: { selectedDates: ["2026-12-05"] } });
    await flush();
    expect($("#ev-wrap").dataset.m).toBe("list");
    expect(location.search).toBe("?month=2026-12");
    const row = $<HTMLElement>('[data-date="2026-12-05"]');
    expect(row.style.transition).toContain("background-color");
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("ignores a click without a selected date", async () => {
    state.opts?.onClickDate({ context: { selectedDates: [] } });
    await flush();
    expect(location.search).toBe("");
  });

  it("colours days that have a tag colour and sets the title", () => {
    const el = document.createElement("div");
    el.dataset.vcDate = "2026-11-03";
    el.append(document.createElement("button"));
    state.opts?.onCreateDateEls({}, el);
    expect((el.firstElementChild as HTMLElement).style.getPropertyValue("--ev-dot")).toBe(
      "var(--color-primary)",
    );
    expect(el.title).toBe("Übung");
    const plain = document.createElement("div");
    plain.dataset.vcDate = "2026-12-05";
    plain.append(document.createElement("button"));
    state.opts?.onCreateDateEls({}, plain);
    expect(plain.title).toBe("");
  });

  it("loads the month window with the tag filter and jumps when the calendar month changes on desktop", async () => {
    expect(fetchMock).toHaveBeenCalledWith("/events?rows=2027-01&tag=drill"); // Fenster beim Laden
    expect(document.querySelector('[data-month="2027-01"]')).not.toBeNull();
    state.opts?.onClickArrow({ selectedYear: 2026, selectedMonth: 11 });
    await flush();
    expect(location.search).toBe("?month=2026-12");
  });

  it("does not jump on mobile when the calendar month changes", async () => {
    desktop = false;
    fetchMock.mockClear(); // der Sprung beim Laden hat 2027-01 schon geholt
    state.opts?.onClickArrow({ selectedYear: 2027, selectedMonth: 0 });
    await flush();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(location.search).toBe("");
  });

  it("scrolling re-marks the calendar for the topmost row", async () => {
    const raf = vi.fn((cb: FrameRequestCallback) => cb(0));
    vi.stubGlobal("requestAnimationFrame", raf);
    await new Promise((r) => setTimeout(r, 300)); // Sperre nach dem ersten Sprung
    for (const tr of document.querySelectorAll<HTMLElement>("#ev-rows tr"))
      tr.getBoundingClientRect = () => ({ bottom: 500, top: 480 }) as DOMRect;
    dispatchEvent(new Event("scroll"));
    await flush();
    expect(state.set).toHaveBeenCalled();
    expect(state.set.mock.calls[0][0].selectedDates).toEqual(["2026-11-03"]);
  });
});
