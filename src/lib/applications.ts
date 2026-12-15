import { count, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { applications } from "../db/schema/index.js";

// Used by both routes/applications.tsx (list default filter) and layout.tsx (nav
// badge) — kept here, not in routes/applications.tsx, to avoid a circular import
// (that route file imports Layout).
export async function countOpenApplications(): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(applications)
    .where(eq(applications.status, "open"));
  return row?.n ?? 0;
}
