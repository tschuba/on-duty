import { Hono, type Context } from "hono";
import { db } from "../db/index.js";
import { events } from "../db/schema/index.js";
import { eq } from "drizzle-orm";
import { Layout } from "../components/layout.js";
import { PageHeader } from "../components/page-header.js";
import { PublicFooter, clientIp } from "../components/public-form.js";
import { t } from "../i18n/index.js";
import { env } from "../env.js";
import { HTTP_STATUS } from "../lib/constants.js";
import { checkRateLimit, recordFailedAttempt } from "../lib/ratelimit.js";
import { isExpired, verifyLinkToken, type LinkPayload } from "../lib/links.js";
import { loadSettings, saveSettings } from "../lib/member-settings.js";
import { invitedMembers, isActiveMember, setRsvp, type SetRsvpResult } from "../lib/events.js";
import { EVENT_TOPIC, setOptOut } from "../lib/event-mail.js";
import { members, users } from "../db/schema/index.js";
import { TopicPrefs } from "../components/topic-prefs.js";

// Öffentliche tokenbasierte Links (Backlog 149): GET zeigt nur eine Bestätigung, erst POST ändert etwas (Mail-Scanner rufen Links auf).
export const linkRoutes = new Hono();

function Page({ title, children }: { title: string; children?: unknown }) {
  return (
    <Layout title={title}>
      <div class="max-w-xl mx-auto">
        <PageHeader title={title} />
        {children}
        <PublicFooter />
      </div>
    </Layout>
  );
}

async function guard(
  c: Context,
  token: string,
): Promise<{ payload: LinkPayload } | { res: Response }> {
  const ip = clientIp(c);
  if (!checkRateLimit(ip).allowed)
    return {
      res: c.html(
        <Page title={t("link.invalid.title")}>
          <p>{t("link.rateLimited")}</p>
        </Page>,
        HTTP_STATUS.TOO_MANY_REQUESTS,
      ) as never,
    };
  const payload = verifyLinkToken(token);
  if (!payload) {
    recordFailedAttempt(ip);
    return {
      res: c.html(
        <Page title={t("link.invalid.title")}>
          <p>{t("link.invalid.body")}</p>
        </Page>,
        HTTP_STATUS.NOT_FOUND,
      ) as never,
    };
  }
  if (isExpired(payload))
    return {
      res: c.html(
        <Page title={t("link.expired.title")}>
          <p>{t("link.expired.body")}</p>
          <p class="mt-4">
            <a class="btn btn-primary" href="/me">
              {t("link.expired.new")}
            </a>
          </p>
        </Page>,
        HTTP_STATUS.GONE,
      ) as never,
    };
  return { payload };
}

// Einstellungsseite (Backlog 151); GET zeigt nur an, gespeichert wird per POST.
async function SettingsPage({
  token,
  memberId,
  saved,
}: {
  token: string;
  memberId: string;
  saved?: boolean;
}) {
  const people = await loadSettings(memberId);
  return (
    <Page title={t("link.member_settings.title")}>
      {saved && (
        <div role="status" class="alert alert-success mb-4">
          {t("link.member_settings.saved")}
        </div>
      )}
      {!people.length ? (
        <p>{t("link.member_settings.empty")}</p>
      ) : (
        <form method="post" action={`/link/${token}`} class="space-y-4">
          {people.map((p) => (
            <section class="border border-base-300 rounded-box p-4 space-y-2">
              {people.length > 1 && (
                <h2 class="text-lg font-semibold">{`${p.firstName} ${p.lastName}`.trim()}</h2>
              )}
              {people.length > 1 ? (
                <h3 class="font-medium opacity-70">{t("link.member_settings.mail")}</h3>
              ) : (
                <h2 class="text-lg font-semibold">{t("link.member_settings.mail")}</h2>
              )}
              <label class="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  name="events"
                  value={p.personId}
                  class="checkbox"
                  checked={p.events}
                />
                <span>{t("mail.prefs.events")}</span>
              </label>
              <TopicPrefs
                name="topics"
                prefs={p.topics}
                inputValue={(topic) => `${p.personId}|${topic}`}
              />
            </section>
          ))}
          <button type="submit" class="btn btn-primary">
            {t("link.member_settings.save")}
          </button>
        </form>
      )}
    </Page>
  );
}

const RSVP_REASON: Record<Exclude<SetRsvpResult, "ok">, string> = {
  cancelled: "events.rsvp.lock.cancelled",
  deadline: "link.rsvp.deadline",
  full: "link.rsvp.full",
  notFound: "link.rsvp.notFound",
};

linkRoutes.get("/:token", async (c) => {
  const g = await guard(c, c.req.param("token"));
  if ("res" in g) return g.res;
  if (g.payload.p === "member.settings")
    return c.html(<SettingsPage token={c.req.param("token")} memberId={g.payload.m} />);
  if (g.payload.p === "digest.optout")
    return c.html(
      <Page title={t("link.digest_optout.title")}>
        <p class="py-2">{t("link.digest_optout.body")}</p>
        <form method="post" action={`/link/${c.req.param("token")}`}>
          <button type="submit" class="btn btn-primary">
            {t("link.digest_optout.button")}
          </button>
        </form>
      </Page>,
    );
  const key = g.payload.p.replace(".", "_");
  const topic = g.payload.t;
  const other = topic && topic !== EVENT_TOPIC ? { topic } : undefined; // Termin-Mails behalten ihre Texte
  const tt = (k: string) => t(`link.${key}.${k}${other ? ".topic" : ""}` as never, other as never);
  return c.html(
    <Page title={tt("title")}>
      <p class="py-2">{tt("body")}</p>
      <form method="post" action={`/link/${c.req.param("token")}`}>
        <button type="submit" class="btn btn-primary">
          {t(`link.${key}.button` as never)}
        </button>
      </form>
    </Page>,
  );
});

linkRoutes.post("/:token", async (c) => {
  const g = await guard(c, c.req.param("token"));
  if ("res" in g) return g.res;
  const { p, m, e, t: topic } = g.payload;

  if (p === "member.settings") {
    const body = await c.req.parseBody({ all: true });
    await saveSettings(
      m,
      [body.events ?? []].flat().map(String),
      [body.topics ?? []].flat().map(String),
    );
    return c.html(<SettingsPage token={c.req.param("token")} memberId={m} saved />);
  }

  // m = Benutzer-ID; schaltet nur die Erinnerung ab und nennt keine Nutzerdaten.
  if (p === "digest.optout") {
    await db.update(users).set({ digestFrequency: "off" }).where(eq(users.id, m));
    return c.html(
      <Page title={t("link.digest_optout.doneTitle")}>
        <p>{t("link.digest_optout.done")}</p>
      </Page>,
    );
  }

  if (p === "mail.optout" || p === "mail.optout-address") {
    const ok = await setOptOut(
      m,
      topic!,
      true,
      p === "mail.optout" ? "person" : "address",
      p === "mail.optout" ? "link" : "address-link",
    );
    return ok
      ? c.html(
          <Page title={t("link.optedOut.title")}>
            <p>
              {topic && topic !== EVENT_TOPIC
                ? t("link.optedOut.body.topic", { topic })
                : t("link.optedOut.body")}
            </p>
          </Page>,
        )
      : c.html(
          <Page title={t("link.invalid.title")}>
            <p>{t("link.invalid.body")}</p>
          </Page>,
          HTTP_STATUS.NOT_FOUND,
        );
  }

  // event.rsvp-yes | event.rsvp-no
  const [ev] = await db.select().from(events).where(eq(events.id, e!));
  const [member] = await db
    .select({ id: members.id, exitDate: members.exitDate, deathDate: members.deathDate })
    .from(members)
    .where(eq(members.id, m));
  const eventLink = ev && (
    <p class="mt-4">
      <a class="link" href={`${env.OIDC_APP_URL}/events/${ev.id}`}>
        {t("link.rsvp.toEvent")}
      </a>
    </p>
  );
  if (
    !ev ||
    !member ||
    !isActiveMember(member) ||
    !(await invitedMembers(ev)).includes(member.id)
  ) {
    return c.html(
      <Page title={t("link.rsvp.failed")}>
        <p>{t("link.rsvp.notFound")}</p>
      </Page>,
      HTTP_STATUS.NOT_FOUND,
    );
  }
  const res = await setRsvp(ev.id, member.id, p === "event.rsvp-yes" ? "yes" : "no", false);
  if (res !== "ok")
    return c.html(
      <Page title={t("link.rsvp.failed")}>
        <p>{t(RSVP_REASON[res] as never)}</p>
        {eventLink}
      </Page>,
      HTTP_STATUS.UNPROCESSABLE_ENTITY,
    );
  return c.html(
    <Page title={t(p === "event.rsvp-yes" ? "link.rsvp.doneYes" : "link.rsvp.doneNo")}>
      <p>{ev.title}</p>
      {eventLink}
    </Page>,
  );
});
