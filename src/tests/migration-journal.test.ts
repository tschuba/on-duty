import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "fs";
import { join } from "path";

const dir = join(__dirname, "../../drizzle");
const { entries } = JSON.parse(readFileSync(join(dir, "meta/_journal.json"), "utf8")) as {
  entries: { idx: number; tag: string; when: number }[];
};
// Entries up to idx 65 carry hand-set future timestamps (until 2026-11-10); only newer ones are checked against the clock.
// 0062-0064 (#118) were set by hand behind 0061, because databases that already applied 0061 skip anything older.
// 0065 (#123) is set one tick behind 0064 for the same reason; drop this once the clock passes those timestamps.
// 0066 is set one tick behind 0065 for the same reason.
// 0067 (#68) likewise.
// 0068-0069 (#122) likewise.
// 0070-0071 (#134) likewise.
// 0072 (#11) likewise: dev/prod DBs already applied 0071, so a real clock value would be skipped silently.
// 0073 (#237) likewise: dev/prod DBs already applied 0072, so a real clock value would be skipped silently.
// 0074 (#146) likewise: prod already applied 0072 (created_at 1794600000008), so a real clock value would be skipped silently.
// 0075-0077 (#149) likewise: prod already applied 0074 (created_at 1794600000010).
// 0078 (RSVP) likewise: prod already applied 0077 (created_at 1794600000013).
const LEGACY_MAX_IDX = 79;

describe("drizzle journal", () => {
  it("has gapless idx and a SQL file per tag", () => {
    entries.forEach((e, i) => {
      expect(e.idx).toBe(i);
      expect(existsSync(join(dir, `${e.tag}.sql`)), e.tag).toBe(true);
    });
  });

  it("has strictly increasing `when` (the migrator skips anything <= the highest applied created_at)", () => {
    entries.slice(1).forEach((e, i) => expect(e.when, e.tag).toBeGreaterThan(entries[i].when));
  });

  it("has no `when` in the future for new entries", () => {
    entries
      .filter((e) => e.idx > LEGACY_MAX_IDX)
      .forEach((e) => expect(e.when, e.tag).toBeLessThanOrEqual(Date.now()));
  });
});
