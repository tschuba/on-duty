import { and, asc, count, eq, gt, isNotNull, isNull, lt, lte, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  appRolePermissions,
  applications,
  cashEntries,
  events,
  inventoryInspections,
  inventoryItems,
  lendingItems,
  lendingLoans,
  loanRequests,
  userAppRoles,
} from "../db/schema/index.js";
import { t } from "../i18n/index.js";
import { countOpenApplications } from "./applications.js";
import { countOpenEntries, countUnbookedDonations } from "./cash.js";
import { formatDay, resolveTimezone, todayInAppZone } from "./datetime.js";
import { countOpenReceipts } from "./donations.js";
import { isActiveMember, memberForUser, pendingRsvpWhere } from "./events.js";
import { countOverdueInspections } from "./inventory.js";
import { countOpenLoanRequests, countOverdueLoans, countPickupMissingLoans } from "./lending.js";
import { canReadLending } from "./lending-perms.js";
import { canReadOrgTab, loadOrgConfig, missingReceiptFields } from "./org-config.js";
import { countFailedMails, mayReadMailFailures } from "./mail-failures.js";
import { countPendingUsers } from "./registration.js";

// Erinnerungs-Mail zu offenen Punkten. Die Bereiche und Zähler entsprechen den Badges der Navigation (layout.tsx).
// Datenschutz: nur Angaben ohne Personenbezug und ohne Beträge (Gerät, Termin, Datum). Namen, Adressen und
// Geldbeträge stehen nie in der Mail; sie sind nur hinter dem Login-Link sichtbar.

export const DIGEST_MAX_ITEMS = 5;

export interface DigestSection {
  key: string;
  label: string;
  href: string; // relativ, die Mail setzt die App-URL davor
  count: number; // wie das Badge
  parts: string[]; // Teilzahlen, z. B. "2 überfällig"
  items: string[]; // höchstens DIGEST_MAX_ITEMS, Dringendes zuerst
  more: number; // count - items.length (nie negativ)
  fresh: number; // offene Punkte, die seit `newSince` dazugekommen sind
}

export interface Digest {
  sections: DigestSection[];
  total: number; // Summe der Bereichszähler, ohne Org-Hinweis
  orgIncomplete: boolean;
  hasNew: boolean; // seit `newSince` ist mindestens ein offener Punkt dazugekommen
}

// Berechtigungen eines Nutzers ohne Session (wie requireAuth).
export async function loadPermissions(userId: string): Promise<Set<string>> {
  const rows = await db
    .select({ permission: appRolePermissions.permission })
    .from(userAppRoles)
    .innerJoin(appRolePermissions, eq(appRolePermissions.roleId, userAppRoles.roleId))
    .where(eq(userAppRoles.userId, userId));
  return new Set(rows.map((r) => r.permission));
}

const num = (rows: { n: unknown }[]) => Number(rows[0]?.n ?? 0);
const plural = (n: number, one: Parameters<typeof t>[0], other: Parameters<typeof t>[0]) =>
  t(n === 1 ? one : other, { count: n });
// "YYYY-MM-DD" (Spalte vom Typ date) in Anzeigeform; Mittag UTC vermeidet Tagesverschiebung durch die Zeitzone.
const day = (d: string) => formatDay(new Date(`${d}T12:00:00Z`), resolveTimezone());

function section(
  key: string,
  label: string,
  href: string,
  count: number,
  parts: string[],
  items: string[],
  fresh: number,
): DigestSection {
  const shown = items.slice(0, DIGEST_MAX_ITEMS);
  return {
    key,
    label,
    href,
    count,
    parts: parts.filter(Boolean),
    items: shown,
    more: shown.length ? Math.max(0, count - shown.length) : 0, // Bereiche nur mit Zahl haben kein „weitere“
    fresh,
  };
}

/**
 * Baut die Zusammenfassung für einen Nutzer. `newSince` (letzter Login): zählt, was seitdem dazugekommen ist.
 * Bereiche ohne Treffer fehlen im Ergebnis. Ein Bereich ohne Anlagedatum liefert nie `fresh`.
 */
export async function buildDigest(
  user: { id: string },
  opts: { newSince?: Date } = {},
): Promise<Digest> {
  const perms = await loadPermissions(user.id);
  const has = (p: string) => perms.has(p);
  const since = opts.newSince;
  const sinceDay = since ? todayInAppZone(since) : undefined;
  const today = todayInAppZone();
  const out: DigestSection[] = [];

  // Termine: offene Rückmeldungen des Nutzers (nur aktive Mitglieder).
  const member = await memberForUser(user.id).catch(() => undefined);
  if (member && isActiveMember(member)) {
    const where = pendingRsvpWhere(member.id);
    const [n, fresh, rows] = await Promise.all([
      db.select({ n: count() }).from(events).where(where),
      since
        ? db
            .select({ n: count() })
            .from(events)
            .where(and(where, gt(events.createdAt, since)))
        : [],
      db
        .select({ title: events.title, startsAt: events.startsAt })
        .from(events)
        .where(where)
        .orderBy(asc(events.startsAt))
        .limit(DIGEST_MAX_ITEMS),
    ]);
    const c = num(n);
    if (c > 0)
      out.push(
        section(
          "events",
          t("common.nav.events"),
          "/events",
          c,
          [plural(c, "digest.part.events.one", "digest.part.events.other")],
          rows.map((r) =>
            t("digest.item.event", {
              title: r.title,
              date: formatDay(r.startsAt, resolveTimezone()),
            }),
          ),
          num(fresh),
        ),
      );
  }

  // Mitglieder: offene Anträge. Nur Eingangsdatum, kein Name.
  if (has("applications:read")) {
    const c = await countOpenApplications();
    if (c > 0) {
      const [rows, fresh] = await Promise.all([
        db
          .select({ at: applications.submittedAt })
          .from(applications)
          .where(eq(applications.status, "open"))
          .orderBy(asc(applications.submittedAt))
          .limit(DIGEST_MAX_ITEMS),
        since
          ? db
              .select({ n: count() })
              .from(applications)
              .where(and(eq(applications.status, "open"), gt(applications.submittedAt, since)))
          : [],
      ]);
      out.push(
        section(
          "applications",
          t("common.nav.members"),
          "/members",
          c,
          [plural(c, "digest.part.applications.one", "digest.part.applications.other")],
          rows.map((r) =>
            t("digest.item.application", { date: formatDay(r.at, resolveTimezone()) }),
          ),
          num(fresh),
        ),
      );
    }
  }

  // Spenden: nur die Zahl (Spender und Beträge bleiben hinter dem Login).
  if (has("donations:issue-receipts")) {
    const c = await countOpenReceipts();
    if (c > 0) {
      const fresh = since
        ? await db.execute<{ n: number }>(
            sql`SELECT COUNT(*)::int AS n FROM donations WHERE receipt_status = 'open' AND created_at > ${since.toISOString()}::timestamptz`,
          )
        : undefined;
      out.push(
        section(
          "receipts",
          t("donations.tabs.donations"),
          "/donations",
          c,
          [plural(c, "digest.part.receipts.one", "digest.part.receipts.other")],
          [],
          fresh ? num(fresh.rows) : 0,
        ),
      );
    }
  }

  // Kasse: Teilzahlen, keine Beträge und keine Beschreibungen.
  if (has("cash:manage")) {
    const [open, unbooked] = await Promise.all([countOpenEntries(), countUnbookedDonations()]);
    if (open + unbooked > 0) {
      const [freshOpen, freshUnbooked] = since
        ? await Promise.all([
            db
              .select({ n: count() })
              .from(cashEntries)
              .where(and(eq(cashEntries.status, "open"), gt(cashEntries.createdAt, since))),
            db.execute<{ n: number }>(sql`
              SELECT COUNT(*)::int AS n FROM donations d
              WHERE d.created_at > ${since.toISOString()}::timestamptz
                AND NOT EXISTS (SELECT 1 FROM cash_entries e WHERE e.donation_id = d.id AND e.status IN ('open','booked'))`),
          ])
        : [[], { rows: [] }];
      out.push(
        section(
          "cash",
          t("common.nav.cash"),
          "/cash",
          open + unbooked,
          [
            open > 0 ? plural(open, "digest.part.cashOpen.one", "digest.part.cashOpen.other") : "",
            unbooked > 0
              ? plural(unbooked, "digest.part.cashUnbooked.one", "digest.part.cashUnbooked.other")
              : "",
          ],
          [],
          num(freshOpen) + num(freshUnbooked.rows),
        ),
      );
    }
  }

  // Prüfungen: Gerät und Prüfart sind Sachangaben; überfällig (inkl. heute) wie das Badge.
  if (has("inventory:read")) {
    const c = await countOverdueInspections();
    if (c > 0) {
      const [rows, fresh] = await Promise.all([
        db
          .select({
            item: inventoryItems.name,
            name: inventoryInspections.name,
            due: inventoryInspections.dueDate,
          })
          .from(inventoryInspections)
          .innerJoin(inventoryItems, eq(inventoryItems.id, inventoryInspections.inventoryItemId))
          .where(and(isNull(inventoryItems.retiredAt), lte(inventoryInspections.dueDate, today)))
          .orderBy(asc(inventoryInspections.dueDate))
          .limit(DIGEST_MAX_ITEMS),
        sinceDay
          ? db
              .select({ n: count() })
              .from(inventoryInspections)
              .innerJoin(
                inventoryItems,
                eq(inventoryItems.id, inventoryInspections.inventoryItemId),
              )
              .where(
                and(
                  isNull(inventoryItems.retiredAt),
                  lte(inventoryInspections.dueDate, today),
                  gt(inventoryInspections.dueDate, sinceDay), // seit dem Login überfällig geworden
                ),
              )
          : [],
      ]);
      out.push(
        section(
          "inspections",
          t("inventory.tabs.inspections"),
          "/inventory/inspections",
          c,
          [plural(c, "digest.part.inspections.one", "digest.part.inspections.other")],
          rows.map((r) =>
            t("digest.item.inspection", { item: r.item, name: r.name, date: day(r.due!) }),
          ),
          num(fresh),
        ),
      );
    }
  }

  // Verleih: überfällige Leihen zuerst (nur Gerät, nie der Entleiher), danach offene Anfragen.
  if (canReadLending(perms)) {
    const [loans, reqs, missing] = await Promise.all([
      canReadLending(perms) ? countOverdueLoans() : 0,
      has("lending:manage") ? countOpenLoanRequests() : 0,
      has("lending:manage") ? countPickupMissingLoans() : 0,
    ]);
    if (loans + reqs + missing > 0) {
      const [loanRows, reqRows, freshLoans, freshReqs, missingRows, freshMissing] =
        await Promise.all([
          loans
            ? db
                .select({ item: inventoryItems.name, due: lendingLoans.plannedTo })
                .from(lendingLoans)
                .innerJoin(lendingItems, eq(lendingItems.id, lendingLoans.lendingItemId))
                .innerJoin(inventoryItems, eq(inventoryItems.id, lendingItems.inventoryItemId))
                .where(
                  and(
                    lt(lendingLoans.plannedTo, today),
                    isNull(lendingLoans.returnedAt),
                    isNotNull(lendingLoans.pickedUpAt),
                  ),
                )
                .orderBy(asc(lendingLoans.plannedTo))
                .limit(DIGEST_MAX_ITEMS)
            : [],
          reqs
            ? db
                .select({ item: inventoryItems.name, at: loanRequests.submittedAt })
                .from(loanRequests)
                .innerJoin(lendingItems, eq(lendingItems.id, loanRequests.lendingItemId))
                .innerJoin(inventoryItems, eq(inventoryItems.id, lendingItems.inventoryItemId))
                .where(eq(loanRequests.status, "open"))
                .orderBy(asc(loanRequests.submittedAt))
                .limit(DIGEST_MAX_ITEMS)
            : [],
          loans && sinceDay
            ? db
                .select({ n: count() })
                .from(lendingLoans)
                .where(
                  and(
                    lt(lendingLoans.plannedTo, today),
                    isNull(lendingLoans.returnedAt),
                    isNotNull(lendingLoans.pickedUpAt),
                    sql`${lendingLoans.plannedTo} >= ${sinceDay}`, // erst seit dem Login überfällig
                  ),
                )
            : [],
          reqs && since
            ? db
                .select({ n: count() })
                .from(loanRequests)
                .where(and(eq(loanRequests.status, "open"), gt(loanRequests.submittedAt, since)))
            : [],
          missing
            ? db
                .select({ item: inventoryItems.name, due: lendingLoans.plannedTo })
                .from(lendingLoans)
                .innerJoin(lendingItems, eq(lendingItems.id, lendingLoans.lendingItemId))
                .innerJoin(inventoryItems, eq(inventoryItems.id, lendingItems.inventoryItemId))
                .where(
                  and(
                    lt(lendingLoans.plannedTo, today),
                    isNull(lendingLoans.returnedAt),
                    isNull(lendingLoans.pickedUpAt),
                  ),
                )
                .orderBy(asc(lendingLoans.plannedTo))
                .limit(DIGEST_MAX_ITEMS)
            : [],
          missing && sinceDay
            ? db
                .select({ n: count() })
                .from(lendingLoans)
                .where(
                  and(
                    lt(lendingLoans.plannedTo, today),
                    isNull(lendingLoans.returnedAt),
                    isNull(lendingLoans.pickedUpAt),
                    sql`${lendingLoans.plannedTo} >= ${sinceDay}`,
                  ),
                )
            : [],
        ]);
      out.push(
        section(
          "lending",
          t("inventory.tabs.lending"),
          "/inventory/lending",
          loans + reqs + missing,
          [
            loans > 0 ? t("common.nav.tip.overdue", { count: loans }) : "",
            missing > 0 ? t("common.nav.tip.pickupMissing", { count: missing }) : "",
            reqs > 0
              ? t(reqs === 1 ? "common.nav.tip.request" : "common.nav.tip.requests", {
                  count: reqs,
                })
              : "",
          ],
          [
            ...loanRows.map((r) => t("digest.item.loan", { item: r.item, date: day(r.due!) })),
            ...missingRows.map((r) =>
              t("digest.item.pickupMissing", { item: r.item, date: day(r.due!) }),
            ),
            ...reqRows.map((r) =>
              t("digest.item.request", { item: r.item, date: formatDay(r.at, resolveTimezone()) }),
            ),
          ],
          num(freshLoans) + num(freshReqs) + num(freshMissing),
        ),
      );
    }
  }

  // Benutzer: nur die Zahl; Namen und Adressen stehen hinter dem Login.
  if (has("system:admin")) {
    const c = await countPendingUsers();
    if (c > 0)
      out.push(
        section(
          "users",
          t("admin.tabs.usersPermissions"),
          "/admin/users",
          c,
          [plural(c, "digest.part.users.one", "digest.part.users.other")],
          [],
          since ? await countPendingUsers(since) : 0,
        ),
      );
  }

  // Mails: nur die Zahl; Namen und Vorlagen stehen hinter dem Login (Seite prüft das Recht erneut).
  if (mayReadMailFailures({ permissions: perms })) {
    const c = await countFailedMails();
    if (c > 0)
      out.push(
        section(
          "mail",
          t("mailTemplates.title"),
          "/mail/logs",
          c,
          [plural(c, "digest.part.mailFailed.one", "digest.part.mailFailed.other")],
          [],
          since ? await countFailedMails(since) : 0,
        ),
      );
  }

  // Org-Hinweis: nur "unvollständig", ohne Feldnamen; nur mit Leserecht auf die betroffenen Reiter.
  let orgIncomplete = false;
  if (["master", "tax"].some((tab) => canReadOrgTab(perms, tab as "master" | "tax"))) {
    const missing = missingReceiptFields(await loadOrgConfig());
    orgIncomplete = (["master", "tax"] as const)
      .filter((tab) => canReadOrgTab(perms, tab))
      .some((tab) => missing[tab].length > 0);
  }

  return {
    sections: out,
    total: out.reduce((s, x) => s + x.count, 0),
    orgIncomplete,
    hasNew: out.some((s) => s.fresh > 0),
  };
}
