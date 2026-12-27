import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// Integration (echte DB, siehe cash-db.test.ts): geht alle Kassen-Routen einmal durch.
const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";

const PERMS = new Set([
  "cash:report",
  "cash:read",
  "cash:manage",
  "cash:cancel",
  "cash:lending",
  "cash:reopen",
]);
vi.mock("../middleware/auth.js", async () => {
  const actual = await vi.importActual<any>("../middleware/auth.js");
  return {
    ...actual,
    requireAuth: () => async (c: any, next: any) => {
      c.set("user", { id: "cash-routes-u", name: "T", permissions: PERMS, disabled: false });
      await next();
    },
  };
});

describe.skipIf(!url)("cash routes (real DB)", () => {
  let app: any, db: any, pool: any, s: any, c: typeof import("../lib/cash.js");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin" }).format(new Date());
  const req = (method: string, path: string, form?: Record<string, string | string[]>) => {
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(form ?? {})) for (const x of [v].flat()) body.append(k, x);
    return app.request(path, {
      method,
      ...(form ? { headers: { "content-type": "application/x-www-form-urlencoded" }, body } : {}),
    });
  };
  const ok = async (method: string, path: string, form?: Record<string, string | string[]>) => {
    const r = await req(method, path, form);
    expect(r.status, `${method} ${path}`).toBeLessThan(500);
    return r;
  };

  beforeAll(async () => {
    ({ db, pool } = await import("../db/index.js"));
    s = await import("../db/schema/index.js");
    c = await import("../lib/cash.js");
    app = (await import("../routes/cash.js")).cashRoutes;
    await migrate(db, { migrationsFolder: "./drizzle" });
    await wipe();
    await db
      .insert(s.users)
      .values({
        id: "cash-routes-u",
        name: "T",
        email: "cash-routes@cash-routes.test",
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .onConflictDoNothing();
  });
  // cash-db.test.ts erwartet eine ungeöffnete Kasse: Kassen-Tabellen vorher und nachher leeren.
  const wipe = () =>
    db.execute(
      sql`truncate cash_item_tags, cash_entry_items, cash_entries, cash_year_log, cash_fiscal_years, cash_events restart identity cascade`,
    );
  afterAll(async () => {
    await wipe();
    await pool.end();
  });

  it("walks through the whole flow", async () => {
    // vor Eröffnung
    await ok("GET", "/");
    expect((await req("GET", "/new")).status).toBe(302);
    await ok("POST", "/settings", {
      mode: "calendar",
      cutoff: "01-06",
      basis: "paid",
      back: "/cash",
    });
    await ok("POST", "/settings", { mode: "bogus" });
    // Ohne Betrag: Fehler (kein Jahr); mit 0: nur das Jahr; danach ist die Kasse eröffnet.
    expect(
      (await req("POST", "/open", { mode: "calendar", basis: "paid", date: today })).status,
    ).toBe(422);
    await ok("POST", "/open", { mode: "calendar", basis: "paid", date: today, amount: "0" });
    await ok("POST", "/open", { mode: "calendar", basis: "paid", date: today, amount: "100" });

    // Buchen
    const [{ id: inTag }] = await db
      .insert(s.cashTags)
      .values({ name: "RtFest", direction: "income" })
      .returning();
    const [{ id: outTag }] = await db
      .insert(s.cashTags)
      .values({ name: "RtMaterial", direction: "expense" })
      .returning();
    await ok("GET", "/item-row?i=3");
    await ok("GET", "/new");
    await ok("GET", "/new?event=abc");
    await ok("POST", "/new", { bookingDate: today, amount_0: "x", tags_0: inTag });
    await ok("POST", "/new", {
      bookingDate: today,
      amount_0: "12,50",
      desc_0: "a",
      tags_0: [inTag],
      newEvent: "Sommerfest",
      description: "d",
      receiptRef: "R1",
    });
    await ok("POST", "/new", {
      bookingDate: today,
      paid: "0",
      amount_0: "-5",
      tags_0: [outTag, "new:?:RtNeu"],
    }); // neue Kategorie erhält die Art der Position
    await ok("POST", "/new", { bookingDate: today, paid: "0", amount_0: "-7", tags_0: outTag });
    // Vorzeichen je Position: gemischte Positionen sind erlaubt, Gesamtbetrag 0 wird abgelehnt.
    const before = (await db.select().from(s.cashEntries)).length;
    expect(
      (await req("POST", "/new", { bookingDate: today, paid: "0", amount_0: "+5", amount_1: "-5" }))
        .status,
    ).toBe(422);
    expect((await db.select().from(s.cashEntries)).length).toBe(before);
    await ok("POST", "/new", { bookingDate: today, paid: "0", amount_0: "+5", amount_1: "-3" }); // Saldo +2
    await ok("POST", "/new", { bookingDate: today, paid: "0", amount_0: "-4,50" });
    const added = (await db.select().from(s.cashEntries)).slice(before);
    await ok("POST", "/new", { bookingDate: today, paid: "0", amount_0: "2" }); // ohne Vorzeichen: Einnahme
    expect(added.map((e: any) => Number(e.total)).sort((a: number, b: number) => a - b)).toEqual([
      -4.5, 2,
    ]);
    const plain = (await db.select().from(s.cashEntries)).slice(before + 2);
    expect(plain.map((e: any) => Number(e.total))).toEqual([2]);
    for (const e of plain) await ok("POST", `/${e.id}/cancel`, {});
    for (const e of added) await ok("POST", `/${e.id}/cancel`, {});
    const entries = await db.select().from(s.cashEntries);
    const open = entries.filter((e: any) => e.status === "open");
    const done = entries.find(
      (e: any) => e.status !== "open" && Number(e.total) > 0 && !e.reversesEntryId,
    );
    expect(open.length).toBe(2);

    // Details, Bearbeiten, Zahlen, Stornieren
    await ok("GET", `/${done.id}`);
    await ok("GET", `/${open[0].id}`);
    await ok("GET", "/00000000-0000-0000-0000-000000000000");
    // Beim Bearbeiten zeigt das Formular die Beträge mit Vorzeichen; es gibt keine gespeicherte Art mehr.
    const editHtml = await (await ok("GET", `/${open[0].id}/edit`)).text();
    expect(editHtml).toContain('value="-');
    expect(editHtml).not.toContain("data-saved-dir");
    expect(editHtml).not.toContain('name="direction"');
    await ok("GET", `/${done.id}/edit`);
    await ok("POST", `/${open[0].id}/edit`, { bookingDate: today, amount_0: "-6", tags_0: outTag });
    await ok("POST", `/${open[0].id}/edit`, { bookingDate: today, amount_0: "", tags_0: outTag });
    await ok("POST", `/${open[0].id}/pay`, { paidDate: today });
    await ok("POST", `/${open[0].id}/pay`, {});
    await ok("POST", `/${open[1].id}/cancel`, { date: today });
    await ok("POST", `/${done.id}/cancel`, { date: today });
    await ok("POST", `/${done.id}/cancel`, {});

    // Tags
    for (const id of [inTag, outTag, "00000000-0000-0000-0000-000000000000"]) {
      await ok("GET", `/tags/${id}`);
      await ok("GET", `/tags/${id}/edit`);
    }
    await ok("POST", `/tags/${inTag}`, { direction: "both" });
    await ok("POST", `/tags/${inTag}`, { active: "0" });
    await ok("POST", `/tags/${inTag}`, { name: "Fest2" });
    await ok("GET", `/tags/${inTag}`);
    await ok("GET", "/?view=tags");

    // Veranstaltungen
    await ok("GET", "/events/new");
    await ok("GET", "/events/new?name=x");
    await ok("POST", "/events", { name: "" });
    await ok("POST", "/events", { name: "Basar", from: today, to: today });
    const [ev] = await db.select().from(s.cashEvents);
    await ok("GET", `/events/${ev.id}`);
    await ok("GET", `/events/${ev.id}/edit`);
    await ok("GET", "/events/00000000-0000-0000-0000-000000000000");
    await ok("POST", `/events/${ev.id}`, { name: "Basar 2", from: today, to: today });
    await ok("POST", `/events/${ev.id}`, { name: "" });
    await ok("GET", "/?view=events");
    await ok("GET", "/?view=events&search=Basar&status=open");
    await ok("POST", `/events/${ev.id}/delete`, {});

    // Übersicht, Bericht, Abschluss
    const overview = await (await ok("GET", "/")).text();
    expect(overview).toContain('data-key="cash_statsVisible"');
    expect(overview).toContain('id="cash-stats"');
    await ok("GET", `/?q=a&direction=income&status=open&tag=${inTag}`);
    const list = await (await ok("GET", `/?direction=income&status=open&tag=${inTag}`)).text();
    expect(list).toContain("data-page-filter");
    expect(list).toContain('data-count="3"');
    expect(list).not.toContain(`class="filter-bar`);
    await ok("GET", "/?view=report");
    const [y] = await c.listYears();
    await ok("GET", `/?view=report&year=${y.id}`);
    await ok("GET", `/?view=report&year=${y.id}&detail=1`);
    const csv = await ok("GET", `/report.csv?year=${y.id}`);
    expect(csv.status).toBe(200);
    // Gemischte Buchung (+5, −3): CSV eine Zeile je Position mit Vorzeichen, Liste und Detail zeigen den Saldo.
    const [{ id: mixIn }] = await db
      .insert(s.cashTags)
      .values({ name: "RtMixEin", direction: "income" })
      .returning();
    const [{ id: mixOut }] = await db
      .insert(s.cashTags)
      .values({ name: "RtMixAus", direction: "expense" })
      .returning();
    const mixedId = await c.createEntry({
      bookingDate: today,
      paid: true,
      description: "Gemischt",
      items: [
        { amount: 5, description: "Spende", tagIds: [mixIn] },
        { amount: -3, description: "Material", tagIds: [mixOut] },
      ],
    });
    const lines = (await (await ok("GET", `/report.csv?year=${y.id}`)).text())
      .split("\r\n")
      .filter((l: string) => l.includes("Gemischt"));
    expect(lines.map((l: string) => l.split(";")[1]).sort()).toEqual(["-3,00", "5,00"]);
    expect(lines.map((l: string) => l.split(";").length)).toEqual([7, 7]);
    const detail = await (await ok("GET", `/${mixedId}`)).text();
    expect(detail).toContain("+2,00");
    expect(detail).toContain("−3,00");
    expect(await (await ok("GET", "/")).text()).toContain("+2,00");
    await c.cancelEntry(mixedId);
    expect((await req("GET", "/report.csv?year=nope")).status).toBe(404);
    expect(await (await ok("GET", `/?view=report&year=${y.id}`)).text()).toContain(
      'id="cash-close"',
    );
    await ok("POST", `/year/${y.id}/close`, { carry: "1" });
    await ok("POST", `/year/${y.id}/close`, {});
    await ok("GET", `/?view=report&year=${y.id}`);
    // Das laufende Jahr lässt sich regulär nicht schließen (tooEarly), für die Dialog-Ansicht direkt setzen.
    await db
      .update(s.cashFiscalYears)
      .set({ closedAt: new Date(), endBalance: "0" })
      .where(sql`${s.cashFiscalYears.id} = ${y.id}`);
    const reopenHtml = await (await ok("GET", `/?view=report&year=${y.id}`)).text();
    expect(reopenHtml).toContain('id="cash-reopen"');
    expect(reopenHtml).toContain(`action="/cash/year/${y.id}/reopen"`);
    expect(reopenHtml).toContain('name="reason"');
    await ok("POST", `/year/${y.id}/reopen`, { reason: "" });
    await ok("POST", `/year/${y.id}/reopen`, { reason: "Korrektur" });

    // Spende
    const [p] = await db.insert(s.persons).values({ lastName: "L", firstName: "F" }).returning();
    const [d] = await db.insert(s.donors).values({ personId: p.id }).returning();
    const [don] = await db
      .insert(s.donations)
      .values({ donorId: d.id, amount: "5", date: today })
      .returning();
    await ok("POST", `/donation/${don.id}`, { paidDate: today });
    await ok("POST", `/donation/${don.id}`, { paidDate: today });
  });
});
