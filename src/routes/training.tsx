import { Hono, type Context } from "hono";
import { RowLink, rowClick } from "../components/row-link.js";
import { and, asc, eq, ilike, isNull, or, sql } from "drizzle-orm";
import { db, type DbOrTx } from "../db/index.js";
import { members, persons, trainingRecords, trainings } from "../db/schema/index.js";
import { requireAuth, type AuthedUser, type Variables } from "../middleware/auth.js";
import { EntityPicker, PickerOptions } from "../components/entity-picker.js";
import { HTTP_STATUS } from "../lib/constants.js";
import { Layout } from "../components/layout.js";
import { StatCard, StatGrid } from "../components/stat-card.js";
import { StatsBar, SummaryBadge } from "../components/stats-bar.js";
import { QuickRangeFilter } from "../components/quick-range-filter.js";
import { parseRange, rangeParams, rangePresets } from "../lib/quick-range.js";
import { Section } from "../components/section.js";
import { Field } from "../components/field.js";
import { DeleteDialog } from "../components/delete-dialog.js";
import { setFlash } from "../lib/flash.js";
import { RowAction } from "../components/row-action.js";
import {
  ActionContent,
  ActionMenu,
  DetailActions,
  FormActions,
  HeaderAction,
  PageHeader,
} from "../components/page-header.js";
import { Pager } from "../components/pager.js";
import { FilterDialog, navFilterLabels } from "../components/filter-dialog.js";
import { PageSearch } from "../components/page-search.js";
import { formatDate } from "../lib/format.js";
import { resolveTimezone, toLocalDate } from "../lib/datetime.js";
import { buildListUrl, PAGE_SIZE_OPTIONS, parsePagination } from "../lib/list-query.js";
import {
  TRAINING_TITLE_MAX,
  matchCatalog,
  titleKey,
  parseTrainingInput,
  trainingStatuses,
  dateDistance,
  elapsedPercent,
  validitySpan,
  STATUS_RANK,
  sortTrainings,
  parseTrainingSort,
  nextTrainingDir,
  defaultTrainingDir,
  type SortDir,
  type TrainingSortKey,
  type TrainingStatus,
} from "../lib/training.js";
import { t, tDynamic } from "../i18n/index.js";
import { returnToOf, withReturnTo } from "../lib/return-to.js";
import { SortIcon, ariaSort, memberViews } from "./members.js";
import { TitleSwitch } from "../components/title-switch.js";

export const trainingRoutes = new Hono<{ Variables: Variables }>();
const read = requireAuth("training:read");
const write = requireAuth("training:write");
const del = requireAuth("training:delete");

// Nachweis inkl. Titel aus dem Katalog.
export const recordCols = {
  id: trainingRecords.id,
  memberId: trainingRecords.memberId,
  trainingId: trainingRecords.trainingId,
  title: trainings.title,
  completedAt: trainingRecords.completedAt,
  expiresAt: trainingRecords.expiresAt,
  organizer: trainingRecords.organizer,
  notes: trainingRecords.notes,
};
export type Record_ = {
  id: string;
  memberId: string;
  trainingId: string;
  title: string;
  completedAt: string | null;
  expiresAt: string | null;
  organizer: string | null;
  notes: string | null;
};
export const selectRecords = () =>
  db
    .select(recordCols)
    .from(trainingRecords)
    .innerJoin(trainings, eq(trainings.id, trainingRecords.trainingId));

type Tx = Pick<DbOrTx, "select" | "insert">;
/** Katalogeintrag zur Bezeichnung (ohne Groß-/Kleinschreibung) finden oder anlegen. */
export async function ensureTraining(tx: Tx, title: string): Promise<string> {
  const [ex] = await tx
    .select({ id: trainings.id })
    .from(trainings)
    .where(sql`lower(${trainings.title}) = ${title.trim().toLowerCase()}`);
  if (ex) return ex.id;
  // Gleiche Ausbildung in anderer Schreibweise („Truppmann Teil1“ ↔ „Truppmann Teil 1“): vorhandenen Eintrag verwenden.
  const key = titleKey(title);
  const same = key
    ? (await tx.select({ id: trainings.id, title: trainings.title }).from(trainings)).find(
        (x) => titleKey(x.title) === key,
      )
    : undefined;
  if (same) return same.id;
  const [n] = await tx
    .insert(trainings)
    .values({ title: title.trim() })
    .onConflictDoNothing()
    .returning({ id: trainings.id });
  if (n) return n.id;
  const [again] = await tx
    .select({ id: trainings.id })
    .from(trainings)
    .where(sql`lower(${trainings.title}) = ${title.trim().toLowerCase()}`);
  return again.id;
}
const today = () => toLocalDate(new Date(), resolveTimezone());

// Status in der Nachweisliste: Fristen als Badge, sonst Punkt mit Klartext (Styleguide „Ergebnis-Anzeige“).
function StatusCell({ s }: { s: TrainingStatus }) {
  if (s === "expired" || s === "soon") return <StatusBadge s={s} />;
  return (
    <span class={`inline-flex items-center gap-2 text-sm ${s === "valid" ? "" : "opacity-60"}`}>
      <span class={`status ${s === "valid" ? "status-success" : "status-neutral"}`} />
      {t(`training.status.${s}`)}
    </span>
  );
}

function StatusBadge({ s }: { s: TrainingStatus | undefined }) {
  if (s === "expired")
    return <span class="badge badge-sm badge-error">{t("training.status.expired")}</span>;
  if (s === "soon")
    return <span class="badge badge-sm badge-warning">{t("training.status.soon")}</span>;
  return null;
}

const recFields = (r: Record_) => ({
  member: null,
  title: r.title,
  completedAt: r.completedAt,
  expiresAt: r.expiresAt,
  organizer: r.organizer,
});
export const sortRecords = (rows: Record_[], sort?: TrainingSortKey, dir?: SortDir) =>
  sortTrainings(rows, recFields, sort, dir);

async function loadRecords(memberId: string, sort?: TrainingSortKey, dir?: SortDir) {
  return sortRecords(
    await selectRecords().where(eq(trainingRecords.memberId, memberId)),
    sort,
    dir,
  );
}

const parseDir = (v?: string): SortDir | undefined => (v === "asc" || v === "desc" ? v : undefined);

export function TrainingBox({
  memberId,
  rows,
  canDelete,
  sort,
  dir,
}: {
  memberId: string;
  rows: Record_[];
  canWrite: boolean;
  canDelete: boolean;
  sort?: TrainingSortKey;
  dir?: SortDir;
}) {
  const d = dir ?? (sort ? defaultTrainingDir(sort) : "desc");
  const th = (col: TrainingSortKey, label: string) => (
    <th aria-sort={ariaSort(col, sort ?? "expiresAt", sort ? d : "desc")}>
      <a
        href="#"
        role="button"
        class="link link-hover"
        hx-get={`/members/${memberId}/training?sort=${col}&dir=${nextTrainingDir(col, sort, d)}`}
        hx-target="#training-box"
        hx-swap="outerHTML"
      >
        {label} <SortIcon col={col} active={sort ?? "expiresAt"} dir={sort ? d : "desc"} />
      </a>
    </th>
  );
  const status = trainingStatuses(rows, today());
  return (
    <div id="training-box">
      <div class="overflow-x-auto">
        <table class="table table-cards w-full">
          <thead>
            <tr>
              {th("title", t("training.form.title"))}
              {th("completedAt", t("training.form.completedAt"))}
              {th("expiresAt", t("training.form.expiresAt"))}
              {th("organizer", t("training.form.organizer"))}
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colspan={5} class="text-center opacity-50 py-4">
                  {t("training.empty")}
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr
                key={r.id}
                class="cursor-pointer hover"
                onclick={rowClick(`/training/${r.id}`, true)}
              >
                <td>
                  <RowLink href={`/training/${r.id}`} ret>
                    {r.title}
                  </RowLink>{" "}
                  <StatusBadge s={status.get(r.id)} />
                </td>
                <td data-label={t("training.form.completedAt")}>
                  {r.completedAt ? formatDate(r.completedAt) : "–"}
                </td>
                <td data-label={t("training.form.expiresAt")}>
                  {r.expiresAt ? formatDate(r.expiresAt) : "–"}
                </td>
                <td
                  data-label={t("training.form.organizer")}
                  data-empty={!r.organizer || undefined}
                >
                  {r.organizer}
                </td>
                <td class="text-right whitespace-nowrap">
                  {canDelete && (
                    <RowAction
                      icon="icon-[tabler--trash]"
                      label={t("common.delete")}
                      class="btn-outline btn-error"
                      onclick="event.stopPropagation()"
                      attrs={{
                        "hx-post": `/members/${memberId}/training/${r.id}/delete`,
                        "hx-confirm": t("training.confirmDelete"),
                        "hx-target": "#training-box",
                        "hx-swap": "outerHTML",
                      }}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Detail-Abschnitt auf /members/:id (nur mit training:read einbinden).
export function TrainingSection({
  memberId,
  rows,
  canWrite,
  canDelete,
}: {
  memberId: string;
  rows: Record_[];
  canWrite: boolean;
  canDelete: boolean;
}) {
  return (
    <>
      <Section
        title={t("training.title")}
        badge={<span id="training-count">{rows.length}</span>}
        class="mt-6"
        actions={
          canWrite && (
            <a
              class="btn btn-outline btn-primary"
              aria-label={t("training.add")}
              title={t("training.add")}
              onclick="event.stopPropagation()"
              href={`/training/new?memberId=${memberId}`}
            >
              <ActionContent icon="icon-[tabler--plus]" label={t("training.add")} />
            </a>
          )
        }
      >
        <TrainingBox memberId={memberId} rows={rows} canWrite={canWrite} canDelete={canDelete} />
      </Section>
    </>
  );
}

type FormValues = {
  trainingId?: string;
  title?: string;
  completedAt?: string | null;
  expiresAt?: string | null;
  organizer?: string | null;
  notes?: string | null;
};

const TRAINING_FORM_SCRIPT = `
  if (!window.__trainingFormBound) {
    window.__trainingFormBound = true;
    var tf = {
      root: function() { return document.querySelector('[data-picker-id="training-trainingId"]'); },
      hint: function() { return document.getElementById('training-hint'); },
      organizer: function() { return document.querySelector('#training-form [name=organizer]'); },
      set: function(state, name, extra) {
        var h = tf.hint(); if (!h) return;
        var cls = { existing: 'text-success', create: 'text-info', similar: 'text-warning' };
        h.className = 'mt-1 text-sm flex flex-wrap items-center gap-x-2 ' + (cls[state] || '');
        h.textContent = '';
        if (!state) return;
        var ico = document.createElement('span');
        ico.className = state === 'existing' ? 'icon-[tabler--circle-check] size-4' : state === 'create' ? 'icon-[tabler--circle-plus] size-4' : 'icon-[tabler--alert-triangle] size-4';
        ico.setAttribute('aria-hidden', 'true'); h.appendChild(ico);
        var msg = document.createElement('span');
        msg.textContent = state === 'existing' ? h.dataset.existing : state === 'create' ? h.dataset.create : h.dataset.similar.replace('{name}', name);
        h.appendChild(msg);
        if (extra) h.appendChild(extra);
        if (state === 'create' && window.__trainingSimilar && window.__trainingSimilar.length) {
          var s = window.__trainingSimilar[0];
          tf.set('similar', s.name, (function() {
            var b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-xs btn-warning btn-outline'; b.textContent = h.dataset.use;
            b.addEventListener('click', function() { tf.useExisting(s); }); return b;
          })());
        }
      },
      useExisting: function(o) {
        var r = tf.root(); if (!r) return;
        r.querySelector('input[type=hidden]').value = o.id;
        document.getElementById('training-title').value = '';
        var i = r.querySelector('.picker-input'); i.value = o.name; i.readOnly = true; i.setCustomValidity('');
        r.querySelector('.picker-clear').hidden = false;
        tf.fill(o.organizer);
        tf.set('existing');
      },
      fill: function(org) {
        var f = tf.organizer(); if (!f) return;
        if (org && (!f.value || f.dataset.auto === '1')) { f.value = org; f.dataset.auto = '1'; }
        else if (!org && f.dataset.auto === '1') { f.value = ''; delete f.dataset.auto; }
      }
    };
    var tfRoot = function(e) { return e.target && e.target.dataset && e.target.dataset.pickerId === 'training-trainingId'; };
    document.addEventListener('picker:select', function(e) {
      if (!tfRoot(e)) return;
      var restore = document.getElementById('training-restore'); restore.value = '';
      document.getElementById('training-title').value = '';
      var i = e.target.querySelector('.picker-input'); i.setCustomValidity('');
      if (e.detail.archived === '1') {
        // Archivierte Ausbildung: nur nach ausdrücklicher Bestätigung verwenden (stellt sie wieder her).
        if (!confirm(tf.hint().dataset.restore.replace('{name}', e.detail.name))) { e.target.querySelector('.picker-clear').click(); return; }
        restore.value = '1';
      }
      tf.fill(e.detail.organizer); tf.set('existing');
    });
    document.addEventListener('picker:create', function(e) {
      if (!tfRoot(e)) return;
      var r = e.target, i = r.querySelector('.picker-input'), txt = i.value.trim();
      if (!txt) return;
      document.getElementById('training-title').value = txt;
      i.readOnly = true; i.setCustomValidity(''); r.querySelector('.picker-clear').hidden = false;
      tf.fill(null); tf.set('create');
    });
    document.addEventListener('picker:clear', function(e) {
      if (!tfRoot(e)) return;
      document.getElementById('training-title').value = ''; document.getElementById('training-restore').value = ''; window.__trainingSimilar = [];
      tf.fill(null); tf.set(null);
    });
    // Ähnliche Katalogeinträge (Tippfehler) merken, bevor „Neu anlegen“ die Trefferliste leert.
    document.body.addEventListener('htmx:afterSwap', function(e) {
      var ul = e.target.closest && e.target.closest('.picker-list'); if (!ul || !ul.closest('[data-picker-id="training-trainingId"]')) return;
      window.__trainingSimilar = Array.from(ul.querySelectorAll('[data-kind="near"]')).map(function(o) { return { id: o.dataset.id, name: o.dataset.name, organizer: o.dataset.organizer }; });
    });
    document.addEventListener('input', function(e) {
      if (e.target.matches && e.target.matches('#training-form [name=organizer]')) delete e.target.dataset.auto;
      if (e.target.matches && e.target.matches('#training-form .picker-input')) e.target.setCustomValidity('');
    });
    // Ohne ausdrückliche Wahl gilt der getippte Text als neue Ausbildung; ganz ohne Eingabe Fehlermeldung am Feld.
    document.addEventListener('submit', function(e) {
      var f = e.target; if (!f || f.id !== 'training-form') return;
      var r = tf.root(); if (!r) return;
      var id = r.querySelector('input[type=hidden]'), title = document.getElementById('training-title'), i = r.querySelector('.picker-input');
      if (id.value || title.value) return;
      var txt = i.value.trim();
      if (txt) { title.value = txt; return; }
      e.preventDefault(); i.setCustomValidity(f.dataset.requiredMsg); i.reportValidity();
    });
  }
  (function() {
    var h = document.getElementById('training-hint'), r = document.querySelector('[data-picker-id="training-trainingId"]'); if (!h || !r) return;
    var id = r.querySelector('input[type=hidden]'), title = document.getElementById('training-title'), i = r.querySelector('.picker-input');
    if (id.value) { h.className = 'mt-1 text-sm flex flex-wrap items-center gap-x-2 text-success'; h.innerHTML = '<span class="icon-[tabler--circle-check] size-4" aria-hidden="true"></span><span></span>'; h.lastChild.textContent = h.dataset.existing; }
    else if (title.value) { i.value = title.value; i.readOnly = true; r.querySelector('.picker-clear').hidden = false; h.className = 'mt-1 text-sm flex flex-wrap items-center gap-x-2 text-info'; h.innerHTML = '<span class="icon-[tabler--circle-plus] size-4" aria-hidden="true"></span><span></span>'; h.lastChild.textContent = h.dataset.create; }
  })();
`;

function SectionHead({ children }: { children: unknown }) {
  return (
    <h2 class="text-xs font-semibold uppercase tracking-wide opacity-60 pt-2 border-b border-base-300 pb-1">
      {children as never}
    </h2>
  );
}

function TrainingFields({ values = {} }: { values?: FormValues }) {
  return (
    <>
      <Field label={t("training.form.training")} required floating={false}>
        <EntityPicker
          id="training-trainingId"
          name="trainingId"
          searchUrl="/training/search-catalog"
          suggest
          selectedId={values.trainingId}
          selectedName={values.trainingId ? values.title : undefined}
          placeholder={t("training.form.titlePlaceholder")}
        />
        <input type="hidden" id="training-restore" name="restoreTraining" value="" />
        <input
          type="hidden"
          id="training-title"
          name="title"
          value={values.trainingId ? "" : (values.title ?? "")}
        />
        <div
          id="training-hint"
          aria-live="polite"
          class="mt-1 text-sm"
          data-existing={t("training.pick.existing")}
          data-create={t("training.pick.new")}
          data-similar={t("training.pick.similar", { name: "{name}" })}
          data-use={t("training.pick.use")}
          data-restore={t("training.pick.restoreConfirm", { name: "{name}" })}
        />
        <a
          class="link link-hover text-xs opacity-70 inline-flex items-center gap-1 mt-1"
          data-return
          href="/training/catalog"
        >
          <span class="icon-[tabler--list-details] size-4" aria-hidden="true" />
          {t("training.form.catalogOnly")}
        </a>
      </Field>
      <SectionHead>{t("training.form.section.period")}</SectionHead>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("training.form.completedAt")} floating={false}>
          <input
            type="date"
            name="completedAt"
            class="input w-full"
            value={values.completedAt ?? ""}
          />
        </Field>
        <Field label={t("training.form.expiresAt")} floating={false}>
          <input type="date" name="expiresAt" class="input w-full" value={values.expiresAt ?? ""} />
        </Field>
      </div>
      <p class="text-xs opacity-70 -mt-2">{t("training.form.periodHint")}</p>
      <SectionHead>{t("training.form.section.more")}</SectionHead>
      <Field label={t("training.form.organizer")}>
        <input
          type="text"
          name="organizer"
          class="input w-full"
          placeholder={t("training.form.organizer")}
          value={values.organizer ?? ""}
        />
      </Field>
      <Field label={t("training.form.notes")}>
        <textarea
          name="notes"
          rows={3}
          class="textarea w-full"
          placeholder={t("training.form.notes")}
        >
          {values.notes ?? ""}
        </textarea>
      </Field>
      <script dangerouslySetInnerHTML={{ __html: TRAINING_FORM_SCRIPT }} />
    </>
  );
}

// Anlegen und Bearbeiten auf eigener Seite. `picker`: Anlegen mit Mitgliederauswahl (`fromMember`: vorbelegt aus der Detailseite, bestimmt das Rücksprungziel).
function TrainingPage({
  user,
  title,
  action,
  back,
  returnTo,
  values,
  error,
  picker,
}: {
  user: AuthedUser;
  title: string;
  action: string;
  back: string;
  returnTo?: string;
  values?: FormValues;
  error?: string;
  picker?: { member?: { id: string; name: string }; fromMember?: boolean };
}) {
  return (
    <Layout title={title} user={user}>
      <div class="max-w-2xl mx-auto">
        <PageHeader
          title={title}
          backHref={back}
          returnTo={returnTo}
          actions={<FormActions formId="training-form" cancelHref={back} />}
        />
        <form
          id="training-form"
          method="post"
          action={action}
          class="space-y-4"
          data-required-msg={t("training.pick.required")}
        >
          {error && (
            <div class="alert alert-error text-sm" role="alert">
              {error}
            </div>
          )}
          {picker && (
            <>
              {picker.fromMember && <input type="hidden" name="fromMember" value="1" />}
              <Field label={t("training.col.member")} required floating={false}>
                <EntityPicker
                  id="training-memberId"
                  name="memberId"
                  searchUrl="/training/search-members"
                  selectedId={picker.member?.id}
                  selectedName={picker.member?.name}
                  placeholder={t("training.form.member")}
                  required
                />
              </Field>
            </>
          )}
          <TrainingFields values={values} />
        </form>
      </div>
    </Layout>
  );
}

// Katalogeintrag zum Formular: gewählte ID, sonst der getippte Titel (normalisiert verglichen). Archivierte Einträge nur mit bestätigter Wiederherstellung (`restoreTraining=1`).
async function findCatalog(
  body: Record<string, unknown>,
): Promise<{ chosen?: { id: string; title: string; archived: boolean }; archivedError?: boolean }> {
  const id = String(body.trainingId ?? "");
  const all = await db
    .select({ id: trainings.id, title: trainings.title, archived: trainings.archived })
    .from(trainings);
  const key = titleKey(String(body.title ?? ""));
  const chosen = UUID.test(id)
    ? all.find((x) => x.id === id)
    : key
      ? all.find((x) => titleKey(x.title) === key)
      : undefined;
  return { chosen, archivedError: !!chosen?.archived && body.restoreTraining !== "1" };
}
const restoreIfArchived = async (chosen?: { id: string; archived: boolean }) => {
  if (chosen?.archived)
    await db.update(trainings).set({ archived: false }).where(eq(trainings.id, chosen.id));
};

async function memberExists(id: string) {
  const [m] = await db.select({ id: members.id }).from(members).where(eq(members.id, id));
  return !!m;
}

async function findRecord(id: string, tid: string) {
  const [r] = await selectRecords().where(
    and(eq(trainingRecords.id, tid), eq(trainingRecords.memberId, id)),
  );
  return r;
}

// ── Mitglieds-Abschnitt ─────────────────────────────────────────────────────
trainingRoutes.get("/members/:id/training", read, async (c) => {
  const id = c.req.param("id");
  if (!(await memberExists(id))) return c.notFound();
  const p = c.get("user").permissions;
  const sort = parseTrainingSort(c.req.query("sort"));
  return c.html(
    <TrainingBox
      memberId={id}
      rows={await loadRecords(id, sort, parseDir(c.req.query("dir")))}
      sort={sort}
      dir={parseDir(c.req.query("dir"))}
      canWrite={p.has("training:write")}
      canDelete={p.has("training:delete")}
    />,
  );
});

// `?returnTo=` (z. B. die Schulungs-Detailseite): Rücksprung dorthin statt zum Mitglied.
function editTarget(
  c: import("hono").Context<{ Variables: Variables }>,
  id: string,
  tid: string,
  body?: Record<string, unknown>,
) {
  const returnTo = returnToOf(c, body);
  return {
    action: withReturnTo(`/members/${id}/training/${tid}`, returnTo),
    back: returnTo ?? `/members/${id}`,
    returnTo,
  };
}

trainingRoutes.get("/members/:id/training/:tid/edit", write, async (c) => {
  const id = c.req.param("id");
  const r = await findRecord(id, c.req.param("tid"));
  if (!r) return c.notFound();
  const { action, back, returnTo } = editTarget(c, id, r.id);
  return c.html(
    <TrainingPage
      user={c.get("user")}
      title={t("training.titleEdit")}
      action={action}
      back={back}
      returnTo={returnTo}
      values={r}
    />,
  );
});

const LIST_URL = "/members?view=training";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function memberName(id: string) {
  const [m] = UUID.test(id)
    ? await db
        .select({ f: persons.firstName, l: persons.lastName })
        .from(members)
        .innerJoin(persons, eq(persons.id, members.personId))
        .where(eq(members.id, id))
    : [];
  return m ? `${m.f} ${m.l}` : undefined;
}

const formValues = (body: Record<string, unknown>): FormValues => ({
  trainingId: UUID.test(String(body.trainingId ?? "")) ? String(body.trainingId) : undefined,
  title: String(body.title ?? ""),
  completedAt: String(body.completedAt ?? ""),
  expiresAt: String(body.expiresAt ?? ""),
  organizer: String(body.organizer ?? ""),
  notes: String(body.notes ?? ""),
});

// Bearbeiten (eigene Seite).
async function save(c: import("hono").Context<{ Variables: Variables }>, tid: string) {
  const id = c.req.param("id")!;
  if (!(await findRecord(id, tid))) return c.notFound();
  const body = await c.req.parseBody();
  const { chosen, archivedError } = await findCatalog(body);
  const parsed = parseTrainingInput(chosen ? { ...body, title: chosen.title } : body, today());
  if (archivedError || !("value" in parsed)) {
    c.status(HTTP_STATUS.UNPROCESSABLE_ENTITY);
    const { action, back, returnTo } = editTarget(c, id, tid, body);
    return c.html(
      <TrainingPage
        user={c.get("user")}
        title={t("training.titleEdit")}
        action={action}
        back={back}
        returnTo={returnTo}
        values={formValues(body)}
        error={t(
          `training.error.${archivedError || !("error" in parsed) ? "archived" : parsed.error}`,
        )}
      />,
    );
  }
  await restoreIfArchived(chosen);
  const { title, ...rest } = parsed.value;
  await db
    .update(trainingRecords)
    .set({ ...rest, trainingId: chosen?.id ?? (await ensureTraining(db, title)) })
    .where(eq(trainingRecords.id, tid));
  return c.redirect(editTarget(c, id, tid, body).back);
}

// Anlegen (eigene Seite): Mitglied kommt aus dem Formular.
trainingRoutes.get("/training/new", write, async (c) => {
  const id = c.req.query("memberId") ?? "";
  const name = await memberName(id);
  return c.html(
    <TrainingPage
      user={c.get("user")}
      title={t("training.titleNew")}
      action="/training"
      back={name ? `/members/${id}` : LIST_URL}
      picker={{ member: name ? { id, name } : undefined, fromMember: !!name }}
    />,
  );
});

trainingRoutes.post("/training", write, async (c) => {
  const body = await c.req.parseBody();
  const id = String(body.memberId ?? "");
  const fromMember = body.fromMember === "1";
  const name = await memberName(id);
  const { chosen, archivedError } = await findCatalog(body);
  const parsed = parseTrainingInput(chosen ? { ...body, title: chosen.title } : body, today());
  const error = !name
    ? "member"
    : archivedError
      ? "archived"
      : "error" in parsed
        ? parsed.error
        : undefined;
  if (error || !("value" in parsed)) {
    c.status(HTTP_STATUS.UNPROCESSABLE_ENTITY);
    return c.html(
      <TrainingPage
        user={c.get("user")}
        title={t("training.titleNew")}
        action="/training"
        back={fromMember && name ? `/members/${id}` : LIST_URL}
        values={formValues(body)}
        error={t(`training.error.${error ?? "title"}`)}
        picker={{ member: name ? { id, name } : undefined, fromMember }}
      />,
    );
  }
  const { title, ...rest } = parsed.value;
  await restoreIfArchived(chosen);
  await db
    .insert(trainingRecords)
    .values({ ...rest, trainingId: chosen?.id ?? (await ensureTraining(db, title)), memberId: id });
  return c.redirect(fromMember ? `/members/${id}` : LIST_URL);
});

// Box neu laden + Badge im Section-Titel per OOB-Swap aktualisieren (liegt außerhalb von #training-box).
async function boxWithCount(c: import("hono").Context<{ Variables: Variables }>, id: string) {
  const p = c.get("user").permissions;
  const rows = await loadRecords(id);
  return (
    <>
      <TrainingBox
        memberId={id}
        rows={rows}
        canWrite={p.has("training:write")}
        canDelete={p.has("training:delete")}
      />
      <span id="training-count" hx-swap-oob="true">
        {rows.length}
      </span>
    </>
  );
}

// Katalogauswahl im Formular: Treffer (gleich → enthält → Tippfehler), leer = alle; „Neu anlegen“ nur ohne exakten Treffer.
trainingRoutes.get("/training/search-catalog", write, async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const all = await db
    .select({
      id: trainings.id,
      title: trainings.title,
      organizer: trainings.organizer,
      archived: trainings.archived,
      n: sql<number>`(select count(*)::int from training_records r where r.training_id = "trainings"."id")`,
    })
    .from(trainings)
    .orderBy(asc(trainings.title));
  // Archivierte Einträge erscheinen nur bei Suchtext (nicht als Vorschlag) und verlangen eine bestätigte Wiederherstellung.
  const hits = q
    ? matchCatalog(q, all)
    : all
        .filter((x) => !x.archived)
        .slice(0, 8)
        .map((item) => ({ item, kind: "contains" as const }));
  const exact = hits.some((h) => h.kind === "same");
  const opt = (h: (typeof hits)[number]) => ({
    id: h.item.id,
    name: h.item.title,
    sub: [
      h.item.archived ? t("training.pick.archivedHit") : "",
      h.kind === "same"
        ? t("training.pick.sameHit")
        : h.kind === "near"
          ? t("training.pick.nearHit")
          : "",
      h.item.organizer,
      h.item.n === 1 ? t("training.pick.record1") : t("training.pick.records", { count: h.item.n }),
    ]
      .filter(Boolean)
      .join(" · "),
    data: { organizer: h.item.organizer, kind: h.kind, archived: h.item.archived ? "1" : "" },
  });
  return c.html(
    <PickerOptions
      options={hits.map(opt)}
      createLabel={q && !exact ? t("training.pick.create", { name: q }) : undefined}
      empty={q ? undefined : t("training.pick.emptyCatalog")}
    />,
  );
});

// Mitgliederauswahl für die Anlegen-Seite (nur aktive Mitglieder).
trainingRoutes.get("/training/search-members", write, async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  if (q.length < 2) return c.html("");
  const needle = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const rows = await db
    .select({ id: members.id, firstName: persons.firstName, lastName: persons.lastName })
    .from(members)
    .innerJoin(persons, eq(persons.id, members.personId))
    .where(
      and(
        or(ilike(persons.firstName, needle), ilike(persons.lastName, needle)),
        isNull(members.exitDate),
        isNull(members.deathDate),
      ),
    )
    .orderBy(asc(persons.lastName), asc(persons.firstName))
    .limit(10);
  return c.html(
    <PickerOptions
      empty={t("picker.noResults", { query: q })}
      options={rows.map((r) => ({ id: r.id, name: `${r.firstName} ${r.lastName}` }))}
    />,
  );
});
// ── Katalog (Ausbildungen unabhängig von Mitgliedern) ────────────────────────
const CATALOG = "/training/catalog";
const catalogUrl = (id: string, returnTo?: string, suffix = "") =>
  withReturnTo(`${CATALOG}/${id}${suffix}`, returnTo);

type CatalogValues = {
  id?: string;
  title?: string;
  organizer?: string | null;
  notes?: string | null;
};

function CatalogForm({
  user,
  action,
  values,
  error,
  title,
  returnTo,
}: {
  user: AuthedUser;
  action: string;
  returnTo?: string;
  values?: CatalogValues;
  error?: string;
  title: string;
}) {
  const v = values ?? {};
  const cancel = v.id ? catalogUrl(v.id, returnTo) : withReturnTo(CATALOG, returnTo);
  return (
    <Layout title={title} user={user}>
      <PageHeader
        title={title}
        backHref={CATALOG}
        returnTo={returnTo}
        actions={<FormActions formId="catalog-form" cancelHref={cancel} />}
      />
      {error && (
        <div class="alert alert-error max-w-2xl mb-4" role="alert">
          {error}
        </div>
      )}
      <form id="catalog-form" method="post" action={action} class="flex flex-col gap-4 max-w-2xl">
        <Field label={t("training.form.title")} required>
          <input
            type="text"
            name="title"
            class="input w-full"
            required
            maxlength={TRAINING_TITLE_MAX}
            placeholder={t("training.form.title")}
            value={v.title ?? ""}
          />
        </Field>
        <Field label={t("training.form.organizer")}>
          <input
            type="text"
            name="organizer"
            class="input w-full"
            placeholder={t("training.form.organizer")}
            value={v.organizer ?? ""}
          />
        </Field>
        <Field label={t("training.form.notes")}>
          <textarea
            name="notes"
            rows={3}
            class="textarea w-full"
            placeholder={t("training.form.notes")}
          >
            {v.notes ?? ""}
          </textarea>
        </Field>
      </form>
    </Layout>
  );
}

const catalogInput = (body: Record<string, unknown>) => {
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string).trim() : "");
  return { title: str("title"), organizer: str("organizer") || null, notes: str("notes") || null };
};
const catalogValid = async (v: ReturnType<typeof catalogInput>, selfId?: string) => {
  if (!v.title || v.title.length > TRAINING_TITLE_MAX) return "title";
  const [dup] = await db
    .select({ id: trainings.id })
    .from(trainings)
    .where(sql`lower(${trainings.title}) = ${v.title.toLowerCase()}`);
  return dup && dup.id !== selfId ? "duplicate" : undefined;
};
const catalogRow = async (id: string) =>
  UUID.test(id) ? (await db.select().from(trainings).where(eq(trainings.id, id)))[0] : undefined;

// Liste: Suche (Navbar), Filter „Archivierte ausblenden“, Zeile öffnet die Detailseite.
trainingRoutes.get(CATALOG, read, async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const search = (c.req.query("search") ?? "").trim().toLowerCase();
  const hideArchived = c.req.query("hideArchived") === "1";
  const all = await db
    .select({
      id: trainings.id,
      title: trainings.title,
      organizer: trainings.organizer,
      archived: trainings.archived,
      n: sql<number>`count(${trainingRecords.id})::int`,
    })
    .from(trainings)
    .leftJoin(trainingRecords, eq(trainingRecords.trainingId, trainings.id))
    .groupBy(trainings.id)
    .orderBy(asc(trainings.title));
  const rows = all
    .filter((x) => !hideArchived || !x.archived)
    .filter((x) => !search || `${x.title} ${x.organizer ?? ""}`.toLowerCase().includes(search));
  return c.html(
    <Layout title={t("training.catalog.title")} user={user}>
      <PageHeader
        title={t("training.catalog.title")}
        backHref={LIST_URL}
        returnTo={returnTo}
        actions={
          user.permissions.has("training:write") && (
            <HeaderAction
              variant="primary"
              icon="icon-[tabler--plus]"
              label={t("training.add")}
              href={withReturnTo(`${CATALOG}/new`, returnTo)}
              class="btn-primary"
            />
          )
        }
      />
      <p class="text-sm opacity-70 max-w-3xl mb-4">{t("training.catalog.hint")}</p>
      <PageSearch
        action={CATALOG}
        label={t("training.catalog.title")}
        value={search}
        hidden={hideArchived ? [["hideArchived", "1"]] : []}
      />
      <FilterDialog
        navbar
        id="training-catalog-filter-dialog"
        labels={{ ...navFilterLabels(), title: t("training.catalog.filter.title") }}
        hidden={search ? [["search", search]] : []}
        sections={[
          {
            type: "toggle",
            param: "hideArchived",
            title: t("training.catalog.filter.hideArchived"),
            selected: hideArchived ? ["1"] : [],
          },
        ]}
      />
      {rows.length === 0 ? (
        <p class="text-center opacity-50 py-8">{t("training.empty")}</p>
      ) : (
        <div class="overflow-x-auto max-w-3xl">
          <table class="table table-zebra table-cards w-full">
            <thead>
              <tr>
                <th>{t("training.form.title")}</th>
                <th>{t("training.form.organizer")}</th>
                <th>{t("training.catalog.records")}</th>
                <th>{t("training.catalog.status")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr class="cursor-pointer hover" onclick={rowClick(`${CATALOG}/${r.id}`, true)}>
                  <td class="font-medium">
                    <RowLink href={`${CATALOG}/${r.id}`} ret>
                      {r.title}
                    </RowLink>
                  </td>
                  <td
                    data-label={t("training.form.organizer")}
                    data-empty={!r.organizer || undefined}
                  >
                    {r.organizer}
                  </td>
                  <td data-label={t("training.catalog.records")}>{r.n}</td>
                  <td data-empty={!r.archived || undefined}>
                    {r.archived && (
                      <span class="badge badge-sm badge-neutral">
                        {t("training.catalog.archived")}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Layout>,
  );
});

trainingRoutes.get(`${CATALOG}/new`, write, (c) => {
  const returnTo = returnToOf(c);
  return c.html(
    <CatalogForm
      user={c.get("user")}
      title={t("training.titleNew")}
      action={withReturnTo(CATALOG, returnTo)}
      returnTo={returnTo}
    />,
  );
});

trainingRoutes.post(CATALOG, write, async (c) => {
  const body = await c.req.parseBody();
  const returnTo = returnToOf(c, body);
  const v = catalogInput(body);
  const err = await catalogValid(v);
  if (err) {
    c.status(HTTP_STATUS.UNPROCESSABLE_ENTITY);
    return c.html(
      <CatalogForm
        user={c.get("user")}
        title={t("training.titleNew")}
        action={withReturnTo(CATALOG, returnTo)}
        returnTo={returnTo}
        values={v}
        error={t(`training.error.${err}`)}
      />,
    );
  }
  const [{ id }] = await db.insert(trainings).values(v).returning({ id: trainings.id });
  setFlash(c, t("training.catalog.flash.created"), "success");
  return c.redirect(catalogUrl(id, returnTo));
});

// Detailseite: Stammdaten, Status und alle Nachweise dieser Ausbildung. Archivieren/Löschen im Kopf.
trainingRoutes.get(`${CATALOG}/:id`, read, async (c) => {
  const r = await catalogRow(c.req.param("id"));
  if (!r) return c.notFound();
  const returnTo = returnToOf(c);
  const user = c.get("user");
  const canWrite = user.permissions.has("training:write"),
    canDelete = user.permissions.has("training:delete");
  const recs = await db
    .select({
      id: trainingRecords.id,
      memberId: trainingRecords.memberId,
      completedAt: trainingRecords.completedAt,
      expiresAt: trainingRecords.expiresAt,
      firstName: persons.firstName,
      lastName: persons.lastName,
    })
    .from(trainingRecords)
    .innerJoin(members, eq(members.id, trainingRecords.memberId))
    .innerJoin(persons, eq(persons.id, members.personId))
    .where(eq(trainingRecords.trainingId, r.id))
    .orderBy(asc(persons.lastName), asc(persons.firstName));
  const now = today();
  const statusOf = trainingStatuses(
    recs.map((x) => ({ ...x, title: r.title })),
    now,
  );
  // Dringlichstes zuerst: abgelaufen, bald fällig, gültig …; innerhalb nach Ablaufdatum, dann Name (Abfrage ist schon nach Name sortiert).
  const sorted = recs
    .map((x) => ({ ...x, status: statusOf.get(x.id) ?? ("noExpiry" as TrainingStatus) }))
    .sort(
      (a, b) =>
        STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
        (a.expiresAt ?? "9999").localeCompare(b.expiresAt ?? "9999"),
    );
  const count = (k: TrainingStatus) => sorted.filter((x) => x.status === k).length;
  const remove = (
    <>
      {canWrite && (
        <HeaderAction
          icon={r.archived ? "icon-[tabler--archive-off]" : "icon-[tabler--archive]"}
          label={t(r.archived ? "training.catalog.restore" : "training.catalog.archive")}
          form="catalog-archive"
          class="btn-outline"
          attrs={{ title: t("training.catalog.archiveHelp") }}
        />
      )}
      {canDelete && recs.length === 0 && (
        <DeleteDialog
          header
          id={`catalog-${r.id}`}
          action={catalogUrl(r.id, returnTo, "/delete")}
          title={t("training.catalog.deleteTitle")}
          body={t("training.catalog.deleteConfirm")}
        />
      )}
    </>
  );
  return c.html(
    <Layout title={r.title} user={user}>
      <PageHeader
        title={r.title}
        backHref={CATALOG}
        returnTo={returnTo}
        subtitle={
          <span class="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            {r.organizer && (
              <span class="inline-flex items-center gap-1.5">
                <span class="icon-[tabler--building] size-4 shrink-0" aria-hidden="true" />
                {r.organizer}
              </span>
            )}
            <span class="inline-flex items-center gap-1.5">
              <span class={`status ${r.archived ? "status-neutral" : "status-success"}`} />
              {t(r.archived ? "training.catalog.archived" : "training.catalog.active")}
            </span>
          </span>
        }
        actions={
          <DetailActions
            editHref={canWrite ? catalogUrl(r.id, returnTo, "/edit") : undefined}
            remove={remove}
          />
        }
      />
      {canWrite && (
        <form
          id="catalog-archive"
          method="post"
          action={catalogUrl(r.id, returnTo, r.archived ? "/restore" : "/archive")}
        />
      )}
      {r.archived && (
        <div class="alert alert-warning text-sm max-w-2xl mb-4" role="status">
          <span class="icon-[tabler--archive] size-5" aria-hidden="true" />
          <span>{t("training.catalog.archivedBanner")}</span>
        </div>
      )}
      <div class="max-w-3xl">
        {recs.length > 0 && (
          <StatsBar
            storageKey="training_catalog_statsVisible"
            summary={
              <>
                {count("expired") > 0 && (
                  <SummaryBadge tone="badge-error">
                    {count("expired")} {t("training.status.expired")}
                  </SummaryBadge>
                )}
                {count("soon") > 0 && (
                  <SummaryBadge tone="badge-warning">
                    {count("soon")} {t("training.status.soon")}
                  </SummaryBadge>
                )}
              </>
            }
          >
            <StatGrid id="catalog-stats" cols={2}>
              <StatCard
                label={t("training.status.expired")}
                value={count("expired")}
                tone={count("expired") > 0 ? "text-error" : undefined}
                accent={count("expired") > 0 ? "border border-error/60 bg-error/10!" : undefined}
              />
              <StatCard
                label={t("training.status.soon")}
                value={count("soon")}
                tone={count("soon") > 0 ? "text-warning" : undefined}
                accent={count("soon") > 0 ? "border border-warning/60 bg-warning/10!" : undefined}
              />
            </StatGrid>
          </StatsBar>
        )}
        {r.notes && (
          <p class="text-sm opacity-70 mb-6 whitespace-pre-line flex gap-2">
            <span class="icon-[tabler--notes] size-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{r.notes}</span>
          </p>
        )}
        <h2 class="text-lg font-semibold mb-2">
          {t("training.catalog.records")}{" "}
          <span class="badge badge-sm badge-ghost">{recs.length}</span>
        </h2>
        {recs.length === 0 ? (
          <p class="text-center opacity-50 py-8">{t("training.catalog.noRecords")}</p>
        ) : (
          <div class="overflow-x-auto">
            <table class="table table-zebra table-cards w-full">
              <thead>
                <tr>
                  <th>{t("training.col.member")}</th>
                  <th>{t("training.form.completedAt")}</th>
                  <th>{t("training.form.expiresAt")}</th>
                  <th>{t("training.catalog.col.status")}</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((x) => (
                  <tr
                    class={`cursor-pointer hover ${x.status === "expired" ? "max-md:border-l-4! max-md:border-l-error!" : x.status === "soon" ? "max-md:border-l-4! max-md:border-l-warning!" : ""}`}
                    onclick={rowClick(`/training/${x.id}`, true)}
                  >
                    <td
                      class={`font-medium md:border-l-4 ${x.status === "expired" ? "md:border-l-error" : x.status === "soon" ? "md:border-l-warning" : "md:border-l-transparent"}`}
                    >
                      <a
                        class="link link-hover"
                        data-return
                        onclick="event.stopPropagation()"
                        href={`/members/${x.memberId}`}
                      >
                        {x.lastName}, {x.firstName}
                      </a>
                    </td>
                    <td
                      data-label={t("training.form.completedAt")}
                      data-empty={!x.completedAt || undefined}
                    >
                      {x.completedAt ? formatDate(x.completedAt) : "–"}
                    </td>
                    <td
                      data-label={t("training.form.expiresAt")}
                      data-empty={!x.expiresAt || undefined}
                      class={x.status === "expired" ? "text-error" : undefined}
                    >
                      {x.expiresAt ? formatDate(x.expiresAt) : "–"}
                    </td>
                    <td data-label={t("training.catalog.col.status")}>
                      <StatusCell s={x.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>,
  );
});

// Ohne Schreibrecht leitet /:id/edit auf die Detailseite um (Detailseiten-Vertrag).
trainingRoutes.get(`${CATALOG}/:id/edit`, read, async (c) => {
  const r = await catalogRow(c.req.param("id"));
  if (!r) return c.notFound();
  const returnTo = returnToOf(c);
  if (!c.get("user").permissions.has("training:write"))
    return c.redirect(catalogUrl(r.id, returnTo));
  return c.html(
    <CatalogForm
      user={c.get("user")}
      title={t("training.titleEdit")}
      action={catalogUrl(r.id, returnTo)}
      returnTo={returnTo}
      values={r}
    />,
  );
});

trainingRoutes.post(`${CATALOG}/:id`, write, async (c) => {
  const r = await catalogRow(c.req.param("id"));
  if (!r) return c.notFound();
  const body = await c.req.parseBody();
  const returnTo = returnToOf(c, body);
  const v = catalogInput(body);
  const err = await catalogValid(v, r.id);
  if (err) {
    c.status(HTTP_STATUS.UNPROCESSABLE_ENTITY);
    return c.html(
      <CatalogForm
        user={c.get("user")}
        title={t("training.titleEdit")}
        action={catalogUrl(r.id, returnTo)}
        returnTo={returnTo}
        values={{ ...v, id: r.id }}
        error={t(`training.error.${err}`)}
      />,
    );
  }
  await db.update(trainings).set(v).where(eq(trainings.id, r.id));
  setFlash(c, t("training.catalog.flash.saved"), "success");
  return c.redirect(catalogUrl(r.id, returnTo));
});

// Archivieren: Ausbildung wird bei neuen Nachweisen nicht mehr vorgeschlagen, bestehende Nachweise bleiben unverändert.
for (const [action, archived] of [
  ["archive", true],
  ["restore", false],
] as const) {
  trainingRoutes.post(`${CATALOG}/:id/${action}`, write, async (c) => {
    const r = await catalogRow(c.req.param("id"));
    if (!r) return c.notFound();
    await db.update(trainings).set({ archived }).where(eq(trainings.id, r.id));
    setFlash(
      c,
      t(archived ? "training.catalog.flash.archived" : "training.catalog.flash.restored"),
      "success",
    );
    return c.redirect(catalogUrl(r.id, returnToOf(c)));
  });
}

// Löschen nur ohne Nachweise (FK restrict wäre die zweite Sperre); sonst archivieren.
trainingRoutes.post(`${CATALOG}/:id/delete`, del, async (c) => {
  const r = await catalogRow(c.req.param("id"));
  if (!r) return c.notFound();
  const returnTo = returnToOf(c);
  const [used] = await db
    .select({ id: trainingRecords.id })
    .from(trainingRecords)
    .where(eq(trainingRecords.trainingId, r.id))
    .limit(1);
  if (used) {
    setFlash(c, t("training.catalog.flash.deleteBlocked"), "error");
    return c.redirect(catalogUrl(r.id, returnTo));
  }
  await db.delete(trainings).where(eq(trainings.id, r.id));
  setFlash(c, t("training.catalog.flash.deleted"), "success");
  return c.redirect(returnTo ?? CATALOG);
});

// ── Detailseite eines Nachweises ────────────────────────────────────────────
// Klassen stehen vollständig da, damit Tailwind sie findet (nie zusammensetzen).
const BAND: Record<TrainingStatus, { box: string; text: string; icon: string; progress: string }> =
  {
    expired: {
      box: "border-error/60 bg-error/10",
      text: "text-error",
      icon: "icon-[tabler--alert-octagon]",
      progress: "progress-error",
    },
    soon: {
      box: "border-warning/60 bg-warning/10",
      text: "text-warning",
      icon: "icon-[tabler--clock-exclamation]",
      progress: "progress-warning",
    },
    valid: {
      box: "border-success/60 bg-success/10",
      text: "text-success",
      icon: "icon-[tabler--circle-check]",
      progress: "progress-success",
    },
    noExpiry: {
      box: "border-base-300 bg-base-200",
      text: "opacity-70",
      icon: "icon-[tabler--infinity]",
      progress: "",
    },
    replaced: {
      box: "border-base-300 bg-base-200",
      text: "opacity-70",
      icon: "icon-[tabler--replace]",
      progress: "",
    },
  };

function distanceText(iso: string, now: string) {
  const d = dateDistance(iso, now);
  if (d.dir === "today") return t("training.distance.today");
  const one = d.count === 1 ? "one" : "other";
  return tDynamic("training.distance", `${d.unit}${d.dir === "past" ? "Ago" : ""}.${one}`, {
    count: d.count,
  });
}

function spanText(from: string, to: string) {
  const v = validitySpan(from, to);
  return tDynamic("training.span", `${v.unit}.${v.count === 1 ? "one" : "other"}`, {
    count: v.count,
  });
}

// Statusband der Detailseite: Farbe sagt, was zu tun ist (Styleguide „Hervorgehobene Listenzeilen“).
function TrainingStatusBand({
  status,
  expiresAt,
  now,
}: {
  status: TrainingStatus;
  expiresAt: string | null;
  now: string;
}) {
  const b = BAND[status];
  const date = expiresAt ? formatDate(expiresAt) : "";
  const distanceOf = expiresAt ? distanceText(expiresAt, now) : "";
  const text =
    status === "expired"
      ? t("training.band.expiredSince", { date, distance: distanceOf })
      : status === "soon"
        ? t("training.band.expiresOn", { date, distance: distanceOf })
        : status === "valid"
          ? t("training.band.validUntil", { date, distance: distanceOf })
          : status === "replaced"
            ? t("training.band.replacedText")
            : t("training.band.noExpiryText");
  return (
    <div
      class={`rounded-box border px-4 py-3 flex items-center gap-3 mb-6 ${b.box}`}
      role="status"
      data-status={status}
    >
      <span class={`${b.icon} size-6 shrink-0 ${b.text}`} aria-hidden="true" />
      <div>
        <div class="font-semibold">{t(`training.band.${status}`)}</div>
        <div class="text-sm opacity-70">{text}</div>
      </div>
    </div>
  );
}

function TrainingTimeline({
  status,
  completedAt,
  expiresAt,
  now,
}: {
  status: TrainingStatus;
  completedAt: string | null;
  expiresAt: string | null;
  now: string;
}) {
  const pct = elapsedPercent(completedAt, expiresAt, now);
  if (!completedAt || !expiresAt || pct === undefined) return null;
  return (
    <div class="mb-6">
      <div class="flex justify-between gap-4 text-sm mb-1">
        <span class="inline-flex items-center gap-1.5">
          <span class="icon-[tabler--calendar-check] size-4 shrink-0" aria-hidden="true" />
          {formatDate(completedAt)}
        </span>
        <span class="inline-flex items-center gap-1.5">
          <span class="icon-[tabler--calendar-due] size-4 shrink-0" aria-hidden="true" />
          {formatDate(expiresAt)}
        </span>
      </div>
      <progress
        class={`progress w-full ${BAND[status].progress}`}
        value={pct}
        max={100}
        aria-label={t("training.progress")}
      />
      <div class="text-xs opacity-60 mt-1">
        {t("training.validity", { span: spanText(completedAt, expiresAt) })}
      </div>
    </div>
  );
}

function DetailField({
  icon,
  label,
  wide,
  children,
}: {
  icon: string;
  label: string;
  wide?: boolean;
  children: unknown;
}) {
  return (
    <div class={wide ? "sm:col-span-2" : undefined}>
      <dt class="text-sm opacity-60 flex items-center gap-1.5">
        <span class={`${icon} size-4 shrink-0`} aria-hidden="true" />
        {label}
      </dt>
      <dd>{children as never}</dd>
    </div>
  );
}

// Detailseite (nur lesen).
trainingRoutes.get("/training/:id", read, async (c) => {
  const tid = c.req.param("id");
  const returnTo = returnToOf(c);
  const [x] = UUID.test(tid)
    ? await db
        .select({ r: recordCols, firstName: persons.firstName, lastName: persons.lastName })
        .from(trainingRecords)
        .innerJoin(trainings, eq(trainings.id, trainingRecords.trainingId))
        .innerJoin(members, eq(members.id, trainingRecords.memberId))
        .innerJoin(persons, eq(persons.id, members.personId))
        .where(eq(trainingRecords.id, tid))
    : [];
  if (!x) return c.notFound();
  const now = today();
  const user = c.get("user");
  const canWrite = user.permissions.has("training:write");
  const canDelete = user.permissions.has("training:delete");
  // Der Status „ersetzt“ hängt von den anderen Nachweisen desselben Mitglieds ab.
  const siblings = await db
    .select({
      id: trainingRecords.id,
      memberId: trainingRecords.memberId,
      title: trainings.title,
      completedAt: trainingRecords.completedAt,
      expiresAt: trainingRecords.expiresAt,
    })
    .from(trainingRecords)
    .innerJoin(trainings, eq(trainings.id, trainingRecords.trainingId))
    .where(eq(trainingRecords.memberId, x.r.memberId));
  const status =
    trainingStatuses(siblings.length ? siblings : [x.r], now).get(x.r.id) ?? "noExpiry";
  const name = `${x.lastName}, ${x.firstName}`;
  const self = withReturnTo(`/training/${x.r.id}`, returnTo);
  const deleteId = `record-${x.r.id}`;
  return c.html(
    <Layout title={x.r.title} user={user}>
      <PageHeader
        title={x.r.title}
        backHref={LIST_URL}
        returnTo={returnTo}
        subtitle={
          <span class="inline-flex items-center gap-1.5">
            <span class="icon-[tabler--user] size-4 shrink-0" aria-hidden="true" />
            <a class="link link-hover" data-return href={`/members/${x.r.memberId}`}>
              {name}
            </a>
          </span>
        }
        actions={
          <>
            <ActionMenu
              items={[
                {
                  icon: "icon-[tabler--list-details]",
                  label: t("training.menu.catalog"),
                  href: `${CATALOG}/${x.r.trainingId}`,
                  attrs: { "data-return": "" },
                },
                canDelete && {
                  icon: "icon-[tabler--trash]",
                  label: t("common.delete"),
                  class: "btn-outline btn-error",
                  onclick: `document.getElementById('delete-${deleteId}').showModal()`,
                },
              ]}
            />
            {canWrite && (
              <HeaderAction
                variant="primary"
                icon="icon-[tabler--pencil]"
                label={t("common.edit")}
                href={withReturnTo(`/members/${x.r.memberId}/training/${x.r.id}/edit`, self)}
                class="btn-primary"
              />
            )}
          </>
        }
      />
      {canDelete && (
        <DeleteDialog
          triggerless
          id={deleteId}
          action={withReturnTo(`/training/${x.r.id}/delete`, returnTo)}
          title={t("training.deleteTitle")}
          body={t("training.confirmDelete")}
        />
      )}
      <div class="max-w-3xl">
        <TrainingStatusBand status={status} expiresAt={x.r.expiresAt} now={now} />
        <TrainingTimeline
          status={status}
          completedAt={x.r.completedAt}
          expiresAt={x.r.expiresAt}
          now={now}
        />
        <dl class="grid sm:grid-cols-2 gap-x-6 gap-y-4">
          {x.r.completedAt && (
            <DetailField
              icon="icon-[tabler--calendar-check]"
              label={t("training.form.completedAt")}
            >
              {formatDate(x.r.completedAt)}
            </DetailField>
          )}
          {x.r.expiresAt && (
            <DetailField icon="icon-[tabler--calendar-due]" label={t("training.form.expiresAt")}>
              {formatDate(x.r.expiresAt)}
            </DetailField>
          )}
          {x.r.organizer && (
            <DetailField icon="icon-[tabler--building]" label={t("training.form.organizer")} wide>
              {x.r.organizer}
            </DetailField>
          )}
          {x.r.notes && (
            <DetailField icon="icon-[tabler--notes]" label={t("training.form.notes")} wide>
              <span class="whitespace-pre-line">{x.r.notes}</span>
            </DetailField>
          )}
        </dl>
        <div class="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <a
            class="link link-primary inline-flex items-center gap-1"
            data-return
            href={`/members/${x.r.memberId}`}
          >
            <span class="icon-[tabler--user] size-4 shrink-0" aria-hidden="true" />
            {t("training.link.memberRecords", { name })}
          </a>
          <a
            class="link link-primary inline-flex items-center gap-1"
            data-return
            href={`${CATALOG}/${x.r.trainingId}`}
          >
            <span class="icon-[tabler--users] size-4 shrink-0" aria-hidden="true" />
            {t("training.link.catalogRecords")}
          </a>
        </div>
      </div>
    </Layout>,
  );
});

// Löschen von der Detailseite: Redirect statt HTMX-Fragment (anders als `/members/:id/training/:tid/delete`).
trainingRoutes.post("/training/:id/delete", del, async (c) => {
  const tid = c.req.param("id");
  const [r] = UUID.test(tid)
    ? await db
        .select({ id: trainingRecords.id })
        .from(trainingRecords)
        .where(eq(trainingRecords.id, tid))
    : [];
  if (!r) return c.notFound();
  await db.delete(trainingRecords).where(eq(trainingRecords.id, tid));
  setFlash(c, t("training.flash.deleted"), "success");
  return c.redirect(returnToOf(c) ?? LIST_URL);
});

trainingRoutes.post("/members/:id/training/:tid", write, (c) => save(c, c.req.param("tid")));

trainingRoutes.post("/members/:id/training/:tid/delete", del, async (c) => {
  const id = c.req.param("id");
  const tid = c.req.param("tid");
  if (!(await findRecord(id, tid))) return c.notFound();
  await db.delete(trainingRecords).where(eq(trainingRecords.id, tid));
  return c.html(await boxWithCount(c, id));
});

// ── Gesamtübersicht ─────────────────────────────────────────────────────────
const LIST_STATUSES = ["expired", "soon", "valid", "noExpiry"] as const;
const STATUS_TONE: Record<(typeof LIST_STATUSES)[number], string> = {
  expired: "btn-error",
  soon: "btn-warning",
  valid: "btn-success",
  noExpiry: "btn-neutral",
};

// Alte Links (/training?…) bleiben gültig.
trainingRoutes.get("/training", read, (c) => {
  const u = new URL(c.req.url);
  u.searchParams.set("view", "training");
  return c.redirect(`/members${u.search}`);
});

type ListRow = { r: Record_; firstName: string; lastName: string };
function TrainingRow({
  x,
  status,
  showMember,
  showTitle = true,
}: {
  x: ListRow;
  status: Map<string, TrainingStatus>;
  showMember: boolean;
  showTitle?: boolean;
}) {
  return (
    <tr
      class={`cursor-pointer hover ${status.get(x.r.id) === "replaced" ? "opacity-50" : ""}`}
      onclick={rowClick(`/training/${x.r.id}`, true)}
    >
      {showMember && (
        <td class="max-md:font-semibold">
          <a
            class="link link-hover"
            data-return
            onclick="event.stopPropagation()"
            href={`/members/${x.r.memberId}`}
          >
            {x.lastName}, {x.firstName}
          </a>
          {!showTitle && (
            <>
              {" "}
              <StatusBadge s={status.get(x.r.id)} />
            </>
          )}
        </td>
      )}
      {showTitle && (
        <td>
          <a
            class="link link-hover"
            data-return
            onclick="event.stopPropagation()"
            href={`${CATALOG}/${x.r.trainingId}`}
          >
            {x.r.title}
          </a>{" "}
          <StatusBadge s={status.get(x.r.id)} />
        </td>
      )}
      <td data-label={t("training.form.completedAt")} data-empty={!x.r.completedAt || undefined}>
        {x.r.completedAt ? (
          showTitle ? (
            formatDate(x.r.completedAt)
          ) : (
            <RowLink href={`/training/${x.r.id}`} ret>
              {formatDate(x.r.completedAt)}
            </RowLink>
          )
        ) : (
          "–"
        )}
      </td>
      <td data-label={t("training.form.expiresAt")} data-empty={!x.r.expiresAt || undefined}>
        {x.r.expiresAt ? formatDate(x.r.expiresAt) : "–"}
      </td>
      <td data-label={t("training.form.organizer")}>{x.r.organizer}</td>
    </tr>
  );
}

const headCols = [
  ["member", "training.col.member"],
  ["title", "training.form.title"],
  ["completedAt", "training.form.completedAt"],
  ["expiresAt", "training.form.expiresAt"],
  ["organizer", "training.form.organizer"],
] as const;

/** Leerzustand der Liste: ohne Filter der kurze Text, mit Filter ein Hinweis samt Zurücksetzen-Link (der Zeitraum blendet Einträge ohne Ablauf aus). */
function EmptyList({
  filtered,
  ranged,
  resetHref,
}: {
  filtered: boolean;
  ranged: boolean;
  resetHref: string;
}) {
  if (!filtered) return <p class="text-center opacity-50 py-8">{t("training.empty")}</p>;
  return (
    <div class="text-center opacity-50 py-8 flex flex-col items-center gap-2">
      <p>{t("training.emptyFiltered")}</p>
      {ranged && <p class="text-sm">{t("training.emptyFilteredRange")}</p>}
      <a class="link" href={resetHref}>
        {t("training.filterReset")}
      </a>
    </div>
  );
}

export async function renderTraining(c: Context<{ Variables: Variables }>) {
  const user = c.get("user")!;
  const q = c.req.query();
  const search = (q.q ?? "").trim().toLowerCase();
  const statusFilter = (c.req.queries("status") ?? []).filter(
    (s): s is (typeof LIST_STATUSES)[number] => (LIST_STATUSES as readonly string[]).includes(s),
  );
  const withFormer = q.former === "1";
  const { page, pageSize } = parsePagination(q);
  const now = today();
  // Zeitraum bezieht sich auf das Ablaufdatum; Standard „Gesamter Zeitraum“ (Einträge ohne Ablauf bleiben dann sichtbar).
  const range = parseRange(q, now, "future", { start: "", end: "" }, undefined, true);
  const rp = rangeParams(range);
  const ranged = !!(range.start || range.end);

  const all = await db
    .select({
      r: recordCols,
      firstName: persons.firstName,
      lastName: persons.lastName,
      exitDate: members.exitDate,
    })
    .from(trainingRecords)
    .innerJoin(trainings, eq(trainings.id, trainingRecords.trainingId))
    .innerJoin(members, eq(members.id, trainingRecords.memberId))
    .innerJoin(persons, eq(persons.id, members.personId))
    .orderBy(asc(persons.lastName), asc(persons.firstName));
  const status = trainingStatuses(
    all.map((x) => x.r),
    now,
  );
  const base = all
    .filter((x) => withFormer || !x.exitDate || x.exitDate > now)
    .filter(
      (x) =>
        !search ||
        `${x.firstName} ${x.lastName}`.toLowerCase().includes(search) ||
        x.r.title.toLowerCase().includes(search),
    )
    .filter(
      (x) =>
        !ranged ||
        (!!x.r.expiresAt &&
          (!range.start || x.r.expiresAt >= range.start) &&
          (!range.end || x.r.expiresAt <= range.end)),
    );
  const rows = base.filter(
    (x) =>
      statusFilter.length === 0 || (statusFilter as TrainingStatus[]).includes(status.get(x.r.id)!),
  );
  // Kacheln zählen innerhalb von Suche, Zeitraum und „Ehemalige“, aber unabhängig vom Statusfilter.
  const tileCount = (k: "expired" | "soon") => base.filter((x) => status.get(x.r.id) === k).length;
  const sort = parseTrainingSort(q.sort);
  const dir = parseDir(q.dir) ?? (sort ? defaultTrainingDir(sort) : "desc");
  const sorted = sortTrainings(
    rows,
    (x) => ({ ...recFields(x.r), member: `${x.lastName}, ${x.firstName}` }),
    sort,
    dir,
  );
  const group = q.group === "member" || q.group === "title" ? q.group : undefined;
  const grouped = !!group;
  const byTitle = group === "title";
  // Gruppiert wird nach Mitglied bzw. Ausbildung (Titel, ohne Groß-/Kleinschreibung) paginiert, damit keine Gruppe über Seiten zerreißt.
  const keyOf = (x: (typeof sorted)[number]) =>
    byTitle ? x.r.title.trim().toLowerCase() : x.r.memberId;
  const labelOf = (g: typeof sorted) =>
    byTitle ? g[0].r.title : `${g[0].lastName}, ${g[0].firstName}`;
  const groups = grouped
    ? [
        ...sorted
          .reduce(
            (m, x) => m.set(keyOf(x), [...(m.get(keyOf(x)) ?? []), x]),
            new Map<string, typeof sorted>(),
          )
          .values(),
      ].sort((a, b) => labelOf(a).localeCompare(labelOf(b), "de"))
    : [];
  const unit = grouped ? groups.length : sorted.length;
  const totalPages = Math.max(1, Math.ceil(unit / pageSize));
  const slice = <T,>(l: T[]) => l.slice((page - 1) * pageSize, page * pageSize);
  const items = grouped ? [] : slice(sorted);
  const pageGroups = grouped ? slice(groups) : [];
  const cur = {
    view: "training",
    group,
    q: q.q,
    status: statusFilter,
    former: withFormer ? "1" : "",
    ...rp,
    pageSize,
    sort,
    dir: sort ? dir : undefined,
  };
  const pageUrl = (p: number) => buildListUrl("/members", cur, { page: p });
  const filtered = !!search || statusFilter.length > 0 || ranged;
  // Zurücksetzen entfernt Suche, Status und Zeitraum; Ansicht, Gruppierung, Seitengröße und „Auch ehemalige“ bleiben.
  const resetHref = buildListUrl("/members", {
    view: "training",
    group,
    former: withFormer ? "1" : "",
    range: "all",
    pageSize,
  });

  return c.html(
    <Layout title={t("training.pageTitle")} user={user}>
      <PageHeader
        title={<TitleSwitch items={memberViews(user.permissions as Set<string>, "training")} />}
        actions={
          <>
            <div class="join">
              <HeaderAction
                icon="icon-[tabler--users]"
                label={t(
                  group === "member" ? "training.filter.groupedOff" : "training.filter.grouped",
                )}
                endIcon={group === "member" ? "icon-[tabler--x]" : undefined}
                attrs={group === "member" ? { "aria-current": "true" } : undefined}
                href={buildListUrl("/members", cur, {
                  group: group === "member" ? undefined : "member",
                  page: 1,
                })}
                class={`join-item ${group === "member" ? "btn-neutral" : "btn-outline"}`}
                hideLabel="@max-[1090px]:hidden"
              />
              <HeaderAction
                icon="icon-[tabler--certificate]"
                label={t(
                  byTitle ? "training.filter.groupedTitleOff" : "training.filter.groupedTitle",
                )}
                endIcon={byTitle ? "icon-[tabler--x]" : undefined}
                attrs={byTitle ? { "aria-current": "true" } : undefined}
                href={buildListUrl("/members", cur, {
                  group: byTitle ? undefined : "title",
                  page: 1,
                })}
                class={`join-item ${byTitle ? "btn-neutral" : "btn-outline"}`}
                hideLabel="@max-[1090px]:hidden"
              />
            </div>
            <HeaderAction
              icon="icon-[tabler--list-details]"
              label={t("training.catalog.title")}
              href="/training/catalog"
              class="btn-outline"
              hideLabel="@max-[1090px]:hidden"
            />
            {user.permissions.has("training:write") && (
              <HeaderAction
                variant="primary"
                icon="icon-[tabler--plus]"
                label={t("training.add")}
                href="/training/new"
                class="btn-primary"
              />
            )}
          </>
        }
      />
      <StatsBar
        storageKey="training_statsVisible"
        summary={
          <>
            <SummaryBadge tone="badge-error">
              {tileCount("expired")} {t("training.status.expired")}
            </SummaryBadge>
            <SummaryBadge tone="badge-warning">
              {tileCount("soon")} {t("training.status.soon")}
            </SummaryBadge>
          </>
        }
      >
        <StatGrid id="training-stats" cols={2}>
          {(["expired", "soon"] as const).map((k) => {
            const n = tileCount(k),
              sel = statusFilter.length === 1 && statusFilter[0] === k;
            return (
              <StatCard
                label={t(`training.status.${k}`)}
                value={n}
                tone={k === "expired" ? "text-error" : "text-warning"}
                selected={sel}
                // Wie in /members: nur klickbar, wenn die Kachel etwas zählt; die gewählte Kachel hebt den Filter auf.
                {...(sel || n > 0
                  ? {
                      href: buildListUrl("/members", cur, {
                        status: sel ? undefined : [k],
                        page: 1,
                      }),
                      link: "filter" as const,
                    }
                  : {})}
              />
            );
          })}
        </StatGrid>
      </StatsBar>
      <PageSearch
        name="q"
        action="/members"
        label={t("training.pageTitle")}
        value={q.q ?? ""}
        hidden={[
          ["view", "training"],
          ...(group ? [["group", group] as [string, string]] : []),
          ...statusFilter.map((v): [string, string] => ["status", v]),
          ...(withFormer ? [["former", "1"] as [string, string]] : []),
          ...Object.entries(rp).filter((e): e is [string, string] => !!e[1]),
        ]}
      />
      <FilterDialog
        navbar
        id="training-filter-dialog"
        labels={{
          ...navFilterLabels(),
          title: t("training.filter.title"),
          quick: t("training.filter.quick"),
        }}
        quick={[
          {
            label: t("training.filter.quick.action"),
            values: { status: ["expired", "soon"], range: ["all"] },
          },
        ]}
        hidden={[
          ["view", "training"],
          ...(group ? [["group", group] as [string, string]] : []),
          ...(q.q ? [["q", q.q] as [string, string]] : []),
        ]}
        sections={[
          {
            type: "chips",
            param: "status",
            title: t("training.filter.statusAll"),
            options: LIST_STATUSES.map((s) => ({
              value: s,
              label: t(`training.status.${s}`),
              tone: STATUS_TONE[s],
            })),
            selected: statusFilter,
          },
          {
            type: "custom",
            param: "range",
            title: t("training.filter.expiresIn"),
            selected: ranged ? ["1"] : [],
            node: (
              <QuickRangeFilter
                presets={rangePresets(now, "future", undefined, true)}
                range={range}
                base={parseRange({}, now, "future", { start: "", end: "" }, undefined, true)}
                dir="future"
                action="/members/training"
                bare
                href={(p) =>
                  buildListUrl(
                    "/members",
                    {
                      view: "training",
                      group,
                      q: q.q,
                      status: statusFilter,
                      former: withFormer ? "1" : "",
                    },
                    p,
                  )
                }
              />
            ),
          },
          {
            type: "toggle",
            param: "former",
            title: t("training.filter.former"),
            selected: withFormer ? ["1"] : [],
          },
        ]}
      />
      <div id="training-results" class="flex flex-1 flex-col">
        {grouped ? (
          <div class="flex flex-col gap-4">
            {unit === 0 && <EmptyList filtered={filtered} ranged={ranged} resetHref={resetHref} />}
            {pageGroups.length > 0 && (
              <div class="group-head">
                <table class="table table-fixed w-full">
                  <colgroup>
                    <col class="w-2/5" />
                    <col class="w-1/5" />
                    <col class="w-1/5" />
                    <col class="w-1/5" />
                  </colgroup>
                  <thead>
                    <tr>
                      {headCols
                        .filter(([col]) => col !== (byTitle ? "title" : "member"))
                        .map(([col, key]) => (
                          <th aria-sort={ariaSort(col, sort ?? "expiresAt", sort ? dir : "desc")}>
                            <a
                              href={buildListUrl("/members", cur, {
                                sort: col,
                                dir: nextTrainingDir(col, sort, dir),
                                page: 1,
                              })}
                              class="link link-hover"
                            >
                              {t(key)}{" "}
                              <SortIcon
                                col={col}
                                active={sort ?? "expiresAt"}
                                dir={sort ? dir : "desc"}
                              />
                            </a>
                          </th>
                        ))}
                    </tr>
                  </thead>
                </table>
              </div>
            )}
            {pageGroups.map((g) => {
              const counts = (["expired", "soon"] as const)
                .map((k) => [k, g.filter((x) => status.get(x.r.id) === k).length] as const)
                .filter(([, n]) => n > 0);
              const accent =
                counts[0]?.[0] === "expired"
                  ? "relative before:absolute before:inset-y-0 before:left-0 before:z-1 before:w-1 before:bg-error"
                  : "";
              return (
                <section
                  class={`group-card rounded-box border border-base-300 ${accent} bg-base-100 overflow-hidden`}
                >
                  <div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 bg-base-200/60">
                    {byTitle ? (
                      <>
                        <div class="avatar avatar-placeholder">
                          <div class="bg-primary text-primary-content w-9 rounded-full">
                            <span class="icon-[tabler--certificate] size-5" aria-hidden="true" />
                          </div>
                        </div>
                        <a
                          class="link link-hover font-bold"
                          data-return
                          href={`${CATALOG}/${g[0].r.trainingId}`}
                        >
                          {g[0].r.title}
                        </a>
                      </>
                    ) : (
                      <>
                        <div class="avatar avatar-placeholder">
                          <div class="bg-primary text-primary-content w-9 rounded-full text-sm font-semibold">
                            {g[0].firstName[0]}
                            {g[0].lastName[0]}
                          </div>
                        </div>
                        <a class="link link-hover" data-return href={`/members/${g[0].r.memberId}`}>
                          <span class="font-bold">{g[0].lastName}</span>, {g[0].firstName}
                        </a>
                      </>
                    )}
                    <span class="badge badge-sm badge-ghost">{g.length}</span>
                    <span class="ml-auto flex flex-wrap gap-1">
                      {counts.map(([k, n]) => (
                        <span
                          class={`badge badge-sm ${k === "expired" ? "badge-error" : "badge-warning"}`}
                        >
                          {n} {t(`training.status.${k}`)}
                        </span>
                      ))}
                    </span>
                  </div>
                  <div class="overflow-x-auto">
                    <table class="table table-cards table-fixed w-full">
                      <colgroup>
                        <col class="w-2/5" />
                        <col class="w-1/5" />
                        <col class="w-1/5" />
                        <col class="w-1/5" />
                      </colgroup>
                      <tbody>
                        {g.map((x) => (
                          <TrainingRow
                            x={x}
                            status={status}
                            showMember={byTitle}
                            showTitle={!byTitle}
                          />
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })}
          </div>
        ) : unit === 0 ? (
          <EmptyList filtered={filtered} ranged={ranged} resetHref={resetHref} />
        ) : (
          <div class="overflow-x-auto">
            <table class="table table-cards table-zebra w-full">
              <thead>
                <tr>
                  {headCols.map(([col, key]) => (
                    <th aria-sort={ariaSort(col, sort ?? "expiresAt", sort ? dir : "desc")}>
                      <a
                        href={buildListUrl("/members", cur, {
                          sort: col,
                          dir: nextTrainingDir(col, sort, dir),
                          page: 1,
                        })}
                        class="link link-hover"
                      >
                        {t(key)}{" "}
                        <SortIcon
                          col={col}
                          active={sort ?? "expiresAt"}
                          dir={sort ? dir : "desc"}
                        />
                      </a>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((x) => (
                  <TrainingRow x={x} status={status} showMember />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pager
          countLabel={t(
            `${byTitle ? "training.countGroupedTitle" : grouped ? "training.countGrouped" : "training.count"}.${unit === 1 ? "one" : "other"}`,
            { count: unit },
          )}
          page={page}
          totalPages={totalPages}
          pageUrl={pageUrl}
          pageSize={pageSize}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
        />
      </div>
    </Layout>,
  );
}
