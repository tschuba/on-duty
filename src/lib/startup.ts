import { logger } from "./logger.js";

export const STARTUP_DEADLINE_MS = 60_000;
const FIRST_DELAY_MS = 500;
const MAX_DELAY_MS = 5_000;
// Arbitrary but fixed: all instances of the app must use the same key.
export const MIGRATION_LOCK_KEY = 7_262_015_001;

const CONNECTION_CODES = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "EPIPE",
]);

/** True for "Postgres is not (yet) reachable" errors; SQL errors in a migration or the seed are not. */
export function isConnectionError(err: unknown): boolean {
  const seen = new Set<unknown>();
  for (
    let e: unknown = err;
    e && typeof e === "object" && !seen.has(e);
    e = (e as { cause?: unknown }).cause
  ) {
    seen.add(e);
    const { code, errors } = e as { code?: unknown; errors?: unknown };
    if (
      typeof code === "string" &&
      (CONNECTION_CODES.has(code) || code.startsWith("08") || code === "57P01" || code === "57P03")
    )
      return true;
    if (Array.isArray(errors) && errors.some(isConnectionError)) return true; // AggregateError (IPv4 + IPv6 attempts)
    if (
      e instanceof Error &&
      /Connection terminated|Client has encountered a connection error/.test(e.message)
    )
      return true;
  }
  return false;
}

export type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };
const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

/** Runs `fn`, retrying connection errors with exponential backoff until `deadline` (epoch ms). Other errors throw at once. */
export async function retryConnection<T>(
  what: string,
  fn: () => Promise<T>,
  deadline: number,
  clock: Clock = realClock,
): Promise<T> {
  let delay = FIRST_DELAY_MS;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (!isConnectionError(err) || clock.now() + delay > deadline) throw err;
      logger.warn({ err, attempt, retryInMs: delay }, `${what}: database not reachable, retrying`);
      await clock.sleep(delay);
      delay = Math.min(delay * 2, MAX_DELAY_MS);
    }
  }
}

export type LockClient = {
  query(sql: string, params?: unknown[]): Promise<{ rows: { locked?: boolean }[] }>;
};

/**
 * Holds a session-level Postgres advisory lock while `fn` runs, so parallel instances migrate one after another.
 * Polls with pg_try_advisory_lock to stay within the deadline. The lock also ends when the connection does.
 */
export async function withAdvisoryLock<T>(
  client: LockClient,
  fn: () => Promise<T>,
  deadline: number,
  clock: Clock = realClock,
): Promise<T> {
  let waited = false;
  for (;;) {
    const { rows } = await client.query("SELECT pg_try_advisory_lock($1) AS locked", [
      MIGRATION_LOCK_KEY,
    ]);
    if (rows[0]?.locked) break;
    if (clock.now() + 1000 > deadline)
      throw new Error("Timed out waiting for the migration lock held by another instance");
    if (!waited) logger.info("another instance is migrating, waiting for the lock");
    waited = true;
    await clock.sleep(1000);
  }
  try {
    return await fn();
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [MIGRATION_LOCK_KEY]).catch(() => {});
  }
}
