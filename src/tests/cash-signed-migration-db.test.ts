import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// Backlog 196: Das Vorzeichen wandert von cash_entries.direction an die Positionen. Der Test migriert bis 0104,
// legt Bestandsdaten an und spielt dann 0105-0107 ein (eigene Wegwerf-DB neben TEST_DATABASE_URL).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("migrations 0105-0107 (signed cash amounts)", () => {
  const name = `cash_signed_${process.pid}`;
  let admin: pg.Pool, pool: pg.Pool, db: ReturnType<typeof drizzle>;
  const q = async (text: string, params: unknown[] = []) => (await pool.query(text, params)).rows;

  beforeAll(async () => {
    admin = new pg.Pool({ connectionString: url, max: 1 });
    await admin.query(`CREATE DATABASE ${name}`);
    const target = new URL(url!);
    target.pathname = `/${name}`;
    pool = new pg.Pool({ connectionString: target.toString(), max: 2 });
    db = drizzle(pool);

    // Ordner mit dem Stand vor 0105: Journal ab Index 105 abschneiden.
    const dir = mkdtempSync(join(tmpdir(), "cash-mig-"));
    cpSync("drizzle", dir, { recursive: true });
    const journalPath = join(dir, "meta/_journal.json");
    const journal = JSON.parse(readFileSync(journalPath, "utf8"));
    journal.entries = journal.entries.filter((e: { idx: number }) => e.idx < 105);
    writeFileSync(journalPath, JSON.stringify(journal));
    await migrate(db, { migrationsFolder: dir });

    // Bestand: Einnahme, Ausgabe mit zwei Positionen, offene Ausgabe, Storno einer Einnahme.
    const entry = async (direction: string, status: string, total: string, extra = "") =>
      (
        await q(
          `INSERT INTO cash_entries (direction, booking_date, paid_date, status, total ${extra ? ", reverses_entry_id" : ""})
         VALUES ($1, '2026-03-01', ${status === "open" ? "NULL" : "'2026-03-01'"}, $2, $3 ${extra ? ", $4" : ""}) RETURNING id`,
          extra ? [direction, status, total, extra] : [direction, status, total],
        )
      )[0].id as string;
    const item = (entryId: string, amount: string) =>
      q(`INSERT INTO cash_entry_items (entry_id, amount) VALUES ($1, $2)`, [entryId, amount]);
    const inc = await entry("income", "reversed", "25.50");
    await item(inc, "25.50");
    const rev = await entry("expense", "booked", "25.50", inc);
    await item(rev, "25.50");
    const out = await entry("expense", "booked", "15.00");
    await item(out, "10.00");
    await item(out, "5.00");
    const open = await entry("expense", "open", "7.00");
    await item(open, "7.00");
    const plain = await entry("income", "booked", "100.00");
    await item(plain, "100.00");

    await migrate(db, { migrationsFolder: "./drizzle" });
  });

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${name}`);
    await admin?.end();
  });

  it("turns expenses negative on positions and totals and leaves income untouched", async () => {
    const rows =
      await q(`SELECT e.status, e.reverses_entry_id IS NOT NULL AS storno, e.total::numeric AS total, array_agg(i.amount::numeric ORDER BY i.amount) AS amounts
      FROM cash_entries e JOIN cash_entry_items i ON i.entry_id = e.id GROUP BY e.id ORDER BY e.total::numeric`);
    expect(rows.map((r) => [r.status, r.storno, Number(r.total), r.amounts.map(Number)])).toEqual([
      ["booked", true, -25.5, [-25.5]], // Stornobuchung einer Einnahme
      ["booked", false, -15, [-10, -5]], // Ausgabe mit zwei Positionen
      ["open", false, -7, [-7]], // offene Ausgabe
      ["reversed", false, 25.5, [25.5]], // stornierte Einnahme
      ["booked", false, 100, [100]],
    ]);
  });

  it("keeps the balance: the sum of positions equals the signed totals", async () => {
    const [{ items, totals }] = await q(
      `SELECT (SELECT SUM(amount) FROM cash_entry_items)::numeric AS items, (SELECT SUM(total) FROM cash_entries)::numeric AS totals`,
    );
    expect(Number(items)).toBe(Number(totals));
    expect(Number(items)).toBe(100 + 25.5 - 25.5 - 15 - 7);
  });

  it("drops direction and its enum, allows signed amounts and still refuses zero", async () => {
    expect(
      await q(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'cash_entries' AND column_name = 'direction'`,
      ),
    ).toEqual([]);
    expect(await q(`SELECT 1 FROM pg_type WHERE typname = 'cash_direction'`)).toEqual([]);
    const [{ id }] = await q(
      `INSERT INTO cash_entries (booking_date, status) VALUES ('2026-04-01', 'open') RETURNING id`,
    );
    await q(`INSERT INTO cash_entry_items (entry_id, amount) VALUES ($1, -3), ($1, 5)`, [id]);
    await expect(
      q(`INSERT INTO cash_entry_items (entry_id, amount) VALUES ($1, 0)`, [id]),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
