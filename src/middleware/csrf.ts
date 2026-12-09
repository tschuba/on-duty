import { csrf } from "hono/csrf";
import type { MiddlewareHandler } from "hono";
import { env } from "../env.js";

/** Erlaubter Origin: einzig die öffentliche App-URL (wie Better Auth `trustedOrigins`). */
export const appOrigin = () => new URL(env.OIDC_APP_URL).origin;

const check = csrf({ origin: (origin) => origin === appOrigin() });

// Server-zu-Server-Endpunkte mit eigener Authentisierung (Signatur bzw. API-Key), kein Browser-Kontext.
const EXEMPT = [/^\/hooks(\/|$)/, /^\/api\/public\/v1(\/|$)/];

/**
 * CSRF-Schutz für alle Formular-POSTs (urlencoded, multipart, text/plain):
 * erlaubt bei `Sec-Fetch-Site: same-origin` oder passendem `Origin`, sonst 403.
 * JSON-Requests (Better Auth, Webhooks) prüft Hono bewusst nicht.
 */
export const csrfProtection: MiddlewareHandler = (c, next) =>
  EXEMPT.some((re) => re.test(c.req.path)) ? next() : check(c, next);
