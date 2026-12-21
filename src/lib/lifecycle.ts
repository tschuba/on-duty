import type { Server } from "node:http";
import { logger } from "./logger.js";
import { drainBackground } from "./background.js";
import { closeSentry, captureFatal } from "./sentry.js";

// Docker stops a container with SIGTERM and kills it after 10 s (the homelab stack sets no stop_grace_period).
// Stay below that so the pool and the telemetry exporters can still close. Longest request seen in production
// (OpenObserve traces, early December 2026, ~2 500 requests): 2.6 s.
export const SHUTDOWN_GRACE_MS = 8000;
const FATAL_FLUSH_MS = 2000;

type Closeable = { shutdown(): Promise<void> } | undefined;
export type LifecycleDeps = {
  server: Pick<Server, "close" | "closeAllConnections">;
  /** Called last; closes the database pool. */
  closePool: () => Promise<void>;
  /** OpenTelemetry SDK handle, if telemetry is on. */
  otel?: Closeable;
  /** Stops timers that start background work (e.g. the digest scheduler) before draining. */
  stopTimers?: () => void;
  exit?: (code: number) => void;
  graceMs?: number;
};

const swallow = (what: string) => (err: unknown) =>
  logger.warn({ err, what }, "shutdown step failed");

/**
 * Orderly stop: no new connections, wait for running requests (at most `graceMs`), then flush Sentry and OTel and
 * close the pool last, because requests still need it until they are done. A second signal exits at once.
 */
export function installShutdown(
  deps: LifecycleDeps,
  proc: Pick<NodeJS.Process, "on"> = process,
): () => Promise<void> {
  const exit = deps.exit ?? ((code: number) => process.exit(code));
  const graceMs = deps.graceMs ?? SHUTDOWN_GRACE_MS;
  let stopping = false;

  async function shutdown(signal: string): Promise<void> {
    if (stopping) {
      logger.warn({ signal }, "second signal, exiting immediately");
      exit(1);
      return;
    }
    stopping = true;
    logger.info({ signal, graceMs }, "shutting down");

    deps.stopTimers?.();
    const started = Date.now();
    const drained = new Promise<void>((resolve) => deps.server.close(() => resolve()));
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), graceMs);
    });
    const result = await Promise.race([drained.then(() => "drained" as const), timedOut]);
    clearTimeout(timer);
    if (result === "timeout") {
      logger.warn(
        { graceMs },
        "requests still running after the grace period, closing connections",
      );
      deps.server.closeAllConnections();
    }

    // Background mails started by a request still need the pool: wait for them within what is left of the grace period.
    const left = await drainBackground(graceMs - (Date.now() - started));
    if (left > 0)
      logger.warn(
        { pending: left },
        "background tasks still running at the end of the grace period",
      );

    await closeSentry().catch(swallow("sentry"));
    await deps.otel?.shutdown().catch(swallow("otel"));
    await deps.closePool().catch(swallow("pool"));
    logger.info({ result }, "shutdown complete");
    exit(0);
  }

  proc.on("SIGTERM", () => void shutdown("SIGTERM"));
  proc.on("SIGINT", () => void shutdown("SIGINT"));
  return () => shutdown("manual");
}

/** Fatal errors are logged as JSON whether or not Sentry is on; the process still ends so Docker restarts it. */
export function installFatalHandlers(
  proc: Pick<NodeJS.Process, "on"> = process,
  exit: (code: number) => void = (code) => process.exit(code),
): void {
  const fatal = (kind: string) => (err: unknown) => {
    logger.fatal({ err }, kind);
    // Reporting must never keep the process alive or raise a second unhandled rejection.
    captureFatal(err, FATAL_FLUSH_MS)
      .catch(() => {})
      .finally(() => exit(1));
  };
  proc.on("uncaughtException", fatal("uncaughtException"));
  proc.on("unhandledRejection", fatal("unhandledRejection"));
}
