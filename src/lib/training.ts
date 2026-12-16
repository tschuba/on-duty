export const TRAINING_SOON_DAYS = 90;
export const TRAINING_TITLE_MAX = 200;

export type TrainingStatus = "expired" | "soon" | "valid" | "noExpiry" | "replaced";
export type TrainingLike = {
  id: string;
  memberId: string;
  title: string;
  completedAt: string | null;
  expiresAt: string | null;
};

const normTitle = (s: string) => s.trim().toLowerCase();

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** `today` is a local ISO date (use toLocalDate). A record is replaced when the same member has a later-completed record with the same title. */
export function trainingStatuses(
  records: TrainingLike[],
  today: string,
): Map<string, TrainingStatus> {
  const latest = new Map<string, string>();
  for (const r of records) {
    if (!r.completedAt) continue;
    const k = `${r.memberId}|${normTitle(r.title)}`;
    if (r.completedAt > (latest.get(k) ?? "")) latest.set(k, r.completedAt);
  }
  const soonLimit = addDays(today, TRAINING_SOON_DAYS);
  const out = new Map<string, TrainingStatus>();
  for (const r of records) {
    const newer =
      r.completedAt && (latest.get(`${r.memberId}|${normTitle(r.title)}`) ?? "") > r.completedAt;
    out.set(
      r.id,
      newer
        ? "replaced"
        : !r.expiresAt
          ? "noExpiry"
          : r.expiresAt < today
            ? "expired"
            : r.expiresAt <= soonLimit
              ? "soon"
              : "valid",
    );
  }
  return out;
}

const isDate = (s: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s)) &&
  new Date(s).toISOString().startsWith(s);

export type TrainingInput = {
  title: string;
  completedAt: string | null;
  expiresAt: string | null;
  organizer: string | null;
  notes: string | null;
};

/** Returns the cleaned input or an i18n error key. */
export function parseTrainingInput(
  body: Record<string, unknown>,
  today: string,
): { value: TrainingInput } | { error: "title" | "date" | "dates" | "future" | "order" } {
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string).trim() : "");
  const title = str("title");
  if (!title || title.length > TRAINING_TITLE_MAX) return { error: "title" };
  const completedAt = str("completedAt") || null;
  const expiresAt = str("expiresAt") || null;
  if ((completedAt && !isDate(completedAt)) || (expiresAt && !isDate(expiresAt)))
    return { error: "date" };
  if (!completedAt && !expiresAt) return { error: "dates" };
  if (completedAt && completedAt > today) return { error: "future" };
  if (completedAt && expiresAt && expiresAt < completedAt) return { error: "order" };
  return {
    value: {
      title,
      completedAt,
      expiresAt,
      organizer: str("organizer") || null,
      notes: str("notes") || null,
    },
  };
}

export const TRAINING_SORT_KEYS = [
  "member",
  "title",
  "completedAt",
  "expiresAt",
  "organizer",
] as const;
export type TrainingSortKey = (typeof TRAINING_SORT_KEYS)[number];
export type SortDir = "asc" | "desc";
type SortFields = Record<TrainingSortKey, string | null>;

export const parseTrainingSort = (v?: string): TrainingSortKey | undefined =>
  TRAINING_SORT_KEYS.find((k) => k === v);
export const defaultTrainingDir = (k: TrainingSortKey): SortDir =>
  k === "completedAt" || k === "expiresAt" ? "desc" : "asc";
export const nextTrainingDir = (
  col: TrainingSortKey,
  sort: TrainingSortKey | undefined,
  dir: SortDir,
): SortDir => (sort === col ? (dir === "asc" ? "desc" : "asc") : defaultTrainingDir(col));

// Leere Werte stehen immer zuletzt, unabhängig von der Richtung.
const cmp = (a: string | null, b: string | null, dir: SortDir) =>
  a === b || (!a && !b)
    ? 0
    : !a
      ? 1
      : !b
        ? -1
        : (dir === "asc" ? 1 : -1) * a.localeCompare(b, "de");

/** Standard: Ablaufdatum ↓, Abschlussdatum ↓, Bezeichnung. Eine gewählte Spalte steht davor, der Standard bleibt Tiebreaker. */
export function sortTrainings<T>(
  rows: T[],
  f: (x: T) => SortFields,
  sort?: TrainingSortKey,
  dir?: SortDir,
): T[] {
  const base = (a: SortFields, b: SortFields) =>
    cmp(a.expiresAt, b.expiresAt, "desc") ||
    cmp(a.completedAt, b.completedAt, "desc") ||
    cmp(a.title, b.title, "asc");
  return [...rows].sort((x, y) => {
    const a = f(x),
      b = f(y);
    return (sort && cmp(a[sort], b[sort], dir ?? defaultTrainingDir(sort))) || base(a, b);
  });
}

/** Vergleichsschlüssel für Ausbildungstitel: ohne Groß-/Kleinschreibung, Akzente, Leer- und Satzzeichen („Truppmann Teil1“ = „truppmann teil 1“). */
export const titleKey = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}]+/gu, "");

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

export type CatalogMatchKind = "same" | "contains" | "near";

/** Katalogtreffer zur Eingabe: gleich (nach Normalisierung) vor „enthält“ vor Tippfehler (Abstand ≤ 2, ab 4 Zeichen). */
export function matchCatalog<T extends { title: string }>(
  q: string,
  items: T[],
  limit = 8,
): { item: T; kind: CatalogMatchKind }[] {
  const kq = titleKey(q);
  if (!kq) return [];
  const order: Record<CatalogMatchKind, number> = { same: 0, contains: 1, near: 2 };
  const out: { item: T; kind: CatalogMatchKind }[] = [];
  for (const item of items) {
    const k = titleKey(item.title);
    const kind: CatalogMatchKind | null =
      k === kq
        ? "same"
        : k.includes(kq)
          ? "contains"
          : kq.length >= 4 && distance(k, kq) <= 2
            ? "near"
            : null;
    if (kind) out.push({ item, kind });
  }
  return out
    .sort((a, b) => order[a.kind] - order[b.kind] || a.item.title.localeCompare(b.item.title, "de"))
    .slice(0, limit);
}

const DAY_MS = 86_400_000;
const dayNumber = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / DAY_MS;
};
/** Ganze Tage von `from` bis `to` (beides lokale ISO-Daten); negativ, wenn `to` davor liegt. */
export const daysBetween = (from: string, to: string) => dayNumber(to) - dayNumber(from);

export type Distance = {
  dir: "past" | "future" | "today";
  unit: "days" | "months" | "years";
  count: number;
};
/** Grobe Entfernung für Anzeigetexte: bis 60 Tage in Tagen, bis 24 Monate in Monaten, sonst Jahre. */
export function dateDistance(iso: string, today: string): Distance {
  const diff = daysBetween(today, iso);
  const abs = Math.abs(diff);
  if (diff === 0) return { dir: "today", unit: "days", count: 0 };
  const dir = diff < 0 ? "past" : "future";
  if (abs <= 60) return { dir, unit: "days", count: abs };
  const months = Math.round(abs / 30.4375);
  if (months <= 24) return { dir, unit: "months", count: months };
  return { dir, unit: "years", count: Math.round(abs / 365.25) };
}

/** Gültigkeitsdauer zwischen zwei Daten, gerundet auf Monate; volle Jahre als Jahre. */
export function validitySpan(
  from: string,
  to: string,
): { unit: "months" | "years"; count: number } {
  const months = Math.max(1, Math.round(daysBetween(from, to) / 30.4375));
  return months % 12 === 0
    ? { unit: "years", count: months / 12 }
    : { unit: "months", count: months };
}

/** Anteil der verstrichenen Gültigkeit in Prozent (0–100); ohne beide Daten oder bei Dauer 0: undefined. */
export function elapsedPercent(
  from: string | null,
  to: string | null,
  today: string,
): number | undefined {
  if (!from || !to) return undefined;
  const total = daysBetween(from, to);
  if (total <= 0) return undefined;
  return Math.min(100, Math.max(0, Math.round((daysBetween(from, today) / total) * 100)));
}

/** Sortierrang für Dringlichkeit (kleiner = dringender). */
export const STATUS_RANK: Record<TrainingStatus, number> = {
  expired: 0,
  soon: 1,
  valid: 2,
  noExpiry: 3,
  replaced: 4,
};
