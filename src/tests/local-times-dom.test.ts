// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Zone der Wehr weit weg vom Test-Browser, damit der Offset sicher abweicht.
const TZ_FAR = "Pacific/Auckland";

const PAGE = (tz: string) => `
<span id="ev" data-utc-start="${Date.UTC(2026, 5, 1, 10, 0)}" data-utc-end="${Date.UTC(2026, 5, 1, 12, 0)}">x</span>
<input id="start" value="2026-06-01T10:00">
<span id="hint" data-local-hint="start" hidden></span>
<input type="checkbox" id="event-allday">
<script data-local-times data-tz="${tz}" data-here="bei dir"></script>`;
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

beforeEach(() => {
  vi.resetModules();
  delete (window as unknown as { localTimes?: unknown }).localTimes;
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function load(html: string) {
  document.body.innerHTML = html;
  await import("../browser/local-times.js");
}

describe("local times", () => {
  it("appends the local time when the offset differs", async () => {
    await load(PAGE(TZ_FAR));
    const span = el("ev").querySelector("span");
    expect(span?.textContent).toMatch(/^ \(bei dir \d\d:\d\d–(\d\d\.\d\d\. )?\d\d:\d\d\)$/);
  });

  it("does nothing when both zones share the offset", async () => {
    vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(0);
    await load(PAGE("UTC"));
    expect(el("ev").querySelector("span")).toBeNull();
    expect(el("hint").hidden).toBe(true);
  });

  it("annotates each element only once", async () => {
    await load(PAGE(TZ_FAR));
    (window as unknown as { localTimes: () => void }).localTimes();
    expect(el("ev").querySelectorAll("span")).toHaveLength(1);
  });

  it("shows and updates the form hint, hides it for all-day", async () => {
    await load(PAGE(TZ_FAR));
    expect(el("hint").hidden).toBe(false);
    expect(el("hint").textContent).toMatch(/^= .*\d\d:\d\d bei dir$/);
    const input = el<HTMLInputElement>("start");
    input.value = "";
    input.dispatchEvent(new Event("input"));
    expect(el("hint").hidden).toBe(true);
    input.value = "2026-06-01T10:00";
    input.dispatchEvent(new Event("input"));
    expect(el("hint").hidden).toBe(false);
    const cb = el<HTMLInputElement>("event-allday");
    cb.checked = true;
    cb.dispatchEvent(new Event("change"));
    expect(el("hint").hidden).toBe(true);
  });

  it("does nothing without a configured script tag", async () => {
    await load("<p>x</p>");
    expect((window as unknown as { localTimes?: unknown }).localTimes).toBeUndefined();
  });
});
