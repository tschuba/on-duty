// Neuer Verleihvorgang (LoanForm): Gegenstand-Auswahl (Verleih-Optionen, „neu anlegen“ mit Rücksprung)
// und Leiher-Auswahl (Personenfelder ein-/ausblenden und befüllen).
// Delegiert am document; das Formular wird über `closest("form")` gefunden, nicht über eine feste ID.
const BORROWER_FIELDS = ["firstName", "lastName", "companyName", "email", "phone"];
// Diese Felder gehören nicht in den Rücksprung ins Inventar.
const SKIP = ["q", "inventoryItemId", "publicRequestable", "timesRequired", "maxRequestQuantity"];

const closestIn = (e: Event, selector: string) =>
  (e.target as Element | null)?.closest?.(selector) ?? null;

function showBorrower(on: boolean, data?: Record<string, string>) {
  for (const f of BORROWER_FIELDS) {
    const el = document.getElementById(`borrower-${f}`) as HTMLInputElement | null;
    if (el) el.value = data?.[f] ?? "";
  }
  document.getElementById("borrower-fields")?.classList.toggle("hidden", !on);
}

const w = window as unknown as { __loanFormBound?: boolean };
if (!w.__loanFormBound) {
  w.__loanFormBound = true;

  document.addEventListener("picker:select", (e) => {
    const d = (e as CustomEvent<Record<string, string>>).detail;
    if (closestIn(e, "#borrower-picker")) return showBorrower(true, d);
    const item = closestIn(e, "#item-picker");
    if (!item) return;
    const pending = d.lendable !== "1";
    document.getElementById("lend-config")?.classList.toggle("hidden", !pending);
    document
      .getElementById("lend-config-max")
      ?.classList.toggle("hidden", !(pending && Number(d.stock) > 1));
    const q = item.closest("form")?.elements.namedItem("quantity") as HTMLInputElement | null;
    if (q && d.stock) q.max = d.stock;
  });

  document.addEventListener("picker:clear", (e) => {
    if (closestIn(e, "#borrower-picker")) showBorrower(false);
    else if (closestIn(e, "#item-picker"))
      document.getElementById("lend-config")?.classList.add("hidden");
  });

  document.addEventListener("picker:create", (e) => {
    if (closestIn(e, "#borrower-picker")) {
      const id = document.getElementById("borrower-personId") as HTMLInputElement | null;
      if (id) id.value = "";
      showBorrower(true);
      document.getElementById("borrower-companyName")?.focus();
      return;
    }
    const form = closestIn(e, "#item-picker")?.closest("form");
    if (!form) return;
    const p = new URLSearchParams();
    new FormData(form).forEach((v, k) => {
      if (v && !SKIP.includes(k)) p.append(k, String(v));
    });
    const back = `/inventory/lending/loans/new?${p.toString()}${p.toString() ? "&" : ""}item={id}`;
    location.href = `/inventory/new?lendable=1&returnTo=${encodeURIComponent(back)}`;
  });
}

export {};
