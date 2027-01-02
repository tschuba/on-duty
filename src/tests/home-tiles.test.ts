import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", () => ({ db: {} }));

const counts = { overdue: 0, requests: 0, pickupMissing: 0, ownPickupMissing: 0 };
vi.mock("../lib/lending.js", () => ({
  countOverdueLoans: async () => counts.overdue,
  countOpenLoanRequests: async () => counts.requests,
  countPickupMissingLoans: async () => counts.pickupMissing,
  countOwnPickupMissingLoans: async () => counts.ownPickupMissing,
}));

const { loadTaskTiles } = await import("../lib/home.js");
const user = (...perms: string[]) =>
  ({ id: "u1", name: "T", permissions: new Set(perms) }) as never;

beforeEach(() => {
  counts.overdue = 0;
  counts.requests = 0;
  counts.pickupMissing = 0;
  counts.ownPickupMissing = 0;
});

describe("loadTaskTiles: Leih-Kacheln", () => {
  it("nie abgeholte Leihe: nur gelbe Kachel, keine rote", async () => {
    counts.pickupMissing = 1;
    const tiles = await loadTaskTiles(user("lending:manage"));
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({ value: 1, tone: "warn" });
    expect(tiles[0].href).toContain("status=pickupMissing");
  });

  it("nicht zurückgegeben: rote Kachel mit Status overdue", async () => {
    counts.overdue = 2;
    const tiles = await loadTaskTiles(user("lending:manage"));
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({ value: 2, tone: "err" });
    expect(tiles[0].href).toContain("status=overdue");
  });

  it("beide Fälle: zwei getrennte Kacheln", async () => {
    counts.overdue = 1;
    counts.pickupMissing = 3;
    const tiles = await loadTaskTiles(user("lending:manage"));
    expect(tiles.map((x) => x.tone)).toEqual(["err", "warn"]);
  });

  it("hides the pickup tile when only the user's own loans are missing", async () => {
    counts.pickupMissing = 2;
    counts.ownPickupMissing = 2;
    expect(await loadTaskTiles(user("lending:manage"))).toEqual([]);
  });

  it("keeps the pickup tile when others' loans are missing too", async () => {
    counts.pickupMissing = 3;
    counts.ownPickupMissing = 1;
    const tiles = await loadTaskTiles(user("lending:manage"));
    expect(tiles).toHaveLength(1);
    expect(tiles[0]).toMatchObject({ value: 3, tone: "warn" });
  });

  it("ohne lending:manage keine gelbe Kachel", async () => {
    counts.pickupMissing = 1;
    expect(await loadTaskTiles(user("lending:read"))).toEqual([]);
  });
});
