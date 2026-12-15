import { Hono } from "hono";
import { logger } from "../lib/logger.js";

const MAX_BYTES = 16 * 1024;
const MAX_PER_MINUTE = 60;

// Global cap instead of a per-IP map: the endpoint is public, so a map keyed by visitor would grow unbounded.
let windowStart = 0;
let inWindow = 0;
export function cspReportRateLimited(now = Date.now()): boolean {
  if (now - windowStart >= 60_000) {
    windowStart = now;
    inWindow = 0;
  }
  return ++inWindow > MAX_PER_MINUTE;
}

type Report = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : undefined);

/** Normalises both formats: `application/csp-report` ({"csp-report": {...}}) and Reporting API (`[{type, body}]`). */
export function parseCspReports(payload: unknown): Report[] {
  const items = Array.isArray(payload) ? payload : [payload];
  return items.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const o = item as Record<string, unknown>;
    const r = (o["csp-report"] ?? o.body) as Report | undefined;
    if (!r || typeof r !== "object") return [];
    return [
      {
        directive: str(
          r["effective-directive"] ??
            r.effectiveDirective ??
            r["violated-directive"] ??
            r.violatedDirective,
        ),
        blocked: str(r["blocked-uri"] ?? r.blockedURL ?? r.blockedUri),
        document: str(r["document-uri"] ?? r.documentURL ?? r.documentUri),
        source: str(r["source-file"] ?? r.sourceFile),
        line:
          typeof (r["line-number"] ?? r.lineNumber) === "number"
            ? (r["line-number"] ?? r.lineNumber)
            : undefined,
      },
    ];
  });
}

export const cspReportRoutes = new Hono();

// Public on purpose: the browser sends reports without credentials. Only logs, never echoes input.
cspReportRoutes.post("/csp-report", async (c) => {
  if (cspReportRateLimited()) return c.body(null, 429);
  const body = await c.req.text();
  if (Buffer.byteLength(body) > MAX_BYTES) return c.body(null, 413);
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return c.body(null, 400);
  }
  for (const report of parseCspReports(payload))
    logger.warn({ csp: report }, "[csp] report-only violation");
  return c.body(null, 204);
});
