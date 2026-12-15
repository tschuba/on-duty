// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { CashSettingsFields, CashSettingsForm } from "../components/cash-settings-form.js";

const ID = "cs";
const settings = (
  o: Partial<{
    mode: "calendar" | "anniversary" | "custom";
    cutoff: string;
    basis: "paid" | "booked";
  }> = {},
) => ({ mode: "custom" as const, cutoff: "05-15", basis: "paid" as const, ...o });

const added: Array<[EventTarget, string, any]> = [];
for (const t of [document] as EventTarget[]) {
  const orig = t.addEventListener.bind(t);
  t.addEventListener = ((n: string, l: any, o?: any) => {
    added.push([t, n, l]);
    orig(n, l, o);
  }) as any;
}

async function mount(s = settings(), editable = true) {
  added.splice(0).forEach(([t, n, l]) => t.removeEventListener(n, l));
  vi.resetModules();
  document.body.innerHTML = String(<CashSettingsFields settings={s} id={ID} editable={editable} />);
  await import("../browser/fiscal-start.js");
}
const root = () => document.querySelector<HTMLElement>("[data-fiscal-start]")!;
const result = () => document.querySelector<HTMLElement>(`[data-fs-for="${ID}"]`)!;
const summary = () => result().querySelector("[data-fs-summary]")!.textContent!;
const hint = () => result().querySelector<HTMLElement>("[data-fs-hint]")!;
const expand = () => result().querySelector<HTMLElement>("[data-fs-expand]")!;
const day = (m: number, d: number) =>
  document.querySelector<HTMLElement>(`.fs-day[data-m="${m}"][data-d="${d}"]`)!;
const click = (el: Element, detail = 1) =>
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }));
const pick = (m: number, d: number, detail = 1) => {
  const input = day(m, d).querySelector<HTMLInputElement>("input")!;
  input.checked = true;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  click(day(m, d), detail);
};

beforeEach(() => mount());

describe("Kalender: Beginn des Geschäftsjahres", () => {
  it("startet mit gespeicherter Auswahl eingeklappt und zeigt das Ergebnis mit „Ändern“", () => {
    expect(root().hasAttribute("data-collapsed")).toBe(true);
    expect(summary()).toBe("Jedes Geschäftsjahr beginnt am 16. Mai und endet am 15. Mai.");
    expect(expand().classList.contains("hidden")).toBe(false);
    expect(hint().classList.contains("hidden")).toBe(true);
  });

  it("klappt nach einem Mausklick sofort zu und nennt das neue Ergebnis", () => {
    click(expand());
    expect(root().hasAttribute("data-collapsed")).toBe(false);
    expect(expand().classList.contains("hidden")).toBe(true);
    pick(7, 4);
    expect(root().hasAttribute("data-collapsed")).toBe(true);
    expect(summary()).toBe("Jedes Geschäftsjahr beginnt am 4. Juli und endet am 3. Juli.");
    expect(document.activeElement).toBe(expand());
  });

  it("bleibt bei Tastatur-Auswahl (kein Klick, detail 0) offen", () => {
    click(expand());
    pick(8, 1, 0);
    expect(root().hasAttribute("data-collapsed")).toBe(false);
    expect(summary()).toContain("1. August");
  });

  it("„Ändern“ öffnet den Kalender wieder und fokussiert die Auswahl", () => {
    click(expand());
    expect(root().hasAttribute("data-collapsed")).toBe(false);
    expect(document.activeElement).toBe(document.querySelector("input[name=start]:checked"));
  });

  it("zeigt den Schaltjahr-Hinweis nur bei Start am 1. März", () => {
    click(expand());
    pick(3, 1);
    expect(hint().classList.contains("hidden")).toBe(false);
    expect(summary()).toBe("Jedes Geschäftsjahr beginnt am 1. März und endet am 28. Februar.");
    click(expand());
    pick(5, 16);
    expect(hint().classList.contains("hidden")).toBe(true);
  });

  it("markiert den letzten Tag und setzt Monatsmarken nur bei verschiedenen Monaten", () => {
    const tag = (m: number) =>
      document.querySelector(`[data-month="${m}"] [data-tag]`)!.textContent;
    // 16. Mai bis 15. Mai: Start und Ende im selben Monat, keine Marke
    expect(day(5, 15).className).toContain("ring-primary");
    expect(tag(5)).toBe("");
    // 1. Januar bis 31. Dezember: verschiedene Monate, „Beginn“ und „Ende“
    click(expand());
    pick(1, 1);
    expect(day(12, 31).className).toContain("ring-primary");
    expect(tag(1)).toBe("Beginn");
    expect(tag(12)).toBe("Ende");
  });

  it("klappt ohne Auswahl und bei gesperrter Bearbeitung nicht ein", async () => {
    await mount(settings({ mode: "calendar", cutoff: "" }));
    expect(root().hasAttribute("data-collapsed")).toBe(false);
    expect(summary()).toBe("Wähle den Tag, an dem das Geschäftsjahr beginnt.");
    await mount(settings(), false);
    expect(root().hasAttribute("data-collapsed")).toBe(false);
  });
});

describe("Kalender: schmale Ansicht (Monatsblatt)", () => {
  beforeEach(() => {
    root().setAttribute("data-narrow", "");
    click(expand());
    // Neuzeichnen über eine Änderung der Auswahl
    pick(5, 16, 0);
  });
  const sheet = () => root().querySelector<HTMLElement>("[data-sheet]")!;

  it("zeigt das Monatsblatt des gewählten Monats und blättert", () => {
    expect(sheet().querySelectorAll("[data-day]").length).toBe(31);
    click(sheet().querySelector("[data-nav='1']")!);
    expect(sheet().querySelectorAll("[data-day]").length).toBe(30); // Juni
    click(sheet().querySelector("[data-nav='-1']")!);
    click(sheet().querySelector("[data-nav='-1']")!);
    expect(sheet().querySelectorAll("[data-day]").length).toBe(30); // April
  });

  it("wählt einen Tag im Blatt, klappt zu und springt zurück zur Auswahl", () => {
    click(sheet().querySelector("[data-nav='1']")!);
    click(sheet().querySelector("[data-day='10']")!);
    expect(root().querySelector<HTMLInputElement>("input[name=start]:checked")!.value).toBe(
      "06-10",
    );
    expect(root().hasAttribute("data-collapsed")).toBe(true);
  });

  it("öffnet die Monatsauswahl und wechselt den Monat", () => {
    click(sheet().querySelector("[data-pick]")!);
    click(sheet().querySelector("[data-month-pick='2']")!);
    expect(sheet().querySelectorAll("[data-day]").length).toBe(28);
    expect(sheet().querySelector("[data-jump]")).toBeTruthy();
    click(sheet().querySelector("[data-jump]")!);
    expect(sheet().querySelectorAll("[data-day]").length).toBe(31);
  });
});

describe("Einstellungsformular", () => {
  it("rendert Karten, Kalender und die Kassengrundlage; gesperrt ohne Bearbeitungsrecht", () => {
    const html = String(<CashSettingsForm settings={settings()} back="/cash" editable={false} />);
    expect(html).toContain("Eigener Stichtag");
    expect(html).toContain('name="basis"');
    expect(html).toContain("disabled");
    expect(html).not.toContain(">Speichern<");
  });

  it("zeigt Speichern und den Hinweis zum laufenden Jahr, wenn bearbeitbar", () => {
    const year = { label: "2026", startDate: "2026-05-16", endDate: "2027-05-15", basis: "paid" };
    const html = String(
      <CashSettingsForm
        settings={settings({ mode: "calendar", cutoff: "" })}
        year={year}
        next="2027"
        back="/cash"
      />,
    );
    expect(html).toContain("Speichern");
    expect(html).toContain("2026");
  });

  it("nennt beim Jubiläums-Stichtag das eingefrorene Datum", () => {
    const html = String(
      <CashSettingsFields settings={settings({ mode: "anniversary", cutoff: "03-31" })} id="x" />,
    );
    expect(html).toContain("31. März");
  });
});
