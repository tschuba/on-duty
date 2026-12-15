import type { Child } from "hono/jsx";

let seq = 0;

type MenuProps = {
  /** Beschriftung des Auslösers für Screenreader (der Auslöser hat meist nur ein Icon). */
  label: string;
  /** Inhalt des Auslösers, z. B. ein Icon. */
  trigger: Child;
  /** Einträge: `<li>`-Elemente. */
  children?: Child;
  /** Klassen am Auslöser, z. B. `btn btn-outline btn-square`. */
  triggerClass?: string;
  /** Ausrichtung: `end` = rechtsbündig unter dem Auslöser (Standard), `start` = linksbündig, `center` = mittig. */
  align?: "start" | "center" | "end";
  /** Öffnet nach oben statt nach unten. */
  top?: boolean;
  /** Klassen am Menü, z. B. die Breite (`w-72`). */
  class?: string;
  /** Feste Id (nötig, wenn das Menü per htmx ersetzt wird); sonst fortlaufend. */
  id?: string;
  /** Freier Inhalt (Formulare, Schalter) statt einer `<li>`-Liste: `<div>` ohne `menu`-Klasse, Auslöser meldet einen Dialog. */
  panel?: boolean;
};

/**
 * Menü mit Popover-API (Top Layer, am Auslöser verankert). Gegenüber dem daisyUI-Fokus-Muster schließt Escape,
 * der Fokus kehrt zum Auslöser zurück, und `aria-expanded` setzt der Browser selbst.
 * Verhalten, das der Browser nicht liefert (Schließen beim Verlassen per Tab, nach Auswahl), steckt in
 * `src/browser/menu.ts`. Das CSS steht in `app.css` (`.menu-pop`).
 */
export function Menu({
  label,
  trigger,
  children,
  triggerClass = "btn btn-outline btn-square",
  align = "end",
  top,
  class: cls = "",
  id,
  panel,
}: MenuProps) {
  const mid = id ?? `menu-${++seq}`;
  const pos = `${align === "start" ? " menu-start" : align === "center" ? " menu-center" : ""}${top ? " menu-top" : ""}`;
  return (
    <>
      <button
        type="button"
        class={triggerClass}
        popovertarget={mid}
        style={`anchor-name:--${mid}`}
        aria-haspopup={panel ? "dialog" : "menu"}
        aria-label={label}
        title={label}
      >
        {trigger}
      </button>
      {panel ? (
        <div
          id={mid}
          popover="auto"
          data-menu
          class={`menu-pop${pos} bg-base-200 rounded-box p-2 shadow ${cls}`}
          style={`position-anchor:--${mid}`}
        >
          {children}
        </div>
      ) : (
        <ul
          id={mid}
          popover="auto"
          data-menu
          class={`menu-pop${pos} menu bg-base-200 rounded-box p-2 shadow ${cls}`}
          style={`position-anchor:--${mid}`}
        >
          {children}
        </ul>
      )}
    </>
  );
}
