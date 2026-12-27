// /admin/config: Speichern-Button erst bei Änderung aktivieren, Zeilen nach Suche und „nur änderbar“ filtern.

export {};

const form = document.getElementById("config-form") as HTMLFormElement | null;
const save = document.getElementById("config-save") as HTMLButtonElement | null;
const search = document.getElementById("config-search") as HTMLInputElement | null;
const filter = document.getElementById("config-filter") as HTMLInputElement | null;

if (form && save && search && filter) {
  const snap = () => new URLSearchParams(new FormData(form) as unknown as string[][]).toString();
  const initial = snap();
  const refreshSave = () => {
    save.disabled = snap() === initial;
  };
  form.addEventListener("input", refreshSave);
  form.addEventListener("change", refreshSave);

  const apply = () => {
    const q = search.value.trim().toLowerCase();
    for (const tr of document.querySelectorAll<HTMLElement>("[data-config-row]")) {
      const hideReadOnly = filter.checked && tr.dataset.writable !== "1";
      tr.hidden = hideReadOnly || (!!q && !(tr.textContent ?? "").toLowerCase().includes(q));
    }
  };
  search.addEventListener("input", apply);
  filter.addEventListener("change", apply);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter") e.preventDefault();
  });
}
