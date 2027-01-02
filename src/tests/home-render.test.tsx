import { describe, expect, it, vi } from "vitest";

vi.mock("../db/index.js", () => ({ db: {} }));

const { TasksSection, SoonSection, StatsSection } = await import("../routes/home.js");
const { buildTaskLayout } = await import("../lib/home.js");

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
    expect(html).toContain("Verein");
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
    expect(solo).toContain("Antwort offen");
    expect(solo).not.toContain("Jubiläen (30 Tage)");
    const both = await render(
      <SoonSection
        events={ev}
        anniversaries={[
          { memberId: "m", name: "Huber, Max", kind: "Dienst", years: 25, date: "2027-02-01" },
        ]}
        tz="Europe/Berlin"
      />,
    );
    expect(both).toContain("lg:col-span-2");
    expect(both).toContain("Huber, Max");
    expect(both).toContain("Dienst · 25 Jahre");
  });

  it("Übersicht erst ab zwei Kennzahlen, einklappbar mit eigenem Schlüssel", async () => {
    const stat = (key: string) => ({ key, label: key, value: "1", detail: "", href: "/" });
    expect(await render(<StatsSection stats={[stat("a")]} />)).toBe("");
    const html = await render(<StatsSection stats={[stat("a"), stat("b")]} />);
    expect(html).toContain('data-key="home_statsVisible"');
  });
});
