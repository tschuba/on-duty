// Ausbildungs-Formular (TrainingFields): Katalogauswahl mit Hinweis, Organizer-Vorbelegung, Pflichtfeld-Prüfung.
// Delegiert am document, damit auch per htmx nachgeladene Formulare (Overlay) funktionieren.
// Das Formular wird über den Picker gefunden (`closest("form")`), nicht über eine feste ID.

type Similar = { id: string; name: string; organizer?: string };
type W = { __trainingFormBound?: boolean; __trainingSimilar?: Similar[] };
const w = window as unknown as W;

const PICKER = '[data-picker-id="training-trainingId"]';
const byId = (id: string) => document.getElementById(id) as HTMLInputElement | null;
const hint = () => byId("training-hint") as unknown as HTMLElement | null;
const root = () => document.querySelector<HTMLElement>(PICKER);
const organizer = () =>
  root()?.closest("form")?.querySelector<HTMLInputElement>("[name=organizer]") ?? null;
const isRoot = (e: Event) =>
  (e.target as HTMLElement | null)?.dataset?.pickerId === "training-trainingId";

const STATE_CLASS = { existing: "text-success", create: "text-info", similar: "text-warning" };
const ICON = {
  existing: "icon-[tabler--circle-check]",
  create: "icon-[tabler--circle-plus]",
  similar: "icon-[tabler--alert-triangle]",
};
type State = keyof typeof STATE_CLASS | null;

function set(state: State, name?: string, extra?: HTMLElement) {
  const h = hint();
  if (!h) return;
  h.className = `mt-1 text-sm flex flex-wrap items-center gap-x-2 ${state ? STATE_CLASS[state] : ""}`;
  h.textContent = "";
  if (!state) return;
  const ico = document.createElement("span");
  ico.className = `${ICON[state]} size-4`;
  ico.setAttribute("aria-hidden", "true");
  h.appendChild(ico);
  const msg = document.createElement("span");
  msg.textContent =
    state === "existing"
      ? (h.dataset.existing ?? "")
      : state === "create"
        ? (h.dataset.create ?? "")
        : (h.dataset.similar ?? "").replace("{name}", name ?? "");
  h.appendChild(msg);
  if (extra) h.appendChild(extra);
  const similar = w.__trainingSimilar;
  if (state === "create" && similar?.length) {
    const s = similar[0];
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-xs btn-warning btn-outline";
    b.textContent = h.dataset.use ?? "";
    b.addEventListener("click", () => useExisting(s));
    set("similar", s.name, b);
  }
}

function fill(org?: string | null) {
  const f = organizer();
  if (!f) return;
  if (org && (!f.value || f.dataset.auto === "1")) {
    f.value = org;
    f.dataset.auto = "1";
  } else if (!org && f.dataset.auto === "1") {
    f.value = "";
    delete f.dataset.auto;
  }
}

function useExisting(o: Similar) {
  const r = root();
  if (!r) return;
  r.querySelector<HTMLInputElement>("input[type=hidden]")!.value = o.id;
  byId("training-title")!.value = "";
  const i = r.querySelector<HTMLInputElement>(".picker-input")!;
  i.value = o.name;
  i.readOnly = true;
  i.setCustomValidity("");
  r.querySelector<HTMLElement>(".picker-clear")!.hidden = false;
  fill(o.organizer);
  set("existing");
}

// Zustand beim Laden (Bearbeiten, 422 mit Werten) aus den Feldern wiederherstellen.
function init() {
  const h = hint();
  const r = root();
  if (!h || !r) return;
  const id = r.querySelector<HTMLInputElement>("input[type=hidden]");
  const title = byId("training-title");
  const i = r.querySelector<HTMLInputElement>(".picker-input");
  if (id?.value) set("existing");
  else if (title?.value && i) {
    i.value = title.value;
    i.readOnly = true;
    r.querySelector<HTMLElement>(".picker-clear")!.hidden = false;
    set("create");
  }
}

if (!w.__trainingFormBound) {
  w.__trainingFormBound = true;
  document.addEventListener("picker:select", (e) => {
    if (!isRoot(e)) return;
    const d = (e as CustomEvent).detail ?? {};
    const restore = byId("training-restore")!;
    restore.value = "";
    byId("training-title")!.value = "";
    const el = e.target as HTMLElement;
    el.querySelector<HTMLInputElement>(".picker-input")!.setCustomValidity("");
    if (d.archived === "1") {
      // Archivierte Ausbildung: nur nach ausdrücklicher Bestätigung verwenden (stellt sie wieder her).
      const msg = (hint()?.dataset.restore ?? "").replace("{name}", d.name);
      if (!confirm(msg)) {
        el.querySelector<HTMLElement>(".picker-clear")!.click();
        return;
      }
      restore.value = "1";
    }
    fill(d.organizer);
    set("existing");
  });
  document.addEventListener("picker:create", (e) => {
    if (!isRoot(e)) return;
    const r = e.target as HTMLElement;
    const i = r.querySelector<HTMLInputElement>(".picker-input")!;
    const txt = i.value.trim();
    if (!txt) return;
    byId("training-title")!.value = txt;
    i.readOnly = true;
    i.setCustomValidity("");
    r.querySelector<HTMLElement>(".picker-clear")!.hidden = false;
    fill(null);
    set("create");
  });
  document.addEventListener("picker:clear", (e) => {
    if (!isRoot(e)) return;
    byId("training-title")!.value = "";
    byId("training-restore")!.value = "";
    w.__trainingSimilar = [];
    fill(null);
    set(null);
  });
  // Ähnliche Katalogeinträge (Tippfehler) merken, bevor „Neu anlegen“ die Trefferliste leert.
  document.body.addEventListener("htmx:afterSwap", (e) => {
    const ul = (e.target as Element | null)?.closest?.(".picker-list");
    if (!ul?.closest(PICKER)) return;
    w.__trainingSimilar = Array.from(ul.querySelectorAll<HTMLElement>('[data-kind="near"]')).map(
      (o) => ({
        id: o.dataset.id ?? "",
        name: o.dataset.name ?? "",
        organizer: o.dataset.organizer,
      }),
    );
  });
  document.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement;
    if (!el.matches || !el.closest("form")?.querySelector(PICKER)) return;
    if (el.matches("[name=organizer]")) delete el.dataset.auto;
    if (el.matches(".picker-input")) el.setCustomValidity("");
  });
  // Ohne ausdrückliche Wahl gilt der getippte Text als neue Ausbildung; ganz ohne Eingabe Fehlermeldung am Feld.
  document.addEventListener("submit", (e) => {
    const f = e.target as HTMLFormElement | null;
    const r = f?.querySelector(PICKER) as HTMLElement | null | undefined;
    if (!f || !r) return;
    const id = r.querySelector<HTMLInputElement>("input[type=hidden]")!;
    const title = byId("training-title")!;
    const i = r.querySelector<HTMLInputElement>(".picker-input")!;
    if (id.value || title.value) return;
    const txt = i.value.trim();
    if (txt) {
      title.value = txt;
      return;
    }
    e.preventDefault();
    i.setCustomValidity(hint()?.dataset.required ?? "");
    i.reportValidity();
  });
}
init();

export {};
