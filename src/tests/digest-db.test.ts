import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { inArray, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// Integration: läuft nur mit TEST_DATABASE_URL (leere Wegwerf-DB, wird migriert), sonst übersprungen.
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";

describe.skipIf(!url)("buildDigest (real DB)", () => {
  let db: typeof import("../db/index.js").db, pool: typeof import("../db/index.js").pool;
  let s: typeof import("../db/schema/index.js");
  let d: typeof import("../lib/digest.js");
  const dayMs = 86400_000;
  const at = (n: number) => new Date(Date.now() + n * dayMs);
  const ymd = (n: number) => at(n).toISOString().slice(0, 10);
  const now = new Date();
  let admin: string, plain: string, personId: string, memberId: string;

  // DB test files share one database. afterAll removes what this file created (in reverse order),
  // otherwise other files (e.g. cash-db) would count our open cash entries.
  const undo: Array<() => Promise<unknown>> = [];

  const sec = (digest: Awaited<ReturnType<typeof d.buildDigest>>, key: string) =>
    digest.sections.find((x) => x.key === key);

  async function person(first: string, userId?: string) {
    const [p] = await db
      .insert(s.persons)
      .values({ lastName: "L", firstName: first, userId })
      .returning();
    undo.push(() => db.delete(s.persons).where(eq(s.persons.id, p.id)));
    return p.id;
  }

  beforeAll(async () => {
    ({ db, pool } = await import("../db/index.js"));
    s = await import("../db/schema/index.js");
    d = await import("../lib/digest.js");
    await migrate(db, { migrationsFolder: "./drizzle" });

    const mk = (id: string, extra: object = {}) =>
      db
        .insert(s.users)
        .values({ id, name: id, email: `${id}@x.de`, createdAt: now, updatedAt: now, ...extra });
    admin = "dg-admin";
    plain = "dg-plain";
    await mk(admin);
    await mk(plain);
    undo.push(() => db.delete(s.users).where(inArray(s.users.id, [admin, plain])));
    const [role] = await db.insert(s.appRoles).values({ name: "dg-all" }).returning();
    undo.push(() => db.delete(s.appRoles).where(eq(s.appRoles.id, role.id)));
    const perms = [
      "applications:read",
      "donations:issue-receipts",
      "cash:manage",
      "inventory:read",
      "lending:read",
      "lending:manage",
      "system:admin",
      "org:read",
      "org:tax-data:read",
    ] as const;
    await db
      .insert(s.appRolePermissions)
      .values(perms.map((p) => ({ roleId: role.id, permission: p })));
    await db.insert(s.userAppRoles).values({ userId: admin, roleId: role.id });

    // Admin ist aktives Mitglied mit einem offenen Termin.
    personId = await person("admin", admin);
    const [m] = await db
      .insert(s.members)
      .values({ personId, entryDate: "2000-01-01" })
      .returning();
    memberId = m.id;
    undo.push(() => db.delete(s.members).where(eq(s.members.id, m.id)));
  });
  afterAll(async () => {
    for (const fn of undo.reverse()) await fn().catch(() => undefined);
    await pool.end();
  });

  it("is empty for a user without rights or member", async () => {
    const dg = await d.buildDigest({ id: plain });
    expect(dg.sections).toEqual([]);
    expect(dg.total).toBe(0);
    expect(dg.hasNew).toBe(false);
  });

  it("reports every section with counts, items and fresh markers", async () => {
    const before = await d.buildDigest({ id: admin });
    const base = (k: string) => sec(before, k)?.count ?? 0;

    const [ev] = await db
      .insert(s.events)
      .values({
        title: "Übung",
        startsAt: at(5),
        endsAt: at(6),
        rsvpEnabled: true,
        visibility: "loggedIn",
      })
      .returning();
    undo.push(() => db.delete(s.events).where(eq(s.events.id, ev.id)));

    const applicant = await person("applicant");
    await db.insert(s.applications).values({ personId: applicant, type: "membership" });
    undo.push(() => db.delete(s.applications).where(eq(s.applications.personId, applicant)));

    const donor = await person("donor");
    const [dn] = await db.insert(s.donors).values({ personId: donor }).returning();
    undo.push(() => db.delete(s.donors).where(eq(s.donors.id, dn.id)));
    await db.insert(s.donations).values({ donorId: dn.id, amount: "10.00", date: ymd(0) });
    undo.push(() => db.delete(s.donations).where(eq(s.donations.donorId, dn.id)));

    const [ce] = await db
      .insert(s.cashEntries)
      .values({ bookingDate: ymd(0), status: "open" })
      .returning();
    undo.push(() => db.delete(s.cashEntries).where(eq(s.cashEntries.id, ce.id)));

    const [item] = await db.insert(s.inventoryItems).values({ name: "Pumpe" }).returning();
    undo.push(() => db.delete(s.inventoryItems).where(eq(s.inventoryItems.id, item.id)));
    await db
      .insert(s.inventoryInspections)
      .values({ inventoryItemId: item.id, name: "Dichtheit", dueDate: ymd(-1) });

    const [lend] = await db
      .insert(s.lendingItems)
      .values({ inventoryItemId: item.id, individualTracking: false })
      .returning();
    undo.push(() => db.delete(s.lendingItems).where(eq(s.lendingItems.id, lend.id)));
    undo.push(() => db.delete(s.lendingLoans).where(eq(s.lendingLoans.lendingItemId, lend.id)));
    undo.push(() => db.delete(s.loanRequests).where(eq(s.loanRequests.lendingItemId, lend.id)));
    undo.push(() =>
      db.delete(s.inventoryInspections).where(eq(s.inventoryInspections.inventoryItemId, item.id)),
    );
    await db.insert(s.lendingLoans).values({
      lendingItemId: lend.id,
      borrowerPersonId: applicant,
      plannedFrom: ymd(-5),
      plannedTo: ymd(-1),
    }); // nie abgeholt: Abholung nicht erfasst
    await db.insert(s.lendingLoans).values({
      lendingItemId: lend.id,
      borrowerPersonId: applicant,
      plannedFrom: ymd(-5),
      plannedTo: ymd(-1),
      pickedUpAt: ymd(-5),
    }); // abgeholt, Frist vorbei: nicht zurückgegeben
    await db.insert(s.loanRequests).values({
      lendingItemId: lend.id,
      personId: applicant,
      plannedFrom: ymd(1),
      plannedTo: ymd(2),
      statusToken: "dg-token",
    });

    await db.insert(s.users).values({
      id: "dg-pending",
      name: "p",
      email: "dg-pending@x.de",
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    });
    undo.push(() => db.delete(s.users).where(eq(s.users.id, "dg-pending")));

    const after = await d.buildDigest({ id: admin }, { newSince: at(-2) });
    for (const k of [
      "events",
      "applications",
      "receipts",
      "cash",
      "inspections",
      "lending",
      "users",
    ])
      expect(sec(after, k), k).toBeDefined();

    expect(sec(after, "events")!.count).toBe(base("events") + 1);
    expect(sec(after, "events")!.items.some((i) => i.includes("Übung"))).toBe(true);
    expect(sec(after, "applications")!.count).toBe(base("applications") + 1);
    expect(sec(after, "receipts")!.count).toBe(base("receipts") + 1);
    expect(sec(after, "receipts")!.items).toEqual([]);
    expect(sec(after, "receipts")!.more).toBe(0);
    expect(sec(after, "cash")!.count).toBeGreaterThanOrEqual(base("cash") + 2); // Eintrag + ungebuchte Spende
    expect(sec(after, "inspections")!.items.some((i) => i.includes("Pumpe"))).toBe(true);
    expect(sec(after, "lending")!.count).toBe(base("lending") + 3);
    const lendingItems = sec(after, "lending")!.items;
    expect(
      lendingItems.some((i) => i.includes("Pumpe") && i.includes("nicht zurückgegeben seit")),
    ).toBe(true);
    expect(
      lendingItems.some((i) => i.includes("Pumpe") && i.includes("Abholung nicht erfasst")),
    ).toBe(true);
    const lendingParts = sec(after, "lending")!.parts.join(" | ");
    expect(lendingParts).toContain("nicht zurückgegeben");
    expect(lendingParts).toContain("Abholung nicht erfasst");
    expect(sec(after, "users")!.count).toBe(base("users") + 1);
    expect(sec(after, "events")!.fresh).toBeGreaterThanOrEqual(1);
    expect(sec(after, "receipts")!.fresh).toBeGreaterThanOrEqual(1);
    expect(sec(after, "cash")!.fresh).toBeGreaterThanOrEqual(2);
    expect(sec(after, "lending")!.fresh).toBeGreaterThanOrEqual(2);
    expect(sec(after, "users")!.fresh).toBeGreaterThanOrEqual(1);
    expect(sec(after, "inspections")!.fresh).toBeGreaterThanOrEqual(0);
    expect(after.hasNew).toBe(true);
    expect(after.total).toBe(after.sections.reduce((a, x) => a + x.count, 0));
    expect(typeof after.orgIncomplete).toBe("boolean");
    expect(memberId).toBeTruthy();

    // Ohne newSince nie "neu"; mit Zeitpunkt in der Zukunft ebenso.
    const none = await d.buildDigest({ id: admin });
    expect(none.hasNew).toBe(false);
    const future = await d.buildDigest({ id: admin }, { newSince: at(30) });
    expect(future.hasNew).toBe(false);
  });

  it("caps items at DIGEST_MAX_ITEMS and reports the rest as more", async () => {
    for (let i = 0; i < d.DIGEST_MAX_ITEMS + 2; i++) {
      const [x] = await db
        .insert(s.events)
        .values({
          title: `Extra ${i}`,
          startsAt: at(10 + i),
          endsAt: at(11 + i),
          rsvpEnabled: true,
          visibility: "loggedIn",
        })
        .returning();
      undo.push(() => db.delete(s.events).where(eq(s.events.id, x.id)));
    }
    const ev = sec(await d.buildDigest({ id: admin }), "events")!;
    expect(ev.items).toHaveLength(d.DIGEST_MAX_ITEMS);
    expect(ev.more).toBe(ev.count - d.DIGEST_MAX_ITEMS);
  });

  it("shows the lending section to a user with only lending:manage", async () => {
    const mgr = "dg-mgr";
    await db
      .insert(s.users)
      .values({ id: mgr, name: mgr, email: `${mgr}@x.de`, createdAt: now, updatedAt: now });
    undo.push(() => db.delete(s.users).where(eq(s.users.id, mgr)));
    const [role] = await db.insert(s.appRoles).values({ name: "dg-mgr" }).returning();
    undo.push(() => db.delete(s.appRoles).where(eq(s.appRoles.id, role.id)));
    await db.insert(s.appRolePermissions).values({ roleId: role.id, permission: "lending:manage" });
    await db.insert(s.userAppRoles).values({ userId: mgr, roleId: role.id });
    const lending = sec(await d.buildDigest({ id: mgr }), "lending");
    expect(lending).toBeDefined();
    expect(lending!.count).toBeGreaterThan(0);
  });

  it("reports failed mails (count only, no names) to users with a mail right", async () => {
    const mailer = "dg-mailer";
    await db
      .insert(s.users)
      .values({
        id: mailer,
        name: mailer,
        email: `${mailer}@x.de`,
        createdAt: now,
        updatedAt: now,
      });
    undo.push(() => db.delete(s.users).where(eq(s.users.id, mailer)));
    const [role] = await db.insert(s.appRoles).values({ name: "dg-mailer" }).returning();
    undo.push(() => db.delete(s.appRoles).where(eq(s.appRoles.id, role.id)));
    await db.insert(s.appRolePermissions).values({ roleId: role.id, permission: "mail:send" });
    await db.insert(s.userAppRoles).values({ userId: mailer, roleId: role.id });

    const before = sec(await d.buildDigest({ id: mailer }), "mail")?.count ?? 0;
    const recipient = await person("mail-target");
    await db.insert(s.mailLog).values({ personId: recipient, template: "x", status: "failed" });
    await db.insert(s.mailLog).values({ personId: recipient, template: "x", status: "sent" });
    const old = new Date(Date.now() - 30 * dayMs);
    await db
      .insert(s.mailLog)
      .values({ personId: recipient, template: "x", status: "failed", sentAt: old }); // outside the 7 days
    const digest = await d.buildDigest({ id: mailer }, { newSince: at(-1) });
    const mail = sec(digest, "mail")!;
    expect(mail.count).toBe(before + 1);
    expect(mail.href).toBe("/mail/logs");
    expect(mail.items).toEqual([]);
    expect(mail.fresh).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(digest)).not.toContain("mail-target");
    // Without any mail right the section is missing.
    expect(sec(await d.buildDigest({ id: plain }), "mail")).toBeUndefined();
  });

  it("loadPermissions returns the role permissions", async () => {
    expect((await d.loadPermissions(admin)).has("system:admin")).toBe(true);
    expect((await d.loadPermissions(plain)).size).toBe(0);
  });
});
