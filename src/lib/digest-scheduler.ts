import { and, eq, ne, or, isNull, lt, inArray } from "drizzle-orm";
import { db } from "../db/index.js";
import { userAppRoles, users } from "../db/schema/index.js";
import { now, resolveTimezone } from "./datetime.js";
import { buildDigest } from "./digest.js";
import { DIGEST_TEMPLATE, sendDigestMail } from "./digest-mail.js";
import {
  dueSlot,
  isDigestFrequency,
  suppressedByRecentLogin,
  type DigestFrequency,
} from "./digest-schedule.js";
import { isSmtpConfigured } from "./mail.js";
import { logger } from "./logger.js";
import { track } from "./background.js";
import { isPendingUser } from "./registration.js";
import { getSettings } from "./settings.js";

export const DIGEST_TICK_MS = 3_600_000; // stündlich

/**
 * Ein Durchlauf. Je Nutzer wird das Versandfenster atomar beansprucht (`UPDATE … WHERE last_digest_at < slot`),
 * auch wenn die Mail gesperrt ist oder nichts offen ist: so wird nicht stündlich neu geprüft und nichts nachgeholt.
 * Gibt die Zahl gesendeter Mails zurück.
 */
export async function runDigestTick(at: Date = now()): Promise<number> {
  const settings = await getSettings();
  if (settings.digestEnabled !== "true") return 0;
  if (!isSmtpConfigured()) return 0;
  const tz = resolveTimezone();

  const candidates = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      emailVerified: users.emailVerified,
      disabled: users.disabled,
      lastLoginAt: users.lastLoginAt,
      lastDigestAt: users.lastDigestAt,
      frequency: users.digestFrequency,
    })
    .from(users)
    .where(
      and(
        ne(users.digestFrequency, "off"),
        eq(users.disabled, false),
        eq(users.emailVerified, true),
      ),
    );
  if (!candidates.length) return 0;

  const withRole = new Set(
    (
      await db
        .select({ id: userAppRoles.userId })
        .from(userAppRoles)
        .where(
          inArray(
            userAppRoles.userId,
            candidates.map((u) => u.id),
          ),
        )
    ).map((r) => r.id),
  );

  let sent = 0;
  for (const u of candidates) {
    try {
      if (!isDigestFrequency(u.frequency) || u.frequency === "off") continue;
      if (isPendingUser(u, withRole.has(u.id)) || !withRole.has(u.id)) continue;
      const slot = dueSlot(u.frequency as DigestFrequency, u.lastDigestAt, at, tz);
      if (!slot) continue;
      const claimed = await db
        .update(users)
        .set({ lastDigestAt: at })
        .where(
          and(eq(users.id, u.id), or(isNull(users.lastDigestAt), lt(users.lastDigestAt, slot))),
        )
        .returning({ id: users.id });
      if (!claimed.length) continue; // andere Instanz war schneller
      const digest = await buildDigest(u, { newSince: u.lastLoginAt ?? undefined });
      if (digest.total === 0) continue;
      if (suppressedByRecentLogin(u.lastLoginAt, at, digest.hasNew)) continue;
      if (await sendDigestMail(u, digest)) sent++;
    } catch (err) {
      logger.error({ err, template: DIGEST_TEMPLATE }, "[digest] user failed");
    }
  }
  return sent;
}

let timer: NodeJS.Timeout | undefined;

export function startDigestScheduler(): void {
  if (timer) return;
  const run = () =>
    track(runDigestTick()).catch((err) => logger.error({ err }, "[digest] tick failed"));
  timer = setInterval(run, DIGEST_TICK_MS);
  timer.unref();
  run(); // Neustart nach 07:00 holt das heutige Fenster nach
}

export function stopDigestScheduler(): void {
  if (timer) clearInterval(timer);
  timer = undefined;
}
