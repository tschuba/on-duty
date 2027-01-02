import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { Layout } from "../components/layout.js";
import { PageHeader } from "../components/page-header.js";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { HTTP_STATUS, MAIL_FAILED_DAYS } from "../lib/constants.js";
import { formatDateTime, resolveTimezone } from "../lib/datetime.js";
import {
  MAIL_LOG_LIMIT,
  canSeeNames,
  loadFailedMails,
  mayReadMailFailures,
} from "../lib/mail-failures.js";
import { returnToOf, withReturnTo } from "../lib/return-to.js";
import { t } from "../i18n/index.js";

export const mailLogRoutes = new Hono<{ Variables: Variables }>();
mailLogRoutes.use("*", requireAuth()); // Recht im Handler: mehrere Rechte genügen (siehe mayReadMailFailures)

// Fehlgeschlagene Mails der letzten Tage (Bereich „Mails & Vorlagen“). Personennamen nur mit Mitgliederrecht (`canSeeNames`).
mailLogRoutes.get("/", async (c) => {
  const user = c.get("user");
  if (!mayReadMailFailures(user)) throw new HTTPException(HTTP_STATUS.FORBIDDEN);
  const rows = await loadFailedMails();
  const names = canSeeNames(user);
  const tz = resolveTimezone(c);
  const title = t("mailTemplates.failed.title", { days: MAIL_FAILED_DAYS });
  return c.html(
    <Layout title={title} user={user}>
      <div class="max-w-2xl mx-auto">
        <PageHeader
          title={title}
          backHref="/mail/templates"
          backLabel={t("mailTemplates.failed.back")}
          returnTo={returnToOf(c)}
        />
        {!rows.length ? (
          <p class="opacity-70">{t("mailTemplates.failed.empty")}</p>
        ) : (
          <div class="overflow-x-auto">
            <table class="table table-zebra w-full">
              <thead>
                <tr>
                  <th>{t("mailTemplates.log.col.when")}</th>
                  <th>{t("mailTemplates.log.col.person")}</th>
                  <th>{t("events.mailLog.template")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr>
                    <td>{formatDateTime(r.at, tz)}</td>
                    <td class={names ? "" : "opacity-60"}>
                      {names ? `${r.lastName}, ${r.firstName}` : t("mailTemplates.failed.hidden")}
                    </td>
                    <td class={r.eventId ? "" : "opacity-70"}>
                      {r.eventId ? (
                        <a
                          href={withReturnTo(`/events/${r.eventId}/mail-log`, "/mail/logs")}
                          class="link link-hover"
                        >
                          {r.eventTitle} · {r.template}
                        </a>
                      ) : (
                        r.template
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length === MAIL_LOG_LIMIT && (
          <p class="text-sm opacity-60 mt-2">{t("mailTemplates.log.limit")}</p>
        )}
      </div>
    </Layout>,
  );
});
