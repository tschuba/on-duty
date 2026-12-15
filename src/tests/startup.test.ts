import { describe, it, expect, vi, beforeEach } from "vitest";
import { logger } from "../lib/logger.js";
import {
  isConnectionError,
  retryConnection,
  withAdvisoryLock,
  MIGRATION_LOCK_KEY,
  type Clock,
} from "../lib/startup.js";

function fakeClock(): Clock & { slept: number[] } {
  let t = 0;
  const slept: number[] = [];
  return {
    slept,
    now: () => t,
    sleep: async (ms) => {
      slept.push(ms);
      t += ms;
    },
  };
}
const refused = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });

beforeEach(() => {
  vi.spyOn(logger, "warn").mockImplementation(() => {});
  vi.spyOn(logger, "info").mockImplementation(() => {});
});

describe("isConnectionError", () => {
  it("recognises socket, Postgres and nested errors", () => {
    expect(isConnectionError(refused)).toBe(true);
    expect(isConnectionError(Object.assign(new Error("x"), { code: "57P03" }))).toBe(true);
    expect(isConnectionError(Object.assign(new Error("x"), { code: "08006" }))).toBe(true);
    expect(isConnectionError(new Error("Connection terminated unexpectedly"))).toBe(true);
    expect(isConnectionError(new Error("wrapped", { cause: refused }))).toBe(true);
    expect(isConnectionError(Object.assign(new AggregateError([refused]), {}))).toBe(true);
  });
  it("rejects SQL and other errors", () => {
    expect(isConnectionError(Object.assign(new Error("x"), { code: "42P01" }))).toBe(false);
    expect(isConnectionError(new Error("syntax"))).toBe(false);
    expect(isConnectionError("str")).toBe(false);
    expect(isConnectionError(undefined)).toBe(false);
  });
  it("survives cyclic causes", () => {
    const a: Error & { cause?: unknown } = new Error("a");
    a.cause = a;
    expect(isConnectionError(a)).toBe(false);
  });
});

describe("retryConnection", () => {
  it("retries with doubling, capped delay and returns the result", async () => {
    const clock = fakeClock();
    const fn = vi
      .fn()
      .mockRejectedValueOnce(refused)
      .mockRejectedValueOnce(refused)
      .mockResolvedValue("ok");
    expect(await retryConnection("t", fn, 60_000, clock)).toBe("ok");
    expect(clock.slept).toEqual([500, 1000]);
  });
  it("caps the delay at 5 s", async () => {
    const clock = fakeClock();
    const fn = vi.fn();
    for (let i = 0; i < 8; i++) fn.mockRejectedValueOnce(refused);
    fn.mockResolvedValue(1);
    await retryConnection("t", fn, 600_000, clock);
    expect(Math.max(...clock.slept)).toBe(5000);
  });
  it("throws non-connection errors at once", async () => {
    const clock = fakeClock();
    const err = Object.assign(new Error("relation missing"), { code: "42P01" });
    await expect(retryConnection("t", () => Promise.reject(err), 60_000, clock)).rejects.toBe(err);
    expect(clock.slept).toEqual([]);
  });
  it("gives up with the last error when the deadline is reached", async () => {
    const clock = fakeClock();
    await expect(retryConnection("t", () => Promise.reject(refused), 3000, clock)).rejects.toBe(
      refused,
    );
    expect(clock.slept.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(3000);
  });
});

describe("withAdvisoryLock", () => {
  const client = (answers: boolean[]) => {
    const queries: string[] = [];
    return {
      queries,
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        queries.push(sql);
        expect(params).toEqual([MIGRATION_LOCK_KEY]);
        return { rows: sql.includes("try") ? [{ locked: answers.shift() }] : [] };
      }),
    };
  };
  it("runs fn under the lock and unlocks afterwards", async () => {
    const c = client([true]);
    expect(await withAdvisoryLock(c, async () => "done", 60_000, fakeClock())).toBe("done");
    expect(c.queries).toEqual([
      "SELECT pg_try_advisory_lock($1) AS locked",
      "SELECT pg_advisory_unlock($1)",
    ]);
  });
  it("waits while another instance holds the lock", async () => {
    const clock = fakeClock();
    const c = client([false, false, true]);
    await withAdvisoryLock(c, async () => {}, 60_000, clock);
    expect(clock.slept).toEqual([1000, 1000]);
  });
  it("fails after the deadline without running fn", async () => {
    const fn = vi.fn();
    await expect(
      withAdvisoryLock(client([false, false, false, false]), fn, 2500, fakeClock()),
    ).rejects.toThrow(/migration lock/);
    expect(fn).not.toHaveBeenCalled();
  });
  it("unlocks when fn throws, and ignores a failing unlock", async () => {
    const c = client([true]);
    c.query.mockImplementation(async (sql: string) => {
      if (sql.includes("unlock")) throw new Error("gone");
      return { rows: [{ locked: true }] };
    });
    await expect(
      withAdvisoryLock(
        c,
        async () => {
          throw new Error("migration failed");
        },
        60_000,
        fakeClock(),
      ),
    ).rejects.toThrow("migration failed");
  });
});
