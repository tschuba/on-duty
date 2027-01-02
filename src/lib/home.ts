import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  anniversaryYears,
  donations,
  eventRsvps,
  events,
  inventoryInspections,
  inventoryItems,
  lendingItems,
  lendingLoans,
  loanRequests,
  mailLog,
  members,
  persons,
  trainingRecords,
  trainings,
  users,
} from "../db/schema/index.js";
import type { AuthedUser } from "../middleware/auth.js";
import { t } from "../i18n/index.js";
import { env } from "../env.js";
import { anniversaryLabel, generateEvents, mergeEvents } from "./anniversaries.js";
import { countOpenApplications } from "./applications.js";
import {
  balanceAt,
  countOpenEntries,
  countUnbookedDonations,
  hasCash,
  loadCashSettings,
  type FiscalMode,
} from "./cash.js";
import { now, resolveTimezone, todayInAppZone } from "./datetime.js";
import { countOpenReceipts } from "./donations.js";
import { isActiveMember, memberForUser, pendingRsvpWhere, visibilityCondition } from "./events.js";
import { startFromCutoff } from "./fiscal-start.js";
import { formatDate } from "./format.js";
import { countOverdueInspections } from "./inventory.js";
import {
  countOpenLoanRequests,
  countOverdueLoans,
  countOwnPickupMissingLoans,
  countPickupMissingLoans,
} from "./lending.js";
import { canReadLending } from "./lending-perms.js";
import { memberStatus } from "./member-status.js";
import { inScope } from "./member-scope.js";
import { loadMembersWithRelations } from "./members-query.js";
import {
  canReadOrgTab,
  isImpressumComplete,
  loadOrgConfig,
  missingReceiptFields,
} from "./org-config.js";
import { isSmtpConfigured } from "./mail.js";
import { addMonths } from "./quick-range.js";
import { countPendingUsers } from "./registration.js";
import { TRAINING_SOON_DAYS, trainingStatuses } from "./training.js";
import { isFormer } from "./status.js";

// Daten der Startseite (`/`). Jeder Loader prüft die Rechte selbst und liefert bei fehlendem Recht [] bzw. null;
// die Route lädt die Blöcke einzeln nach (HTMX), ein Fehler betrifft nur seinen Block.

export type Tone = "err" | "warn" | "info";
/** Eine Zeile in „Aufgaben“. Ohne `href` nicht klickbar (Ziel für den Nutzer nicht erreichbar). */
export type TaskItem = {
  title: string;
  detail: string;
  href?: string;
  tone: Tone;
  /** Termin mit offener Antwort: die Zeile zeigt Zu-/Absage-Buttons (nur bei genau einem offenen Termin). */
  rsvpEventId?: string;
};
/** Kachel in „Aufgaben · Verein“. */
export type TaskTile = { label: string; value: number; detail: string; href: string; tone: Tone };

const has = (user: Pick<AuthedUser, "permissions">, ...p: string[]) =>
  p.some((x) => user.permissions.has(x as never));

/** Text mit Singular-Variante (`<key>.one`), wenn `count` 1 ist. */
const tn = (key: string, count: number, params: Record<string, string | number> = {}) =>
  t((count === 1 ? `${key}.one` : key) as never, { count, ...params });

/** Zeilen und Kacheln nach Anzahl: leer, flach (bis 3 Einträge, eigene zuerst) oder in zwei Gruppen. */
export const FLAT_TASK_LIMIT = 3;
export const OWN_TASK_LIMIT = 3;

export type TaskLayout =
  | { mode: "none" }
  | { mode: "empty" }
  | { mode: "error" }
  | { mode: "flat"; rows: TaskItem[]; partial: boolean }
  | {
      mode: "grouped";
      own: TaskItem[];
      ownExtra: number;
      tiles: TaskTile[];
      notes: TaskItem[];
      partial: boolean;
    };

const TONE_ORDER: Record<Tone, number> = { err: 0, warn: 1, info: 2 };
/** Dringendes zuerst (rot, gelb, Info); bei gleicher Stufe bleibt die Reihenfolge erhalten. */
const byTone = <T extends { tone: Tone }>(list: T[]): T[] =>
  [...list].sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);

export function buildTaskLayout(input: {
  /** Hat der Nutzer überhaupt eine Aufgabenquelle (Recht oder verknüpfte Person)? */
  hasSource: boolean;
  own: TaskItem[];
  tiles: TaskTile[];
  notes: TaskItem[];
  /** Mindestens eine Quelle konnte nicht geladen werden: dann kein „Alles erledigt“. */
  failed?: boolean;
}): TaskLayout {
  if (!input.hasSource) return { mode: "none" };
  const own = input.own.slice(0, OWN_TASK_LIMIT);
  // Gezählt wird alles, nicht nur die angezeigten: sonst verschwinden eigene Aufgaben über dem Limit.
  const total = input.own.length + input.tiles.length + input.notes.length;
  if (total === 0) return input.failed ? { mode: "error" } : { mode: "empty" };
  if (total <= FLAT_TASK_LIMIT) {
    const tileRows = input.tiles.map(
      (x): TaskItem => ({
        title: `${x.label}: ${x.value}`,
        detail: x.detail,
        href: x.href,
        tone: x.tone,
      }),
    );
    return {
      mode: "flat",
      rows: [...input.own, ...byTone([...tileRows, ...input.notes])],
      partial: !!input.failed,
    };
  }
  return {
    mode: "grouped",
    own,
    ownExtra: Math.max(0, input.own.length - OWN_TASK_LIMIT),
    tiles: byTone(input.tiles),
    notes: byTone(input.notes),
    partial: !!input.failed,
  };
}

/** Beginn des laufenden Geschäftsjahres (JJJJ-MM-TT) aus den Kasseneinstellungen; ohne gültige Einstellung das Kalenderjahr. */
export function fiscalPeriodStart(
  today: string,
  s: { mode: FiscalMode; cutoff: string },
  anniversaryCutoff: string = env.ANNIVERSARY_CUTOFF,
): string {
  const cutoff =
    s.mode === "calendar"
      ? "12-31"
      : s.mode === "anniversary"
        ? s.cutoff || anniversaryCutoff
        : s.cutoff;
  const start = startFromCutoff(cutoff) || "01-01";
  const y = Number(today.slice(0, 4));
  const candidate = `${y}-${start}`;
  return candidate <= today ? candidate : `${y - 1}-${start}`;
}

// ── Aufgaben: Verein ────────────────────────────────────────────────────────

export async function loadTaskTiles(user: AuthedUser): Promise<TaskTile[]> {
  const canCash = hasCash(user.permissions, "manage");
  const [
    applications,
    receipts,
    cashOpen,
    unbooked,
    inspections,
    loans,
    requests,
    pending,
    pickupMissing,
    ownPickupMissing,
  ] = await Promise.all([
    has(user, "applications:read") ? countOpenApplications() : 0,
    has(user, "donations:issue-receipts") ? countOpenReceipts() : 0,
    canCash ? countOpenEntries() : 0,
    canCash ? countUnbookedDonations() : 0,
    // Wie Menüzähler und Zielseite: Lesen genügt.
    has(user, "inventory:read") ? countOverdueInspections() : 0,
    has(user, "lending:manage") ? countOverdueLoans() : 0,
    has(user, "lending:manage") ? countOpenLoanRequests() : 0,
    has(user, "system:admin") ? countPendingUsers() : 0,
    has(user, "lending:manage") ? countPickupMissingLoans() : 0,
    has(user, "lending:manage") ? countOwnPickupMissingLoans(user.id) : 0,
  ]);
  const tiles: TaskTile[] = [];
  const add = (cond: number, tile: TaskTile) => cond > 0 && tiles.push(tile);
  add(applications, {
    label: t("home.tile.applications"),
    value: applications,
    detail: t("home.tile.applications.detail"),
    href: "/members?status=requested",
    tone: "warn",
  });
  add(receipts, {
    label: t("home.tile.receipts"),
    value: receipts,
    detail: t("home.tile.receipts.detail"),
    href: "/donations?receipt=open",
    tone: "warn",
  });
  add(cashOpen, {
    label: t("home.tile.cash"),
    value: cashOpen,
    detail: t("home.tile.cash.detail"),
    href: "/cash?status=open",
    tone: "warn",
  });
  add(unbooked, {
    label: t("home.tile.unbooked"),
    value: unbooked,
    detail: t("home.tile.unbooked.detail"),
    href: "/donations",
    tone: "warn",
  });
  add(inspections, {
    label: t("home.tile.inspections"),
    value: inspections,
    detail: t("home.tile.inspections.detail"),
    href: "/inventory/inspections",
    tone: "err",
  });
  // Nicht zurückgegebene Leihen (abgeholt) gehen vor; ohne sie zählt die Kachel die Anfragen.
  if (loans > 0)
    tiles.push({
      label: t("home.tile.loansOverdue"),
      value: loans,
      detail: requests > 0 ? tn("home.tile.loansOverdue.requests", requests) : "",
      href: "/inventory/lending?status=overdue&start=&end=",
      tone: "err",
    });
  else
    add(requests, {
      label: t("home.tile.loanRequests"),
      value: requests,
      detail: t("home.tile.loanRequests.detail"),
      href: "/inventory/lending?status=requested",
      tone: "info",
    });
  // Datenpflege, nicht dringend: Frist vorbei, aber nie eine Ausgabe erfasst.
  // Betrifft es nur die eigenen Leihen, steht es schon unter „Für mich“ (keine Doppelung).
  add(pickupMissing > ownPickupMissing ? pickupMissing : 0, {
    label: t("home.tile.pickupMissing"),
    value: pickupMissing,
    detail: t("home.tile.pickupMissing.detail"),
    href: "/inventory/lending?status=pickupMissing&start=&end=",
    tone: "warn",
  });
  add(pending, {
    label: t("home.tile.users"),
    value: pending,
    detail: t("home.tile.users.detail"),
    href: "/admin/users",
    tone: "warn",
  });
  return tiles;
}

/** Systemhinweise: nur wenn sie zutreffen. Mail-Konflikte, Mailfehler und SMTP nur für `system:admin`, Stammdaten auch für `org:write`. */
export async function loadSystemNotes(user: AuthedUser): Promise<TaskItem[]> {
  const admin = has(user, "system:admin");
  // Stammdaten-Hinweise nur für Nutzer, die sie auch bearbeiten dürfen (sonst führt der Link ins Leere).
  const org = has(user, "org:write");
  if (!admin && !org) return [];
  const since = new Date(now().getTime() - 7 * 86_400_000);
  const [conflicts, failed, orgConfig] = await Promise.all([
    admin
      ? db.select({ n: count() }).from(users).where(isNotNull(users.pendingEmail))
      : Promise.resolve([{ n: 0 }]),
    admin
      ? db
          .select({ n: count() })
          .from(mailLog)
          .where(and(eq(mailLog.status, "failed"), gte(mailLog.sentAt, since)))
      : Promise.resolve([{ n: 0 }]),
    org ? loadOrgConfig() : Promise.resolve(null),
  ]);
  const notes: TaskItem[] = [];
  const nConflicts = Number(conflicts[0]?.n ?? 0);
  const nFailed = Number(failed[0]?.n ?? 0);
  if (nConflicts > 0)
    notes.push({
      title: tn("home.note.mailConflicts", nConflicts),
      detail: t("home.note.mailConflicts.detail"),
      href: "/admin/users",
      tone: "warn",
    });
  if (nFailed > 0)
    notes.push({
      title: tn("home.note.mailFailed", nFailed),
      detail: t("home.note.mailFailed.detail"),
      tone: "err",
    });
  if (admin && !isSmtpConfigured())
    notes.push({
      title: t("home.note.smtp"),
      detail: t("home.note.smtp.detail"),
      href: "/admin/config",
      tone: "err",
    });
  if (orgConfig) {
    if (!isImpressumComplete(orgConfig))
      notes.push({
        title: t("home.note.impressum"),
        detail: t("home.note.impressum.detail"),
        href: "/organisation",
        tone: "warn",
      });
    const missing = missingReceiptFields(orgConfig);
    // Nur Reiter zählen, die der Nutzer lesen darf (wie der Menüzähler).
    const readable = (["master", "tax"] as const).filter((tab) =>
      canReadOrgTab(user.permissions, tab),
    );
    if (readable.some((tab) => missing[tab].length > 0))
      notes.push({
        title: t("home.note.receipt"),
        detail: t("home.note.receipt.detail"),
        href: "/organisation",
        tone: "warn",
      });
  }
  return notes;
}

// ── Aufgaben: Für mich ──────────────────────────────────────────────────────

const URGENCY = { overdue: 0, soon: 1, open: 2, info: 3 } as const;
type Ranked = TaskItem & { rank: number };

/** Ist das Login mit einer Person verknüpft? Nur dann gibt es eigene Aufgaben (und „Alles erledigt“ ist aussagekräftig). */
export async function hasLinkedPerson(user: AuthedUser): Promise<boolean> {
  const [row] = await db
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.userId, user.id))
    .limit(1);
  return !!row;
}

/**
 * Eigene Aufgaben des Logins: Leihen, Leihanfragen, Ausbildungen, Termine ohne Antwort.
 * Ohne verknüpfte Person gibt es nichts (kein Fehler). Reihenfolge: überfällig, bald fällig, offen.
 */
export async function loadOwnTasks(user: AuthedUser): Promise<TaskItem[]> {
  const [person] = await db
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.userId, user.id))
    .limit(1);
  if (!person) return [];
  const today = todayInAppZone();
  const member = await memberForUser(user.id);
  const activeMember = member && isActiveMember(member) ? member : undefined;

  const [loans, requests, records, rsvps] = await Promise.all([
    db
      .select({
        name: inventoryItems.name,
        plannedTo: lendingLoans.plannedTo,
        pickedUpAt: lendingLoans.pickedUpAt,
      })
      .from(lendingLoans)
      .innerJoin(lendingItems, eq(lendingItems.id, lendingLoans.lendingItemId))
      .innerJoin(inventoryItems, eq(inventoryItems.id, lendingItems.inventoryItemId))
      .where(
        and(
          eq(lendingLoans.borrowerPersonId, person.id),
          isNull(lendingLoans.returnedAt),
          isNotNull(lendingLoans.plannedTo),
          lte(lendingLoans.plannedTo, today),
        ),
      ),
    db
      .select({
        name: inventoryItems.name,
        status: loanRequests.status,
        token: loanRequests.statusToken,
        reviewedAt: loanRequests.reviewedAt,
      })
      .from(loanRequests)
      .innerJoin(lendingItems, eq(lendingItems.id, loanRequests.lendingItemId))
      .innerJoin(inventoryItems, eq(inventoryItems.id, lendingItems.inventoryItemId))
      .where(eq(loanRequests.personId, person.id)),
    activeMember
      ? db
          .select({
            id: trainingRecords.id,
            memberId: trainingRecords.memberId,
            title: trainings.title,
            completedAt: trainingRecords.completedAt,
            expiresAt: trainingRecords.expiresAt,
          })
          .from(trainingRecords)
          .innerJoin(trainings, eq(trainings.id, trainingRecords.trainingId))
          .where(eq(trainingRecords.memberId, activeMember.id))
      : Promise.resolve([]),
    activeMember
      ? db
          .select({ id: events.id, title: events.title, startsAt: events.startsAt })
          .from(events)
          .where(pendingRsvpWhere(activeMember.id))
          .orderBy(asc(events.startsAt))
          .limit(20)
      : Promise.resolve([]),
  ]);

  const out: Ranked[] = [];
  const canLending = has(user, "lending:read", "lending:manage");
  for (const l of loans) {
    const overdue = (l.plannedTo ?? today) < today;
    if (!l.pickedUpAt) {
      // Nie abgeholt: keine Rückgabe fällig, nur Datenpflege für Verwaltende.
      if (overdue && has(user, "lending:manage"))
        out.push({
          title: t("home.own.loan.pickupMissing", { item: l.name }),
          detail: t("home.own.loan.pickupMissing.detail", { date: formatDate(l.plannedTo) }),
          href: "/inventory/lending?status=pickupMissing&start=&end=",
          tone: "warn",
          rank: URGENCY.open,
        });
      continue;
    }
    out.push({
      title: t("home.own.loan", { item: l.name }),
      detail: overdue
        ? t("home.own.loan.overdue", { date: formatDate(l.plannedTo) })
        : t("home.own.loan.today"),
      href: canLending ? "/inventory/lending" : undefined,
      tone: overdue ? "err" : "warn",
      rank: overdue ? URGENCY.overdue : URGENCY.soon,
    });
  }
  const recent = now().getTime() - 7 * 86_400_000;
  for (const r of requests) {
    const decided = r.status !== "open";
    if (decided && !(r.reviewedAt && r.reviewedAt.getTime() >= recent)) continue;
    out.push({
      title: t("home.own.request", { item: r.name }),
      detail: t(`home.own.request.${r.status}` as never),
      href: `/lend/status/${r.token}`,
      tone: "info",
      // Entschiedene Anfragen sind nur Auskunft und kommen nach den echten Aufgaben.
      rank: decided ? URGENCY.info : URGENCY.open,
    });
  }
  const status = trainingStatuses(records, today);
  for (const r of records) {
    const s = status.get(r.id);
    if (s !== "expired" && s !== "soon") continue;
    out.push({
      title: t(s === "expired" ? "home.own.training.expired" : "home.own.training.soon", {
        title: r.title,
      }),
      detail: t(
        s === "expired" ? "home.own.training.expired.detail" : "home.own.training.soon.detail",
        {
          date: formatDate(r.expiresAt),
        },
      ),
      href: has(user, "training:read") ? "/members?view=training" : undefined,
      tone: s === "expired" ? "err" : "warn",
      rank: s === "expired" ? URGENCY.overdue : URGENCY.soon,
    });
  }
  // Ein offener Termin: direkt antworten. Mehrere: eine Sammelzeile (sonst füllen sie die Aufgabenliste).
  if (rsvps.length === 1) {
    const e = rsvps[0];
    out.push({
      title: t("home.own.rsvp", { title: e.title }),
      detail: t("home.own.rsvp.detail", { date: formatDate(todayInAppZone(e.startsAt)) }),
      href: `/events/${e.id}`,
      tone: "info",
      rank: URGENCY.open,
      rsvpEventId: e.id,
    });
  } else if (rsvps.length > 1) {
    const first = rsvps[0];
    out.push({
      title: t("home.own.rsvp.many", { count: rsvps.length }),
      detail: t("home.own.rsvp.many.detail", {
        title: first.title,
        date: formatDate(todayInAppZone(first.startsAt)),
      }),
      href: "/events",
      tone: "info",
      rank: URGENCY.open,
    });
  }
  return out.sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...item }) => item);
}

// ── Demnächst ───────────────────────────────────────────────────────────────

export type SoonEvent = {
  id: string;
  title: string;
  startsAt: Date;
  allDay: boolean;
  location: string | null;
  isPublic: boolean;
  /** "yes" | "no" = eigene Antwort, "open" = Antwort steht aus, null = keine Anmeldung. */
  rsvp: "yes" | "no" | "open" | null;
};

export const SOON_EVENT_LIMIT = 5;

export async function loadUpcomingEvents(user: AuthedUser): Promise<SoonEvent[]> {
  const at = now();
  const member = await memberForUser(user.id);
  const activeMember = member && isActiveMember(member) ? member : undefined;
  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      startsAt: events.startsAt,
      rsvpDeadline: events.rsvpDeadline,
      allDay: events.allDay,
      location: events.location,
      visibility: events.visibility,
      rsvpEnabled: events.rsvpEnabled,
      answer: eventRsvps.status,
    })
    .from(events)
    .leftJoin(
      eventRsvps,
      and(
        eq(eventRsvps.eventId, events.id),
        activeMember ? eq(eventRsvps.memberId, activeMember.id) : sql`false`,
      ),
    )
    .where(and(visibilityCondition(user), isNull(events.cancelledAt), gte(events.endsAt, at)))
    .orderBy(asc(events.startsAt))
    .limit(SOON_EVENT_LIMIT);
  // „Antwort offen“ nur, wo auch der Menüzähler eine offene Antwort sieht (eingeladen, beantwortbar).
  const openIds = new Set(
    activeMember && rows.length
      ? (
          await db
            .select({ id: events.id })
            .from(events)
            .where(
              and(
                inArray(
                  events.id,
                  rows.map((r) => r.id),
                ),
                pendingRsvpWhere(activeMember.id),
              ),
            )
        ).map((r) => r.id)
      : [],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    startsAt: r.startsAt,
    allDay: r.allDay,
    location: r.location,
    isPublic: r.visibility === "public",
    rsvp: r.answer ?? (openIds.has(r.id) ? "open" : null),
  }));
}

export type AnniversaryType = "service" | "membership" | "both";
export type SoonAnniversary = {
  memberId: string;
  name: string;
  kind: string;
  type: AnniversaryType;
  years: number;
  date: string;
};

export const ANNIVERSARY_MONTHS_AHEAD = 1;

/** Jubiläen der nächsten 30 Tage, gefiltert wie `/anniversaries` nach dem Mitgliederbereich des Nutzers. */
export async function loadUpcomingAnniversaries(user: AuthedUser): Promise<SoonAnniversary[]> {
  // Namen nur mit Mitgliederrecht: ohne `members:read` wäre der Mitgliederbereich sonst „alle“ (siehe requireAuth).
  if (!has(user, "members:read")) return [];
  const today = todayInAppZone();
  const end = addMonths(today, ANNIVERSARY_MONTHS_AHEAD);
  const [rows, years] = await Promise.all([
    loadMembersWithRelations(),
    db.select().from(anniversaryYears),
  ]);
  const visible = rows
    .map(({ person, assignments, ...m }) => ({
      id: m.id,
      firstName: person?.firstName ?? "",
      lastName: person?.lastName ?? "",
      birthDate: person?.birthDate ?? null,
      entryDate: m.entryDate,
      firstEntryDate: m.firstEntryDate,
      status: memberStatus(m, person?.birthDate, assignments),
    }))
    .filter((m) => inScope(user.memberScope?.read, m.status));
  return mergeEvents(
    generateEvents(visible, years, env.ANNIVERSARY_CUTOFF, today, end).filter(
      (e) => e.kind === "anniversary",
    ),
  )
    .slice(0, SOON_EVENT_LIMIT)
    .map((e) => ({
      memberId: e.memberId,
      name: `${e.lastName}, ${e.firstName}`,
      kind: anniversaryLabel(e),
      type:
        e.types?.length === 2 ? "both" : e.types?.[0] === "membership" ? "membership" : "service",
      years: e.years,
      date: e.date,
    }));
}

// ── Übersicht ───────────────────────────────────────────────────────────────

export type Stat = { key: string; label: string; value: string; detail: string; href: string };

const eur = (v: number) =>
  `${v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

async function memberStat(user: AuthedUser, since: string, today: string): Promise<Stat | null> {
  if (!has(user, "members:read")) return null;
  const rows = await loadMembersWithRelations();
  let current = 0;
  let active = 0;
  let joined = 0;
  let left = 0;
  for (const { person, assignments, ...m } of rows) {
    const status = memberStatus(m, person?.birthDate, assignments);
    if (!inScope(user.memberScope?.read, status)) continue;
    if (!isFormer(status)) {
      current++;
      if (status === "active") active++;
      if (m.entryDate >= since) joined++;
    } else {
      const gone = m.exitDate ?? m.deathDate;
      if (gone && gone >= since && gone <= today) left++;
    }
  }
  const scoped = !!user.memberScope && user.memberScope.read !== "all";
  return {
    key: "members",
    label: t("home.stat.members"),
    value: String(active),
    detail: t(scoped ? "home.stat.members.detail.scoped" : "home.stat.members.detail", {
      total: current,
      joined,
      left,
      since: formatDate(since).slice(0, 6),
    }),
    href: "/members",
  };
}

async function donationStat(user: AuthedUser, since: string, today: string): Promise<Stat | null> {
  if (!has(user, "donations:read")) return null;
  const [row] = await db
    .select({ n: count(), sum: sql<string>`coalesce(sum(${donations.amount}), 0)` })
    .from(donations)
    .where(and(gte(donations.date, since), lte(donations.date, today)));
  return {
    key: "donations",
    label: t("home.stat.donations"),
    value: eur(Number(row?.sum ?? 0)),
    detail: tn("home.stat.donations.detail", Number(row?.n ?? 0), {
      since: formatDate(since).slice(0, 6),
    }),
    href: `/donations?from=${since}`,
  };
}

async function cashStat(user: AuthedUser, today: string): Promise<Stat | null> {
  // `cash:report` allein reicht bewusst nicht: der Kassenstand verlangt mindestens Lesen.
  if (!hasCash(user.permissions, "read")) return null;
  return {
    key: "cash",
    label: t("home.stat.cash"),
    value: eur(await balanceAt(today)),
    detail: t("home.stat.cash.detail"),
    href: "/cash",
  };
}

async function inventoryStat(user: AuthedUser): Promise<Stat | null> {
  if (!has(user, "inventory:read")) return null;
  const [items, planned, overdue] = await Promise.all([
    db.select({ n: count() }).from(inventoryItems).where(isNull(inventoryItems.retiredAt)),
    db
      .select({ n: count() })
      .from(inventoryInspections)
      .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryInspections.inventoryItemId))
      .where(and(isNull(inventoryItems.retiredAt), isNotNull(inventoryInspections.dueDate))),
    countOverdueInspections(),
  ]);
  const total = Number(planned[0]?.n ?? 0);
  return {
    key: "inventory",
    label: t("home.stat.inventory"),
    value: String(Number(items[0]?.n ?? 0)),
    detail:
      total > 0
        ? t("home.stat.inventory.detail", { pct: Math.round(((total - overdue) / total) * 100) })
        : t("home.stat.inventory.plain"),
    href: "/inventory",
  };
}

async function lendingStat(user: AuthedUser): Promise<Stat | null> {
  if (!canReadLending(user.permissions)) return null;
  const [row] = await db
    .select({ n: sql<string>`coalesce(sum(${lendingLoans.quantity}), 0)` })
    .from(lendingLoans)
    .where(and(isNotNull(lendingLoans.pickedUpAt), isNull(lendingLoans.returnedAt)));
  const overdue = await countOverdueLoans();
  return {
    key: "lending",
    label: t("home.stat.lending"),
    value: String(Number(row?.n ?? 0)),
    detail:
      overdue > 0
        ? t("home.stat.lending.detail.overdue", { count: overdue })
        : t("home.stat.lending.detail"),
    href: "/inventory/lending",
  };
}

async function trainingStat(user: AuthedUser, today: string): Promise<Stat | null> {
  if (!has(user, "training:read")) return null;
  // Nachweise ausgeschiedener Mitglieder zählen nicht (sie würden die Quote verzerren).
  const rows = await db
    .select({
      id: trainingRecords.id,
      memberId: trainingRecords.memberId,
      title: trainings.title,
      completedAt: trainingRecords.completedAt,
      expiresAt: trainingRecords.expiresAt,
    })
    .from(trainingRecords)
    .innerJoin(trainings, eq(trainings.id, trainingRecords.trainingId))
    .innerJoin(members, eq(members.id, trainingRecords.memberId))
    .where(and(isNull(members.exitDate), isNull(members.deathDate)));
  const status = trainingStatuses(rows, today);
  // Ersetzte Nachweise (es gibt einen neueren derselben Ausbildung) zählen nicht mit.
  const current = [...status.values()].filter((s) => s !== "replaced");
  if (current.length === 0) return null;
  const valid = current.filter((s) => s !== "expired").length;
  const soon = current.filter((s) => s === "soon").length;
  return {
    key: "training",
    label: t("home.stat.training"),
    value: `${Math.round((valid / current.length) * 100)} %`,
    detail:
      soon > 0
        ? tn("home.stat.training.detail", soon, { days: TRAINING_SOON_DAYS })
        : t("home.stat.training.detail.none"),
    href: "/members?view=training",
  };
}

/** Kennzahlen; nur mit passendem Recht, Fehler einer Kennzahl lassen die übrigen stehen. */
export async function loadStats(user: AuthedUser): Promise<Stat[]> {
  const today = todayInAppZone();
  const settings = await loadCashSettings().catch(() => ({
    mode: "calendar" as const,
    cutoff: "",
    basis: "paid" as const,
  }));
  const since = fiscalPeriodStart(today, settings);
  const settled = await Promise.allSettled([
    memberStat(user, since, today),
    donationStat(user, since, today),
    cashStat(user, today),
    inventoryStat(user),
    lendingStat(user),
    trainingStat(user, today),
  ]);
  return settled.flatMap((r) => (r.status === "fulfilled" && r.value ? [r.value] : []));
}

/** Die Übersicht erscheint erst ab zwei Kennzahlen. */
export const MIN_STATS = 2;

/** Zeitzone für die Anzeige der Termine. */
export const homeTimezone = () => resolveTimezone();
