// Nummernlisten im Inventarformular: je nach Menge Einzelfeld oder Chip-Eingabe.
// Einmal am document binden; bei jeder Ausführung (htmx-Overlay lädt das Script neu) abgleichen.

export {};

type ChipWindow = Window & {
  chipAdd?: (root: Element, value: string) => void;
  chipRefresh?: (root: Element) => void;
  __numListBound?: boolean;
};

function syncNumLists(): void {
  const w = window as ChipWindow;
  const qf = document.getElementById("inventory-quantity") as HTMLInputElement | null;
  const multi = (Number.parseInt(qf?.value ?? "", 10) || 1) > 1;
  for (const root of document.querySelectorAll<HTMLElement>("[data-numlist]")) {
    const was = root.dataset.mode;
    const mode = multi ? "multi" : "single";
    if (was === mode) continue;
    const singleBox = root.querySelector("[data-numlist-single]");
    const multiBox = root.querySelector("[data-numlist-multi]");
    const single = root.querySelector<HTMLInputElement>("[data-numlist-single] input");
    const chipRoot = root.querySelector<HTMLElement>("[data-chip-input]");
    if (!singleBox || !multiBox || !single || !chipRoot) continue;
    root.dataset.mode = mode;
    singleBox.classList.toggle("hidden", multi);
    multiBox.classList.toggle("hidden", !multi);
    single.disabled = multi;
    for (const h of chipRoot.querySelectorAll<HTMLInputElement>("[data-chip] input[type=hidden]")) {
      h.disabled = !multi;
    }
    if (was && !multi && !single.value) {
      const first = chipRoot.querySelector<HTMLElement>("[data-chip]");
      if (first) single.value = first.dataset.chip ?? "";
    }
    if (was && multi && single.value.trim() && w.chipAdd) w.chipAdd(chipRoot, single.value);
    if (w.chipRefresh) w.chipRefresh(chipRoot);
  }
}

const w = window as ChipWindow;
if (!w.__numListBound) {
  w.__numListBound = true;
  document.addEventListener("input", syncNumLists);
  document.addEventListener("DOMContentLoaded", syncNumLists);
}
syncNumLists();
