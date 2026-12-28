// Termin-Formular: Ganztägig-Schalter (Datum statt Datum+Uhrzeit), Dauer-Buttons und Mitgliederauswahl
// (Chips mit Hidden-Feld memberIds; Kategorie-Buttons fügen ihre Treffer mit einem Klick hinzu).

export {};

type Picker = HTMLElement;
type Groups = Record<string, { id: string; name: string }[]>;
const w = window as unknown as {
  pickerAddChip?: (root: Picker, id: string, name: string) => boolean;
};
const $ = (id: string) => document.getElementById(id);

function initAllDay() {
  const allDay = $("event-allday") as HTMLInputElement | null;
  const start = $("event-start") as HTMLInputElement | null;
  const end = $("event-end") as HTMLInputElement | null;
  if (!allDay || !start || !end || allDay.dataset.bound) return;
  allDay.dataset.bound = "1";
  const setType = (isAllDay: boolean) => {
    const durations = $("event-durations");
    if (durations) durations.hidden = isAllDay;
    start.type = isAllDay ? "date" : "datetime-local";
    end.type = isAllDay ? "date" : "datetime-local";
    end.required = !isAllDay;
    const lbl = end.parentElement?.firstElementChild;
    if (lbl) {
      lbl.textContent = (isAllDay ? end.dataset.labelOptional : end.dataset.label) ?? "";
      if (!isAllDay) {
        const star = document.createElement("span");
        star.className = "text-error ml-1";
        star.textContent = "*";
        lbl.appendChild(star);
      }
    }
    if (isAllDay) {
      start.value = start.value.slice(0, 10);
      end.value = end.value.slice(0, 10);
    }
  };
  allDay.addEventListener("change", () => setType(allDay.checked));
  const pad = (n: number) => String(n).padStart(2, "0");
  for (const btn of document.querySelectorAll<HTMLElement>("[data-duration]")) {
    btn.addEventListener("click", () => {
      if (!start.value) return;
      const e = new Date(start.value);
      const d = btn.dataset.duration;
      if (d === "1h") e.setHours(e.getHours() + 1);
      else if (d === "2h") e.setHours(e.getHours() + 2);
      else if (d === "3h") e.setHours(e.getHours() + 3);
      else if (d === "halfDay") e.setHours(e.getHours() + 4);
      else if (d === "fullDay") e.setDate(e.getDate() + 1);
      end.value = `${e.getFullYear()}-${pad(e.getMonth() + 1)}-${pad(e.getDate())}T${pad(e.getHours())}:${pad(e.getMinutes())}`;
    });
  }
}

function initMembers() {
  const box = $("event-members");
  const picker = box?.querySelector<Picker>("[data-picker]");
  const chips = picker?.querySelector<HTMLElement>("[data-picker-chips]");
  const countEl = $("event-member-count");
  const clear = $("event-member-clear") as HTMLButtonElement | null;
  const radio = $("event-visibility-members") as HTMLInputElement | null;
  if (!box || !picker || !chips || !countEl || !clear || !radio || picker.dataset.membersBound) {
    return;
  }
  picker.dataset.membersBound = "1";
  let groups: Groups | null = null;
  const has = (id: string) => !!chips.querySelector(`[data-chip="${id}"]`);
  const refresh = () => {
    const n = chips.children.length;
    countEl.textContent =
      (n === 0
        ? countEl.dataset.none
        : n === 1
          ? countEl.dataset.one
          : countEl.dataset.many?.replace("{n}", String(n))) ?? "";
    clear.hidden = n === 0;
    for (const b of box.querySelectorAll<HTMLButtonElement>("[data-status]")) {
      const all = groups?.[b.dataset.status ?? ""] ?? [];
      const open = all.filter((m) => !has(m.id)).length;
      const full = all.length > 0 && open === 0;
      b.dataset.remove = full ? "1" : "";
      b.disabled = all.length === 0;
      b.classList.toggle("btn-primary", full);
      b.classList.toggle("btn-outline", !full);
      b.textContent = `${full ? "× " : "+ "}${b.dataset.label}${groups ? ` (${full ? all.length : open})` : ""}`;
    }
  };
  clear.addEventListener("click", () => {
    if (confirm(clear.dataset.confirm ?? "")) {
      chips.textContent = "";
      refresh();
    }
  });
  picker.addEventListener("picker:change", refresh);
  for (const b of box.querySelectorAll<HTMLButtonElement>("[data-status]")) {
    b.addEventListener("click", () => {
      const remove = b.dataset.remove === "1";
      for (const m of groups?.[b.dataset.status ?? ""] ?? []) {
        if (!remove) w.pickerAddChip?.(picker, m.id, m.name);
        else chips.querySelector(`[data-chip="${m.id}"]`)?.remove();
      }
      refresh();
    });
  }
  const loadGroups = () => {
    if (groups || !radio.checked) return;
    fetch("/events/members-by-status", { headers: { Accept: "application/json" } })
      .then((r) => r.json())
      .then((g: Groups) => {
        groups = g;
        refresh();
      });
  };
  for (const r of document.querySelectorAll("input[name=visibility]")) {
    r.addEventListener("change", loadGroups);
  }
  refresh();
  loadGroups();
}

initAllDay();
initMembers();
