// Prüfhistorie im Inventar-Detail: Auswahl „#inspection-history“ blendet Zeilen anderer Prüfarten aus
// (`data-history-row` = Prüf-ID). Einmal am document gebunden (delegiert).

export {};

type FilterWindow = Window & { __inspectionHistoryFilterBound?: boolean };

const w = window as FilterWindow;
if (!w.__inspectionHistoryFilterBound) {
  w.__inspectionHistoryFilterBound = true;
  document.addEventListener("change", (e) => {
    const sel = e.target as HTMLSelectElement | null;
    if (sel?.id !== "inspection-history") return;
    for (const r of document.querySelectorAll<HTMLElement>("[data-history-row]")) {
      r.hidden = sel.value !== "" && r.dataset.historyRow !== sel.value;
    }
  });
}
