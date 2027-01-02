// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { OpenCashWizard } from "../components/open-cash-wizard.js";

const settings = { mode: "calendar" as const, cutoff: "", basis: "paid" as const };
// Der Server belegt das Datum mit "heute" vor; data-today muss dasselbe Datum tragen, sonst gilt es als Zukunft.
const TODAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: process.env.APP_TIMEZONE ?? "Europe/Berlin",
}).format(new Date());
// Morgen (Zukunft) relativ zu heute, damit der Test nicht mit dem Kalender altert.
const TOMORROW = new Date(`${TODAY}T12:00:00Z`);
TOMORROW.setUTCDate(TOMORROW.getUTCDate() + 1);
const FUTURE = TOMORROW.toISOString().slice(0, 10);

const added: Array<[EventTarget, string, any]> = [];
const orig = document.addEventListener.bind(document);
document.addEventListener = ((n: string, l: any, o?: any) => {
  added.push([document, n, l]);
  orig(n, l, o);
}) as any;

async function mount(error?: { field?: any; message: string }) {
  added.splice(0).forEach(([t, n, l]) => t.removeEventListener(n, l));
  vi.resetModules();
  document.body.innerHTML = String(<OpenCashWizard settings={settings} error={error} />);
  document.querySelector("[data-open-wizard]")!.setAttribute("data-today", TODAY);
  await import("../browser/open-cash.js");
}
const q = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const pane = (i: number) => q(`[data-pane="${i}"]`);
const hidden = (el: Element) => el.classList.contains("hidden");
const click = (el: Element) =>
  el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
const choose = (name: string, value: string) => {
  const r = document.querySelector<HTMLInputElement>(`input[name=${name}][value="${value}"]`)!;
  r.checked = true;
  r.dispatchEvent(new Event("change", { bubbles: true }));
};
const setDate = (v: string) => {
  const d = q<HTMLInputElement>("[data-date]");
  d.value = v;
  d.dispatchEvent(new Event("change", { bubbles: true }));
};
const setAmount = (v: string) => {
  const a = q<HTMLInputElement>("[data-amount]");
  a.value = v;
  a.dispatchEvent(new Event("input", { bubbles: true }));
};
const next = () => click(q("[data-wz-next]"));

beforeEach(() => mount());

describe("Kasse eröffnen: Assistent", () => {
  it("zeigt zuerst nur Schritt 1 und blendet Zurück aus", () => {
    expect(hidden(pane(0))).toBe(false);
    expect(hidden(pane(1))).toBe(true);
    expect(hidden(pane(2))).toBe(true);
    expect(q("[data-back]").classList.contains("invisible")).toBe(true);
  });

  it("verlangt in Schritt 1 eine Wahl und weiter erst danach", () => {
    next();
    expect(q("[data-err=mode]").textContent).not.toBe("");
    expect(hidden(pane(0))).toBe(false);
    choose("mode", "calendar");
    next();
    expect(hidden(pane(1))).toBe(false);
  });

  it("verlangt bei „Eigener Stichtag“ einen Beginn", () => {
    choose("mode", "custom");
    next();
    expect(hidden(pane(0))).toBe(false);
    expect(q("[data-err=mode]").textContent).not.toBe("");
    choose("start", "05-16");
    next();
    expect(hidden(pane(1))).toBe(false);
    expect(document.querySelector<HTMLInputElement>("input[name=cutoff]")!.value).toBe("05-15");
  });

  it("verlangt in Schritt 2 die Grundlage", () => {
    choose("mode", "calendar");
    next();
    next();
    expect(q("[data-err=basis]").textContent).not.toBe("");
    choose("basis", "paid");
    next();
    expect(hidden(pane(2))).toBe(false);
  });

  it("sperrt „Kasse eröffnen“ bis ein Anfangsbestand eingegeben ist, auch 0", () => {
    choose("mode", "calendar");
    next();
    choose("basis", "booked");
    next();
    expect(q<HTMLButtonElement>("[data-submit]").disabled).toBe(true);
    expect(hidden(q("[data-lock-hint]"))).toBe(false);
    setAmount("0");
    expect(q<HTMLButtonElement>("[data-submit]").disabled).toBe(false);
    expect(hidden(q("[data-lock-hint]"))).toBe(true);
    setAmount("12,3x");
    expect(q("[data-err=amount]").textContent).not.toBe("");
    expect(q<HTMLButtonElement>("[data-submit]").disabled).toBe(true);
    setAmount("1.234,50");
    expect(q<HTMLButtonElement>("[data-submit]").disabled).toBe(false);
  });

  it("lehnt ein Datum in der Zukunft ab und setzt den Betrag bei neuem Datum zurück", () => {
    choose("mode", "calendar");
    next();
    choose("basis", "paid");
    next();
    setAmount("10");
    setDate("2026-12-01");
    expect(q<HTMLInputElement>("[data-amount]").value).toBe("");
    setDate(FUTURE);
    expect(q("[data-err=date]").textContent).not.toBe("");
    expect(q("[data-date]").classList.contains("input-error")).toBe(true);
  });

  it("zeigt die Zusammenfassung und das erste Geschäftsjahr", () => {
    choose("mode", "custom");
    choose("start", "05-16");
    next();
    choose("basis", "paid");
    next();
    setDate("2026-12-01");
    expect(q("[data-sum=mode]").textContent).toContain("16. Mai");
    expect(q("[data-sum=basis]").textContent).not.toBe("");
    expect(q("[data-year-preview]").textContent).toContain("01.12.2026");
    expect(q("[data-year-preview]").textContent).toContain("15.05.2027");
  });

  it("springt über „Ändern“ in der Zusammenfassung zurück", () => {
    choose("mode", "calendar");
    next();
    choose("basis", "paid");
    next();
    click(q('[data-pane="2"] [data-goto="0"]'));
    expect(hidden(pane(0))).toBe(false);
  });

  it("geht mit „Zurück“ einen Schritt zurück", () => {
    choose("mode", "calendar");
    next();
    click(q("[data-back]"));
    expect(hidden(pane(0))).toBe(false);
  });

  it("verhindert das Absenden mit fehlenden Angaben und springt zum Schritt", () => {
    const form = q<HTMLFormElement>("[data-wizard-form]");
    const e = new Event("submit", { cancelable: true, bubbles: true });
    form.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(hidden(q("[data-flash-client]"))).toBe(false);
  });

  it("sendet mit vollständigen Angaben und sperrt danach die Schaltfläche", () => {
    choose("mode", "calendar");
    next();
    choose("basis", "paid");
    next();
    setAmount("5");
    const e = new Event("submit", { cancelable: true, bubbles: true });
    q<HTMLFormElement>("[data-wizard-form]").dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(q<HTMLButtonElement>("[data-submit]").disabled).toBe(true);
    expect(q("[data-submit]").innerHTML).toContain("loading");
  });

  it("öffnet nach einem Serverfehler den betroffenen Schritt", async () => {
    await mount({ field: "amount", message: "Fehler" });
    expect(hidden(pane(2))).toBe(false);
    expect(hidden(q("[data-flash]"))).toBe(false); // Serverfehler bleibt sichtbar ...
    choose("mode", "calendar");
    expect(hidden(q("[data-flash]"))).toBe(true); // ... bis der Nutzer etwas ändert
  });
});
