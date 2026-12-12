import { safeReturnTo } from "../lib/return-to.js";

// Reicht das Rücksprungziel beim Formular-POST weiter (Gegenstück: returnToOf in lib/return-to).
export function ReturnToField({ returnTo }: { returnTo?: string }) {
  const rt = safeReturnTo(returnTo);
  return rt ? <input type="hidden" name="returnTo" value={rt} /> : null;
}
