// Zu-/Absage-Formular im RSVP-Abschnitt: Validierungsfehler (422) trotzdem in den Abschnitt tauschen.

export {};

const w = window as unknown as { __rsvpSwap422Bound?: boolean };
if (!w.__rsvpSwap422Bound) {
  w.__rsvpSwap422Bound = true;
  document.body.addEventListener("htmx:beforeSwap", (e) => {
    const d = (e as CustomEvent).detail;
    if (d.xhr.status === 422 && d.requestConfig.elt.closest("#rsvp-section")) {
      d.shouldSwap = true;
      d.isError = false;
    }
  });
}
