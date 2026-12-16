import { describe, it, expect } from "vitest";
import {
  parseTrainingInput,
  trainingStatuses,
  sortTrainings,
  nextTrainingDir,
  parseTrainingSort,
  daysBetween,
  dateDistance,
  validitySpan,
  elapsedPercent,
} from "../lib/training.js";

const rec = (
  id: string,
  title: string,
  completedAt: string | null,
  expiresAt: string | null,
  memberId = "m1",
) => ({ id, memberId, title, completedAt, expiresAt });
const T = "2026-06-01";

describe("trainingStatuses", () => {
  it("classifies expiry", () => {
    const s = trainingStatuses(
      [
        rec("a", "A", "2020-01-01", "2026-05-31"),
        rec("b", "B", "2020-01-01", "2026-06-01"),
        rec("c", "C", "2020-01-01", "2026-08-30"),
        rec("d", "D", "2020-01-01", "2026-08-31"),
        rec("e", "E", "2020-01-01", null),
      ],
      T,
    );
    expect([...s.values()]).toEqual(["expired", "soon", "soon", "valid", "noExpiry"]);
  });
  it("marks older same-title record as replaced (case/trim-insensitive), same member only", () => {
    const s = trainingStatuses(
      [
        rec("old", "Atemschutz", "2020-01-01", "2021-01-01"),
        rec("new", " atemschutz ", "2025-01-01", "2030-01-01"),
        rec("other", "Atemschutz", "2020-01-01", "2021-01-01", "m2"),
      ],
      T,
    );
    expect(s.get("old")).toBe("replaced");
    expect(s.get("new")).toBe("valid");
    expect(s.get("other")).toBe("expired");
  });
  it("records without completedAt neither replace nor get replaced", () => {
    const s = trainingStatuses(
      [rec("a", "X", null, "2020-01-01"), rec("b", "X", "2025-01-01", "2030-01-01")],
      T,
    );
    expect(s.get("a")).toBe("expired");
    expect(s.get("b")).toBe("valid");
  });
});

describe("parseTrainingInput", () => {
  const ok = { title: " Truppmann ", completedAt: "2026-01-01" };
  it("accepts and trims", () => {
    expect(parseTrainingInput(ok, T)).toEqual({
      value: {
        title: "Truppmann",
        completedAt: "2026-01-01",
        expiresAt: null,
        organizer: null,
        notes: null,
      },
    });
  });
  it("rejects invalid input", () => {
    expect(parseTrainingInput({ ...ok, title: " " }, T)).toEqual({ error: "title" });
    expect(parseTrainingInput({ title: "x" }, T)).toEqual({ error: "dates" });
    expect(parseTrainingInput({ ...ok, completedAt: "2026-13-40" }, T)).toEqual({ error: "date" });
    expect(parseTrainingInput({ ...ok, completedAt: "2026-06-02" }, T)).toEqual({
      error: "future",
    });
    expect(parseTrainingInput({ ...ok, expiresAt: "2025-12-31" }, T)).toEqual({ error: "order" });
    expect(parseTrainingInput({ title: "x", expiresAt: "2030-01-01" }, T)).toHaveProperty("value");
  });
});

describe("sortTrainings", () => {
  const f = (x: { t: string; c: string | null; e: string | null }) => ({
    member: null,
    title: x.t,
    completedAt: x.c,
    expiresAt: x.e,
    organizer: null,
  });
  const rows = [
    { t: "B", c: "2020-01-01", e: null },
    { t: "A", c: "2021-01-01", e: "2025-01-01" },
    { t: "C", c: "2022-01-01", e: "2026-01-01" },
    { t: "D", c: "2021-01-01", e: "2025-01-01" },
  ];
  it("defaults to expiry desc, completion desc, title; empty last", () => {
    expect(sortTrainings(rows, f).map((x) => x.t)).toEqual(["C", "A", "D", "B"]);
  });
  it("sorts by chosen column and keeps empty values last in both directions", () => {
    expect(sortTrainings(rows, f, "expiresAt", "asc").map((x) => x.t)).toEqual([
      "A",
      "D",
      "C",
      "B",
    ]);
    expect(sortTrainings(rows, f, "title", "desc").map((x) => x.t)).toEqual(["D", "C", "B", "A"]);
  });
  it("toggles direction", () => {
    expect(nextTrainingDir("title", "title", "asc")).toBe("desc");
    expect(nextTrainingDir("expiresAt", "title", "asc")).toBe("desc");
    expect(parseTrainingSort("nope")).toBeUndefined();
  });
});

describe("catalog matching", async () => {
  const { titleKey, matchCatalog } = await import("../lib/training.js");
  const items = [
    { title: "Truppmann Teil 1" },
    { title: "Truppmann Teil 2" },
    { title: "Maschinist" },
    { title: "Atemschutz" },
  ];
  it("titleKey ignores case, spacing, punctuation and accents", () => {
    expect(titleKey("Truppmann Teil1")).toBe(titleKey("truppmann  teil 1"));
    expect(titleKey("Gruppenführer")).toBe(titleKey("GRUPPENFUEHRER".replace("UE", "ü")));
    expect(titleKey("Erste-Hilfe (8 Std.)")).toBe("ersteh" + "ilfe8std");
    expect(titleKey("  ")).toBe("");
  });
  it("ranks same before contains before near", () => {
    expect(matchCatalog("truppmann teil1", items)[0]).toMatchObject({
      kind: "same",
      item: { title: "Truppmann Teil 1" },
    });
    expect(matchCatalog("trupp", items).map((m) => m.kind)).toEqual(["contains", "contains"]);
    expect(matchCatalog("Atemschtz", items)).toEqual([{ item: items[3], kind: "near" }]);
  });
  it("case differences are a plain same-hit", () => {
    expect(matchCatalog("MASCHINIST", items)).toEqual([{ item: items[2], kind: "same" }]);
  });
  it("returns nothing for empty input or unrelated text", () => {
    expect(matchCatalog("  ", items)).toEqual([]);
    expect(matchCatalog("Zugführer", items)).toEqual([]);
  });
});

describe("Detailseite: Datumshelfer", () => {
  it("daysBetween", () => {
    expect(daysBetween("2026-06-01", "2026-06-25")).toBe(24);
    expect(daysBetween("2026-06-01", "2026-05-31")).toBe(-1);
  });
  it("dateDistance wählt Tage, Monate, Jahre", () => {
    expect(dateDistance(T, T)).toMatchObject({ dir: "today" });
    expect(dateDistance("2026-06-25", T)).toEqual({ dir: "future", unit: "days", count: 24 });
    expect(dateDistance("2026-03-12", T)).toEqual({ dir: "past", unit: "months", count: 3 });
    expect(dateDistance("2025-06-01", T)).toEqual({ dir: "past", unit: "months", count: 12 });
    expect(dateDistance("2029-06-01", T)).toEqual({ dir: "future", unit: "years", count: 3 });
  });
  it("validitySpan rundet auf Monate, volle Jahre als Jahre", () => {
    expect(validitySpan("2023-07-15", "2026-07-15")).toEqual({ unit: "years", count: 3 });
    expect(validitySpan("2026-01-01", "2026-07-01")).toEqual({ unit: "months", count: 6 });
  });
  it("elapsedPercent begrenzt auf 0–100, ohne Daten undefined", () => {
    expect(elapsedPercent("2026-01-01", "2026-12-31", "2026-07-01")).toBeGreaterThan(40);
    expect(elapsedPercent("2026-01-01", "2026-03-01", "2026-12-31")).toBe(100);
    expect(elapsedPercent("2026-06-01", "2026-12-01", "2026-01-01")).toBe(0);
    expect(elapsedPercent(null, "2026-12-01", T)).toBeUndefined();
    expect(elapsedPercent("2026-06-01", "2026-06-01", T)).toBeUndefined();
  });
});
