import { describe, expect, it } from "vitest";
import { buildIcs } from "../lib/ics.js";

describe("buildIcs", () => {
  const base = {
    id: "1",
    title: "Übung; A, B",
    startsAt: new Date("2026-03-01T18:00:00Z"),
    endsAt: new Date("2026-03-01T20:00:00Z"),
    allDay: false,
  };
  it("escaped Text und nutzt CRLF", () => {
    const s = buildIcs([{ ...base, description: "x\ny" }], "Europe/Berlin", "h", "Kal");
    expect(s).toContain("SUMMARY:Übung\\; A\\, B");
    expect(s).toContain("DESCRIPTION:x\\ny");
    expect(s).toContain("DTSTART:20260301T180000Z");
    expect(s.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
  it("ganztägig mit exklusivem Ende, Absage", () => {
    const s = buildIcs(
      [{ ...base, allDay: true, cancelledAt: new Date() }],
      "Europe/Berlin",
      "h",
      "Kal",
    );
    expect(s).toContain("DTSTART;VALUE=DATE:20260301");
    expect(s).toContain("DTEND;VALUE=DATE:20260302");
    expect(s).toContain("STATUS:CANCELLED");
  });
  it("faltet lange Zeilen", () => {
    const s = buildIcs([{ ...base, title: "ä".repeat(100) }], "UTC", "h", "K");
    expect(s.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
  });
});
