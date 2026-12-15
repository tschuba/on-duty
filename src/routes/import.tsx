import { sortTrainings } from "../lib/training.js";
import { Hono } from "hono";
import { asc, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { FromMissingBadge } from "./members.js";
import { ensureTraining } from "./training.js";
import {
  inventoryItemNumbers,
  inventoryItems,
  inventoryItemSerials,
  inventoryItemTags,
  memberRoleAssignments,
  memberRoleTypes,
  memberRoles,
  members,
  persons,
  trainingRecords,
  trainings,
} from "../db/schema/index.js";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { t } from "../i18n/index.js";
import { formatDate } from "../lib/format.js";
import { Layout } from "../components/layout.js";
import { PageHeader } from "../components/page-header.js";
import { tagVocabulary, canonicalizeTags, TAG_SUGGESTIONS_ID } from "../lib/tags.js";
import { TagSuggestions } from "./inventory.js";
import { ChipInput } from "../components/chip-input.js";
import { MultiSelectFilter, type FilterOption } from "../components/multi-select-filter.js";
import { Section } from "../components/section.js";
import { HTTP_STATUS, ASSIGNMENT_NOTE_MAX_LENGTH } from "../lib/constants.js";
import {
  ASSUMED_NOTE,
  ACTIVE_ROLE_ID,
  ImportError,
  courseColumns,
  trainingKey,
  TRAINING_SPECIAL,
  MAX_UPLOAD_BYTES,
  checkUpload,
  memberKey,
  normalizeIban,
  parseInventory,
  parseMembers,
  planInventory,
  planMembers,
  readWorkbook,
  unmappedColumns,
  type ImportKind,
  type ImportTemplate,
  type InventoryPlan,
  type MemberPlan,
  type RoleOption,
  type RoleTypeOption,
} from "../lib/import.js";

export const importRoutes = new Hono<{ Variables: Variables }>();
const guard = requireAuth("import:run");

type Body = Record<string, string | string[] | File | undefined>;

const KIND_LABEL: Record<ImportKind, string> = {
  members: t("import.kind.members"),
  inventory: t("import.kind.inventory"),
};
const today = () => new Date().toISOString().slice(0, 10);

const PageTitle = ({ children, backHref }: { children: string; backHref?: string }) => (
  <PageHeader title={children} backHref={backHref} />
);

// Zwischenstand im Browser: nur Formularwerte (nie die Datei), Schlüssel = Datei-Fingerprint, 24 h gültig.
const DRAFT_SCRIPT = `
(() => {
  const form = document.getElementById("import-form"); if (!form) return;
  const key = "onduty-import:" + form.dataset.fp, TTL = 864e5;
  for (const k of Object.keys(localStorage)) if (k.startsWith("onduty-import:")) { try { if (Date.now() - JSON.parse(localStorage[k]).at > TTL) localStorage.removeItem(k); } catch { localStorage.removeItem(k); } }
  const SKIP = new Set(["data", "fp", "kind", "name", "intent", "_seen"]);
  let dirty = false, submitting = false;
  const collect = () => [...form.elements].filter((e) => e.name && !SKIP.has(e.name) && e.type !== "submit" && !e.closest("[data-chip]")).map((e) => [e.name, e.type === "checkbox" ? e.checked : e.value, e.type === "checkbox" ? e.value : null])
    .concat([...form.querySelectorAll("[data-chip-input]")].map((r) => ["chips:" + r.dataset.name, [...r.querySelectorAll("[data-chip]")].map((c) => c.dataset.chip), null]));
  const save = () => { dirty = true; localStorage[key] = JSON.stringify({ at: Date.now(), v: collect() }); };
  form.addEventListener("change", save);
  // Chips (ChipInput) feuern kein change: nach Enter/Komma/Entfernen nachziehen.
  for (const ev of ["click", "keydown"]) form.addEventListener(ev, (e) => { if (e.target.closest("[data-chip-input]")) setTimeout(save, 0); });
  form.addEventListener("submit", (e) => { dirty = false; submitting = true; if (e.submitter && e.submitter.value === "run") localStorage.removeItem(key); });
  addEventListener("beforeunload", (e) => { if (dirty && !submitting) { e.preventDefault(); e.returnValue = ""; } });
  const saved = localStorage[key]; if (!saved || (form.elements.restored && form.elements.restored.value)) return;
  const { at, v } = JSON.parse(saved);
  const box = document.getElementById("restore-box"); box.classList.remove("hidden");
  document.getElementById("restore-at").textContent = new Date(at).toLocaleString("de-DE");
  document.getElementById("restore-yes").onclick = () => {
    for (const [n, val, cv] of v) if (n.startsWith("chips:")) {
      const name = n.slice(6);
      form.querySelectorAll("[data-chip-input]").forEach((r) => { if (r.dataset.name === name) r.querySelectorAll("[data-chip] input").forEach((h) => h.remove()); });
      for (const c of val) { const h = document.createElement("input"); h.type = "hidden"; h.name = name; h.value = c; form.appendChild(h); }
    } else for (const el of form.elements[n] ? (form.elements[n].length ? [...form.elements[n]] : [form.elements[n]]) : []) {
      if (el.type === "checkbox") { if (cv === null || el.value === cv) el.checked = val; } else el.value = val;
    }
    form.elements.restored.value = "1"; dirty = false; form.requestSubmit(document.getElementById("refresh-btn"));
  };
  document.getElementById("restore-no").onclick = () => { localStorage.removeItem(key); box.classList.add("hidden"); };
  document.getElementById("discard").onclick = () => localStorage.removeItem(key);
})();`;
const FP_SCRIPT = `
document.getElementById("file").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) document.getElementById("fp").value = f.name + "-" + f.size + "-" + f.lastModified; });`;

const parseKind = (v: unknown): ImportKind | undefined =>
  v === "members" || v === "inventory" ? v : undefined;
const importHref = (kind?: ImportKind) => (kind ? `/import?kind=${kind}` : "/import");
const LIST_HREF: Record<ImportKind, string> = { members: "/members", inventory: "/inventory" };

function UploadPage({ user, error, kind: only }: { user: any; error?: string; kind?: ImportKind }) {
  return (
    <Layout title={t("common.nav.import")} user={user}>
      <div class="max-w-2xl mx-auto">
        <PageTitle backHref={only && LIST_HREF[only]}>
          {only ? t("import.title.kind", { kind: KIND_LABEL[only] }) : t("import.title")}
        </PageTitle>
        {error && <div class="alert alert-error mb-4">{error}</div>}
        <div class="alert alert-info mb-6">{t("import.backupHint")}</div>

        <Section title={t("import.upload.supported")} collapsible={false}>
          <p class="text-sm opacity-70">
            {only
              ? t("import.upload.helpKind", { kind: KIND_LABEL[only] })
              : t("import.upload.help")}
          </p>
          <div class={`grid gap-4 mb-2 ${only ? "" : "sm:grid-cols-2"}`}>
            {(
              [
                ["members", "membersDetect", "membersFields"],
                ["inventory", "inventoryDetect", "inventoryFields"],
              ] as const
            )
              .filter(([kind]) => !only || kind === only)
              .map(([kind, detect, fields]) => (
                <div class="card bg-base-200 shadow">
                  <div class="card-body gap-2 p-4">
                    <h3 class="font-bold">{t(`import.kind.${kind}`)}</h3>
                    <p class="text-sm opacity-70">{t(`import.upload.${detect}`)}</p>
                    <ul class="list-disc ml-5 text-sm">
                      {t(`import.upload.${fields}`)
                        .split(", ")
                        .map((f) => (
                          <li>{f}</li>
                        ))}
                    </ul>
                  </div>
                </div>
              ))}
          </div>
          <p class="text-sm opacity-60">{t("import.upload.unsupported")}</p>
        </Section>

        <form
          method="post"
          action="/import/preview"
          enctype="multipart/form-data"
          class="card bg-base-200 shadow"
        >
          <div class="card-body gap-3">
            <input
              id="file"
              type="file"
              name="file"
              accept=".xlsx"
              required
              class="file-input w-full"
            />
            <input id="fp" type="hidden" name="fp" value="" />
            {only && <input type="hidden" name="kind" value={only} />}
            <p class="text-sm opacity-60">{t("import.draftHint")}</p>
            <div class="flex justify-end">
              <button type="submit" class="btn btn-primary">
                {t("import.upload.submit")}
              </button>
            </div>
          </div>
        </form>
        <script dangerouslySetInnerHTML={{ __html: FP_SCRIPT }} />
      </div>
    </Layout>
  );
}

importRoutes.get("/", guard, (c) =>
  c.html(<UploadPage user={c.get("user")} kind={parseKind(c.req.query("kind"))} />),
);

async function loadContext() {
  const roles: RoleOption[] = (
    await db
      .select({
        id: memberRoles.id,
        title: memberRoles.title,
        grantsActiveStatus: memberRoles.grantsActiveStatus,
        typeId: memberRoleTypes.id,
        typeName: memberRoleTypes.name,
        typeSortOrder: memberRoleTypes.sortOrder,
        typeAllowsActive: memberRoleTypes.allowsActiveStatus,
      })
      .from(memberRoles)
      .innerJoin(memberRoleTypes, eq(memberRoles.typeId, memberRoleTypes.id))
  ).sort((x, y) => x.title.localeCompare(y.title, "de"));
  const roleTypes: RoleTypeOption[] = await db
    .select({
      id: memberRoleTypes.id,
      name: memberRoleTypes.name,
      sortOrder: memberRoleTypes.sortOrder,
      allowsActiveStatus: memberRoleTypes.allowsActiveStatus,
    })
    .from(memberRoleTypes)
    .orderBy(asc(memberRoleTypes.sortOrder));
  const people = await db
    .select({
      id: members.id,
      lastName: persons.lastName,
      firstName: persons.firstName,
      birthDate: persons.birthDate,
    })
    .from(persons)
    .innerJoin(members, eq(members.personId, persons.id))
    .where(isNotNull(persons.birthDate));
  const existingKeys = new Set(people.map(memberKey));
  const memberIds = new Map(people.map((p) => [memberKey(p), p.id]));
  const trainingKeys = new Set(
    (
      await db
        .select({
          memberId: trainingRecords.memberId,
          title: trainings.title,
          completedAt: trainingRecords.completedAt,
        })
        .from(trainingRecords)
        .innerJoin(trainings, eq(trainings.id, trainingRecords.trainingId))
    ).map((r) => trainingKey(r.memberId, r)),
  );
  const numbers = new Set(
    (await db.select({ n: inventoryItemNumbers.number }).from(inventoryItemNumbers)).map(
      (r) => r.n,
    ),
  );
  return { roles, roleTypes, existingKeys, numbers, training: { memberIds, keys: trainingKeys } };
}

async function readUpload(
  body: Body,
  only?: ImportKind,
): Promise<{
  buf: Buffer;
  name: string;
  kind: ImportKind;
  headers: string[];
  rows: ReturnType<typeof readWorkbook>["rows"];
}> {
  let buf: Buffer, name: string;
  if (body.file instanceof File && body.file.size > 0) {
    name = body.file.name;
    buf = Buffer.from(await body.file.arrayBuffer());
  } else if (typeof body.data === "string" && body.data) {
    name = String(body.name ?? "import.xlsx");
    buf = Buffer.from(body.data, "base64");
  } else throw new ImportError(t("import.error.noFile"));
  checkUpload(name, buf);
  const wb = readWorkbook(buf);
  if (only && wb.kind !== only) throw new ImportError(t(`import.error.wrongKind.${only}`));
  return { buf, name, ...wb };
}

// Durchsuchbare Einfachauswahl (Gruppen nach Funktionstyp); Wert steckt im Hidden-Feld `name`.
function RoleCombo({
  name,
  value,
  options,
  disabled,
  suggested,
  label: fwTitle,
}: {
  name: string;
  value: string;
  options: FilterOption[];
  disabled?: boolean;
  suggested?: boolean;
  label: string;
}) {
  return (
    <span title={suggested ? t("import.role.suggestedHint") : undefined}>
      <MultiSelectFilter
        single
        searchable
        param={name}
        options={options}
        selected={[value]}
        disabled={disabled}
        tone={value === "new" ? "warning" : suggested ? "info" : undefined}
        ariaLabel={`${fwTitle} – ${t("import.col.mapping")}`}
        allLabel=""
        countLabel={() => ""}
        applyLabel=""
        resetLabel=""
        searchPlaceholder={t("import.option.search")}
      />
    </span>
  );
}

/** Rollen nach Typ gruppiert (Typreihenfolge, darin alphabetisch); `extra` sind noch nicht angelegte Funktionen. */
function roleOptions(
  roles: RoleOption[],
  extra: { value: string; label: string; typeId: string }[],
  roleTypes: RoleTypeOption[],
  withNew: boolean,
): FilterOption[] {
  const typeName = new Map(roleTypes.map((x) => [x.id, x.name]));
  const order = new Map(roleTypes.map((x) => [x.id, x.sortOrder]));
  const all = [
    ...roles.map((r) => ({
      value: r.id,
      label: r.title,
      typeId: r.typeId,
      group: r.typeName,
      hint: undefined as string | undefined,
    })),
    ...extra.map((e) => ({
      ...e,
      group: typeName.get(e.typeId) ?? "",
      hint: t("import.option.pending"),
    })),
  ].sort(
    (a, b) =>
      (order.get(a.typeId) ?? 0) - (order.get(b.typeId) ?? 0) ||
      a.label.localeCompare(b.label, "de"),
  );
  return [
    ...(withNew ? [{ value: "new", label: t("import.option.new") }] : []),
    ...all.map(({ typeId: _t, ...o }) => o),
  ];
}

const Err = ({ children }: { children: string }) => (
  <span class="badge badge-error badge-sm">{children}</span>
);

function MemberPreview({
  plan,
  roles,
  roleTypes,
  confirmed,
}: {
  plan: MemberPlan;
  roles: RoleOption[];
  roleTypes: RoleTypeOption[];
  confirmed: boolean;
}) {
  const newCount = plan.titles.filter((d) => d.choice.kind === "new" && !d.ignored).length;
  const included = plan.rows.filter((r) => r.included);
  const assignmentRows = included.flatMap(({ m, assignments }) =>
    assignments.map((a) => ({ m, a })),
  );
  const warned = included.filter((r) => r.warnings.length).length;
  const problems = plan.blockers + warned;
  const hasNotes = plan.rows.some((r) => r.errors.length || r.warnings.length);
  const trainingRows = plan.rows
    .filter((r) => r.included || r.existingMemberId)
    .flatMap(({ m, trainings }) =>
      sortTrainings(trainings, (x) => ({ ...x, member: null, organizer: null })).map((x) => ({
        m,
        x,
      })),
    );
  const titleOptions = roleOptions(roles, [], roleTypes, true);
  const memberOptions = roleOptions(
    roles,
    plan.titles.flatMap((d, i) =>
      d.choice.kind === "new" && !d.ignored
        ? [{ value: `new:${i}`, label: d.title, typeId: d.typeId }]
        : [],
    ),
    roleTypes,
    false,
  );
  const anyExistingTraining = trainingRows.some(({ x }) => x.exists);
  return (
    <>
      <Section
        title={t("import.titles.heading")}
        badge={plan.titles.length}
        tone={newCount ? "warning" : undefined}
        open={newCount > 0}
      >
        {plan.titles.length === 0 ? (
          <p class="opacity-60">{t("import.titles.none")}</p>
        ) : (
          <table class="table w-full">
            <thead>
              <tr>
                <th>{t("import.col.fwportal")}</th>
                <th>{t("import.col.count")}</th>
                <th title={t("import.col.mapping.hint")}>{t("import.col.mapping")}</th>
                <th>{t("import.col.grantsActive")}</th>
                <th>{t("import.col.use")}</th>
              </tr>
            </thead>
            <tbody>
              {plan.titles.map((d, i) => {
                const isNew = d.choice.kind === "new";
                const existing =
                  d.choice.kind === "role"
                    ? roles.find((r) => r.id === (d.choice as { roleId: string }).roleId)
                    : undefined;
                const type = roleTypes.find((x) => x.id === d.typeId);
                return (
                  <>
                    {d.kind !== plan.titles[i - 1]?.kind && (
                      <tr>
                        <th colspan={5} class="bg-base-200 text-left">
                          {t(`import.titles.group.${d.kind}`)}
                        </th>
                      </tr>
                    )}
                    <tr>
                      <td>{d.title}</td>
                      <td>{d.count}</td>
                      <td class="space-y-1">
                        <RoleCombo
                          name={`map_${i}`}
                          value={isNew ? "new" : (d.choice as { roleId: string }).roleId}
                          options={titleOptions}
                          disabled={d.ignored}
                          label={d.title}
                        />
                        {isNew && !d.ignored && (
                          <select
                            name={`type_${i}`}
                            class="select select-sm w-56 block pointer-coarse:min-h-11"
                            aria-label={`${d.title} – ${t("import.col.roleType")}`}
                            title={t("import.col.roleType")}
                          >
                            {roleTypes.map((x) => (
                              <option value={x.id} selected={x.id === d.typeId}>
                                {x.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td>
                        {d.ignored ? (
                          "–"
                        ) : isNew ? (
                          <label
                            class="flex w-full items-center pointer-coarse:min-h-11"
                            title={
                              type?.allowsActiveStatus ? undefined : t("import.grantsActive.na")
                            }
                          >
                            <input
                              type="checkbox"
                              name={`grants_${i}`}
                              value="1"
                              class="checkbox checkbox-sm"
                              checked={d.grants}
                              disabled={!type?.allowsActiveStatus}
                            />
                          </label>
                        ) : (
                          <span title={t("import.col.grantsActive")}>
                            {existing?.grantsActiveStatus
                              ? t("import.grantsActive.yes")
                              : t("import.grantsActive.no")}
                          </span>
                        )}
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          name={`use_${i}`}
                          value="1"
                          class="toggle toggle-sm"
                          checked={!d.ignored}
                        />
                      </td>
                    </tr>
                  </>
                );
              })}
            </tbody>
          </table>
        )}
        {newCount > 0 && <p class="text-sm opacity-60 mt-1">{t("import.newRolesHint")}</p>}
      </Section>

      <Section
        title={t("import.members.title")}
        badge={t("import.members.badge", { total: plan.rows.length, included: included.length })}
        open={problems > 0}
      >
        {hasNotes && (
          <label class="label cursor-pointer justify-start gap-2 mb-2 pointer-coarse:min-h-11">
            <input type="checkbox" class="checkbox checkbox-sm" data-only-problems />
            <span>{t("import.members.onlyProblems", { count: problems })}</span>
          </label>
        )}
        <table class="table table-zebra w-full">
          <thead>
            <tr>
              <th>{t("import.col.name")}</th>
              <th>{t("import.col.birthDate")}</th>
              <th>{t("import.col.entryDate")}</th>
              <th>{t("import.col.address")}</th>
              <th>{t("import.col.contact")}</th>
              {hasNotes && <th>{t("import.col.notes")}</th>}
              <th>{t("import.col.use")}</th>
            </tr>
          </thead>
          <tbody>
            {plan.rows.map(({ m, included, duplicate, errors, warnings }) => (
              <tr
                data-problem={errors.length || warnings.length ? "1" : undefined}
                class={duplicate ? "opacity-50 italic" : undefined}
              >
                <td>
                  {m.lastName}, {m.firstName}
                </td>
                <td>
                  {m.birthDate ? (
                    formatDate(m.birthDate)
                  ) : (
                    <input type="date" name={`birth_${m.mid}`} class="input input-sm" />
                  )}
                </td>
                <td>
                  {m.entryDate ? (
                    formatDate(m.entryDate)
                  ) : (
                    <input type="date" name={`entry_${m.mid}`} class="input input-sm" />
                  )}
                </td>
                <td class="text-sm">
                  {[
                    [m.street, m.houseNumber].filter(Boolean).join(" "),
                    [m.zip, m.city].filter(Boolean).join(" "),
                  ]
                    .filter(Boolean)
                    .map((v) => (
                      <div>{v}</div>
                    ))}
                </td>
                <td class="text-sm">
                  {[m.phone, m.mobile, m.email].filter(Boolean).map((v) => (
                    <div>{v}</div>
                  ))}
                </td>
                {hasNotes && (
                  <td class="space-x-1">
                    {errors.map((e) => (
                      <Err>{e}</Err>
                    ))}
                    {warnings.map((w) => (
                      <span class="badge badge-warning badge-sm" title={w}>
                        {w}
                      </span>
                    ))}
                  </td>
                )}
                <td>
                  {duplicate ? (
                    <span class="badge badge-info badge-sm not-italic whitespace-nowrap">
                      {t("import.badge.existing")}
                    </span>
                  ) : (
                    <input
                      type="checkbox"
                      name="inc"
                      value={m.mid}
                      class="toggle toggle-sm"
                      checked={included}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        id="assignments"
        title={t("import.assignments.heading")}
        badge={assignmentRows.length}
        badge2={
          plan.assumedCount
            ? t("import.assignments.badge", { count: plan.assumedCount })
            : undefined
        }
        open={plan.assumedCount > 0 && !confirmed}
      >
        {plan.assumedCount > 0 && (
          <>
            <label class="flex items-center gap-2 cursor-pointer mb-3 font-semibold pointer-coarse:min-h-11">
              <input
                type="checkbox"
                name="assumed_ok"
                value="1"
                class="checkbox checkbox-sm"
                checked={confirmed}
              />
              <span>{t("import.assignments.confirm", { count: plan.assumedCount })}</span>
            </label>
            <div class="alert alert-warning mb-2">{t("import.assignments.assumedHint")}</div>
          </>
        )}
        {assignmentRows.length === 0 ? (
          <p class="opacity-60">{t("import.assignments.none")}</p>
        ) : (
          <table class="table table-zebra w-full">
            <thead>
              <tr>
                <th>{t("import.col.person")}</th>
                <th>{t("import.col.fwportal")}</th>
                <th>{t("import.col.role")}</th>
                <th>{t("import.col.note")}</th>
                <th>{t("import.col.from")}</th>
                <th>{t("import.col.use")}</th>
              </tr>
            </thead>
            <tbody>
              {assignmentRows.map(({ m, a }) => (
                <tr class={a.skipped ? "opacity-50" : undefined}>
                  <td>
                    {m.lastName}, {m.firstName}
                  </td>
                  <td>
                    {a.key === "a" ? (
                      <span
                        class="badge badge-info badge-sm"
                        title={t("import.badge.baseRoleHint")}
                      >
                        {t("import.badge.baseRole")}
                      </span>
                    ) : (
                      a.title
                    )}
                  </td>
                  <td>
                    <RoleCombo
                      name={`arole_${m.mid}_${a.key}`}
                      value={a.roleChoice.kind === "new" ? `new:${a.newIdx}` : a.roleChoice.roleId}
                      options={memberOptions}
                      disabled={a.skipped}
                      suggested={a.suggested}
                      label={a.key === "a" ? t("import.badge.baseRole") : a.title}
                    />
                  </td>
                  <td>
                    <input
                      name={`note_${m.mid}_${a.key}`}
                      value={a.note ?? ""}
                      maxlength={ASSIGNMENT_NOTE_MAX_LENGTH}
                      class="input input-sm"
                      disabled={a.skipped}
                    />
                  </td>
                  <td>
                    <input
                      type="date"
                      name={`from_${m.mid}_${a.key}`}
                      value={a.from ?? ""}
                      class="input input-sm"
                      disabled={a.skipped}
                    />
                    {!a.from && !a.skipped && a.grants && <FromMissingBadge />}
                    {a.assumed && (
                      <span class="badge badge-warning badge-sm ml-1">
                        {t("import.badge.assumed")}
                      </span>
                    )}
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      name={`ause_${m.mid}_${a.key}`}
                      value="1"
                      class="toggle toggle-sm"
                      checked={!a.skipped}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {plan.newTrainings + plan.existingTrainings > 0 && (
        <Section title={t("import.trainings.heading")} badge={plan.newTrainings} open>
          <table class="table table-zebra w-full">
            <thead>
              <tr>
                <th>{t("import.col.person")}</th>
                <th>{t("import.trainings.title")}</th>
                <th>{t("import.trainings.completedAt")}</th>
                <th>{t("import.trainings.expiresAt")}</th>
                {anyExistingTraining && <th></th>}
              </tr>
            </thead>
            <tbody>
              {trainingRows.map(({ m, x }) => (
                <tr class={x.exists ? "opacity-50 italic" : undefined}>
                  <td>
                    {m.lastName}, {m.firstName}
                  </td>
                  <td>{x.title}</td>
                  <td>{x.completedAt ? formatDate(x.completedAt) : ""}</td>
                  <td>{x.expiresAt ? formatDate(x.expiresAt) : ""}</td>
                  {anyExistingTraining && (
                    <td>
                      {x.exists && (
                        <span class="badge badge-info badge-sm not-italic whitespace-nowrap">
                          {t("import.badge.existing")}
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
    </>
  );
}

function TemplateSelect({
  name,
  value,
  check,
  blank,
  templates,
}: {
  name: string;
  value: string;
  check: boolean;
  blank: string;
  templates: ImportTemplate[];
}) {
  return (
    <select
      name={name}
      style="min-width:11rem"
      class={`select-sm pr-8 ${check ? "select-warning" : ""}`}
      title={t("import.templates.selectHelp")}
    >
      <option value="" selected={value === ""}>
        {blank}
      </option>
      {templates.map((tpl) => (
        <option value={tpl.id} selected={tpl.id === value}>
          {tpl.name}
        </option>
      ))}
    </select>
  );
}

function InventoryPreview({
  plan,
  templates,
}: {
  plan: InventoryPlan;
  templates: ImportTemplate[];
}) {
  const checkCount = plan.levels.filter((l) => l.checkTemplate).length;
  const existing = plan.positions.filter((p) => p.duplicateNumbers.length).length;
  return (
    <>
      {/* Lange Tags (z. B. Fahrzeug + Beladung) umbrechen statt aus der Zelle zu laufen. */}
      <style>{`[data-chip-input] .badge{height:auto;max-width:100%;white-space:normal;overflow-wrap:anywhere;text-align:left;padding-block:.125rem}`}</style>
      <Section
        title={t("import.templates.heading")}
        badge={plan.levels.length}
        tone={checkCount ? "warning" : undefined}
        open={checkCount > 0}
      >
        <table class="table table-zebra w-full">
          <thead>
            <tr>
              <th title={t("import.col.itemTypeHelp")}>{t("import.col.itemType")}</th>
              <th>{t("import.col.template")}</th>
            </tr>
          </thead>
          <tbody>
            {plan.levels.map((l, i) => (
              <tr>
                <td>{l.level || "–"}</td>
                <td>
                  <TemplateSelect
                    name={`tpl_${i}`}
                    value={l.checkTemplate ? "" : (l.template?.id ?? "")}
                    check={l.checkTemplate}
                    blank={t("import.templates.choose")}
                    templates={templates}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <Section
        title={t("import.positions.title")}
        badge={plan.rowCount}
        tone={existing ? "warning" : undefined}
        open={existing > 0}
      >
        {existing > 0 && (
          <label class="label cursor-pointer justify-start gap-2 mb-2 pointer-coarse:min-h-11">
            <input type="checkbox" class="checkbox checkbox-sm" data-only-problems />
            <span>{t("import.positions.onlyExisting", { count: existing })}</span>
          </label>
        )}
        <p class="text-sm opacity-70 mb-2">{t("import.positions.bundleHint")}</p>
        <TagSuggestions />
        <div class="overflow-x-auto">
          <table class="table table-zebra w-full">
            <thead>
              <tr>
                <th>{t("import.col.designation")}</th>
                <th>{t("import.col.itemType")}</th>
                <th>{t("import.col.template")}</th>
                <th>{t("import.col.count")}</th>
                <th>{t("import.col.itemNumber")}</th>
                <th>{t("import.col.tags")}</th>
                {existing > 0 && <th>{t("import.col.notes")}</th>}
              </tr>
            </thead>
            <tbody>
              {plan.positions.map((p) => {
                const nums = [...p.numbers].sort((a, b) =>
                  a.localeCompare(b, "de", { numeric: true }),
                );
                return (
                  <tr
                    data-problem={p.duplicateNumbers.length ? "1" : undefined}
                    class={p.duplicateNumbers.length ? "opacity-50 italic" : undefined}
                  >
                    <td class="min-w-40">{p.name}</td>
                    <td class="max-w-40 text-sm break-words" title={p.typePath}>
                      {p.typePath || "–"}
                    </td>
                    <td class="whitespace-nowrap">
                      <TemplateSelect
                        name={`ptpl_${p.gid}`}
                        value={p.override?.id ?? (p.checkTemplate ? "" : (p.template?.id ?? ""))}
                        check={p.checkTemplate}
                        blank={
                          p.checkTemplate
                            ? t("import.templates.choose")
                            : t("import.templates.typeDefault")
                        }
                        templates={templates}
                      />
                      {p.checkTemplate && (
                        <span
                          class="badge badge-warning badge-sm ml-1"
                          title={t("import.templates.otherHint")}
                        >
                          {t("import.badge.checkTemplate")}
                        </span>
                      )}
                    </td>
                    <td class="whitespace-nowrap">
                      {!(p.canBundle && p.items[0].id === p.gid) && p.quantity}
                      {p.canBundle && p.items[0].id === p.gid && (
                        <div class="join align-middle" title={t("import.positions.noBundleHelp")}>
                          <input
                            type="radio"
                            class="join-item btn btn-xs"
                            name={`nob_${p.gid}`}
                            value=""
                            checked={p.bundled}
                            aria-label={t("import.positions.optBundled", { count: p.groupSize })}
                          />
                          <input
                            type="radio"
                            class="join-item btn btn-xs"
                            name={`nob_${p.gid}`}
                            value="1"
                            checked={!p.bundled}
                            aria-label={t("import.positions.optSingle", { count: p.groupSize })}
                          />
                        </div>
                      )}
                    </td>
                    <td class="text-sm min-w-32">
                      <div class="flex flex-wrap gap-1">
                        {nums.slice(0, 5).map((n) => (
                          <span class="badge badge-outline badge-sm whitespace-nowrap">{n}</span>
                        ))}
                        {nums.slice(5).map((n) => (
                          <span
                            class="badge badge-outline badge-sm whitespace-nowrap hidden"
                            data-more
                          >
                            {n}
                          </span>
                        ))}
                        {nums.length > 5 && (
                          <button
                            type="button"
                            class="badge badge-outline badge-sm cursor-pointer hover:bg-base-300"
                            title={t("import.positions.showAll")}
                            onclick="this.parentElement.querySelectorAll('[data-more]').forEach(e=>e.classList.remove('hidden'));this.remove()"
                          >
                            +{nums.length - 5}
                          </button>
                        )}
                      </div>
                    </td>
                    <td class="min-w-80">
                      <ChipInput
                        name={`tags_${p.items[0].id}`}
                        label=""
                        values={p.tags}
                        splitOnComma
                        caseSensitive={false}
                        suggestionsFrom={`#${TAG_SUGGESTIONS_ID}`}
                      />
                    </td>
                    {existing > 0 && (
                      <td>
                        {p.duplicateNumbers.length > 0 && (
                          <span
                            class="badge badge-info badge-sm not-italic whitespace-nowrap"
                            title={p.duplicateNumbers.join(", ")}
                          >
                            {t("import.badge.existing")}
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}

// Eine Handler-Funktion für Vorschau (neu rendern) und Import (intent=run).
async function handle(c: any, run: boolean) {
  const user = c.get("user");
  const body = (await c.req.parseBody({ all: true })) as Body;
  const only = parseKind(body.kind);
  try {
    const up = await readUpload(body, only);
    const ctx = await loadContext();
    const canTraining = user.permissions.has("training:write");
    const courses =
      up.kind === "members" && canTraining ? courseColumns(up.headers, up.rows) : null;
    const handled = new Set([...(courses ?? []), ...(canTraining ? TRAINING_SPECIAL : [])]);
    const unmapped = unmappedColumns(up.kind, up.headers, up.rows).filter(
      (u) => !handled.has(u.column),
    );
    const fp = String(body.fp ?? "");
    const dataB64 = up.buf.toString("base64");
    const hidden = (
      <>
        <input type="hidden" name="data" value={dataB64} />
        <input type="hidden" name="name" value={up.name} />
        <input type="hidden" name="fp" value={fp} />
        <input type="hidden" name="_seen" value="1" />
        {only && <input type="hidden" name="kind" value={only} />}
        <input type="hidden" name="restored" value={String(body.restored ?? "")} />
      </>
    );

    if (up.kind === "members") {
      const plan = planMembers(
        parseMembers(up.rows, courses, today()),
        ctx.roles,
        ctx.roleTypes,
        ctx.existingKeys,
        body,
        today(),
        courses ? ctx.training : null,
      );
      const needsActive = plan.rows.some((r) => r.included && r.m.active && !r.m.deathDate);
      const activeMissing = needsActive && !ctx.roles.some((r) => r.id === ACTIVE_ROLE_ID);
      const canRun =
        plan.blockers === 0 &&
        !activeMissing &&
        (plan.assumedCount === 0 || body.assumed_ok === "1") &&
        plan.rows.some((r) => r.included || (courses && r.trainings.some((x) => !x.exists)));
      if (run) {
        if (!canRun)
          throw new ImportError(
            activeMissing
              ? t("import.error.activeRoleMissing")
              : t("import.error.previewIncomplete"),
          );
        const report = await runMembers(plan, ctx.roles, user);
        return c.html(
          <ReportPage kind="members" only={only} report={report} unmapped={unmapped} user={user} />,
        );
      }
      return c.html(
        <PreviewShell
          user={user}
          kind="members"
          only={only}
          fp={fp}
          hidden={hidden}
          canRun={canRun}
          unmapped={unmapped}
          summary={[
            { label: t("import.summary.read"), value: plan.rows.length },
            {
              label: t("import.summary.toImport"),
              value: plan.rows.filter((r) => r.included).length,
            },
            {
              label: t("import.summary.existing"),
              value: plan.rows.filter((r) => r.duplicate).length,
            },
            { label: t("import.summary.errors"), value: plan.blockers, tone: "error" },
            { label: t("import.summary.assumed"), value: plan.assumedCount, tone: "warning" },
            ...(courses
              ? [
                  { label: t("import.summary.trainings"), value: plan.newTrainings },
                  { label: t("import.summary.trainingsExisting"), value: plan.existingTrainings },
                ]
              : []),
          ]}
          notices={[
            !canTraining && up.kind === "members" && t("import.notice.noTraining"),
            activeMissing && t("import.notice.activeRoleMissing"),
            plan.blockers > 0 && t("import.notice.incompleteRows", { count: plan.blockers }),
            plan.assumedCount > 0 &&
              body.assumed_ok !== "1" && {
                text: t("import.notice.confirmAssumed"),
                href: "#assignments",
              },
          ]}
        >
          <MemberPreview
            plan={plan}
            roles={ctx.roles}
            roleTypes={ctx.roleTypes}
            confirmed={body.assumed_ok === "1"}
          />
        </PreviewShell>,
      );
    }

    const templates = (await db.query.inventoryTemplates.findMany()) as ImportTemplate[];
    templates.sort((a, b) => a.name.localeCompare(b.name, "de"));
    const plan = planInventory(parseInventory(up.rows), ctx.numbers, body, templates);
    const canRun = plan.positions.some((p) => p.duplicateNumbers.length === 0);
    if (run) {
      if (!canRun) throw new ImportError(t("import.error.nothingNew"));
      const report = await runInventory(plan);
      return c.html(
        <ReportPage kind="inventory" only={only} report={report} unmapped={unmapped} user={user} />,
      );
    }
    return c.html(
      <PreviewShell
        user={user}
        kind="inventory"
        only={only}
        fp={fp}
        hidden={hidden}
        canRun={canRun}
        unmapped={unmapped}
        notices={[]}
        summary={[
          { label: t("import.summary.read"), value: plan.rowCount },
          { label: t("import.summary.positions"), value: plan.positions.length },
          { label: t("import.summary.bundled"), value: plan.bundledRows },
          {
            label: t("import.summary.existing"),
            value: plan.positions.filter((p) => p.duplicateNumbers.length).length,
          },
        ]}
      >
        <InventoryPreview plan={plan} templates={templates} />
      </PreviewShell>,
    );
  } catch (e) {
    if (e instanceof ImportError)
      return c.html(
        <UploadPage user={user} error={e.message} kind={only} />,
        HTTP_STATUS.BAD_REQUEST,
      );
    throw e;
  }
}

importRoutes.post("/preview", guard, (c) => handle(c, false));
importRoutes.post("/run", guard, (c) => handle(c, true));

const FILTER_SCRIPT = `
document.querySelectorAll("[data-only-problems]").forEach((cb) => cb.addEventListener("change", () => {
  const rows = cb.closest(".collapse-content").querySelectorAll("tbody tr");
  rows.forEach((tr) => { tr.hidden = cb.checked && !tr.dataset.problem; });
}));`;

// Zuordnung geändert → Vorschau neu berechnen lassen (Funktionszuweisungen hängen davon ab).
// Scrollposition und offene Abschnitte bleiben über das Neuladen erhalten.
const AUTOREFRESH_SCRIPT = `
(() => {
  const form = document.getElementById("import-form"); if (!form) return;
  const SK = "onduty-import-view", secs = [...document.querySelectorAll("details.collapse")];
  try {
    const v = JSON.parse(sessionStorage.getItem(SK) || "null"); sessionStorage.removeItem(SK);
    if (v) { secs.forEach((d, i) => { d.open = v.open.includes(i); }); scrollTo(0, v.y); }
  } catch {}
  form.addEventListener("change", (e) => {
    if (!/^((map|type|grants|use|arole|ause|nob|cat|pcat)_|assumed_ok$)/.test(e.target.name || "")) return;
    sessionStorage.setItem(SK, JSON.stringify({ y: scrollY, open: secs.flatMap((d, i) => (d.open ? [i] : [])) }));
    form.requestSubmit(document.getElementById("refresh-btn"));
  });
})();`;

// Hinweis-Links öffnen den Ziel-Abschnitt, bevor sie dorthin springen.
const OPENLINK_SCRIPT = `
document.querySelectorAll("a[data-open]").forEach((a) => a.addEventListener("click", () => {
  const d = document.querySelector(a.getAttribute("href")); if (d) d.open = true;
}));`;

type Summary = { label: string; value: number; tone?: "error" | "warning" }[];

function PreviewShell(props: {
  user: any;
  kind: ImportKind;
  only?: ImportKind;
  fp: string;
  hidden: unknown;
  canRun: boolean;
  unmapped: { column: string; count: number }[];
  notices: (string | { text: string; href: string } | false)[];
  summary: Summary;
  children: unknown;
}) {
  const notices = props.notices.filter((n): n is string | { text: string; href: string } => !!n);
  return (
    <Layout title={t("common.nav.import")} user={props.user}>
      <div class="max-w-6xl mx-auto">
        <PageTitle backHref={props.only && LIST_HREF[props.only]}>
          {t("import.preview.title", { kind: KIND_LABEL[props.kind] })}
        </PageTitle>
        <div id="restore-box" class="alert alert-info mb-4 hidden">
          <span>
            {t("import.restore.prompt")} <span id="restore-at"></span>
          </span>
          <div>
            <button type="button" id="restore-yes" class="btn btn-sm btn-primary mr-2">
              {t("import.restore.yes")}
            </button>
            <button type="button" id="restore-no" class="btn btn-sm">
              {t("common.no")}
            </button>
          </div>
        </div>
        <form id="import-form" method="post" action="/import/run" data-fp={props.fp}>
          {props.hidden as never}
          <div class="filter-bar border-b border-base-300 py-3 mb-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex flex-wrap items-center gap-x-4 gap-y-1">
                {props.summary.map((x) => (
                  <span
                    class={`text-sm ${x.value > 0 && x.tone ? (x.tone === "error" ? "text-error font-semibold" : "text-warning font-semibold") : ""}`}
                  >
                    <span class="font-bold">{x.value}</span> {x.label}
                  </span>
                ))}
              </div>
              <div class="flex items-center gap-2">
                <a id="discard" href={importHref(props.only)} class="btn btn-sm">
                  {t("import.preview.discard")}
                </a>
                <button
                  id="refresh-btn"
                  type="submit"
                  formaction="/import/preview"
                  class="btn btn-sm"
                >
                  {t("import.preview.refresh")}
                </button>
                <button
                  type="submit"
                  name="intent"
                  value="run"
                  class="btn btn-sm btn-primary"
                  disabled={!props.canRun}
                >
                  {t("import.preview.run")}
                </button>
              </div>
            </div>
            {notices.length > 0 && (
              <p class="text-sm text-warning mt-2">
                {notices.map((n, i) => (
                  <>
                    {i > 0 && " · "}
                    {typeof n === "string" ? (
                      n
                    ) : (
                      <a href={n.href} data-open class="link">
                        {n.text}
                      </a>
                    )}
                  </>
                ))}
              </p>
            )}
            <p class="text-xs opacity-60 mt-1">
              {t("import.preview.dryRun")} {t("import.draftHint")}
            </p>
          </div>
          {props.children as never}
          {props.unmapped.length > 0 && (
            <Section title={t("import.unmapped.title")} badge={props.unmapped.length}>
              <ul class="list-disc ml-6">
                {props.unmapped.map((u) => (
                  <li>{t("import.report.unmappedLine", { column: u.column, count: u.count })}</li>
                ))}
              </ul>
              <p class="text-sm opacity-60 mt-2">{t("import.unmapped.hint")}</p>
            </Section>
          )}
        </form>
        <script
          dangerouslySetInnerHTML={{
            __html: DRAFT_SCRIPT + FILTER_SCRIPT + AUTOREFRESH_SCRIPT + OPENLINK_SCRIPT,
          }}
        />
      </div>
    </Layout>
  );
}

type Report = {
  created: number;
  skipped: number;
  lines: string[];
  links: { id: string; label: string }[];
  newRoles: string[];
};

function ReportPage({
  kind,
  only,
  report,
  unmapped,
  user,
}: {
  kind: ImportKind;
  only?: ImportKind;
  report: Report;
  unmapped: { column: string; count: number }[];
  user: any;
}) {
  return (
    <Layout title={t("common.nav.import")} user={user}>
      <div class="max-w-3xl mx-auto">
        <PageTitle backHref={only && LIST_HREF[only]}>
          {t("import.report.title", { kind: KIND_LABEL[kind] })}
        </PageTitle>
        <div class="alert alert-success mb-4">
          {t("import.report.summary", { created: report.created, skipped: report.skipped })}
        </div>
        {report.lines.map((l) => (
          <p>{l}</p>
        ))}
        {report.newRoles.length > 0 && (
          <>
            <h2 class="text-lg font-bold mt-4">{t("import.report.newRoles")}</h2>
            <ul class="list-disc ml-6">
              {report.newRoles.map((r) => (
                <li>{r}</li>
              ))}
            </ul>
          </>
        )}
        {report.links.length > 0 && (
          <>
            <h2 class="text-lg font-bold mt-4">{t("import.report.assumed")}</h2>
            <ul class="list-disc ml-6">
              {report.links.map((l) => (
                <li>
                  <a class="link" data-return href={`/members/${l.id}`}>
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
        {unmapped.length > 0 && (
          <>
            <h2 class="text-lg font-bold mt-4">{t("import.report.unmapped")}</h2>
            <ul class="list-disc ml-6">
              {unmapped.map((u) => (
                <li>{t("import.report.unmappedLine", { column: u.column, count: u.count })}</li>
              ))}
            </ul>
          </>
        )}
        <script
          dangerouslySetInnerHTML={{
            __html: `for (const k of Object.keys(localStorage)) if (k.startsWith("onduty-import:")) localStorage.removeItem(k);`,
          }}
        />
        <a href={importHref(only)} class="btn mt-6">
          {t("import.report.another")}
        </a>
      </div>
    </Layout>
  );
}

async function insertTrainings(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  memberId: string,
  list: { title: string; completedAt: string | null; expiresAt: string | null; exists: boolean }[],
) {
  const todo = [];
  for (const { title, completedAt, expiresAt, exists } of list) {
    if (!exists)
      todo.push({
        memberId,
        trainingId: await ensureTraining(tx, title.slice(0, 200)),
        completedAt,
        expiresAt,
      });
  }
  if (todo.length) await tx.insert(trainingRecords).values(todo);
}

async function runMembers(plan: MemberPlan, roles: RoleOption[], _user: unknown): Promise<Report> {
  const rows = plan.rows.filter((r) => r.included);
  const knownTrainings = plan.rows.filter(
    (r) => !r.included && r.existingMemberId && r.trainings.some((x) => !x.exists),
  );
  let current = "";
  try {
    return await db.transaction(async (tx) => {
      // Neue Rollen einmal pro Titel anlegen, nur wenn eine importierte Zeile sie braucht.
      const roleIdByTitle = new Map<string, string>();
      const newRoles: string[] = [];
      const links: Report["links"] = [];
      for (const { assignments } of rows) {
        for (const a of assignments) {
          if (a.skipped || a.roleChoice.kind !== "new" || roleIdByTitle.has(a.title)) continue;
          const typeId = a.typeId;
          const [{ max }] = await tx
            .select({ max: sql<number>`coalesce(max(${memberRoles.sortOrder}), 0)` })
            .from(memberRoles)
            .where(eq(memberRoles.typeId, typeId));
          const [r] = await tx
            .insert(memberRoles)
            .values({
              title: a.title,
              grantsActiveStatus: a.grants,
              typeId,
              sortOrder: Number(max) + 1,
            })
            .returning({ id: memberRoles.id });
          roleIdByTitle.set(a.title, r.id);
          newRoles.push(`${a.title}${a.grants ? t("import.report.grantsActiveSuffix") : ""}`);
        }
      }
      for (const { m, assignments, trainings } of rows) {
        current = `${m.lastName}, ${m.firstName}`;
        const iban = m.iban ? normalizeIban(m.iban) : null;
        const [person] = await tx
          .insert(persons)
          .values({
            lastName: m.lastName!,
            firstName: m.firstName!,
            street: m.street,
            houseNumber: m.houseNumber,
            zip: m.zip,
            city: m.city,
            gender: m.gender,
            birthDate: m.birthDate,
            phone: m.phone,
            mobile: m.mobile,
            email: m.email,
          })
          .returning({ id: persons.id });
        const [member] = await tx
          .insert(members)
          .values({
            personId: person.id,
            entryDate: m.entryDate!,
            firstEntryDate: m.firstEntryDate,
            deathDate: m.deathDate,
            iban,
            bic: m.bic,
          })
          .returning({ id: members.id });
        let assumed = false;
        for (const a of assignments.filter((x) => !x.skipped)) {
          const roleId =
            a.roleChoice.kind === "role" ? a.roleChoice.roleId : roleIdByTitle.get(a.title)!;
          if (a.assumed) assumed = true;
          await tx.insert(memberRoleAssignments).values({
            memberId: member.id,
            memberRoleId: roleId,
            from: a.from,
            note: a.assumed
              ? [a.note, ASSUMED_NOTE]
                  .filter(Boolean)
                  .join("; ")
                  .slice(0, ASSIGNMENT_NOTE_MAX_LENGTH)
              : a.note,
          });
        }
        if (assumed) links.push({ id: member.id, label: current });
        await insertTrainings(tx, member.id, trainings);
      }
      for (const { m, existingMemberId, trainings } of knownTrainings) {
        current = `${m.lastName}, ${m.firstName}`;
        await insertTrainings(tx, existingMemberId!, trainings);
      }
      void roles;
      const skipped = plan.rows.length - rows.length;
      return {
        created: rows.length,
        skipped,
        lines: [
          t("import.report.rowsRead", { count: plan.rows.length }),
          ...(plan.newTrainings
            ? [t("import.report.trainings", { count: plan.newTrainings })]
            : []),
        ],
        links,
        newRoles,
      };
    });
  } catch (e) {
    throw new ImportError(
      t("import.error.rolledBack", { item: current, message: (e as Error).message }),
    );
  }
}

async function runInventory(plan: InventoryPlan): Promise<Report> {
  const todo = plan.positions.filter((p) => p.duplicateNumbers.length === 0);
  let current = "";
  try {
    const existingTags = await tagVocabulary();
    return await db.transaction(async (tx) => {
      for (const p of todo) {
        current = p.numbers[0] ?? p.name;
        p.tags = canonicalizeTags(p.tags, existingTags);
        const [item] = await tx
          .insert(inventoryItems)
          .values({
            name: p.name,
            enabledFields: p.template?.enabledFields ?? [],
            commissionedAt: p.commissionedAt,
            purchasePrice: p.price,
            retiredAt: p.retiredAt,
            quantity: p.quantity,
            retiredQuantity: p.retiredAt ? p.quantity : 0,
          })
          .returning({ id: inventoryItems.id });
        if (p.numbers.length)
          await tx
            .insert(inventoryItemNumbers)
            .values(p.numbers.map((number) => ({ inventoryItemId: item.id, number })));
        if (p.tags.length)
          await tx
            .insert(inventoryItemTags)
            .values(p.tags.map((tag) => ({ inventoryItemId: item.id, tag })));
        if (p.serials.length)
          await tx
            .insert(inventoryItemSerials)
            .values(p.serials.map((serial) => ({ inventoryItemId: item.id, serial })));
      }
      const rows = todo.reduce((n, p) => n + p.quantity, 0);
      return {
        created: todo.length,
        skipped: plan.positions.length - todo.length,
        links: [],
        newRoles: [],
        lines: [
          t("import.report.rowsToPositions", { rows, positions: todo.length }),
          ...plan.levels.map((l) => `${l.level || "–"} → ${l.template?.name ?? "–"}`),
        ],
      };
    });
  } catch (e) {
    throw new ImportError(
      t("import.error.rolledBack", { item: current, message: (e as Error).message }),
    );
  }
}

void MAX_UPLOAD_BYTES;
