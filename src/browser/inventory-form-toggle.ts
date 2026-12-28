// Inventarformular: Felder je nach aktivierten Bereichen/Menge ein- und ausblenden, Zähl-Badges im Kartenkopf
// und Markierung neu aktivierter Bereiche. Ein reiner Client-Schalter (kein HTMX-Roundtrip). Zwei Weichen
// greifen ineinander: welche festen Felder aktiv sind und ob Menge > 1 (Stapel) — `data-field`/`data-show-batch`
// drücken beides aus, ohne `name`s zu doppeln (sonst überschreiben sie sich in FormData).
// Einmal am document gebunden (delegiert); jede Ausführung berechnet den Zustand neu.

export {};

type ToggleWindow = Window & { __inventoryFormToggleBound?: boolean };

function updateVisibility(): void {
  const on = new Set<string>();
  for (const c of document.querySelectorAll<HTMLInputElement>(
    "input[name=enabledFields]:checked, input[type=hidden][name=enabledFields]",
  )) {
    on.add(c.value);
  }
  const qty = document.getElementById("inventory-quantity") as HTMLInputElement | null;
  // Menge gilt nur mit dem Feld „quantity“; ohne darf kein veralteter Wert in den Stapelmodus leaken.
  if (qty && !on.has("quantity") && qty.value !== "1") {
    qty.value = "1";
    // Programmatische Änderungen feuern kein Event; ChipInput lauscht darauf (Label/Zähler/Limit).
    qty.dispatchEvent(new Event("input", { bubbles: true }));
  }
  const isBatch = Boolean(on.has("quantity") && qty && Number(qty.value) > 1);
  for (const el of document.querySelectorAll<HTMLElement>("[data-field]")) {
    const fieldOk = on.has(el.dataset.field ?? "");
    const batchOk =
      el.dataset.showBatch === undefined || (el.dataset.showBatch === "true") === isBatch;
    el.classList.toggle("hidden", !(fieldOk && batchOk));
  }
}

// Zähl-Badge: erfasste Nummern (bei Menge > 1 „x/Menge“); Chips ändern das DOM, Tippen feuert input.
function updateCountBadges(): void {
  const qty = document.getElementById("inventory-quantity") as HTMLInputElement | null;
  const q = parseInt(qty?.value ?? "", 10) || 1;
  for (const b of document.querySelectorAll<HTMLElement>("[data-count-badge]")) {
    const key = b.dataset.countBadge ?? "";
    let n = 0;
    for (const i of document.querySelectorAll<HTMLInputElement>(
      `[data-section="${key}"] input[name="${key}"]:not(:disabled)`,
    )) {
      if (i.value.trim()) n++;
    }
    const txt = q > 1 ? `${n}/${q}` : String(n);
    if (b.textContent !== txt) b.textContent = txt; // sonst löst der Observer sich selbst aus
    b.classList.toggle("badge-success", q > 1 && n >= q);
    b.classList.toggle("hidden", n === 0 && q <= 1);
  }
}

// Neu aktivierte Bereiche bis zum Speichern dezent markieren (kein Auto-Scroll); freie Felder ein-/ausblenden.
function fieldToggled(cb: HTMLInputElement): void {
  updateVisibility();
  for (const el of document.querySelectorAll<HTMLElement>(`[data-section="${cb.dataset.key}"]`)) {
    if (cb.dataset.free) el.classList.toggle("hidden", !cb.checked);
    el.classList.toggle("field-new", cb.checked && !cb.defaultChecked);
  }
}

const w = window as ToggleWindow;
if (!w.__inventoryFormToggleBound) {
  w.__inventoryFormToggleBound = true;
  document.addEventListener("input", (e) => {
    if ((e.target as Element | null)?.id === "inventory-quantity") updateVisibility();
    updateCountBadges();
  });
  document.addEventListener("change", (e) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.type === "checkbox" && t.dataset.key !== undefined) {
      fieldToggled(t);
    }
  });
  new MutationObserver(updateCountBadges).observe(document.body, {
    childList: true,
    subtree: true,
  });
}
updateVisibility();
updateCountBadges();
