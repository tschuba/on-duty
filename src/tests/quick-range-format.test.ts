import { describe, expect, it } from "vitest";
import { formatRange, formatRangeCore, rangeLabels } from "../lib/quick-range.js";

describe("formatRange", () => {
  const today = "2026-06-15";
  it("fasst Kalendermonate zusammen", () => {
    expect(formatRange("2027-01-01", "2027-12-31", today)).toBe("2027");
  });
  it("nutzt volle Daten, heute und offene Enden", () => {
    expect(formatRange("2026-12-01", "2027-03-15", today)).toBe("01.12.2026 – 15.03.2027");
    expect(formatRange(today, "2026-07-20", today)).toBe("heute bis 20.07.2026");
    expect(formatRange("2026-07-20", "", today)).toBe("ab 20.07.2026");
  });
  // Wird per toString() ins Client-Skript eingebettet: darf nichts aus dem Modul-Scope brauchen.
  it("läuft eigenständig (ohne Modul-Scope)", () => {
    const standalone = new Function(`return ${formatRangeCore.toString()}`)();
    expect(standalone("2026-12-01", "2027-03-15", today, rangeLabels())).toBe(
      formatRange("2026-12-01", "2027-03-15", today),
    );
  });
});
