import { Hono } from "hono";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { PermissionMatrix } from "../components/permission-badges.js";
import { OverlayContent } from "../components/overlay.js";
import { Layout } from "../components/layout.js";
import { Icon } from "../components/icon.js";
import { HeaderAction, PageHeader } from "../components/page-header.js";
import { t } from "../i18n/index.js";
import { setFlash } from "../lib/flash.js";
import { isOverlayRequest } from "../lib/overlay-response.js";
import { deleteOwnAccount, normalizeName, resolveAccountUrl } from "../lib/account.js";
import { auth } from "../auth.js";
import { env } from "../env.js";
import { db } from "../db/index.js";
import { appRoles, persons, userAppRoles, users } from "../db/schema/index.js";
import { isOptedOut, saveTopicPrefs, setEventMailsEnabled, topicPrefs } from "../lib/event-mail.js";
import { TopicPrefs } from "../components/topic-prefs.js";
import { eq } from "drizzle-orm";
import { getSettings } from "../lib/settings.js";
import { DIGEST_FREQUENCIES, isDigestFrequency } from "../lib/digest-schedule.js";
import { HTTP_STATUS, LOCAL_ADMIN_ACCOUNT_ID } from "../lib/constants.js";

export const accountRoutes = new Hono<{ Variables: Variables }>();

const guard = requireAuth(undefined, { allowPending: true });

function DeleteAccount({ email, back }: { email: string; back: "/account" | "/pending" }) {
  return (
    <>
      <button
        class="btn btn-outline btn-error"
        onclick="document.getElementById('delete-account').showModal()"
      >
        {t("account.delete.heading")}
      </button>
      <dialog id="delete-account" class="modal modal-bottom md:modal-middle" data-overlay>
        <div class="modal-box overlay-box" data-overlay-body>
          <OverlayContent
            title={t("account.delete.confirmTitle")}
            size="compact"
            formProps={{ method: "post", action: "/account/delete", id: "delete-account-form" }}
            actions={
              <>
                <button type="button" class="btn" data-overlay-close>
                  {t("common.cancel")}
                </button>
                <button id="delete-account-submit" type="submit" class="btn btn-error" disabled>
                  {t("account.delete.heading")}
                </button>
              </>
            }
          >
            <p class="opacity-70">{t("account.delete.confirmBody")}</p>
            <input type="hidden" name="back" value={back} />
            <div>
              <label class="label" for="delete-account-email">
                {t("account.delete.emailLabel")}
              </label>
              <input
                id="delete-account-email"
                name="email"
                type="text"
                class="input w-full"
                placeholder={email}
                autocomplete="off"
                oninput={`document.getElementById('delete-account-submit').disabled = this.value.trim().toLowerCase() !== ${JSON.stringify(email.toLowerCase()).replace(/</g, "\\u003c")}`}
              />
            </div>
          </OverlayContent>
        </div>
        <form method="dialog" class="modal-backdrop">
          <button>{t("common.close")}</button>
        </form>
      </dialog>
    </>
  );
}

const NAME_SWAP = { "hx-target": "#account-name", "hx-swap": "outerHTML" };

// Header actions follow the name row's mode; edit/cancel responses re-send them out-of-band.
function NameActions({ editing = false, oob = false }: { editing?: boolean; oob?: boolean }) {
  return (
    <div id="account-actions" class="contents" hx-swap-oob={oob ? "true" : undefined}>
      {editing ? (
        <>
          <HeaderAction
            icon="icon-[tabler--x]"
            label={t("common.cancel")}
            class="btn-outline"
            attrs={{ "hx-get": "/account/name", ...NAME_SWAP }}
          />
          <HeaderAction
            variant="primary"
            icon="icon-[tabler--check]"
            label={t("common.save")}
            form="account-name-form"
            class="btn-primary"
          />
        </>
      ) : (
        <HeaderAction
          variant="primary"
          icon="icon-[tabler--pencil]"
          label={t("common.edit")}
          class="btn-primary"
          attrs={{ "hx-get": "/account/name/edit", ...NAME_SWAP }}
        />
      )}
    </div>
  );
}

// The <dd> is swapped as a whole (the <dl> is a dt/dd grid); the local admin's name stays plain text.
function NameRow({
  name,
  editing = false,
  error = false,
  readOnly = false,
  oob = false,
}: {
  name: string;
  editing?: boolean;
  error?: boolean;
  readOnly?: boolean;
  oob?: boolean;
}) {
  if (readOnly) return <dd>{name}</dd>;
  return (
    <>
      {editing ? (
        <dd id="account-name" hx-target="this" hx-swap="outerHTML">
          <form
            id="account-name-form"
            hx-post="/account/name"
            class="flex flex-wrap items-center gap-2"
          >
            <input
              name="name"
              value={name}
              required
              maxlength={100}
              class={`input input-sm ${error ? "input-error" : ""}`}
              aria-label={t("account.profile.name")}
            />
            {error && <p class="text-error text-sm w-full">{t("account.name.error")}</p>}
          </form>
        </dd>
      ) : (
        <dd id="account-name">{name}</dd>
      )}
      {oob && <NameActions editing={editing} oob />}
    </>
  );
}

// Users without a role see this instead of the app. Rendered without nav (no `user` passed): they have no permissions.
export const pendingRoutes = new Hono<{ Variables: Variables }>();
pendingRoutes.get("/", guard, (c) => {
  const user = c.get("user");
  // Active (verified email + a role) → nothing to wait for.
  if (user.permissions.size > 0 && user.emailVerified) return c.redirect("/");
  const unverified = !user.emailVerified;
  return c.html(
    <Layout title={t("pending.title")}>
      <div class="max-w-md mx-auto text-center mt-16">
        <PageHeader title={t(unverified ? "pending.unverified.title" : "pending.title")} />
        <p class="opacity-70 mb-2">{t(unverified ? "pending.unverified.body" : "pending.body")}</p>
        <p class="text-sm opacity-70 mb-6">
          {t("pending.signedInAs")} <strong>{user.email}</strong>
        </p>
        <div class="flex gap-2 justify-center">
          <form method="post" action="/logout">
            <button type="submit" class="btn">
              {t("pending.logout")}
            </button>
          </form>
          <DeleteAccount email={user.email} back="/pending" />
        </div>
        <p class="text-sm opacity-50 mt-4">{t("account.danger.body")}</p>
      </div>
    </Layout>,
  );
});

accountRoutes.get("/", guard, async (c) => {
  const user = c.get("user");
  const roles = await db
    .select({ name: appRoles.name })
    .from(userAppRoles)
    .innerJoin(appRoles, eq(appRoles.id, userAppRoles.roleId))
    .where(eq(userAppRoles.userId, user.id));
  const isLocalAdmin = user.id === LOCAL_ADMIN_ACCOUNT_ID;
  const [person] = await db
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.userId, user.id));
  const prefs = person ? await topicPrefs(person.id) : [];
  const eventMails = person ? !(await isOptedOut(person.id)) : null;
  const digestOn = !isLocalAdmin && (await getSettings()).digestEnabled === "true";
  const digestFrequency = digestOn
    ? (await db.select({ f: users.digestFrequency }).from(users).where(eq(users.id, user.id)))[0]?.f
    : undefined;
  const accountUrl = resolveAccountUrl(env.OIDC_ACCOUNT_URL, env.OIDC_PROVIDER);
  return c.html(
    <Layout title={t("account.title")} user={user}>
      <div class="max-w-4xl mx-auto">
        <PageHeader title={t("account.title")} actions={!isLocalAdmin && <NameActions />} />
        <section class="mb-8">
          <h2 class="text-xl font-semibold mb-4">{t("account.profile.heading")}</h2>
          <div class="card bg-base-200 shadow">
            <div class="card-body">
              {/* Email comes from the OIDC provider and is not editable here. */}
              <dl class="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3">
                <dt class="opacity-60">{t("account.profile.name")}</dt>
                <NameRow name={user.name} readOnly={isLocalAdmin} />
                <dt class="opacity-60">{t("account.profile.email")}</dt>
                <dd>{user.email}</dd>
                <dt class="opacity-60">{t("account.profile.roles")}</dt>
                <dd class="flex flex-wrap gap-1">
                  {roles.length === 0 ? (
                    <span class="opacity-40">—</span>
                  ) : (
                    roles.map((r) => <span class="badge badge-outline badge-sm">{r.name}</span>)
                  )}
                </dd>
              </dl>
              <details class="group mt-2">
                <summary class="cursor-pointer text-sm font-semibold text-primary list-none flex items-center gap-1">
                  <Icon
                    name="icon-[tabler--chevron-down]"
                    class="h-4 w-4 transition group-open:rotate-180"
                  />
                  {t("account.profile.permissions")}
                </summary>
                <div class="mt-3">
                  <PermissionMatrix permissions={[...user.permissions]} />
                </div>
              </details>
            </div>
          </div>
        </section>
        <script
          dangerouslySetInnerHTML={{
            __html: `document.body.addEventListener('htmx:beforeSwap', function (e) {
          if (e.detail.xhr.status === 422 && e.detail.requestConfig.elt.id === 'account-name-form') { e.detail.shouldSwap = true; e.detail.isError = false; }
        });`,
          }}
        />
        {(eventMails !== null || digestOn) && (
          <section class="mb-8">
            <h2 class="text-xl font-semibold mb-4">{t("account.notifications.heading")}</h2>
            <div class="card bg-base-200 shadow">
              <div class="card-body gap-0 py-2 px-4 sm:px-6 divide-y divide-base-300">
                {eventMails !== null && (
                  <form method="post" action="/account/mail-prefs" class="py-4">
                    <label class="flex items-start sm:items-center gap-3 sm:gap-4 cursor-pointer pointer-coarse:min-h-11">
                      <Icon
                        name="icon-[tabler--calendar-event]"
                        class="h-6 w-6 shrink-0 text-primary"
                      />
                      <span class="flex-1">
                        <span class="block font-medium">{t("mail.prefs.events")}</span>
                        <span class="block text-sm opacity-70">
                          {t("account.notifications.eventsHint")}
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        name="events"
                        class="toggle"
                        checked={eventMails}
                        onchange="this.form.requestSubmit()"
                      />
                    </label>
                    <div class="pl-9 sm:pl-10">
                      <TopicPrefs
                        name="topics"
                        prefs={prefs}
                        toggle
                        onchange="this.form.requestSubmit()"
                      />
                    </div>
                  </form>
                )}
                {digestOn && (
                  <form
                    method="post"
                    action="/account/digest"
                    class="py-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4"
                  >
                    <div class="flex items-start gap-3 flex-1">
                      <Icon name="icon-[tabler--bell]" class="h-6 w-6 shrink-0 text-primary" />
                      <div>
                        <div class="font-medium">{t("account.digest.label")}</div>
                        <div class="text-sm opacity-70">{t("account.digest.hint")}</div>
                      </div>
                    </div>
                    <div class="join w-full sm:w-auto" role="radiogroup">
                      {DIGEST_FREQUENCIES.map((f) => (
                        <input
                          type="radio"
                          name="frequency"
                          value={f}
                          class={`join-item btn btn-sm flex-1 pointer-coarse:min-h-11${f === digestFrequency ? " btn-primary" : ""}`}
                          aria-label={t(`account.digest.${f}` as never)}
                          checked={f === digestFrequency}
                          onchange="this.form.requestSubmit()"
                        />
                      ))}
                    </div>
                  </form>
                )}
              </div>
            </div>
            <p class="text-xs text-base-content/60 mt-2">{t("account.notifications.autosave")}</p>
          </section>
        )}
        {!isLocalAdmin && (
          <section class="mb-8">
            <h2 class="text-xl font-semibold mb-4">{t("account.login.heading")}</h2>
            <div class="card bg-base-200 shadow">
              <div class="card-body">
                <p class="text-sm opacity-70">{t("account.login.body")}</p>
                <div class="card-actions">
                  <a
                    class="btn btn-outline"
                    href={accountUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t("account.manageLogin")}
                    <Icon name="icon-[tabler--external-link]" class="h-4 w-4 shrink-0" />
                  </a>
                </div>
              </div>
            </div>
          </section>
        )}
        {!isLocalAdmin && (
          <section class="mb-8">
            <h2 class="text-xl font-semibold mb-4">{t("account.danger.heading")}</h2>
            <div class="card bg-base-200 shadow">
              <div class="card-body">
                <p class="text-sm opacity-70">{t("account.danger.body")}</p>
                <div class="card-actions">
                  <DeleteAccount email={user.email} back="/account" />
                </div>
              </div>
            </div>
          </section>
        )}
      </div>
    </Layout>,
  );
});

accountRoutes.post("/mail-prefs", guard, async (c) => {
  const [person] = await db
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.userId, c.get("user").id));
  if (person) {
    const body = await c.req.parseBody({ all: true });
    await setEventMailsEnabled(person.id, body.events === "on", "account");
    await saveTopicPrefs(person.id, [body.topics ?? []].flat().map(String), "account");
  }
  return c.redirect("/account");
});

accountRoutes.post("/digest", guard, async (c) => {
  const user = c.get("user");
  if (user.id === LOCAL_ADMIN_ACCOUNT_ID || (await getSettings()).digestEnabled !== "true")
    return c.text("", HTTP_STATUS.FORBIDDEN);
  const frequency = (await c.req.parseBody()).frequency;
  if (!isDigestFrequency(frequency)) return c.text("", HTTP_STATUS.UNPROCESSABLE_ENTITY);
  await db.update(users).set({ digestFrequency: frequency }).where(eq(users.id, user.id));
  setFlash(c, t("account.digest.saved"), "success");
  return c.redirect("/account");
});

accountRoutes.post("/delete", guard, async (c) => {
  const user = c.get("user");
  const form = await c.req.parseBody();
  const back = form.back === "/pending" ? "/pending" : "/account";
  if (
    String(form.email ?? "")
      .trim()
      .toLowerCase() !== user.email.toLowerCase()
  ) {
    setFlash(c, t("account.delete.errorEmail"), "error");
    return c.redirect(back);
  }
  const block = await deleteOwnAccount(user.id, user.permissions.has("system:admin"));
  if (block) {
    setFlash(
      c,
      t(
        block === "localAdmin" ? "account.delete.errorLocalAdmin" : "account.delete.errorLastAdmin",
      ),
      "error",
    );
    return c.redirect(back);
  }
  await auth.api.signOut({ headers: c.req.raw.headers }).catch(() => undefined);
  return c.redirect("/login");
});

// Fragmente für htmx; direkter Aufruf (Reload, neuer Tab) landet auf der Kontoseite.
accountRoutes.get("/name", guard, (c) =>
  isOverlayRequest(c) ? c.html(<NameRow name={c.get("user").name} oob />) : c.redirect("/account"),
);
accountRoutes.get("/name/edit", guard, (c) =>
  isOverlayRequest(c)
    ? c.html(<NameRow name={c.get("user").name} editing oob />)
    : c.redirect("/account"),
);

accountRoutes.post("/name", guard, async (c) => {
  const user = c.get("user");
  if (user.id === LOCAL_ADMIN_ACCOUNT_ID) return c.text("", HTTP_STATUS.FORBIDDEN);
  const raw = String((await c.req.parseBody()).name ?? "");
  const name = normalizeName(raw);
  if (!name)
    return c.html(<NameRow name={raw} editing error oob />, HTTP_STATUS.UNPROCESSABLE_ENTITY);
  await db.update(users).set({ name, updatedAt: new Date() }).where(eq(users.id, user.id));
  setFlash(c, t("account.name.saved"), "success");
  c.header("HX-Redirect", "/account");
  return c.body(null);
});
