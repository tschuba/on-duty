import { createMiddleware } from "hono/factory";

// Password endpoints stay internal: /admin/login calls auth.handler directly and carries the failed-attempt limit.
const BLOCKED_AUTH_PATHS = new Set(["/auth/sign-in/email", "/auth/sign-up/email"]);

export const blockAuthPaths = createMiddleware(async (c, next) => {
  if (BLOCKED_AUTH_PATHS.has(c.req.path)) return c.notFound();
  await next();
});
