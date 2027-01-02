import { and, count, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { db } from "../db/index.js";
import { donors, lendingLoans, loanRequests, members, persons } from "../db/schema/index.js";
import { todayInAppZone } from "./datetime.js";
import { normalizePhone } from "./contact.js";

// "Überfällig" = geplantBis in der Vergangenheit und zurückgegebenAm leer —
// analog zum Prüffristen-Pattern in lib/inventory.ts, für die rote Badge-Zahl
// am Verleih-Tab (siehe InventoryTabs in routes/inventory.tsx).
// Analog countOpenApplications (lib/applications.ts) für den Inventar-Tab/Nav-Badge.
export async function countOpenLoanRequests(): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(loanRequests)
    .where(eq(loanRequests.status, "open"));
  return row?.n ?? 0;
}

// Löscht abgelehnte Anfragen älter als retentionDays; die Person nur, wenn sie sonst nirgends
// vorkommt (Verleih, Mitglied, andere Anfrage, Spender). Genehmigte/offene bleiben unberührt.
export async function cleanupRejectedLoanRequests(retentionDays: number): Promise<number> {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - retentionDays);

  const stale = await db.query.loanRequests.findMany({
    where: and(eq(loanRequests.status, "rejected"), lt(loanRequests.reviewedAt, cutoff)),
    columns: { id: true, personId: true },
  });
  if (stale.length === 0) return 0;

  // Batch statt Schleife: erst alle Anfragen löschen, dann Personen ohne weitere Verwendung.
  await db.delete(loanRequests).where(
    inArray(
      loanRequests.id,
      stale.map((r) => r.id),
    ),
  );
  const used = await personsUsedElsewhere([...new Set(stale.map((r) => r.personId))]);
  const unused = [...new Set(stale.map((r) => r.personId))].filter((id) => !used.has(id));
  if (unused.length > 0) await db.delete(persons).where(inArray(persons.id, unused));
  return stale.length;
}

async function personsUsedElsewhere(personIds: string[]): Promise<Set<string>> {
  const [members_, donors_, loans, requests] = await Promise.all([
    db.select({ id: members.personId }).from(members).where(inArray(members.personId, personIds)),
    db.select({ id: donors.personId }).from(donors).where(inArray(donors.personId, personIds)),
    db
      .select({ id: lendingLoans.borrowerPersonId })
      .from(lendingLoans)
      .where(inArray(lendingLoans.borrowerPersonId, personIds)),
    db
      .select({ id: loanRequests.personId })
      .from(loanRequests)
      .where(inArray(loanRequests.personId, personIds)),
  ]);
  return new Set(
    [...members_, ...donors_, ...loans, ...requests]
      .map((r) => r.id)
      .filter((id): id is string => !!id),
  );
}

// Nicht zurückgegeben: abgeholt, Frist vorbei (gleiche Regel wie `loanStatus` = "overdue").
export async function countOverdueLoans(): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(lendingLoans)
    .where(
      and(
        lt(lendingLoans.plannedTo, todayInAppZone()),
        isNull(lendingLoans.returnedAt),
        isNotNull(lendingLoans.pickedUpAt),
      ),
    );
  return row?.n ?? 0;
}

// Abholung nicht erfasst: Frist vorbei, nie abgeholt (`loanStatus` = "pickupMissing").
export async function countPickupMissingLoans(): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(lendingLoans)
    .where(
      and(
        lt(lendingLoans.plannedTo, todayInAppZone()),
        isNull(lendingLoans.returnedAt),
        isNull(lendingLoans.pickedUpAt),
      ),
    );
  return row?.n ?? 0;
}

// Davon die Leihen des Logins selbst (Startseite: eigene Aufgabe statt Vereinskachel).
export async function countOwnPickupMissingLoans(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(lendingLoans)
    .innerJoin(persons, eq(persons.id, lendingLoans.borrowerPersonId))
    .where(
      and(
        eq(persons.userId, userId),
        lt(lendingLoans.plannedTo, todayInAppZone()),
        isNull(lendingLoans.returnedAt),
        isNull(lendingLoans.pickedUpAt),
      ),
    );
  return row?.n ?? 0;
}

// Zeiten optional ("HH:MM" oder "HH:MM:SS" aus der DB) — fehlend = ganzer Tag.
export type LoanRange = {
  plannedFrom: string | null;
  plannedTo: string | null;
  pickedUpAt: string | null;
  returnedAt: string | null;
  plannedFromTime?: string | null;
  plannedToTime?: string | null;
};

// Tatsächliches Datum hat Vorrang pro Rand — siehe Backlog-Doc "Überlappungs-
// Zeitraum pro Vorgang". Ein Vorgang ganz ohne Datum geht nicht in die Prüfung ein.
export function effectiveRange(loan: LoanRange): { from: string; to: string } | null {
  const from = loan.pickedUpAt ?? loan.plannedFrom;
  const to = loan.returnedAt ?? loan.plannedTo;
  if (!from && !to) return null;
  // Zeiten gelten nur für den geplanten Rand; Abhol-/Rückgabetag ist tagesgenau.
  const fromTime =
    !loan.pickedUpAt && loan.plannedFrom ? loan.plannedFromTime?.slice(0, 5) : undefined;
  const toTime = !loan.returnedAt && loan.plannedTo ? loan.plannedToTime?.slice(0, 5) : undefined;
  // Ein offenes Ende (nur von oder nur bis gesetzt) blockiert alles vor/nach
  // dem bekannten Rand — min/max-Sentinel statt Sonderfall-Vergleichslogik.
  return {
    from: from ? `${from}T${fromTime || "00:00"}` : "0000-01-01T00:00",
    to: to ? `${to}T${toTime || "23:59"}` : "9999-12-31T23:59",
  };
}

export function rangesOverlap(
  a: { from: string; to: string },
  b: { from: string; to: string },
): boolean {
  return a.from <= b.to && b.from <= a.to;
}

// overdue = abgeholt, Frist vorbei (nicht zurückgegeben); pickupMissing = Frist vorbei, nie abgeholt (Datenpflege).
export type LoanStatus = "planned" | "active" | "overdue" | "pickupMissing" | "returned";

// Gleiche Regel wie der inline `overdue`-Badge in routes/lending.tsx
// (Vorgangsseite) — hier benannt für die Vorgangsübersicht.
export function loanStatus(l: LoanRange, today: string): LoanStatus {
  if (l.returnedAt) return "returned";
  if (l.plannedTo && l.plannedTo < today) return l.pickedUpAt ? "overdue" : "pickupMissing";
  return l.pickedUpAt ? "active" : "planned";
}

// Verfügbare Menge zum Stichtag — siehe Backlog-Doc "Einzel-Tracking vs. Stückzahl":
// verfügbar = quantity - retiredQuantity - Σ(Menge aller am Stichtag laufenden Vorgänge).
export function availableQuantity(
  item: { quantity: number; retiredQuantity: number },
  loans: (LoanRange & { quantity: number })[],
  today: string,
): number {
  const day = { from: `${today}T00:00`, to: `${today}T23:59` };
  const used = loans.reduce((sum, l) => {
    const range = effectiveRange(l);
    return range && rangesOverlap(range, day) ? sum + l.quantity : sum;
  }, 0);
  return item.quantity - item.retiredQuantity - used;
}

export type ItemStatus = "retired" | "lendable" | "active";

// Ausgemustert gewinnt vor verleihbar; ohne lending:read ist Verleihbarkeit
// unbekannt (`lendable` = false) und das Item gilt als aktiv.
export function itemStatus(item: { retiredAt: unknown }, lendable: boolean): ItemStatus {
  if (item.retiredAt) return "retired";
  return lendable ? "lendable" : "active";
}

export type LoanDateError =
  | "noDates"
  | "plannedToBeforeFrom"
  | "returnedWithoutPickup"
  | "returnedBeforePickup"
  | "timesIncomplete"
  | "plannedToTimeBeforeFrom";

// Tatsachen müssen zueinander passen: Rückgabe setzt Abholung voraus und liegt
// nicht davor; geplantes Ende nicht vor geplantem Start; mindestens ein Datum ist Pflicht.
export function validateLoanDates(l: LoanRange): LoanDateError | null {
  if (!l.plannedFrom && !l.plannedTo && !l.pickedUpAt && !l.returnedAt) return "noDates";
  if (l.plannedFrom && l.plannedTo && l.plannedTo < l.plannedFrom) return "plannedToBeforeFrom";
  const ft = l.plannedFromTime?.slice(0, 5),
    tt = l.plannedToTime?.slice(0, 5);
  if (Boolean(ft) !== Boolean(tt)) return "timesIncomplete";
  if (ft && tt && l.plannedFrom && l.plannedFrom === l.plannedTo && tt <= ft)
    return "plannedToTimeBeforeFrom";
  if (!l.returnedAt) return null;
  if (!l.pickedUpAt) return "returnedWithoutPickup";
  return l.returnedAt < l.pickedUpAt ? "returnedBeforePickup" : null;
}

function addDaysStr(d: string, n: number): string {
  const dt = new Date(`${d}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

// Tage von `from` bis `to` (inklusive), für den öffentlichen Kalender.
// Nur ganztägig belegte Tage: Teiltage bleiben wählbar, der Server prüft dann auf Zeit.
// Einzel-Tracking: ein Verleih, der den ganzen Tag abdeckt. Stückzahl: Restmenge < gewünscht.
export function blockedDays(
  item: { individualTracking: boolean; stock: number },
  loans: (LoanRange & { quantity: number })[],
  wanted: number,
  from: string,
  to: string,
): string[] {
  const ranges = loans.flatMap((l) => {
    const r = effectiveRange(l);
    return r ? [{ r, quantity: l.quantity }] : [];
  });
  const out: string[] = [];
  for (let day = from; day <= to; day = addDaysStr(day, 1)) {
    const covering = ranges.filter(({ r }) => r.from <= `${day}T00:00` && r.to >= `${day}T23:59`);
    const blocked = item.individualTracking
      ? covering.length > 0
      : item.stock > 0 && item.stock - covering.reduce((s, c) => s + c.quantity, 0) < wanted;
    if (blocked) out.push(day);
  }
  return out;
}

// "frei ab HH:MM": spätestes Ende eines Verleihs, der an `date` endet und mit dem Tag überlappt.
export function freeFromTime(loans: LoanRange[], date: string): string | null {
  let latest: string | null = null;
  for (const l of loans) {
    const r = effectiveRange(l);
    if (!r || r.from > `${date}T23:59` || r.to < `${date}T00:00` || r.to.slice(0, 10) !== date)
      continue;
    const time = r.to.slice(11);
    if (time !== "23:59" && (!latest || time > latest)) latest = time;
  }
  return latest;
}

export type AvailabilityCandidate = LoanRange & { quantity: number; id?: string };

// Verfügbarkeitsprüfung — gemeinsam für das Backend-Formular (routes/lending.tsx)
// und die öffentliche Anfrage (routes/lend.tsx). Nur Verleihe zählen, nie offene Anfragen.
export function checkAvailability(
  item: { individualTracking: boolean; stock: number },
  existingLoans: AvailabilityCandidate[],
  candidate: AvailabilityCandidate,
  excludeLoanId?: string,
): { conflict: boolean; freeFrom?: string } {
  if (!item.individualTracking && item.stock > 0 && candidate.quantity > item.stock)
    return { conflict: true };

  const candidateRange = effectiveRange(candidate);
  if (!candidateRange) return { conflict: false };

  const overlapping = existingLoans.filter((l) => {
    if (excludeLoanId && l.id === excludeLoanId) return false;
    const range = effectiveRange(l);
    return range && rangesOverlap(range, candidateRange);
  });

  if (item.individualTracking) {
    if (overlapping.length === 0) return { conflict: false };
    const freeFrom = candidate.plannedFrom
      ? (freeFromTime(existingLoans, candidate.plannedFrom) ?? undefined)
      : undefined;
    return { conflict: true, freeFrom };
  }

  if (item.stock <= 0) return { conflict: false }; // kein brauchbarer Bestand gepflegt — Prüfung entfällt
  const used = overlapping.reduce((sum, l) => sum + l.quantity, 0);
  return { conflict: used + candidate.quantity > item.stock };
}

export type CandidatePerson = {
  id: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  companyName: string | null;
  isMember: boolean;
};

// Kandidaten für die Personenzuordnung beim Genehmigen (Mitglied oder früherer
// Entleiher): stark = gleiche E-Mail oder normalisierte Telefonnummer, sonst
// schwach = gleicher Vor-/Nachname (case-insensitiv). Starke vor schwachen Treffern.
// Mehrere Pool-Zeilen derselben realen Person (z. B. Mitglied + früherer
// Entleiher-Datensatz mit gleicher E-Mail/Telefon) werden zu einem Kandidaten
// zusammengefasst; Mitglied gewinnt, sonst die erste Zeile.
export function matchCandidates(
  request: { firstName: string; lastName: string; email: string | null; phone: string | null },
  pool: CandidatePerson[],
): (CandidatePerson & { strength: "strong" | "weak" })[] {
  const email = request.email?.toLowerCase();
  const phone = request.phone ? normalizePhone(request.phone) : null;
  const name = (p: CandidatePerson) =>
    p.firstName.toLowerCase() === request.firstName.toLowerCase() &&
    p.lastName.toLowerCase() === request.lastName.toLowerCase();
  const strong = pool.filter(
    (p) =>
      (email && p.email?.toLowerCase() === email) ||
      (phone && p.phone && normalizePhone(p.phone) === phone),
  );
  const weak = pool.filter((p) => !strong.includes(p) && name(p));
  const matches = [
    ...strong.map((p) => ({ ...p, strength: "strong" as const })),
    ...weak.map((p) => ({ ...p, strength: "weak" as const })),
  ];

  const dedupeKey = (p: CandidatePerson) => {
    const normPhone = p.phone ? normalizePhone(p.phone) : null;
    if (p.email) return `email:${p.email.toLowerCase()}`;
    if (normPhone) return `phone:${normPhone}`;
    return `name:${p.firstName.toLowerCase()}:${p.lastName.toLowerCase()}:${p.companyName?.toLowerCase() ?? ""}`;
  };
  const byKey = new Map<string, (typeof matches)[number]>();
  for (const m of matches) {
    const key = dedupeKey(m);
    const existing = byKey.get(key);
    if (!existing || (m.isMember && !existing.isMember)) byKey.set(key, m);
  }
  return [...byKey.values()];
}
