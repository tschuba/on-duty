import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// Integration (echte DB, siehe cash-db.test.ts): Ausbildungskatalog unabhängig von Mitgliedern.
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";

const PERMS = new Set(["training:read", "training:write", "training:delete"]);
vi.mock("../middleware/auth.js", async () => {
  const actual = await vi.importActual<any>("../middleware/auth.js");
  return {
    ...actual,
    requireAuth: () => async (c: any, next: any) => {
      c.set("user", { id: "tc-u", name: "T", permissions: PERMS, disabled: false });
      await next();
    },
  };
});

describe.skipIf(!url)("training catalog (real DB)", () => {
  let app: any, db: any, pool: any, s: any, ensureTraining: any;
  const post = (path: string, form: Record<string, string>) =>
    app.request(path, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form),
    });
  const wipe = () => db.execute(sql`truncate training_records, trainings cascade`);
  const byTitle = async (title: string) =>
    (
      await db
        .select()
        .from(s.trainings)
        .where(sql`lower(${s.trainings.title}) = ${title.toLowerCase()}`)
    )[0];

  beforeAll(async () => {
    ({ db, pool } = await import("../db/index.js"));
    s = await import("../db/schema/index.js");
    const mod = await import("../routes/training.js");
    app = mod.trainingRoutes;
    ensureTraining = mod.ensureTraining;
    await migrate(db, { migrationsFolder: "./drizzle" });
    await wipe();
  });
  afterAll(async () => {
    await wipe();
    await pool.end();
  });

  it("ensureTraining reuses entries case-insensitively", async () => {
    const a = await ensureTraining(db, "Maschinist");
    expect(await ensureTraining(db, "  maschinist ")).toBe(a);
    expect(await ensureTraining(db, "Atemschutz")).not.toBe(a);
  });

  it("creates a catalog entry without members and rejects duplicates", async () => {
    expect(
      (await post("/training/catalog", { title: "Gruppenführer", organizer: "LFS" })).status,
    ).toBe(302);
    expect((await byTitle("Gruppenführer")).organizer).toBe("LFS");
    expect((await post("/training/catalog", { title: "gruppenführer" })).status).toBe(422);
    expect((await post("/training/catalog", { title: "  " })).status).toBe(422);
    const list = await app.request("/training/catalog");
    expect(list.status).toBe(200);
    expect(await list.text()).toContain("Gruppenführer");
  });

  it("renames", async () => {
    const e = await byTitle("Gruppenführer");
    expect((await post(`/training/catalog/${e.id}`, { title: "Zugführer" })).status).toBe(302);
    const after = await byTitle("Zugführer");
    expect(after.id).toBe(e.id);
    // Umbenennen auf einen vorhandenen Titel ist nicht erlaubt.
    expect((await post(`/training/catalog/${e.id}`, { title: "maschinist" })).status).toBe(422);
    expect((await app.request(`/training/catalog/${e.id}/edit`)).status).toBe(200);
    expect((await app.request("/training/catalog/not-a-uuid/edit")).status).toBe(404);
  });

  it("archives and restores via actions; archived is shown with a banner", async () => {
    const e = await byTitle("Zugführer");
    expect((await post(`/training/catalog/${e.id}/archive`, {})).status).toBe(302);
    expect((await byTitle("Zugführer")).archived).toBe(true);
    const html = await (await app.request(`/training/catalog/${e.id}`)).text();
    expect(html).toContain("archiviert");
    expect(html).toContain(`/training/catalog/${e.id}/restore`);
    expect((await post(`/training/catalog/${e.id}/restore`, {})).status).toBe(302);
    expect((await byTitle("Zugführer")).archived).toBe(false);
    expect((await post("/training/catalog/not-a-uuid/archive", {})).status).toBe(404);
  });

  it("archived entries are hidden from suggestions and need confirmation to be used", async () => {
    const e = await byTitle("Zugführer");
    await post(`/training/catalog/${e.id}/archive`, {});
    const sug = await (await app.request("/training/search-catalog?q=")).text();
    expect(sug).not.toContain("Zugführer");
    const hit = await (await app.request("/training/search-catalog?q=zugf")).text();
    expect(hit).toContain("Zugführer");
    expect(hit).toContain('data-archived="1"');
    const [p] = await db
      .insert(s.persons)
      .values({ firstName: "Arno", lastName: "Archiv" })
      .returning();
    const [m] = await db
      .insert(s.members)
      .values({ personId: p.id, entryDate: "2015-01-01" })
      .returning();
    const form = { memberId: m.id, trainingId: e.id, completedAt: "2020-01-01" };
    // ohne Bestätigung: abgelehnt, nichts geschrieben, Eintrag bleibt archiviert
    expect((await post("/training", form)).status).toBe(422);
    expect((await byTitle("Zugführer")).archived).toBe(true);
    // auch über den getippten Titel
    expect(
      (await post("/training", { memberId: m.id, title: "zugführer", completedAt: "2020-01-01" }))
        .status,
    ).toBe(422);
    // mit Bestätigung: Nachweis wird angelegt und der Eintrag wiederhergestellt
    expect((await post("/training", { ...form, restoreTraining: "1" })).status).toBe(302);
    expect((await byTitle("Zugführer")).archived).toBe(false);
    expect(await db.select().from(s.trainingRecords).where(sql`member_id = ${m.id}`)).toHaveLength(
      1,
    );
    await db.delete(s.members).where(sql`id = ${m.id}`);
    await db.delete(s.persons).where(sql`id = ${p.id}`);
  });

  it("deletes only entries without records", async () => {
    const [p] = await db
      .insert(s.persons)
      .values({ firstName: "Tina", lastName: "Catalog" })
      .returning();
    const [m] = await db
      .insert(s.members)
      .values({ personId: p.id, entryDate: "2015-01-01" })
      .returning();
    const used = await byTitle("Maschinist");
    await db
      .insert(s.trainingRecords)
      .values({ memberId: m.id, trainingId: used.id, completedAt: "2020-01-01" });
    await post(`/training/catalog/${used.id}/delete`, {});
    expect(await byTitle("Maschinist")).toBeTruthy();
    const free = await byTitle("Atemschutz");
    await post(`/training/catalog/${free.id}/delete`, {});
    expect(await byTitle("Atemschutz")).toBeUndefined();
    // FK restrict schützt zusätzlich auf DB-Ebene.
    await expect(db.delete(s.trainings).where(sql`id = ${used.id}`)).rejects.toThrow();
    await db.delete(s.members).where(sql`id = ${m.id}`);
    await db.delete(s.persons).where(sql`id = ${p.id}`);
  });
});
