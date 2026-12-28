// Anmeldungs-Liste im Termin: ein-/ausklappbar über die Überschrift (Zustand pro Termin und Tab in
// sessionStorage), Zeilenauswahl per Klick (`data-selected`; überlebt den HTMX-Tausch des Abschnitts).

export {};

const w = window as unknown as { rsvpSel?: string | null };

function init(script: HTMLScriptElement) {
  const key = `rsvpOpen:${script.dataset.eventId}`;
  const list = document.getElementById("rsvp-list");
  const head = document.querySelector<HTMLElement>(`#${script.dataset.section} h2`);
  if (!list || !head || list.dataset.rsvpBound) return;
  list.dataset.rsvpBound = "1";
  const chevron = head.querySelector("[data-rsvp-chevron]");
  const isOpen = () => {
    try {
      return sessionStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  };
  const apply = () => {
    const o = isOpen();
    list.hidden = !o;
    chevron?.classList.toggle("rotate-180", o);
    head.setAttribute("aria-expanded", String(o));
  };
  const toggle = () => {
    try {
      sessionStorage.setItem(key, isOpen() ? "0" : "1");
    } catch {}
    apply();
  };
  // Tipp/Klick auf Zeile wählt sie aus: Handy = Leiste unten, größer = Aktionen inline (CSS, [data-selected])
  list.addEventListener("click", (e) => {
    const target = e.target as Element;
    const row = target.closest<HTMLElement>("tr[data-id]");
    if (!row || target.closest("[data-buttons]")) return;
    const was = row.hasAttribute("data-selected");
    for (const x of list.querySelectorAll("tr[data-selected]")) x.removeAttribute("data-selected");
    if (!was) row.setAttribute("data-selected", "");
    w.rsvpSel = was ? null : (row.dataset.id ?? null);
  });
  setTimeout(() => {
    const s = w.rsvpSel && list.querySelector(`tr[data-id="${w.rsvpSel}"]`);
    if (s) s.setAttribute("data-selected", "");
  });
  head.style.cursor = "pointer";
  head.tabIndex = 0;
  head.addEventListener("click", (e) => {
    if (!(e.target as Element).closest("button,a,input")) toggle();
  });
  head.addEventListener("keydown", (e) => {
    if ((e.key === "Enter" || e.key === " ") && e.target === head) {
      e.preventDefault();
      toggle();
    }
  });
  apply();
}

const scripts = document.querySelectorAll<HTMLScriptElement>("script[data-rsvp-list]");
const last = scripts[scripts.length - 1];
if (last) init(last);
