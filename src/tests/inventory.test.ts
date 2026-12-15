import { describe, it, expect } from "vitest";
import {
  matchesTagFilter,
  splitByCoordinates,
  dueStatus,
  earliestDueStatus,
  worstDueStatus,
  dueText,
  diffInspections,
  generateInspectionDueItems,
  isInspectionNameViolation,
  renamedInspectionIds,
  nextDueDate,
  parseInspectionRows,
} from "../lib/inventory.js";

describe("generateInspectionDueItems", () => {
  const item = (
    id: string,
    name: string,
    inspections: { id: string; name: string; dueDate: string | null }[],
    retiredAt: string | null = null,
  ) => ({ id, name, retiredAt, inspections });
  const range = ["2026-01-01", "2026-12-31"] as const;

  it("emits one row per due inspection of an item", () => {
    const r = generateInspectionDueItems(
      [
        item("i1", "LF", [
          { id: "a", name: "HU", dueDate: "2026-06-01" },
          { id: "b", name: "UVV-Prüfung", dueDate: "2026-03-01" },
        ]),
      ],
      ...range,
    );
    expect(r.map((x) => [x.id, x.inspectionName])).toEqual([
      ["i1", "UVV-Prüfung"],
      ["i1", "HU"],
    ]);
  });

  it("skips done (no due date), out-of-range and retired", () => {
    const r = generateInspectionDueItems(
      [
        item("i1", "A", [
          { id: "a", name: "HU", dueDate: null },
          { id: "b", name: "X", dueDate: "2027-01-01" },
        ]),
        item("i2", "B", [{ id: "c", name: "HU", dueDate: "2026-02-01" }], "2026-01-05"),
      ],
      ...range,
    );
    expect(r).toEqual([]);
  });

  it("filters by name case-insensitively and sorts by date, then item name", () => {
    const r = generateInspectionDueItems(
      [
        item("i1", "B", [{ id: "a", name: "HU", dueDate: "2026-02-01" }]),
        item("i2", "A", [
          { id: "b", name: "hu", dueDate: "2026-02-01" },
          { id: "c", name: "Druckprüfung", dueDate: "2026-01-01" },
        ]),
      ],
      ...range,
      ["HU"],
    );
    expect(r.map((x) => x.id)).toEqual(["i2", "i1"]);
  });
});

describe("nextDueDate", () => {
  it("anchors on the old due date so the schedule does not drift", () =>
    expect(nextDueDate("2026-06-01", 12, "2026-06-20")).toBe("2027-06-01"));
  it("falls back to inspection date + interval when too late by more than an interval", () =>
    expect(nextDueDate("2024-01-01", 12, "2026-03-10")).toBe("2027-03-10"));
  it("uses inspection date + interval without an old due date", () =>
    expect(nextDueDate(null, 6, "2026-03-31")).toBe("2026-09-30"));
  it("clears the due date without an interval", () =>
    expect(nextDueDate("2026-06-01", null, "2026-06-20")).toBeNull());
});

import {
  blockedOptionRemovals,
  isFieldEmpty,
  normalizeFieldValue,
  parseOptions,
  parseCoordinates,
  validateLocation,
} from "../lib/inventory.js";

const empty = {
  quantity: 1,
  retiredQuantity: 0,
  numbers: 0,
  serials: 0,
  assignments: 0,
  locationText: null,
  latitude: null,
  longitude: null,
  inspections: 0,
  activeLoans: 0,
};

describe("isFieldEmpty", () => {
  it("allows deselecting empty fields", () => {
    for (const f of [
      "quantity",
      "numbers",
      "serials",
      "location",
      "inspection",
      "assignments",
    ] as const)
      expect(isFieldEmpty(f, empty)).toBe(true);
  });
  it("locks fields that hold data", () => {
    expect(isFieldEmpty("quantity", { ...empty, quantity: 3 })).toBe(false);
    expect(isFieldEmpty("quantity", { ...empty, retiredQuantity: 1 })).toBe(false);
    expect(isFieldEmpty("quantity", { ...empty, activeLoans: 1 })).toBe(false);
    expect(isFieldEmpty("numbers", { ...empty, numbers: 1 })).toBe(false);
    expect(isFieldEmpty("serials", { ...empty, serials: 1 })).toBe(false);
    expect(isFieldEmpty("assignments", { ...empty, assignments: 1 })).toBe(false);
    expect(isFieldEmpty("location", { ...empty, locationText: "Halle" })).toBe(false);
    expect(isFieldEmpty("location", { ...empty, latitude: "48.1", longitude: "11.5" })).toBe(false);
    expect(isFieldEmpty("inspection", { ...empty, inspections: 1 })).toBe(false);
  });
});

describe("parseCoordinates", () => {
  it("parses common formats to 6 decimals", () => {
    expect(parseCoordinates("")).toEqual({ latitude: "", longitude: "" });
    expect(parseCoordinates("48.1371549, 11.5761")).toEqual({
      latitude: "48.137155",
      longitude: "11.576100",
    });
    expect(parseCoordinates("48,13 -11,5")).toEqual({
      latitude: "48.130000",
      longitude: "-11.500000",
    });
    expect(parseCoordinates("48.1;11.5")).toEqual({
      latitude: "48.100000",
      longitude: "11.500000",
    });
  });
  it("rejects junk, single values and range limits", () => {
    for (const v of ["48.1", "abc", "91, 0", "0, 180.000001", "1;2;3"])
      expect(parseCoordinates(v).error).toBe(true);
    expect(parseCoordinates("90, -180")).toEqual({
      latitude: "90.000000",
      longitude: "-180.000000",
    });
  });
});

describe("validateLocation", () => {
  it("accepts none or both coordinates in range", () => {
    expect(validateLocation("", "")).toEqual({});
    expect(validateLocation("48,13", "-11.5")).toEqual({});
  });
  it("rejects out-of-range, non-numeric and single coordinates", () => {
    expect(validateLocation("91", "0").latitude).toBe("invalid");
    expect(validateLocation("0", "181").longitude).toBe("invalid");
    expect(validateLocation("x", "0").latitude).toBe("invalid");
    expect(validateLocation("90", "180")).toEqual({});
    expect(validateLocation("-90", "-180")).toEqual({});
    expect(validateLocation("-90.1", "0").latitude).toBe("invalid");
    expect(validateLocation("0", "-180.1").longitude).toBe("invalid");
    expect(validateLocation("48", "").longitude).toBe("pair");
    expect(validateLocation("", "11").latitude).toBe("pair");
  });
});

describe("normalizeFieldValue", () => {
  it("treats empty as null for every type", () =>
    expect(normalizeFieldValue("number", null, "  ")).toEqual({ value: null }));
  it("validates per type", () => {
    expect(normalizeFieldValue("number", null, "1,5").value).toBe("1.5");
    expect(normalizeFieldValue("number", null, "abc").error).toBe(true);
    expect(normalizeFieldValue("date", null, "2026-02-30x").error).toBe(true);
    expect(normalizeFieldValue("date", null, "2026-02-03").value).toBe("2026-02-03");
    expect(normalizeFieldValue("boolean", null, "2").error).toBe(true);
    expect(normalizeFieldValue("select", ["DN 80"], "DN 100").error).toBe(true);
    expect(normalizeFieldValue("select", ["DN 80"], "DN 80").value).toBe("DN 80");
    expect(normalizeFieldValue("text", null, " x ").value).toBe("x");
  });
});

describe("parseOptions / blockedOptionRemovals", () => {
  it("trims, drops blanks and duplicates", () => {
    expect(parseOptions(" A \r\n\nB\nA")).toEqual(["A", "B"]);
  });
  it("blocks only removed options that are used", () => {
    expect(blockedOptionRemovals(["A", "B", "C"], ["C"], ["A", null])).toEqual(["A"]);
  });
});

describe("parseInspectionRows", () => {
  const today = "2026-06-01";
  const post = (rows: Partial<Record<"id" | "name" | "interval" | "last" | "due", string>>[]) => ({
    insp_id: rows.map((r) => r.id ?? ""),
    insp_name: rows.map((r) => r.name ?? ""),
    insp_interval: rows.map((r) => r.interval ?? ""),
    insp_last: rows.map((r) => r.last ?? ""),
    insp_due: rows.map((r) => r.due ?? ""),
  });

  it("ignores blank rows and accepts a valid one (single row arrives as a plain string)", () => {
    expect(
      parseInspectionRows(post([{}, { name: " HU ", interval: "24", due: "2026-12-01" }]), today),
    ).toEqual({
      rows: [{ id: "", name: "HU", interval: "24", last: "", due: "2026-12-01" }],
      errors: {},
    });
    expect(
      parseInspectionRows(
        { insp_name: "HU", insp_id: "", insp_interval: "", insp_last: "", insp_due: "" },
        today,
      ).errors,
    ).toEqual({});
  });

  it("flags the first problem per row", () => {
    const { errors } = parseInspectionRows(
      post([
        { due: "2026-12-01" },
        { name: "x".repeat(61) },
        { name: "A", interval: "0" },
        { name: "B", interval: "121" },
        { name: "C", interval: "1.5" },
        { name: "D", due: "2026-02-30" },
        { name: "E", last: "2026-06-02" },
        { name: "F", last: "2026-06-01", due: "2026-01-01" },
        { name: "f" },
      ]),
      today,
    );
    expect(errors).toEqual({
      0: "name",
      1: "nameLength",
      2: "interval",
      3: "interval",
      4: "interval",
      5: "date",
      6: "future",
      8: "duplicate",
    });
  });
});

describe("diffInspections", () => {
  it("inserts unknown ids, updates known ones and deletes the rest", () => {
    const rows = [{ id: "a" }, { id: "" }, { id: "zzz" }];
    expect(diffInspections(["a", "b"], rows)).toEqual({
      insert: [{ id: "" }, { id: "zzz" }],
      update: [{ id: "a" }],
      deleteIds: ["b"],
    });
  });
});

describe("renamedInspectionIds", () => {
  it("flags real renames and swaps, ignores case-only changes, new rows and unchanged rows", () => {
    const existing = [
      { id: "a", name: "A" },
      { id: "b", name: "B" },
      { id: "c", name: "C" },
      { id: "d", name: "D" },
    ];
    const rows = [
      { id: "a", name: "B" },
      { id: "b", name: "A" },
      { id: "c", name: "c" },
      { id: "d", name: "D" },
      { id: "", name: "Neu" },
    ];
    expect(renamedInspectionIds(existing, rows)).toEqual(["a", "b"]);
  });
});

describe("isInspectionNameViolation", () => {
  it("matches only the inspection name index, directly or wrapped in cause", () => {
    const idx = "inventory_inspections_item_name_idx";
    expect(isInspectionNameViolation({ code: "23505", constraint: idx })).toBe(true);
    expect(isInspectionNameViolation({ cause: { code: "23505", constraint: idx } })).toBe(true);
    expect(
      isInspectionNameViolation({ code: "23505", constraint: "inventory_item_numbers_number_idx" }),
    ).toBe(false);
    expect(isInspectionNameViolation({ code: "23502", constraint: idx })).toBe(false);
  });
});

describe("Marker-Farblogik", () => {
  const today = "2026-06-01";
  it("dueStatus", () => {
    expect(dueStatus(null, today)).toBe("none");
    expect(dueStatus("2026-05-31", today)).toBe("overdue");
    expect(dueStatus(today, today)).toBe("soon");
    expect(dueStatus("2026-07-01", today)).toBe("soon");
    expect(dueStatus("2026-07-02", today)).toBe("ok");
  });
  it("earliestDueStatus nimmt die früheste offene Frist", () => {
    expect(earliestDueStatus([null, "2027-01-01", "2026-06-10"], today)).toBe("soon");
    expect(earliestDueStatus([null], today)).toBe("none");
    expect(earliestDueStatus([], today)).toBe("none");
  });
  it("worstDueStatus Rangfolge", () => {
    expect(worstDueStatus([])).toBe("none");
    expect(worstDueStatus(["ok", "none"])).toBe("ok");
    expect(worstDueStatus(["ok", "soon", "none"])).toBe("soon");
    expect(worstDueStatus(["soon", "overdue", "ok"])).toBe("overdue");
  });
  it("dueText", () => {
    expect(dueText("2026-06-21", today)).toBe("fällig 21.06.2026 (in 20 Tagen)");
    expect(dueText("2026-05-29", today)).toBe("überfällig seit 3 Tagen");
    expect(dueText("2026-05-31", today)).toBe("überfällig seit 1 Tag");
    expect(dueText(today, today)).toBe("heute fällig (01.06.2026)");
    expect(dueText(null, today)).toBe("keine Frist");
  });
});

describe("matchesTagFilter", () => {
  const tags = [{ tag: "Hydrant" }, { tag: "Gerät" }];
  it("ohne Filter passt alles, sonst ODER", () => {
    expect(matchesTagFilter(tags, [])).toBe(true);
    expect(matchesTagFilter(tags, ["Fahrzeug", "Hydrant"])).toBe(true);
    expect(matchesTagFilter(tags, ["Fahrzeug"])).toBe(false);
  });
});

describe("splitByCoordinates", () => {
  const base = {
    retiredAt: null,
    tags: [{ tag: "Hydrant" }],
    enabledFields: ["location"],
    latitude: "48.1",
    longitude: "11.5",
  };
  const items = [
    { id: "a", ...base },
    { id: "b", ...base, latitude: null, longitude: null },
    { id: "c", ...base, enabledFields: [], latitude: null, longitude: null },
    { id: "d", ...base, retiredAt: new Date() },
    { id: "e", ...base, tags: [{ tag: "Gerät" }], latitude: null },
  ];
  it("zählt nur aktive Posten mit Ort-Feld ohne Koordinaten", () => {
    const r = splitByCoordinates(items, []);
    expect(r.located.map((i) => i.id)).toEqual(["a"]);
    expect(r.missing).toBe(2);
  });
  it("wendet den Tag-Filter an", () => {
    const r = splitByCoordinates(items, ["Hydrant"]);
    expect(r.located.map((i) => i.id)).toEqual(["a"]);
    expect(r.missing).toBe(1);
  });
});
