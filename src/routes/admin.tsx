import { RowAction } from "../components/row-action.js";
import { EmailField, Field, FieldGroup, ViewField, ViewGrid } from "../components/field.js";
import { Hono, type Context } from "hono";
import { eq, and, or, count, asc, desc, inArray, ilike, isNull, sql } from "drizzle-orm";
import { db } from "../db/index.js";
import {
  users,
  persons,
  members,
  sessions,
  accounts,
  appRoles,
  appRolePermissions,
  appRoleMemberScopes,
  userAppRoles,
} from "../db/schema/index.js";
import { Icon } from "../components/icon.js";
import { PageSearch } from "../components/page-search.js";
import { FilterDialog, navFilterLabels } from "../components/filter-dialog.js";
import { parseMulti } from "../lib/list-query.js";
import { EntityPicker, PickerOptions } from "../components/entity-picker.js";
import {
  PermissionBadges,
  PermissionMatrix,
  PERMISSION_LABELS,
  RESOURCE_LABELS,
} from "../components/permission-badges.js";
import { RolePopover } from "../components/role-popover.js";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { ClickToEditHint, Layout } from "../components/layout.js";
import { TitleSwitch, type TitleSwitchItem } from "../components/title-switch.js";
import { DetailActions, FormActions, HeaderAction, PageHeader } from "../components/page-header.js";
import { ENV_META } from "../env.js";
import { t } from "../i18n/index.js";
import { MEMBER_STATUSES, parseStatuses } from "../lib/member-scope.js";
import { STATUS_BADGE_CLASS, STATUS_LABELS, StatusBadge } from "../components/status-badge.js";
import type { MemberStatus } from "../lib/status.js";
import { PERMISSIONS, PERMISSION_AREAS, type Permission } from "../lib/roles.js";
import { formatDate } from "../lib/format.js";
import { setFlash } from "../lib/flash.js";
import { LOCAL_ADMIN_EMAIL, HTTP_STATUS } from "../lib/constants.js";
import { isPendingUser } from "../lib/registration.js";
import {
  SETTINGS,
  checkRole,
  clearDefaultRoleIfDeleted,
  getSettings,
  parseSettingsForm,
  setSetting,
} from "../lib/settings.js";

export const adminRoutes = new Hono<{ Variables: Variables }>();
const guard = requireAuth("system:admin");

// Lowercase search haystack: permission keys plus their German resource/permission labels.
export function permissionSearchText(perms: readonly Permission[]): string {
  return perms
    .map((p) => `${p} ${PERMISSION_LABELS[p] ?? ""} ${RESOURCE_LABELS[p.split(":")[0]] ?? ""}`)
    .join(" ")
    .toLowerCase();
}

// system:admin is reserved for the built-in protected `admin` role — never offered
// as a checkbox when composing a custom role in the "Berechtigungen" UI.
const ASSIGNABLE_PERMISSIONS = PERMISSIONS.filter((p) => p !== "system:admin");

export function ModalScaffold() {
  return (
    <dialog id="admin-modal" class="modal">
      <div class="modal-box max-w-2xl" id="modal-content" />
      <form method="dialog" class="modal-backdrop">
        <button>{t("common.close")}</button>
      </form>
    </dialog>
  );
}

function UserRoleBadges({ roles }: { roles: string[] }) {
  if (roles.length === 0) return <span class="text-base-content/40 text-sm">—</span>;
  if (roles.length === 1) {
    return <span class="badge badge-outline badge-sm whitespace-nowrap">{roles[0]}</span>;
  }
  return <RolePopover roles={roles} label={t("admin.users.roleCount", { count: roles.length })} />;
}

// Benutzer ⇄ Berechtigungen als Ansichten-Umschalter (wie Spenden ⇄ Spender).
const adminViews = (users: boolean): TitleSwitchItem[] => [
  {
    active: users,
    href: "/admin/users",
    label: t("admin.tabs.users"),
    icon: "icon-[tabler--users]",
  },
  {
    active: !users,
    href: "/admin/permissions",
    label: t("admin.tabs.permissions"),
    icon: "icon-[tabler--shield-lock]",
  },
];

// ── /admin → /admin/users ─────────────────────────────────────────────────────
adminRoutes.get("/", guard, (c) => c.redirect("/admin/users"));

// ── /admin/users ──────────────────────────────────────────────────────────────
adminRoutes.get("/users", guard, async (c) => {
  const user = c.get("user");
  const [allUsers, roleAssignments] = await Promise.all([
    db.select().from(users).orderBy(asc(users.name)),
    db
      .select({ userId: userAppRoles.userId, roleName: appRoles.name })
      .from(userAppRoles)
      .innerJoin(appRoles, eq(appRoles.id, userAppRoles.roleId)),
  ]);
  const rolesByUser = new Map<string, string[]>();
  for (const r of roleAssignments) {
    rolesByUser.set(r.userId, [...(rolesByUser.get(r.userId) ?? []), r.roleName]);
  }
  const isPending = (u: (typeof allUsers)[number]) => isPendingUser(u, rolesByUser.has(u.id));
  // Gemeinsame Quelle für Tabellen-Badge und Statusfilter (Reihenfolge = Priorität)
  const statusOf = (u: (typeof allUsers)[number]) => {
    const isLocal = u.email === LOCAL_ADMIN_EMAIL;
    return u.disabled
      ? "disabled"
      : !isLocal && !u.emailVerified
        ? "emailUnverified"
        : isPending(u)
          ? "pending"
          : !isLocal && u.lastLoginAt === null
            ? "unconfirmed"
            : "active";
  };
  const STATUS_META = [
    {
      value: "disabled",
      label: t("admin.users.statusDisabled"),
      badge: "badge-error",
      tone: "btn-error",
    },
    {
      value: "emailUnverified",
      label: t("admin.users.statusEmailUnverified"),
      badge: "badge-warning",
      tone: "btn-warning",
    },
    {
      value: "pending",
      label: t("admin.users.statusPending"),
      badge: "badge-warning",
      tone: "btn-warning",
    },
    {
      value: "unconfirmed",
      label: t("admin.users.statusUnconfirmed"),
      badge: "badge-warning",
      tone: "btn-warning",
    },
    {
      value: "active",
      label: t("admin.users.statusActive"),
      badge: "badge-success",
      tone: "btn-success",
    },
  ] as const;
  const ALL_STATUS = STATUS_META.map((m) => m.value);
  const statusParsed = parseMulti(c.req.queries("status"), ALL_STATUS);
  const statusSel = statusParsed.length ? statusParsed : [...ALL_STATUS]; // leer/ungültig = alle
  const search = (c.req.query("search") ?? "").trim();
  const needle = search.toLowerCase();
  const pendingCount = allUsers.filter((u) => statusOf(u) === "pending").length;
  const shownUsers = allUsers.filter(
    (u) =>
      statusSel.includes(statusOf(u)) &&
      (!needle || `${u.name} ${u.email}`.toLowerCase().includes(needle)),
  );

  return c.html(
    <Layout title={t("admin.users.title")} user={user}>
      <PageSearch
        label={t("admin.users.title")}
        value={search}
        hidden={
          statusParsed.length ? statusParsed.map((v) => ["status", v] as [string, string]) : []
        }
      />
      <FilterDialog
        navbar
        id="users-filter-dialog"
        labels={{ ...navFilterLabels(), quick: t("members.filter.quick") }}
        hidden={search ? [["search", search]] : []}
        quick={[
          ...(pendingCount > 0
            ? [
                {
                  label: `${t("admin.users.statusPending")} (${pendingCount})`,
                  values: { status: ["pending"] },
                },
              ]
            : []),
          {
            label: t("admin.users.filter.notDisabled"),
            values: { status: ALL_STATUS.filter((v) => v !== "disabled") },
          },
        ]}
        sections={[
          {
            type: "chips",
            param: "status",
            title: t("admin.users.table.status"),
            selected: statusSel,
            defaults: [...ALL_STATUS],
            minOne: true,
            options: STATUS_META.map((m) => ({ value: m.value, label: m.label, tone: m.tone })),
          },
        ]}
      />
      <PageHeader
        title={<TitleSwitch items={adminViews(true)} />}
        actions={
          <HeaderAction
            variant="primary"
            icon="icon-[tabler--plus]"
            label={t("admin.users.newUser")}
            href="/admin/users/new"
            class="btn-primary"
          />
        }
      />

      <ClickToEditHint />
      <div class="overflow-x-auto">
        <table class="table table-zebra table-cards w-full">
          <thead>
            <tr>
              <th>{t("admin.users.table.name")}</th>
              <th>{t("admin.users.table.email")}</th>
              <th>{t("admin.users.table.role")}</th>
              <th>{t("admin.users.table.status")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shownUsers.map((u) => {
              const isLocal = u.email === LOCAL_ADMIN_EMAIL;
              return (
                <tr
                  key={u.id}
                  {...(!isLocal && {
                    class: "cursor-pointer hover",
                    onclick: `location.href='/admin/users/${u.id}'`,
                  })}
                  class="max-md:grid-cols-[1fr_auto]"
                >
                  <td class="font-medium max-md:col-start-1 max-md:row-start-1 max-md:font-semibold">
                    {isLocal && <span class="mr-1">🔒</span>}
                    {u.name}
                  </td>
                  <td class="opacity-70 max-md:col-span-2 max-md:text-sm">
                    {isLocal ? "–" : u.email}
                  </td>
                  <td class="max-md:col-span-2">
                    <UserRoleBadges roles={rolesByUser.get(u.id) ?? []} />
                  </td>
                  <td class="max-md:col-start-2 max-md:row-start-1">
                    {(() => {
                      const m = STATUS_META.find((x) => x.value === statusOf(u))!;
                      return <span class={`badge ${m.badge} badge-sm`}>{m.label}</span>;
                    })()}
                  </td>
                  <td class="max-md:col-span-2">
                    {isLocal ? (
                      <span class="badge badge-neutral badge-sm">
                        {t("admin.users.localAdminBadge")}
                      </span>
                    ) : (
                      <div class="flex gap-2 justify-end">
                        {u.disabled ? (
                          <>
                            <form method="post" action={`/admin/users/${u.id}/activate`}>
                              <RowAction
                                icon="icon-[tabler--check]"
                                label={t("admin.users.activate")}
                                class="btn-ghost text-success"
                                type="submit"
                                onclick="event.stopPropagation()"
                              />
                            </form>
                            <RowAction
                              icon="icon-[tabler--trash]"
                              label={t("common.delete")}
                              class="btn-outline btn-error"
                              onclick={`event.stopPropagation(); document.getElementById('delete-${u.id}').showModal()`}
                            />
                            <dialog
                              id={`delete-${u.id}`}
                              class="modal"
                              onclick="event.stopPropagation()"
                            >
                              <div class="modal-box">
                                <h3 class="font-bold text-lg">
                                  {t("admin.users.confirmDelete.title")}
                                </h3>
                                <p class="py-2 opacity-70">
                                  {t("admin.users.confirmDelete.body", {
                                    name: u.name,
                                    email: u.email,
                                  })}
                                </p>
                                <div class="modal-action">
                                  <form method="dialog">
                                    <button class="btn">{t("common.cancel")}</button>
                                  </form>
                                  <form method="post" action={`/admin/users/${u.id}/delete`}>
                                    <button type="submit" class="btn btn-error">
                                      {t("common.delete")}
                                    </button>
                                  </form>
                                </div>
                              </div>
                              <form method="dialog" class="modal-backdrop">
                                <button>{t("common.close")}</button>
                              </form>
                            </dialog>
                          </>
                        ) : (
                          <>
                            {isPending(u) && u.id !== user.id && (
                              <>
                                <RowAction
                                  icon="icon-[tabler--x]"
                                  label={t("admin.users.reject")}
                                  class="btn-outline btn-error"
                                  onclick={`event.stopPropagation(); document.getElementById('reject-${u.id}').showModal()`}
                                />
                                <dialog
                                  id={`reject-${u.id}`}
                                  class="modal"
                                  onclick="event.stopPropagation()"
                                >
                                  <div class="modal-box">
                                    <h3 class="font-bold text-lg">
                                      {t("admin.users.confirmReject.title")}
                                    </h3>
                                    <p class="py-2 opacity-70">
                                      {t("admin.users.confirmReject.body", {
                                        name: u.name,
                                        email: u.email,
                                      })}
                                    </p>
                                    <div class="modal-action">
                                      <form method="dialog">
                                        <button class="btn">{t("common.cancel")}</button>
                                      </form>
                                      <form method="post" action={`/admin/users/${u.id}/reject`}>
                                        <button type="submit" class="btn btn-error">
                                          {t("admin.users.reject")}
                                        </button>
                                      </form>
                                    </div>
                                  </div>
                                  <form method="dialog" class="modal-backdrop">
                                    <button>{t("common.close")}</button>
                                  </form>
                                </dialog>
                              </>
                            )}
                            <RowAction
                              icon="icon-[tabler--ban]"
                              label={t("admin.users.deactivate")}
                              class={`btn-ghost ${u.id === user.id ? "text-base-content/30" : "text-error"}`}
                              onclick={
                                u.id === user.id
                                  ? "event.stopPropagation()"
                                  : `event.stopPropagation(); document.getElementById('deactivate-${u.id}').showModal()`
                              }
                              disabled={u.id === user.id}
                              title={
                                u.id === user.id ? t("admin.users.cannotDeactivateSelf") : undefined
                              }
                            />
                            <dialog
                              id={`deactivate-${u.id}`}
                              class="modal"
                              onclick="event.stopPropagation()"
                            >
                              <div class="modal-box">
                                <h3 class="font-bold text-lg">
                                  {t("admin.users.confirmDeactivate.title")}
                                </h3>
                                <p class="py-2 opacity-70">
                                  <strong>{u.name}</strong> wird deaktiviert. Aktive Sitzungen
                                  werden sofort beendet.
                                </p>
                                <div class="modal-action">
                                  <form method="dialog">
                                    <button class="btn">{t("common.cancel")}</button>
                                  </form>
                                  <form method="post" action={`/admin/users/${u.id}/deactivate`}>
                                    <button type="submit" class="btn btn-error">
                                      {t("admin.users.deactivate")}
                                    </button>
                                  </form>
                                </div>
                              </div>
                              <form method="dialog" class="modal-backdrop">
                                <button>{t("common.close")}</button>
                              </form>
                            </dialog>
                          </>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Layout>,
  );
});

function RoleCheckboxes({
  allRoles,
  permsByRole,
  checkedIds,
}: {
  allRoles: { id: string; name: string; description: string | null }[];
  permsByRole: Map<string, Permission[]>;
  checkedIds: Set<string>;
}) {
  return (
    <div class="role-picker flex flex-col gap-2">
      <label class="input input-sm flex items-center gap-2 w-full">
        <Icon name="icon-[tabler--search]" class="w-4 h-4 opacity-60" />
        <input
          type="text"
          autocomplete="off"
          class="grow min-w-0"
          placeholder={t("admin.users.modal.roleSearchPlaceholder")}
          oninput="const q=this.value.toLowerCase();this.closest('.role-picker').querySelectorAll('[data-role-item]').forEach(function(el){el.hidden=!el.dataset.roleItem.includes(q)})"
        />
      </label>
      <div class="flex flex-col gap-1">
        {allRoles.map((r) => (
          <label
            key={r.id}
            data-role-item={`${r.name} ${r.description ?? ""} ${permissionSearchText(permsByRole.get(r.id) ?? [])}`.toLowerCase()}
            class="flex items-start gap-3 border border-base-300 rounded-lg px-3 py-1.5 cursor-pointer pointer-coarse:min-h-11 has-[:checked]:border-primary"
          >
            <input
              type="checkbox"
              name="roles"
              value={r.id}
              class="checkbox checkbox-sm mt-1"
              checked={checkedIds.has(r.id)}
            />
            <div class="flex flex-col min-w-0">
              <span class="font-medium text-sm">{r.name}</span>
              {r.description && <span class="text-xs opacity-60 truncate">{r.description}</span>}
              <button
                type="button"
                class="btn btn-ghost btn-xs gap-1 self-start -ml-2"
                aria-expanded="false"
                onclick="event.preventDefault();const p=this.nextElementSibling;p.hidden=!p.hidden;this.setAttribute('aria-expanded',String(!p.hidden));this.querySelector('svg').classList.toggle('rotate-180')"
              >
                {t("admin.users.modal.roleDetails")}
                <Icon name="icon-[tabler--chevron-down]" class="h-4 w-4 opacity-60" />
              </button>
              <div hidden class="mt-1">
                <PermissionBadges permissions={permsByRole.get(r.id) ?? []} />
              </div>
            </div>
          </label>
        ))}
      </div>
    </div>
  );
}

// Read-only union of the permissions of all checked roles; re-rendered client-side on every checkbox change.
// shortcut: grouping logic is duplicated in the inline script (mirrors groupPermissionsForBadges), keep in sync.
function EffectivePermissions({
  permsByRole,
  checkedIds,
}: {
  permsByRole: Map<string, Permission[]>;
  checkedIds: Set<string>;
}) {
  const union = [...new Set([...checkedIds].flatMap((id) => permsByRole.get(id) ?? []))];
  const totals: Record<string, number> = {};
  for (const p of PERMISSIONS) totals[p.split(":")[0]] = (totals[p.split(":")[0]] ?? 0) + 1;
  const cfg = {
    byRole: Object.fromEntries(permsByRole),
    all: PERMISSIONS,
    totals,
    labels: PERMISSION_LABELS,
    resources: RESOURCE_LABELS,
    full: t("admin.permissions.badge.full"),
    resourceFull: t("admin.permissions.badge.resourceFull", { resource: "{resource}" }),
  };
  const script = `(function(){var s=document.currentScript,c=JSON.parse(s.previousElementSibling.textContent),box=s.parentElement,f=box.closest('form');
function mk(cls,txt){var e=document.createElement('span');e.className='badge badge-sm whitespace-nowrap '+cls;e.textContent=txt;return e}
function render(){var set={};f.querySelectorAll('input[name=roles]:checked').forEach(function(i){(c.byRole[i.value]||[]).forEach(function(p){set[p]=1})});
var out=box.querySelector('[data-effective]');out.replaceChildren();
if(c.all.every(function(p){return set[p]})){out.append(mk('badge-primary',c.full));return}
var by={};c.all.forEach(function(p){if(set[p]){var r=p.split(':')[0];(by[r]=by[r]||[]).push(p)}});
Object.keys(by).forEach(function(r){if(by[r].length>1&&by[r].length===c.totals[r])out.append(mk('badge-outline badge-primary',c.resourceFull.replace('{resource}',c.resources[r]||r)));else by[r].forEach(function(p){out.append(mk('badge-outline',c.labels[p]))})})}
f.addEventListener('change',function(e){if(e.target.name==='roles')render()});})()`;
  return (
    <div>
      <script
        type="application/json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(cfg).replace(/</g, "\\u003c") }}
      />
      <script dangerouslySetInnerHTML={{ __html: script }} />
      <div data-effective>
        <PermissionBadges permissions={union} />
      </div>
    </div>
  );
}

type UserFormState = {
  id?: string;
  oidcLinked?: boolean;
  name: string;
  email: string;
  checkedIds: Set<string>;
  personId?: string;
  error?: string;
};

// Optional person link; suggestions (email/name match) show on focus while the field is empty.
function PersonPicker({
  userId,
  personId,
  personName,
}: {
  userId?: string;
  personId?: string;
  personName?: string;
}) {
  return (
    <div class="flex flex-col">
      <p class="fieldset-legend">{t("admin.users.modal.personLabel")}</p>
      <EntityPicker
        name="personId"
        searchUrl="/admin/users/search-persons"
        selectedId={personId}
        selectedName={personName}
        placeholder={t("admin.users.modal.personSearchPlaceholder")}
        suggest
        include="[name=name],[name=email]"
        extraParams={{ userId: userId ?? "" }}
      />
      <p class="label text-xs opacity-70 whitespace-normal">{t("admin.users.modal.personHint")}</p>
    </div>
  );
}

// GET /admin/users/search-persons — persons not yet linked to another user.
// Without a query, suggests persons matching the user's email (exact) or name (pg_trgm similarity); with one, searches and ranks the same way.
adminRoutes.get("/users/search-persons", guard, async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const userId = c.req.query("userId") ?? "";
  const name = (c.req.query("name") ?? "").trim();
  const email = (c.req.query("email") ?? "").trim().toLowerCase();
  const suggest = q.length < 2;
  if (suggest && !name && !email) return c.html("");
  const fullName = sql`${persons.firstName} || ' ' || ${persons.lastName}`;
  const score = sql<number>`greatest(case when ${email} <> '' and lower(${persons.email}) = ${email} then 1 else 0 end, similarity(${fullName}, ${name}))`;
  const needle = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  const isMember = sql<boolean>`exists (select 1 from ${members} where ${members.personId} = ${persons.id})`;
  const rows = await db
    .select({
      id: persons.id,
      firstName: persons.firstName,
      lastName: persons.lastName,
      email: persons.email,
      birthDate: persons.birthDate,
    })
    .from(persons)
    .where(
      and(
        suggest
          ? sql`${score} >= 0.3`
          : or(
              ilike(persons.firstName, needle),
              ilike(persons.lastName, needle),
              ilike(fullName, needle),
            ),
        or(isNull(persons.userId), eq(persons.userId, userId)),
      ),
    )
    .orderBy(desc(score), desc(isMember), asc(persons.lastName), asc(persons.firstName))
    .limit(50);
  // Same name + email = same real person (e.g. repeated /lend requests, #140); the first row wins, members sort first.
  const seen = new Set<string>();
  const results = rows
    .filter((p) => {
      const k = `${p.firstName}|${p.lastName}|${p.email?.toLowerCase() ?? ""}`.toLowerCase();
      return !seen.has(k) && !!seen.add(k);
    })
    .slice(0, suggest ? 3 : 10);
  const nameCount = new Map<string, number>();
  for (const p of results) {
    const k = `${p.firstName} ${p.lastName}`.toLowerCase();
    nameCount.set(k, (nameCount.get(k) ?? 0) + 1);
  }
  // Same-named entries also get the birth date; the email shows whenever it differs from the user's (or the name is ambiguous).
  const hint = (p: (typeof results)[number]) => {
    const dup = (nameCount.get(`${p.firstName} ${p.lastName}`.toLowerCase()) ?? 0) > 1;
    const mail = p.email && (dup || p.email.toLowerCase() !== email) ? p.email : "";
    return [dup && p.birthDate && formatDate(p.birthDate), mail].filter(Boolean).join(" · ");
  };
  if (results.length === 0 && suggest) return c.html("");
  return c.html(
    <PickerOptions
      heading={suggest ? t("admin.users.modal.personSuggestions") : undefined}
      empty={t("picker.noResults", { query: q })}
      options={results.map((p) => ({
        id: p.id,
        name: `${p.firstName} ${p.lastName}`,
        sub: hint(p),
      }))}
    />,
  );
});

// Vollseite für Anlegen/Bearbeiten; bei Validierungsfehlern mit 422 und den eingegebenen Werten erneut gerendert.
async function renderUserForm(
  c: Context<{ Variables: Variables }>,
  f: UserFormState,
  status: 200 | 422 = 200,
) {
  const [allRoles, permRows] = await Promise.all([
    db
      .select({ id: appRoles.id, name: appRoles.name, description: appRoles.description })
      .from(appRoles)
      .orderBy(asc(appRoles.name)),
    db
      .select({ roleId: appRolePermissions.roleId, permission: appRolePermissions.permission })
      .from(appRolePermissions),
  ]);
  const permsByRole = new Map<string, Permission[]>();
  for (const p of permRows)
    permsByRole.set(p.roleId, [...(permsByRole.get(p.roleId) ?? []), p.permission]);
  if (f.id && f.oidcLinked === undefined) {
    const [link] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(eq(accounts.userId, f.id), eq(accounts.providerId, "oidc")));
    f.oidcLinked = !!link;
  }
  const [selectedPerson] = f.personId
    ? await db
        .select({ firstName: persons.firstName, lastName: persons.lastName })
        .from(persons)
        .where(eq(persons.id, f.personId))
    : [];
  const title = t(f.id ? "admin.users.modal.edit" : "admin.users.modal.create");
  return c.html(
    <Layout title={title} user={c.get("user")}>
      <PageHeader
        title={title}
        backHref="/admin/users"
        actions={
          <FormActions
            formId="admin-users-form"
            cancelHref={f.id ? `/admin/users/${f.id}` : undefined}
          />
        }
      />
      {f.error && <div class="alert alert-error mb-4 max-w-2xl">{f.error}</div>}
      <form
        id="admin-users-form"
        method="post"
        action={f.id ? `/admin/users/${f.id}` : "/admin/users"}
        class="flex flex-col gap-3 max-w-2xl"
      >
        <Field label={t("admin.users.modal.nameLabel")} required>
          <input
            type="text"
            name="name"
            value={f.name}
            placeholder={t("admin.users.modal.nameLabel")}
            class="input w-full"
            required
          />
        </Field>
        {f.oidcLinked ? (
          <EmailField
            label={t("admin.users.modal.emailLabel")}
            hint={t("admin.users.modal.emailOidcLocked")}
            value={f.email}
            disabled
          />
        ) : (
          <EmailField
            label={t("admin.users.modal.emailLabel")}
            name="email"
            value={f.email}
            required
          />
        )}
        <PersonPicker
          userId={f.id}
          personId={selectedPerson ? f.personId : undefined}
          personName={
            selectedPerson ? `${selectedPerson.firstName} ${selectedPerson.lastName}` : undefined
          }
        />
        <FieldGroup legend={t("admin.users.modal.roleLabel")}>
          <RoleCheckboxes allRoles={allRoles} permsByRole={permsByRole} checkedIds={f.checkedIds} />
        </FieldGroup>
        <FieldGroup legend={t("admin.users.modal.effectivePermissions")}>
          <EffectivePermissions permsByRole={permsByRole} checkedIds={f.checkedIds} />
        </FieldGroup>
      </form>
    </Layout>,
    status,
  );
}

adminRoutes.get("/users/new", guard, (c) =>
  renderUserForm(c, { name: "", email: "", checkedIds: new Set() }),
);

adminRoutes.get("/users/:id", guard, async (c) => {
  const id = c.req.param("id");
  const [u] = await db.select().from(users).where(eq(users.id, id));
  if (!u || u.email === LOCAL_ADMIN_EMAIL) return c.notFound();
  const assigned = await db
    .select({ id: appRoles.id, name: appRoles.name })
    .from(userAppRoles)
    .innerJoin(appRoles, eq(appRoles.id, userAppRoles.roleId))
    .where(eq(userAppRoles.userId, id))
    .orderBy(asc(appRoles.name));
  const [linked] = await db
    .select({ firstName: persons.firstName, lastName: persons.lastName })
    .from(persons)
    .where(eq(persons.userId, id));
  const granted = assigned.length
    ? await db
        .select({ permission: appRolePermissions.permission })
        .from(appRolePermissions)
        .where(
          inArray(
            appRolePermissions.roleId,
            assigned.map((r) => r.id),
          ),
        )
    : [];
  const [oidcLink] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, id), eq(accounts.providerId, "oidc")));
  return c.html(
    <Layout title={u.name} user={c.get("user")}>
      {/* /users/:id/edit sits behind the same system:admin guard as /:id, so "Bearbeiten" is unconditional. */}
      <PageHeader
        title={u.name}
        backHref="/admin/users"
        actions={<DetailActions editHref={`/admin/users/${id}/edit`} />}
      />
      {u.pendingEmail && (
        <div role="alert" class="alert alert-warning mb-4">
          <span>{t("admin.users.pendingEmail", { email: u.pendingEmail })}</span>
        </div>
      )}
      <ViewGrid>
        <ViewField label={t("admin.users.modal.nameLabel")} value={u.name} />
        <ViewField label={t("admin.users.modal.emailLabel")} value={u.email} />
        <ViewField
          label={t("admin.users.modal.personLabel")}
          value={linked ? `${linked.lastName}, ${linked.firstName}` : ""}
        />
        <ViewField
          label={t("admin.users.modal.roleLabel")}
          value={assigned.map((r) => r.name).join(", ")}
        />
      </ViewGrid>
      <section class="mt-6">
        <h2 class="text-lg font-semibold mb-2">{t("account.profile.permissions")}</h2>
        <PermissionMatrix permissions={[...new Set(granted.map((g) => g.permission))]} />
      </section>
      {oidcLink && (
        <section class="mt-6">
          <h2 class="text-lg font-semibold mb-1">{t("admin.users.unlink.heading")}</h2>
          <p class="opacity-70 mb-3">{t("admin.users.unlink.body")}</p>
          <button
            type="button"
            class="btn btn-outline btn-error"
            onclick={`document.getElementById('unlink-${id}').showModal()`}
          >
            {t("admin.users.unlink.button")}
          </button>
          <dialog id={`unlink-${id}`} class="modal">
            <div class="modal-box">
              <h3 class="font-bold text-lg">{t("admin.users.unlink.confirmTitle")}</h3>
              <p class="py-2 opacity-70">{t("admin.users.unlink.confirmBody", { name: u.name })}</p>
              <div class="modal-action">
                <form method="dialog">
                  <button class="btn">{t("common.cancel")}</button>
                </form>
                <form method="post" action={`/admin/users/${id}/unlink`}>
                  <button type="submit" class="btn btn-error">
                    {t("admin.users.unlink.button")}
                  </button>
                </form>
              </div>
            </div>
            <form method="dialog" class="modal-backdrop">
              <button>{t("common.close")}</button>
            </form>
          </dialog>
        </section>
      )}
    </Layout>,
  );
});

adminRoutes.get("/users/:id/edit", guard, async (c) => {
  const id = c.req.param("id");
  const [u] = await db.select().from(users).where(eq(users.id, id));
  if (!u || u.email === LOCAL_ADMIN_EMAIL) return c.html("", HTTP_STATUS.NOT_FOUND);
  const assigned = await db
    .select({ roleId: userAppRoles.roleId })
    .from(userAppRoles)
    .where(eq(userAppRoles.userId, id));
  const [linked] = await db.select({ id: persons.id }).from(persons).where(eq(persons.userId, id));
  return renderUserForm(c, {
    id,
    name: u.name,
    email: u.email,
    checkedIds: new Set(assigned.map((a) => a.roleId)),
    personId: linked?.id,
  });
});

async function validRoleIds(requested: string[]): Promise<string[]> {
  if (requested.length === 0) return [];
  const found = await db
    .select({ id: appRoles.id })
    .from(appRoles)
    .where(inArray(appRoles.id, requested));
  return found.map((r) => r.id);
}

// POST /admin/users — create
adminRoutes.post("/users", guard, async (c) => {
  const body = await c.req.parseBody({ all: true });
  const name = String(body.name ?? "").trim();
  const email = String(body.email ?? "")
    .trim()
    .toLowerCase();
  const roleIds = await validRoleIds(
    ([] as string[]).concat((body.roles as string | string[] | undefined) ?? []),
  );
  const personId = String(body.personId ?? "") || undefined;

  if (!name || !email) {
    return renderUserForm(
      c,
      {
        name,
        email,
        checkedIds: new Set(roleIds),
        personId,
        error: t("admin.users.flash.missingFields"),
      },
      422,
    );
  }

  if (personId) {
    const [taken] = await db
      .select({ userId: persons.userId })
      .from(persons)
      .where(eq(persons.id, personId));
    if (taken?.userId)
      return renderUserForm(
        c,
        {
          name,
          email,
          checkedIds: new Set(roleIds),
          personId,
          error: t("admin.users.flash.personTaken"),
        },
        422,
      );
  }

  const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (existing.length > 0) {
    return renderUserForm(
      c,
      {
        name,
        email,
        checkedIds: new Set(roleIds),
        personId,
        error: t("admin.users.flash.emailExists"),
      },
      422,
    );
  }

  const now = new Date();
  const id = crypto.randomUUID();
  await db.insert(users).values({
    id,
    name,
    email,
    emailVerified: true,
    disabled: false,
    createdAt: now,
    updatedAt: now,
  });
  if (roleIds.length > 0) {
    await db.insert(userAppRoles).values(roleIds.map((roleId) => ({ userId: id, roleId })));
  }
  if (personId) await db.update(persons).set({ userId: id }).where(eq(persons.id, personId));

  setFlash(c, t("admin.users.flash.created", { name }), "success");
  return c.redirect(`/admin/users/${id}`);
});

// POST /admin/users/:id — update
adminRoutes.post("/users/:id", guard, async (c) => {
  const id = c.req.param("id");
  const [existing] = await db.select().from(users).where(eq(users.id, id));
  if (!existing || existing.email === LOCAL_ADMIN_EMAIL) return c.html("", HTTP_STATUS.NOT_FOUND);

  const body = await c.req.parseBody({ all: true });
  const name = String(body.name ?? "").trim();
  const [oidcLink] = await db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, id), eq(accounts.providerId, "oidc")));
  // OIDC-linked users: email is owned by the IdP, ignore any submitted value.
  const email = oidcLink
    ? existing.email
    : String(body.email ?? "")
        .trim()
        .toLowerCase();
  const roleIds = await validRoleIds(
    ([] as string[]).concat((body.roles as string | string[] | undefined) ?? []),
  );
  const personId = String(body.personId ?? "") || undefined;

  if (!name || !email) {
    return renderUserForm(
      c,
      {
        id,
        oidcLinked: !!oidcLink,
        name,
        email,
        checkedIds: new Set(roleIds),
        personId,
        error: t("admin.users.flash.missingFields"),
      },
      422,
    );
  }

  if (personId) {
    const [taken] = await db
      .select({ userId: persons.userId })
      .from(persons)
      .where(eq(persons.id, personId));
    if (taken?.userId && taken.userId !== id) {
      return renderUserForm(
        c,
        {
          id,
          oidcLinked: !!oidcLink,
          name,
          email,
          checkedIds: new Set(roleIds),
          personId,
          error: t("admin.users.flash.personTaken"),
        },
        422,
      );
    }
  }

  if (email !== existing.email) {
    const dupe = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    if (dupe.length > 0) {
      return renderUserForm(
        c,
        {
          id,
          oidcLinked: !!oidcLink,
          name,
          email,
          checkedIds: new Set(roleIds),
          personId,
          error: t("admin.users.flash.emailExists"),
        },
        422,
      );
    }
  }

  await db.update(users).set({ name, email, updatedAt: new Date() }).where(eq(users.id, id));

  await db.update(persons).set({ userId: null }).where(eq(persons.userId, id));
  if (personId) await db.update(persons).set({ userId: id }).where(eq(persons.id, personId));

  await db.delete(userAppRoles).where(eq(userAppRoles.userId, id));
  if (roleIds.length > 0) {
    await db.insert(userAppRoles).values(roleIds.map((roleId) => ({ userId: id, roleId })));
  }

  setFlash(c, t("admin.users.flash.saved"), "success");
  return c.redirect(`/admin/users/${id}`);
});

// POST /admin/users/:id/deactivate
adminRoutes.post("/users/:id/deactivate", guard, async (c) => {
  const id = c.req.param("id");
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, id));
  if (!u || u.email === LOCAL_ADMIN_EMAIL) return c.html("", HTTP_STATUS.NOT_FOUND);

  await db.update(users).set({ disabled: true, updatedAt: new Date() }).where(eq(users.id, id));
  await db.delete(sessions).where(eq(sessions.userId, id));

  setFlash(c, t("admin.users.flash.deactivated"), "success");
  return c.redirect("/admin/users");
});

// POST /admin/users/:id/unlink — drops the link to the identity at the provider. The next login links again by
// verified email (or by the webhook), e.g. after the account was recreated at the provider.
adminRoutes.post("/users/:id/unlink", guard, async (c) => {
  const id = c.req.param("id");
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, id));
  if (!u || u.email === LOCAL_ADMIN_EMAIL) return c.html("", HTTP_STATUS.NOT_FOUND);

  await db.delete(accounts).where(and(eq(accounts.userId, id), eq(accounts.providerId, "oidc")));
  await db.delete(sessions).where(eq(sessions.userId, id));
  await db.update(users).set({ pendingEmail: null, updatedAt: new Date() }).where(eq(users.id, id));

  setFlash(c, t("admin.users.unlink.flash"), "success");
  return c.redirect(`/admin/users/${id}`);
});

// POST /admin/users/:id/activate
adminRoutes.post("/users/:id/activate", guard, async (c) => {
  const id = c.req.param("id");
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, id));
  if (!u || u.email === LOCAL_ADMIN_EMAIL) return c.html("", HTTP_STATUS.NOT_FOUND);

  await db.update(users).set({ disabled: false, updatedAt: new Date() }).where(eq(users.id, id));

  setFlash(c, t("admin.users.flash.activated"), "success");
  return c.redirect("/admin/users");
});

// POST /admin/users/:id/reject — delete a user still waiting for approval (no app role)
adminRoutes.post("/users/:id/reject", guard, async (c) => {
  const id = c.req.param("id");
  if (c.get("user").id === id) return c.html("", HTTP_STATUS.FORBIDDEN);

  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.id, id));
  if (!u || u.email === LOCAL_ADMIN_EMAIL) return c.html("", HTTP_STATUS.NOT_FOUND);
  const roles = await db
    .select({ roleId: userAppRoles.roleId })
    .from(userAppRoles)
    .where(eq(userAppRoles.userId, id));
  if (roles.length > 0) return c.html("", HTTP_STATUS.BAD_REQUEST);

  await db.delete(users).where(eq(users.id, id));
  setFlash(c, t("admin.users.flash.rejected"), "success");
  return c.redirect("/admin/users");
});

// POST /admin/users/:id/delete
adminRoutes.post("/users/:id/delete", guard, async (c) => {
  const id = c.req.param("id");
  const currentUser = c.get("user");
  if (currentUser.id === id) return c.html("", HTTP_STATUS.FORBIDDEN);

  const [u] = await db
    .select({ email: users.email, disabled: users.disabled })
    .from(users)
    .where(eq(users.id, id));
  if (!u || u.email === LOCAL_ADMIN_EMAIL) return c.html("", HTTP_STATUS.NOT_FOUND);
  if (!u.disabled) return c.html("", HTTP_STATUS.BAD_REQUEST);

  await db.delete(users).where(eq(users.id, id));

  setFlash(c, t("admin.users.flash.deleted"), "success");
  return c.redirect("/admin/users");
});

// ── /admin/permissions ───────────────────────────────────────────────────────
adminRoutes.get("/permissions", guard, async (c) => {
  const user = c.get("user");

  const [roles, permRows, assignmentCounts, scopeRows] = await Promise.all([
    db.select().from(appRoles).orderBy(asc(appRoles.name)),
    db
      .select({ roleId: appRolePermissions.roleId, permission: appRolePermissions.permission })
      .from(appRolePermissions),
    db
      .select({ roleId: userAppRoles.roleId, cnt: count() })
      .from(userAppRoles)
      .groupBy(userAppRoles.roleId),
    db.select().from(appRoleMemberScopes),
  ]);
  const scopeByRole = new Map(scopeRows.map((r) => [r.roleId, r.statuses as MemberStatus[]]));

  const permsByRole = new Map<string, Permission[]>();
  for (const p of permRows)
    permsByRole.set(p.roleId, [...(permsByRole.get(p.roleId) ?? []), p.permission]);
  const countByRole = new Map(assignmentCounts.map((a) => [a.roleId, a.cnt]));

  return c.html(
    <Layout title={t("admin.permissions.title")} user={user}>
      <div class="max-w-4xl mx-auto">
        <PageHeader
          title={
            <>
              <TitleSwitch items={adminViews(false)} />
              <a
                href="/help/rights"
                class="btn btn-ghost btn-circle btn-sm ml-2 align-middle opacity-60 hover:opacity-100 @2xl:@max-[890px]:ml-4 @2xl:@max-[890px]:border @2xl:@max-[890px]:border-info/50 @2xl:@max-[890px]:text-info @2xl:@max-[890px]:opacity-100"
                aria-label={t("help.rights.aria.context")}
                title={t("help.rights.aria.context")}
              >
                <Icon name="icon-[tabler--help]" class="h-5 w-5" />
              </a>
            </>
          }
          actions={
            <HeaderAction
              variant="primary"
              icon="icon-[tabler--plus]"
              label={t("admin.permissions.newRole")}
              href="/admin/permissions/new"
              class="btn-primary"
            />
          }
        />

        <PageSearch
          client
          label={t("admin.permissions.title")}
          oninput="const q=this.value.toLowerCase();document.querySelectorAll('tbody tr[data-search]').forEach(function(el){el.hidden=!el.dataset.search.includes(q)});document.getElementById('perm-empty').hidden=!!document.querySelector('tbody tr[data-search]:not([hidden])')"
        />
        <div class="overflow-x-auto mb-10">
          <table class="table table-zebra table-cards w-full">
            <thead>
              <tr>
                <th>{t("admin.permissions.table.name")}</th>
                <th class="text-right">{t("admin.permissions.table.people")}</th>
                <th>{t("admin.permissions.table.permissions")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => {
                const assignmentCount = countByRole.get(r.id) ?? 0;
                const canDelete = !r.isProtected && assignmentCount === 0;
                return (
                  <tr
                    key={r.id}
                    data-search={`${r.name} ${r.description ?? ""} ${permissionSearchText(permsByRole.get(r.id) ?? [])}`.toLowerCase()}
                    class="cursor-pointer hover"
                    onclick={`location.href='/admin/permissions/${r.id}'`}
                  >
                    <td class="align-top">
                      <a
                        href={`/admin/permissions/${r.id}`}
                        class="link link-hover font-medium"
                        onclick="event.stopPropagation()"
                      >
                        {r.name}
                      </a>
                      {r.isProtected && <SystemRoleBadge class="ml-2" />}
                      {r.description && <div class="text-sm opacity-60">{r.description}</div>}
                    </td>
                    <td
                      class="align-top text-right"
                      data-label={t("admin.permissions.table.people")}
                    >
                      {assignmentCount}
                    </td>
                    <td class="align-top md:w-56 md:max-w-56">
                      {(permsByRole.get(r.id) ?? []).length === 0 && (
                        <span class="badge badge-warning badge-sm">
                          {t("admin.permissions.noPermissionsWarning")}
                        </span>
                      )}
                      <PermissionBadges
                        permissions={permsByRole.get(r.id) ?? []}
                        scope={scopeByRole.get(r.id)}
                        max={4}
                      />
                    </td>
                    <td class="align-top">
                      <div class="flex gap-2 justify-end">
                        <RowAction
                          icon="icon-[tabler--copy]"
                          label={t("common.copy")}
                          class="btn-outline btn-primary"
                          href={`/admin/permissions/new?copyFrom=${r.id}`}
                          onclick="event.stopPropagation()"
                        />
                        {canDelete ? (
                          <>
                            <RowAction
                              icon="icon-[tabler--trash]"
                              label={t("common.delete")}
                              class="btn-outline btn-error"
                              onclick={`event.stopPropagation(); document.getElementById('delete-perm-role-${r.id}').showModal()`}
                            />
                            <dialog
                              id={`delete-perm-role-${r.id}`}
                              class="modal"
                              onclick="event.stopPropagation()"
                            >
                              <div class="modal-box">
                                <h3 class="font-bold text-lg">
                                  {t("admin.permissions.confirmDelete.title")}
                                </h3>
                                <p class="py-2 opacity-70">
                                  {t("admin.permissions.confirmDelete.body", { name: r.name })}
                                </p>
                                <div class="modal-action">
                                  <form method="dialog">
                                    <button class="btn">{t("common.cancel")}</button>
                                  </form>
                                  <form method="post" action={`/admin/permissions/${r.id}/delete`}>
                                    <button type="submit" class="btn btn-error">
                                      {t("common.delete")}
                                    </button>
                                  </form>
                                </div>
                              </div>
                              <form method="dialog" class="modal-backdrop">
                                <button>{t("common.close")}</button>
                              </form>
                            </dialog>
                          </>
                        ) : (
                          <RowAction
                            icon="icon-[tabler--trash]"
                            label={t("common.delete")}
                            class="btn-ghost text-base-content/30"
                            disabled
                            title={
                              r.isProtected
                                ? t("admin.permissions.cannotDelete.protected")
                                : assignmentCount === 1
                                  ? t("admin.permissions.cannotDelete.usedBySingle", {
                                      count: assignmentCount,
                                    })
                                  : t("admin.permissions.cannotDelete.usedByMultiple", {
                                      count: assignmentCount,
                                    })
                            }
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              <tr id="perm-empty" hidden>
                <td colspan={4} class="text-center opacity-60">
                  {t("admin.permissions.noResults")}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </Layout>,
  );
});

function SystemRoleBadge({ class: cls = "" }: { class?: string }) {
  return (
    <span class={`badge badge-neutral badge-sm gap-1 ${cls}`}>
      <Icon name="icon-[tabler--lock]" class="w-3 h-3" />
      {t("admin.roles.systemRole")}
    </span>
  );
}

const areaOf = (resource: string) =>
  PERMISSION_AREAS.find((a) => (a.resources as readonly string[]).includes(resource))!.key;

function PermissionCheckboxes({
  checked,
  scope = [],
}: {
  checked: Set<Permission>;
  scope?: MemberStatus[];
}) {
  const groups = new Map<string, Permission[]>();
  for (const p of ASSIGNABLE_PERMISSIONS) {
    const resource = p.split(":")[0];
    groups.set(resource, [...(groups.get(resource) ?? []), p]);
  }

  return (
    <div class="flex flex-col gap-2">
      {[...groups].map(([resource, perms], i, all) => {
        const n = perms.filter((p) => checked.has(p)).length;
        const area = areaOf(resource);
        return (
          <>
            {(i === 0 || areaOf(all[i - 1][0]) !== area) && (
              <h3
                class={`text-xs font-bold uppercase tracking-wide text-base-content/60 ${i > 0 ? "mt-2" : ""}`}
              >
                {t(`admin.permissions.area.${area}`)}
              </h3>
            )}
            <details
              key={resource}
              class="perm-group group collapse collapse-arrow border border-l-4 border-base-300 border-l-base-300 bg-base-200/40 opacity-60 hover:opacity-100 open:opacity-100 has-[input[name=permissions]:checked]:opacity-100 has-[input[name=permissions]:checked]:bg-primary/5 has-[input[name=permissions]:checked]:border-primary/50 has-[input[name=permissions]:checked]:border-l-primary"
              open={n > 0}
              onchange="this.querySelector('[data-n]').textContent=this.querySelectorAll('input[name=permissions]:checked').length"
            >
              <summary class="collapse-title text-sm font-semibold min-h-0 py-2">
                <div class="flex items-center justify-between gap-2">
                  <span>
                    {RESOURCE_LABELS[resource] ?? resource}{" "}
                    <span class="badge badge-sm gap-0 font-normal bg-base-300 text-base-content/60 group-has-[input[name=permissions]:checked]:bg-primary group-has-[input[name=permissions]:checked]:text-primary-content">
                      <span data-n>{n}</span>/{perms.length}
                    </span>
                  </span>
                  {perms.length > 1 && (
                    <div class="hidden group-open:flex gap-2">
                      <button
                        type="button"
                        class="btn btn-outline btn-primary btn-xs"
                        onclick="event.preventDefault();var d=this.closest('.perm-group');d.querySelectorAll('input[name=permissions]').forEach(function(cb){cb.checked=true});d.dispatchEvent(new Event('change',{bubbles:true}))"
                      >
                        {t("admin.permissions.modal.selectAllInGroup")}
                      </button>
                      <button
                        type="button"
                        class="btn btn-outline btn-xs"
                        onclick="event.preventDefault();var d=this.closest('.perm-group');d.querySelectorAll('input[name=permissions]').forEach(function(cb){cb.checked=false});d.dispatchEvent(new Event('change',{bubbles:true}))"
                      >
                        {t("admin.permissions.modal.selectNoneInGroup")}
                      </button>
                    </div>
                  )}
                </div>
              </summary>
              <div class="collapse-content">
                <div class="grid grid-cols-1 gap-1">
                  {perms.map((p) => (
                    <label
                      key={p}
                      class="label cursor-pointer justify-start gap-3 pointer-coarse:min-h-11"
                    >
                      <input
                        type="checkbox"
                        name="permissions"
                        value={p}
                        class="checkbox checkbox-sm"
                        checked={checked.has(p)}
                      />
                      <span class="text-sm">{PERMISSION_LABELS[p]}</span>
                    </label>
                  ))}
                </div>
                {resource === "members" && (
                  <div data-scope class="mt-3 pt-3 border-t border-base-300">
                    <div class="flex items-center gap-2 text-sm font-semibold">
                      <Icon name="icon-[tabler--filter]" class="w-4 h-4 opacity-60" />
                      {t("admin.permissions.scope.legend")}
                    </div>
                    <p class="text-sm opacity-70 my-1">{t("admin.permissions.scope.hint")}</p>
                    <div class="flex flex-wrap gap-2">
                      {MEMBER_STATUSES.map((s) => (
                        <label key={s} class="cursor-pointer pointer-coarse:py-1">
                          <input
                            type="checkbox"
                            name="memberScope"
                            value={s}
                            class="peer sr-only"
                            checked={scope.includes(s)}
                          />
                          <span
                            class={`${(STATUS_BADGE_CLASS[s] || "badge badge-ghost opacity-60").replace(" badge-sm", "")} peer-not-checked:opacity-40 peer-checked:ring-2 peer-checked:ring-offset-1 ring-base-content/40 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2`}
                          >
                            {STATUS_LABELS[s]}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </details>
          </>
        );
      })}
    </div>
  );
}

type PermFormState = {
  id?: string;
  readOnly?: boolean;
  name: string;
  nameLocked?: boolean;
  description: string;
  checked: Set<Permission>;
  scope?: MemberStatus[];
  error?: string;
};

async function renderPermissionForm(
  c: Context<{ Variables: Variables }>,
  f: PermFormState,
  status: 200 | 422 = 200,
) {
  const title = t(f.id ? "admin.permissions.modal.edit" : "admin.permissions.modal.create");
  return c.html(
    <Layout title={title} user={c.get("user")}>
      <PageHeader
        title={title}
        backHref="/admin/permissions"
        actions={
          f.readOnly ? undefined : (
            <FormActions
              formId="admin-permissions-form"
              cancelHref={f.id ? `/admin/permissions/${f.id}` : undefined}
            />
          )
        }
      />
      {f.readOnly && (
        <div class="alert alert-info mb-4 max-w-2xl">
          🔒 {t("admin.roles.systemRole")} – {t("admin.permissions.readOnlyHint")}
        </div>
      )}
      {f.error && <div class="alert alert-error mb-4 max-w-2xl">{f.error}</div>}
      <form
        id="admin-permissions-form"
        method="post"
        action={f.id ? `/admin/permissions/${f.id}` : "/admin/permissions"}
        class="flex flex-col gap-3 max-w-2xl"
      >
        <fieldset disabled={f.readOnly} class="contents">
          {f.nameLocked ? (
            <Field
              label={t("admin.permissions.modal.nameLabel")}
              hint={t("admin.permissions.modal.nameLocked")}
            >
              <input type="text" value={f.name} class="input w-full" disabled />
              <input type="hidden" name="name" value={f.name} />
            </Field>
          ) : (
            <Field label={t("admin.permissions.modal.nameLabel")} required>
              <input
                type="text"
                name="name"
                value={f.name}
                placeholder={t("admin.permissions.modal.nameLabel")}
                class="input w-full"
                required
              />
            </Field>
          )}
          <Field label={t("admin.permissions.modal.descriptionLabel")}>
            <textarea
              name="description"
              rows={2}
              placeholder={t("admin.permissions.modal.descriptionLabel")}
              class="textarea w-full"
            >
              {f.description}
            </textarea>
          </Field>
          <FieldGroup legend={t("admin.permissions.modal.permissionsLabel")}>
            <PermissionCheckboxes checked={f.checked} scope={f.scope} />
          </FieldGroup>
        </fieldset>
      </form>
      {/* Ohne JS bleibt die Eingrenzung sichtbar; der Server verwirft sie ohne members:read/write/delete. */}
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){var f=document.getElementById('admin-permissions-form'),b=f.querySelector('[data-scope]');function u(){b.hidden=!f.querySelector('input[name=permissions]:checked:is([value="members:read"],[value="members:write"],[value="members:delete"])')}f.addEventListener('change',u);u()})()`,
        }}
      />
    </Layout>,
    status,
  );
}

adminRoutes.get("/permissions/new", guard, async (c) => {
  const copyFrom = c.req.query("copyFrom");
  if (copyFrom) {
    const [src] = await db.select().from(appRoles).where(eq(appRoles.id, copyFrom));
    if (!src) return c.notFound();
    const perms = await db
      .select()
      .from(appRolePermissions)
      .where(eq(appRolePermissions.roleId, copyFrom));
    return renderPermissionForm(c, {
      name: "",
      description: src.description ?? "",
      checked: new Set(perms.map((p) => p.permission)),
      scope: await loadScope(copyFrom),
    });
  }
  return renderPermissionForm(c, { name: "", description: "", checked: new Set() });
});

adminRoutes.get("/permissions/:id", guard, async (c) => {
  const id = c.req.param("id");
  const [role] = await db.select().from(appRoles).where(eq(appRoles.id, id));
  if (!role) return c.notFound();
  const perms = await db
    .select({ permission: appRolePermissions.permission })
    .from(appRolePermissions)
    .where(eq(appRolePermissions.roleId, id));
  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(userAppRoles)
    .where(eq(userAppRoles.roleId, id));
  const canDelete = !role.isProtected && cnt === 0;
  const owned = new Set(perms.map((p) => p.permission));
  const byResource = new Map<string, Permission[]>();
  for (const p of PERMISSIONS.filter((x) => owned.has(x)))
    byResource.set(p.split(":")[0], [...(byResource.get(p.split(":")[0]) ?? []), p]);
  const scope = await loadScope(id);
  const hasMemberRights = ["members:read", "members:write", "members:delete"].some((p) =>
    owned.has(p as Permission),
  );
  const remove = canDelete && (
    <>
      <HeaderAction
        icon="icon-[tabler--trash]"
        label={t("common.delete")}
        class="btn-outline btn-error"
        onclick={`document.getElementById('delete-perm-role-${id}').showModal()`}
      />
      <dialog id={`delete-perm-role-${id}`} class="modal">
        <div class="modal-box">
          <h3 class="font-bold text-lg">{t("admin.permissions.confirmDelete.title")}</h3>
          <p class="py-2 opacity-70">
            {t("admin.permissions.confirmDelete.body", { name: role.name })}
          </p>
          <div class="modal-action">
            <form method="dialog">
              <button class="btn">{t("common.cancel")}</button>
            </form>
            <form method="post" action={`/admin/permissions/${id}/delete`}>
              <button type="submit" class="btn btn-error">
                {t("common.delete")}
              </button>
            </form>
          </div>
        </div>
        <form method="dialog" class="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>
    </>
  );
  return c.html(
    <Layout title={role.name} user={c.get("user")}>
      <PageHeader
        title={
          <>
            {role.name}
            {role.isProtected && <SystemRoleBadge class="ml-3 align-middle" />}
          </>
        }
        backHref="/admin/permissions"
        actions={
          <DetailActions
            editHref={role.isProtected ? undefined : `/admin/permissions/${id}/edit`}
            remove={remove}
          />
        }
      />
      {role.isProtected && (
        <div class="alert alert-info mb-4 max-w-2xl">
          {t("admin.roles.systemRole")} – {t("admin.permissions.readOnlyHint")}
        </div>
      )}
      <ViewGrid>
        <ViewField label={t("admin.permissions.modal.descriptionLabel")} value={role.description} />
        <ViewField label={t("admin.permissions.view.people")} value={String(cnt)} />
        <div class="sm:col-span-2 flex flex-col gap-3">
          <div class="text-sm opacity-60">{t("admin.permissions.modal.permissionsLabel")}</div>
          {[...byResource].map(([resource, ps]) => (
            <div key={resource}>
              <div class="text-sm font-semibold mb-1">{RESOURCE_LABELS[resource] ?? resource}</div>
              <div class="flex flex-wrap gap-1">
                {ps.map((p) => (
                  <span key={p} class="badge badge-outline badge-sm whitespace-nowrap">
                    {PERMISSION_LABELS[p]}
                  </span>
                ))}
              </div>
              {resource === "members" && scope.length > 0 && hasMemberRights && (
                <div class="mt-2 flex flex-wrap items-center gap-1">
                  <span class="text-sm opacity-60 mr-1">
                    {t("admin.permissions.scope.legend")}:
                  </span>
                  {scope.map((s) => (
                    <StatusBadge key={s} status={s} />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </ViewGrid>
    </Layout>,
  );
});

adminRoutes.get("/permissions/:id/edit", guard, async (c) => {
  const id = c.req.param("id");
  const [role] = await db.select().from(appRoles).where(eq(appRoles.id, id));
  if (!role) return c.html("", HTTP_STATUS.NOT_FOUND);
  if (role.isProtected) return c.redirect(`/admin/permissions/${id}`); // Systemrollen sind nicht editierbar
  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(userAppRoles)
    .where(eq(userAppRoles.roleId, id));
  const perms = await db
    .select({ permission: appRolePermissions.permission })
    .from(appRolePermissions)
    .where(eq(appRolePermissions.roleId, id));
  return renderPermissionForm(c, {
    id,
    name: role.name,
    nameLocked: cnt > 0,
    description: role.description ?? "",
    checked: new Set(perms.map((p) => p.permission)),
    scope: await loadScope(id),
  });
});

async function loadScope(roleId: string): Promise<MemberStatus[]> {
  const [r] = await db
    .select()
    .from(appRoleMemberScopes)
    .where(eq(appRoleMemberScopes.roleId, roleId));
  return (r?.statuses ?? []) as MemberStatus[];
}

// Eine Zeile pro Rolle; leer = keine Eingrenzung (keine Zeile). Ohne members:*-Recht wird nichts gespeichert.
async function saveScope(roleId: string, body: Record<string, unknown>, permissions: Permission[]) {
  await db.delete(appRoleMemberScopes).where(eq(appRoleMemberScopes.roleId, roleId));
  const statuses = parseStatuses(body.memberScope);
  if (
    statuses.length &&
    permissions.some((p) => ["members:read", "members:write", "members:delete"].includes(p))
  ) {
    await db.insert(appRoleMemberScopes).values({ roleId, statuses });
  }
}

function parsePermissions(body: Record<string, unknown>): Permission[] {
  const raw = ([] as string[]).concat((body.permissions as string | string[] | undefined) ?? []);
  return raw.filter((p): p is Permission =>
    (ASSIGNABLE_PERMISSIONS as readonly string[]).includes(p),
  );
}

// POST /admin/permissions — create
adminRoutes.post("/permissions", guard, async (c) => {
  const body = await c.req.parseBody({ all: true });
  const name = String(body.name ?? "").trim();
  const description = String(body.description ?? "").trim() || null;
  const permissions = parsePermissions(body);

  const form = {
    name,
    description: String(body.description ?? "").trim(),
    checked: new Set(permissions),
    scope: parseStatuses(body.memberScope),
  };
  if (!name)
    return renderPermissionForm(
      c,
      { ...form, error: t("admin.permissions.flash.requiredName") },
      422,
    );
  if (permissions.length === 0)
    return renderPermissionForm(
      c,
      { ...form, error: t("admin.permissions.flash.requiredPermission") },
      422,
    );

  const id = crypto.randomUUID();
  await db.insert(appRoles).values({ id, name, description, isProtected: false });
  if (permissions.length > 0) {
    await db
      .insert(appRolePermissions)
      .values(permissions.map((permission) => ({ roleId: id, permission })));
  }
  await saveScope(id, body, permissions);

  setFlash(c, t("admin.permissions.flash.created", { name }), "success");
  return c.redirect(`/admin/permissions/${id}`);
});

// POST /admin/permissions/:id — update
adminRoutes.post("/permissions/:id", guard, async (c) => {
  const id = c.req.param("id");
  const [role] = await db.select().from(appRoles).where(eq(appRoles.id, id));
  if (!role || role.isProtected) return c.html("", HTTP_STATUS.NOT_FOUND);

  const body = await c.req.parseBody({ all: true });
  const permissions = parsePermissions(body);
  const description = String(body.description ?? "").trim() || null;
  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(userAppRoles)
    .where(eq(userAppRoles.roleId, id));

  const name = cnt === 0 ? String(body.name ?? "").trim() : role.name;
  const form = {
    id,
    name,
    nameLocked: cnt > 0,
    description: description ?? "",
    checked: new Set(permissions),
    scope: parseStatuses(body.memberScope),
  };
  if (!name)
    return renderPermissionForm(
      c,
      { ...form, error: t("admin.permissions.flash.requiredName") },
      422,
    );
  if (permissions.length === 0)
    return renderPermissionForm(
      c,
      { ...form, error: t("admin.permissions.flash.requiredPermission") },
      422,
    );
  const updates: { name?: string; description: string | null } = { description };
  if (cnt === 0) updates.name = name;
  await db.update(appRoles).set(updates).where(eq(appRoles.id, id));

  await db.delete(appRolePermissions).where(eq(appRolePermissions.roleId, id));
  if (permissions.length > 0) {
    await db
      .insert(appRolePermissions)
      .values(permissions.map((permission) => ({ roleId: id, permission })));
  }
  await saveScope(id, body, permissions);

  setFlash(c, t("admin.permissions.flash.saved"), "success");
  return c.redirect(`/admin/permissions/${id}`);
});

// POST /admin/permissions/:id/delete
adminRoutes.post("/permissions/:id/delete", guard, async (c) => {
  const id = c.req.param("id");
  const [role] = await db.select().from(appRoles).where(eq(appRoles.id, id));
  if (!role) return c.redirect("/admin/permissions");

  if (role.isProtected) {
    setFlash(c, t("admin.permissions.flash.protected"), "error");
    return c.redirect("/admin/permissions");
  }

  const [{ cnt }] = await db
    .select({ cnt: count() })
    .from(userAppRoles)
    .where(eq(userAppRoles.roleId, id));
  if (cnt > 0) {
    setFlash(c, t("admin.permissions.flash.hasAssignments"), "error");
    return c.redirect("/admin/permissions");
  }

  await clearDefaultRoleIfDeleted(id);
  await db.delete(appRoles).where(eq(appRoles.id, id));
  setFlash(c, t("admin.permissions.flash.deleted", { name: role.name }), "success");
  return c.redirect("/admin/permissions");
});

// ── /admin/config ─────────────────────────────────────────────────────────────
const CONFIG_DESCRIPTIONS: Record<string, string> = {
  ORG_NAME: t("admin.config.desc.ORG_NAME"),
  CHILDREN_AGE_LIMIT: t("admin.config.desc.CHILDREN_AGE_LIMIT"),
  YOUTH_AGE_LIMIT: t("admin.config.desc.YOUTH_AGE_LIMIT"),
  ACTIVE_AGE_LIMIT: t("admin.config.desc.ACTIVE_AGE_LIMIT"),
  ANNIVERSARY_CUTOFF: t("admin.config.desc.ANNIVERSARY_CUTOFF"),
  APP_TIMEZONE: t("admin.config.desc.APP_TIMEZONE"),
  EVENTS_PUBLIC_INDEXING: t("admin.config.desc.EVENTS_PUBLIC_INDEXING"),
  SESSION_LIFETIME: t("admin.config.desc.SESSION_LIFETIME"),
  ADMIN_PASSWORD_MIN_LENGTH: t("admin.config.desc.ADMIN_PASSWORD_MIN_LENGTH"),
};

adminRoutes.get("/config", guard, async (c) => {
  const user = c.get("user");
  const [settings, roles] = await Promise.all([
    getSettings(),
    db.select({ id: appRoles.id, name: appRoles.name }).from(appRoles).orderBy(asc(appRoles.name)),
  ]);
  const rows = [
    ...ENV_META.map(({ key, value }) => ({ key, writable: false as const, value: value ?? null })),
    ...SETTINGS.map((s) => ({
      key: s.key,
      writable: true as const,
      type: s.type,
      value: settings[s.key],
      options: "options" in s ? (s.options as readonly string[]) : [],
    })),
  ];
  return c.html(
    <Layout title={t("admin.config.title")} user={user}>
      <div class="max-w-4xl mx-auto">
        <PageHeader
          title={t("admin.config.title")}
          actions={
            <HeaderAction
              variant="primary"
              icon="icon-[tabler--check]"
              label={t("admin.config.save")}
              form="config-form"
              class="btn-primary"
              attrs={{ id: "config-save", disabled: "" }}
            />
          }
        />
        <form method="post" action="/admin/config" id="config-form">
          <div class="filter-bar flex flex-wrap items-center gap-2 mb-4">
            <PageSearch client id="config-search" label={t("admin.config.title")} />
            <label class="label cursor-pointer gap-2">
              <input type="checkbox" id="config-filter" class="toggle toggle-sm" />
              <span class="text-sm">{t("admin.config.filter.writable")}</span>
            </label>
          </div>
          <div class="overflow-x-auto">
            <table class="table table-zebra w-full">
              <thead>
                <tr>
                  <th>{t("admin.config.table.variable")}</th>
                  <th>{t("admin.config.table.value")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr data-config-row data-writable={r.writable ? "1" : "0"}>
                    <td>
                      <span class="font-mono text-sm">{r.key}</span>
                      <p class="text-sm text-base-content/50 mt-0.5">
                        {CONFIG_DESCRIPTIONS[r.key] ?? t(`admin.config.desc.${r.key}` as never)}
                      </p>
                    </td>
                    <td class="font-mono text-sm">
                      {!r.writable ? (
                        (r.key === "ERROR_TRACKER_URL" || r.key === "OBSERVABILITY_URL") &&
                        r.value ? (
                          <a
                            href={String(r.value)}
                            target="_blank"
                            rel="noopener noreferrer"
                            class="link link-primary"
                          >
                            {r.value}
                          </a>
                        ) : (
                          (r.value ?? <span class="opacity-40">—</span>)
                        )
                      ) : r.type === "boolean" ? (
                        <input
                          type="checkbox"
                          class="toggle"
                          name={r.key}
                          value="1"
                          checked={r.value === "true"}
                        />
                      ) : r.type === "number" ? (
                        <input
                          type="number"
                          min="1"
                          class="input input-sm"
                          name={r.key}
                          value={r.value}
                        />
                      ) : r.type === "select" ? (
                        <select name={r.key} class="select select-sm">
                          {r.options.map((o) => (
                            <option value={o} selected={o === r.value}>
                              {t(`admin.config.option.${r.key}.${o}` as never)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <select name={r.key} class="select-sm">
                          <option value="">{t("admin.config.noRole")}</option>
                          {roles.map((role) => (
                            <option value={role.id} selected={role.id === r.value}>
                              {role.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </form>
        <script
          dangerouslySetInnerHTML={{
            __html: `(() => {
  const form = document.getElementById('config-form');
  const save = document.getElementById('config-save');
  const search = document.getElementById('config-search');
  const filter = document.getElementById('config-filter');
  const snap = () => new URLSearchParams(new FormData(form)).toString();
  const initial = snap();
  const refreshSave = () => { save.disabled = snap() === initial; };
  form.addEventListener('input', refreshSave);
  form.addEventListener('change', refreshSave);
  const apply = () => {
    const q = search.value.trim().toLowerCase();
    document.querySelectorAll('[data-config-row]').forEach((tr) => {
      const hideW = filter.checked && tr.dataset.writable !== '1';
      tr.hidden = hideW || (q && !tr.textContent.toLowerCase().includes(q));
    });
  };
  search.addEventListener('input', apply);
  filter.addEventListener('change', apply);
  search.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
})();`,
          }}
        />
      </div>
    </Layout>,
  );
});

// POST /admin/config — save writable settings (env rows are read-only)
adminRoutes.post("/config", guard, async (c) => {
  const body = await c.req.parseBody();
  const result = await parseSettingsForm(body, checkRole);
  if ("error" in result) {
    setFlash(c, t(`admin.config.flash.${result.error}` as never), "error");
    return c.redirect("/admin/config");
  }
  for (const s of SETTINGS) await setSetting(s.key, result.values[s.key]);
  setFlash(c, t("admin.config.flash.saved"), "success");
  return c.redirect("/admin/config");
});
