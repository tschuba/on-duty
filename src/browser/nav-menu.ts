// Klick auf eine Gruppe in der eingeklappten Icon-Leiste (ab lg) klappt die Sidebar auf.
// Der Zustand selbst (#nav-drawer.checked vor dem ersten Paint) steht inline in NAV_STATE_SCRIPT.
// Delegiert am document, damit es nach einer htmx-Verlaufswiederherstellung (neuer #nav-menu) weiter greift.
export function initNavMenu() {
  const lg = matchMedia("(min-width: 1024px)");
  document.addEventListener("click", (e) => {
    const c = document.getElementById("nav-drawer") as HTMLInputElement | null;
    const nav = document.getElementById("nav-menu");
    if (!c || !nav || !lg.matches || c.checked) return;
    const s = (e.target as Element | null)?.closest?.("summary");
    if (!s || !nav.contains(s)) return;
    e.preventDefault();
    c.checked = true;
    c.dispatchEvent(new Event("change"));
    (s.parentNode as HTMLDetailsElement).open = true;
  });
}
