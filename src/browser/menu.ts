// Verhalten für <Menu> (src/components/menu.tsx), das die Popover-API nicht von selbst liefert.
// Delegiert am document, damit auch per htmx nachgeladene Menüs funktionieren.

const MENU = "[data-menu][popover]";

const triggerOf = (menu: Element): Element | null => document.querySelector(`[popovertarget="${menu.id}"]`);
const menuOf = (el: Element): HTMLElement | null => {
  const inside = el.closest(MENU) as HTMLElement | null;
  if (inside) return inside;
  const id = el.closest("[popovertarget]")?.getAttribute("popovertarget");
  const m = id ? document.getElementById(id) : null;
  return m?.matches(MENU) ? m : null;
};

// popover="auto" schließt nicht, wenn der Fokus das Menü per Tab verlässt: nachziehen.
// Ohne relatedTarget (Klick ins Leere) schließt der Browser selbst (Light-Dismiss).
document.addEventListener("focusout", (e) => {
  const menu = menuOf(e.target as Element);
  const to = e.relatedTarget as Node | null;
  if (!menu || !to || !menu.matches(":popover-open")) return;
  if (menu.contains(to) || triggerOf(menu)?.contains(to)) return;
  menu.hidePopover();
});

// Nach der Auswahl eines Eintrags schließen, außer er will offen bleiben (data-menu-keep).
document.addEventListener("click", (e) => {
  const item = (e.target as Element).closest?.(`${MENU} a, ${MENU} button`);
  if (!item || item.hasAttribute("data-menu-keep") || (item as HTMLButtonElement).disabled) return;
  const menu = item.closest(MENU) as HTMLElement;
  if (menu.matches(":popover-open")) menu.hidePopover();
});

export {};
