import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Hono } from "hono";
import { env } from "../env.js";
import { logger } from "../lib/logger.js";
import { HTTP_STATUS } from "../lib/constants.js";
import { handleZitadelEvent, verifySignature, type ZitadelEvent } from "../lib/zitadel-webhook.js";
import { checkEmailChange, type GuardPayload } from "../lib/zitadel-guard.js";

export const hookRoutes = new Hono();

// Read per request: the signing key is created after the app has started (see zitadel-init-hooks), so it can't be an env var.
function webhookKey(name = "webhook.secret"): string | undefined {
  const base = env.ZITADEL_WEBHOOK_SECRET_FILE;
  if (!base) return undefined;
  // Every Zitadel target has its own signing key; the guard's lives next to the webhook's.
  const file = name === "webhook.secret" ? base : join(dirname(base), name);
  try {
    return readFileSync(file, "utf8").trim() || undefined;
  } catch {
    return undefined;
  }
}

// Inactive (404) unless a signing key file is configured and present — other providers / existing installs are unaffected.
hookRoutes.post("/zitadel", async (c) => {
  const key = webhookKey();
  if (!key) return c.notFound();
  const raw = await c.req.text();
  if (!verifySignature(raw, c.req.header("zitadel-signature"), key))
    return c.json({ error: "invalid signature" }, HTTP_STATUS.UNAUTHORIZED);
  try {
    return c.json({ result: await handleZitadelEvent(JSON.parse(raw) as ZitadelEvent) });
  } catch (err) {
    logger.error({ err }, "[hooks/zitadel] failed");
    return c.json({ error: "failed" }, HTTP_STATUS.INTERNAL_SERVER_ERROR);
  }
});

// Request guard (Zitadel Actions v2, restWebhook + interruptOnError): consulted before an email change is processed.
// Fail-closed on purpose — if this route errors, Zitadel aborts the change. It is only registered for the methods that
// set an address, so an outage of on-duty never blocks logins. Rejection = 200 + forwardedStatusCode (4xx only).
hookRoutes.post("/zitadel-guard", async (c) => {
  const key = webhookKey("guard.secret");
  if (!key) return c.notFound();
  const raw = await c.req.text();
  if (!verifySignature(raw, c.req.header("zitadel-signature"), key))
    return c.json({ error: "invalid signature" }, HTTP_STATUS.UNAUTHORIZED);
  try {
    const verdict = await checkEmailChange(JSON.parse(raw) as GuardPayload);
    if (verdict.allow) return c.json({});
    return c.json({ forwardedStatusCode: 409, forwardedErrorMessage: verdict.message });
  } catch (err) {
    logger.error({ err }, "[hooks/zitadel-guard] failed");
    return c.json({ error: "failed" }, HTTP_STATUS.INTERNAL_SERVER_ERROR);
  }
});
