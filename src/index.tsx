import { sql } from "drizzle-orm";
import { db, pool } from "./db/index.js";
import type { Server } from "node:http";
import { installFatalHandlers, installShutdown } from "./lib/lifecycle.js";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { contextStorage } from "hono/context-storage";
import { getCookie, deleteCookie } from "hono/cookie";
import { blockAuthPaths } from "./middleware/block-auth-paths.js";
import { safeReturnTo } from "./lib/return-to.js";
import { HTTPException } from "hono/http-exception";
import { routePath } from "hono/route";
import { validateEnv } from "./env.js";
import { securityHeaders } from "./middleware/security-headers.js";
import { csrfProtection } from "./middleware/csrf.js";
import { isInvalidUuidError } from "./lib/db-errors.js";
import { initSentry, captureServerError, isAuthSessionError } from "./lib/sentry.js";
import { auth } from "./auth.js";
import { env } from "./env.js";
import { accountRoutes, pendingRoutes } from "./routes/account.js";
import { hookRoutes } from "./routes/hooks.js";
import { loginRoutes } from "./routes/login.js";
import { applyRoutes } from "./routes/apply.js";
import { lendRoutes } from "./routes/lend.js";
import { itemLinkRoutes } from "./routes/item-link.js";
import { linkRoutes } from "./routes/links.js";
import { meRoutes } from "./routes/me.js";
import { impressumRoutes } from "./routes/impressum.js";
import { datenschutzRoutes } from "./routes/datenschutz.js";
import { helpRoutes } from "./routes/help.js";
import { memberRoutes } from "./routes/members.js";
import { applicationRoutes } from "./routes/applications.js";
import { adminRoutes } from "./routes/admin.js";
import { roleRoutes } from "./routes/roles.js";
import { yearRoutes } from "./routes/anniversary-years.js";
import { trainingRoutes } from "./routes/training.js";
import { organisationRoutes } from "./routes/organisation.js";
import { anniversaryRoutes } from "./routes/anniversaries.js";
import { mailTemplateRoutes } from "./routes/mail-templates.js";
import { eventRoutes } from "./routes/events.js";
import { searchRoutes } from "./routes/search.js";
import { donationRoutes } from "./routes/donations.js";
import { cashRoutes } from "./routes/cash.js";
import { donorRoutes } from "./routes/donors.js";
import { inventoryRoutes } from "./routes/inventory.js";
import { lendingRoutes } from "./routes/lending.js";
import { loanRequestRoutes } from "./routes/loan-requests.js";
import { importRoutes } from "./routes/import.js";
import { requireAuth, type Variables } from "./middleware/auth.js";
import { cspReportRoutes } from "./routes/csp-report.js";
import { sentryTunnelRoutes } from "./routes/sentry-tunnel.js";
import { ensureUploadDir } from "./lib/receipt-files.js";
import { tilesRoutes, startTilePruning } from "./routes/tiles.js";
import { startDigestScheduler, stopDigestScheduler } from "./lib/digest-scheduler.js";
import { readDsn } from "./lib/sentry.js";
import { healthRoutes } from "./routes/health.js";
import { pwaRoutes } from "./routes/pwa.js";
import { publicApiRoutes } from "./routes/public-api.js";
import { logger } from "./lib/logger.js";
import { requestLog, type LogVariables } from "./middleware/request-log.js";
import { forbiddenPage, notFoundPage, serverErrorPage } from "./components/error-pages.js";

validateEnv();
initSentry();

const app = new Hono<{ Variables: Variables & LogVariables }>();

app.use("*", contextStorage());
app.use("*", requestLog());
app.use("*", securityHeaders);
app.use("*", csrfProtection);

app.route("/", healthRoutes);
app.route("/", pwaRoutes);
app.route("/api/public/v1", publicApiRoutes);

// Static assets (ohne Hash im Namen: immer revalidieren, sonst zeigt Chrome nach Deploys altes CSS/JS)
for (const p of ["/css/*", "/js/*"])
  app.use(p, async (c, next) => {
    await next();
    c.header("Cache-Control", "no-cache");
  });
app.use("/css/*", serveStatic({ root: "./public" }));
app.use("/fonts/*", serveStatic({ root: "./public" }));
app.use("/js/*", serveStatic({ root: "./public" }));
/* v8 ignore start -- static mounts like the ones above; index.tsx boots the server and is never imported by tests */
app.use("/favicon.svg", serveStatic({ root: "./public" }));
// Browser fragen /favicon.ico automatisch an (z. B. auf /health ohne <link rel="icon">)
app.get("/favicon.ico", (c) => c.redirect("/favicon.svg", 301));
app.use("/apple-touch-icon.png", serveStatic({ root: "./public" }));
for (const f of [
  "manifest.webmanifest",
  "offline.html",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
])
  app.use(`/${f}`, serveStatic({ root: "./public" }));
/* v8 ignore stop */

if (readDsn()) app.route("/", sentryTunnelRoutes);

// CSP report-only violations (public, browsers send them without credentials)
app.route("/", cspReportRoutes);
app.route("/tiles", tilesRoutes);

// Auth + password routes
app.route("/", loginRoutes);

// Public application forms — no auth guard, see backlog "Digitale Anträge"
app.route("/apply", applyRoutes);

app.route("/datenschutz", datenschutzRoutes);

// Impressum (§ 5 DDG) for the public pages
app.route("/impressum", impressumRoutes);

// Public loan request form — no auth guard, see backlog "Verleih-Anfrageformular"
app.route("/lend", lendRoutes);

// Kurzlink der Inventar-Etiketten (QR) — öffentlich, verzweigt nach Login
app.route("/i", itemLinkRoutes);

// Signed token links from mails (RSVP, opt-out) — public, see backlog 149
app.route("/link", linkRoutes);

// Member settings request without login — public, see backlog 151
app.route("/me", meRoutes);

// Optional provider webhooks (signature-verified, inactive unless configured)
app.route("/hooks", hookRoutes);

// Better Auth handler
app.use("/auth/*", blockAuthPaths);
app.on(["POST", "GET"], "/auth/*", async (c) => {
  const response = await auth.handler(c.req.raw);
  if (c.req.path.startsWith("/auth/callback/")) {
    // Hook rejections arrive as a redirect to better-auth's error URL carrying `error=<code>`.
    const code = new URL(
      response.headers.get("location") ?? "/",
      env.OIDC_APP_URL,
    ).searchParams.get("error");
    if (
      code === "registration_disabled" ||
      code === "email_unverified" ||
      code === "account_conflict"
    )
      return c.redirect(`/login?error=${code}`);
    if (response.status >= 400 || code) return c.redirect("/login?error=unknown_user");
  }
  return response;
});

// / → /members (handles returnTo cookie from OIDC redirect)
app.get("/", requireAuth(), (c) => {
  const returnTo = safeReturnTo(getCookie(c, "returnTo"));
  if (returnTo && returnTo !== "/") {
    deleteCookie(c, "returnTo", { path: "/" });
    return c.redirect(returnTo);
  }
  // First section the user may open, in nav order; /account is open to every active user.
  const perms = c.get("user").permissions;
  const landing: [string[], string][] = [
    [["members:read"], "/members"],
    [["donations:read", "donations:record", "donations:issue-receipts"], "/donations"],
    [["cash:report", "cash:read", "cash:manage"], "/cash"],
    [["inventory:read"], "/inventory"],
    [["org:read", "org:write", "org:tax-data:read", "org:tax-data:write"], "/organisation"],
    [["training:read"], "/members?view=training"],
    [["applications:read"], "/members?status=requested"],
    [["system:admin"], "/admin"],
    [["import:run"], "/import"],
    [["member-roles:read", "member-role-types:read"], "/members?view=roles"],
    [["anniversary-years:read"], "/anniversaries"],
  ];
  return c.redirect(
    landing.find(([ps]) => ps.some((p) => perms.has(p as never)))?.[1] ?? "/account",
  );
});

// Self-registration: waiting screen + account deletion
app.route("/pending", pendingRoutes);
app.route("/account", accountRoutes);
app.route("/help", helpRoutes);

// Member routes
app.route("/", trainingRoutes);
app.route("/members", memberRoutes);

// Application review routes
app.route("/applications", applicationRoutes);

// Anniversary routes
app.route("/anniversaries", anniversaryRoutes);
app.route("/events", eventRoutes);
app.route("/search", searchRoutes);
app.route("/mail/templates", mailTemplateRoutes);

// Donation routes
app.route("/donations", donationRoutes);
app.route("/donors", donorRoutes);
app.route("/cash", cashRoutes);

// Inventory routes — lending mounted first: more specific prefix before /inventory's own :id routes.
app.route("/inventory/lending", lendingRoutes);
app.route("/inventory/requests", loanRequestRoutes);
app.route("/inventory", inventoryRoutes);

// Admin routes
app.route("/admin", adminRoutes);
// Role and role-type configuration (own permissions, linked from the members tabs)
app.route("/", roleRoutes);
app.route("/anniversary-years", yearRoutes);
app.route("/organisation", organisationRoutes);
app.route("/import", importRoutes);

// 404
app.notFound((c) => notFoundPage(c, c.get("user")));

// 500
app.onError(async (err, c) => {
  if (err instanceof HTTPException && err.status === 403) {
    return forbiddenPage(c, c.get("user"));
  }
  // Malformed UUID in a path segment: not a server error, the record cannot exist.
  if (isInvalidUuidError(err)) return notFoundPage(c, c.get("user"));
  c.get("log").error({ err }, "unhandled error");
  const user = c.get("user");
  if (!(err instanceof HTTPException && err.status < 500)) {
    const dbDown =
      isAuthSessionError(err) &&
      (await db.execute(sql`select 1`).then(
        () => false,
        () => true,
      ));
    captureServerError(err, {
      dbDown,
      requestId: c.get("requestId"),
      userId: user?.id,
      route: routePath(c, -1),
    });
  }
  return serverErrorPage(c, user, c.get("requestId"));
});

startTilePruning();
startDigestScheduler();
ensureUploadDir().catch((e) =>
  logger.error({ err: e instanceof Error ? e.message : "unknown" }, "UPLOAD_PATH not writable"),
);
const port = Number(process.env.PORT) || 3000;
const server = serve({ fetch: app.fetch, port }, () => {
  logger.info({ org: env.ORG_NAME, port }, `listening on http://localhost:${port}`);
});
installFatalHandlers();
installShutdown({
  server: server as Server,
  closePool: () => pool.end(),
  stopTimers: stopDigestScheduler,
  otel: (globalThis as { __onDutyOtel?: { shutdown(): Promise<void> } }).__onDutyOtel,
});
