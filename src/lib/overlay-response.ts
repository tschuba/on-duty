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
