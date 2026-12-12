import { getSettings } from "./settings.js";
import { resolveTimezone } from "./datetime.js";
import { activeDecoration, dayIn, type Decoration } from "./seasons.js";

// Aktive Saison-Dekoration für das Layout. Wirft nie (Fehlerseiten bei DB-Ausfall) und ist nur bei
// ausdrücklichem Admin-Wert "auto" aktiv.
export async function loadDecoration(now: Date = new Date()): Promise<Decoration | null> {
  try {
    if ((await getSettings()).decoration !== "auto") return null;
    return activeDecoration(dayIn(resolveTimezone(), now));
  } catch {
    return null;
  }
}
