// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

type Opts = {
  disableDates: string[];
  selectedDates: string[];
  onClickDate: (self: { context: { selectedDates: string[] } }) => void;
  onCreateDateEls: (self: unknown, el: HTMLElement) => void;
};
const state: { opts?: Opts; set: ReturnType<typeof vi.fn>; init: ReturnType<typeof vi.fn> } = {
  set: vi.fn(),
  init: vi.fn(),
};
vi.mock("vanilla-calendar-pro", () => ({
  Calendar: class {
    constructor(_el: HTMLElement, opts: Opts) {
      state.opts = opts;
    }
    init = state.init;
    set = state.set;
  },
}));

const DOM = (qty = true) => `<div id="lend-calendar" data-item-id="42" data-quantity="3"></div>
<input type="hidden" id="lend-plannedFrom" value="">
<input type="hidden" id="lend-plannedTo" value="">
${qty ? '<input name="quantity" value="2">' : ""}
<input name="plannedFromTime" value="">
<input name="plannedToTime" value="">
<p id="lend-summary" data-label="Zeitraum" hidden></p>`;

const $ = <T extends HTMLInputElement>(s: string) => document.querySelector(s) as T;
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};
let blockedDates: string[] = [];
let ok = true;
const fetchMock = vi.fn(async () => ({ ok, json: async () => blockedDates }));

async function load(html: string) {
  document.body.innerHTML = html;
  vi.resetModules();
  await import("../browser/lend-calendar.js");
  await flush();
}

beforeEach(() => {
  blockedDates = ["2026-12-24"];
  ok = true;
  state.set.mockClear();
  state.init.mockClear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe("lend calendar", () => {
  it("does nothing without the calendar root", async () => {
    await load("<p>nichts</p>");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("loads blocked days for the quantity and initialises the calendar", async () => {
    await load(DOM());
    expect(fetchMock).toHaveBeenCalledWith("/lend/42/blocked?quantity=2");
    expect(state.init).toHaveBeenCalledOnce();
    expect(state.opts?.disableDates).toEqual(["2026-12-24"]);
    const el = document.createElement("div");
    el.dataset.vcDate = "2026-12-24";
    state.opts?.onCreateDateEls({}, el);
    expect(el.dataset.blocked).toBe("");
    const free = document.createElement("div");
    free.dataset.vcDate = "2026-12-25";
    state.opts?.onCreateDateEls({}, free);
    expect(free.dataset.blocked).toBeUndefined();
  });

  it("falls back to data-quantity and tolerates a failed request", async () => {
    ok = false;
    await load(DOM(false));
    expect(fetchMock).toHaveBeenCalledWith("/lend/42/blocked?quantity=3");
    expect(state.opts?.disableDates).toEqual([]);
  });

  it("writes the range and a summary on click", async () => {
    await load(DOM());
    state.opts?.onClickDate({ context: { selectedDates: ["2026-12-01", "2026-12-08"] } });
    expect($("#lend-plannedFrom").value).toBe("2026-12-01");
    expect($("#lend-plannedTo").value).toBe("2026-12-08");
    const s = document.getElementById("lend-summary") as HTMLElement;
    expect(s.hidden).toBe(false);
    expect(s.textContent).toBe("Zeitraum: 01.12.2026 – 08.12.2026 (1 Woche, 1 Tag)");
  });

  it("includes times and collapses identical start and end", async () => {
    await load(DOM());
    state.opts?.onClickDate({ context: { selectedDates: ["2026-12-01"] } });
    expect(document.getElementById("lend-summary")?.textContent).toBe(
      "Zeitraum: 01.12.2026 (1 Tag)",
    );
    $('input[name="plannedFromTime"]').value = "08:00";
    $('input[name="plannedToTime"]').value = "10:30";
    $('input[name="plannedToTime"]').dispatchEvent(new Event("input"));
    expect(document.getElementById("lend-summary")?.textContent).toBe(
      "Zeitraum: 01.12.2026, 08:00 Uhr – 01.12.2026, 10:30 Uhr (2 Std., 30 Min.)",
    );
  });

  it("hides the summary when nothing is selected", async () => {
    await load(DOM());
    state.opts?.onClickDate({ context: { selectedDates: [] } });
    expect((document.getElementById("lend-summary") as HTMLElement).hidden).toBe(true);
  });

  it("on quantity change reloads, keeps a still valid range and drops a blocked one", async () => {
    await load(DOM());
    state.opts?.onClickDate({ context: { selectedDates: ["2026-12-01", "2026-12-03"] } });
    $('input[name="quantity"]').dispatchEvent(new Event("change"));
    await flush();
    expect(state.set).toHaveBeenLastCalledWith({
      disableDates: ["2026-12-24"],
      selectedDates: ["2026-12-01", "2026-12-03"],
    });
    blockedDates = ["2026-12-02"];
    $('input[name="quantity"]').dispatchEvent(new Event("change"));
    await flush();
    expect($("#lend-plannedFrom").value).toBe("");
    expect(state.set).toHaveBeenLastCalledWith({ disableDates: ["2026-12-02"], selectedDates: [] });
    expect((document.getElementById("lend-summary") as HTMLElement).hidden).toBe(true);
  });
});
