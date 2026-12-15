import { describe, it, expect, vi } from "vitest";

let session: unknown = null;
let lendingFixture: any = undefined;
vi.mock("../auth.js", () => ({ auth: { api: { getSession: async () => session } } }));
vi.mock("../db/index.js", () => ({
  db: { query: { lendingItems: { findFirst: vi.fn(async () => lendingFixture) } } },
}));

const { itemLinkRoutes } = await import("../routes/item-link.js");
const ID = "11111111-1111-4111-8111-111111111111";
const get = (id = ID) => itemLinkRoutes.request(`/${id}`);

describe("GET /i/:id", () => {
  it("404 bei ungültiger ID", async () => {
    expect((await get("x")).status).toBe(404);
  });
  it("angemeldet → Inventar-Detail", async () => {
    session = { user: { id: "u1" } };
    const res = await get();
    expect(res.headers.get("location")).toBe(`/inventory/${ID}`);
  });
  it("anonym + freigegeben → Anfrageseite", async () => {
    session = null;
    lendingFixture = { id: "L1", publicRequestable: true, inventoryItem: { retiredAt: null } };
    expect((await get()).headers.get("location")).toBe("/lend/L1");
  });
  it.each([
    [
      "ausgemustert",
      { id: "L1", publicRequestable: true, inventoryItem: { retiredAt: "2024-01-01" } },
    ],
    [
      "nicht freigegeben",
      { id: "L1", publicRequestable: false, inventoryItem: { retiredAt: null } },
    ],
    ["unbekannt", undefined],
  ])("anonym + %s → Login, identisch, ohne Gegenstandsdaten", async (_n, fx) => {
    session = null;
    lendingFixture = fx;
    const res = await get();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
    expect(await res.text()).toBe("");
  });
});
