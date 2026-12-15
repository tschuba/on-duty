// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

const added: Array<[EventTarget, string, any]> = [];
for (const t of [document, window] as EventTarget[]) {
  const orig = t.addEventListener.bind(t);
  t.addEventListener = ((n: string, l: any, o?: any) => {
    added.push([t, n, l]);
    orig(n, l, o);
  }) as any;
}

const SHELL = (toggle = true) => `
  <div class="snow-cover"><svg preserveAspectRatio="none"><path id="snow-cover-path"></path></svg></div>
  <div id="snow"></div>
  ${toggle ? '<input type="checkbox" data-decoration-toggle checked>' : ""}`;

async function mount({ width = 1200, toggle = true } = {}) {
  added.splice(0).forEach(([t, n, l]) => t.removeEventListener(n, l));
  vi.resetModules();
  document.body.innerHTML = SHELL(toggle);
  const cover = document.querySelector<HTMLElement>(".snow-cover")!;
  Object.defineProperty(cover, "clientWidth", { value: width, configurable: true });
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
  await import("../browser/snow.js");
}
const flakes = () => [...document.querySelectorAll<HTMLElement>(".snow-flake")];
const pathD = () => document.getElementById("snow-cover-path")!.getAttribute("d")!;

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.snowPaused;
  delete document.documentElement.dataset.decoration;
});

describe("Schneefall (Browser)", () => {
  it("erzeugt 28 Flocken am Desktop und 16 auf kleinen Displays", async () => {
    await mount({ width: 1200 });
    expect(flakes()).toHaveLength(28);
    await mount({ width: 500 });
    expect(flakes()).toHaveLength(16);
  });

  it("gibt jeder Flocke Größe, Dauer und Position als CSS-Variablen", async () => {
    await mount();
    for (const f of flakes()) {
      for (const v of ["--x", "--s", "--o", "--d", "--dl", "--sw", "--a"])
        expect(f.style.getPropertyValue(v), v).not.toBe("");
      expect(parseFloat(f.style.getPropertyValue("--s"))).toBeLessThanOrEqual(8);
      expect(parseFloat(f.style.getPropertyValue("--o"))).toBeLessThanOrEqual(0.95);
    }
  });

  it("zeichnet die Kante der Decke über die Breite hinaus, geschlossen und mit Viewbox", async () => {
    await mount({ width: 900 });
    const d = pathD();
    expect(d.startsWith("M-10 0V")).toBe(true);
    expect(d.endsWith("V0Z")).toBe(true);
    expect(document.querySelector("svg")!.getAttribute("viewBox")).toBe("0 0 900 32");
    // Endpunkt jedes Segments (C: letzte zwei Zahlen, A: letzte zwei Zahlen); der größte x-Wert muss hinter dem Rand liegen.
    const ends = [...d.matchAll(/[CA]([^CAV]*)/g)]
      .map((m) => m[1].trim().split(/[ ,]+/).map(Number))
      .map((n) => n[n.length - 2]);
    expect(Math.max(...ends)).toBeGreaterThanOrEqual(900);
  });

  it("enthält Wellen (C) und Bögen (A)", async () => {
    await mount({ width: 1600 });
    expect(pathD()).toContain("C");
    expect(pathD()).toContain("A");
  });

  it("ist bei gleicher Breite stabil (fester Startwert)", async () => {
    await mount({ width: 1000 });
    const a = pathD();
    await mount({ width: 1000 });
    expect(pathD()).toBe(a);
  });

  it("pausiert im Hintergrund-Tab und läuft danach weiter", async () => {
    await mount();
    let hidden = true;
    Object.defineProperty(document, "hidden", { get: () => hidden, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect("snowPaused" in document.documentElement.dataset).toBe(true);
    hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    expect("snowPaused" in document.documentElement.dataset).toBe(false);
  });

  it("setzt den Nutzer-Schalter nach dem Opt-out auf aus", async () => {
    localStorage.setItem("decoration", "off");
    await mount();
    expect(document.querySelector<HTMLInputElement>("[data-decoration-toggle]")!.checked).toBe(
      false,
    );
  });

  it("lässt den Schalter ohne Opt-out an", async () => {
    await mount();
    expect(document.querySelector<HTMLInputElement>("[data-decoration-toggle]")!.checked).toBe(
      true,
    );
  });

  it("läuft auch ohne Nutzer-Schalter (Login-Seite)", async () => {
    await mount({ toggle: false });
    expect(flakes()).toHaveLength(28);
  });
});

describe("Nutzer-Schalter (Inline-Handler aus Layout)", () => {
  // Der Handler steht inline im Layout-Markup; hier wird genau dieses Markup ausgeführt.
  it("schreibt Opt-out und Marker und nimmt sie wieder zurück", async () => {
    vi.resetModules();
    vi.doMock("../lib/decoration.js", () => ({ loadDecoration: async () => "snow" }));
    vi.doMock("../lib/settings.js", () => ({ getSettings: async () => ({ decoration: "auto" }) }));
    vi.doMock("../db/index.js", () => ({
      db: {
        select: vi.fn(() => ({
          from: vi.fn(() =>
            Object.assign(Promise.resolve([]), { where: vi.fn(() => Promise.resolve([])) }),
          ),
        })),
      },
    }));
    vi.doMock("../lib/inventory.js", () => ({ countOverdueInspections: async () => 0 }));
    vi.doMock("../lib/events.js", () => ({ countPendingRsvps: async () => 0 }));
    vi.doMock("../lib/lending.js", () => ({
      countOverdueLoans: async () => 0,
      countOpenLoanRequests: async () => 0,
    }));
    const { Hono } = await import("hono");
    const { Layout } = await import("../components/layout.js");
    const app = new Hono();
    app.get("/", (c) =>
      c.html(
        <Layout
          user={
            {
              id: "u",
              name: "T U",
              email: "t@e.org",
              permissions: new Set(),
              disabled: false,
            } as any
          }
          path="/"
        >
          x
        </Layout>,
      ),
    );
    const html = await (await app.request("/")).text();
    const handler = html
      .match(/data-decoration-toggle[^>]*onchange="([^"]*)"/)![1]
      .replace(/&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&");

    document.body.innerHTML = '<input type="checkbox" id="t" checked>';
    const box = document.getElementById("t") as HTMLInputElement;
    const fire = () => new Function(handler).call(box);

    box.checked = false;
    fire();
    expect(localStorage.getItem("decoration")).toBe("off");
    expect(document.documentElement.dataset.decoration).toBe("off");

    box.checked = true;
    fire();
    expect(localStorage.getItem("decoration")).toBeNull();
    expect(document.documentElement.dataset.decoration).toBe("");
  });
});
