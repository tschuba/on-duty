// Saisonschmuck: welche Dekoration gerade aktiv ist. Rein und ohne DB, damit testbar;
// der Admin-Schalter (`decoration`, src/lib/settings.ts) wird im Layout ausgewertet.
// Weitere Anlässe: Eintrag in `activeDecoration` ergänzen und im Layout/CSS die Dekoration anbinden.

export type Decoration = "snow";

const DAY = 86_400_000;

/** 1. Advent = vier Sonntage vor dem 25.12. (der 4. Advent ist der letzte Sonntag vor dem 25.12.). */
export function firstAdvent(year: number): Date {
  const christmas = Date.UTC(year, 11, 25);
  const weekday = new Date(christmas).getUTCDay() || 7; // Sonntag = 7
  return new Date(christmas - (weekday + 21) * DAY);
}

/** Kalendertag (YYYY-MM-DD) in der Zeitzone `tz`. */
export function dayIn(tz: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Aktive Dekoration für einen Kalendertag (YYYY-MM-DD): Schnee vom 1. Advent bis 6. Januar. */
export function activeDecoration(day: string): Decoration | null {
  const [y, m, d] = day.split("-").map(Number);
  if (m === 1 && d <= 6) return "snow";
  return Date.UTC(y, m - 1, d) >= firstAdvent(y).getTime() ? "snow" : null;
}
