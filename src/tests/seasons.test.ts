import { describe, it, expect } from "vitest";
import { activeDecoration, dayIn, firstAdvent } from "../lib/seasons.js";

const iso = (d: Date) => d.toISOString().slice(0, 10);

describe("firstAdvent", () => {
  it("liegt vier Sonntage vor dem 25.12.", () => {
    expect(iso(firstAdvent(2024))).toBe("2024-12-01"); // 25.12. = Mittwoch
    expect(iso(firstAdvent(2025))).toBe("2025-11-30"); // 25.12. = Donnerstag
    expect(iso(firstAdvent(2026))).toBe("2026-11-29"); // 25.12. = Freitag
    expect(iso(firstAdvent(2027))).toBe("2027-11-28"); // 25.12. = Samstag
  });
  it("Weihnachten am Sonntag: 4. Advent ist der 18.12.", () => {
    expect(iso(firstAdvent(2022))).toBe("2022-11-27"); // 25.12.2022 = Sonntag
  });
  it("ist immer ein Sonntag", () => {
    for (let y = 2020; y <= 2035; y++) expect(firstAdvent(y).getUTCDay()).toBe(0);
  });
});

describe("activeDecoration", () => {
  it("Schnee vom 1. Advent bis 6. Januar", () => {
    expect(activeDecoration("2025-11-29")).toBeNull();
    expect(activeDecoration("2025-11-30")).toBe("snow");
    expect(activeDecoration("2025-12-31")).toBe("snow");
    expect(activeDecoration("2026-01-01")).toBe("snow");
    expect(activeDecoration("2026-01-06")).toBe("snow");
    expect(activeDecoration("2026-01-07")).toBeNull();
  });
  it("sonst nichts", () => {
    expect(activeDecoration("2026-06-15")).toBeNull();
    expect(activeDecoration("2026-11-01")).toBeNull();
  });
});

describe("dayIn", () => {
  it("rechnet in die Zeitzone um", () => {
    const t = new Date("2025-12-31T23:30:00Z");
    expect(dayIn("Europe/Berlin", t)).toBe("2026-01-01");
    expect(dayIn("UTC", t)).toBe("2025-12-31");
  });
});
