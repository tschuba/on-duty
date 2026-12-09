import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { securityHeaders } from "../middleware/security-headers.js";

describe("securityHeaders", () => {
  const app = new Hono();
  app.use("*", securityHeaders);
  app.get("/", (c) => c.text("ok"));

  it("setzt Basis-Header, CSP nur als Report-Only, kein HSTS", async () => {
    const res = await app.request("/");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(res.headers.get("content-security-policy")).toBeNull();
    expect(res.headers.get("content-security-policy-report-only")).toContain("default-src 'self'");
    expect(res.headers.get("strict-transport-security")).toBeNull();
  });
});
