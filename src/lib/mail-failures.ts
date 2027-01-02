import { and, count, desc, eq, gte } from "drizzle-orm";
import { db } from "../db/index.js";
import { events, mailLog, persons } from "../db/schema/index.js";
import { MAIL_FAILED_DAYS } from "./constants.js";
import { now } from "./datetime.js";
import type { StatusScope } from "./member-scope.js";

// Fehlgeschlagene Mails der letzten Tage: Seite /mail/logs, Startseiten-Hinweis und Digest teilen Recht und Zähler.

export const MAIL_LOG_LIMIT = 200;

/** Wer Mails versenden oder Vorlagen pflegen darf, sieht auch, was nicht zugestellt wurde (ohne Personennamen, siehe `canSeeNames`). */
export const MAIL_FAILURE_PERMISSIONS = ["system:admin", "mail:send", "mail:templates"] as const;

export const mayReadMailFailures = (user: { permissions: Set<string> }) =>
  MAIL_FAILURE_PERMISSIONS.some((p) => user.permissions.has(p));

/** Personennamen nur mit Mitgliederrecht und ohne Einschränkung des Mitgliederbereichs: Empfänger können auch Nicht-Mitglieder sein. */
export const canSeeNames = (user: {
  permissions: Set<string>;
  memberScope?: { read: StatusScope };
}) =>
  user.permissions.has("members:read") && (!user.memberScope || user.memberScope.read === "all");

const sinceDate = () => new Date(now().getTime() - MAIL_FAILED_DAYS * 86_400_000);

/** Anzahl fehlgeschlagener Mails; `since` zählt nur, was danach dazugekommen ist (Digest: seit dem letzten Login). */
export async function countFailedMails(since?: Date): Promise<number> {
  const from = since && since > sinceDate() ? since : sinceDate();
  const [row] = await db
    .select({ n: count() })
    .from(mailLog)
    .where(and(eq(mailLog.status, "failed"), gte(mailLog.sentAt, from)));
  return Number(row?.n ?? 0);
}

export type FailedMail = {
  at: Date;
  template: string;
  eventId: string | null;
  eventTitle: string | null;
  firstName: string;
  lastName: string;
};

export async function loadFailedMails(): Promise<FailedMail[]> {
  return db
    .select({
      at: mailLog.sentAt,
      template: mailLog.template,
      eventId: mailLog.eventId,
      eventTitle: events.title,
      firstName: persons.firstName,
      lastName: persons.lastName,
    })
    .from(mailLog)
    .innerJoin(persons, eq(persons.id, mailLog.personId))
    .leftJoin(events, eq(events.id, mailLog.eventId))
    .where(and(eq(mailLog.status, "failed"), gte(mailLog.sentAt, sinceDate())))
    .orderBy(desc(mailLog.sentAt))
    .limit(MAIL_LOG_LIMIT);
}
