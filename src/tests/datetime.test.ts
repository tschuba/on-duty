import { describe, it, expect } from "vitest";
import {
  formatDay,
  resolveLocale,
  parseLocal,
  toLocalInput,
  allDayBounds,
  dayAfter,
  todayInAppZone,
} from "../lib/datetime.js";

const TZ = "Europe/Berlin";
describe("datetime", () => {
  it("Winter UTC+1, Sommer UTC+2", () => {
    expect(parseLocal("2026-01-15T18:00", TZ)!.toISOString()).toBe("2026-01-15T17:00:00.000Z");
    expect(parseLocal("2026-07-15T18:00", TZ)!.toISOString()).toBe("2026-07-15T16:00:00.000Z");
  });
  it("Frühjahr: Lücke 02:30 am 29.03.2026 wird nach vorn geschoben", () => {
    expect(toLocalInput(parseLocal("2026-03-29T02:30", TZ)!, TZ)).toBe("2026-03-29T03:30");
  });
  it("Herbst: doppelte Stunde nimmt den ersten Zeitpunkt (MESZ)", () => {
    expect(parseLocal("2026-10-25T02:30", TZ)!.toISOString()).toBe("2026-10-25T00:30:00.000Z");
  });
  it("Roundtrip", () => {
    expect(toLocalInput(parseLocal("2026-07-15T18:00", TZ)!, TZ)).toBe("2026-07-15T18:00");
  });
  it("ungültige Eingaben", () => {
    expect(parseLocal("2026-02-30T10:00", TZ)).toBeNull();
    expect(parseLocal("quatsch", TZ)).toBeNull();
    expect(parseLocal("2026-01-01T25:00", TZ)).toBeNull();
  });
  it("Ganztag und Tagesgrenze", () => {
    const b = allDayBounds("2026-03-28", "2026-03-29", TZ)!;
    expect(b.startsAt.toISOString()).toBe("2026-03-27T23:00:00.000Z");
    expect(b.endsAt.toISOString()).toBe("2026-03-29T21:59:00.000Z");
    expect(dayAfter("2026-03-28", TZ).toISOString()).toBe("2026-03-28T23:00:00.000Z");
  });
  it("Locale-Parameter, unbekannte Locale fällt auf de zurück", () => {
    const d = new Date("2026-04-12T10:00:00Z");
    expect(resolveLocale()).toBe("de");
    expect(formatDay(d, TZ, "xx-invalid-locale-zzzzzzzzz")).toBe(formatDay(d, TZ));
    expect(formatDay(d, TZ, "en-US")).not.toBe(formatDay(d, TZ));
  });
});

describe("todayInAppZone", () => {
  it("liefert den Kalendertag der App-Zone, nicht den UTC-Tag", () => {
    // 23:30 UTC am 14.06. ist in Berlin (UTC+2) schon der 15.06.; UTC-Variante wäre 14.06.
    const d = new Date("2026-06-14T23:30:00Z");
    expect(todayInAppZone(d)).toBe("2026-06-15");
    expect(d.toISOString().slice(0, 10)).toBe("2026-06-14");
    // Winter: 23:30 UTC = 00:30 Berlin am Folgetag
    expect(todayInAppZone(new Date("2026-01-14T23:30:00Z"))).toBe("2026-01-15");
    // Mittags kein Unterschied
    expect(todayInAppZone(new Date("2026-06-14T12:00:00Z"))).toBe("2026-06-14");
  });
});
