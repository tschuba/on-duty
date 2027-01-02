import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// Integration: läuft nur mit TEST_DATABASE_URL (leere Wegwerf-DB, wird migriert), sonst übersprungen.
// Deckt die DB-Loader der Startseite (src/lib/home.ts) ab; die DB wird mit anderen DB-Tests geteilt,
// deshalb eigene Präfixe („hm-“) und Vergleiche mit >=.
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";

describe.skipIf(!url)("Startseite (real DB)", () => {
  let db: typeof import("../db/index.js").db, pool: typeof import("../db/index.js").pool;
  let s: typeof import("../db/schema/index.js");
  let h: typeof import("../lib/home.js");
  const dayMs = 86_400_000;
  const at = (n: number) => new Date(Date.now() + n * dayMs);
  const ymd = (n: number) => at(n).toISOString().slice(0, 10);
  const now = new Date();
  // Datum vor n Jahren und d Tagen in der Zukunft (für Jubiläen).
  const yearsAgoPlus = (years: number, days: number) => {
    const d = at(days);
    d.setUTCFullYear(d.getUTCFullYear() - years);
    return d.toISOString().slice(0, 10);
  };

  const ALL = [
    "applications:read",
    "donations:issue-receipts",
    "donations:read",
    "cash:manage",
    "inventory:read",
    "lending:read",
    "lending:manage",
    "members:read",
    "training:read",
    "system:admin",
    "org:write",
    "org:tax-data:read",
  ];
  const user = (id: string, perms: string[], scope: unknown = "all") =>
    ({
      id,
      name: id,
      permissions: new Set(perms),
      roleIds: new Set(),
      memberScope: { read: scope, write: scope, delete: scope },
    }) as never;

  let person: (first: string, userId?: string) => Promise<string>;
  let mkUser: (id: string, extra?: object) => Promise<unknown>;
  let adminPerson: string;
  let adminMember: string;

  beforeAll(async () => {
    ({ db, pool } = await import("../db/index.js"));
    s = await import("../db/schema/index.js");
    h = await import("../lib/home.js");
    await migrate(db, { migrationsFolder: "./drizzle" });

    person = async (first, userId) => {
      const [p] = await db
        .insert(s.persons)
        .values({ lastName: "hm", firstName: first, userId })
        .returning();
      return p.id;
    };
    mkUser = (id, extra = {}) =>
      db
        .insert(s.users)
        .values({ id, name: id, email: `${id}@x.de`, createdAt: now, updatedAt: now, ...extra });

    await mkUser("hm-admin");
    await mkUser("hm-plain");

    // Aktives Mitglied: laufende Rolle mit aktivem Status.
    const [type] = await db
      .insert(s.memberRoleTypes)
      .values({ name: "hm-type", sortOrder: 1, allowsActiveStatus: true })
      .returning();
    const [role] = await db
      .insert(s.memberRoles)
      .values({ title: "hm-role", typeId: type.id, sortOrder: 1, grantsActiveStatus: true })
      .returning();
    const activate = (memberId: string) =>
      db
        .insert(s.memberRoleAssignments)
        .values({ memberId, memberRoleId: role.id, from: "2000-01-01" });

    adminPerson = await person("admin", "hm-admin");
    const [m] = await db
      .insert(s.members)
      .values({ personId: adminPerson, entryDate: "2000-01-01" })
      .returning();
    adminMember = m.id;
    await activate(adminMember);

    // Jubiläen: zehn Jahre, in den nächsten Tagen.
    await db
      .insert(s.anniversaryYears)
      .values([
        { kind: "service", year: 10, title: "hm-Ehrung" },
        { kind: "membership", year: 10, title: null },
      ])
      .onConflictDoNothing();
    const both = await db
      .insert(s.members)
      .values({
        personId: await person("both"),
        entryDate: yearsAgoPlus(10, 5),
        firstEntryDate: yearsAgoPlus(10, 5),
      })
      .returning();
    await activate(both[0].id);
    const svc = await db
      .insert(s.members)
      .values({
        personId: await person("svc"),
        entryDate: yearsAgoPlus(1, 0),
        firstEntryDate: yearsAgoPlus(10, 3),
      })
      .returning();
    await activate(svc[0].id);
    // Ohne Rolle: „Unterstützend“, nur Mitgliedschaftsjubiläum.
    await db
      .insert(s.members)
      .values({ personId: await person("sup"), entryDate: yearsAgoPlus(10, 7) });
  });
  afterAll(async () => {
    await pool.end();
  });

  it("Termine: Antwortstatus je Mitglied, abgesagte und fremde Termine fehlen", async () => {
    const mk = (title: string, minutes: number, extra: object = {}) =>
      db
        .insert(s.events)
        .values({
          title,
          startsAt: new Date(Date.now() + minutes * 60_000),
          endsAt: new Date(Date.now() + (minutes + 30) * 60_000),
          rsvpEnabled: true,
          visibility: "loggedIn",
          ...extra,
        })
        .returning();
    const [open] = await mk("hm-offen", 1);
    const [yes] = await mk("hm-zugesagt", 2);
    const [pub] = await mk("hm-öffentlich", 3, { rsvpEnabled: false, visibility: "public" });
    await mk("hm-abgesagt", 4, { cancelledAt: new Date() });
    await mk("hm-intern", 5, { visibility: "members" });
    await db.insert(s.eventRsvps).values({ eventId: yes.id, memberId: adminMember, status: "yes" });

    const mine = await h.loadUpcomingEvents(user("hm-admin", []));
    expect(h.SOON_EVENT_LIMIT).toBe(5);
    const by = (list: typeof mine, title: string) => list.find((e) => e.title === title);
    expect(by(mine, "hm-offen")).toMatchObject({ id: open.id, rsvp: "open", isPublic: false });
    expect(by(mine, "hm-zugesagt")?.rsvp).toBe("yes");
    expect(by(mine, "hm-öffentlich")).toMatchObject({ id: pub.id, rsvp: null, isPublic: true });
    expect(by(mine, "hm-abgesagt")).toBeUndefined();
    // Nicht eingeladen: Termin nur für Mitglieder bleibt verborgen.
    expect(by(mine, "hm-intern")).toBeUndefined();

    // Ohne Mitglied: nie „Antwort offen“.
    const plain = await h.loadUpcomingEvents(user("hm-plain", []));
    expect(by(plain, "hm-offen")?.rsvp).toBeNull();
    // Mit events:manage sieht man auch interne Termine.
    const manager = await h.loadUpcomingEvents(user("hm-plain", ["events:manage"]));
    expect(by(manager, "hm-intern")).toBeDefined();
  });

  it("Eigene Aufgaben: Leihen, Anfragen, Ausbildungen, Termine, nach Dringlichkeit", async () => {
    const [item] = await db.insert(s.inventoryItems).values({ name: "hm-Pumpe" }).returning();
    const [lend] = await db
      .insert(s.lendingItems)
      .values({ inventoryItemId: item.id, individualTracking: false })
      .returning();
    const loan = (extra: object) =>
      db.insert(s.lendingLoans).values({
        lendingItemId: lend.id,
        borrowerPersonId: adminPerson,
        plannedFrom: ymd(-9),
        plannedTo: ymd(-1),
        ...extra,
      });
    await loan({ pickedUpAt: ymd(-9) }); // abgeholt, Frist vorbei
    await loan({ plannedTo: ymd(0), pickedUpAt: ymd(-9) }); // heute fällig
    await loan({}); // nie abgeholt
    const req = (status: "open" | "approved" | "rejected", token: string, reviewedAt?: Date) =>
      db.insert(s.loanRequests).values({
        lendingItemId: lend.id,
        personId: adminPerson,
        plannedFrom: ymd(1),
        plannedTo: ymd(2),
        statusToken: token,
        status,
        reviewedAt,
      });
    await req("open", "hm-t1");
    await req("approved", "hm-t2", new Date());
    await req("rejected", "hm-t3", at(-30)); // zu alt: nicht mehr angezeigt

    const mkTraining = async (title: string, completed: string, expires: string) => {
      const [tr] = await db.insert(s.trainings).values({ title }).returning();
      await db.insert(s.trainingRecords).values({
        memberId: adminMember,
        trainingId: tr.id,
        completedAt: completed,
        expiresAt: expires,
      });
    };
    await mkTraining("hm-abgelaufen", ymd(-400), ymd(-10));
    await mkTraining("hm-bald", ymd(-300), ymd(10));
    await mkTraining("hm-gueltig", ymd(-30), ymd(900));

    const withManage = await h.loadOwnTasks(user("hm-admin", ["lending:manage", "training:read"]));
    const titles = withManage.map((i) => i.title);
    expect(titles.some((x) => x.includes("hm-Pumpe") && x.includes("zurückgeben"))).toBe(true);
    expect(titles.filter((x) => x.includes("hm-Pumpe") && x.includes("zurückgeben"))).toHaveLength(
      2,
    );
    expect(titles.some((x) => x.includes("hm-Pumpe") && x.includes("nicht erfasst"))).toBe(true);
    expect(titles.some((x) => x.includes("hm-abgelaufen"))).toBe(true);
    expect(titles.some((x) => x.includes("hm-bald"))).toBe(true);
    expect(titles.some((x) => x.includes("hm-gueltig"))).toBe(false);
    expect(titles.some((x) => x.includes("hm-offen"))).toBe(true); // Antwort zum Termin steht aus
    // Genau ein offener Termin: Zeile mit Antwort-Buttons (rsvpEventId), keine Sammelzeile.
    expect(withManage.find((i) => i.title.includes("hm-offen"))?.rsvpEventId).toBeTruthy();
    expect(withManage.some((i) => i.title.includes("Termine warten"))).toBe(false);
    expect(titles.some((x) => x.includes("hm-zugesagt"))).toBe(false);
    // Anfragen: offene und frisch entschiedene, nicht die alte.
    expect(withManage.filter((i) => i.href?.startsWith("/lend/status/"))).toHaveLength(2);
    expect(withManage.some((i) => i.href === "/lend/status/hm-t3")).toBe(false);
    // Rot (überfällig) steht vor Gelb, Auskünfte am Ende.
    const tones = withManage.map((i) => i.tone);
    expect(tones.indexOf("err")).toBeLessThan(tones.indexOf("warn"));
    expect(tones[tones.length - 1]).toBe("info");
    expect(withManage.find((i) => i.href === "/lend/status/hm-t2")?.detail).toBeTruthy();

    // Ohne lending:manage keine Datenpflege-Zeile, ohne lending:read kein Link zur Leihe.
    const without = await h.loadOwnTasks(user("hm-admin", []));
    expect(without.some((i) => i.title.includes("nicht erfasst"))).toBe(false);
    expect(without.find((i) => i.title.includes("zurückgeben"))?.href).toBeUndefined();
    expect(without.find((i) => i.title.includes("hm-abgelaufen"))?.href).toBeUndefined();

    // Login ohne Person: nichts.
    expect(await h.loadOwnTasks(user("hm-plain", ["lending:manage"]))).toEqual([]);
  });

  it("Vereinsaufgaben: Kacheln nach Recht, mit Zählern", async () => {
    const applicant = await person("applicant");
    await db.insert(s.applications).values({ personId: applicant, type: "membership" });
    const [dn] = await db
      .insert(s.donors)
      .values({ personId: await person("donor") })
      .returning();
    await db.insert(s.donations).values({ donorId: dn.id, amount: "10.00", date: ymd(0) });
    await db.insert(s.cashEntries).values({ bookingDate: ymd(0), status: "open" });
    const [item] = await db.insert(s.inventoryItems).values({ name: "hm-Leiter" }).returning();
    await db
      .insert(s.inventoryInspections)
      .values({ inventoryItemId: item.id, name: "Sicht", dueDate: ymd(-1) });
    await mkUser("hm-pending", { lastLoginAt: now });
    // Someone else's never-picked-up loan keeps the club tile visible
    // (the admin's own one from the test above is only shown under "own tasks").
    const [otherLend] = await db
      .insert(s.lendingItems)
      .values({ inventoryItemId: item.id, individualTracking: false })
      .returning();
    await db.insert(s.lendingLoans).values({
      lendingItemId: otherLend.id,
      borrowerPersonId: applicant,
      plannedFrom: ymd(-9),
      plannedTo: ymd(-1),
    });

    const tiles = await h.loadTaskTiles(user("hm-admin", ALL));
    const byHref = (frag: string) => tiles.find((x) => x.href.includes(frag));
    expect(byHref("/members?status=requested")?.value).toBeGreaterThanOrEqual(1);
    expect(byHref("receipt=open")?.value).toBeGreaterThanOrEqual(1);
    expect(byHref("/cash?status=open")?.value).toBeGreaterThanOrEqual(1);
    expect(byHref("/donations")?.tone).toBe("warn");
    expect(byHref("/inventory/inspections")?.tone).toBe("err");
    // Nicht zurückgegebene Leihen gehen vor Anfragen; die Anfrage steht dann im Detail.
    const overdue = byHref("status=overdue");
    expect(overdue).toMatchObject({ tone: "err" });
    expect(overdue!.detail).not.toBe("");
    expect(byHref("status=pickupMissing")?.tone).toBe("warn");
    expect(byHref("/admin/users")?.value).toBeGreaterThanOrEqual(1);

    expect(await h.loadTaskTiles(user("hm-plain", []))).toEqual([]);
    // Nur Leserecht am Inventar: Prüfungen zählen, aber keine Verleihkacheln.
    const readOnly = await h.loadTaskTiles(user("hm-plain", ["inventory:read"]));
    expect(readOnly.map((x) => x.href)).toEqual(["/inventory/inspections"]);
  });

  it("Systemhinweise: nach Recht, Stammdaten und Mailfehler", async () => {
    const admin = user("hm-admin", ALL);
    // Leere Stammdaten: beide Hinweise.
    const before = await h.loadSystemNotes(admin);
    expect(before.some((n) => n.href === "/organisation" && n.tone === "warn")).toBe(true);
    expect(before.filter((n) => n.href === "/organisation")).toHaveLength(2);

    // Mailfehler (7 Tage) und Adresskonflikt.
    const p = await person("mailer");
    await db.insert(s.mailLog).values({ personId: p, template: "x", status: "failed" });
    await db.insert(s.mailLog).values({ personId: p, template: "x", status: "sent" });
    await db
      .update(s.users)
      .set({ pendingEmail: "neu@x.de" })
      .where((await import("drizzle-orm")).eq(s.users.id, "hm-plain"));
    const notes = await h.loadSystemNotes(admin);
    expect(notes.some((n) => n.href === "/admin/users" && n.tone === "warn")).toBe(true);
    const failed = notes.find((n) => n.tone === "err" && n.href === "/mail/logs");
    expect(failed).toBeDefined();

    // Mailfehler-Hinweis auch mit mail:send (ohne system:admin), nicht ohne Mailrecht.
    const mailer = await h.loadSystemNotes(user("hm-plain", ["mail:send"]));
    expect(mailer.some((n) => n.href === "/mail/logs")).toBe(true);
    expect(mailer.some((n) => n.href === "/admin/users")).toBe(false);
    expect(await h.loadSystemNotes(user("hm-plain", ["members:read"]))).toEqual([]);

    // Stammdaten vollständig: Hinweise verschwinden.
    const cfg: Record<string, string> = {
      orgName: "Verein",
      orgStreet: "Weg",
      orgHouseNumber: "1",
      orgZip: "12345",
      orgCity: "Ort",
      orgRepresentative: "Vorstand",
      orgContactEmail: "a@b.de",
      taxExemptionDate: "2020-01-01",
      taxExemptionNumber: "1",
      taxOffice: "FA",
      taxAssessmentPeriodFrom: "2020",
      taxAssessmentPeriodTo: "2022",
      charitablePurpose: "Feuerwehr",
    };
    await db
      .insert(s.orgConfig)
      .values(Object.entries(cfg).map(([key, value]) => ({ key, value })))
      .onConflictDoNothing();
    const after = await h.loadSystemNotes(admin);
    expect(after.filter((n) => n.href === "/organisation")).toHaveLength(0);

    // Nur Stammdaten-Recht: keine Mail- und SMTP-Hinweise; ohne Recht gar nichts.
    expect(await h.loadSystemNotes(user("hm-plain", ["org:write"]))).toEqual([]);
    expect(await h.loadSystemNotes(user("hm-plain", ["inventory:read"]))).toEqual([]);
  });

  it("Jubiläen: Art je Mitglied, Filter nach Mitgliederbereich und Recht", async () => {
    const all = await h.loadUpcomingAnniversaries(user("hm-admin", ["members:read"]));
    const byName = (n: string) => all.find((a) => a.name === `hm, ${n}`);
    expect(byName("both")).toMatchObject({ kind: "Dienst + Mitgliedschaft", years: 10 });
    expect(byName("svc")).toMatchObject({ kind: "Dienst", years: 10 });
    expect(byName("sup")).toMatchObject({ kind: "Mitgliedschaft", years: 10 });
    // Sortiert nach Datum: Dienst (+3), beides (+5), Mitgliedschaft (+7).
    const order = all.map((a) => a.name).filter((n) => /hm, (both|svc|sup)/.test(n));
    expect(order).toEqual(["hm, svc", "hm, both", "hm, sup"]);

    // Eingeschränkter Bereich: nur Unterstützende.
    const scoped = await h.loadUpcomingAnniversaries(
      user("hm-admin", ["members:read"], new Set(["supporting"])),
    );
    expect(scoped.some((a) => a.name === "hm, sup")).toBe(true);
    expect(scoped.some((a) => a.name === "hm, both")).toBe(false);

    // Ohne Mitgliederrecht keine Namen.
    expect(await h.loadUpcomingAnniversaries(user("hm-admin", []))).toEqual([]);
  });

  it("Kennzahlen: je Recht eine Karte, Mitgliederbereich wirkt", async () => {
    const stats = await h.loadStats(user("hm-admin", [...ALL, "cash:read"]));
    const keys = stats.map((x) => x.key);
    expect(keys).toEqual(
      expect.arrayContaining(["members", "donations", "cash", "inventory", "lending", "training"]),
    );
    const get = (k: string) => stats.find((x) => x.key === k)!;
    expect(Number(get("members").value)).toBeGreaterThanOrEqual(1);
    expect(get("donations").value).toMatch(/€$/);
    expect(get("donations").href).toContain("/donations?from=");
    expect(get("cash").value).toMatch(/€$/);
    expect(get("inventory").detail).toBeTruthy();
    expect(get("lending").detail).toContain("überfällig");
    expect(get("training").value).toMatch(/ %$/);
    expect(get("training").detail).toContain("läuft");

    // Eingeschränkter Bereich: eigener Text.
    const scoped = await h.loadStats(user("hm-admin", ["members:read"], new Set(["supporting"])));
    expect(scoped.find((x) => x.key === "members")?.detail).toContain("in deinem Bereich");

    // Ohne Rechte leer.
    expect(await h.loadStats(user("hm-plain", []))).toEqual([]);
    // cash:report allein reicht nicht für den Kassenstand.
    expect(
      (await h.loadStats(user("hm-plain", ["cash:report"]))).some((x) => x.key === "cash"),
    ).toBe(false);
  });
});
