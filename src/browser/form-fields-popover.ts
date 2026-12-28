// Popup „Felder konfigurieren“ im Inventarformular: unter dem Button platziert, Zeiger auf die Button-Mitte
// (unter sm: Bottom-Sheet per CSS). Ein Popover trägt `data-fields-popover`, der Auslöser ist
// `button[popovertarget=<id>]`. Einmal am document gebunden, folgt dem Button beim Scrollen.

export {};

type PopoverWindow = Window & { __fieldsPopoverBound?: boolean };

function place(pop: HTMLElement): void {
  if (!pop.matches(":popover-open")) return;
  if (window.innerWidth < 640) {
    pop.removeAttribute("style"); // Bottom-Sheet per CSS
    return;
  }
  const btn = document.querySelector<HTMLElement>(`button[popovertarget="${CSS.escape(pop.id)}"]`);
  if (!btn) return;
  const r = btn.getBoundingClientRect();
  const m = 4;
  pop.style.position = "fixed";
  pop.style.inset = "auto";
  pop.style.top = `${r.bottom + 8}px`;
  const left = Math.max(m, Math.min(r.left, window.innerWidth - pop.offsetWidth - m));
  pop.style.left = `${left}px`;
  const a = pop.querySelector<HTMLElement>("[data-arrow]");
  if (a) {
    a.style.left = `${Math.max(8, Math.min(pop.offsetWidth - 20, r.left + r.width / 2 - left - 6))}px`;
  }
}

const placeAll = (): void => {
  for (const pop of document.querySelectorAll<HTMLElement>("[data-fields-popover]")) place(pop);
};

const w = window as PopoverWindow;
if (!w.__fieldsPopoverBound) {
  w.__fieldsPopoverBound = true;
  // `toggle` bubbelt nicht, daher in der Capture-Phase.
  document.addEventListener(
    "toggle",
    (e) => {
      const t = e.target as HTMLElement | null;
      if (t?.hasAttribute?.("data-fields-popover") && (e as ToggleEvent).newState === "open") {
        place(t);
      }
    },
    true,
  );
  for (const ev of ["scroll", "resize"]) {
    window.addEventListener(ev, placeAll, { capture: true, passive: true });
  }
}
