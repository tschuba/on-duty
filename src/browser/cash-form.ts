// Buchungsmaske (EntryForm in src/routes/cash.tsx): Summe mit Vorzeichen, Zusammenfassung (Seitenleiste und mobile Leiste),
// Warnungen (Kategorie mit fester Art widerspricht dem Vorzeichen ihrer Position; Gesamtbetrag 0) und der Veranstaltungs-Picker.
// Wird blockierend (ohne defer) am Formularende geladen, so läuft die erste Summenberechnung wie bisher vor dem ersten Paint.
// Texte kommen aus `<script type="application/json" id="cash-form-i18n">`.
type Labels = {
  income: string;
  expense: string;
  paid: string;
  open: string;
  catSign: string;
};
type Preset = { key: string; label: string; direction: "income" | "expense" | null };
type Bad = { name: string; kind: "income" | "expense"; other: "income" | "expense" };

const form = document.getElementById("cash-form") as HTMLFormElement | null;
if (form) {
  const L = JSON.parse(document.getElementById("cash-form-i18n")?.textContent ?? "{}") as Labels;
  const eur = (v: number) => v.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
  const tone = (el: Element, v: number) => {
    el.classList.toggle("text-success", v > 0);
    el.classList.toggle("text-error", v < 0);
  };
  // Betrag ohne Vorzeichen (NaN, wenn keine Zahl).
  const amount = (i: HTMLInputElement) => {
    const n = parseFloat(
      i.value
        .trim()
        .replace(/^[-−–+] */, "")
        .replace(",", "."),
    );
    return Number.isFinite(n) ? n : Number.NaN;
  };
  // Betrag mit Vorzeichen (ohne Vorzeichen = positiv).
  const signed = (i: HTMLInputElement) => {
    const n = amount(i);
    const c = i.value.trim().charAt(0);
    return c === "-" || c === "\u2212" || c === "\u2013" ? -n : n;
  };

  function derive(zero: boolean) {
    const bad: Bad[] = [];
    form?.querySelectorAll<HTMLElement>("[data-item]").forEach((row) => {
      const inp = row.querySelector<HTMLInputElement>("[data-amount]");
      const n = inp ? signed(inp) : Number.NaN;
      const dir = Number.isFinite(n) && n !== 0 ? (n > 0 ? "income" : "expense") : "";
      const picker = row.querySelector<HTMLElement>("[data-chip-input]");
      const presets: Preset[] = picker?.dataset.presets ? JSON.parse(picker.dataset.presets) : [];
      row.querySelectorAll<HTMLElement>("[data-chip]").forEach((c) => {
        const p = presets.find((x) => x.key === c.dataset.chip);
        const on = !!(p?.direction && dir && p.direction !== dir);
        if (on && p?.direction) bad.push({ name: p.label, kind: p.direction, other: dir });
        c.classList.toggle("badge-warning", on);
        c.classList.toggle("badge-soft", on);
        let m = c.querySelector("[data-warn]");
        if (on && !m) {
          m = document.createElement("span");
          (m as HTMLElement).dataset.warn = "1";
          m.textContent = "\u26A0";
          m.setAttribute("aria-hidden", "true");
          c.insertBefore(m, c.firstChild);
        }
        if (!on && m) m.remove();
      });
    });
    const cw = form?.querySelector("[data-cat-warning]");
    if (cw) {
      const b = bad[0];
      const txt = b
        ? L.catSign
            .replace("{name}", b.name)
            .replace("{kind}", L[b.kind])
            .replace("{other}", L[b.other])
        : "";
      cw.textContent = txt ? `\u26A0 ${txt}` : "";
      cw.classList.toggle("hidden", !txt);
    }
    form?.querySelector("[data-zero-warning]")?.classList.toggle("hidden", !zero);
  }

  function summary() {
    let s = 0;
    let any = false;
    form?.querySelectorAll<HTMLInputElement>("[data-amount]").forEach((i) => {
      const n = signed(i);
      if (Number.isFinite(n)) {
        s += n;
        any = true;
      }
    });
    s = Math.round(s * 100) / 100;
    const ct = document.getElementById("cash-total");
    if (ct) {
      ct.textContent = eur(s);
      tone(ct, s);
    }
    derive(any && s === 0);
    document.querySelectorAll("[data-sum-amount]").forEach((a) => {
      a.textContent = (s > 0 ? "+" : s < 0 ? "\u2212" : "") + eur(Math.abs(s));
      tone(a, s);
    });
    const f = form as HTMLFormElement;
    const dt = (f.querySelector("[name=bookingDate]") as HTMLInputElement).value;
    (f.querySelector("[data-sum-date]") as HTMLElement).textContent = dt
      ? new Date(`${dt}T00:00`).toLocaleDateString("de-DE")
      : "";
    const tags = [...f.querySelectorAll<HTMLElement>("[data-chip]")].map(
      (c) => c.dataset.label || c.dataset.chip,
    );
    (f.querySelector("[data-sum-tags]") as HTMLElement).textContent = tags.join(", ");
    const paid = f.querySelector<HTMLInputElement>("[type=checkbox][name=paid]");
    (f.querySelector("[data-sum-paid]") as HTMLElement).textContent = paid
      ? paid.checked
        ? L.paid
        : L.open
      : "";
    const short = f.querySelector("[data-sum-short]");
    if (short) short.textContent = tags.join(", ");
  }

  form.addEventListener("input", summary);
  form.addEventListener("change", summary);
  form.addEventListener("chip:change", summary);
  document.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest(".chip-remove,.chip-preset,[data-item] button"))
      setTimeout(summary, 0);
  });

  // Veranstaltungs-Picker: freier Name (`picker:create`) landet im versteckten Feld newEvent.
  const nw = document.getElementById("cash-newEvent") as HTMLInputElement | null;
  const pk = document.querySelector<HTMLElement>("#cash-event-picker [data-picker]");
  const inp = pk?.querySelector<HTMLInputElement>(".picker-input");
  const clr = pk?.querySelector<HTMLElement>(".picker-clear");
  if (nw && pk && inp && clr) {
    if (nw.value) {
      inp.value = nw.value;
      inp.readOnly = true;
      clr.hidden = false;
    }
    pk.addEventListener("picker:create", () => {
      nw.value = inp.value.trim();
      inp.readOnly = true;
      clr.hidden = false;
      summary();
    });
    for (const ev of ["picker:select", "picker:clear"])
      pk.addEventListener(ev, () => {
        nw.value = "";
        summary();
      });
  }

  summary();
}

export {};
