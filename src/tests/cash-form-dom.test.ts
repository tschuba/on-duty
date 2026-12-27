// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";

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

async function mount(rows: string) {
  document.body.innerHTML = `
    <form id="cash-form">
      <div id="cash-items-wrap">${rows}</div>
      <p data-cat-warning class="hidden"></p><p data-zero-warning class="hidden"></p>
      <output id="cash-total"></output>
      <input name="bookingDate" value="2026-12-11"><input type="checkbox" name="paid" checked>
      <aside><span data-sum-amount></span><span data-sum-date></span><span data-sum-tags></span><span data-sum-paid></span></aside>
      <div><span data-sum-short></span><span data-sum-amount></span></div>
    </form>
    <script type="application/json" id="cash-form-i18n">${JSON.stringify(L)}</script>`;
  vi.resetModules();
  await import("../browser/cash-form.js");
}
const q = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const refresh = () => q("#cash-form").dispatchEvent(new Event("input", { bubbles: true }));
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
  it("rechnet Positionen mit Vorzeichen und färbt Gesamt, Seitenleiste und mobile Leiste", async () => {
    await mount(row(0, "5") + row(1, "−3"));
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

  it("behandelt einen Betrag ohne Vorzeichen als positiv und ignoriert ungültige Eingaben", async () => {
    await mount(row(0, "4,50") + row(1, "abc"));
    expect(txt("#cash-total")).toBe("4,50 €");
    type(0, "");
    expect(txt("#cash-total")).toBe("0,00 €");
    expect(amounts()[0].norm).toBe("0,00 €");
    expect(hidden("[data-zero-warning]")).toBe(true); // nichts eingegeben: keine Warnung
  });

  it("warnt bei Gesamt 0 und nimmt die Warnung zurück, sobald die Summe nicht mehr 0 ist", async () => {
    await mount(row(0, "5") + row(1, "-5"));
    expect(hidden("[data-zero-warning]")).toBe(false);
    type(1, "-2");
    expect(hidden("[data-zero-warning]")).toBe(true);
  });

  it("zeigt Datum, Kategorien und Zahlstatus in der Zusammenfassung", async () => {
    await mount(row(0, "5", ["Spende"]) + row(1, "-3", ["Material"]));
    expect(txt("[data-sum-tags]")).toBe("Spende, Material");
    expect(txt("[data-sum-short]")).toBe("Spende, Material");
    expect(txt("[data-sum-paid]")).toBe("Bezahlt");
    expect(txt("[data-sum-date]")).toContain("2026");
    q<HTMLInputElement>("[name=paid]").checked = false;
    refresh();
    expect(txt("[data-sum-paid]")).toBe("Offen");
  });

  it("aktualisiert nach einem Klick auf Entfernen/Vorschlag und bei chip:change", async () => {
    await mount(row(0, "5") + row(1, "-3"));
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
  it("markiert nur die Kategorie, die dem Vorzeichen ihrer Position widerspricht", async () => {
    await mount(row(0, "5", ["in"]) + row(1, "5", ["out"]));
    const [a, b] = [...document.querySelectorAll("[data-chip]")];
    expect(a.classList.contains("badge-warning")).toBe(false);
    expect(b.classList.contains("badge-warning")).toBe(true);
    expect(b.querySelector("[data-warn]")).not.toBeNull();
    expect(hidden("[data-cat-warning]")).toBe(false);
    expect(txt("[data-cat-warning]")).toContain(
      "Material ist eine Ausgabe, die Position eine Einnahme",
    );
  });

  it("nimmt die Warnung zurück, sobald das Vorzeichen passt, und lässt freie Kategorien in Ruhe", async () => {
    await mount(row(0, "-5", ["in", "free"]));
    expect(txt("[data-cat-warning]")).toContain(
      "Spende ist eine Einnahme, die Position eine Ausgabe",
    );
    expect(document.querySelectorAll("[data-warn]").length).toBe(1);
    type(0, "5");
    expect(hidden("[data-cat-warning]")).toBe(true);
    expect(document.querySelectorAll("[data-warn]").length).toBe(0);
    expect(document.querySelectorAll(".badge-warning").length).toBe(0);
  });

  it("warnt nicht, solange der Betrag der Position fehlt oder 0 ist", async () => {
    await mount(row(0, "", ["in"]) + row(1, "0", ["out"]));
    expect(hidden("[data-cat-warning]")).toBe(true);
  });

  it("kommt mit Positionen ohne Kategorie-Eingabe zurecht", async () => {
    await mount(`<div data-item><input data-amount value="3"></div>`);
    expect(txt("#cash-total")).toBe("3,00 €");
  });
});

describe("Buchungsmaske: Veranstaltungs-Picker", () => {
  const withPicker = async (newEvent = "") => {
    await mount(row(0, "5"));
    document.querySelector("#cash-form")!.insertAdjacentHTML(
      "beforeend",
      `<div id="cash-event-picker"><div data-picker><input class="picker-input"><button class="picker-clear" hidden></button></div></div>
       <input type="hidden" id="cash-newEvent" value="${newEvent}">`,
    );
    vi.resetModules();
    await import("../browser/cash-form.js");
  };
  const pk = () => q("#cash-event-picker [data-picker]");

  it("übernimmt einen freien Namen bei picker:create und leert ihn bei select/clear", async () => {
    await withPicker();
    q<HTMLInputElement>(".picker-input").value = "  Sommerfest ";
    pk().dispatchEvent(new Event("picker:create"));
    expect(q<HTMLInputElement>("#cash-newEvent").value).toBe("Sommerfest");
    expect(q<HTMLInputElement>(".picker-input").readOnly).toBe(true);
    expect(q<HTMLElement>(".picker-clear").hidden).toBe(false);
    pk().dispatchEvent(new Event("picker:select"));
    expect(q<HTMLInputElement>("#cash-newEvent").value).toBe("");
    q<HTMLInputElement>("#cash-newEvent").value = "x";
    pk().dispatchEvent(new Event("picker:clear"));
    expect(q<HTMLInputElement>("#cash-newEvent").value).toBe("");
  });

  it("zeigt einen bereits gesetzten freien Namen schreibgeschützt an", async () => {
    await withPicker("Herbstfest");
    expect(q<HTMLInputElement>(".picker-input").value).toBe("Herbstfest");
    expect(q<HTMLInputElement>(".picker-input").readOnly).toBe(true);
    expect(q<HTMLElement>(".picker-clear").hidden).toBe(false);
  });
});
