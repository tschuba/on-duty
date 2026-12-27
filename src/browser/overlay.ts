// Verhalten für <Overlay> (src/components/overlay.tsx). Delegiert am document, damit auch per htmx nachgeladene Inhalte funktionieren.

const OVERLAY = "dialog[data-overlay]";
const coarse = () => matchMedia("(pointer:coarse)").matches;

// Nach dem Swap in den Körper öffnen. Auf Touch den Standardfokus entziehen (iOS Safari, siehe Style-Guide „Dialoge“),
// sonst Fokus auf [data-autofocus] (Nutzergeste liegt schon zurück, daher kurz verzögert).
document.addEventListener("htmx:afterSwap", (e) => {
  const target = (e as CustomEvent).detail?.target as Element | undefined;
  const dlg = target?.closest?.<HTMLDialogElement>(OVERLAY);
  if (!dlg || dlg.open) return;
  dlg.showModal();
  if (coarse()) (document.activeElement as HTMLElement | null)?.blur();
  else setTimeout(() => dlg.querySelector<HTMLElement>("[data-autofocus]")?.focus(), 50);
});

// htmx swappt 4xx nicht: Validierungsfehler (422) ins Overlay statt auf die Seite.
document.addEventListener("htmx:beforeSwap", (e) => {
  const d = (e as CustomEvent).detail;
  const dlg = (d.requestConfig?.elt as Element | undefined)?.closest?.(OVERLAY);
  if (d.xhr.status !== 422 || !dlg) return;
  d.shouldSwap = true;
  d.isError = false;
  d.target = dlg.querySelector("[data-overlay-body]");
  d.swapOverride = "innerHTML";
});

document.addEventListener(
  "click",
  (e) => {
    const btn = (e.target as Element).closest?.("[data-overlay-close]");
    btn?.closest<HTMLDialogElement>("dialog")?.close();
  },
  true,
); // Capture: Dialoge in klickbaren Zeilen stoppen die Propagation.
