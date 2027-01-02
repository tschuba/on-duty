import { beforeEach, describe, expect, it, vi } from "vitest";

process.env.ORG_NAME = "Feuerwehr Test";
process.env.OIDC_APP_URL = "https://portal.test";

let user: { id: string; permissions: Set<string>; memberScope?: { read: "all" | Set<string> } };
vi.mock("../middleware/auth.js", () => ({
  requireAuth: () => async (c: any, next: any) => {
    c.set("user", user);
    await next();
  },
}));
vi.mock("../db/index.js", () => ({ db: {} }));
vi.mock("../lib/registration.js", async (orig) => ({
  ...(await orig<typeof import("../lib/registration.js")>()),
  countPendingUsers: async () => 0,
}));

let rows: unknown[] = [];
vi.mock("../lib/mail-failures.js", async (orig) => ({
  ...(await orig<typeof import("../lib/mail-failures.js")>()),
  loadFailedMails: async () => rows,
}));

const { mailLogRoutes } = await import("../routes/mail-logs.js");

const failed = [
  {
    at: new Date("2027-01-02T10:00:00Z"),
    template: "event-created",
    eventId: "ev1",
    eventTitle: "Übung",
    firstName: "Anna",
    lastName: "Bauer",
  },
  {
    at: new Date("2027-01-01T10:00:00Z"),
    template: "rundmail",
    eventId: null,
    eventTitle: null,
    firstName: "Karl",
    lastName: "Meier",
  },
];

beforeEach(() => {
  rows = failed;
  user = {
    id: "u1",
    permissions: new Set(["mail:send", "members:read"]),
    memberScope: { read: "all" },
  };
});

describe("GET /mail/logs", () => {
  it.each(["system:admin", "mail:send", "mail:templates"])("is readable with %s", async (p) => {
    user = { id: "u1", permissions: new Set([p]) };
    expect((await mailLogRoutes.request("/")).status).toBe(200);
  });

  it("is forbidden without a mail right", async () => {
    user = { id: "u1", permissions: new Set(["members:read", "events:manage"]) };
    expect((await mailLogRoutes.request("/")).status).toBe(403);
  });

  it("shows names and links event mails to the event log with members:read (all statuses)", async () => {
    const html = await (await mailLogRoutes.request("/")).text();
    expect(html).toContain("Bauer, Anna");
    expect(html).toContain("Meier, Karl");
    expect(html).toContain("/events/ev1/mail-log");
    expect(html).toContain("rundmail");
  });

  it("hides names without members:read", async () => {
    user = { id: "u1", permissions: new Set(["mail:send"]) };
    const html = await (await mailLogRoutes.request("/")).text();
    expect(html).not.toContain("Bauer");
    expect(html).not.toContain("Meier");
    expect(html).toContain("Name nicht sichtbar");
    expect(html).toContain("rundmail"); // template stays visible
  });

  it("hides names when the member scope is restricted (recipients may be non-members)", async () => {
    user = {
      id: "u1",
      permissions: new Set(["mail:send", "members:read"]),
      memberScope: { read: new Set(["active"]) },
    };
    expect(await (await mailLogRoutes.request("/")).text()).not.toContain("Bauer");
  });

  it("shows an empty state", async () => {
    rows = [];
    expect(await (await mailLogRoutes.request("/")).text()).toContain(
      "Keine fehlgeschlagenen Mails.",
    );
  });
});
