import { describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", () => ({ db: {} }));

const { TasksSection, SoonSection, StatsSection } = await import("../routes/home.js");
const { buildTaskLayout } = await import("../lib/home.js");

const item = (title: string) => ({ title, detail: "", tone: "info" as const });
const render = async (node: unknown) =>
  String(await (node as { toString(): Promise<string> | string }).toString());

describe("Startseite: Blöcke", () => {
  it("Aufgaben ohne Quelle rendern nichts", async () => {
    const html = await render(
      <TasksSection
        layout={buildTaskLayout({ hasSource: false, own: [], tiles: [], notes: [] })}
      />,
    );
    expect(html).toBe("");
  });

  it("Aufgabe mit offenem Termin: Link und Antwort-Buttons nebeneinander, Buttons nicht im Link", async () => {
    const layout = buildTaskLayout({
      hasSource: true,
      own: [
        {
          title: "Antwort fehlt",
          detail: "Termin am 15.01.",
          href: "/events/e1",
          tone: "info",
          rsvpEventId: "e1",
        },
      ],
      tiles: [],
      notes: [],
    });
    const html = await render(<TasksSection layout={layout} />);
    expect(html).toContain('hx-post="/events/e1/rsvp/quick"');
    expect(html).toContain('name="status" value="yes"');
    expect(html).toContain('name="status" value="no"');
    const link = html.match(/<a [^>]*href="\/events\/e1"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? "";
    expect(link).toContain("Antwort fehlt");
    expect(link).not.toContain("<button");
  });

  it("Leerzustand „Alles erledigt“", async () => {
    const html = await render(
      <TasksSection layout={buildTaskLayout({ hasSource: true, own: [], tiles: [], notes: [] })} />,
    );
    expect(html).toContain("Alles erledigt");
  });

  it("Aufgaben: Zahl neutral, Dringlichkeit als linker Rand, Kachel verlinkt", async () => {
    const layout = buildTaskLayout({
      hasSource: true,
      own: [
        {
          title: "Gerät zurückgeben",
          detail: "Überfällig",
          href: "/inventory/lending",
          tone: "err",
        },
      ],
      tiles: [
        {
          label: "Offene Anträge",
          value: 3,
          detail: "Zu entscheiden",
          href: "/members?status=requested",
          tone: "warn",
        },
        {
          label: "Prüfungen überfällig",
          value: 2,
          detail: "",
          href: "/inventory/inspections",
          tone: "err",
        },
        { label: "Neue Nutzer", value: 1, detail: "", href: "/admin/users", tone: "warn" },
      ],
      notes: [],
    });
    const html = await render(<TasksSection layout={layout} />);
    expect(html).toContain("Für mich");
    expect(html).toContain("Für den Verein");
    expect(html).toContain("border-l-error");
    expect(html).toContain("border-l-warning");
    expect(html).toContain('href="/members?status=requested"');
    expect(html).not.toContain("text-warning");
    expect(html).not.toContain("text-error");
  });

  it("Demnächst: ohne Jubiläen volle Breite, mit Jubiläen Spalte daneben", async () => {
    const ev = [
      {
        id: "e1",
        title: "Übung",
        startsAt: new Date("2027-01-16T18:00:00Z"),
        allDay: false,
        location: "Gerätehaus",
        isPublic: false,
        rsvp: "open" as const,
      },
    ];
    const solo = await render(<SoonSection events={ev} anniversaries={[]} tz="Europe/Berlin" />);
    expect(solo).toContain("lg:col-span-3");
    expect(solo).toContain("Noch keine Antwort");
    expect(solo).not.toContain("Jubiläen im nächsten Monat");
    const both = await render(
      <SoonSection
        events={ev}
        anniversaries={[
          {
            memberId: "m",
            name: "Huber, Max",
            kind: "Dienst",
            type: "service" as const,
            years: 25,
            date: "2027-02-01",
          },
        ]}
        tz="Europe/Berlin"
      />,
    );
    expect(both).toContain("lg:col-span-2");
    expect(both).toContain("Huber, Max");
    expect(both).toContain("25 Jahre Dienst");
    expect(both).toContain("icon-[tabler--shield]");
    expect(both).toContain('aria-label="Dienst"');
  });

  it("Jubiläen: Icon nach Art", async () => {
    const a = (type: "service" | "membership" | "both", kind: string) => ({
      memberId: "m",
      name: kind,
      kind,
      type,
      years: 10,
      date: "2027-02-01",
    });
    const html = await render(
      <SoonSection
        events={[]}
        anniversaries={[a("membership", "Mitgliedschaft"), a("both", "Dienst + Mitgliedschaft")]}
        tz="Europe/Berlin"
      />,
    );
    expect(html).toContain("icon-[tabler--users]");
    expect(html).toContain("icon-[tabler--award]");
    expect(html).not.toContain("icon-[tabler--shield]");
  });

  it("Teilausfall: Hinweis über der Liste, sonst keiner", async () => {
    const base = { hasSource: true, own: [item("a")], tiles: [], notes: [] };
    expect(
      await render(<TasksSection layout={buildTaskLayout({ ...base, failed: true })} />),
    ).toContain("Nicht alle Aufgaben konnten geladen werden");
    expect(await render(<TasksSection layout={buildTaskLayout(base)} />)).not.toContain(
      "Nicht alle Aufgaben",
    );
  });

  it("Übersicht erst ab zwei Kennzahlen, einklappbar mit eigenem Schlüssel", async () => {
    const stat = (key: string) => ({ key, label: key, value: "1", detail: "", href: "/" });
    expect(await render(<StatsSection stats={[stat("a")]} />)).toBe("");
    const html = await render(<StatsSection stats={[stat("a"), stat("b")]} />);
    expect(html).toContain('data-key="home_statsVisible"');
  });
});
