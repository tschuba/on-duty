import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventEmitter } from "node:events";
import { logger } from "../lib/logger.js";

const closeSentry = vi.fn(async () => {});
const captureFatal = vi.fn(async (_e: unknown, _ms: number) => {});
vi.mock("../lib/sentry.js", () => ({
  closeSentry: () => closeSentry(),
  captureFatal: (e: unknown, ms: number) => captureFatal(e, ms),
}));
const { installShutdown, installFatalHandlers } = await import("../lib/lifecycle.js");

const order: string[] = [];
function setup(opts: { drain?: "now" | "never"; graceMs?: number; otelFails?: boolean } = {}) {
  const proc = new EventEmitter() as unknown as NodeJS.Process;
  const exit = vi.fn((code: number) => {
    order.push(`exit:${code}`);
  });
  const server = {
    close: vi.fn((cb?: () => void) => {
      order.push("server.close");
      if ((opts.drain ?? "now") === "now") cb?.();
      return server as never;
    }),
    closeAllConnections: vi.fn(() => {
      order.push("closeAll");
    }),
  };
  const closePool = vi.fn(async () => {
    order.push("pool");
  });
  const otel = {
    shutdown: vi.fn(async () => {
      order.push("otel");
      if (opts.otelFails) throw new Error("boom");
    }),
  };
  const run = installShutdown({ server, closePool, otel, exit, graceMs: opts.graceMs ?? 50 }, proc);
  return { proc, exit, server, closePool, otel, run };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  order.length = 0;
  closeSentry.mockReset().mockImplementation(async () => {
    order.push("sentry");
  });
  vi.spyOn(logger, "info").mockImplementation(() => {});
  vi.spyOn(logger, "warn").mockImplementation(() => {});
  vi.spyOn(logger, "fatal").mockImplementation(() => {});
});

describe("installShutdown", () => {
  it("closes in order: server, sentry, otel, pool, exit 0", async () => {
    const s = setup();
    s.proc.emit("SIGTERM");
    await settle();
    expect(order).toEqual(["server.close", "sentry", "otel", "pool", "exit:0"]);
    expect(s.server.closeAllConnections).not.toHaveBeenCalled();
  });

  it("handles SIGINT as well", async () => {
    const s = setup();
    s.proc.emit("SIGINT");
    await settle();
    expect(s.exit).toHaveBeenCalledWith(0);
  });

  it("drops connections after the grace period and still closes everything", async () => {
    const s = setup({ drain: "never", graceMs: 30 });
    s.proc.emit("SIGTERM");
    await new Promise((r) => setTimeout(r, 80));
    expect(order).toEqual(["server.close", "closeAll", "sentry", "otel", "pool", "exit:0"]);
    expect(logger.warn).toHaveBeenCalledWith(
      { graceMs: 30 },
      expect.stringContaining("grace period"),
    );
  });

  it("a second signal exits at once with 1", async () => {
    const s = setup({ drain: "never", graceMs: 10_000 });
    s.proc.emit("SIGTERM");
    s.proc.emit("SIGTERM");
    await settle();
    expect(s.exit).toHaveBeenCalledWith(1);
    expect(s.closePool).not.toHaveBeenCalled();
  });

  it("keeps going when a step fails", async () => {
    const s = setup({ otelFails: true });
    s.proc.emit("SIGTERM");
    await settle();
    expect(order).toContain("pool");
    expect(s.exit).toHaveBeenCalledWith(0);
  });

  it("runs only once for repeated manual calls", async () => {
    const s = setup();
    await s.run();
    expect(s.closePool).toHaveBeenCalledTimes(1);
  });
});

describe("installFatalHandlers", () => {
  it.each(["uncaughtException", "unhandledRejection"])(
    "logs %s as fatal, reports it and exits 1",
    async (kind) => {
      const proc = new EventEmitter() as unknown as NodeJS.Process;
      const exit = vi.fn();
      installFatalHandlers(proc, exit);
      const err = new Error("kaputt");
      proc.emit(kind, err);
      await settle();
      expect(logger.fatal).toHaveBeenCalledWith({ err }, kind);
      expect(captureFatal).toHaveBeenCalledWith(err, 2000);
      expect(exit).toHaveBeenCalledWith(1);
    },
  );

  it("exits even when reporting fails", async () => {
    captureFatal.mockRejectedValueOnce(new Error("sentry down"));
    const proc = new EventEmitter() as unknown as NodeJS.Process;
    const exit = vi.fn();
    installFatalHandlers(proc, exit);
    proc.emit("uncaughtException", new Error("x"));
    await settle();
    expect(exit).toHaveBeenCalledWith(1);
  });
});

describe("installShutdown with background tasks", () => {
  it("waits for tracked tasks before closing the pool", async () => {
    const { track } = await import("../lib/background.js");
    let finish!: () => void;
    track(
      new Promise<void>((r) => {
        finish = () => {
          order.push("task");
          r();
        };
      }),
    );
    const s = setup({ graceMs: 500 });
    s.proc.emit("SIGTERM");
    await settle();
    expect(order).toEqual(["server.close"]);
    finish();
    await settle();
    expect(order).toEqual(["server.close", "task", "sentry", "otel", "pool", "exit:0"]);
  });

  it("logs the pending count and goes on when tasks outlast the grace period", async () => {
    const { track, pendingCount } = await import("../lib/background.js");
    const stuck = new Promise<void>(() => {});
    track(stuck);
    const before = pendingCount();
    const s = setup({ graceMs: 50 });
    s.proc.emit("SIGTERM");
    await new Promise((r) => setTimeout(r, 120));
    expect(logger.warn).toHaveBeenCalledWith(
      { pending: before },
      expect.stringContaining("background tasks"),
    );
    expect(order).toContain("pool");
    expect(s.exit).toHaveBeenCalledWith(0);
  });
});
