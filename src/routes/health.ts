import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { db } from "../db/index.js";
import type { LogVariables } from "../middleware/request-log.js";

export const healthRoutes = new Hono<{ Variables: LogVariables }>();

// Unauthenticated, so no details in the response.
// A hanging database must not hold the check until the pool or Docker gives up.
const HEALTH_TIMEOUT_MS = 2000;
export const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T> => {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
};

healthRoutes.get("/health", async (c) => {
  try {
    await withTimeout(db.execute(sql`select 1`), HEALTH_TIMEOUT_MS);
    return c.text("ok");
  } catch (err) {
    c.get("log").error({ err }, "health check: database unreachable");
    return c.text("unavailable", 503);
  }
});
