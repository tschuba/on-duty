// Jahresformular der Jubiläen (yearForm in src/routes/anniversary-years.tsx): Je Art ein Schalter mit eigenem Titel;
// ein ausgeschalteter Schalter blendet sein Titelfeld aus und deaktiviert es, mindestens ein Schalter bleibt an.
// Delegiert am document, damit das per htmx nachgeladene Formular (Overlay) funktioniert. Das Formular wird über
// die Schalter (`closest("form")`) gefunden. Das Skript läuft nach jedem Nachladen erneut und setzt den Anfangszustand.
const KIND = "input[type=checkbox][data-kind]";

const boxes = (form: Element) => [...form.querySelectorAll<HTMLInputElement>(KIND)];

function sync(form: Element) {
  for (const box of boxes(form)) {
    const title = form.querySelector<HTMLInputElement>(`input[name="title_${box.dataset.kind}"]`);
    if (!title) continue;
    title.disabled = !box.checked;
    title.closest("label")?.parentElement?.classList.toggle("hidden", !box.checked);
  }
}

const w = window as unknown as { __anniversaryYearFormBound?: boolean };
if (!w.__anniversaryYearFormBound) {
  w.__anniversaryYearFormBound = true;
  document.addEventListener("change", (e) => {
    const box = (e.target as Element | null)?.closest?.<HTMLInputElement>(KIND);
    const form = box?.closest("form");
    if (!box || !form) return;
    const all = boxes(form);
    if (!all.some((b) => b.checked)) all.find((b) => b !== box)!.checked = true;
    sync(form);
  });
}

for (const form of new Set(boxes(document.body).map((b) => b.closest("form")))) {
  if (form) sync(form);
}

export {};
