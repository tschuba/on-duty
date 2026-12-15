import { describe, it, expect, vi } from "vitest";
import { Hono } from "hono";

vi.mock("../db/index.js", () => ({
  db: {
    select: () => ({
      from: () => ({ where: () => ({ orderBy: async () => [{ name: "Bearbeiter" }] }) }),
    }),
  },
}));
vi.mock("../lib/applications.js", () => ({ countOpenApplications: async () => 0 }));
vi.mock("../lib/donations.js", () => ({ countOpenReceipts: async () => 0 }));
vi.mock("../lib/registration.js", () => ({ countPendingUsers: async () => 0 }));
vi.mock("../lib/inventory.js", () => ({ countOverdueInspections: async () => 0 }));
vi.mock("../lib/lending.js", () => ({
  countOpenLoanRequests: async () => 0,
  countOverdueLoans: async () => 0,
}));
let perms = new Set<string>(["members:read"]);
let memberScope: any = { read: "all", write: "all", delete: "all" };
vi.mock("../middleware/auth.js", () => ({
  requireAuth: () => async (c: any, next: any) => {
    c.set("user", {
      id: "u1",
      name: "T",
      permissions: perms,
      roleIds: new Set(["r1"]),
      memberScope,
      disabled: false,
    });
    await next();
  },
}));

const { helpRoutes, statusMatrix, rightsByArea, linkify } = await import("../routes/help.js");
const { visibleTips } = await import("../lib/help-tips.js");
const app = new Hono().route("/help", helpRoutes);

describe("Hilfe Kasse", () => {
  it("Seite und Karte nur mit Kassenrecht", async () => {
    perms = new Set(["members:read"]);
    expect(await (await app.request("/help")).text()).not.toContain("/help/cash");
    perms = new Set(["cash:report"]);
    expect(await (await app.request("/help")).text()).toContain("/help/cash");
    const html = await (await app.request("/help/cash")).text();
    for (const id of [
      "rights",
      "flow",
      "entries",
      "report",
      "settings",
      "trouble",
      "tips",
      "case-6",
    ])
      expect(html).toContain(`id="${id}"`);
    expect(visibleTips(new Set(["cash:report"]), ["cash"]).map((x) => x.id)).toEqual([
      "cash-print",
    ]);
    perms = new Set(["members:read"]);
  });
});

describe("Hilfe Inventar und Verleih", () => {
  it("Karten und Seiten mit Anker, nur mit Recht", async () => {
    perms = new Set(["members:read"]);
    expect(await (await app.request("/help")).text()).not.toContain("/help/inventory");
    perms = new Set(["inventory:read", "lending:read"]);
    const home = await (await app.request("/help")).text();
    expect(home).toContain("/help/inventory");
    expect(home).toContain("/help/lending");
    for (const [p, ids] of [
      ["inventory", ["rights", "flow", "status", "trouble", "case-6"]],
      ["lending", ["rights", "flow", "status", "public", "trouble", "case-6"]],
    ] as const) {
      const html = await (await app.request(`/help/${p}`)).text();
      for (const id of ids) expect(html).toContain(`id="${id}"`);
    }
    perms = new Set(["members:read"]);
  });
});

describe("Hilfe Spenden", () => {
  it("Karte und Seite nur mit Recht, Fälle nur für Aussteller", async () => {
    perms = new Set(["members:read"]);
    expect(await (await app.request("/help")).text()).not.toContain("/help/donations");
    perms = new Set(["donations:read"]);
    expect(await (await app.request("/help")).text()).toContain("/help/donations");
    let html = await (await app.request("/help/donations")).text();
    for (const id of ["rights", "flow", "status", "trouble", "case-1"])
      expect(html).toContain(`id="${id}"`);
    expect(html).not.toContain('id="case-2"');
    perms = new Set(["donations:read", "donations:issue-receipts"]);
    html = await (await app.request("/help/donations")).text();
    expect(html).toContain('id="case-4"');
    perms = new Set(["members:read"]);
  });
});

describe("Hilfe", () => {
  it("rendert Übersicht, Mitglieder und Tipps mit Ankern", async () => {
    expect((await app.request("/help")).status).toBe(200);
    const html = await (await app.request("/help/members")).text();
    for (const id of [
      "status",
      "matrix",
      "trouble",
      "tips",
      ...[1, 2, 3, 4, 5, 6, 7].map((n) => `case-${n}`),
    ])
      expect(html).toContain(`id="${id}"`);
    expect(html).toContain("hashchange"); // Fall klappt beim Sprung auf
    expect((await app.request("/help/tips")).status).toBe(200);
    expect(html).toContain("braucht eine laufende Funktion im aktiven Dienst"); // members.error.status.activeNoRole
  });

  it("Matrix folgt den Grenzwerten", () => {
    const m = statusMatrix({ children: 10, youth: 16, active: 60 });
    expect(m.map((r) => [r.withRole, r.without])).toEqual([
      ["children", "supporting"],
      ["youth", "supporting"],
      ["active", "supporting"],
      ["passive", "supporting"],
    ]);
    expect(m[3].from).toBe(60);
  });

  it("Karten nur mit Recht, gleiche Quelle", () => {
    const ids = (p: string[]) => visibleTips(new Set(p)).map((x) => x.id);
    expect(ids([])).not.toContain("export");
    expect(ids(["members:read"])).toContain("export");
    expect(
      visibleTips(new Set(["members:read"]), ["members"]).every((x) => x.area === "members"),
    ).toBe(true);
  });
  it("Kontextlinks der App zeigen auf vorhandene Anker", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const files = readdirSync("src/routes")
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => readFileSync(`src/routes/${f}`, "utf8"));
    const anchors = new Set(
      files.flatMap((src) => [...src.matchAll(/\/help\/members#([a-z]+)/g)].map((m) => m[1])),
    );
    expect(anchors.size).toBeGreaterThan(0);
    const html = await (await app.request("/help/members")).text();
    for (const a of anchors) expect(html).toContain(`id="${a}"`);
  });

  it("Fehlersuche zeigt alle Fälle, Mail-Tipps nur auf /help/tips", async () => {
    perms = new Set(["members:read"]);
    const html = await (await app.request("/help/members")).text();
    expect(html.match(/<details/g)?.length).toBe(8);
    expect(html).toContain("Funktionen in der Detailansicht");
    expect(html).not.toContain("Platzhalter in Mail-Vorlagen");
    expect(await (await app.request("/help/tips")).text()).toContain(
      "Platzhalter in Mail-Vorlagen",
    );
  });

  it("rightsByArea gruppiert, ignoriert Unbekanntes", () => {
    expect(rightsByArea(new Set())).toEqual([]);
    expect(rightsByArea(new Set(["members:read", "donations:read", "foo:bar"]))).toEqual([
      { area: "members", perms: ["members:read"] },
      { area: "finance", perms: ["donations:read"] },
    ]);
  });

  it("/help/rights zeigt genau die Rechte und Eingrenzung des Benutzers", async () => {
    perms = new Set(["members:read", "system:admin"]);
    memberScope = { read: new Set(["active"]), write: "all", delete: "all" };
    let html = await (await app.request("/help/rights")).text();
    expect(html).toContain("Bearbeiter");
    expect(html).toContain(">Mitglieder ansehen</span>");
    expect(html).not.toContain("Spenden einsehen");
    expect(html).toContain("Ansehen:");
    expect(html).not.toContain("Bearbeiten:"); // kein members:write
    expect(html).toContain("/admin/permissions");
    perms = new Set(["donations:read"]);
    html = await (await app.request("/help/rights")).text();
    expect(html).toContain("Spenden einsehen");
    expect(html).not.toContain(">Mitglieder ansehen</span>");
    expect(html).not.toContain("Mitglieder-Eingrenzung</h3>");
    expect(html.match(/<details/g)?.length).toBe(7);
  });
});

describe("Hilfe: Rücksprung (?from=)", () => {
  it("helpFrom lässt nur interne Pfade außerhalb der Hilfe zu", async () => {
    const { helpFrom } = await import("../routes/help.js");
    expect(helpFrom("/members?status=active")).toBe("/members?status=active");
    for (const bad of [
      "//evil.com",
      "/\\evil.com",
      "https://evil.com",
      "/help/tips",
      "",
      undefined,
    ])
      expect(helpFrom(bad)).toBeUndefined();
  });
  it("Zurück-Link und Weitergabe auf den Karten", async () => {
    const from = encodeURIComponent("/members?status=active");
    const sub = await (await app.request(`/help/tips?from=${from}`)).text();
    expect(sub).toContain('href="/members?status=active"');
    expect(sub).toContain("← Zurück");
    expect(await (await app.request(`/help?from=${from}`)).text()).toContain(
      `/help/tips?from=${from}`,
    );
    expect(await (await app.request("/help/tips?from=//evil.com")).text()).not.toContain(
      "evil.com",
    );
  });
});

it("Unterseite mit from verlinkt weiter auf die Hilfe-Übersicht", async () => {
  const from = encodeURIComponent("/members");
  expect(await (await app.request(`/help/rights?from=${from}`)).text()).toContain(
    `href="/help?from=${from}"`,
  );
  expect(await (await app.request("/help/rights")).text()).not.toContain('href="/help?from=');
});

describe("linkify", () => {
  it("macht [Wort] zum Link, ohne Ziel zu Klartext", () => {
    expect(String(linkify("Eine [Spende] hier", "/donations")[1])).toContain("/donations");
    expect(linkify("Eine [Spende] hier", null)).toEqual(["Eine ", "Spende", " hier"]);
  });
});
