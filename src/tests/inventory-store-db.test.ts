import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { asc, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// Integration: läuft nur mit TEST_DATABASE_URL (leere Wegwerf-DB, wird migriert), sonst übersprungen.
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";

describe.skipIf(!url)("inventory-store (real DB)", () => {
  let db: typeof import("../db/index.js").db, pool: typeof import("../db/index.js").pool;
  let s: typeof import("../db/schema/index.js");
  let store: typeof import("../lib/inventory-store.js");
  let inv: typeof import("../lib/inventory.js");
  let memberId: string, defId: string;
  const userId = "u-inv-store";
  const noChildren = {
    tags: [],
    numbers: [],
    serials: [],
    inspections: [],
    free: [],
    assignments: [],
  };
  const row = (
    id: string,
    name: string,
    extra: Partial<import("../lib/inventory.js").InspectionFormRow> = {},
  ) => ({ id, name, interval: "", last: "", due: "", ...extra });
  const lendingOf = (itemId: string) =>
    db.select().from(s.lendingItems).where(eq(s.lendingItems.inventoryItemId, itemId));
  const inspectionsOf = (itemId: string) =>
    db
      .select()
      .from(s.inventoryInspections)
      .where(eq(s.inventoryInspections.inventoryItemId, itemId))
      .orderBy(asc(s.inventoryInspections.name));
  const lend = {
    publicRequestable: true,
    publicDescription: "x",
    maxRequestQuantity: 0,
    timesRequired: false,
  };

  beforeAll(async () => {
    ({ db, pool } = await import("../db/index.js"));
    s = await import("../db/schema/index.js");
    store = await import("../lib/inventory-store.js");
    inv = await import("../lib/inventory.js");
    await migrate(db, { migrationsFolder: "./drizzle" });
    await db
      .insert(s.users)
      .values({
        id: userId,
        name: "U",
        email: "inv-store@example.test",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    const [p] = await db
      .insert(s.persons)
      .values({ lastName: "M", firstName: "M", birthDate: "1990-01-01" })
      .returning();
    [{ id: memberId }] = await db
      .insert(s.members)
      .values({ personId: p.id, entryDate: "2020-01-01" })
      .returning();
    [{ id: defId }] = await db
      .insert(s.inventoryFieldDefs)
      .values({ name: "Farbe", type: "text" })
      .returning();
  });
  afterAll(async () => {
    await pool.end();
  });

  describe("createItem", () => {
    it("creates the item with all child rows", async () => {
      const { id, lendingItemId } = await store.createItem({
        values: { name: "Schlauch", quantity: 3 },
        tags: ["a", "b"],
        numbers: ["N-1", "N-2"],
        serials: ["S1"],
        inspections: [row("", "TÜV", { interval: "12", due: "2030-01-01" })],
        free: [{ fieldDefId: defId, value: "rot" }],
        assignments: [{ memberId, quantity: 2 }],
        lending: lend,
      });
      expect(
        (
          await db
            .select()
            .from(s.inventoryItemTags)
            .where(eq(s.inventoryItemTags.inventoryItemId, id))
        )
          .map((t) => t.tag)
          .sort(),
      ).toEqual(["a", "b"]);
      expect(
        await db
          .select()
          .from(s.inventoryItemNumbers)
          .where(eq(s.inventoryItemNumbers.inventoryItemId, id)),
      ).toHaveLength(2);
      expect(
        await db
          .select()
          .from(s.inventoryItemSerials)
          .where(eq(s.inventoryItemSerials.inventoryItemId, id)),
      ).toHaveLength(1);
      expect(await inspectionsOf(id)).toMatchObject([
        { name: "TÜV", intervalMonths: 12, dueDate: "2030-01-01", inspectedAt: null },
      ]);
      expect(
        await db
          .select()
          .from(s.inventoryFieldValues)
          .where(eq(s.inventoryFieldValues.inventoryItemId, id)),
      ).toMatchObject([{ value: "rot" }]);
      expect(
        await db
          .select()
          .from(s.inventoryItemAssignments)
          .where(eq(s.inventoryItemAssignments.inventoryItemId, id)),
      ).toMatchObject([{ memberId, quantity: 2 }]);
      const [l] = await lendingOf(id);
      expect(l).toMatchObject({
        id: lendingItemId,
        individualTracking: false,
        publicRequestable: true,
      });
    });

    it("derives individual tracking from the quantity and skips lending when not requested", async () => {
      const { id } = await store.createItem({
        values: { name: "Einzeln", quantity: 1 },
        ...noChildren,
        lending: lend,
      });
      expect((await lendingOf(id))[0].individualTracking).toBe(true);
      const { id: id2, lendingItemId } = await store.createItem({
        values: { name: "Ohne" },
        ...noChildren,
      });
      expect(lendingItemId).toBeUndefined();
      expect(await lendingOf(id2)).toHaveLength(0);
    });

    it("rolls back everything on a duplicate inventory number", async () => {
      await store.createItem({ values: { name: "Erst" }, ...noChildren, numbers: ["DUP-1"] });
      const before = (await db.select().from(s.inventoryItems)).length;
      const err = await store
        .createItem({ values: { name: "Zweit" }, ...noChildren, numbers: ["DUP-1"], tags: ["t"] })
        .catch((e) => e);
      expect(inv.isUniqueViolation(err)).toBe(true);
      expect(inv.isInspectionNameViolation(err)).toBe(false);
      expect((await db.select().from(s.inventoryItems)).length).toBe(before);
    });

    it("flags duplicate inspection names (case-insensitive) as inspection violation", async () => {
      const err = await store
        .createItem({
          values: { name: "X" },
          ...noChildren,
          inspections: [row("", "Prüfung"), row("", "prüfung")],
        })
        .catch((e) => e);
      expect(inv.isInspectionNameViolation(err)).toBe(true);
    });
  });

  describe("updateItem", () => {
    const setup = async () => {
      const { id } = await store.createItem({
        values: { name: "Alt", quantity: 1 },
        ...noChildren,
        tags: ["x"],
        numbers: ["U-" + Math.random()],
        serials: ["S"],
        inspections: [row("", "A"), row("", "B")],
        free: [{ fieldDefId: defId, value: "v" }],
        assignments: [{ memberId, quantity: 1 }],
      });
      return { id, ins: await inspectionsOf(id) };
    };

    it("replaces child rows and updates the item", async () => {
      const { id, ins } = await setup();
      await store.updateItem({
        id,
        values: { name: "Neu", quantity: 1 },
        tags: [],
        numbers: ["NEU-" + id],
        serials: [],
        inspections: [row(ins[0].id, "A"), row("", "C")],
        free: [],
        assignments: [],
        existingInspections: ins,
      });
      expect(
        (await db.select().from(s.inventoryItems).where(eq(s.inventoryItems.id, id)))[0].name,
      ).toBe("Neu");
      expect(
        await db
          .select()
          .from(s.inventoryItemTags)
          .where(eq(s.inventoryItemTags.inventoryItemId, id)),
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(s.inventoryItemSerials)
          .where(eq(s.inventoryItemSerials.inventoryItemId, id)),
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(s.inventoryFieldValues)
          .where(eq(s.inventoryFieldValues.inventoryItemId, id)),
      ).toHaveLength(0);
      expect(
        await db
          .select()
          .from(s.inventoryItemAssignments)
          .where(eq(s.inventoryItemAssignments.inventoryItemId, id)),
      ).toHaveLength(0);
      expect((await inspectionsOf(id)).map((r) => r.name)).toEqual(["A", "C"]); // B gelöscht, C neu
    });

    it("swaps inspection names without tripping the unique index", async () => {
      const { id, ins } = await setup(); // A, B
      const [a, b] = ins;
      await store.updateItem({
        id,
        values: { name: "Alt" },
        ...noChildren,
        existingInspections: ins,
        inspections: [row(a.id, "B"), row(b.id, "A")],
      });
      const after = await inspectionsOf(id);
      expect(after.find((r) => r.id === a.id)!.name).toBe("B");
      expect(after.find((r) => r.id === b.id)!.name).toBe("A");
    });

    it("rolls back on a unique violation and keeps the old state", async () => {
      const { id } = await setup();
      await store.createItem({ values: { name: "Besetzt" }, ...noChildren, numbers: ["TAKEN"] });
      const before = await db
        .select()
        .from(s.inventoryItemTags)
        .where(eq(s.inventoryItemTags.inventoryItemId, id));
      const err = await store
        .updateItem({
          id,
          values: { name: "Geändert" },
          ...noChildren,
          numbers: ["TAKEN"],
          existingInspections: [],
        })
        .catch((e) => e);
      expect(inv.isUniqueViolation(err)).toBe(true);
      expect(
        (await db.select().from(s.inventoryItems).where(eq(s.inventoryItems.id, id)))[0].name,
      ).toBe("Alt");
      expect(
        await db
          .select()
          .from(s.inventoryItemTags)
          .where(eq(s.inventoryItemTags.inventoryItemId, id)),
      ).toHaveLength(before.length);
    });

    it("enables, updates and disables lending", async () => {
      const { id } = await store.createItem({ values: { name: "L", quantity: 1 }, ...noChildren });
      const base = {
        id,
        values: { name: "L", quantity: 1 },
        ...noChildren,
        existingInspections: [],
      };
      await store.updateItem({ ...base, lending: { ...lend, change: "enable" } });
      const [l] = await lendingOf(id);
      expect(l).toMatchObject({ individualTracking: true, publicRequestable: true });

      await store.updateItem({
        ...base,
        lending: { ...lend, publicRequestable: false, change: null, existingId: l.id },
      });
      expect((await lendingOf(id))[0]).toMatchObject({
        publicRequestable: false,
        individualTracking: true,
      });

      await store.updateItem({
        ...base,
        lending: { ...lend, change: "disable", existingId: l.id },
      });
      expect(await lendingOf(id)).toHaveLength(0);
    });

    it("leaves lending untouched without lending permission (lending undefined)", async () => {
      const { id } = await store.createItem({
        values: { name: "K" },
        ...noChildren,
        lending: lend,
      });
      await store.updateItem({
        id,
        values: { name: "K2" },
        ...noChildren,
        existingInspections: [],
      });
      expect(await lendingOf(id)).toHaveLength(1);
    });
  });

  describe("inspection records", () => {
    const setupInspection = async (
      extra: Partial<import("../lib/inventory.js").InspectionFormRow> = {},
    ) => {
      const { id } = await store.createItem({
        values: { name: "P" },
        ...noChildren,
        inspections: [row("", "Prüfung", extra)],
      });
      return (await inspectionsOf(id))[0];
    };
    const rec = (inspectionId: string, inspectedAt: string, cache?: { dueDate: string | null }) =>
      store.recordInspection({
        inspectionId,
        inspectedAt,
        result: "passed",
        inspectorPersonId: null,
        note: null,
        recordedBy: userId,
        cache,
      });
    const reload = async (id: string) =>
      (await db.select().from(s.inventoryInspections).where(eq(s.inventoryInspections.id, id)))[0];

    it("returns null as latest date without records, then the maximum", async () => {
      const i = await setupInspection();
      expect(await store.latestInspectionDate(i.id)).toBeNull();
      await rec(i.id, "2024-03-01");
      await rec(i.id, "2024-05-01");
      await rec(i.id, "2024-04-01");
      expect(await store.latestInspectionDate(i.id)).toBe("2024-05-01");
    });

    it("writes the cache on a normal entry", async () => {
      const i = await setupInspection();
      await rec(i.id, "2024-06-01", { dueDate: "2025-06-01" });
      expect(await reload(i.id)).toMatchObject({
        inspectedAt: "2024-06-01",
        dueDate: "2025-06-01",
      });
    });

    it("keeps the cache on a back-dated entry (no cache)", async () => {
      const i = await setupInspection();
      await rec(i.id, "2024-06-01", { dueDate: "2025-06-01" });
      await rec(i.id, "2023-01-01");
      expect(await reload(i.id)).toMatchObject({
        inspectedAt: "2024-06-01",
        dueDate: "2025-06-01",
      });
      expect(await store.latestInspectionDate(i.id)).toBe("2024-06-01");
    });

    it("clears a stored due date when the cache says null", async () => {
      const i = await setupInspection({ due: "2030-01-01" });
      await rec(i.id, "2024-06-01", { dueDate: null });
      expect((await reload(i.id)).dueDate).toBeNull();
    });

    it("rolls back the history row when the cache update fails", async () => {
      const i = await setupInspection();
      await expect(rec(i.id, "2024-06-01", { dueDate: "kein-datum" })).rejects.toThrow();
      expect(await store.latestInspectionDate(i.id)).toBeNull();
    });

    it("recomputes inspectedAt on delete and keeps dueDate", async () => {
      const i = await setupInspection();
      await rec(i.id, "2024-01-01", { dueDate: "2025-01-01" });
      await rec(i.id, "2024-06-01", { dueDate: "2025-06-01" });
      const [newest] = (
        await db
          .select()
          .from(s.inventoryInspectionRecords)
          .where(eq(s.inventoryInspectionRecords.inspectionId, i.id))
      ).filter((r) => r.inspectedAt === "2024-06-01");
      await store.deleteInspectionRecord(newest.id, i.id);
      expect(await reload(i.id)).toMatchObject({
        inspectedAt: "2024-01-01",
        dueDate: "2025-06-01",
      });
      const [last] = await db
        .select()
        .from(s.inventoryInspectionRecords)
        .where(eq(s.inventoryInspectionRecords.inspectionId, i.id));
      await store.deleteInspectionRecord(last.id, i.id);
      expect((await reload(i.id)).inspectedAt).toBeNull();
    });
  });
});
