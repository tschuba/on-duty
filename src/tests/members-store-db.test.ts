import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// Integration: läuft nur mit TEST_DATABASE_URL (leere Wegwerf-DB, wird migriert), sonst übersprungen.
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";

describe.skipIf(!url)("members-store (real DB)", () => {
  let db: typeof import("../db/index.js").db, pool: typeof import("../db/index.js").pool;
  let s: typeof import("../db/schema/index.js");
  let store: typeof import("../lib/members-store.js");
  let roleId: string;
  const person = { lastName: "Muster", firstName: "Max", birthDate: "1990-01-01" };
  const dates = { entryDate: "2020-01-01", firstEntryDate: null, exitDate: null, deathDate: null };
  const assignmentsOf = (memberId: string) =>
    db.select().from(s.memberRoleAssignments).where(eq(s.memberRoleAssignments.memberId, memberId));

  beforeAll(async () => {
    ({ db, pool } = await import("../db/index.js"));
    s = await import("../db/schema/index.js");
    store = await import("../lib/members-store.js");
    await migrate(db, { migrationsFolder: "./drizzle" });
    const [type] = await db
      .insert(s.memberRoleTypes)
      .values({ name: "T", sortOrder: 99 })
      .returning();
    [{ id: roleId }] = await db
      .insert(s.memberRoles)
      .values({ title: "Rolle", typeId: type.id, sortOrder: 99 })
      .returning();
  });
  afterAll(async () => {
    await pool.end();
  });

  it("creates person, member and assignments", async () => {
    const { id } = await store.createMember({
      person,
      dates,
      bank: { iban: "DE02120300000000202051", bic: null, accountHolder: null },
      assignments: [{ memberRoleId: roleId, from: "2020-01-01", to: null, note: "n" }],
    });
    const [m] = await db.select().from(s.members).where(eq(s.members.id, id));
    expect(m.iban).toBe("DE02120300000000202051");
    const [p] = await db.select().from(s.persons).where(eq(s.persons.id, m.personId));
    expect(p.lastName).toBe("Muster");
    expect(await assignmentsOf(id)).toHaveLength(1);
  });

  it("attaches to an existing person and approves the application once", async () => {
    const [existing] = await db
      .insert(s.persons)
      .values({ lastName: "Alt", firstName: "A" })
      .returning();
    const [user] = await db
      .insert(s.users)
      .values({
        id: "u-store",
        name: "U",
        email: "u-store@example.test",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();
    const [app] = await db
      .insert(s.applications)
      .values({ personId: existing.id, type: "membership" })
      .returning();
    const { id } = await store.createMember({
      person: { ...person, lastName: "Neu" },
      personId: existing.id,
      dates,
      bank: null,
      assignments: [],
      approve: { applicationId: app.id, reviewerId: user.id },
    });
    const [m] = await db.select().from(s.members).where(eq(s.members.id, id));
    expect(m.personId).toBe(existing.id);
    const [a] = await db.select().from(s.applications).where(eq(s.applications.id, app.id));
    expect(a.status).toBe("approved");
    const firstReview = a.reviewedAt;
    await store.createMember({
      person,
      dates,
      bank: null,
      assignments: [],
      approve: { applicationId: app.id, reviewerId: user.id },
    });
    const [again] = await db.select().from(s.applications).where(eq(s.applications.id, app.id));
    expect(again.reviewedAt).toEqual(firstReview);
  });

  it("re-links an existing member without inserting a new row", async () => {
    const { id } = await store.createMember({ person, dates, bank: null, assignments: [] });
    const [m] = await db.select().from(s.members).where(eq(s.members.id, id));
    const before = (await db.select().from(s.members)).length;
    const res = await store.createMember({
      person: { ...person, firstName: "Neu" },
      dates: { ...dates, entryDate: "2024-05-05" },
      bank: null,
      assignments: [{ memberRoleId: roleId, from: null, to: null, note: null }],
      link: { memberId: id, personId: m.personId },
    });
    expect(res.id).toBe(id);
    expect((await db.select().from(s.members)).length).toBe(before);
    const [p] = await db.select().from(s.persons).where(eq(s.persons.id, m.personId));
    expect(p.firstName).toBe("Neu");
  });

  it("rolls back everything when an assignment fails", async () => {
    const before = (await db.select().from(s.persons)).length;
    await expect(
      store.createMember({
        person: { ...person, lastName: "Rollback" },
        dates,
        bank: null,
        assignments: [
          {
            memberRoleId: "00000000-0000-4000-8000-000000000000",
            from: null,
            to: null,
            note: null,
          },
        ],
      }),
    ).rejects.toThrow();
    expect((await db.select().from(s.persons)).length).toBe(before);
  });

  it("closes assignments on archiving and reopens them on reactivation", async () => {
    const { id } = await store.createMember({
      person,
      dates,
      bank: null,
      assignments: [{ memberRoleId: roleId, from: "2020-01-01", to: null, note: null }],
    });
    const [m] = await db.select().from(s.members).where(eq(s.members.id, id));
    const base = { memberId: id, personId: m.personId, person, bank: null };
    await store.updateMember({
      ...base,
      dates: { ...dates, exitDate: "2023-03-03" },
      wasArchived: false,
      reopenAutoClosed: false,
    });
    let [a] = await assignmentsOf(id);
    expect(a).toMatchObject({ to: "2023-03-03", autoClosed: true });

    await store.updateMember({ ...base, dates, wasArchived: true, reopenAutoClosed: false });
    [a] = await assignmentsOf(id);
    expect(a.to).toBe("2023-03-03");

    await store.updateMember({ ...base, dates, wasArchived: true, reopenAutoClosed: true });
    [a] = await assignmentsOf(id);
    expect(a).toMatchObject({ to: null, autoClosed: false });
  });

  it("keeps bank data when bank is null and updates it otherwise", async () => {
    const { id } = await store.createMember({
      person,
      dates,
      bank: { iban: "DE02120300000000202051", bic: "BYLADEM1001", accountHolder: null },
      assignments: [],
    });
    const [m] = await db.select().from(s.members).where(eq(s.members.id, id));
    const base = {
      memberId: id,
      personId: m.personId,
      person,
      dates,
      wasArchived: false,
      reopenAutoClosed: false,
    };
    await store.updateMember({ ...base, bank: null });
    expect((await db.select().from(s.members).where(eq(s.members.id, id)))[0].bic).toBe(
      "BYLADEM1001",
    );
    await store.updateMember({ ...base, bank: { iban: null, bic: null, accountHolder: null } });
    expect((await db.select().from(s.members).where(eq(s.members.id, id)))[0].iban).toBeNull();
  });

  it("persists all dates on create", async () => {
    const { id } = await store.createMember({
      person,
      bank: null,
      assignments: [],
      dates: {
        entryDate: "2020-01-01",
        firstEntryDate: "2015-02-02",
        exitDate: "2022-03-03",
        deathDate: "2022-04-04",
      },
    });
    const [m] = await db.select().from(s.members).where(eq(s.members.id, id));
    expect(m).toMatchObject({
      entryDate: "2020-01-01",
      firstEntryDate: "2015-02-02",
      exitDate: "2022-03-03",
      deathDate: "2022-04-04",
    });
  });

  it("closes assignments with deathDate when there is no exitDate", async () => {
    const { id } = await store.createMember({
      person,
      dates,
      bank: null,
      assignments: [{ memberRoleId: roleId, from: null, to: null, note: null }],
    });
    const [m] = await db.select().from(s.members).where(eq(s.members.id, id));
    await store.updateMember({
      memberId: id,
      personId: m.personId,
      person,
      bank: null,
      dates: { ...dates, deathDate: "2024-06-06" },
      wasArchived: false,
      reopenAutoClosed: false,
    });
    expect((await assignmentsOf(id))[0]).toMatchObject({ to: "2024-06-06", autoClosed: true });
  });

  it("does not re-close assignments of an already archived member", async () => {
    const { id } = await store.createMember({
      person,
      dates,
      bank: null,
      assignments: [{ memberRoleId: roleId, from: null, to: "2021-01-01", note: null }],
    });
    const [m] = await db.select().from(s.members).where(eq(s.members.id, id));
    await store.updateMember({
      memberId: id,
      personId: m.personId,
      person,
      bank: null,
      dates: { ...dates, exitDate: "2024-01-01" },
      wasArchived: true,
      reopenAutoClosed: false,
    });
    expect((await assignmentsOf(id))[0]).toMatchObject({ to: "2021-01-01", autoClosed: false });
  });
});
