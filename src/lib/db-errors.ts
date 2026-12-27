/**
 * True when Postgres rejected a malformed UUID (SQLSTATE 22P02 on a uuid column),
 * e.g. a path segment like `/members/x` reaching a `uuid` lookup. Walks the cause
 * chain because Drizzle wraps the pg error.
 */
export function isInvalidUuidError(err: unknown): boolean {
  for (let e = err as any, i = 0; e && i < 5; e = e.cause, i++) {
    if (e.code === "22P02" && typeof e.message === "string" && e.message.includes("type uuid")) {
      return true;
    }
  }
  return false;
}
