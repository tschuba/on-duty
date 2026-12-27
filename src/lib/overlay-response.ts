import type { Context } from "hono";

// Antwort auf das Speichern aus einem Overlay: htmx-Anfragen bekommen `HX-Redirect` (ganze Seite neu laden,
// Flash bleibt erhalten), alle anderen einen normalen Redirect (Formular ohne JavaScript).
export function overlayRedirect(c: Context, url: string) {
  if (c.req.header("HX-Request")) {
    c.header("HX-Redirect", url);
    return c.body(null, 204);
  }
  return c.redirect(url);
}

// Formular-GET, der als Overlay-Fragment (htmx) oder als Vollseite (direkter Aufruf, Reload, neuer Tab) antwortet.
// Boosted Navigation und History-Restore erwarten eine ganze Seite. Dieselbe URL, zwei Darstellungen: `Vary` setzen,
// sonst zeigt der Zurück-Button ein nacktes Fragment.
export function isOverlayRequest(c: Context): boolean {
  c.header("Vary", "HX-Request");
  c.header("Cache-Control", "private, no-cache");
  return (
    c.req.header("HX-Request") === "true" &&
    c.req.header("HX-Boosted") !== "true" &&
    c.req.header("HX-History-Restore-Request") !== "true"
  );
}

// Auslöser eines Overlay-Formulars: bleibt ein normaler Link (Mittelklick, kein JS), htmx lädt das Fragment ins Overlay.
export const overlayTrigger = (href: string, bodyId = "overlay-body") => ({
  "hx-get": href,
  "hx-target": `#${bodyId}`,
  "hx-swap": "innerHTML",
});
