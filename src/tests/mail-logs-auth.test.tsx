import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.ORG_NAME = "Feuerwehr Test";
process.env.OIDC_APP_URL = "https://portal.test";

// Real requireAuth middleware: only the session and the permission lookup are faked.
const getSession = vi.fn();
let permissionRows: { roleId: string; permission: string | null }[] = [];
const selectWhere = vi.fn(() => Promise.resolve(permissionRows));
const selectFrom = vi.fn(() => ({
  leftJoin: () => ({ where: selectWhere }),
  where: () => Promise.resolve([]), // member scopes
}));
vi.mock("../auth.js", () => ({ auth: { api: { getSession } } }));
vi.mock("../db/index.js", () => ({ db: { select: () => ({ from: selectFrom }) } }));
vi.mock("../lib/registration.js", async (orig) => ({
  ...(await orig<typeof import("../lib/registration.js")>()),
  countPendingUsers: async () => 0,
}));
vi.mock("../lib/mail-failures.js", async (orig) => ({
  ...(await orig<typeof import("../lib/mail-failures.js")>()),
  loadFailedMails: async () => [],
}));

const { mailLogRoutes } = await import("../routes/mail-logs.js");

const loginWith = (...permissions: string[]) => {
  getSession.mockResolvedValue({ user: { id: "u1", disabled: false, emailVerified: true } });
  permissionRows = permissions.map((permission) => ({ roleId: "r1", permission }));
};

beforeEach(() => {
  vi.clearAllMocks();
  permissionRows = [];
});

describe("GET /mail/logs through requireAuth", () => {
  it("redirects to /login without a session", async () => {
    getSession.mockResolvedValue(null);
    const res = await mailLogRoutes.request("/");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  it("answers 403 for a user with a role but no mail right", async () => {
    loginWith("members:read", "events:manage");
    expect((await mailLogRoutes.request("/")).status).toBe(403);
  });

  it("redirects users without any role to /pending", async () => {
    loginWith();
    const res = await mailLogRoutes.request("/");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/pending");
  });

  it.each(["system:admin", "mail:send", "mail:templates"])("lets %s through", async (p) => {
    loginWith(p);
    expect((await mailLogRoutes.request("/")).status).toBe(200);
  });
});
