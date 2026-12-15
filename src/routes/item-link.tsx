import { Hono } from "hono";
import { setCookie } from "hono/cookie";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { lendingItems } from "../db/schema/index.js";
import { auth } from "../auth.js";

export const itemLinkRoutes = new Hono();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Stabiler Ziel-Link für QR-Etiketten: Angemeldet → Inventar-Detail, sonst öffentliche Verleih-Anfrage (falls freigegeben), sonst Login (identisch für unbekannte IDs, nichts preisgeben).
itemLinkRoutes.get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!UUID.test(id)) return c.notFound();
  const detail = `/inventory/${id}`;
  if (await auth.api.getSession({ headers: c.req.raw.headers })) return c.redirect(detail);
  const li = await db.query.lendingItems.findFirst({
    where: eq(lendingItems.inventoryItemId, id),
    with: { inventoryItem: true },
  });
  if (li?.publicRequestable && !li.inventoryItem.retiredAt) return c.redirect(`/lend/${li.id}`);
  // Gleiche Antwort für unbekannt, intern und ausgemustert: nichts über den Gegenstand preisgeben.
  setCookie(c, "returnTo", detail, { httpOnly: true, maxAge: 300, path: "/" });
  return c.redirect("/login");
});
