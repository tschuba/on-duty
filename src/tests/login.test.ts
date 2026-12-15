import { describe, it, expect, vi } from "vitest";

process.env.ORG_NAME = "Test Feuerwehr";
process.env.ADMIN_PASSWORD = "test-password-123";
process.env.BETTER_AUTH_SECRET = "test-secret";
process.env.OIDC_PROVIDER = "https://idp.example.invalid";
process.env.OIDC_CLIENT_ID = "test-client";
process.env.OIDC_CLIENT_SECRET = "test-client-secret";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.DATABASE_URL = "postgres://test";

// ── DB stub ──────────────────────────────────────────────────────────────────
// /admin/login never reaches the DB for a bad username, and Better Auth's
// drizzle adapter just needs something to hold a reference to at construction.

function chain(): any {
  const c: any = { from: vi.fn(() => c), where: vi.fn(() => c), limit: vi.fn(() => c) };
  return c;
}

vi.mock("../db/index.js", () => ({
  db: {
    select: vi.fn(() => chain()),
    insert: vi.fn(() => ({ values: vi.fn(() => Promise.resolve(undefined)) })),
    update: vi.fn(() => ({
      set: vi.fn(() => ({ where: vi.fn(() => Promise.resolve(undefined)) })),
    })),
    delete: vi.fn(() => ({ where: vi.fn(() => Promise.resolve(undefined)) })),
  },
}));

const { loginRoutes } = await import("../routes/login.js");

describe("GET /login", () => {
  it("shows ORG_NAME in the heading", async () => {
    const html = await (await loginRoutes.request("/login?error=oidc_failed")).text();
    expect(html).toMatch(/<h1[^>]*>Test Feuerwehr<\/h1>/);
    expect(html).not.toContain("OIDC");
  });
});

describe("GET /admin/login", () => {
  it("autofocuses the username field", async () => {
    const html = await (await loginRoutes.request("/admin/login")).text();
    expect(html).toMatch(/name="username"[^>]*autofocus/);
  });
});

describe("POST /admin/login", () => {
  it("keeps the username field autofocused after a failed attempt", async () => {
    const body = new URLSearchParams({ username: "not-admin", password: "wrong" });
    const res = await loginRoutes.request("/admin/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    expect(res.status).toBe(401);
    const html = await res.text();
    expect(html).toMatch(/name="username"[^>]*autofocus/);
  });
});

describe("GET /auth/oidc-start", () => {
  it("forwards the state cookie set by Better Auth to the browser", async () => {
    const { auth } = await import("../auth.js");
    const spy = vi.spyOn(auth, "handler").mockResolvedValue(
      new Response(JSON.stringify({ url: "https://idp.example.invalid/authorize?state=abc" }), {
        headers: {
          "content-type": "application/json",
          "set-cookie": "better-auth.state=xyz; Path=/; HttpOnly",
        },
      }),
    );
    const res = await loginRoutes.request("/auth/oidc-start");
    spy.mockRestore();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("idp.example.invalid");
    expect(res.headers.getSetCookie().join(";")).toContain("better-auth.state=xyz");
  });
});

describe("Better Auth sign-up", () => {
  it("is disabled for email and password", async () => {
    const { auth } = await import("../auth.js");
    const res = await auth.handler(
      new Request("http://localhost:3000/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:3000" },
        body: JSON.stringify({
          email: "x@example.invalid",
          password: "long-enough-password",
          name: "x",
        }),
      }),
    );
    expect(res.ok).toBe(false);
  });
});
