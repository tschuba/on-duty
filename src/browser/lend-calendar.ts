// Verleih-Anfrage (src/routes/lend.tsx): Zeitraum-Kalender, schreibt in die versteckten Felder plannedFrom/plannedTo.
// Lädt gesperrte Tage neu, wenn sich die Menge ändert, und verwirft eine nicht mehr passende Auswahl.
// ES-Modul: `vanilla-calendar-pro` wird beim Bauen auf /js/vanilla-calendar.min.js umgebogen (nicht mitgebündelt).
import { Calendar } from "vanilla-calendar-pro";

const root = document.getElementById("lend-calendar");
if (root) {
  const fromInput = document.getElementById("lend-plannedFrom") as HTMLInputElement;
  const toInput = document.getElementById("lend-plannedTo") as HTMLInputElement;
  const quantityInput = document.querySelector<HTMLInputElement>('input[name="quantity"]');
  const timeFrom = document.querySelector('input[name="plannedFromTime"]') as HTMLInputElement;
  const timeTo = document.querySelector('input[name="plannedToTime"]') as HTMLInputElement;
  const summary = document.getElementById("lend-summary") as HTMLElement;
  let calendar: Calendar | undefined;
  let blocked = new Set<string>();

  const fmt = (iso: string) => iso.split("-").reverse().join(".");
  const UNITS: [number, string, string][] = [
    [10080, "Woche", "Wochen"],
    [1440, "Tag", "Tage"],
    [60, "Std.", "Std."],
    [1, "Min.", "Min."],
  ];

  function updateSummary() {
    if (!fromInput.value) {
      summary.hidden = true;
      return;
    }
    const part = (d: string, t: string) => fmt(d) + (t ? `, ${t} Uhr` : "");
    const from = part(fromInput.value, timeFrom.value);
    const to = part(toInput.value, timeTo.value);
    const d0 = Date.parse(fromInput.value);
    const d1 = Date.parse(toInput.value);
    const hasTimes = timeFrom.value && timeTo.value;
    const mins = hasTimes
      ? (d1 - d0) / 60000 +
        (Number(timeTo.value.slice(0, 2)) - Number(timeFrom.value.slice(0, 2))) * 60 +
        (Number(timeTo.value.slice(3, 5)) - Number(timeFrom.value.slice(3, 5)))
      : ((d1 - d0) / 86400000 + 1) * 1440;
    let rest = Math.max(0, Math.round(mins));
    const parts: string[] = [];
    for (const [size, one, many] of UNITS) {
      const n = Math.floor(rest / size);
      rest -= n * size;
      if (n) parts.push(`${n} ${n === 1 ? one : many}`);
    }
    summary.textContent =
      `${summary.dataset.label}: ${from === to ? from : `${from} – ${to}`}` +
      (parts.length ? ` (${parts.join(", ")})` : "");
    summary.hidden = false;
  }
  timeFrom.addEventListener("input", updateSummary);
  timeTo.addEventListener("input", updateSummary);

  async function loadBlocked() {
    const quantity = quantityInput ? quantityInput.value : root?.dataset.quantity || "1";
    const res = await fetch(`/lend/${root?.dataset.itemId}/blocked?quantity=${quantity}`);
    const disableDates: string[] = res.ok ? await res.json() : [];
    blocked = new Set(disableDates);
    const stillValid =
      fromInput.value &&
      toInput.value &&
      !disableDates.some((d) => d >= fromInput.value && d <= toInput.value);
    if (!stillValid) {
      fromInput.value = "";
      toInput.value = "";
    }
    const selectedDates = stillValid ? [fromInput.value, toInput.value] : [];
    if (calendar) {
      calendar.set({ disableDates, selectedDates });
      updateSummary();
      return;
    }
    calendar = new Calendar(root as HTMLElement, {
      selectionDatesMode: "multiple-ranged",
      disableDates,
      disableDatesGaps: true,
      disableDatesPast: true,
      onCreateDateEls(_self, el) {
        if (blocked.has(el.dataset.vcDate ?? "")) el.dataset.blocked = "";
      },
      locale: "de-DE",
      firstWeekday: 1,
      selectedDates,
      onClickDate(self) {
        const sel = self.context.selectedDates;
        fromInput.value = sel[0] || "";
        toInput.value = sel[sel.length - 1] || "";
        updateSummary();
      },
    });
    calendar.init();
    updateSummary();
  }
  quantityInput?.addEventListener("change", loadBlocked);
  loadBlocked();
}
export {};
