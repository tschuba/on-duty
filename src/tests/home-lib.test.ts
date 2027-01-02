import { describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", () => ({ db: {} }));

const { buildTaskLayout, fiscalPeriodStart } = await import("../lib/home.js");

const item = (title: string) => ({ title, detail: "", tone: "info" as const });
const tile = (label: string) => ({
  label,
  value: 2,
  detail: "d",
  href: "/x",
  tone: "warn" as const,
});

describe("buildTaskLayout", () => {
  it("ohne Aufgabenquelle entfällt der Block", () => {
    expect(buildTaskLayout({ hasSource: false, own: [], tiles: [], notes: [] }).mode).toBe("none");
  });

  it("mit Quelle, aber ohne Aufgaben: Alles erledigt", () => {
    expect(buildTaskLayout({ hasSource: true, own: [], tiles: [], notes: [] }).mode).toBe("empty");
  });

  it("bis 3 Einträge eine flache Liste, eigene zuerst", () => {
    const l = buildTaskLayout({
      hasSource: true,
      own: [item("mein")],
      tiles: [tile("Anträge")],
      notes: [item("Hinweis")],
    });
    expect(l.mode).toBe("flat");
    if (l.mode === "flat") {
      expect(l.rows.map((r) => r.title)).toEqual(["mein", "Anträge: 2", "Hinweis"]);
    }
  });

  it("Ladefehler ohne Aufgaben zeigt Fehler statt „Alles erledigt“", () => {
    expect(
      buildTaskLayout({ hasSource: true, own: [], tiles: [], notes: [], failed: true }).mode,
    ).toBe("error");
    // Gibt es trotz Fehler Einträge, bleiben sie sichtbar.
    expect(
      buildTaskLayout({ hasSource: true, own: [], tiles: [tile("t")], notes: [], failed: true })
        .mode,
    ).toBe("flat");
  });

  it("mehr als 3 eigene Aufgaben ohne Vereinsaufgaben: Gruppenansicht mit Rest-Hinweis", () => {
    const l = buildTaskLayout({
      hasSource: true,
      own: [item("a"), item("b"), item("c"), item("d"), item("e")],
      tiles: [],
      notes: [],
    });
    expect(l.mode).toBe("grouped");
    if (l.mode === "grouped") {
      expect(l.own).toHaveLength(3);
      expect(l.ownExtra).toBe(2);
    }
  });

  it("ab 4 Einträgen zwei Gruppen; „Für mich“ auf 3 begrenzt", () => {
    const l = buildTaskLayout({
      hasSource: true,
      own: [item("a"), item("b"), item("c"), item("d"), item("e")],
      tiles: [tile("t")],
      notes: [],
    });
    expect(l.mode).toBe("grouped");
    if (l.mode === "grouped") {
      expect(l.own).toHaveLength(3);
      expect(l.ownExtra).toBe(2);
      expect(l.tiles).toHaveLength(1);
    }
  });
});

describe("fiscalPeriodStart", () => {
  it("Kalenderjahr ohne Einstellung", () => {
    expect(fiscalPeriodStart("2025-05-14", { mode: "calendar", cutoff: "" })).toBe("2025-01-01");
  });

  it("Geschäftsjahr ab 1. Juli: vor dem Stichtag das Vorjahr", () => {
    const s = { mode: "custom" as const, cutoff: "06-30" };
    expect(fiscalPeriodStart("2025-05-14", s)).toBe("2024-07-01");
    expect(fiscalPeriodStart("2025-07-01", s)).toBe("2025-07-01");
  });

  it("Jubiläums-Modus nutzt den Stichtag der Jubiläen", () => {
    expect(fiscalPeriodStart("2025-05-14", { mode: "anniversary", cutoff: "" }, "01-06")).toBe(
      "2025-01-07",
    );
  });

  it("ungültiger Stichtag fällt auf das Kalenderjahr zurück", () => {
    expect(fiscalPeriodStart("2025-05-14", { mode: "custom", cutoff: "xx" })).toBe("2025-01-01");
  });
});
