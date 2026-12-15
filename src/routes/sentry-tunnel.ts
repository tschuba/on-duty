import { Hono } from "hono";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { slidingWindow } from "../lib/rate-window.js";
import { readDsn } from "../lib/sentry.js";

// Must match PLACEHOLDER_DSN in src/browser/sentry.ts; the real DSN never leaves the server.
const CLIENT_DSN = "https://public@tunnel.invalid/1";
const MAX_BYTES = 100 * 1024;
const MAX_PER_MINUTE = 20;

const window = slidingWindow("tunnel", MAX_PER_MINUTE);
export const tunnelRateLimited = (userId: string, now = Date.now()): boolean =>
  window.limited(userId, now);

export const sentryTunnelRoutes = new Hono<{ Variables: Variables }>();

sentryTunnelRoutes.post(
  "/sentry-tunnel",
  requireAuth(undefined, { allowPending: true }),
  async (c) => {
    const dsn = readDsn();
    if (!dsn) return c.body(null, 404);
    if (tunnelRateLimited(c.get("user").id)) return c.body(null, 429);

    const body = await c.req.text();
    if (Buffer.byteLength(body) > MAX_BYTES) return c.body(null, 413);

    // Envelope: first line = JSON header, then items.
    const nl = body.indexOf("\n");
    if (nl < 1) return c.body(null, 400);
    let header: { dsn?: string };
    try {
      header = JSON.parse(body.slice(0, nl));
    } catch {
      return c.body(null, 400);
    }
    if (header.dsn !== CLIENT_DSN) return c.body(null, 400);

    const u = new URL(dsn);
    const projectId = u.pathname.replace(/^\/|\/$/g, "");
    const forwarded = JSON.stringify({ ...header, dsn }) + body.slice(nl);
    try {
      const res = await fetch(`${u.protocol}//${u.host}/api/${projectId}/envelope/`, {
        method: "POST",
        headers: {
          "content-type": "application/x-sentry-envelope",
          "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${u.username}`,
        },
        body: forwarded,
        signal: AbortSignal.timeout(5000),
      });
      return c.body(null, res.ok ? 200 : 502);
    } catch {
      return c.body(null, 502);
    }
  },
);
