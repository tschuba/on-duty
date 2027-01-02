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

describe("buildTaskLayout: Dringlichkeit", () => {
  const t = (label: string, tone: "err" | "warn" | "info") => ({
    label,
    value: 1,
    detail: "",
    href: "/x",
    tone,
  });
  const n = (title: string, tone: "err" | "warn" | "info") => ({ title, detail: "", tone });

  it("Kacheln und Hinweise: rot vor gelb vor Info, bei gleicher Stufe Reihenfolge erhalten", () => {
    const l = buildTaskLayout({
      hasSource: true,
      own: [item("a"), item("b")],
      tiles: [t("gelb1", "warn"), t("rot", "err"), t("info", "info"), t("gelb2", "warn")],
      notes: [n("nw", "warn"), n("ne", "err")],
    });
    expect(l.mode).toBe("grouped");
    if (l.mode === "grouped") {
      expect(l.tiles.map((x) => x.label)).toEqual(["rot", "gelb1", "gelb2", "info"]);
      expect(l.notes.map((x) => x.title)).toEqual(["ne", "nw"]);
    }
  });

  it("flache Liste: eigene zuerst, danach nach Dringlichkeit", () => {
    const l = buildTaskLayout({
      hasSource: true,
      own: [item("mein")],
      tiles: [t("gelb", "warn")],
      notes: [n("rot", "err")],
    });
    expect(l.mode).toBe("flat");
    if (l.mode === "flat") expect(l.rows.map((r) => r.title)).toEqual(["mein", "rot", "gelb: 1"]);
  });

  it("partial nur bei Ladefehler", () => {
    const base = { hasSource: true, own: [item("a")], tiles: [], notes: [] };
    const ok = buildTaskLayout(base);
    const bad = buildTaskLayout({ ...base, failed: true });
    expect(ok.mode === "flat" && ok.partial).toBe(false);
    expect(bad.mode === "flat" && bad.partial).toBe(true);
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
