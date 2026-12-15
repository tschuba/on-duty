// @vitest-environment happy-dom
import { describe, it, expect, beforeEach } from "vitest";

// Nur das Formularskript der Buchungsmaske; DB und Auth werden beim Import der Routen nicht gebraucht.
process.env.ORG_NAME = "Test";
process.env.OIDC_APP_URL = "http://localhost:3000";
process.env.BETTER_AUTH_SECRET = "test-secret";
const { SUMMARY_SCRIPT } = await import("../routes/cash.js");

const L = {
  income: "Einnahme",
  expense: "Ausgabe",
  paid: "Bezahlt",
  open: "Offen",
  catSign: "{name} ist eine {kind}, die Position eine {other}.",
};
const presets = JSON.stringify([
  { key: "in", label: "Spende", direction: "income" },
  { key: "out", label: "Material", direction: "expense" },
  { key: "free", label: "Frei", direction: null },
]);

const row = (i: number, amount: string, chips: string[] = []) => `
  <div data-item>
    <input data-amount name="amount_${i}" value="${amount}">
    <div data-chip-input data-presets='${presets}'>${chips.map((c) => `<span data-chip="${c}" data-label="${c}" class="badge"></span>`).join("")}</div>
  </div>`;

function mount(rows: string) {
  document.body.innerHTML = `
    <form id="cash-form">
      <div id="cash-items-wrap">${rows}</div>
      <p data-cat-warning class="hidden"></p><p data-zero-warning class="hidden"></p>
      <output id="cash-total"></output>
      <input name="bookingDate" value="2026-12-11"><input type="checkbox" name="paid" checked>
      <aside><span data-sum-amount></span><span data-sum-date></span><span data-sum-tags></span><span data-sum-paid></span></aside>
      <div><span data-sum-short></span><span data-sum-amount></span></div>
    </form>`;
  new Function(SUMMARY_SCRIPT(JSON.stringify(L)))();
}
const q = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const refresh = () => (window as any).cashSummary();
const type = (n: number, v: string) => {
  document.querySelectorAll<HTMLInputElement>("[data-amount]")[n].value = v;
  refresh();
};
const txt = (s: string) => q(s).textContent!.replace(/\s/g, " ");
const amounts = () =>
  [...document.querySelectorAll("[data-sum-amount]")].map((a) =>
    Object.assign(a, { norm: a.textContent!.replace(/\s/g, " ") }),
  );
const hidden = (s: string) => q(s).classList.contains("hidden");

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("Buchungsmaske: Summe mit Vorzeichen", () => {
  it("rechnet Positionen mit Vorzeichen und färbt Gesamt, Seitenleiste und mobile Leiste", () => {
    mount(row(0, "5") + row(1, "−3"));
    expect(txt("#cash-total")).toBe("2,00 €");
    expect(q("#cash-total").classList.contains("text-success")).toBe(true);
    expect(amounts().map((a) => a.norm)).toEqual(["+2,00 €", "+2,00 €"]);
    expect(amounts().every((a) => a.classList.contains("text-success"))).toBe(true);
    type(1, "-8");
    expect(txt("#cash-total")).toBe("-3,00 €");
    expect(q("#cash-total").classList.contains("text-error")).toBe(true);
    expect(q("#cash-total").classList.contains("text-success")).toBe(false);
    expect(amounts().map((a) => a.norm)).toEqual(["−3,00 €", "−3,00 €"]);
    expect(amounts().every((a) => a.classList.contains("text-error"))).toBe(true);
  });

  it("behandelt einen Betrag ohne Vorzeichen als positiv und ignoriert ungültige Eingaben", () => {
    mount(row(0, "4,50") + row(1, "abc"));
    expect(txt("#cash-total")).toBe("4,50 €");
    type(0, "");
    expect(txt("#cash-total")).toBe("0,00 €");
    expect(amounts()[0].norm).toBe("0,00 €");
    expect(hidden("[data-zero-warning]")).toBe(true); // nichts eingegeben: keine Warnung
  });

  it("warnt bei Gesamt 0 und nimmt die Warnung zurück, sobald die Summe nicht mehr 0 ist", () => {
    mount(row(0, "5") + row(1, "-5"));
    expect(hidden("[data-zero-warning]")).toBe(false);
    type(1, "-2");
    expect(hidden("[data-zero-warning]")).toBe(true);
  });

  it("zeigt Datum, Kategorien und Zahlstatus in der Zusammenfassung", () => {
    mount(row(0, "5", ["Spende"]) + row(1, "-3", ["Material"]));
    expect(txt("[data-sum-tags]")).toBe("Spende, Material");
    expect(txt("[data-sum-short]")).toBe("Spende, Material");
    expect(txt("[data-sum-paid]")).toBe("Bezahlt");
    expect(txt("[data-sum-date]")).toContain("2026");
    q<HTMLInputElement>("[name=paid]").checked = false;
    refresh();
    expect(txt("[data-sum-paid]")).toBe("Offen");
  });

  it("aktualisiert nach einem Klick auf Entfernen/Vorschlag und bei chip:change", async () => {
    mount(row(0, "5") + row(1, "-3"));
    const rm = document.createElement("button");
    rm.className = "chip-remove";
    q("#cash-form").appendChild(rm);
    document.querySelectorAll<HTMLInputElement>("[data-amount]")[1].value = "-1";
    rm.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 5));
    expect(txt("#cash-total")).toBe("4,00 €");
    document.querySelectorAll<HTMLInputElement>("[data-amount]")[1].value = "-2";
    q("#cash-form").dispatchEvent(new Event("chip:change"));
    expect(txt("#cash-total")).toBe("3,00 €");
  });
});

describe("Buchungsmaske: Kategorie mit fester Art je Position", () => {
  it("markiert nur die Kategorie, die dem Vorzeichen ihrer Position widerspricht", () => {
    mount(row(0, "5", ["in"]) + row(1, "5", ["out"]));
    const [a, b] = [...document.querySelectorAll("[data-chip]")];
    expect(a.classList.contains("badge-warning")).toBe(false);
    expect(b.classList.contains("badge-warning")).toBe(true);
    expect(b.querySelector("[data-warn]")).not.toBeNull();
    expect(hidden("[data-cat-warning]")).toBe(false);
    expect(txt("[data-cat-warning]")).toContain(
      "Material ist eine Ausgabe, die Position eine Einnahme",
    );
  });

  it("nimmt die Warnung zurück, sobald das Vorzeichen passt, und lässt freie Kategorien in Ruhe", () => {
    mount(row(0, "-5", ["in", "free"]));
    expect(txt("[data-cat-warning]")).toContain(
      "Spende ist eine Einnahme, die Position eine Ausgabe",
    );
    expect(document.querySelectorAll("[data-warn]").length).toBe(1);
    type(0, "5");
    expect(hidden("[data-cat-warning]")).toBe(true);
    expect(document.querySelectorAll("[data-warn]").length).toBe(0);
    expect(document.querySelectorAll(".badge-warning").length).toBe(0);
  });

  it("warnt nicht, solange der Betrag der Position fehlt oder 0 ist", () => {
    mount(row(0, "", ["in"]) + row(1, "0", ["out"]));
    expect(hidden("[data-cat-warning]")).toBe(true);
  });

  it("kommt mit Positionen ohne Kategorie-Eingabe zurecht", () => {
    mount(`<div data-item><input data-amount value="3"></div>`);
    expect(txt("#cash-total")).toBe("3,00 €");
  });
});
