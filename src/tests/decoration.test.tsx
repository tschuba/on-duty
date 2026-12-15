import { describe, it, expect, vi, beforeEach } from "vitest";
import { Hono } from "hono";

function chainOf(rows: unknown) {
  const chain: any = Object.assign(Promise.resolve(rows), {
    from: vi.fn(() => chain),
    where: vi.fn(() => chain),
  });
  return chain;
}
vi.mock("../db/index.js", () => ({
  db: { select: vi.fn(() => ({ from: vi.fn(() => chainOf([])) })) },
}));
vi.mock("../lib/inventory.js", () => ({ countOverdueInspections: async () => 0 }));
vi.mock("../lib/events.js", () => ({ countPendingRsvps: async () => 0 }));
vi.mock("../lib/lending.js", () => ({
  countOverdueLoans: async () => 0,
  countOpenLoanRequests: async () => 0,
}));

let mode = "auto";
let failSettings = false;
vi.mock("../lib/settings.js", () => ({
  getSettings: async () => {
    if (failSettings) throw new Error("db down");
    return { decoration: mode };
  },
}));

const { Layout } = await import("../components/layout.js");
const { loadDecoration } = await import("../lib/decoration.js");

beforeEach(() => {
  mode = "auto";
  failSettings = false;
});

const DEC = new Date("2026-12-12T10:00:00Z"); // im Advent
const SUMMER = new Date("2026-06-15T10:00:00Z");

describe("loadDecoration", () => {
  it("liefert Schnee im Zeitraum bei Modus auto", async () => {
    expect(await loadDecoration(DEC)).toBe("snow");
  });
  it("liefert nichts außerhalb des Zeitraums", async () => {
    expect(await loadDecoration(SUMMER)).toBeNull();
  });
  it("liefert nichts bei Modus off, auch im Advent", async () => {
    mode = "off";
    expect(await loadDecoration(DEC)).toBeNull();
  });
  it("wirft nie, wenn die Einstellungen nicht lesbar sind", async () => {
    failSettings = true;
    expect(await loadDecoration(DEC)).toBeNull();
  });
});

const render = async (now: Date | null, user = true) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  if (now) vi.setSystemTime(now);
  try {
    const app = new Hono();
    app.get("/", (c) =>
      c.html(
        <Layout
          user={
            user
              ? ({
                  id: "u1",
                  name: "Test User",
                  email: "t@example.org",
                  permissions: new Set(),
                  disabled: false,
                } as any)
              : undefined
          }
          path="/"
        >
          x
        </Layout>,
      ),
    );
    return await (await app.request("/")).text();
  } finally {
    vi.useRealTimers();
  }
};

describe("Layout — Saison-Dekoration", () => {
  it("rendert Schneedecke, Flocken-Feld, Skript und Nutzer-Schalter im Advent", async () => {
    const html = await render(DEC);
    expect(html).toContain('class="snow-cover"');
    expect(html).toContain('id="snow"');
    expect(html).toContain('src="/js/snow.min.js"');
    expect(html).toContain("data-decoration-toggle");
    expect(html).toContain('localStorage.getItem("decoration")');
  });
  it("blendet die Dekoration für Screenreader aus", async () => {
    const html = await render(DEC);
    expect(html).toMatch(/class="snow-cover" aria-hidden="true"/);
    expect(html).toMatch(/id="snow" aria-hidden="true"/);
  });
  it("rendert nichts außerhalb des Zeitraums", async () => {
    const html = await render(SUMMER);
    for (const s of [
      "snow-cover",
      'id="snow"',
      "snow.min.js",
      "data-decoration-toggle",
      'getItem("decoration")',
    ])
      expect(html).not.toContain(s);
  });
  it("rendert nichts bei Admin-Modus off", async () => {
    mode = "off";
    const html = await render(DEC);
    for (const s of ["snow-cover", 'id="snow"', "snow.min.js", "data-decoration-toggle"])
      expect(html).not.toContain(s);
  });
  it("Login-Seite ohne Nutzer: Schnee ja, Nutzer-Schalter nein", async () => {
    const html = await render(DEC, false);
    expect(html).toContain('id="snow"');
    expect(html).not.toContain("data-decoration-toggle");
  });
});
