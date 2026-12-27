// StatsBar (src/components/stats-bar.tsx): einklappbare Statistik, Zustand in localStorage unter data-key ("0" = eingeklappt).
// Wird bewusst OHNE defer als blockierendes Skript direkt hinter der Leiste geladen: so ist der gespeicherte Zustand
// gesetzt, bevor der Browser zum ersten Mal malt (sonst blitzt die aufgeklappte Leiste auf und klappt animiert zu).
// Jede Leiste lädt das Skript erneut (aus dem Cache); init läuft für alle bis dahin geparsten Leisten, der Klick-Handler bindet nur einmal.
function apply(root: HTMLElement) {
  const show = localStorage.getItem(root.dataset.key ?? "") !== "0";
  const body = root.querySelector("[data-stats-body]") as HTMLElement;
  body.toggleAttribute("data-collapsed", !show);
  body.toggleAttribute("inert", !show);
  (root.querySelector("[data-stats-toggle]") as HTMLElement).setAttribute(
    "aria-expanded",
    String(show),
  );
  const summary = root.querySelector("[data-stats-summary]") as HTMLElement;
  summary.classList.toggle("hidden", show);
  summary.classList.toggle("flex", !show);
}

const w = window as unknown as { __statsBarBound?: boolean };
if (!w.__statsBarBound) {
  w.__statsBarBound = true;
  document.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement | null)?.closest("[data-stats-toggle]");
    const root = btn?.closest<HTMLElement>("[data-stats-bar]");
    if (!root) return;
    const key = root.dataset.key ?? "";
    localStorage.setItem(key, localStorage.getItem(key) === "0" ? "1" : "0");
    apply(root);
  });
}
document.querySelectorAll<HTMLElement>("[data-stats-bar]").forEach(apply);

export {};
