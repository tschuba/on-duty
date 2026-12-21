import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { mailLog, persons } from "../db/schema/index.js";
import { env } from "../env.js";
import { t } from "../i18n/index.js";
import type { Digest } from "./digest.js";
import { linkUrl } from "./links.js";
import { logger } from "./logger.js";
import { sendMail } from "./mail.js";
import { buildVars, resolveTemplate } from "./mail-templates.js";

export const DIGEST_TEMPLATE = "pending-digest";

// Textblock für den Platzhalter {{sections}}: je Bereich Kopfzeile mit Teilzahlen, Einträge, „… und N weitere“, Link.
// Enthält nur, was buildDigest liefert (keine Namen, Adressen, Beträge).
export function renderSections(digest: Digest, baseUrl = env.OIDC_APP_URL): string {
  return digest.sections
    .map((s) => {
      const lines = [`${s.label}: ${s.parts.join(", ")}`];
      for (const item of s.items) lines.push(`- ${item}`);
      if (s.more > 0) lines.push(`  ${t("digest.mail.more", { count: s.more })}`);
      lines.push(`  ${baseUrl}${s.href}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

export const digestTotalText = (total: number) =>
  t(total === 1 ? "digest.mail.total.one" : "digest.mail.total.other", { count: total });

export const digestUnsubscribeUrl = (userId: string) => linkUrl({ p: "digest.optout", m: userId });

/**
 * Sendet die Erinnerung. Protokoll in mail_log ohne Inhalt (nur Person, Vorlage, Status);
 * Nutzer ohne verknüpfte Person bekommen die Mail, aber keinen Protokolleintrag.
 */
export async function sendDigestMail(
  user: { id: string; name: string; email: string },
  digest: Digest,
): Promise<boolean> {
  const tpl = await resolveTemplate(DIGEST_TEMPLATE);
  if (!tpl) return false;
  const unsubscribeUrl = digestUnsubscribeUrl(user.id);
  const vars = buildVars(
    DIGEST_TEMPLATE,
    {
      totalText: digestTotalText(digest.total),
      sections: renderSections(digest),
      orgNotice: digest.orgIncomplete ? t("digest.mail.orgNotice") : "",
      accountUrl: `${env.OIDC_APP_URL}/account`,
      unsubscribeUrl,
    },
    [{ firstName: user.name, lastName: "", email: user.email }],
  );
  let sent = false;
  try {
    ({ sent } = await sendMail({
      key: DIGEST_TEMPLATE,
      to: user.email,
      vars,
      template: tpl,
      headers: {
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
    }));
  } catch (err) {
    logger.error({ err }, "[digest] send failed");
  }
  try {
    const [person] = await db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.userId, user.id))
      .limit(1);
    if (person)
      await db.insert(mailLog).values({
        personId: person.id,
        template: DIGEST_TEMPLATE,
        status: sent ? "sent" : "failed",
      });
  } catch (err) {
    logger.error({ err }, "[digest] mail_log insert failed");
  }
  return sent;
}
