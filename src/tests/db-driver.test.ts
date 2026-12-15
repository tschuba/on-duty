import { describe, it, expect, vi } from "vitest";

const Pool = vi.fn(function () {
  return { on: vi.fn(), end: vi.fn().mockResolvedValue(undefined) };
});
const clientEnd = vi.fn().mockResolvedValue(undefined);
const clientQuery = vi.fn(async (sql: string) => ({
  rows: sql.includes("try") ? [{ locked: true }] : [],
}));
const Client = vi.fn(function () {
  return {
    on: vi.fn(),
    connect: vi.fn().mockResolvedValue(undefined),
    query: clientQuery,
    end: clientEnd,
  };
});
const drizzle = vi.fn(() => ({}));
const migrate = vi.fn().mockResolvedValue(undefined);
const runSeed = vi.fn().mockResolvedValue(undefined);

vi.mock("pg", () => ({ Pool, Client, default: { Pool, Client } }));
vi.mock("drizzle-orm/node-postgres", () => ({ drizzle }));
vi.mock("drizzle-orm/node-postgres/migrator", () => ({ migrate }));
vi.mock("../db/seed.js", () => ({ runSeed }));
vi.mock("../index.js", () => ({}));

describe("db driver wiring", () => {
  it("db/index creates a pool from DATABASE_URL", async () => {
    process.env.DATABASE_URL = "postgres://test";
    const mod = await import("../db/index.js");
    expect(Pool).toHaveBeenCalledWith(
      expect.objectContaining({ connectionString: "postgres://test", max: 10 }),
    );
    expect(mod.pool).toBeDefined();
    expect(mod.db).toBeDefined();
  });

  it("entrypoint migrates and seeds under the advisory lock, then closes its connections", async () => {
    await import("../entrypoint.js");
    expect(clientQuery.mock.calls.map((c) => c[0])).toEqual([
      "SELECT pg_try_advisory_lock($1) AS locked",
      "SELECT pg_advisory_unlock($1)",
    ]);
    expect(clientEnd).toHaveBeenCalled();
    expect(migrate).toHaveBeenCalled();
    expect(runSeed).toHaveBeenCalled();
    const pool = Pool.mock.results.at(-1)!.value;
    expect(pool.end).toHaveBeenCalled();
  });
});
