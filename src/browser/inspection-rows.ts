// Prüfzeilen im Inventarformular: Zeile hinzufügen (aus <template>), Zeile entfernen und beim Wählen eines Namens
// aus dem <datalist> das Standardintervall vorbelegen (nur wenn noch leer). Einmal am document gebunden (delegiert).

export {};

type RowsWindow = Window & { __inspectionRowsBound?: boolean };

const w = window as RowsWindow;
if (!w.__inspectionRowsBound) {
  w.__inspectionRowsBound = true;
  document.addEventListener("click", (e) => {
    const target = e.target as Element | null;
    if (target?.closest("[data-inspection-add]")) {
      const tpl = document.getElementById("inspection-row-template") as HTMLTemplateElement | null;
      document.getElementById("inspection-rows")?.appendChild(tpl?.content.cloneNode(true) as Node);
      return;
    }
    target?.closest("[data-inspection-remove]")?.closest("[data-inspection-row]")?.remove();
  });
  document.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement | null;
    if (input?.name !== "insp_name") return;
    const interval = input
      .closest("[data-inspection-row]")
      ?.querySelector<HTMLInputElement>("[name=insp_interval]");
    if (!interval || interval.value) return;
    const wanted = input.value.trim().toLowerCase();
    const opt = [...document.querySelectorAll<HTMLOptionElement>("#inspection-names option")].find(
      (o) => o.value.toLowerCase() === wanted,
    );
    if (opt?.dataset.interval) interval.value = opt.dataset.interval;
  });
}
