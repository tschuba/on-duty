// Funktionen (/roles): Abschnitte merken, ob sie zugeklappt sind (das Umsortieren lädt die Seite neu),
// und Zeilen per Drag & Drop umsortieren (Ziel: data-reorder-url am tbody, Zeilen mit data-id und draggable).
const KEY = "roleSectionsClosed";
const sections = () => [...document.querySelectorAll<HTMLDetailsElement>("details[data-section]")];

const closed: string[] = JSON.parse(localStorage.getItem(KEY) || "[]");
for (const d of sections()) {
  if (closed.includes(d.dataset.section ?? "")) d.open = false;
  d.addEventListener("toggle", () => {
    const ids = sections()
      .filter((x) => !x.open)
      .map((x) => x.dataset.section);
    localStorage.setItem(KEY, JSON.stringify(ids));
  });
}

const rowOf = (e: Event) =>
  (e.target as Element | null)?.closest?.<HTMLTableRowElement>("tr[data-id]");
let drag: HTMLTableRowElement | null = null;

document.addEventListener("dragstart", (e) => {
  const tr = rowOf(e);
  if (tr?.draggable) {
    drag = tr;
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  }
});
document.addEventListener("dragover", (e) => {
  const tr = rowOf(e);
  if (!drag || !tr || tr === drag || tr.parentNode !== drag.parentNode) return;
  e.preventDefault();
  const after = e.clientY > tr.getBoundingClientRect().top + tr.offsetHeight / 2;
  tr.parentNode?.insertBefore(drag, after ? tr.nextSibling : tr);
});
document.addEventListener("dragend", () => {
  if (!drag) return;
  const body = drag.parentNode as HTMLElement;
  const url = body.dataset.reorderUrl ?? "";
  drag = null;
  const p = new URLSearchParams();
  for (const r of body.querySelectorAll<HTMLElement>("tr[data-id]"))
    p.append("id", r.dataset.id ?? "");
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: p,
  }).then(() => window.location.reload());
});

export {};
