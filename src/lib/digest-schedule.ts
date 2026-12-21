import { parseLocal, toLocalDate } from "./datetime.js";

// Fälligkeit und Sperren der Erinnerungs-Mail (digest.ts). Reine Funktionen: Zeit und Zeitzone kommen als Argument.

export const DIGEST_FREQUENCIES = ["off", "daily", "weekly"] as const;
export type DigestFrequency = (typeof DIGEST_FREQUENCIES)[number];

export const isDigestFrequency = (v: unknown): v is DigestFrequency =>
  (DIGEST_FREQUENCIES as readonly unknown[]).includes(v);

export const DIGEST_HOUR = 7; // lokale Uhrzeit des Versands
export const RECENT_LOGIN_HOURS = 24;

// Wochentag (0 = Sonntag) des lokalen Kalendertags.
function weekdayOf(localDay: string): number {
  const [y, m, d] = localDay.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Versandfenster von heute: 07:00 lokal, wenn heute ein Versandtag ist (täglich: Mo-Fr, wöchentlich: Mo), sonst null.
 * Das Fenster gehört immer zum heutigen Tag. Ein verpasster Termin wird also am selben Tag nachgeholt (Neustart um
 * 07:30), nie am Folgetag für den Vortag.
 */
export function digestSlot(frequency: DigestFrequency, now: Date, tz: string): Date | null {
  if (frequency === "off") return null;
  const today = toLocalDate(now, tz);
  const wd = weekdayOf(today);
  const isDay = frequency === "weekly" ? wd === 1 : wd >= 1 && wd <= 5;
  if (!isDay) return null;
  return parseLocal(`${today}T${String(DIGEST_HOUR).padStart(2, "0")}:00`, tz);
}

/**
 * Fällig, wenn das heutige Fenster begonnen hat und noch nicht beansprucht wurde (lastDigestAt vor dem Fenster).
 * Gibt den Fensterbeginn zurück; der Scheduler braucht ihn für das atomare `UPDATE … WHERE last_digest_at < slot`.
 */
export function dueSlot(
  frequency: DigestFrequency,
  lastDigestAt: Date | null,
  now: Date,
  tz: string,
): Date | null {
  const slot = digestSlot(frequency, now, tz);
  if (!slot || now < slot) return null;
  if (lastDigestAt && lastDigestAt >= slot) return null;
  return slot;
}

/**
 * Wer sich gerade erst angemeldet hat, kennt die Badges schon: keine Mail. Ausnahme: Seit dem Login ist ein neuer
 * offener Punkt dazugekommen. Ohne bekannten Login gibt es keine Sperre.
 */
export function suppressedByRecentLogin(
  lastLoginAt: Date | null,
  now: Date,
  hasNew: boolean,
): boolean {
  if (!lastLoginAt || hasNew) return false;
  return now.getTime() - lastLoginAt.getTime() < RECENT_LOGIN_HOURS * 3_600_000;
}
