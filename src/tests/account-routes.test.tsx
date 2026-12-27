import { describe, it, expect, vi, beforeEach } from "vitest";
import { Hono } from "hono";

process.env.ORG_NAME = "Test Feuerwehr";
process.env.BETTER_AUTH_SECRET = "test-secret";
process.env.OIDC_PROVIDER = "https://idp.example.invalid";
process.env.OIDC_CLIENT_ID = "c";
process.env.OIDC_CLIENT_SECRET = "s";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.DATABASE_URL = "postgres://test";
process.env.ADMIN_PASSWORD = "test-password-123";

let user: any;
let roleRows: any[] = [];
let block: string | null = null;
const updateSet = vi.fn();
const deleteOwnAccount = vi.fn(async () => block);
const signOut = vi.fn(async () => undefined);

vi.mock("../middleware/auth.js", () => ({
  requireAuth: () => async (c: any, next: any) => {
    c.set("user", user);
    await next();
  },
}));
vi.mock("../lib/account.js", async (orig) => ({
  ...(await orig<typeof import("../lib/account.js")>()),
  deleteOwnAccount: (...a: unknown[]) => (deleteOwnAccount as any)(...a),
}));
const setEventMailsEnabled = vi.fn(async () => undefined);
let optedOut = false;
vi.mock("../lib/event-mail.js", () => ({
  isOptedOut: async () => optedOut,
  topicPrefs: async () => [],
  saveTopicPrefs: async () => {},
  setEventMailsEnabled: (...a: unknown[]) => (setEventMailsEnabled as any)(...a),
}));
let digestEnabled = "false";
vi.mock("../lib/settings.js", () => ({ getSettings: async () => ({ digestEnabled }) }));
vi.mock("../lib/flash.js", () => ({ setFlash: vi.fn() }));
vi.mock("../auth.js", () => ({
  auth: { api: { signOut: (...a: unknown[]) => (signOut as any)(...a) } },
}));
vi.mock("../db/index.js", () => {
  const c: any = { from: () => c, innerJoin: () => c, where: () => Promise.resolve(roleRows) };
  const u: any = { set: (v: unknown) => (updateSet(v), u), where: () => Promise.resolve([]) };
  return { db: { select: () => c, update: () => u } };
});

const { accountRoutes, pendingRoutes } = await import("../routes/account.js");
const app = new Hono().route("/account", accountRoutes).route("/pending", pendingRoutes);

beforeEach(() => {
  optedOut = false;
  digestEnabled = "false";
  setEventMailsEnabled.mockClear();
  user = {
    id: "u1",
    name: "Max",
    email: "max@x.de",
    emailVerified: true,
    permissions: new Set<string>(),
  };
  roleRows = [];
  block = null;
  updateSet.mockClear();
  deleteOwnAccount.mockClear();
  signOut.mockClear();
});

describe("/pending", () => {
  it("redirects active users", async () => {
    user.permissions = new Set(["x"]);
    const res = await app.request("/pending");
    expect(res.status).toBe(302);
  });
  it("shows the unverified text", async () => {
    user.emailVerified = false;
    const res = await app.request("/pending");
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("/account/delete");
  });
  it("shows pending for verified users without role", async () => {
    expect((await app.request("/pending")).status).toBe(200);
  });
});

const post = (email: string, back = "/account") =>
  app.request("/account/delete", { method: "POST", body: new URLSearchParams({ email, back }) });

describe("/account", () => {
  it("hides the danger zone for the local admin", async () => {
    const { LOCAL_ADMIN_ACCOUNT_ID } = await import("../lib/constants.js");
    user.id = LOCAL_ADMIN_ACCOUNT_ID;
    expect(await (await app.request("/account")).text()).not.toContain("Gefahrenbereich");
  });
  it("shows the danger zone otherwise", async () => {
    expect(await (await app.request("/account")).text()).toContain("Gefahrenbereich");
  });
  it("delete: wrong email is rejected, pending goes back to /pending", async () => {
    const res = await post("other@x.de", "/pending");
    expect(res.headers.get("location")).toBe("/pending");
    expect(deleteOwnAccount).not.toHaveBeenCalled();
  });
  it("renders profile and roles", async () => {
    roleRows = [{ name: "Wehrführer" }];
    const html = await (await app.request("/account")).text();
    expect(html).toContain("max@x.de");
    expect(html).toContain("Wehrführer");
  });
  it("renders a dash without roles", async () => {
    expect(await (await app.request("/account")).text()).toContain("—");
  });
  it("shows the permission matrix", async () => {
    user.permissions = new Set(["members:read"]);
    const html = await (await app.request("/account")).text();
    expect(html).toContain("1 von 47 Rechten vergeben");
    expect(html).toContain("Weitere Einzelrechte");
  });
  it("shows the full badge for all permissions", async () => {
    const { PERMISSIONS } = await import("../lib/roles.js");
    const { PermissionBadges } = await import("../components/permission-badges.js");
    expect(String(<PermissionBadges permissions={[...PERMISSIONS]} />)).toContain(
      "Unbeschränkter Vollzugriff",
    );
  });
  it("renders one dash for roles and hides the permission section without permissions", async () => {
    const html = await (await app.request("/account")).text();
    expect((html.match(/—/g) ?? []).length).toBe(1);
    expect(html).not.toContain("Vollzugriff auf");
  });
  it("shows granted and missing permissions as a matrix", async () => {
    const { PermissionMatrix } = await import("../components/permission-badges.js");
    const html = String(<PermissionMatrix permissions={["members:read", "cash:report"]} />);
    expect(html).toContain("2 von 47 Rechten vergeben");
    expect(html).toContain(">Mitglieder<"); // Zeile der Matrix, Recht nicht als Einzelzeile
    expect(html).toContain("Kassenbericht (nur Summen) ansehen");
    expect(html).toContain("Bankdaten ansehen");
  });
  it("delete: blocked redirects back to /account", async () => {
    block = "lastAdmin";
    const res = await post("max@x.de");
    expect(res.headers.get("location")).toBe("/account");
    expect(signOut).not.toHaveBeenCalled();
  });
  it("delete: signs out and goes to /login", async () => {
    const res = await post(" MAX@x.de ");
    expect(res.headers.get("location")).toBe("/login");
    expect(signOut).toHaveBeenCalled();
  });
});

describe("/account/name", () => {
  const postName = (name: string) =>
    app.request("/account/name", { method: "POST", body: new URLSearchParams({ name }) });
  it("shows the edit button for normal users only", async () => {
    expect(await (await app.request("/account")).text()).toContain("/account/name/edit");
    const { LOCAL_ADMIN_ACCOUNT_ID } = await import("../lib/constants.js");
    user.id = LOCAL_ADMIN_ACCOUNT_ID;
    expect(await (await app.request("/account")).text()).not.toContain("/account/name/edit");
  });
  it("serves read-only and edit rows", async () => {
    const hx = { headers: { "HX-Request": "true" } };
    expect(await (await app.request("/account/name", hx)).text()).toContain("/account/name/edit");
    expect(await (await app.request("/account/name/edit", hx)).text()).toContain(
      'hx-post="/account/name"',
    );
  });
  it("leitet direkte Aufrufe und boosted Navigation auf die Kontoseite um", async () => {
    for (const path of ["/account/name", "/account/name/edit"]) {
      const res = await app.request(path);
      expect(res.status).toBe(302);
      expect(res.headers.get("Location")).toBe("/account");
      expect(res.headers.get("Vary")).toContain("HX-Request");
      const boosted = await app.request(path, {
        headers: { "HX-Request": "true", "HX-Boosted": "true" },
      });
      expect(boosted.status).toBe(302);
    }
  });
  it("saves and redirects", async () => {
    const res = await postName("  Erika   Muster ");
    expect(res.headers.get("HX-Redirect")).toBe("/account");
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ name: "Erika Muster" }));
  });
  it.each(["  ", "a".repeat(101)])("rejects invalid name %#", async (n) => {
    const res = await postName(n);
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("höchstens 100");
    expect(updateSet).not.toHaveBeenCalled();
  });
  it("forbids the local admin", async () => {
    const { LOCAL_ADMIN_ACCOUNT_ID } = await import("../lib/constants.js");
    user.id = LOCAL_ADMIN_ACCOUNT_ID;
    expect((await postName("X")).status).toBe(403);
    expect(updateSet).not.toHaveBeenCalled();
  });
});

describe("event mail preference", () => {
  const postPref = (body: Record<string, string>) =>
    app.request("/account/mail-prefs", { method: "POST", body: new URLSearchParams(body) });
  const linked = () => {
    roleRows = [{ id: "p1" }];
  }; // der db-Mock liefert für jede Abfrage roleRows: erste Zeile = verknüpfte Person
  it("hides the checkbox without a linked person", async () => {
    expect(await (await app.request("/account")).text()).not.toContain('name="events"');
  });
  it("shows it checked, or unchecked when opted out", async () => {
    linked();
    expect(await (await app.request("/account")).text()).toMatch(/name="events"[^>]*checked/);
    optedOut = true;
    expect(await (await app.request("/account")).text()).not.toMatch(/name="events"[^>]*checked/);
  });
  it("saves the choice with source=account and redirects", async () => {
    linked();
    const res = await postPref({ events: "on" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/account");
    expect(setEventMailsEnabled).toHaveBeenCalledWith("p1", true, "account");
    await postPref({});
    expect(setEventMailsEnabled).toHaveBeenLastCalledWith("p1", false, "account");
  });
  it("does nothing without a linked person", async () => {
    await postPref({ events: "on" });
    expect(setEventMailsEnabled).not.toHaveBeenCalled();
  });
});

describe("digest preference", () => {
  it("hides the select while the global switch is off", async () => {
    expect(await (await app.request("/account")).text()).not.toContain("account/digest");
  });
  it("shows the segmented choice with the stored value when on", async () => {
    digestEnabled = "true";
    roleRows = [{ name: "R", f: "weekly" }];
    const html = await (await app.request("/account")).text();
    expect(html).toContain("account/digest");
    expect(html).toMatch(/name="frequency" value="weekly"[^>]*checked/);
  });
  it("saves a valid frequency and rejects others", async () => {
    digestEnabled = "true";
    const post = (frequency: string) =>
      app.request("/account/digest", { method: "POST", body: new URLSearchParams({ frequency }) });
    expect((await post("daily")).status).toBe(302);
    expect(updateSet).toHaveBeenCalledWith({ digestFrequency: "daily" });
    updateSet.mockClear();
    expect((await post("hourly")).status).toBe(422);
    expect(updateSet).not.toHaveBeenCalled();
  });
  it("refuses saving while the global switch is off", async () => {
    const res = await app.request("/account/digest", {
      method: "POST",
      body: new URLSearchParams({ frequency: "daily" }),
    });
    expect(res.status).toBe(403);
  });
});
