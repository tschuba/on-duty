// Spender-Auswahl (DonorPickerFields): Treffer oder „Neu anlegen“ blendet die Personenfelder ein, Leeren blendet sie aus.
// Delegiert am document, damit auch per htmx nachgeladene Formulare (Overlay) funktionieren.
const FIELDS = ["firstName", "lastName", "street", "houseNumber", "zip", "city", "companyName"];

function show(root: Element, on: boolean, data?: Record<string, string>) {
  const form = root.closest("#donor-picker") ?? root;
  for (const f of FIELDS) {
    const el = form.querySelector<HTMLInputElement>(`#donor-${f}`);
    if (el) el.value = data?.[f] ?? "";
  }
  form.querySelector("#donor-fields")?.classList.toggle("hidden", !on);
}

const w = window as unknown as { __donorPickerBound?: boolean };
if (!w.__donorPickerBound) {
  w.__donorPickerBound = true;
  const root = (e: Event) => (e.target as Element).closest?.("#donor-picker") ?? null;
  document.addEventListener("picker:select", (e) => {
    const r = root(e);
    if (r) show(r, true, (e as CustomEvent).detail);
  });
  document.addEventListener("picker:create", (e) => {
    const r = root(e);
    if (!r) return;
    const id = r.querySelector<HTMLInputElement>("#donor-personId");
    if (id) id.value = "";
    show(r, true);
  });
  document.addEventListener("picker:clear", (e) => {
    const r = root(e);
    if (r) show(r, false);
  });
}

export {};
