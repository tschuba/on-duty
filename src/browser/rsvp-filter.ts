// Anmeldungs-Tabelle im Termin: Filterfeld blendet Zeilen aus. Im Bearbeiten-Modus (`data-edit`) zusätzlich
// Ein-/Ausladen: Chips im Formular, Zähler und Warnung vor ungespeicherten Änderungen.

export {};

type Picker = HTMLElement;
const w = window as unknown as {
  pickerAddChip?: (root: Picker, id: string, name: string) => boolean;
  htmx?: { trigger: (el: Element, name: string) => void };
};

function init(script: HTMLScriptElement) {
  const input = document.querySelector<HTMLInputElement>("[data-rsvp-filter]");
  const sectionId = script.dataset.section ?? "";
  const edit = script.dataset.edit !== undefined;
  if (!input || input.dataset.bound) return;
  input.dataset.bound = "1";
  const cand = () => document.getElementById("rsvp-candidates");
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    for (const r of document.querySelectorAll<HTMLElement>(`#${sectionId} tr[data-name]`)) {
      r.hidden = !!q && (r.dataset.name ?? "").indexOf(q) < 0;
    }
    if (edit && q.length < 3) {
      const cl = cand();
      if (cl) cl.textContent = ""; // zu kurz: Kandidaten sofort weg
    }
  });
  if (!edit) return;
  const sec = document.getElementById(sectionId);
  if (!sec) return;
  const flash = (r: HTMLElement) => {
    r.scrollIntoView({ block: "nearest" });
    r.classList.remove("row-flash");
    void r.offsetWidth;
    r.classList.add("row-flash");
  };
  let dirty = false; // vorgemerkte Einladungen sind erst mit „Speichern“ gespeichert
  window.addEventListener("beforeunload", (e) => {
    if (dirty && input.isConnected) {
      e.preventDefault();
      e.returnValue = "";
    }
  });
  document.getElementById("event-form")?.addEventListener("submit", () => {
    dirty = false;
  });
  const bump = (sel: string, d = 1) => {
    const e = document.querySelector(sel);
    if (e) e.textContent = String((Number.parseInt(e.textContent ?? "", 10) || 0) + d);
  };
  const tidy = () => {
    // Zähler nachziehen; ohne Treffer auch Kopf und Hinweis entfernen
    const c = cand();
    if (!c) return;
    const n = c.querySelectorAll("[data-cand]").length;
    const cnt = c.querySelector("[data-cand-count]");
    if (cnt) cnt.textContent = String(n);
    if (!n && c.querySelector("[data-cand-head]")) c.textContent = ""; // Hinweis „kein Treffer“ bleibt stehen
  };
  // Ausladen: Chip im Formular entfernen, Zeile weg (gespeichert beim Speichern)
  sec.addEventListener("click", (e) => {
    const b = (e.target as Element).closest("[data-uninvite]");
    if (!b) return;
    const row = b.closest<HTMLElement>("tr");
    if (!row) return;
    const pk = document.querySelector<Picker>("#event-members [data-picker]");
    const chip = pk?.querySelector(`[data-chip="${row.dataset.id}"]`);
    if (pk && chip) {
      chip.remove();
      pk.dispatchEvent(new CustomEvent("picker:change", { bubbles: true }));
    }
    row.remove();
    bump(`#${sec.id} h2 .badge`, -1);
    bump("[data-stat=open]", -1);
    dirty = true;
    if (input.value.trim().length >= 3) w.htmx?.trigger(input, "input");
  });
  sec.addEventListener("htmx:afterSwap", (e) => {
    const t = (e as CustomEvent).detail.target as HTMLElement;
    if (t.id === "rsvp-rows") {
      // Mitglied per Button eingetragen: Zeile steht oben, Kandidat verschwindet
      let r = t.firstElementChild as HTMLElement;
      const id = r.dataset.id;
      const same = t.querySelectorAll<HTMLElement>(`tr[data-id="${id}"]`);
      t.querySelector("[data-rsvp-empty]")?.remove();
      if (same.length > 1) {
        r.remove();
        r = same[1] as HTMLElement;
      }
      const c = cand()?.querySelector<HTMLElement>(`[data-cand="${id}"]`);
      if (c && same.length < 2) {
        // neu in der Liste: Einladung im Formular vormerken (gespeichert beim Speichern), Zähler nachziehen
        const pk = document.querySelector<Picker>("#event-members [data-picker]");
        if (pk && w.pickerAddChip?.(pk, id ?? "", c.dataset.fullName ?? "")) {
          pk.dispatchEvent(new CustomEvent("picker:change", { bubbles: true }));
        }
        bump(`#${sec.id} h2 .badge`);
        bump("[data-stat=open]");
        dirty = true;
      }
      c?.remove();
      tidy();
      flash(r);
    } else if (t.id === "rsvp-candidates") {
      // bereits eingetragene (noch ohne Antwort) ausblenden
      for (const c of cand()?.querySelectorAll<HTMLElement>("[data-cand]") ?? []) {
        if (document.querySelector(`#rsvp-rows tr[data-id="${c.dataset.cand}"]`)) c.remove();
      }
      tidy();
    }
  });
}

const scripts = document.querySelectorAll<HTMLScriptElement>("script[data-rsvp-filter-init]");
const last = scripts[scripts.length - 1];
if (last) init(last);
