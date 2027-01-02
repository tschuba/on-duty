import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";

vi.mock("../db/index.js", () => ({ db: {} }));
// Layout zieht Zähler aus der DB; hier zählt nur der Seiteninhalt.
vi.mock("../components/layout.js", () => ({
  Layout: ({ children }: { children?: unknown }) => <main>{children as never}</main>,
}));

let perms: string[] = [];
vi.mock("../middleware/auth.js", () => ({
  requireAuth: () => async (c: any, next: () => Promise<void>) => {
    c.set("user", {
      id: "u1",
      name: "Tina Test",
      permissions: new Set(perms),
      memberScope: undefined,
    });
    await next();
  },
}));

const loaders = {
  own: [] as any[],
  tiles: [] as any[],
  notes: [] as any[],
  linked: false,
};
vi.mock("../lib/home.js", async (orig) => ({
  ...(await orig<typeof import("../lib/home.js")>()),
  hasLinkedPerson: async () => loaders.linked,
  loadOwnTasks: async () => loaders.own,
  loadTaskTiles: async () => loaders.tiles,
  loadSystemNotes: async () => loaders.notes,
  loadUpcomingEvents: async () => [],
  loadUpcomingAnniversaries: async () => [],
  loadStats: async () => [],
}));

const { homeRoutes } = await import("../routes/home.js");
const app = new Hono().route("/", homeRoutes);
const get = async (path = "/") => (await app.request(path)).text();

beforeEach(() => {
  perms = [];
  loaders.own = [];
  loaders.tiles = [];
  loaders.notes = [];
  loaders.linked = false;
});

describe("Startseite: Rechte", () => {
  it("ohne Rechte: Hinweis, keine Schnellaktionen, keine Aufgaben, keine Kennzahlen", async () => {
    const html = await get();
    expect(html).toContain("Hallo Tina");
    expect(html).toContain("noch keine Bereiche freigeschaltet");
    expect(html).not.toContain("Schnellaktionen");
    expect(html).not.toContain("Aufgaben");
    expect(html).toContain('hx-get="/home/soon"');
    expect(html).not.toContain('hx-get="/home/stats"');
  });

  it("nur Verleih: nur diese Schnellaktion, Kennzahlen werden nachgeladen", async () => {
    perms = ["lending:read", "lending:manage"];
    const html = await get();
    expect(html).toContain("/inventory/lending/loans/new");
    expect(html).not.toContain("/members/new");
    expect(html).not.toContain("/donations/new");
    expect(html).toContain('hx-get="/home/stats"');
    expect(html).toContain("Alles erledigt");
  });

  it("Aufgabenquelle ohne offene Punkte: Alles erledigt; mit Punkten nicht", async () => {
    perms = ["applications:read"];
    expect(await get()).toContain("Alles erledigt");
    loaders.tiles = [
      {
        label: "Offene Anträge",
        value: 1,
        detail: "",
        href: "/members?status=requested",
        tone: "warn",
      },
    ];
    const html = await get();
    expect(html).not.toContain("Alles erledigt");
    expect(html).toContain("Offene Anträge");
  });

  it("eigene Aufgaben zählen als Quelle, auch ohne Vereinsrechte", async () => {
    loaders.own = [{ title: "Gerät zurückgeben", detail: "", tone: "err" }];
    const html = await get();
    expect(html).toContain("Gerät zurückgeben");
    // Rechte fehlen trotzdem: der Hinweis bleibt, die eigene Aufgabe steht aber daneben.
    expect(html).toContain("noch keine Bereiche freigeschaltet");
  });

  it("Mitglied mit verknüpfter Person und ohne offene Aufgabe sieht „Alles erledigt“", async () => {
    expect(await get()).not.toContain("Alles erledigt");
    loaders.linked = true;
    expect(await get()).toContain("Alles erledigt");
  });

  it("Fragment /home/soon liefert den Block Demnächst", async () => {
    perms = ["members:read"];
    expect(await get("/home/soon")).toContain("Demnächst");
  });
});
