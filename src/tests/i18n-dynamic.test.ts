import { describe, it, expect } from "vitest";
import { t, tDynamic } from "../i18n/index.js";

describe("tDynamic", () => {
  it("resolves prefix.suffix like t() and substitutes params", () => {
    expect(tDynamic("inventory.status", "active")).toBe(
      t("inventory.status.active" as Parameters<typeof t>[0]),
    );
    expect(tDynamic("inventory.lock", "quantityBusy", { n: 3 })).toBe(
      t("inventory.lock.quantityBusy" as Parameters<typeof t>[0], { n: 3 }),
    );
  });
});
