import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// Integration: läuft nur mit TEST_DATABASE_URL (leere Wegwerf-DB, wird migriert), sonst übersprungen.
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";

describe.skipIf(!url)("mail-template-store (real DB)", () => {
  let db: typeof import("../db/index.js").db, pool: typeof import("../db/index.js").pool;
  let s: typeof import("../db/schema/index.js");
  let store: typeof import("../lib/mail-template-store.js");
  let tpl: import("../lib/mail-template-store.js").TemplateView;
  const userId = "u-mail-store";
  const overrideRow = () =>
    db
      .select()
      .from(s.mailTemplates)
      .where(and(eq(s.mailTemplates.key, tpl.key), eq(s.mailTemplates.variant, "override")));
  const custom = (over: Partial<import("../lib/mail-template-store.js").CustomInput> = {}) => ({
    meta: { name: "Rundmail", fields: [{ name: "x" }] },
    topic: "rundmail",
    audience: "members",
    editPermissions: ["members:write"],
    prefix: "",
    subject: "Betreff",
    body: "Text",
    extraHeaders: {},
    ...over,
  });
  const customAt = async (key: string) =>
    (
      await db
        .select()
        .from(s.mailTemplates)
        .where(and(eq(s.mailTemplates.key, key), eq(s.mailTemplates.variant, "custom")))
    )[0];

  beforeAll(async () => {
    ({ db, pool } = await import("../db/index.js"));
    s = await import("../db/schema/index.js");
    store = await import("../lib/mail-template-store.js");
    await migrate(db, { migrationsFolder: "./drizzle" });
    await db
      .insert(s.users)
      .values({
        id: userId,
        name: "Editor",
        email: "mail-store@example.test",
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    tpl = (await store.listTemplates()).find((t) => !t.custom)!;
  });
  afterAll(async () => {
    await pool.end();
  });

  it("lists seeded system templates without override", () => {
    expect(tpl.override).toBeNull();
    expect(tpl.system.subject).toBeTruthy();
    expect(tpl.editPermissions.length).toBeGreaterThan(0);
  });

  describe("override", () => {
    it("creates, updates and shows the author", async () => {
      expect(await store.saveOverride(tpl, { subject: "S1", body: "B1" }, userId, "")).toBe("ok");
      let [row] = await overrideRow();
      expect(row).toMatchObject({ subject: "S1", body: "B1", updatedBy: userId, category: null });
      const listed = (await store.listTemplates()).find((t) => t.key === tpl.key)!;
      expect(listed.override).toMatchObject({ subject: "S1", updatedBy: "Editor" });

      expect(
        await store.saveOverride(
          tpl,
          { subject: "S2", body: "B2" },
          userId,
          row.updatedAt.toISOString(),
        ),
      ).toBe("ok");
      [row] = await overrideRow();
      expect(row.subject).toBe("S2");
    });

    it("reports a conflict on stale expected timestamps", async () => {
      expect(await store.saveOverride(tpl, { subject: "S3", body: "B3" }, userId, "")).toBe(
        "conflict",
      );
      expect(
        await store.saveOverride(
          tpl,
          { subject: "S3", body: "B3" },
          userId,
          "2000-01-01T00:00:00.000Z",
        ),
      ).toBe("conflict");
      expect((await overrideRow())[0].subject).toBe("S2");
    });

    it("removes the override when saving the system text again", async () => {
      const [row] = await overrideRow();
      expect(await store.saveOverride(tpl, tpl.system, userId, row.updatedAt.toISOString())).toBe(
        "ok",
      );
      expect(await overrideRow()).toHaveLength(0);
    });

    it("does not create a row for system text and resetOverride clears one", async () => {
      expect(await store.saveOverride(tpl, tpl.system, userId, "")).toBe("ok");
      expect(await overrideRow()).toHaveLength(0);
      await store.saveOverride(tpl, { subject: "X", body: "Y" }, userId, "");
      expect(await overrideRow()).toHaveLength(1);
      await store.resetOverride(tpl.key);
      expect(await overrideRow()).toHaveLength(0);
    });
  });

  describe("custom templates", () => {
    it("blocks reserved, catalog and existing keys", async () => {
      expect(await store.keyTaken("new")).toBe(true);
      expect(await store.keyTaken(tpl.key)).toBe(true);
      expect(await store.keyTaken("frei-1")).toBe(false);
      expect(await store.createCustom("new", custom(), userId)).toBe("conflict");
      expect(await store.createCustom(tpl.key, custom(), userId)).toBe("conflict");
    });

    it("creates, lists and stores extra headers as JSON", async () => {
      expect(
        await store.createCustom("frei-1", custom({ extraHeaders: { "X-A": "1" } }), userId),
      ).toBe("ok");
      expect(await store.keyTaken("frei-1")).toBe(true);
      expect(await store.createCustom("frei-1", custom(), userId)).toBe("conflict");
      const listed = (await store.listTemplates()).find((t) => t.key === "frei-1")!;
      expect(listed.custom).toMatchObject({
        topic: "rundmail",
        extraHeaders: '{"X-A":"1"}',
        updatedBy: "Editor",
      });
      expect(listed.system).toEqual({ subject: "Betreff", body: "Text" });
      expect((await customAt("frei-1")).headersMode).toBe("extendable");
    });

    it("stores no headers when empty and lists topics sorted and distinct", async () => {
      expect((await customAt("frei-1")).extraHeaders).toBe('{"X-A":"1"}');
      await store.createCustom("frei-2", custom({ topic: "alpha" }), userId);
      expect((await customAt("frei-2")).extraHeaders).toBeNull();
      const topics = await store.listTopics();
      expect(topics).toEqual([...topics].sort());
      expect(topics).toEqual(expect.arrayContaining(["alpha", "rundmail"]));
      expect(new Set(topics).size).toBe(topics.length);
    });

    it("saves with optimistic locking", async () => {
      const at = (await customAt("frei-1")).updatedAt.toISOString();
      expect(await store.saveCustom("frei-1", custom({ subject: "Neu" }), userId, "")).toBe(
        "conflict",
      );
      expect(await store.saveCustom("missing", custom(), userId, at)).toBe("conflict");
      expect(await store.saveCustom("frei-1", custom({ subject: "Neu" }), userId, at)).toBe("ok");
      expect((await customAt("frei-1")).subject).toBe("Neu");
      expect(await store.saveCustom("frei-1", custom({ subject: "Nochmal" }), userId, at)).toBe(
        "conflict",
      );
    });

    it("deletes only the custom row", async () => {
      await store.deleteCustom("frei-1");
      expect(await customAt("frei-1")).toBeUndefined();
      expect(await store.keyTaken("frei-1")).toBe(false);
      await store.deleteCustom(tpl.key); // Systemzeile bleibt
      expect((await store.listTemplates()).some((t) => t.key === tpl.key)).toBe(true);
    });
  });
});
