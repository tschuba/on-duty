// Sammelzuweisung im Inventarformular (Menge > 1): Mitglieder mit Stückzahl, serialisiert in #inventory-assignments.
// Einmal am document gebunden (Overlays laden das Script neu); Elemente werden bei jedem Ereignis gesucht.

export {};

type BatchWindow = Window & { __batchAssignBound?: boolean };

function sync(): void {
  const out = document.getElementById("inventory-assignments") as HTMLInputElement | null;
  if (!out) return;
  const list = [
    ...document.querySelectorAll<HTMLElement>("#batch-assign-list [data-assignment]"),
  ].map((row) => ({
    memberId: row.dataset.memberId,
    quantity: Math.max(
      1,
      Number.parseInt(row.querySelector<HTMLInputElement>(".assignment-qty")?.value ?? "", 10) || 1,
    ),
  }));
  out.value = JSON.stringify(list);
}

function addRow(id: string, name: string): void {
  const list = document.getElementById("batch-assign-list");
  if (!list) return;
  if (list.querySelector(`[data-member-id="${CSS.escape(id)}"]`)) return;
  const row = document.createElement("div");
  row.className = "flex items-center gap-2 border border-base-300 rounded-box px-2 py-1";
  row.setAttribute("data-assignment", "");
  row.dataset.memberId = id;
  row.dataset.memberName = name;
  const label = document.createElement("span");
  label.className = "flex-1 text-sm";
  label.textContent = name;
  const qty = document.createElement("input");
  qty.type = "number";
  qty.min = "1";
  qty.value = "1";
  qty.className = "input-sm w-20 assignment-qty";
  qty.id = `assignment-qty-${id}`;
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn btn-ghost btn-sm assignment-remove";
  remove.setAttribute("aria-label", list.dataset.removeLabel ?? "");
  remove.textContent = "×";
  row.append(label, qty, remove);
  list.appendChild(row);
  sync();
}

const w = window as BatchWindow;
if (!w.__batchAssignBound) {
  w.__batchAssignBound = true;
  document.addEventListener("picker:select", (e) => {
    const box = document.getElementById("batch-assign-search");
    if (!box || !(e.target instanceof Node) || !box.contains(e.target)) return;
    const d = (e as CustomEvent<{ id?: string; name?: string }>).detail;
    if (d?.id) addRow(d.id, d.name ?? "");
    box.querySelector<HTMLElement>("[data-picker] .picker-clear")?.click();
  });
  document.addEventListener("click", (e) => {
    const remove = (e.target as Element | null)?.closest?.(".assignment-remove");
    if (!remove) return;
    remove.closest("[data-assignment]")?.remove();
    sync();
  });
  document.addEventListener("input", (e) => {
    if ((e.target as Element | null)?.classList?.contains("assignment-qty")) sync();
  });
}
