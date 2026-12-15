import { and, eq, inArray, max } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  inventoryFieldValues,
  inventoryInspectionRecords,
  inventoryInspections,
  inventoryItemAssignments,
  inventoryItemNumbers,
  inventoryItemSerials,
  inventoryItemTags,
  inventoryItems,
  lendingItems,
} from "../db/schema/index.js";
import { diffInspections, renamedInspectionIds, type InspectionFormRow } from "./inventory.js";

type ItemValues = typeof inventoryItems.$inferInsert;
type FreeRow = { fieldDefId: string; value: string | null };
type Assignment = { memberId: string; quantity: number };

export const inspectionValues = (r: InspectionFormRow) => ({
  name: r.name,
  intervalMonths: r.interval ? Number(r.interval) : null,
  inspectedAt: r.last || null,
  dueDate: r.due || null,
});

type LendingValues = {
  publicRequestable: boolean;
  publicDescription: string | null;
  maxRequestQuantity: number;
  timesRequired: boolean;
};

export type ItemChildren = {
  tags: string[];
  numbers: string[];
  serials: string[];
  inspections: InspectionFormRow[];
  free: FreeRow[];
  assignments: Assignment[];
};

export type CreateItemInput = ItemChildren & {
  values: ItemValues;
  /** Set only when the user may manage lending and asked for it. Individual tracking is derived from the quantity. */
  lending?: LendingValues;
};

/** Creates an item with all its child rows (and optionally its lending item) atomically. */
export async function createItem(
  input: CreateItemInput,
): Promise<{ id: string; lendingItemId?: string }> {
  const { values, tags, numbers, serials, inspections, free, assignments, lending } = input;
  return db.transaction(async (tx) => {
    const [item] = await tx.insert(inventoryItems).values(values).returning();
    if (tags.length > 0)
      await tx
        .insert(inventoryItemTags)
        .values(tags.map((tag) => ({ inventoryItemId: item.id, tag })));
    if (numbers.length > 0)
      await tx
        .insert(inventoryItemNumbers)
        .values(numbers.map((number) => ({ inventoryItemId: item.id, number })));
    if (serials.length > 0)
      await tx
        .insert(inventoryItemSerials)
        .values(serials.map((serial) => ({ inventoryItemId: item.id, serial })));
    if (inspections.length > 0)
      await tx
        .insert(inventoryInspections)
        .values(inspections.map((r) => ({ inventoryItemId: item.id, ...inspectionValues(r) })));
    if (free.length > 0)
      await tx
        .insert(inventoryFieldValues)
        .values(free.map((r) => ({ inventoryItemId: item.id, ...r })));
    let lendingItemId: string | undefined;
    // ponytail: Einzel-Tracking aus quantity abgeleitet und danach fix — späteres Erhöhen der Menge ändert den Modus nicht.
    if (lending) {
      [{ id: lendingItemId }] = await tx
        .insert(lendingItems)
        .values({ inventoryItemId: item.id, individualTracking: item.quantity <= 1, ...lending })
        .returning({ id: lendingItems.id });
    }
    if (assignments.length > 0)
      await tx
        .insert(inventoryItemAssignments)
        .values(
          assignments.map((a) => ({
            inventoryItemId: item.id,
            memberId: a.memberId,
            quantity: a.quantity,
          })),
        );
    return { id: item.id, lendingItemId };
  });
}

export type UpdateItemInput = ItemChildren & {
  id: string;
  values: ItemValues;
  /** Inspections as stored before the edit; used to diff against `inspections`. */
  existingInspections: { id: string; name: string }[];
  /** `existingId` = current lending item (only loaded for users who may manage lending); `change` enables/disables it. */
  lending?: LendingValues & { change: "enable" | "disable" | null; existingId?: string };
};

/** Replaces all child rows of an item and applies the lending change, atomically. Unique violations propagate to the caller. */
export async function updateItem(input: UpdateItemInput): Promise<void> {
  const {
    id,
    values,
    tags,
    numbers,
    serials,
    inspections,
    free,
    assignments,
    existingInspections,
    lending,
  } = input;
  await db.transaction(async (tx) => {
    await tx.update(inventoryItems).set(values).where(eq(inventoryItems.id, id));
    await tx.delete(inventoryItemTags).where(eq(inventoryItemTags.inventoryItemId, id));
    if (tags.length > 0)
      await tx.insert(inventoryItemTags).values(tags.map((tag) => ({ inventoryItemId: id, tag })));
    await tx.delete(inventoryItemNumbers).where(eq(inventoryItemNumbers.inventoryItemId, id));
    if (numbers.length > 0)
      await tx
        .insert(inventoryItemNumbers)
        .values(numbers.map((number) => ({ inventoryItemId: id, number })));
    await tx.delete(inventoryItemSerials).where(eq(inventoryItemSerials.inventoryItemId, id));
    if (serials.length > 0)
      await tx
        .insert(inventoryItemSerials)
        .values(serials.map((serial) => ({ inventoryItemId: id, serial })));
    const { insert, update, deleteIds } = diffInspections(
      existingInspections.map((r) => r.id),
      inspections,
    );
    if (deleteIds.length > 0)
      await tx.delete(inventoryInspections).where(inArray(inventoryInspections.id, deleteIds));
    // Namenstausch: betroffene Zeilen erst auf einen freien Zwischennamen, dann auf die Zielnamen (Unique-Index prüft je UPDATE).
    for (const rid of renamedInspectionIds(existingInspections, update))
      await tx
        .update(inventoryInspections)
        .set({ name: `__tmp_${rid}` })
        .where(eq(inventoryInspections.id, rid));
    for (const r of update)
      await tx
        .update(inventoryInspections)
        .set(inspectionValues(r))
        .where(
          and(eq(inventoryInspections.id, r.id), eq(inventoryInspections.inventoryItemId, id)),
        );
    if (insert.length > 0)
      await tx
        .insert(inventoryInspections)
        .values(insert.map((r) => ({ inventoryItemId: id, ...inspectionValues(r) })));
    await tx.delete(inventoryFieldValues).where(eq(inventoryFieldValues.inventoryItemId, id));
    if (free.length > 0)
      await tx
        .insert(inventoryFieldValues)
        .values(free.map((r) => ({ inventoryItemId: id, ...r })));
    await tx
      .delete(inventoryItemAssignments)
      .where(eq(inventoryItemAssignments.inventoryItemId, id));
    if (assignments.length > 0)
      await tx
        .insert(inventoryItemAssignments)
        .values(
          assignments.map((a) => ({
            inventoryItemId: id,
            memberId: a.memberId,
            quantity: a.quantity,
          })),
        );
    if (!lending) return;
    const { change, existingId, ...lendingValues } = lending;
    if (change === "enable") {
      // ponytail: Einzel-Tracking aus quantity abgeleitet und danach fix — späteres Erhöhen der Menge ändert den Modus nicht.
      await tx
        .insert(lendingItems)
        .values({
          inventoryItemId: id,
          individualTracking: (values.quantity ?? 1) <= 1,
          ...lendingValues,
        });
    } else if (change === "disable" && existingId) {
      await tx.delete(lendingItems).where(eq(lendingItems.id, existingId));
    } else if (existingId) {
      await tx.update(lendingItems).set(lendingValues).where(eq(lendingItems.id, existingId));
    }
  });
}

/** Latest recorded inspection date of an inspection type, or null. */
export async function latestInspectionDate(inspectionId: string): Promise<string | null> {
  const [latest] = await db
    .select({ at: max(inventoryInspectionRecords.inspectedAt) })
    .from(inventoryInspectionRecords)
    .where(eq(inventoryInspectionRecords.inspectionId, inspectionId));
  return latest?.at ?? null;
}

export type RecordInspectionInput = {
  inspectionId: string;
  inspectedAt: string;
  result: "passed" | "failed";
  inspectorPersonId: string | null;
  note: string | null;
  recordedBy: string;
  /** Next due date to store on the inspection type; `undefined` leaves the cache untouched (back-dated entry). */
  cache?: { dueDate: string | null };
};

/** Inserts a history row and, unless back-dated, updates the cached inspectedAt/dueDate of the inspection type. */
export async function recordInspection(input: RecordInspectionInput): Promise<void> {
  const { inspectionId, inspectedAt, result, inspectorPersonId, note, recordedBy, cache } = input;
  await db.transaction(async (tx) => {
    await tx
      .insert(inventoryInspectionRecords)
      .values({ inspectionId, inspectedAt, result, inspectorPersonId, note, recordedBy });
    if (!cache) return;
    await tx
      .update(inventoryInspections)
      .set({ inspectedAt, dueDate: cache.dueDate })
      .where(eq(inventoryInspections.id, inspectionId));
  });
}

/** Deletes a history row and recomputes inspectedAt of the inspection type (dueDate stays). */
export async function deleteInspectionRecord(
  recordId: string,
  inspectionId: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(inventoryInspectionRecords).where(eq(inventoryInspectionRecords.id, recordId));
    const [latest] = await tx
      .select({ at: max(inventoryInspectionRecords.inspectedAt) })
      .from(inventoryInspectionRecords)
      .where(eq(inventoryInspectionRecords.inspectionId, inspectionId));
    await tx
      .update(inventoryInspections)
      .set({ inspectedAt: latest?.at ?? null })
      .where(eq(inventoryInspections.id, inspectionId));
  });
}
