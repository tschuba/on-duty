import { boolean, check, date, index, pgTable, text, uuid, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { members } from "./members";

/* v8 ignore start -- table schema declarations, no branching logic to unit-test */
// Katalog der Ausbildungen; existiert unabhängig von Nachweisen einzelner Mitglieder.
export const trainings = pgTable(
  "trainings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    organizer: text("organizer"),
    notes: text("notes"),
    archived: boolean("archived").notNull().default(false),
  },
  (t) => [uniqueIndex("trainings_title_lower_uq").on(sql`lower(${t.title})`)],
);

export const trainingRecords = pgTable(
  "training_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    memberId: uuid("member_id")
      .notNull()
      .references(() => members.id, { onDelete: "cascade" }),
    trainingId: uuid("training_id")
      .notNull()
      .references(() => trainings.id, { onDelete: "restrict" }),
    completedAt: date("completed_at"),
    expiresAt: date("expires_at"),
    organizer: text("organizer"),
    notes: text("notes"),
  },
  (t) => [
    index("training_records_member_id_idx").on(t.memberId),
    index("training_records_training_id_idx").on(t.trainingId),
    index("training_records_expires_at_idx").on(t.expiresAt),
    check(
      "training_records_dates_present",
      sql`${t.completedAt} IS NOT NULL OR ${t.expiresAt} IS NOT NULL`,
    ),
    check(
      "training_records_dates_order",
      sql`${t.expiresAt} IS NULL OR ${t.completedAt} IS NULL OR ${t.expiresAt} >= ${t.completedAt}`,
    ),
  ],
);
/* v8 ignore stop */
