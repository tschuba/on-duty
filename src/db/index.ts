import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema/index";

/* v8 ignore start -- db client wiring, no branching logic to unit-test */
// statement_timeout: haengende Abfragen geben die Verbindung nach 30 s frei, statt den Pool (max 10) zu blockieren.
// Migrationen und Seed nutzen eigene Pools (entrypoint.ts, seed.ts) und sind nicht betroffen.
const statementTimeout = Number(process.env.DB_STATEMENT_TIMEOUT_MS) || 30_000;
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  statement_timeout: statementTimeout,
});
export const db = drizzle(pool, { schema });
/** Query-Teil von `db`, den auch eine Transaktion bietet (`db.transaction(async (tx) => …)`). */
export type DbOrTx = Pick<typeof db, "select" | "insert" | "update" | "delete">;
/* v8 ignore stop */
