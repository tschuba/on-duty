import { logger } from "./lib/logger.js";
import { fileURLToPath } from "url";
import { join } from "path";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { runSeed } from "./db/seed.js";
import { retryConnection, STARTUP_DEADLINE_MS, withAdvisoryLock } from "./lib/startup.js";

const deadline = Date.now() + STARTUP_DEADLINE_MS;
const migrationsFolder = join(fileURLToPath(new URL(".", import.meta.url)), "../drizzle");

// The lock has its own connection; migration and seed use theirs. Migrations run in one transaction and the seed is
// idempotent, so repeating them after a dropped connection is safe.
// A pg.Client cannot be reused after a failed connect, so every attempt builds a new one.
let lockClient: pg.Client | undefined;
async function connectLockClient(): Promise<void> {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL! });
  client.on("error", (err) => logger.warn({ err }, "lock connection error"));
  try {
    await client.connect();
    lockClient = client;
  } catch (err) {
    client.end().catch(() => {});
    throw err;
  }
}

try {
  await retryConnection("lock connection", connectLockClient, deadline);
  await withAdvisoryLock(
    lockClient!,
    () =>
      retryConnection(
        "migrate and seed",
        async () => {
          const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL!, max: 1 });
          pool.on("error", (err) => logger.warn({ err }, "migration pool error"));
          try {
            await migrate(drizzle(pool), { migrationsFolder });
          } finally {
            await pool.end().catch(() => {});
          }
          await runSeed();
        },
        deadline,
      ),
    deadline,
  );
} catch (err) {
  logger.fatal({ err }, "Startup failed");
  process.exit(1);
} finally {
  await lockClient?.end().catch(() => {});
}

await import("./index.js");
