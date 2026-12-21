import { describe, expect, it } from "vitest";
import {
  digestSlot,
  dueSlot,
  isDigestFrequency,
  suppressedByRecentLogin,
} from "../lib/digest-schedule.js";

const TZ = "Europe/Berlin";
// 2026-03-02 ist ein Montag. Im Winter gilt UTC+1, ab 29.03. UTC+2.
const at = (iso: string) => new Date(iso);

describe("digestSlot", () => {
  it("off never has a slot", () => {
    expect(digestSlot("off", at("2026-03-02T12:00:00Z"), TZ)).toBeNull();
  });
  it("daily: Monday to Friday at 07:00 local", () => {
    expect(digestSlot("daily", at("2026-03-02T12:00:00Z"), TZ)).toEqual(at("2026-03-02T06:00:00Z"));
    expect(digestSlot("daily", at("2026-03-06T12:00:00Z"), TZ)).toEqual(at("2026-03-06T06:00:00Z"));
  });
  it("daily: no slot on the weekend", () => {
    expect(digestSlot("daily", at("2026-03-07T12:00:00Z"), TZ)).toBeNull();
    expect(digestSlot("daily", at("2026-03-08T12:00:00Z"), TZ)).toBeNull();
  });
  it("weekly: Monday only", () => {
    expect(digestSlot("weekly", at("2026-03-02T12:00:00Z"), TZ)).toEqual(
      at("2026-03-02T06:00:00Z"),
    );
    expect(digestSlot("weekly", at("2026-03-03T12:00:00Z"), TZ)).toBeNull();
  });
  it("follows daylight saving time", () => {
    // Montag 30.03.2026, Sommerzeit: 07:00 Berlin = 05:00 UTC
    expect(digestSlot("weekly", at("2026-03-30T12:00:00Z"), TZ)).toEqual(
      at("2026-03-30T05:00:00Z"),
    );
  });
  it("uses the local day, not the UTC day", () => {
    // Montag 00:30 Berlin ist noch Sonntag 23:30 UTC, trotzdem Montag
    expect(digestSlot("weekly", at("2026-03-01T23:30:00Z"), TZ)).toEqual(
      at("2026-03-02T06:00:00Z"),
    );
    // Montag 23:30 UTC ist schon Dienstag 00:30 Berlin
    expect(digestSlot("weekly", at("2026-03-02T23:30:00Z"), TZ)).toBeNull();
  });
});

describe("dueSlot", () => {
  const slot = at("2026-03-02T06:00:00Z");
  it("not due before 07:00", () => {
    expect(dueSlot("daily", null, at("2026-03-02T05:59:00Z"), TZ)).toBeNull();
  });
  it("due from 07:00 and later the same day (catch-up)", () => {
    expect(dueSlot("daily", null, at("2026-03-02T06:00:00Z"), TZ)).toEqual(slot);
    expect(dueSlot("daily", at("2026-02-27T06:00:00Z"), at("2026-03-02T06:30:00Z"), TZ)).toEqual(
      slot,
    );
    expect(dueSlot("daily", null, at("2026-03-02T20:00:00Z"), TZ)).toEqual(slot);
  });
  it("not due again once claimed in this slot", () => {
    expect(dueSlot("daily", at("2026-03-02T06:00:00Z"), at("2026-03-02T09:00:00Z"), TZ)).toBeNull();
    expect(dueSlot("daily", at("2026-03-02T08:15:00Z"), at("2026-03-02T09:00:00Z"), TZ)).toBeNull();
  });
  it("never catches up a missed day on the next day", () => {
    // Montag verpasst; Dienstag 07:00 ist ein eigenes Fenster (kein Doppelversand für Montag)
    expect(dueSlot("daily", at("2026-02-27T06:00:00Z"), at("2026-03-03T06:00:00Z"), TZ)).toEqual(
      at("2026-03-03T06:00:00Z"),
    );
    // Wöchentlich: am Dienstag nichts nachholen
    expect(
      dueSlot("weekly", at("2026-02-23T06:00:00Z"), at("2026-03-03T09:00:00Z"), TZ),
    ).toBeNull();
  });
  it("off and weekend are never due", () => {
    expect(dueSlot("off", null, at("2026-03-02T12:00:00Z"), TZ)).toBeNull();
    expect(dueSlot("daily", null, at("2026-03-07T12:00:00Z"), TZ)).toBeNull();
  });
});

describe("suppressedByRecentLogin", () => {
  const now = at("2026-03-02T06:00:00Z");
  it("suppresses a login within 24 hours", () => {
    expect(suppressedByRecentLogin(at("2026-03-01T07:00:00Z"), now, false)).toBe(true);
  });
  it("sends after 24 hours", () => {
    expect(suppressedByRecentLogin(at("2026-03-01T06:00:00Z"), now, false)).toBe(false);
    expect(suppressedByRecentLogin(at("2026-02-20T06:00:00Z"), now, false)).toBe(false);
  });
  it("new open items since the login lift the suppression", () => {
    expect(suppressedByRecentLogin(at("2026-03-02T05:00:00Z"), now, true)).toBe(false);
  });
  it("no known login: no suppression", () => {
    expect(suppressedByRecentLogin(null, now, false)).toBe(false);
  });
});

describe("isDigestFrequency", () => {
  it("accepts only the known values", () => {
    expect(["off", "daily", "weekly"].every(isDigestFrequency)).toBe(true);
    expect(isDigestFrequency("hourly")).toBe(false);
    expect(isDigestFrequency(undefined)).toBe(false);
  });
});
