import { isOptedOut, saveTopicPrefs, setEventMailsEnabled, topicPrefs } from "../lib/event-mail.js";
import { Menu } from "../components/menu.js";
import { RowLink, rowClick } from "../components/row-link.js";
import { TopicPrefs } from "../components/topic-prefs.js";
import { RowAction } from "../components/row-action.js";
import type { Context } from "hono";
import { AddressFields, AddressView } from "../components/address.js";
import { EmailField, Field, PhoneField, ViewField, ViewGrid } from "../components/field.js";
import { Hono } from "hono";
import { setCookie } from "hono/cookie";
import { eq, and, asc, isNull, getTableColumns } from "drizzle-orm";
import * as XLSX from "xlsx";
import { db } from "../db/index.js";
import {
  members,
  persons,
  memberRoles,
  memberRoleTypes,
  memberRoleAssignments,
  applications,
  applicationGuardians,
  donors,
  inventoryItemAssignments,
  lendingLoans,
} from "../db/schema/index.js";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { ClickToEditHint, Layout } from "../components/layout.js";
import { Section } from "../components/section.js";
import { HelpLink } from "../components/help-link.js";
import { Icon } from "../components/icon.js";
import { StatusBadge, STATUS_LABELS } from "../components/status-badge.js";
import { ReturnToField } from "../components/return-to-field.js";
import { returnToOf, withReturnTo } from "../lib/return-to.js";
import {
  ActionContent,
  DetailActions,
  FormActions,
  HeaderAction,
  PageHeader,
} from "../components/page-header.js";
import { StatusReasonPopover } from "../components/status-reason-popover.js";
import { RolePopover } from "../components/role-popover.js";
import { RoleChip, sortRoleItems, type RoleItem } from "../components/role-chip.js";
import { memberStatus, explainMember } from "../lib/member-status.js";
import {
  AGE_GROUPS,
  ageGroupOf,
  ageLimitDate,
  isFormer,
  type AgeGroup,
  type MemberStatus,
} from "../lib/status.js";
import { setFlash } from "../lib/flash.js";
import { createMember, updateMember } from "../lib/members-store.js";
import { FilterDialog } from "../components/filter-dialog.js";
import { PageSearch } from "../components/page-search.js";
import { parsePagination, buildListUrl, PAGE_SIZE_OPTIONS } from "../lib/list-query.js";
import { formatDate } from "../lib/format.js";
import { parseGender, trimmed } from "../lib/forms.js";
import { ASSIGNMENT_NOTE_MAX_LENGTH } from "../lib/constants.js";
import { env } from "../env.js";
import { inScope, type StatusScope } from "../lib/member-scope.js";
import { Pager } from "../components/pager.js";
import { t } from "../i18n/index.js";
import { formatIban, isValidIban, normalizeIban } from "../lib/iban.js";
import { sendMail } from "../lib/mail.js";
import { buildVars } from "../lib/mail-templates.js";
import { TrainingSection, sortRecords, selectRecords, renderTraining } from "./training.js";
import { rolesPage } from "./roles.js";
import { TitleSwitch } from "../components/title-switch.js";
import { trainingRecords } from "../db/schema/index.js";

import {
  ApplicationFormSettings,
  ApplicationLinkRows,
  ApplicationLinks,
} from "../components/application-links.js";
import { loadApplicationForms } from "../lib/application-forms.js";
import { withSpan } from "../lib/span.js";
import { StatCard, StatGrid } from "../components/stat-card.js";
import { StatsBar, SummaryBadge } from "../components/stats-bar.js";
export const memberRoutes = new Hono<{ Variables: Variables }>();

// ── Types ────────────────────────────────────────────────────────────────────

type Person = typeof persons.$inferSelect;
type MemberRow = typeof members.$inferSelect;
// birthDate is nullable in `persons` and optional for a member too (sometimes unknown); such
// members are flagged in the list and detail view (BirthDateMissingBadge).
type Member = Omit<Person, "id" | "birthDate"> & MemberRow & { birthDate: string | null };
type Role = typeof memberRoles.$inferSelect & { typeName?: string };

// Sorted by (type.sort_order, role.sort_order); typeName feeds tabs and filter groups.
export function fetchRoles(): Promise<Role[]> {
  return db
    .select({ ...getTableColumns(memberRoles), typeName: memberRoleTypes.name })
    .from(memberRoles)
    .innerJoin(memberRoleTypes, eq(memberRoleTypes.id, memberRoles.typeId))
    .orderBy(asc(memberRoleTypes.sortOrder), asc(memberRoles.sortOrder));
}
type Assignment = typeof memberRoleAssignments.$inferSelect & { role: Role };
type RequestRow = typeof applications.$inferSelect & { person: Person };
type MemberWithStatus = Member & { assignments: Assignment[]; status: MemberStatus };

// ── DB helpers ───────────────────────────────────────────────────────────────

// ponytail: search filters in JS, not SQL — Drizzle's relational query API can't
// filter the base table by a `with` relation's columns, and the full list is
// already loaded into memory for stats/sort/pagination either way.
export async function fetchMembersWithStatus(search?: string): Promise<MemberWithStatus[]> {
  const rows = await db.query.members.findMany({
    with: { person: true, assignments: { with: { role: true } } },
  });

  const all = rows.map(({ person, ...m }) => {
    const member = { ...(person as Person), ...m } as Member;
    return {
      ...member,
      assignments: m.assignments,
      status: memberStatus(member, member.birthDate, m.assignments),
    };
  });

  if (!search) return all;
  const needle = search.toLowerCase();
  return all.filter(
    (m) => m.lastName.toLowerCase().includes(needle) || m.firstName.toLowerCase().includes(needle),
  );
}

async function fetchMember(id: string): Promise<MemberWithStatus | null> {
  const row = await db.query.members.findFirst({
    where: eq(members.id, id),
    with: { person: true, assignments: { with: { role: true } } },
  });
  if (!row) return null;
  const { person, ...m } = row;
  const member = { ...(person as Person), ...m } as Member;
  return {
    ...member,
    assignments: m.assignments,
    status: memberStatus(member, member.birthDate, m.assignments),
  };
}

// Rollen-Eingrenzung (members:*): außerhalb des Bereichs → null (Aufrufer antwortet 404, verrät keine Existenz).
async function fetchScoped(
  c: Context<{ Variables: Variables }>,
  id: string,
  kind: "read" | "write" | "delete",
): Promise<MemberWithStatus | null> {
  const m = await fetchMember(id);
  return m && inScope(c.get("user").memberScope?.[kind], m.status) ? m : null;
}

// Deleting a member also erases its person record (see backlog 19_Mitglieder-loeschen.md),
// but that record may still be needed elsewhere — donations carry retention duties of
// their own, and applications are a separate workflow. Block rather than cascade.
export type PersonBlockingLink = "donor" | "application" | "loan" | null;

async function findPersonBlockingLink(personId: string): Promise<PersonBlockingLink> {
  const [donorRow] = await db
    .select({ id: donors.id })
    .from(donors)
    .where(eq(donors.personId, personId));
  if (donorRow) return "donor";
  const [applicationRow] = await db
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.personId, personId));
  if (applicationRow) return "application";
  const [guardianRow] = await db
    .select({ id: applicationGuardians.id })
    .from(applicationGuardians)
    .where(eq(applicationGuardians.personId, personId));
  if (guardianRow) return "application";
  const [loanRow] = await db
    .select({ id: lendingLoans.id })
    .from(lendingLoans)
    .where(eq(lendingLoans.borrowerPersonId, personId));
  if (loanRow) return "loan";
  return null;
}

// Not a blocking link (the assignment row is cascade-deleted, the inventory item
// itself survives and just loses this assignment) — just an informational count
// for the delete confirmation.
async function countAssignedInventoryItems(memberId: string): Promise<number> {
  const rows = await db
    .select({ quantity: inventoryItemAssignments.quantity })
    .from(inventoryItemAssignments)
    .where(eq(inventoryItemAssignments.memberId, memberId));
  return rows.reduce((sum, r) => sum + r.quantity, 0);
}

// ── Sort / filter helpers ────────────────────────────────────────────────────

type SortKey = "lastName" | "birthDate" | "entryDate";
const DATE_SORT_KEYS: SortKey[] = ["birthDate", "entryDate"];

export function sortMembers(
  list: MemberWithStatus[],
  sort: SortKey,
  dir: "asc" | "desc",
): MemberWithStatus[] {
  return [...list].sort((a, b) => {
    // Ohne Geburtsdatum immer zuerst (sichtbar markiert), damit es nachgetragen wird.
    if (sort === "birthDate" && !a.birthDate !== !b.birthDate) return a.birthDate ? 1 : -1;
    let cmp = 0;
    if (sort === "lastName") {
      cmp = a.lastName.localeCompare(b.lastName, "de");
    } else {
      cmp = (a[sort] ?? "").localeCompare(b[sort] ?? "");
    }
    if (cmp === 0) cmp = a.lastName.localeCompare(b.lastName, "de");
    if (cmp === 0) cmp = a.firstName.localeCompare(b.firstName, "de");
    return dir === "asc" ? cmp : -cmp;
  });
}

// ── Flash cookie helpers ─────────────────────────────────────────────────────

// ── JSX components ───────────────────────────────────────────────────────────

// Badge mit Platzhalter: ändert die Bearbeitung den Status, liegt das neue Badge leicht versetzt über dem gespeicherten.
function StatusBadgeSlot({
  saved,
  next,
  oob,
}: {
  saved: MemberStatus;
  next?: MemberStatus;
  oob?: boolean;
}) {
  const changed = !!next && next !== saved;
  return (
    <span
      id="status-badge-slot"
      class="relative inline-block"
      hx-swap-oob={oob ? "true" : undefined}
    >
      <span class={changed ? "opacity-40" : ""}>
        <StatusBadge status={saved} />
      </span>
      {changed && (
        <span
          class="absolute left-1/2 top-3/4 inline-flex rounded-full ring-2 ring-warning shadow-[0_0_8px_var(--color-warning)]"
          aria-live="polite"
        >
          <span class="sr-only">{t("members.form.statusBecomes")} </span>
          <StatusBadge status={next} />
        </span>
      )}
    </span>
  );
}

// Der Pfeil ist nur Optik (aria-hidden); den Zustand meldet aria-sort am <th> (ariaSort).
export function SortIcon<T extends string>({
  col,
  active,
  dir,
}: {
  col: T;
  active: T;
  dir: "asc" | "desc";
}) {
  if (col !== active)
    return (
      <span class="opacity-30 ml-1" aria-hidden="true">
        ↕
      </span>
    );
  return (
    <span class="ml-1" aria-hidden="true">
      {dir === "asc" ? "↑" : "↓"}
    </span>
  );
}

/** Wert für `aria-sort` am <th>; nur die sortierte Spalte setzt ihn (sonst weggelassen). */
export function ariaSort<T extends string>(
  col: T,
  active: T,
  dir: "asc" | "desc",
): "ascending" | "descending" | undefined {
  return col !== active ? undefined : dir === "asc" ? "ascending" : "descending";
}

async function countOpenRequests() {
  return (
    await db
      .select({ id: applications.id })
      .from(applications)
      .where(eq(applications.status, "open"))
  ).length;
}

function genderBreakdown(c: { m: number; w: number; o: number }) {
  const g = (
    n: number,
    icon: "icon-[tabler--gender-male]" | "icon-[tabler--gender-female]",
    label: string,
  ) => (
    <span class="inline-flex items-center gap-0.5" title={label}>
      {n}
      <Icon name={icon} class="w-4 h-4" />
      <span class="sr-only">{label}</span>
    </span>
  );
  return (
    <>
      {c.m > 0 && g(c.m, "icon-[tabler--gender-male]", t("members.form.genderMale"))}
      {c.w > 0 && g(c.w, "icon-[tabler--gender-female]", t("members.form.genderFemale"))}
      {c.o > 0 && <span>{c.o} o.A.</span>}
    </>
  );
}

// Kachel-Filter (status/age) wie in den Links; Reihenfolge egal.
const TILE_FILTERS = {
  requested: { status: ["requested"], age: [] },
  activeAll: { status: ["active"], age: [] },
  active: { status: ["active"], age: ["adult", "senior"] },
  passive: { status: ["passive"], age: [] },
  supporting: { status: ["supporting"], age: [] },
  youth: { status: ["active"], age: ["youth"] },
  children: { status: ["active"], age: ["children"] },
  former: { status: ["left", "deceased"], age: [] },
} as const;
const sameSet = (a: readonly string[], b: readonly string[]) =>
  new Set(a).size === new Set(b).size && a.every((x) => b.includes(x));

// current: Roh-Filter der Liste (status = URL-Parameter); ohne Treffer oder bei Suche/Rolle keine Hervorhebung.
export function StatsCards({
  all,
  openRequests = null,
  current,
}: {
  all: MemberWithStatus[];
  openRequests?: number | null;
  current?: { status: string[]; age: string[]; narrowed: boolean };
}) {
  const hits =
    current && !current.narrowed
      ? (Object.keys(TILE_FILTERS) as (keyof typeof TILE_FILTERS)[]).filter(
          (k) =>
            sameSet(TILE_FILTERS[k].status, current.status) &&
            sameSet(TILE_FILTERS[k].age, current.age),
        )
      : [];
  const sel = hits.length === 1 ? hits[0] : undefined;
  // Ausgewählte Kachel: Klick hebt den Filter auf.
  const sx = (k: keyof typeof TILE_FILTERS) =>
    sel === k ? { selected: true, href: "/members" } : {};
  const counts = {
    active: 0,
    passive: 0,
    supporting: 0,
    children: 0,
    youth: 0,
    left: 0,
    deceased: 0,
  };
  const genderCount = (status: "active" | "children" | "youth") => {
    const subset = all.filter((m) => m.status === status);
    return {
      m: subset.filter((m) => m.gender === "male").length,
      w: subset.filter((m) => m.gender === "female").length,
      o: subset.filter((m) => !m.gender).length,
    };
  };

  for (const m of all) counts[m.status]++;
  // Nur klickbar, wenn die Kachel etwas zählt.
  const link = (query: string, n: number) =>
    n > 0 ? { href: `/members?${query}`, link: "filter" as const } : {};
  const active = genderCount("active");
  const youth = genderCount("youth");
  const children = genderCount("children");

  return (
    <>
      <StatsBar
        storageKey="members_statsVisible"
        summary={
          <>
            {openRequests ? (
              <SummaryBadge tone="badge-warning">
                {openRequests} {t("members.stats.requested")}
              </SummaryBadge>
            ) : null}
            <SummaryBadge tone="badge-success">
              {counts.active + counts.youth + counts.children} {t("members.stats.activeAll")}
            </SummaryBadge>
            <SummaryBadge tone="badge-soft badge-success" tier={4}>
              {counts.active} {t("members.stats.activeShort", { age: env.YOUTH_AGE_LIMIT })}
            </SummaryBadge>
            <SummaryBadge tone="badge-soft badge-secondary" tier={3}>
              {counts.youth} {t("members.stats.youth")}
            </SummaryBadge>
            <SummaryBadge tone="badge-soft badge-info" tier={3}>
              {counts.children} {t("members.stats.children")}
            </SummaryBadge>
            <SummaryBadge tone="badge-soft" tier={2}>
              {counts.passive} {t("members.stats.passive")}
            </SummaryBadge>
            <SummaryBadge tone="badge-primary badge-soft" tier={openRequests ? 1 : 0}>
              {counts.supporting} {t("members.stats.supporting")}
            </SummaryBadge>
            <SummaryBadge tone="badge-ghost" tier={4}>
              {counts.left + counts.deceased} {t("members.stats.former")}
            </SummaryBadge>
          </>
        }
      >
        <StatGrid
          id="members-stats"
          cols={openRequests ? 8 : 7}
          class={openRequests ? "pt-3" : undefined}
        >
          {openRequests ? (
            <StatCard
              label={t("members.stats.requested")}
              value={openRequests}
              tone="text-warning font-bold"
              href="/members?status=requested"
              link="filter"
              highlight
              {...sx("requested")}
            />
          ) : null}
          <StatCard
            label={t("members.stats.activeAll")}
            value={counts.active + counts.youth + counts.children}
            tone="text-base-content"
            inline
            accent="border-t-4 border-success"
            {...link("status=active", counts.active + counts.youth + counts.children)}
            {...sx("activeAll")}
          >
            <div class="stat-desc text-sm flex gap-x-2">
              {genderBreakdown({
                m: active.m + youth.m + children.m,
                w: active.w + youth.w + children.w,
                o: active.o + youth.o + children.o,
              })}
            </div>
          </StatCard>
          <StatCard
            label={t("members.stats.active", { age: env.YOUTH_AGE_LIMIT })}
            value={counts.active}
            tone="text-success"
            inline
            accent="border-t-4 border-success/30"
            {...link("status=active&age=adult&age=senior", counts.active)}
            {...sx("active")}
          >
            <div class="stat-desc text-sm flex gap-x-2">{genderBreakdown(active)}</div>
          </StatCard>
          <StatCard
            label={t("members.stats.youth")}
            value={counts.youth}
            tone="text-secondary"
            inline
            accent="border-t-4 border-success/30"
            {...link("status=active&age=youth", counts.youth)}
            {...sx("youth")}
          >
            <div class="stat-desc text-sm flex gap-x-2">{genderBreakdown(youth)}</div>
          </StatCard>
          <StatCard
            label={t("members.stats.children")}
            value={counts.children}
            tone="text-info"
            inline
            accent="border-t-4 border-success/30"
            {...link("status=active&age=children", counts.children)}
            {...sx("children")}
          >
            <div class="stat-desc text-sm flex gap-x-2">{genderBreakdown(children)}</div>
          </StatCard>
          <StatCard
            label={t("members.stats.passive")}
            value={counts.passive}
            {...link("status=passive", counts.passive)}
            {...sx("passive")}
          />
          <StatCard
            label={t("members.stats.supporting")}
            value={counts.supporting}
            tone="text-primary"
            {...link("status=supporting", counts.supporting)}
            {...sx("supporting")}
          />
          <StatCard
            label={t("members.stats.former")}
            value={counts.left + counts.deceased}
            tone="text-base-content/40"
            inline
            {...link("status=left&status=deceased", counts.left + counts.deceased)}
            {...sx("former")}
          >
            <div class="stat-desc text-sm flex gap-x-2">
              {counts.left > 0 && (
                <span class="inline-flex items-center gap-1" title={t("members.stats.formerLeft")}>
                  {counts.left} <Icon name="icon-[tabler--logout]" class="w-3.5 h-3.5" />
                </span>
              )}
              {counts.deceased > 0 && (
                <span
                  class="inline-flex items-center gap-1"
                  title={t("members.stats.formerDeceased")}
                >
                  {counts.deceased} <Icon name="icon-[tabler--cross]" class="w-3.5 h-3.5" />
                </span>
              )}
            </div>
          </StatCard>
        </StatGrid>
      </StatsBar>
    </>
  );
}

export function MembersTable({
  items,
  requests = [],
  sort,
  dir,
  page,
  pageSize,
  totalPages,
  totalCount,
  search,
  statusFilter,
  roleFilter,
  ageFilter,
}: {
  items: MemberWithStatus[];
  // Offene Anträge (wie offene Verleih-Anfragen): stehen auf Seite 1 über den Mitgliedern.
  requests?: RequestRow[];
  sort: SortKey;
  dir: "asc" | "desc";
  page: number;
  pageSize: number;
  totalPages: number;
  totalCount: number;
  search: string;
  statusFilter: string[];
  roleFilter: string[];
  ageFilter: AgeGroup[];
  isEditor: boolean;
}) {
  const currentState = {
    search,
    status: statusFilter,
    role: roleFilter,
    age: ageFilter,
    sort,
    sort_dir: dir,
    page,
    pageSize,
  };

  function sortUrl(col: SortKey) {
    const defaultDir = DATE_SORT_KEYS.includes(col) ? "desc" : "asc";
    const newDir = sort === col ? (dir === "asc" ? "desc" : "asc") : defaultDir;
    return buildListUrl("/members", currentState, { sort: col, sort_dir: newDir, page: 1 });
  }

  function pageUrl(p: number) {
    return buildListUrl("/members", currentState, { page: p });
  }

  const openRoles = (m: MemberWithStatus) =>
    sortRoleItems(m.assignments.filter((a) => !a.to).map(toRoleItem));

  return (
    <div id="members-results">
      {items.length === 0 && requests.length === 0 ? (
        <p class="text-center opacity-50 py-8">{t("members.table.empty")}</p>
      ) : (
        <div>
          <ClickToEditHint />
          <table class="table table-zebra table-cards w-full">
            <thead>
              <tr>
                <th aria-sort={ariaSort("lastName", sort, dir)}>
                  <a href={sortUrl("lastName")} class="link link-hover">
                    {t("members.table.lastName")}{" "}
                    <SortIcon col="lastName" active={sort} dir={dir} />
                  </a>
                </th>
                <th>{t("members.table.firstName")}</th>
                <th class="hidden xl:table-cell" aria-sort={ariaSort("birthDate", sort, dir)}>
                  <a href={sortUrl("birthDate")} class="link link-hover">
                    {t("members.table.birthDate")}{" "}
                    <SortIcon col="birthDate" active={sort} dir={dir} />
                  </a>
                </th>
                <th class="hidden lg:table-cell" aria-sort={ariaSort("entryDate", sort, dir)}>
                  <a href={sortUrl("entryDate")} class="link link-hover">
                    {t("members.table.entryDate")}{" "}
                    <SortIcon col="entryDate" active={sort} dir={dir} />
                  </a>
                </th>
                <th class="hidden md:table-cell">{t("members.table.roles")}</th>
                <th>{t("members.table.status")}</th>
              </tr>
            </thead>
            <tbody>
              {page === 1 &&
                requests.map((a) => (
                  <tr
                    key={a.id}
                    class="cursor-pointer hover bg-warning/10! max-md:grid-cols-[1fr_auto] max-md:border-l-4! max-md:border-l-warning!"
                    onclick={rowClick(`/applications/${a.id}`, true)}
                  >
                    <td class="font-medium border-l-4 border-l-warning max-md:col-start-1 max-md:row-start-1 max-md:font-semibold">
                      <span class="max-md:flex max-md:flex-wrap max-md:gap-x-1.5 max-md:min-w-0">
                        <RowLink href={`/applications/${a.id}`} ret>
                          {a.person.lastName}
                        </RowLink>
                        <span class="md:hidden font-normal opacity-70">{a.person.firstName}</span>
                      </span>
                    </td>
                    <td class="max-md:hidden!">{a.person.firstName}</td>
                    <td
                      data-label={t("members.table.birthDate")}
                      data-empty={!a.person.birthDate || undefined}
                      class="hidden xl:table-cell max-md:col-span-2"
                    >
                      {formatDate(a.person.birthDate)}
                    </td>
                    <td class="hidden lg:table-cell"></td>
                    <td class="hidden md:table-cell"></td>
                    <td class="max-md:col-start-2 max-md:row-start-1">
                      <span class="badge badge-sm badge-warning badge-outline">
                        {t("members.status.requested")}
                      </span>
                    </td>
                  </tr>
                ))}
              {items.map((m) => (
                <tr
                  key={m.id}
                  class={`cursor-pointer hover max-md:grid-cols-[1fr_auto] ${m.birthDate ? "" : "row-missing max-md:border-accent!"} ${m.status === "active" ? "max-md:border-l-4! max-md:border-l-success!" : m.status === "youth" ? "max-md:border-l-4! max-md:border-l-secondary!" : m.status === "children" ? "max-md:border-l-4! max-md:border-l-info!" : ""}`}
                  onclick={rowClick(`/members/${m.id}`, true)}
                >
                  <td
                    class={`font-medium md:border-l-4 ${m.status === "active" ? "md:border-l-success" : m.status === "youth" ? "md:border-l-secondary" : m.status === "children" ? "md:border-l-info" : "md:border-l-transparent"} max-md:col-start-1 max-md:row-start-1 max-md:font-semibold`}
                  >
                    <span class="max-md:flex max-md:flex-wrap max-md:gap-x-1.5 max-md:min-w-0">
                      <RowLink href={`/members/${m.id}`} ret>
                        {m.lastName}
                      </RowLink>
                      <span class="md:hidden font-normal opacity-70">{m.firstName}</span>
                      {!m.birthDate && (
                        <span class="ml-2 max-md:ml-0">
                          <BirthDateMissingBadge />
                        </span>
                      )}
                    </span>
                  </td>
                  <td class="max-md:hidden!">{m.firstName}</td>
                  <td
                    data-label={t("members.table.birthDate")}
                    data-empty={!m.birthDate || undefined}
                    class="hidden xl:table-cell max-md:col-span-2"
                  >
                    {formatDate(m.birthDate)}
                  </td>
                  <td
                    data-label={t("members.table.entryDate")}
                    data-empty={!m.entryDate || undefined}
                    class="hidden lg:table-cell max-md:col-span-2"
                  >
                    {formatDate(m.entryDate)}
                  </td>
                  <td
                    data-label={t("members.table.roles")}
                    data-empty={openRoles(m).length === 0 || undefined}
                    class="hidden md:table-cell max-md:col-span-2"
                  >
                    {(() => {
                      const roles = openRoles(m);
                      return (
                        <div class="flex flex-nowrap gap-1 items-center">
                          {roles.length === 1 ? (
                            <RoleChip item={roles[0]} class="badge-sm whitespace-nowrap" />
                          ) : (
                            roles.length > 1 && (
                              <RolePopover
                                roles={roles}
                                label={t("members.table.roleCount", { count: roles.length })}
                              />
                            )
                          )}
                        </div>
                      );
                    })()}
                  </td>
                  <td class="max-md:col-start-2 max-md:row-start-1">
                    <StatusBadge status={m.status} compact />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pager
        countLabel={t("members.table.count", { count: totalCount })}
        page={page}
        totalPages={totalPages}
        pageUrl={pageUrl}
        pageSize={pageSize}
        pageSizeOptions={PAGE_SIZE_OPTIONS}
        pageSizeStorageKey="members_pageSize"
      />
    </div>
  );
}

function roleTypeTabs(roles: Role[]) {
  const seen = new Map<string, { id: string; name: string }>();
  for (const r of roles)
    if (!seen.has(r.typeId)) seen.set(r.typeId, { id: r.typeId, name: r.typeName ?? "" });
  return [...seen.values()];
}

// Umbrüche werden als \n gespeichert (\r\n → \n), damit der Zähler im Browser und das Limit hier gleich zählen.
const normalizeNote = (v?: string) =>
  v?.replace(/\r\n?/g, "\n").trim().slice(0, ASSIGNMENT_NOTE_MAX_LENGTH) || null;
// Einzeilige Darstellung (Badge, Klammer-Label, Export): Umbrüche werden zu Leerzeichen.
const singleLine = (v: string) => v.replace(/\s*\n\s*/g, " ");
const roleLabel = (title: string, note?: string | null) =>
  note ? `${title} (${singleLine(note)})` : title;

type AssignmentRowData = {
  id: string;
  roleId: string;
  roleTitle: string;
  grantsActive: boolean;
  from: string | null;
  to: string | null;
  note: string | null;
  idx?: string;
};

const toRoleItem = (a: Assignment): RoleItem => ({
  label: roleLabel(a.role.title, a.note),
  active: a.role.grantsActiveStatus,
  fromMissing: !a.from,
});
const toRowData = (a: Assignment): AssignmentRowData => ({
  id: a.id,
  roleId: a.memberRoleId,
  roleTitle: a.role.title,
  grantsActive: a.role.grantsActiveStatus,
  from: a.from,
  to: a.to,
  note: a.note,
});
// Offene (ohne „bis“) zuerst, danach „von“ absteigend.
const sortRows = (rows: AssignmentRowData[]) =>
  [...rows].sort(
    (a, b) => (a.to ? 1 : 0) - (b.to ? 1 : 0) || (b.from ?? "").localeCompare(a.from ?? ""),
  );

const ADD_CLICK =
  "if(event.detail.successful){var d=document.getElementById('assignment-modal');d.showModal();if(matchMedia('(pointer:coarse)').matches&&document.activeElement)document.activeElement.blur();setTimeout(function(){var f=d.querySelector('.role-picker-search');if(f&&!matchMedia('(pointer:coarse)').matches)f.focus()},50)}";

// Hinweisband über der Liste: die Spalte "Geburtsdatum" gibt es erst ab xl, die Lücke muss aber bei jeder Breite auffindbar sein.
export function MissingBirthDateBand({ count }: { count: number }) {
  return (
    <div
      class="mb-3 flex items-center gap-2 rounded-box border border-accent/60 bg-accent/10 px-3 py-2 text-sm"
      role="status"
    >
      <Icon name="icon-[tabler--alert-triangle]" class="h-4 w-4 shrink-0 text-accent" />
      <span class="min-w-0">
        <b class="font-semibold">
          {t(count === 1 ? "members.birthDate.band.one" : "members.birthDate.band.many", { count })}
        </b>
        <span class="max-md:hidden"> {t("members.birthDate.band.hint")}</span>
      </span>
      <a href="/members?age=unknown" class="link link-primary ml-auto whitespace-nowrap">
        {t("members.birthDate.band.show")}
      </a>
    </div>
  );
}

export function BirthDateMissingBadge() {
  // Türkis (accent) = fehlende Pflicht-Info in einer Liste; Gelb (warning) bleibt offenen Aufgaben (z. B. Antrag offen) vorbehalten.
  return (
    <span
      class="badge badge-accent badge-sm whitespace-nowrap gap-1"
      title={t("members.birthDate.missingHint")}
    >
      <Icon name="icon-[tabler--alert-triangle]" class="h-3 w-3 shrink-0" />
      {t("members.birthDate.missing")}
    </span>
  );
}

export function FromMissingBadge() {
  return (
    <span class="badge badge-warning badge-sm" title={t("members.assignment.fromMissingHint")}>
      {t("members.assignment.fromMissing")}
    </span>
  );
}

// Eine Zeile der read-only Tabelle. Neuanlage (kein memberId): Werte stecken als Hidden-Inputs im Hauptformular.
function AssignmentRow({
  r,
  memberId,
  index,
  readOnly,
}: {
  r: AssignmentRowData;
  memberId?: string;
  index?: string;
  readOnly?: boolean;
}) {
  return (
    <>
      <tr>
        <td>
          {!memberId && (
            <>
              <input type="hidden" name="assignment_idx[]" value={index} />
              <input type="hidden" name="assignment_id[]" value="" />
              <input type="hidden" name="assignment_role[]" value={r.roleId} />
              <input type="hidden" name="assignment_from[]" value={r.from ?? ""} />
              <input type="hidden" name="assignment_to[]" value={r.to ?? ""} />
              <input type="hidden" name="assignment_note[]" value={r.note ?? ""} />
            </>
          )}
          {r.roleTitle}
        </td>
        <td class="assignment-from" data-label={t("members.form.from")}>
          {r.from ? formatDate(r.from) : r.grantsActive ? <FromMissingBadge /> : ""}
        </td>
        <td data-label={t("members.form.to")} data-empty={!r.to || undefined}>
          {r.to ? formatDate(r.to) : ""}
        </td>
        <td
          class="whitespace-pre-line"
          data-label={t("members.form.note")}
          data-empty={!r.note || undefined}
        >
          {r.note}
        </td>
        <td class="text-right whitespace-nowrap">
          {!readOnly && memberId && (
            <>
              <RowAction
                icon="icon-[tabler--pencil]"
                label={t("common.edit")}
                attrs={{
                  "hx-get": `/members/${memberId}/assignments/${r.id}/edit`,
                  "hx-target": "#assignment-modal-body",
                  "hx-swap": "innerHTML",
                  "hx-on::after-request": ADD_CLICK,
                }}
              />
              <RowAction
                icon="icon-[tabler--trash]"
                label={t("common.delete")}
                class="btn-outline btn-error"
                attrs={{
                  "hx-post": `/members/${memberId}/assignments/${r.id}/delete`,
                  "hx-confirm": t("members.assignment.confirmDelete"),
                  "hx-target": "#assignments-box",
                  "hx-swap": "outerHTML",
                }}
              />
            </>
          )}
          {!readOnly && !memberId && (
            <RowAction
              icon="icon-[tabler--trash]"
              label={t("common.delete")}
              class="btn-outline btn-error"
              onclick="var f=this.closest('form'),tr=this.closest('tr');tr.nextElementSibling.remove();tr.remove();f.dispatchEvent(new Event('change',{bubbles:true}))"
            />
          )}
        </td>
      </tr>
      {!memberId && (
        <tr class="border-0">
          <td colSpan={5} class="p-0">
            <div id={`role-hint-${index}`} />
          </td>
        </tr>
      )}
    </>
  );
}

// „Hinzufügen“ im Bereichstitel (nur bei offenem Bereich sichtbar, siehe .section-actions in app.css).
function AssignmentAddButton({ memberId }: { memberId?: string }) {
  return (
    <button
      type="button"
      class="btn btn-outline btn-primary"
      aria-label={t("members.form.addAssignment")}
      title={t("members.form.addAssignment")}
      onclick="event.preventDefault();event.stopPropagation()"
      hx-get={memberId ? `/members/${memberId}/assignments/new` : "/members/assignments/new"}
      hx-target="#assignment-modal-body"
      hx-swap="innerHTML"
      {...{ "hx-on::after-request": ADD_CLICK }}
    >
      <ActionContent icon="icon-[tabler--plus]" label={t("members.form.addAssignment")} />
    </button>
  );
}

// Read-only Tabelle; Änderungen laufen über das Modal (#assignment-modal).
function AssignmentsBox({
  rows,
  memberId,
  readOnly,
}: {
  rows: AssignmentRowData[];
  memberId?: string;
  readOnly?: boolean;
}) {
  return (
    <div id="assignments-box">
      <div class="overflow-x-auto">
        <table class="table table-cards w-full">
          <thead>
            <tr>
              <th>{t("members.form.role")}</th>
              <th>{t("members.form.from")}</th>
              <th>{t("members.form.to")}</th>
              <th>{t("members.form.note")}</th>
              <th></th>
            </tr>
          </thead>
          <tbody id="role-rows" data-next-index={String(rows.length)}>
            <tr class="assignment-empty not-only:hidden!">
              <td colSpan={5} class="text-center opacity-50 py-4">
                {t("members.assignment.empty")}
              </td>
            </tr>
            {sortRows(rows).map((r, i) => (
              <AssignmentRow
                key={r.id || i}
                r={r}
                memberId={memberId}
                index={r.idx ?? String(i)}
                readOnly={readOnly}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Dialog außerhalb des Hauptformulars (kein verschachteltes <form>).
function AssignmentModalScaffold() {
  return (
    <>
      <dialog id="assignment-modal" class="modal">
        <div class="modal-box max-w-xl" id="assignment-modal-body" />
        <form method="dialog" class="modal-backdrop">
          <button>{t("common.close")}</button>
        </form>
      </dialog>
      <script
        dangerouslySetInnerHTML={{
          __html: `
        (function () {
          var d = document.getElementById('assignment-modal');
          // htmx swappt 4xx nicht: Validierungsfehler (422) ins Modal statt in die Tabelle.
          document.body.addEventListener('htmx:beforeSwap', function (e) {
            if (e.detail.xhr.status === 422 && d.contains(e.detail.requestConfig.elt)) {
              e.detail.shouldSwap = true; e.detail.isError = false;
              e.detail.target = document.getElementById('assignment-modal-body'); e.detail.swapOverride = 'innerHTML';
            }
          });
          document.body.addEventListener('assignment-modal', function (e) {
            if (e.detail.value === 'close') d.close();
            else { var t = d.querySelector('.role-picker-search'); if (t && !matchMedia('(pointer:coarse)').matches) t.focus(); }
          });
        })();
      `,
        }}
      />
    </>
  );
}

type AssignmentFormValues = {
  roleId?: string;
  from?: string | null;
  to?: string | null;
  note?: string | null;
};

export function AssignmentModalForm({
  roles,
  action,
  values = {},
  error,
  title,
  collect,
}: {
  roles: Role[];
  action: string;
  values?: AssignmentFormValues;
  error?: string;
  title: string;
  collect?: boolean;
}) {
  const selectedId = values.roleId;
  const selected = roles.find((r) => r.id === selectedId);
  const types = roleTypeTabs(roles);
  const activeType = selected?.typeId ?? types[0]?.id;
  return (
    <form
      hx-post={action}
      hx-target="#assignments-box"
      hx-swap="outerHTML"
      hx-include={collect ? "#assignments-box" : undefined}
      class="space-y-4"
    >
      <h3 class="font-bold text-lg">{title}</h3>
      {error && (
        <div class="alert alert-error text-sm" role="alert">
          {error}
        </div>
      )}
      <Field label={t("members.form.role")} required floating={false}>
        <div class="role-picker" data-selected={selectedId ?? ""}>
          <input type="hidden" name="role" class="role-picker-value" value={selectedId ?? ""} />
          <label class="input flex items-center gap-2 w-full mb-1">
            <Icon name="icon-[tabler--search]" class="w-4 h-4 opacity-60" />
            <input
              type="text"
              autocomplete="off"
              role="searchbox"
              aria-controls="role-picker-list"
              class="role-picker-search grow min-w-0"
              placeholder={t("common.searchPlaceholder")}
            />
            <button
              type="button"
              class="role-picker-clear btn btn-ghost btn-xs btn-circle hidden"
              aria-label={t("common.reset")}
            >
              <Icon name="icon-[tabler--x]" class="w-4 h-4" />
            </button>
          </label>
          {types.length > 1 && (
            <div role="tablist" class="role-picker-tabs tabs tabs-border mb-1">
              {types.map((ty) => (
                <button
                  key={ty.id}
                  type="button"
                  role="tab"
                  data-type={ty.id}
                  class={`role-picker-tab tab${ty.id === activeType ? " tab-active" : ""}`}
                >
                  {ty.name}
                </button>
              ))}
            </div>
          )}
          <ul
            id="role-picker-list"
            role="listbox"
            class="role-picker-list menu menu-sm p-0 w-full flex-nowrap overflow-y-auto border border-base-300 rounded-box"
            style="max-height:min(16rem,32vh)"
          >
            {roles.map((r) => (
              <li
                key={r.id}
                role="option"
                data-id={r.id}
                data-title={r.title}
                data-type={r.typeId}
                aria-selected={r.id === selectedId ? "true" : "false"}
              >
                <a class="min-h-9 flex items-center gap-2">
                  {r.title}
                  {r.grantsActiveStatus && (
                    <span class="badge badge-sm badge-outline">{t("members.form.roleActive")}</span>
                  )}
                  <span class="role-picker-type ml-auto text-xs opacity-60 hidden">
                    {r.typeName}
                  </span>
                </a>
              </li>
            ))}
            <li class="role-picker-no-match hidden">
              <a class="disabled pointer-events-none opacity-50">{t("members.form.roleNoMatch")}</a>
            </li>
          </ul>
        </div>
      </Field>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("members.form.from")}>
          <input type="date" name="from" class="input w-full" value={values.from ?? ""} />
        </Field>
        <Field label={t("members.form.to")}>
          <input type="date" name="to" class="input w-full" value={values.to ?? ""} />
        </Field>
      </div>
      <Field
        label={t("members.form.note")}
        after={
          <span class="text-xs block text-right mt-1 note-counter-wrap" aria-live="polite">
            <span class="note-counter opacity-60">
              <span class="note-count">{(values.note ?? "").length}</span>{" "}
              {t("members.assignment.noteCount", { max: String(ASSIGNMENT_NOTE_MAX_LENGTH) })}
            </span>
          </span>
        }
      >
        <textarea
          name="note"
          rows={3}
          class="note-input textarea w-full"
          maxlength={ASSIGNMENT_NOTE_MAX_LENGTH}
          placeholder={t("members.form.note")}
        >
          {values.note ?? ""}
        </textarea>
      </Field>
      <div class="modal-action @container">
        <div class="flex w-full justify-end gap-2">
          <button
            type="button"
            class="btn"
            aria-label={t("common.cancel")}
            title={t("common.cancel")}
            onclick="this.closest('dialog').close()"
          >
            <ActionContent icon="icon-[tabler--x]" label={t("common.cancel")} variant="primary" />
          </button>
          <button
            type="submit"
            name="more"
            value="1"
            class="btn btn-outline btn-primary"
            aria-label={t("common.saveAndNew")}
            title={t("common.saveAndNew")}
          >
            <ActionContent
              icon="icon-[tabler--stack-plus]"
              label={t("common.saveAndNew")}
              variant="primary"
            />
          </button>
          <button
            type="submit"
            class="btn btn-primary"
            aria-label={t("common.save")}
            title={t("common.save")}
          >
            <ActionContent icon="icon-[tabler--check]" label={t("common.save")} variant="primary" />
          </button>
        </div>
      </div>
      <script
        dangerouslySetInnerHTML={{
          __html: `
        (function () {
          var root = document.currentScript.parentNode.querySelector('.role-picker');
          var value = root.querySelector('.role-picker-value'), search = root.querySelector('.role-picker-search');
          var clear = root.querySelector('.role-picker-clear'), list = root.querySelector('.role-picker-list'), noMatch = root.querySelector('.role-picker-no-match');
          var opts = Array.from(list.querySelectorAll('li[role=option]')), tabs = Array.from(root.querySelectorAll('.role-picker-tab'));
          function activeType() { var t = root.querySelector('.role-picker-tab.tab-active'); return t ? t.dataset.type : null; }
          function visible() { return opts.filter(function (o) { return !o.hidden; }); }
          function mark(li) { opts.forEach(function (o) { o.classList.toggle('menu-active', o === li); }); if (li) li.scrollIntoView({ block: 'nearest' }); }
          function filter() {
            var q = search.value.trim().toLowerCase(), type = q ? null : activeType();
            opts.forEach(function (o) { o.hidden = !(o.dataset.title.toLowerCase().includes(q) && (!type || o.dataset.type === type)); });
            noMatch.classList.toggle('hidden', visible().length > 0);
            // Suche geht über alle Typen: Tabs abblenden, Typ pro Treffer zeigen.
            clear.classList.toggle('hidden', !q);
            var bar = root.querySelector('.role-picker-tabs');
            if (bar) { bar.classList.toggle('opacity-40', !!q); bar.classList.toggle('pointer-events-none', !!q); }
            opts.forEach(function (o) { o.querySelector('.role-picker-type').classList.toggle('hidden', !q); });
            mark(null);
          }
          function pick(li) {
            value.value = li.dataset.id; value.dispatchEvent(new Event('change', { bubbles: true }));
            opts.forEach(function (o) { o.setAttribute('aria-selected', o === li ? 'true' : 'false'); o.classList.toggle('menu-active', o === li); });
          }
          function setTab(t) { tabs.forEach(function (x) { x.classList.toggle('tab-active', x === t); }); filter(); }
          tabs.forEach(function (t) { t.addEventListener('click', function () { search.value = ''; setTab(t); search.focus(); }); });
          list.addEventListener('click', function (e) { var li = e.target.closest('li[role=option]'); if (li) pick(li); });
          search.addEventListener('input', filter);
          clear.addEventListener('click', function () { search.value = ''; filter(); search.focus(); });
          search.addEventListener('keydown', function (e) {
            // Escape leert zuerst den Suchbegriff; erst bei leerem Feld schließt es das Modal (Browser-Standard).
            if (e.key === 'Escape' && search.value) { e.preventDefault(); e.stopPropagation(); search.value = ''; filter(); return; }
            var v = visible(), cur = v.findIndex(function (o) { return o.classList.contains('menu-active'); });
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark(v[Math.max(0, Math.min(v.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)))]); }
            else if (e.key === 'Tab' && cur >= 0 && !e.shiftKey) { e.preventDefault(); pick(v[cur]); }
            else if (e.key === 'Enter') { e.preventDefault(); if (cur >= 0) pick(v[cur]); else if (v.length === 1) pick(v[0]); else root.closest('form').querySelector('[name=from]').focus(); }
          });
          var sel = opts.find(function (o) { return o.getAttribute('aria-selected') === 'true'; });
          if (sel) { var t = tabs.find(function (x) { return x.dataset.type === sel.dataset.type; }); if (t) setTab(t); sel.classList.add('menu-active'); sel.scrollIntoView({ block: 'nearest' }); }
          else filter();
          if (!matchMedia('(pointer:coarse)').matches) search.focus();
          var note = root.closest('form').querySelector('.note-input'), counter = root.closest('form').querySelector('.note-counter');
          function count() {
            // Browser und Server zählen einen Umbruch gleich als 1 Zeichen.
            var n = note.value.length, max = note.maxLength;
            counter.querySelector('.note-count').textContent = n;
            counter.classList.toggle('text-error', n >= max);
            counter.classList.toggle('text-warning', n >= max * 0.9 && n < max);
            counter.classList.toggle('opacity-60', n < max * 0.9);
          }
          note.addEventListener('input', count); count();
        })();
      `,
        }}
      />
    </form>
  );
}

// Bank data is plaintext, protected by permission only (backlog 34). Without read
// permission the section is not rendered at all — not even a hint that data exists.
function parseBankData(body: Record<string, any>, errors: Record<string, string>) {
  const rawIban = trimmed(body, "iban");
  const iban = rawIban ? normalizeIban(rawIban) : null;
  if (iban && !isValidIban(iban)) errors.iban = t("members.error.ibanInvalid");
  return {
    iban,
    bic: trimmed(body, "bic").toUpperCase() || null,
    accountHolder: trimmed(body, "accountHolder") || null,
  };
}

function BankDataSection({
  m,
  editable,
  errors,
}: {
  m: Partial<Member>;
  editable: boolean;
  errors?: Record<string, string>;
}) {
  const iban = m.iban ? formatIban(m.iban) : "";
  const key = `bank-open:${m.id ?? "new"}`;
  const body = editable ? (
    <>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("members.bank.iban")}>
          <input
            type="text"
            name="iban"
            value={iban}
            class={`input w-full${errors?.iban ? " input-error" : ""}`}
            placeholder={t("members.bank.iban")}
          />
          {errors?.iban && <span class="text-error text-sm mt-1">{errors.iban}</span>}
        </Field>
        <Field label={t("members.bank.bic")}>
          <input
            type="text"
            name="bic"
            value={m.bic ?? ""}
            class="input w-full"
            placeholder={t("members.bank.bic")}
          />
        </Field>
      </div>
      <Field label={t("members.bank.accountHolder")} hint={t("members.bank.accountHolderHint")}>
        <input
          type="text"
          name="accountHolder"
          value={m.accountHolder ?? ""}
          class="input w-full"
          placeholder={t("members.bank.accountHolder")}
        />
      </Field>
    </>
  ) : (
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-6">
      <ViewField label={t("members.bank.iban")} value={iban} />
      <ViewField label={t("members.bank.bic")} value={m.bic} />
      <ViewField
        label={t("members.bank.accountHolder")}
        value={m.accountHolder || `${m.firstName ?? ""} ${m.lastName ?? ""}`.trim()}
      />
    </div>
  );
  // Zugeklappt, außer bei IBAN-Fehler; Felder bleiben im DOM und werden mitgeschickt.
  // Zustand pro Tab in sessionStorage, damit er Ansicht ↔ Bearbeiten überdauert.
  return (
    <>
      <Section
        title={t("members.bank.title")}
        open={!!errors?.iban}
        class="mt-6"
        attrs={{ "data-bank-key": key }}
      >
        <div class="space-y-4">{body}</div>
      </Section>
      <script
        dangerouslySetInnerHTML={{
          __html: `(function(){var d=document.currentScript.previousElementSibling,k=d.dataset.bankKey;
try{if(sessionStorage.getItem(k))d.open=true;}catch(e){}
d.addEventListener('toggle',function(){try{d.open?sessionStorage.setItem(k,'1'):sessionStorage.removeItem(k);}catch(e){}});})();`,
        }}
      />
    </>
  );
}

// Live preview of the derived status: HTMX posts the whole form to /members/status-preview,
// which uses the same deriveMemberStatus as saving.
function StatusPreview({ saved }: { saved?: MemberStatus }) {
  return (
    <div
      hx-post="/members/status-preview"
      data-busy-bar
      hx-include="closest form"
      hx-trigger="load, input from:closest form delay:300ms, change from:closest form, assignment-modal from:body delay:100ms, htmx:afterSettle from:#role-rows delay:100ms"
      hx-target="#status-preview"
      hx-swap="innerHTML"
    >
      {saved && <input type="hidden" name="savedStatus" value={saved} />}
      <div id="status-preview" class="text-sm opacity-80 space-y-1" />
    </div>
  );
}

type FormBody = Record<string, unknown>;

/** Kontaktfelder der Person für die DB: leere Eingaben werden zu `null`. */
function personContactFromBody(body: FormBody) {
  const text = (key: string) => (body[key] as string) || null;
  return {
    street: text("street"),
    houseNumber: text("houseNumber"),
    zip: text("zip"),
    city: text("city"),
    gender: parseGender(body.gender),
    phone: text("phone"),
    mobile: text("mobile"),
    email: text("email"),
  };
}

/** Dieselben Felder unverändert (ohne `|| null`) für das erneute Anzeigen des Formulars nach einem Fehler. */
function personContactEcho(body: FormBody) {
  const text = (key: string) => body[key] as string;
  return {
    street: text("street"),
    houseNumber: text("houseNumber"),
    zip: text("zip"),
    city: text("city"),
    gender: parseGender(body.gender),
    phone: text("phone"),
    mobile: text("mobile"),
    email: text("email"),
  };
}

function parseFormAssignments(
  body: Record<string, any>,
  allRoles: Role[],
): (Assignment & { rowIdx?: string })[] {
  const roles = [body["assignment_role[]"]].flat() as string[];
  const froms = [body["assignment_from[]"]].flat() as string[];
  const tos = [body["assignment_to[]"]].flat() as string[];
  const idxs = [body["assignment_idx[]"]].flat() as string[];
  return roles.flatMap((r, i) => {
    const role = allRoles.find((x) => x.id === r);
    return role
      ? [
          { from: froms[i] || null, to: tos[i] || null, role, rowIdx: idxs[i] } as Assignment & {
            rowIdx?: string;
          },
        ]
      : [];
  });
}

// POST /members/status-preview — HTMX fragment: derived status, conflict with the start choice, age-limit hints
memberRoutes.post("/status-preview", requireAuth("members:write"), async (c) => {
  const body = await c.req.parseBody({ all: true });
  const birthDate = trimmed(body, "birthDate");
  const allRoles = await db.select().from(memberRoles);
  const planned = parseFormAssignments(body, allRoles);
  const member = {
    exitDate: trimmed(body, "exitDate") || null,
    deathDate: trimmed(body, "deathDate") || null,
    birthDate: birthDate || null,
  };
  const status = memberStatus(member, member.birthDate, planned);
  const choice = trimmed(body, "startStatus");
  const name =
    `${trimmed(body, "firstName")} ${trimmed(body, "lastName")}`.trim() ||
    t("members.form.thisMember");
  const conflict = ["active", "passive", "supporting"].includes(choice)
    ? checkStartStatus(choice as StartStatus, member, planned, name)
    : undefined;
  const saved = trimmed(body, "savedStatus") as MemberStatus;
  const cutoff = birthDate ? ageLimitDate(birthDate, env.ACTIVE_AGE_LIMIT) : "";
  const hintKey =
    new Date().toISOString().slice(0, 10) >= cutoff
      ? "members.form.roleAgeLimitHint.past"
      : "members.form.roleAgeLimitHint.future";
  // Nur anzeigen, wenn die Altersgrenze erreicht ist oder innerhalb des nächsten Jahres erreicht wird.
  const horizon = new Date();
  horizon.setFullYear(horizon.getFullYear() + 1);
  const nearLimit = !!cutoff && cutoff <= horizon.toISOString().slice(0, 10);
  const hinted = new Set(
    !nearLimit
      ? []
      : planned
          .filter((a) => a.role.grantsActiveStatus && (!a.to || a.to >= cutoff))
          .map((a) => a.rowIdx),
  );
  const datum = cutoff ? new Date(cutoff).toLocaleDateString("de-DE") : "";
  // Alle Zeilen schicken, damit nicht mehr zutreffende Hinweise wieder verschwinden.
  const allIdx = [body["assignment_idx[]"]].flat().filter(Boolean) as string[];
  return c.html(
    <>
      {saved && <StatusBadgeSlot saved={saved} next={status} oob />}
      {conflict && <p class="text-warning">{conflict.message}</p>}
      {allIdx.map((i) => (
        <div
          id={`role-hint-${i}`}
          hx-swap-oob="true"
          class={hinted.has(i) ? "text-warning text-sm px-4 pb-2" : ""}
        >
          {hinted.has(i) && t(hintKey, { datum })}
        </div>
      ))}
    </>,
  );
});

function MemberFormFields({
  m,
  errors,
  eventMails = true,
  topics = [],
}: {
  m?: Partial<Member>;
  errors?: Record<string, string>;
  eventMails?: boolean;
  topics?: { topic: string; enabled: boolean }[];
}) {
  function field(name: keyof Member, label: string, type = "text", required = false) {
    const value = m?.[name] ?? "";
    const err = errors?.[name as string];
    if (type === "email" || type === "tel") {
      const Cmp = type === "email" ? EmailField : PhoneField;
      return (
        <>
          <Cmp
            {...(name === "mobile" ? { mobile: true } : {})}
            label={label}
            name={name as string}
            value={value as string}
            required={required}
            error={!!err}
          />
          {err && <span class="text-error text-sm mt-1">{err}</span>}
        </>
      );
    }
    return (
      <Field label={label} required={required}>
        <input
          type={type}
          name={name as string}
          value={value as string}
          placeholder={label}
          class={`input w-full${err ? " input-error" : ""}`}
          {...(required ? { required: true } : {})}
        />
        {err && <span class="text-error text-sm mt-1">{err}</span>}
      </Field>
    );
  }

  const genderErr = errors?.gender;
  return (
    <>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {field("lastName", t("members.form.lastName"), "text", true)}
        {field("firstName", t("members.form.firstName"), "text", true)}
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("members.form.gender")} floating={false}>
          <div class="flex flex-wrap gap-x-6 gap-y-2 min-h-12 items-center">
            {(
              [
                ["", "genderNone"],
                ["male", "genderMale"],
                ["female", "genderFemale"],
              ] as const
            ).map(([v, k]) => (
              <label class="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="gender"
                  value={v}
                  class="radio radio-sm"
                  checked={(m?.gender ?? "") === v}
                />
                <span>{t(`members.form.${k}`)}</span>
              </label>
            ))}
          </div>
          {genderErr && <span class="text-error text-sm mt-1">{genderErr}</span>}
        </Field>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {field("birthDate", t("members.form.birthDate"), "date")}
        {field("deathDate", t("members.form.deathDate"), "date")}
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {field("firstEntryDate", t("members.form.firstEntryDate"), "date")}
        {field("entryDate", t("members.form.entryDate"), "date", true)}
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {field("exitDate", t("members.form.exitDate"), "date")}
      </div>
      <Section title={t("members.contact.title")} open>
        <div class="space-y-4">
          <AddressFields
            street={field("street", t("members.form.street"))}
            houseNumber={field("houseNumber", t("members.form.houseNumber"))}
            zip={field("zip", t("members.form.zip"))}
            city={field("city", t("members.form.city"))}
          />
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {field("phone", t("members.form.phone"), "tel")}
            {field("mobile", t("members.form.mobile"), "tel")}
            {field("email", t("members.form.email"), "email")}
          </div>
          <input type="hidden" name="eventMailsForm" value="1" />
          <label class="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" name="eventMails" class="checkbox" checked={eventMails} />
            <span>{t("mail.prefs.events")}</span>
          </label>
          <TopicPrefs name="topics" prefs={topics} />
        </div>
      </Section>
    </>
  );
}

function ReactivationModal({
  memberId,
  formData,
}: {
  memberId: string;
  formData: Record<string, string | string[]>;
}) {
  return (
    <dialog class="modal modal-open">
      <div class="modal-box">
        <h3 class="font-bold text-lg">{t("members.reactivation.title")}</h3>
        <p class="py-4 opacity-70">{t("members.reactivation.body")}</p>
        <div class="modal-action flex gap-2">
          <form method="post" action={`/members/${memberId}?reactivate=1`}>
            {Object.entries(formData).flatMap(([k, v]) =>
              Array.isArray(v)
                ? v.map((val, i) => <input key={`${k}-${i}`} type="hidden" name={k} value={val} />)
                : [<input key={k} type="hidden" name={k} value={v} />],
            )}
            <button type="submit" class="btn btn-primary">
              {t("common.yes")}
            </button>
          </form>
          <form method="post" action={`/members/${memberId}?reactivate=0`}>
            {Object.entries(formData).flatMap(([k, v]) =>
              Array.isArray(v)
                ? v.map((val, i) => <input key={`${k}-${i}`} type="hidden" name={k} value={val} />)
                : [<input key={k} type="hidden" name={k} value={v} />],
            )}
            <button type="submit" class="btn btn-ghost">
              {t("common.no")}
            </button>
          </form>
          <a href={`/members/${memberId}`} class="btn btn-ghost">
            {t("common.cancel")}
          </a>
        </div>
      </div>
      <form method="dialog" class="modal-backdrop">
        <a href={`/members/${memberId}`}>×</a>
      </form>
    </dialog>
  );
}

// ── Delete member ────────────────────────────────────────────────────────────

function DeleteMemberButton({
  member,
  blockedBy,
  assignedItemsCount,
}: {
  member: Pick<MemberWithStatus, "id" | "firstName" | "lastName">;
  blockedBy: PersonBlockingLink;
  assignedItemsCount: number;
}) {
  if (blockedBy) {
    return (
      <button
        class="btn btn-ghost text-base-content/30"
        disabled
        aria-label={t("common.delete")}
        title={t(
          `members.delete.blocked${blockedBy === "donor" ? "Donor" : blockedBy === "loan" ? "Loan" : "Application"}`,
        )}
      >
        <Icon name="icon-[tabler--trash]" class="h-5 w-5" />
        <span class="@max-xl:hidden">{t("common.delete")}</span>
      </button>
    );
  }

  return (
    <>
      <HeaderAction
        icon="icon-[tabler--trash]"
        label={t("common.delete")}
        class="btn-outline btn-error mr-6"
        onclick="document.getElementById('delete-member-modal').showModal()"
      />
      <dialog id="delete-member-modal" class="modal">
        <div class="modal-box">
          <h3 class="font-bold text-lg">{t("members.delete.confirmTitle")}</h3>
          <p class="py-2 opacity-70">
            {t("members.delete.confirmBody", { name: `${member.firstName} ${member.lastName}` })}
          </p>
          {assignedItemsCount > 0 && (
            <p class="alert alert-info text-sm">
              {t("members.delete.hintInventory", { count: assignedItemsCount })}
            </p>
          )}
          <div class="modal-action">
            <form method="dialog">
              <button class="btn">{t("common.cancel")}</button>
            </form>
            <form method="post" action={`/members/${member.id}/delete`}>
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
  );
}

// ── Export modal ─────────────────────────────────────────────────────────────

function MembersExportModal() {
  return (
    <>
      <dialog id="members-export-modal" class="modal">
        <div class="modal-box">
          <h3 class="font-bold text-lg mb-4">{t("common.excelExport")}</h3>
          <p class="text-sm opacity-60 mb-4">{t("members.export.subtitle")}</p>
          <div class="space-y-3">
            <label class="flex items-center gap-2 cursor-pointer pointer-coarse:min-h-11">
              <input type="checkbox" id="exp-addr" class="checkbox checkbox-sm" />
              <span>
                {t("members.export.address")}{" "}
                <span class="opacity-50 text-xs">{t("members.export.addressHint")}</span>
              </span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer pointer-coarse:min-h-11">
              <input type="checkbox" id="exp-contact" class="checkbox checkbox-sm" />
              <span>
                {t("members.export.contact")}{" "}
                <span class="opacity-50 text-xs">{t("members.export.contactHint")}</span>
              </span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer pointer-coarse:min-h-11">
              <input type="checkbox" id="exp-dates" class="checkbox checkbox-sm" />
              <span>
                {t("members.export.dates")}{" "}
                <span class="opacity-50 text-xs">{t("members.export.datesHint")}</span>
              </span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer pointer-coarse:min-h-11">
              <input type="checkbox" id="exp-gender" class="checkbox checkbox-sm" />
              <span>{t("members.export.genderCol")}</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer pointer-coarse:min-h-11">
              <input type="checkbox" id="exp-assignments" class="checkbox checkbox-sm" />
              <span>
                {t("members.export.assignments")}{" "}
                <span class="opacity-50 text-xs">{t("members.export.assignmentsHint")}</span>
              </span>
            </label>
          </div>
          <div class="modal-action">
            <button id="members-export-download" class="btn btn-primary">
              {t("common.download")}
            </button>
            <form method="dialog">
              <button class="btn btn-ghost">{t("common.cancel")}</button>
            </form>
          </div>
        </div>
        <form method="dialog" class="modal-backdrop">
          <button>×</button>
        </form>
      </dialog>
      <script
        dangerouslySetInnerHTML={{
          __html: `
        (function(){
          var fields=['addr','contact','dates','gender','assignments'];
          fields.forEach(function(f){
            var el=document.getElementById('exp-'+f);
            var s=localStorage.getItem('members_export_'+f);
            el.checked=s===null?true:s==='1';
            el.addEventListener('change',function(){localStorage.setItem('members_export_'+f,el.checked?'1':'0');});
          });
          document.getElementById('members-export-download').addEventListener('click',function(){
            var p=new URLSearchParams();
            fields.forEach(function(f){if(document.getElementById('exp-'+f).checked)p.set(f,'1');});
            var url=new URL(window.location.href);
            ['search','sort','sort_dir'].forEach(function(k){var v=url.searchParams.get(k);if(v)p.set(k,v);});
            ['status','role','age'].forEach(function(k){url.searchParams.getAll(k).forEach(function(v){p.append(k,v)});});
            var fr=document.createElement('iframe');fr.hidden=true;fr.src='/members/export?'+p;document.body.appendChild(fr);setTimeout(function(){fr.remove()},60000);
            document.getElementById('members-export-modal').close();
          });
        })();
      `,
        }}
      />
    </>
  );
}

// ── Filter dialog ─────────────────────────────────────────────────────────────

// Der Statusfilter kennt kein Kinder/Jugend: beides zählt als „aktiv“, die Eingrenzung übernimmt der Altersfilter.
const STATUS_ORDER: MemberStatus[] = ["active", "passive", "supporting", "left", "deceased"];
const DEFAULT_STATUS: MemberStatus[] = ["active", "passive", "supporting"];
// Farben wie die Status-Badges (STATUS_BADGE_CLASS); Erwachsene/Senioren bleiben neutral.
const STATUS_TONE: Record<MemberStatus, string | undefined> = {
  active: "btn-success",
  passive: "btn-neutral",
  supporting: "btn-primary",
  children: "btn-info",
  youth: "btn-secondary",
  left: undefined,
  deceased: undefined,
};
const AGE_TONE: Partial<Record<AgeGroup, string>> = {
  children: "btn-info",
  youth: "btn-secondary",
  unknown: "btn-warning",
};
const QUICK_FILTERS: { key: string; status: MemberStatus[]; age: AgeGroup[] }[] = [
  { key: "current", status: DEFAULT_STATUS, age: [] },
  { key: "activeAll", status: ["active"], age: [] },
  { key: "activeYouth", status: ["active"], age: ["children", "youth"] },
  { key: "former", status: ["left", "deceased"], age: [] },
];

function MembersFilter({
  roles,
  activeRoleIds,
  statusFilter,
  roleFilter,
  ageFilter,
  hidden,
  canReview,
  scope,
}: {
  canReview: boolean;
  scope?: StatusScope;
  roles: Role[];
  activeRoleIds: Set<string>;
  statusFilter: string[];
  roleFilter: string[];
  ageFilter: AgeGroup[];
  hidden: [string, string][];
}) {
  const c = env.CHILDREN_AGE_LIMIT,
    y = env.YOUTH_AGE_LIMIT,
    a = env.ACTIVE_AGE_LIMIT;
  const ageLabels: Record<AgeGroup, string> = {
    children: t("members.filter.age.children", { limit: c }),
    youth: t("members.filter.age.youth", { from: c, to: y - 1 }),
    adult: t("members.filter.age.adult", { from: y, to: a - 1 }),
    senior: t("members.filter.age.senior", { limit: a }),
    unknown: t("members.filter.age.unknown"),
  };
  return (
    <FilterDialog
      navbar
      id="members-filter-dialog"
      hidden={hidden}
      labels={{
        button: t("members.filter.button"),
        title: t("members.filter.title"),
        quick: t("members.filter.quick"),
        apply: t("common.apply"),
        close: t("common.cancel"),
        reset: t("common.reset"),
        searchPlaceholder: t("common.searchPlaceholder"),
        noResults: t("common.nav.noResults"),
      }}
      quick={[
        ...QUICK_FILTERS.filter(
          (f) =>
            f.status.some((st) => inScope(scope, st)) ||
            (f.status.includes("active") &&
              (["children", "youth"] as MemberStatus[]).some((x) => inScope(scope, x))),
        ).map((f) => ({
          label: t(`members.filter.preset.${f.key}` as Parameters<typeof t>[0]),
          values: {
            status: f.key === "current" && canReview ? [...f.status, "requested"] : f.status,
            age: f.age,
          },
        })),
        ...(canReview
          ? [
              {
                label: t("members.filter.preset.requested"),
                values: { status: ["requested"], age: [] },
              },
            ]
          : []),
      ]}
      sections={[
        {
          type: "chips",
          param: "status",
          title: t("members.table.status"),
          help: { href: "/help/members#status", label: t("help.members.aria.context") },
          options: [
            ...(canReview
              ? [
                  {
                    value: "requested",
                    label: t("members.status.requested"),
                    icon: undefined,
                    tone: "btn-warning",
                  },
                ]
              : []),
            ...STATUS_ORDER.filter((s) =>
              s !== "active"
                ? inScope(scope, s)
                : (["active", "children", "youth"] as MemberStatus[]).some((x) =>
                    inScope(scope, x),
                  ),
            ).map((s) => ({
              value: s as string,
              label: STATUS_LABELS[s],
              icon: s === "deceased" ? ("icon-[tabler--cross]" as const) : undefined,
              tone: STATUS_TONE[s],
            })),
          ],
          selected: statusFilter,
          defaults: canReview ? [...DEFAULT_STATUS, "requested"] : DEFAULT_STATUS,
        },
        {
          type: "chips",
          param: "age",
          title: t("members.filter.age"),
          options: AGE_GROUPS.filter((g) =>
            g === "unknown"
              ? inScope(scope, "active") || inScope(scope, "supporting")
              : inScope(scope, g === "adult" || g === "senior" ? "active" : g),
          ).map((g) => ({ value: g, label: ageLabels[g], tone: AGE_TONE[g] })),
          selected: ageFilter,
        },
        {
          type: "list",
          param: "role",
          title: t("members.table.roles"),
          options: roles.map((r) => ({
            value: r.id,
            label: r.title,
            group: r.typeName,
            dim: !activeRoleIds.has(r.id),
            unused: !activeRoleIds.has(r.id),
            hint: activeRoleIds.has(r.id) ? undefined : "(0)",
          })),
          selected: roleFilter,
          unused: {
            label: t("members.filter.showUnusedRoles"),
            storageKey: "members.showUnusedRoles",
          },
        },
      ]}
    />
  );
}

// ── List query parsing ──────────────────────────────────────────────────────

export type ListQuery = {
  search: string;
  sort: SortKey;
  dir: "asc" | "desc";
  statusFilter: MemberStatus[];
  roleFilter: string[];
  ageFilter: AgeGroup[];
  page: number;
  pageSize: number;
};

export function parseListQuery(
  q: Record<string, string | undefined>,
  statusRaw: string[],
  roleFilterRaw: string[],
  ageRaw: string[],
): ListQuery {
  const search = q.search ?? "";
  const sort = (q.sort as SortKey) || "lastName";
  const dir = (q.sort_dir as "asc" | "desc") || "asc";
  // Unbekannte (z. B. altes "archiviert") ignorieren; alte Links mit children/youth zählen als active.
  const statusParsed = [
    ...new Set(
      statusRaw
        .map((s) => (s === "children" || s === "youth" ? "active" : s))
        .filter((s) => STATUS_ORDER.includes(s as MemberStatus)),
    ),
  ] as MemberStatus[];
  const statusFilter: MemberStatus[] = statusParsed.length > 0 ? statusParsed : DEFAULT_STATUS;
  const roleFilter = roleFilterRaw.filter(Boolean);
  const ageFilter = ageRaw.filter((a): a is AgeGroup => AGE_GROUPS.includes(a as AgeGroup));
  const { page, pageSize } = parsePagination(q);

  return { search, sort, dir, statusFilter, roleFilter, ageFilter, page, pageSize };
}

// ── Routes ───────────────────────────────────────────────────────────────────

export function filterMembers(
  all: MemberWithStatus[],
  statusFilter: MemberStatus[],
  roleFilter: string[],
  ageFilter: AgeGroup[],
): MemberWithStatus[] {
  return all
    .filter((m) =>
      statusFilter.includes(m.status === "children" || m.status === "youth" ? "active" : m.status),
    )
    .filter(
      (m) =>
        ageFilter.length === 0 ||
        ageFilter.includes(
          ageGroupOf(
            m.birthDate,
            env.CHILDREN_AGE_LIMIT,
            env.YOUTH_AGE_LIMIT,
            env.ACTIVE_AGE_LIMIT,
          ),
        ),
    )
    .filter(
      (m) =>
        roleFilter.length === 0 ||
        m.assignments.some((a) => !a.to && roleFilter.includes(a.memberRoleId)),
    );
}

// Export-Button der Mitgliederliste; bei leerer Trefferliste deaktiviert. oob: per HTMX nachführen.
function MembersExportButton({ empty, oob }: { empty: boolean; oob?: boolean }) {
  return (
    <li
      id="members-export-btn"
      class={empty ? "menu-disabled" : ""}
      title={empty ? t("common.exportEmpty") : undefined}
      {...(oob ? { "hx-swap-oob": "true" } : {})}
    >
      <button
        type="button"
        disabled={empty}
        onclick="document.getElementById('members-export-modal').showModal()"
      >
        <Icon name="icon-[tabler--download]" class="h-5 w-5" />
        {t("common.export")}
      </button>
    </li>
  );
}

// Ansichten-Umschalter für /members (Mitglieder | Ausbildungen | Funktionen); nur erlaubte Ansichten.
type MemberView = "members" | "training" | "roles";
const allowedMemberViews = (p: Set<string>): MemberView[] => [
  ...(p.has("members:read") || p.has("applications:read") ? ["members" as const] : []),
  ...(p.has("training:read") ? ["training" as const] : []),
  ...(p.has("member-roles:read") || p.has("member-role-types:read") ? ["roles" as const] : []),
];
export function memberViews(perms: Set<string>, active: MemberView) {
  const label = {
    members: t("members.title"),
    training: t("common.nav.training"),
    roles: t("common.nav.roles"),
  };
  const icon = {
    members: "icon-[tabler--users]",
    training: "icon-[tabler--school]",
    roles: "icon-[tabler--badge]",
  } as const;
  const href = {
    members: "/members",
    training: "/members?view=training",
    roles: "/members?view=roles",
  };
  const vs = allowedMemberViews(perms);
  return (vs.length ? vs : ["members" as const]).map((v) => ({
    active: v === active,
    href: href[v],
    label: label[v],
    icon: icon[v],
  }));
}

// GET /members — list (+ views training/roles)
// applications:read alone shows only the open applications (no member data).
memberRoutes.get(
  "/",
  requireAuth([
    "members:read",
    "applications:read",
    "training:read",
    "member-roles:read",
    "member-role-types:read",
  ]),
  async (c) => {
    const user = c.get("user");
    const allowed = allowedMemberViews(user.permissions as Set<string>);
    const view = allowed.find((v) => v === c.req.query("view")) ?? allowed[0];
    if (view === "training") return renderTraining(c);
    if (view === "roles") return rolesPage(c);
    const q = c.req.query();
    const statusParams = c.req.queries("status") ?? [];
    const { search, sort, dir, statusFilter, roleFilter, ageFilter, page, pageSize } =
      parseListQuery(q, statusParams, c.req.queries("role") ?? [], c.req.queries("age") ?? []);
    // Offene Anträge: standardmäßig sichtbar, wie offene Verleih-Anfragen; nur mit applications:read.
    const canReview = user.permissions.has("applications:read");
    const showRequests =
      canReview && (statusParams.length === 0 || statusParams.includes("requested"));
    const canMembers = user.permissions.has("members:read");
    const membersHidden =
      !canMembers || (statusParams.length > 0 && statusParams.every((s) => s === "requested"));
    const needle = search.toLowerCase();
    const loadRequests = async (): Promise<RequestRow[]> =>
      showRequests
        ? (
            await db.query.applications.findMany({
              where: eq(applications.status, "open"),
              with: { person: true },
            })
          )
            .filter(
              (a) =>
                !needle ||
                a.person.lastName.toLowerCase().includes(needle) ||
                a.person.firstName.toLowerCase().includes(needle),
            )
            .sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime())
        : [];
    const shownStatus: string[] = membersHidden
      ? ["requested"]
      : [...statusFilter, ...(showRequests ? ["requested"] : [])];

    const [forms, requests, all, allRoles, activeRoleRows] = await Promise.all([
      canReview
        ? loadApplicationForms()
        : Promise.resolve({} as Awaited<ReturnType<typeof loadApplicationForms>>),
      loadRequests(),
      canMembers
        ? withSpan("members.load", () => fetchMembersWithStatus(search || undefined)).then((l) =>
            l.filter((m) => inScope(user.memberScope?.read, m.status)),
          )
        : Promise.resolve([]),
      fetchRoles(),
      db
        .selectDistinct({ id: memberRoleAssignments.memberRoleId })
        .from(memberRoleAssignments)
        .where(isNull(memberRoleAssignments.to)),
    ]);
    // Unabhängig von Suche/Statusfilter, damit "ungenutzt" stabil bleibt.
    const activeRoleIds = new Set(activeRoleRows.map((r) => r.id));
    const { sorted, pageItems, totalPages } = await withSpan("members.filter-sort", () => {
      const filtered = membersHidden ? [] : filterMembers(all, statusFilter, roleFilter, ageFilter);
      const sorted = sortMembers(filtered, sort, dir);
      return {
        sorted,
        totalPages: Math.max(1, Math.ceil(sorted.length / pageSize)),
        pageItems: sorted.slice((page - 1) * pageSize, page * pageSize),
      };
    });

    const isEditor = user.permissions.has("members:write");
    const isHtmx = c.req.header("HX-Request") === "true";

    // Hinweisband: Mitglieder ohne Geburtsdatum, unabhängig von Suche/Filter (nur wer es nachtragen kann; Ausgeschiedene zählen nicht).
    const missingBirthDate =
      !isHtmx && isEditor && canMembers
        ? (search
            ? (await fetchMembersWithStatus()).filter((m) =>
                inScope(user.memberScope?.read, m.status),
              )
            : all
          ).filter((m) => !m.birthDate && !isFormer(m.status)).length
        : 0;

    const tableEl = (
      <MembersTable
        items={pageItems}
        requests={requests}
        sort={sort}
        dir={dir}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages}
        totalCount={sorted.length}
        search={search}
        statusFilter={shownStatus}
        roleFilter={roleFilter}
        ageFilter={ageFilter}
        isEditor={isEditor}
      />
    );

    if (isHtmx)
      return c.html(
        <>
          {tableEl}
          <MembersExportButton empty={sorted.length === 0} oob />
        </>,
      );

    return withSpan("members.render", async () =>
      c.html(
        <Layout title={t("members.title")} user={user}>
          <PageHeader
            title={
              <span class="flex items-center [&_details]:min-w-0">
                <TitleSwitch items={memberViews(user.permissions as Set<string>, "members")} />
                <HelpLink href="/help/members#status" label={t("help.members.aria.context")} />
              </span>
            }
            actions={
              <>
                {canReview && (
                  <span class="@max-md:hidden">
                    <ApplicationLinks
                      forms={forms}
                      canManageForms={user.permissions.has("applications:manage")}
                    />
                  </span>
                )}
                <span class="ml-2">
                  <Menu
                    label={t("common.moreActions")}
                    trigger={<Icon name="icon-[tabler--dots]" class="h-5 w-5" />}
                    class="w-72"
                  >
                    {canReview && (
                      <li class="menu-title @md:hidden">{t("applications.links.title")}</li>
                    )}
                    {canReview && (
                      <ApplicationLinkRows
                        forms={forms}
                        canManageForms={user.permissions.has("applications:manage")}
                        liClass="@md:hidden border-b-0!"
                      />
                    )}
                    {canReview && (
                      <li class="@md:hidden">
                        <hr class="border-base-content/15 my-1 p-0" />
                      </li>
                    )}
                    {user.permissions.has("import:run") && (
                      <li>
                        <a href="/import?kind=members">
                          <Icon name="icon-[tabler--upload]" class="h-5 w-5" />
                          {t("import.action")}
                        </a>
                      </li>
                    )}
                    <MembersExportButton empty={sorted.length === 0} />
                  </Menu>
                </span>
                {isEditor && (
                  <HeaderAction
                    variant="primary"
                    icon="icon-[tabler--plus]"
                    label={t("members.addMember")}
                    href="/members/new"
                    class="btn-primary"
                  />
                )}
              </>
            }
          />

          {canReview && user.permissions.has("applications:manage") && (
            <ApplicationFormSettings forms={forms} />
          )}
          {canMembers && (
            <StatsCards
              all={all}
              openRequests={canReview ? await countOpenRequests() : null}
              current={{
                status: statusParams,
                age: ageFilter,
                narrowed: !!search || roleFilter.length > 0,
              }}
            />
          )}

          <PageSearch
            label={t("members.title")}
            value={search}
            hidden={[
              ["sort", sort],
              ["sort_dir", dir],
              ["pageSize", String(pageSize)],
              ...shownStatus.map((v) => ["status", v] as [string, string]),
              ...roleFilter.map((v) => ["role", v] as [string, string]),
              ...ageFilter.map((v) => ["age", v] as [string, string]),
            ]}
          />
          <MembersFilter
            scope={user.memberScope?.read}
            canReview={canReview}
            roles={allRoles}
            activeRoleIds={activeRoleIds}
            statusFilter={shownStatus}
            roleFilter={roleFilter}
            ageFilter={ageFilter}
            hidden={[
              ["sort", sort],
              ["sort_dir", dir],
              ["pageSize", String(pageSize)],
              ...(search ? [["search", search] as [string, string]] : []),
            ]}
          />

          {missingBirthDate > 0 && !ageFilter.includes("unknown") && (
            <MissingBirthDateBand count={missingBirthDate} />
          )}

          {tableEl}

          <MembersExportModal />

          {/* Restore pageSize from localStorage on first load */}
          <script
            dangerouslySetInnerHTML={{
              __html: `
        (function() {
          const saved = localStorage.getItem('members_pageSize');
          const url = new URL(window.location.href);
          if (saved && !url.searchParams.has('pageSize')) {
            url.searchParams.set('pageSize', saved);
            url.searchParams.set('page', '1');
            history.replaceState(null, '', url.toString());
            window.location.reload();
          }
        })();
      `,
            }}
          />
        </Layout>,
      ),
    );
  },
);

// GET /members/new — new member form. ?personId (+?applicationId) links an existing
// persons row instead of creating a new one — used by the "Annehmen" step of the
// applications review workflow (see routes/applications.tsx). ?linkMemberId
// (+?applicationId) instead links a duplicate-matched members row (archived: a
// reactivation; active: an update), prefilled with the application's (fresher)
// contact data.
memberRoutes.get("/new", requireAuth("members:write"), async (c) => {
  const user = c.get("user");
  const canWriteBank = user.permissions.has("members:bank-data:write");
  const personId = c.req.query("personId");
  const linkMemberId = c.req.query("linkMemberId");
  const applicationId = c.req.query("applicationId");
  const copyFrom = c.req.query("copyFrom");

  let prefill: Partial<Member> | undefined;
  let copyRows: AssignmentRowData[] = [];
  let linkedWasArchived = false;
  if (personId) {
    const [alreadyMember] = await db
      .select({ id: members.id })
      .from(members)
      .where(eq(members.personId, personId));
    if (alreadyMember) {
      setFlash(c, t("members.error.personAlreadyMember"), "error");
      return c.redirect(applicationId ? `/applications/${applicationId}` : "/members");
    }
    const [person] = await db.select().from(persons).where(eq(persons.id, personId));
    if (person) prefill = { ...person, birthDate: person.birthDate ?? "" };
  } else if (copyFrom) {
    const src = await fetchScoped(c, copyFrom, "read");
    if (!src) return c.notFound();
    prefill = {
      street: src.street,
      houseNumber: src.houseNumber,
      zip: src.zip,
      city: src.city,
      companyName: src.companyName,
    };
    copyRows = src.assignments.map((a, i) => ({ ...toRowData(a), id: "", idx: String(i) }));
  } else if (linkMemberId) {
    const target = await fetchScoped(c, linkMemberId, "write");
    if (!target) return c.notFound();
    linkedWasArchived = !!(target.exitDate || target.deathDate);
    let contactOverride: Partial<Member> = {};
    if (applicationId) {
      const app = await db.query.applications.findFirst({
        where: eq(applications.id, applicationId),
        with: { person: true },
      });
      if (app) {
        contactOverride = {
          lastName: app.person.lastName,
          firstName: app.person.firstName,
          birthDate: app.person.birthDate ?? "",
          street: app.person.street,
          houseNumber: app.person.houseNumber,
          zip: app.person.zip,
          city: app.person.city,
          email: app.person.email,
          phone: app.person.phone,
        };
      }
    }
    const { assignments: _assignments, status: _status, ...targetMember } = target;
    prefill = { ...targetMember, ...contactOverride, exitDate: "", deathDate: "" };
  }

  return c.html(
    <Layout title={t("members.newMember")} user={user}>
      <PageHeader
        title={t("members.newMember")}
        backHref="/members"
        subtitle={t("common.requiredLegend")}
        actions={<FormActions formId="member-form" saveAndNew />}
      />
      <form id="member-form" method="post" action="/members/new" class="space-y-4 max-w-4xl">
        <NewMemberDraft ctx={draftCtx({ personId, linkMemberId, applicationId })} />
        {personId && <input type="hidden" name="personId" value={personId} />}
        {linkMemberId && <input type="hidden" name="linkMemberId" value={linkMemberId} />}
        {applicationId && <input type="hidden" name="applicationId" value={applicationId} />}
        {applicationId && !linkMemberId && (
          <p class="alert alert-info text-sm">{t("members.applicant.notice")}</p>
        )}
        {linkMemberId && (
          <p class="alert alert-info text-sm">
            {t(linkedWasArchived ? "members.relink.notice" : "members.relink.noticeActive")}
          </p>
        )}
        <StartStatusSelect value="" />
        <MemberFormFields m={prefill} />
        {canWriteBank && !linkMemberId && <BankDataSection m={prefill ?? {}} editable />}
        {applicationId && (
          <label class="label cursor-pointer justify-start gap-3 pointer-coarse:min-h-11">
            <input type="checkbox" name="notifyApplicant" class="checkbox" />
            <span class="text-sm">{t("members.form.notifyApplicant")}</span>
          </label>
        )}
        <div id="assignments-wrap">
          <Section title={t("members.form.assignments")} open actions={<AssignmentAddButton />}>
            <StatusPreview />
            <PassiveHint show={false} />
            <AssignmentsBox rows={copyRows} />
          </Section>
        </div>
      </form>
      <AssignmentModalScaffold />
    </Layout>,
  );
});

const draftCtx = (o: { personId?: string; linkMemberId?: string; applicationId?: string }) =>
  o.personId
    ? `person:${o.personId}`
    : o.linkMemberId
      ? `link:${o.linkMemberId}`
      : o.applicationId
        ? `app:${o.applicationId}`
        : "new";

// Entwurf der Neuanlage (localStorage, ohne Bankdaten, 7 Tage). Schlüssel je Kontext; Banner statt Auto-Wiederherstellung.
function NewMemberDraft({ ctx, rerender }: { ctx: string; rerender?: boolean }) {
  const texts = JSON.stringify({
    banner: t("members.draft.banner"),
    restore: t("members.draft.restore"),
    discard: t("members.draft.discard"),
  });
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `
      document.addEventListener('DOMContentLoaded', function () {
        var KEY = 'member-draft:' + ${JSON.stringify(ctx)}, TTL = 7 * 864e5, TX = ${texts};
        var form = document.getElementById('member-form'), skip = /^(iban|bic|accountHolder|personId|linkMemberId|applicationId|switchStatus|_action)$/;
        function save() {
          var data = [];
          new FormData(form).forEach(function (v, k) { if (!skip.test(k) && typeof v === 'string') data.push([k, v]); });
          localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), data: data }));
        }
        var timer; function later() { clearTimeout(timer); timer = setTimeout(save, 500); }
        form.addEventListener('input', later); form.addEventListener('change', later);
        document.body.addEventListener('assignment-modal', function () { setTimeout(save, 600); });
        form.addEventListener('submit', function () { clearTimeout(timer); });
        window.addEventListener('pagehide', function () { clearTimeout(timer); });
        if (${rerender ? "true" : "false"}) { save(); return; }
        var raw = localStorage.getItem(KEY), d; try { d = raw && JSON.parse(raw); } catch (e) {}
        if (d && Date.now() - d.at > TTL) { localStorage.removeItem(KEY); d = null; }
        if (!d) return;
        var bar = document.createElement('div'); bar.className = 'alert alert-info text-sm flex-wrap max-w-4xl mb-4';
        var msg = document.createElement('span'); msg.textContent = TX.banner; bar.appendChild(msg);
        function btn(label, fn) { var b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-sm'; b.textContent = label; b.onclick = fn; bar.appendChild(b); }
        btn(TX.restore, function () {
          var rows = {};
          d.data.forEach(function (kv) {
            if (/^assignment_/.test(kv[0])) { (rows[kv[0]] = rows[kv[0]] || []).push(kv[1]); return; }
            var els = form.querySelectorAll('[name="' + kv[0] + '"]');
            els.forEach(function (el) { if (el.type === 'radio' || el.type === 'checkbox') el.checked = el.value === kv[1]; else el.value = kv[1]; });
          });
          if (rows['assignment_role[]']) htmx.ajax('POST', '/members/assignments/rows', { values: rows, target: '#assignments-box', swap: 'outerHTML' });
          else { var sr = form.querySelector('input[name="startStatus"]:checked'); if (sr) sr.dispatchEvent(new Event('change', { bubbles: true })); }
          bar.remove();
        });
        btn(TX.discard, function () { localStorage.removeItem(KEY); bar.remove(); });
        form.parentNode.insertBefore(bar, form);
      });
    `,
      }}
    />
  );
}

type StartStatus = "active" | "passive" | "supporting";

function PassiveHint({ show }: { show: boolean }) {
  return (
    <p id="startStatusPassiveHint" class="text-sm opacity-70" hidden={!show}>
      {t("members.form.startStatusPassiveHint", { grenze: String(env.ACTIVE_AGE_LIMIT) })}
    </p>
  );
}

function StartStatusSelect({ value }: { value: StartStatus | "" }) {
  return (
    <fieldset class="space-y-2">
      <legend class="sr-only">{t("members.form.startStatus")}</legend>
      <a
        href="/help/members#status"
        class="link link-hover text-sm inline-flex items-center gap-1"
        target="_blank"
        rel="noopener"
      >
        <Icon name="icon-[tabler--help]" class="h-4 w-4" />
        {t("help.members.aria.context")}
      </a>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {(["active", "passive", "supporting"] as const).map((s) => (
          <label class="card bg-base-200 border-2 border-transparent cursor-pointer has-[:checked]:border-primary">
            <div class="card-body p-4 gap-1">
              <div class="flex items-center gap-2">
                <input
                  type="radio"
                  name="startStatus"
                  value={s}
                  class="radio radio-primary radio-sm"
                  checked={s === value}
                  required
                />
                <span class="font-semibold">{STATUS_LABELS[s]}</span>
              </div>
              <p class="text-xs opacity-70">{t(`members.form.startStatus.${s}`)}</p>
            </div>
          </label>
        ))}
      </div>
      <p id="startStatusError" class="text-error text-sm" role="alert" hidden>
        {t("members.form.startStatusRequired")}
      </p>
      <script
        dangerouslySetInnerHTML={{
          __html: `
        document.addEventListener('DOMContentLoaded', function () {
          var form = document.querySelector('input[name="startStatus"]').closest('form');
          function current() { var c = form.querySelector('input[name="startStatus"]:checked'); return c ? c.value : ''; }
          // Fördernd: Funktionen ausblenden und deaktivieren (nichts wird gesendet); Zeilen bleiben im DOM erhalten.
          var wrap = document.getElementById('assignments-wrap');
          function sync() {
            var off = current() === 'supporting';
            wrap.hidden = off;
            wrap.querySelectorAll('input,select,textarea,button').forEach(function (el) { el.disabled = off; });
          }
          document.body.addEventListener('htmx:afterSettle', sync);
          var err = document.getElementById('startStatusError');
          form.querySelectorAll('input[name="startStatus"]').forEach(function (r) {
            // Eigene Meldung bei der Kartengruppe statt der Browser-Blase am einzelnen Radio.
            r.addEventListener('invalid', function (e) { e.preventDefault(); err.hidden = false; err.scrollIntoView({ block: 'center' }); });
            r.addEventListener('change', function () {
              err.hidden = true;
              document.getElementById('startStatusPassiveHint').hidden = current() !== 'passive';
              sync();
            });
          });
          sync();
        });
      `,
        }}
      />
    </fieldset>
  );
}

// Vergleicht die gewählte Anlage-Auswahl mit dem abgeleiteten Status. Kinder/Jugend zählen als aktiv.
function checkStartStatus(
  choice: StartStatus,
  member: { exitDate: string | null; deathDate: string | null; birthDate: string | null },
  planned: Assignment[],
  name: string,
): { message: string; suggest?: StartStatus } | undefined {
  const derived = memberStatus(member, member.birthDate, planned);
  if (isFormer(derived)) return undefined;
  const grenze = String(env.ACTIVE_AGE_LIMIT);
  // Ohne Geburtsdatum gibt es keinen Altersstichtag: "passiv" lässt sich nicht prüfen.
  if (!member.birthDate && choice === "passive") {
    return {
      message: t("members.error.status.passiveNoBirthDate", { grenze, name }),
      suggest: derived === "active" ? "active" : "supporting",
    };
  }
  const datum = member.birthDate
    ? new Date(ageLimitDate(member.birthDate, env.ACTIVE_AGE_LIMIT)).toLocaleDateString("de-DE")
    : "";
  const runningActive = planned.find((a) => a.role.grantsActiveStatus && !a.to);
  const anyActive = planned.find((a) => a.role.grantsActiveStatus);
  const isActiveFamily = derived === "active" || derived === "children" || derived === "youth";
  const suggest = isActiveFamily
    ? derived === "active"
      ? "active"
      : undefined
    : (derived as StartStatus);
  if (choice === "active" && !isActiveFamily) {
    return derived === "passive"
      ? { message: t("members.error.status.activeAgeLimit", { grenze, datum, name }), suggest }
      : { message: t("members.error.status.activeNoRole", { name }), suggest };
  }
  if (choice === "passive" && derived !== "passive") {
    return derived === "supporting"
      ? { message: t("members.error.status.passiveNoRole", { grenze, datum, name }), suggest }
      : { message: t("members.error.status.passiveRunning", { grenze, datum, name }), suggest };
  }
  if (choice === "supporting" && derived !== "supporting") {
    const titel = (runningActive ?? anyActive)?.role.title ?? "";
    const status = STATUS_LABELS[derived].toLowerCase();
    return {
      message: t("members.error.status.supportingHasRole", { titel, name, status }),
      suggest,
    };
  }
  return undefined;
}

function rowsFromBody(body: Record<string, any>, allRoles: Role[]): AssignmentRowData[] {
  const col = (k: string) =>
    [body[`assignment_${k}[]`]].flat().filter((v) => v !== undefined) as string[];
  const [ids, roleIds, froms, tos, notes, idxs] = ["id", "role", "from", "to", "note", "idx"].map(
    col,
  );
  return roleIds.flatMap((roleId, i) => {
    const role = allRoles.find((r) => r.id === roleId);
    return role
      ? [
          {
            id: ids[i] ?? "",
            roleId,
            roleTitle: role.title,
            grantsActive: role.grantsActiveStatus,
            from: froms[i] || null,
            to: tos[i] || null,
            note: notes[i] || null,
            idx: idxs[i] ?? String(i),
          },
        ]
      : [];
  });
}

// Gemeinsame Validierung (Neuanlage und Edit): Pflichtfelder, bis ≥ von, keine zwei offenen Zuweisungen derselben Funktion.
function validateAssignment(
  v: { id?: string; roleId: string; from?: string | null; to?: string | null },
  others: { id?: string; roleId: string; to?: string | null }[],
  roles: { id: string; title: string }[],
): string | undefined {
  if (!v.roleId) return t("members.error.assignmentIncomplete");
  if (v.from && v.to && v.to < v.from) return t("members.error.assignmentRange");
  if (!v.to && others.some((o) => o.roleId === v.roleId && !o.to && (!v.id || o.id !== v.id))) {
    return t("members.error.duplicateRole", {
      role: roles.find((r) => r.id === v.roleId)?.title ?? v.roleId,
    });
  }
}

function parseAssignmentForm(body: Record<string, any>) {
  return {
    roleId: trimmed(body, "role"),
    from: trimmed(body, "from") || null,
    to: trimmed(body, "to") || null,
    note: normalizeNote(trimmed(body, "note")),
  };
}

// Modal-Antwort nach Speichern: Tabelle (+ Badge im Edit) und je nach Button Modal schließen oder leeres Formular.
async function assignmentResult(
  c: Context<{ Variables: Variables }>,
  box: any,
  more: boolean,
  form: any,
  badge?: any,
) {
  c.header("HX-Trigger", JSON.stringify({ "assignment-modal": more ? "more" : "close" }));
  return c.html(
    <>
      {box}
      {badge}
      {more && (
        <div id="assignment-modal-body" hx-swap-oob="innerHTML">
          {form}
        </div>
      )}
    </>,
  );
}

// POST /members/assignments/rows — Tabelle aus gesammelten Zeilen (Entwurf wiederherstellen)
memberRoutes.post("/assignments/rows", requireAuth("members:write"), async (c) => {
  const body = await c.req.parseBody({ all: true });
  return c.html(<AssignmentsBox rows={rowsFromBody(body, await fetchRoles())} />);
});

// GET /members/assignments/new — Modal-Inhalt der Neuanlage (kollektiert Zeilen clientseitig)
memberRoutes.get("/assignments/new", requireAuth("members:write"), async (c) => {
  return c.html(
    <AssignmentModalForm
      roles={await fetchRoles()}
      action="/members/assignments/validate"
      title={t("members.assignment.titleNew")}
      collect
    />,
  );
});

// POST /members/assignments/validate — zustandslos: neue Zeile + bereits gesammelte Zeilen
memberRoutes.post("/assignments/validate", requireAuth("members:write"), async (c) => {
  const body = await c.req.parseBody({ all: true });
  const roles = await fetchRoles();
  const rows = rowsFromBody(body, roles);
  const v = parseAssignmentForm(body);
  const err = validateAssignment(v, rows, roles);
  const form = (values: AssignmentFormValues, error?: string) => (
    <AssignmentModalForm
      roles={roles}
      action="/members/assignments/validate"
      title={t("members.assignment.titleNew")}
      collect
      values={values}
      error={error}
    />
  );
  if (err) return c.html(form(v, err), 422);
  const idx = String(Math.max(-1, ...rows.map((r) => Number(r.idx))) + 1);
  const role = roles.find((r) => r.id === v.roleId)!;
  rows.push({
    id: "",
    roleId: v.roleId,
    roleTitle: role.title,
    grantsActive: role.grantsActiveStatus,
    from: v.from,
    to: v.to,
    note: v.note,
    idx,
  });
  return assignmentResult(
    c,
    <AssignmentsBox rows={rows} />,
    trimmed(body, "more") === "1",
    form({}),
  );
});

// POST /members/new — create member (or link an existing person, see GET /new)
memberRoutes.post("/new", requireAuth("members:write"), async (c) => {
  const user = c.get("user");
  const canWriteBank = user.permissions.has("members:bank-data:write");
  const body = await c.req.parseBody({ all: true });
  const errors: Record<string, string> = {};

  const personId = trimmed(body, "personId") || undefined;
  const linkMemberId = trimmed(body, "linkMemberId") || undefined;
  // Re-linking reuses an existing member row, so bank data is only taken for brand-new members.
  const bank = canWriteBank && !linkMemberId ? parseBankData(body, errors) : null;
  const applicationId = trimmed(body, "applicationId") || undefined;
  const notifyApplicant = body.notifyApplicant === "on";

  let targetPersonId: string | undefined;
  let linkedWasArchived = false;
  if (linkMemberId) {
    if (
      user.memberScope &&
      user.memberScope.write !== "all" &&
      !(await fetchScoped(c, linkMemberId, "write"))
    )
      return c.notFound();
    const [target] = await db
      .select({
        personId: members.personId,
        exitDate: members.exitDate,
        deathDate: members.deathDate,
      })
      .from(members)
      .where(eq(members.id, linkMemberId));
    if (!target) return c.notFound();
    targetPersonId = target.personId;
    linkedWasArchived = !!(target.exitDate || target.deathDate);
  }

  const lastName = trimmed(body, "lastName");
  const firstName = trimmed(body, "firstName");
  const birthDate = trimmed(body, "birthDate");
  const entryDate = trimmed(body, "entryDate");
  const firstEntryDate = trimmed(body, "firstEntryDate") || null;

  if (!lastName) errors.lastName = t("common.required");
  if (!firstName) errors.firstName = t("common.required");
  if (!entryDate) errors.entryDate = t("common.required");
  if (firstEntryDate && entryDate && firstEntryDate > entryDate)
    errors.firstEntryDate = t("members.form.firstEntryDateAfterEntry");

  // Fördernd: keine Funktionen, gesendete Felder ignorieren.
  if ((trimmed(body, "switchStatus") || trimmed(body, "startStatus")) === "supporting")
    for (const k of ["id", "role", "from", "to", "note", "idx"]) delete body[`assignment_${k}[]`];

  // Parse assignments (keep rows unfiltered so index i stays aligned across role/from/to)
  const assignmentRoles = [body["assignment_role[]"]].flat() as string[];
  const assignmentFroms = [body["assignment_from[]"]].flat() as string[];
  const assignmentTos = [body["assignment_to[]"]].flat() as string[];
  const assignmentNotes = [body["assignment_note[]"]].flat() as (string | undefined)[];

  const allRolesForCheck = await fetchRoles();
  const submitted = assignmentRoles
    .map((roleId, i) => ({ roleId, from: assignmentFroms[i], to: assignmentTos[i] }))
    .filter((r) => r.roleId || r.from);
  for (let i = 0; i < submitted.length && !errors._assignments; i++) {
    const err = validateAssignment(submitted[i], submitted.slice(0, i), allRolesForCheck);
    if (err) errors._assignments = err;
  }

  // Auswahl aktiv/passiv/fördernd gegen den abgeleiteten Status prüfen (nur Anlegen, Server entscheidet).
  const startStatus = (trimmed(body, "switchStatus") ||
    trimmed(body, "startStatus")) as StartStatus;
  let statusConflict:
    | { message: string; suggest?: "active" | "passive" | "supporting" }
    | undefined;
  if (
    Object.keys(errors).length === 0 &&
    ["active", "passive", "supporting"].includes(startStatus)
  ) {
    const allRoles = await db.select().from(memberRoles);
    const planned = assignmentRoles.flatMap((r, i) => {
      const role = allRoles.find((x) => x.id === r);
      return role
        ? [{ from: assignmentFroms[i] || null, to: assignmentTos[i] || null, role } as Assignment]
        : [];
    });
    const exitDate = (body.exitDate as string) || null;
    const deathDate = (body.deathDate as string) || null;
    statusConflict = checkStartStatus(
      startStatus,
      { exitDate, deathDate, birthDate: birthDate || null },
      planned,
      `${firstName} ${lastName}`,
    );
    if (statusConflict) errors._status = statusConflict.message;
  }

  // Ergebnisstatus muss im Schreibbereich liegen (Entscheidung 5).
  if (Object.keys(errors).length === 0 && user.memberScope && user.memberScope.write !== "all") {
    const allRoles = await db.select().from(memberRoles);
    const planned = assignmentRoles.flatMap((r, i) => {
      const role = allRoles.find((x) => x.id === r);
      return role
        ? [{ from: assignmentFroms[i] || null, to: assignmentTos[i] || null, role } as Assignment]
        : [];
    });
    const resulting = memberStatus(
      {
        exitDate: (body.exitDate as string) || null,
        deathDate: (body.deathDate as string) || null,
      },
      birthDate || null,
      planned,
    );
    if (!inScope(user.memberScope.write, resulting)) errors._status = t("members.error.outOfScope");
  }

  if (Object.keys(errors).length > 0) {
    const m: Partial<Member> = {
      lastName,
      firstName,
      ...personContactEcho(body),
      birthDate,
      entryDate,
      exitDate: (body.exitDate as string) || null,
      deathDate: (body.deathDate as string) || null,
      ...(bank && { ...bank, iban: trimmed(body, "iban") }),
    };
    return c.html(
      <Layout title={t("members.newMember")} user={user}>
        <PageHeader
          title={t("members.newMember")}
          backHref="/members"
          subtitle={t("common.requiredLegend")}
          actions={<FormActions formId="member-form" saveAndNew />}
        />
        {errors._assignments && <div class="alert alert-error mb-4">{errors._assignments}</div>}
        {errors._status && !statusConflict && (
          <div class="alert alert-error mb-4">{errors._status}</div>
        )}
        <form id="member-form" method="post" action="/members/new" class="space-y-4 max-w-4xl">
          <NewMemberDraft ctx={draftCtx({ personId, linkMemberId, applicationId })} rerender />
          {personId && <input type="hidden" name="personId" value={personId} />}
          {linkMemberId && <input type="hidden" name="linkMemberId" value={linkMemberId} />}
          {applicationId && <input type="hidden" name="applicationId" value={applicationId} />}
          {applicationId && !linkMemberId && (
            <p class="alert alert-info text-sm">{t("members.applicant.notice")}</p>
          )}
          {linkMemberId && (
            <p class="alert alert-info text-sm">
              {t(linkedWasArchived ? "members.relink.notice" : "members.relink.noticeActive")}
            </p>
          )}
          {statusConflict && (
            <div class="alert alert-error text-sm flex-wrap">
              <span>{statusConflict.message}</span>
              {statusConflict.suggest && (
                <button
                  type="submit"
                  name="switchStatus"
                  value={statusConflict.suggest}
                  class="btn btn-sm"
                >
                  {t("members.form.createAs", {
                    status: STATUS_LABELS[statusConflict.suggest].toLowerCase(),
                  })}
                </button>
              )}
            </div>
          )}
          <StartStatusSelect value={startStatus} />
          <MemberFormFields m={m} errors={errors} />
          {canWriteBank && !linkMemberId && <BankDataSection m={m} editable errors={errors} />}
          {applicationId && (
            <label class="label cursor-pointer justify-start gap-3 pointer-coarse:min-h-11">
              <input
                type="checkbox"
                name="notifyApplicant"
                class="checkbox"
                checked={notifyApplicant}
              />
              <span class="text-sm">{t("members.form.notifyApplicant")}</span>
            </label>
          )}
          <div id="assignments-wrap" hidden={startStatus === "supporting"}>
            <Section title={t("members.form.assignments")} open actions={<AssignmentAddButton />}>
              <StatusPreview />
              <PassiveHint show={startStatus === "passive"} />
              <AssignmentsBox rows={rowsFromBody(body, await db.select().from(memberRoles))} />
            </Section>
          </div>
        </form>
        <AssignmentModalScaffold />
      </Layout>,
      422,
    );
  }

  const personFields = {
    lastName,
    firstName,
    ...personContactFromBody(body),
    birthDate: birthDate || null,
  };

  const { id: newMemberId } = await createMember({
    person: personFields,
    personId,
    dates: {
      entryDate,
      firstEntryDate,
      exitDate: (body.exitDate as string) || null,
      deathDate: (body.deathDate as string) || null,
    },
    bank,
    link:
      linkMemberId && targetPersonId
        ? { memberId: linkMemberId, personId: targetPersonId }
        : undefined,
    assignments: assignmentRoles.flatMap((memberRoleId, i) =>
      memberRoleId
        ? [
            {
              memberRoleId,
              from: assignmentFroms[i] || null,
              to: assignmentTos[i] || null,
              note: normalizeNote(assignmentNotes[i]),
            },
          ]
        : [],
    ),
    approve: applicationId ? { applicationId, reviewerId: user.id } : undefined,
  });

  if (applicationId && notifyApplicant && personFields.email) {
    const rejoin = !!(linkMemberId && linkedWasArchived);
    await sendMail({
      key: "application-approved",
      to: personFields.email,
      vars: buildVars("application-approved", { rejoin }, [
        {
          firstName: personFields.firstName,
          lastName: personFields.lastName,
          email: personFields.email,
        },
      ]),
    });
  }

  setFlash(c, t("members.flash.created"), "success");
  // Entwurf erst nach erfolgreichem Anlegen löschen: Layout-Skript entfernt den Schlüssel auf der Folgeseite.
  setCookie(c, "draft-clear", draftCtx({ personId, linkMemberId, applicationId }), {
    path: "/",
    maxAge: 60,
    httpOnly: false,
  });
  const saveAndNew = String(body._action ?? "") === "save_and_new";
  return c.redirect(saveAndNew ? "/members/new" : `/members/${newMemberId}`);
});

// ── Export sheet building ───────────────────────────────────────────────────

export type ExportOptions = {
  addr: boolean;
  contact: boolean;
  dates: boolean;
  gender: boolean;
  assignments: boolean;
};
export type ExportAssignmentRow = {
  memberId: string;
  roleTitle: string;
  note?: string | null;
  from: string | null;
  to: string | null;
};
export type ExportSheet = { name: string; header: string[]; rows: (string | Date | null)[][] };

export function buildExportSheets(
  rawMembers: Member[],
  rawAssignments: ExportAssignmentRow[],
  opts: ExportOptions,
): ExportSheet[] {
  const allMembers = rawMembers; // Reihenfolge wie übergeben (Sortierung der Liste)

  const header: string[] = [t("members.table.lastName"), t("members.table.firstName")];
  if (opts.gender) header.push(t("members.export.genderCol"));
  if (opts.dates)
    header.push(
      t("members.form.birthDate"),
      t("members.form.entryDate"),
      t("members.form.firstEntryDate"),
      t("members.form.exitDate"),
      t("members.form.deathDate"),
    );
  if (opts.addr)
    header.push(
      t("members.form.street"),
      t("members.form.houseNumber"),
      t("members.form.zip"),
      t("members.form.city"),
    );
  if (opts.contact)
    header.push(t("members.form.phone"), t("members.form.mobile"), t("members.form.email"));

  const GENDER: Record<string, string> = {
    male: t("members.form.genderMale"),
    female: t("members.form.genderFemale"),
  };
  const toDate = (s: string | null) => (s ? new Date(s + "T00:00:00") : null);

  const rows = allMembers.map((m) => {
    const row: (string | Date | null)[] = [m.lastName, m.firstName];
    if (opts.gender) row.push(GENDER[m.gender ?? ""] ?? t("members.form.genderNone"));
    if (opts.dates)
      row.push(
        toDate(m.birthDate),
        toDate(m.entryDate),
        toDate(m.firstEntryDate),
        toDate(m.exitDate),
        toDate(m.deathDate),
      );
    if (opts.addr) row.push(m.street ?? "", m.houseNumber ?? "", m.zip ?? "", m.city ?? "");
    if (opts.contact) row.push(m.phone ?? "", m.mobile ?? "", m.email ?? "");
    return row;
  });

  const sheets: ExportSheet[] = [{ name: t("members.export.sheetMembers"), header, rows }];

  if (opts.assignments) {
    const nameMap = new Map(allMembers.map((m) => [m.id, m]));
    const asgns = rawAssignments
      .filter((a) => nameMap.has(a.memberId))
      .sort((a, b) => {
        const ma = nameMap.get(a.memberId)!,
          mb = nameMap.get(b.memberId)!;
        const cmp = ma.lastName.localeCompare(mb.lastName, "de");
        if (cmp !== 0) return cmp;
        const cmp2 = ma.firstName.localeCompare(mb.firstName, "de");
        return cmp2 !== 0 ? cmp2 : (a.from ?? "").localeCompare(b.from ?? "");
      });

    const asgHeader = [
      t("members.table.lastName"),
      t("members.table.firstName"),
      t("members.form.role"),
      t("members.form.from"),
      t("members.form.to"),
      t("members.form.note"),
    ];
    const asgRows = asgns.map((a) => {
      const m = nameMap.get(a.memberId);
      return [
        m?.lastName ?? "",
        m?.firstName ?? "",
        a.roleTitle,
        toDate(a.from),
        toDate(a.to),
        singleLine(a.note ?? ""),
      ];
    });
    sheets.push({ name: t("members.export.sheetAssignments"), header: asgHeader, rows: asgRows });
  }

  return sheets;
}

// GET /members/export — xlsx download
memberRoutes.get("/export", requireAuth("members:read"), async (c) => {
  const q = c.req.query();
  const opts: ExportOptions = {
    addr: q.addr === "1",
    contact: q.contact === "1",
    dates: q.dates === "1",
    gender: q.gender === "1",
    assignments: q.assignments === "1",
  };

  const { search, sort, dir, statusFilter, roleFilter, ageFilter } = parseListQuery(
    q,
    c.req.queries("status") ?? [],
    c.req.queries("role") ?? [],
    c.req.queries("age") ?? [],
  );
  const scope = c.get("user").memberScope?.read;
  const exported = sortMembers(
    filterMembers(
      (await fetchMembersWithStatus(search || undefined)).filter((m) => inScope(scope, m.status)),
      statusFilter,
      roleFilter,
      ageFilter,
    ),
    sort,
    dir,
  );
  if (exported.length === 0) {
    setFlash(c, t("common.exportEmpty"), "error");
    const back = new URLSearchParams();
    for (const [k, v] of new URL(c.req.url).searchParams)
      if (
        k === "search" ||
        k === "status" ||
        k === "role" ||
        k === "age" ||
        k === "sort" ||
        k === "sort_dir"
      )
        back.append(k, v);
    return c.redirect(`/members?${back}`, 302);
  }
  const allMembers: Member[] = exported;
  const rawAssignments: ExportAssignmentRow[] = opts.assignments
    ? await db
        .select({
          memberId: memberRoleAssignments.memberId,
          roleTitle: memberRoles.title,
          from: memberRoleAssignments.from,
          to: memberRoleAssignments.to,
          note: memberRoleAssignments.note,
        })
        .from(memberRoleAssignments)
        .innerJoin(memberRoles, eq(memberRoles.id, memberRoleAssignments.memberRoleId))
    : [];

  const sheets = buildExportSheets(allMembers, rawAssignments, opts);

  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([sheet.header, ...sheet.rows]),
      sheet.name,
    );
  }

  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const filename = `${env.ORG_NAME.replace(/\s+/g, "_")}_mitglieder_${today}.xlsx`;

  c.header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  c.header("Content-Disposition", `attachment; filename="${filename}"`);
  return c.body(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
});

// GET /members/:id — view or edit
memberRoutes.get("/:id", requireAuth("members:read"), async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const m = await fetchScoped(c, c.req.param("id"), "read");
  if (!m) return c.notFound();

  const isEditor =
    user.permissions.has("members:write") && inScope(user.memberScope?.write, m.status);
  const canWriteBank = user.permissions.has("members:bank-data:write");
  const canReadBank = canWriteBank || user.permissions.has("members:bank-data:read");

  const canDelete =
    user.permissions.has("members:delete") && inScope(user.memberScope?.delete, m.status);
  const blockedBy = canDelete ? await findPersonBlockingLink(m.personId) : null;
  const assignedItemsCount = canDelete ? await countAssignedInventoryItems(m.id) : 0;

  const openRoles = m.assignments.filter((a) => !a.to);
  const roleItems = sortRoleItems(
    openRoles.map((a) => ({
      ...toRoleItem(a),
      label:
        roleLabel(a.role.title, a.note) +
        (a.from ? ` ${t("members.view.sinceDate", { date: formatDate(a.from) })}` : ""),
    })),
  );
  return c.html(
    <Layout title={`${m.firstName} ${m.lastName}`} user={user}>
      <PageHeader
        title={
          <>
            {m.firstName} {m.lastName}{" "}
            <StatusReasonPopover
              status={m.status}
              reason={explainMember(m, m.birthDate, m.assignments).reason}
            />{" "}
          </>
        }
        backHref="/members"
        returnTo={returnTo}
        actions={
          <DetailActions
            editHref={
              isEditor || canWriteBank ? withReturnTo(`/members/${m.id}/edit`, returnTo) : undefined
            }
            copyHref={isEditor ? `/members/new?copyFrom=${m.id}` : undefined}
            remove={
              canDelete && (
                <DeleteMemberButton
                  member={m}
                  blockedBy={blockedBy}
                  assignedItemsCount={assignedItemsCount}
                />
              )
            }
          />
        }
      />
      <ViewGrid>
        <ViewField label={t("members.form.lastName")} value={m.lastName} />
        <ViewField label={t("members.form.firstName")} value={m.firstName} />
        <ViewField
          label={t("members.form.birthDate")}
          value={m.birthDate ? formatDate(m.birthDate) : <BirthDateMissingBadge />}
        />
        {m.firstEntryDate && (
          <ViewField
            label={t("members.form.firstEntryDate")}
            value={formatDate(m.firstEntryDate)}
          />
        )}
        <ViewField label={t("members.form.entryDate")} value={formatDate(m.entryDate)} />
        <ViewField
          label={t("members.form.gender")}
          value={
            m.gender === "male"
              ? t("members.form.genderMale")
              : m.gender === "female"
                ? t("members.form.genderFemale")
                : t("members.form.genderNone")
          }
        />
        {m.exitDate && (
          <ViewField label={t("members.form.exitDate")} value={formatDate(m.exitDate)} />
        )}
        {m.deathDate && (
          <ViewField label={t("members.form.deathDate")} value={formatDate(m.deathDate)} />
        )}
      </ViewGrid>
      <Section title={t("members.contact.title")} open class="mt-6">
        <div class="space-y-6">
          <AddressView p={m} />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-6 mt-6">
          <ViewField label={t("members.form.phone")} value={m.phone} />
          <ViewField label={t("members.form.mobile")} value={m.mobile} />
          <ViewField label={t("members.form.email")} value={m.email} />
        </div>
      </Section>
      {openRoles.length > 0 && (
        <Section title={t("members.view.activeFunctions")} open>
          <div class="flex flex-wrap gap-2">
            {roleItems.map((r) => (
              <RoleChip item={r} warn={isEditor} class="" />
            ))}
          </div>
        </Section>
      )}
      {canReadBank && <BankDataSection m={m} editable={false} />}
      {user.permissions.has("training:read") && (
        <TrainingSection
          memberId={m.id}
          rows={sortRecords(await selectRecords().where(eq(trainingRecords.memberId, m.id)))}
          canWrite={user.permissions.has("training:write")}
          canDelete={user.permissions.has("training:delete")}
        />
      )}
    </Layout>,
  );
});

memberRoutes.get("/:id/edit", requireAuth("members:read"), async (c) => {
  const user = c.get("user");
  const returnTo = returnToOf(c);
  const id = c.req.param("id");
  const m = await fetchScoped(c, id, "read");
  if (!m) return c.notFound();
  const canWriteMaster =
    user.permissions.has("members:write") && inScope(user.memberScope?.write, m.status);
  if (!canWriteMaster && !user.permissions.has("members:bank-data:write"))
    return c.redirect(withReturnTo(`/members/${id}`, returnTo));
  if (!canWriteMaster) {
    // Nur Bankdaten-Schreibrecht: Formular enthält ausschließlich die Bankdaten.
    return c.html(
      <Layout title={`${m.firstName} ${m.lastName}`} user={user}>
        <PageHeader
          title={`${m.firstName} ${m.lastName}`}
          backHref="/members"
          returnTo={returnTo}
          actions={
            <FormActions
              formId="member-form"
              cancelHref={withReturnTo(`/members/${id}`, returnTo)}
            />
          }
        />
        <form id="member-form" method="post" action={`/members/${id}`} class="space-y-4 max-w-4xl">
          <ReturnToField returnTo={returnTo} />
          <BankDataSection m={m} editable />
        </form>
      </Layout>,
    );
  }

  const canWriteBank = user.permissions.has("members:bank-data:write");
  const canReadBank = canWriteBank || user.permissions.has("members:bank-data:read");

  return c.html(
    <Layout title={`${m.firstName} ${m.lastName}`} user={user}>
      <PageHeader
        title={
          <>
            {m.firstName} {m.lastName} <StatusBadgeSlot saved={m.status} />
          </>
        }
        backHref="/members"
        returnTo={returnTo}
        subtitle={t("common.requiredLegend")}
        actions={
          <>
            <FormActions
              formId="member-form"
              cancelHref={withReturnTo(`/members/${m.id}`, returnTo)}
            />
          </>
        }
      />
      <form id="member-form" method="post" action={`/members/${m.id}`} class="space-y-4 max-w-4xl">
        <ReturnToField returnTo={returnTo} />
        <MemberFormFields
          m={m}
          eventMails={!(await isOptedOut(m.personId))}
          topics={await topicPrefs(m.personId)}
        />
        {canReadBank && <BankDataSection m={m} editable={canWriteBank} />}
        <Section
          title={t("members.form.assignments")}
          open
          actions={!(m.exitDate || m.deathDate) && <AssignmentAddButton memberId={m.id} />}
        >
          <AssignmentsBox
            rows={m.assignments.map(toRowData)}
            memberId={m.id}
            readOnly={!!(m.exitDate || m.deathDate)}
          />
        </Section>
      </form>
      <AssignmentModalScaffold />
    </Layout>,
  );
});

// POST /members/:id — update member
memberRoutes.post("/:id", requireAuth(["members:write", "members:bank-data:write"]), async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const reactivateParam = c.req.query("reactivate");
  const canWriteBank = user.permissions.has("members:bank-data:write");

  const existing = await fetchScoped(c, id, "read");
  if (!existing) return c.notFound();
  const canWriteMaster =
    user.permissions.has("members:write") && inScope(user.memberScope?.write, existing.status);
  if (!canWriteMaster && !canWriteBank) return c.notFound();

  const body = await c.req.parseBody({ all: true });
  const returnTo = returnToOf(c, body);
  const errors: Record<string, string> = {};

  // Fields without permission are ignored, not rejected: bank-only users never touch master data.
  if (!canWriteMaster) {
    const bank = parseBankData(body, errors);
    if (errors.iban) {
      return c.html(
        <Layout title={`${existing.firstName} ${existing.lastName}`} user={user}>
          <form method="post" action={`/members/${id}`} class="space-y-4">
            <ReturnToField returnTo={returnTo} />
            <BankDataSection
              m={{ ...existing, ...bank, iban: trimmed(body, "iban") }}
              editable
              errors={errors}
            />
            <button type="submit" class="btn btn-primary">
              {t("common.save")}
            </button>
          </form>
        </Layout>,
        422,
      );
    }
    await db.update(members).set(bank).where(eq(members.id, id));
    setFlash(c, t("members.flash.saved"), "success");
    return c.redirect(withReturnTo(`/members/${id}`, returnTo));
  }
  const bank = canWriteBank ? parseBankData(body, errors) : null;

  const lastName = trimmed(body, "lastName");
  const firstName = trimmed(body, "firstName");
  const birthDate = trimmed(body, "birthDate");
  const entryDate = trimmed(body, "entryDate");
  const firstEntryDate = trimmed(body, "firstEntryDate") || null;
  const exitDate = (body.exitDate as string) || null;
  const deathDate = (body.deathDate as string) || null;

  if (!lastName) errors.lastName = t("common.required");
  if (!firstName) errors.firstName = t("common.required");
  if (!entryDate) errors.entryDate = t("common.required");
  if (firstEntryDate && entryDate && firstEntryDate > entryDate)
    errors.firstEntryDate = t("members.form.firstEntryDateAfterEntry");

  if (Object.keys(errors).length > 0) {
    const m = {
      ...existing,
      lastName,
      firstName,
      birthDate,
      entryDate,
      firstEntryDate,
      exitDate,
      deathDate,
      ...personContactEcho(body),
      ...(bank && { ...bank, iban: trimmed(body, "iban") }),
    };
    return c.html(
      <Layout title={`${firstName} ${lastName}`} user={user}>
        <PageHeader
          title={
            <>
              {firstName} {lastName} <StatusBadgeSlot saved={existing.status} />
            </>
          }
          backHref="/members"
          returnTo={returnTo}
          subtitle={t("common.requiredLegend")}
          actions={
            <>
              <FormActions
                formId="member-form"
                cancelHref={withReturnTo(`/members/${id}`, returnTo)}
              />
            </>
          }
        />
        <form id="member-form" method="post" action={`/members/${id}`} class="space-y-4 max-w-4xl">
          <ReturnToField returnTo={returnTo} />
          <MemberFormFields m={m} errors={errors} />
          {canWriteBank && <BankDataSection m={m} editable errors={errors} />}
          <Section
            title={t("members.form.assignments")}
            open
            actions={
              !(existing.exitDate || existing.deathDate) && <AssignmentAddButton memberId={id} />
            }
          >
            <AssignmentsBox
              rows={existing.assignments.map(toRowData)}
              memberId={id}
              readOnly={!!(existing.exitDate || existing.deathDate)}
            />
          </Section>
        </form>
        <AssignmentModalScaffold />
      </Layout>,
      422,
    );
  }

  // Reactivation check: was archived before, will not be after save
  const wasArchived = isFormer(existing.status);
  const willBeArchived = !!(exitDate || deathDate);
  const isReactivation = wasArchived && !willBeArchived;
  const autoClosedAssignments = existing.assignments.filter((a) => a.autoClosed);

  if (isReactivation && autoClosedAssignments.length > 0 && reactivateParam === undefined) {
    const formData: Record<string, string | string[]> = {
      lastName,
      firstName,
      street: (body.street as string) ?? "",
      houseNumber: (body.houseNumber as string) ?? "",
      zip: (body.zip as string) ?? "",
      city: (body.city as string) ?? "",
      gender: (body.gender as string) ?? "",
      birthDate,
      entryDate,
      firstEntryDate: firstEntryDate ?? "",
      exitDate: exitDate ?? "",
      deathDate: deathDate ?? "",
      ...(canWriteBank && {
        iban: trimmed(body, "iban"),
        bic: trimmed(body, "bic"),
        accountHolder: trimmed(body, "accountHolder"),
      }),
      phone: (body.phone as string) ?? "",
      mobile: (body.mobile as string) ?? "",
      email: (body.email as string) ?? "",
    };

    return c.html(
      <Layout title={`${firstName} ${lastName}`} user={user}>
        <PageHeader
          title={
            <>
              {firstName} {lastName} <StatusBadgeSlot saved={existing.status} />
            </>
          }
          backHref="/members"
          returnTo={returnTo}
          subtitle={t("common.requiredLegend")}
          actions={
            <>
              <FormActions
                formId="member-form"
                cancelHref={withReturnTo(`/members/${id}`, returnTo)}
              />
            </>
          }
        />
        <form id="member-form" method="post" action={`/members/${id}`} class="space-y-4 max-w-4xl">
          <ReturnToField returnTo={returnTo} />
          <MemberFormFields
            m={{
              ...existing,
              lastName,
              firstName,
              birthDate,
              entryDate,
              firstEntryDate,
              exitDate,
              deathDate,
              ...personContactEcho(body),
            }}
          />
          <Section
            title={t("members.form.assignments")}
            open
            actions={
              !(existing.exitDate || existing.deathDate) && <AssignmentAddButton memberId={id} />
            }
          >
            <AssignmentsBox
              rows={existing.assignments.map(toRowData)}
              memberId={id}
              readOnly={!!(existing.exitDate || existing.deathDate)}
            />
          </Section>
        </form>
        <AssignmentModalScaffold />
        <ReactivationModal memberId={id} formData={formData} />
      </Layout>,
    );
  }

  await updateMember({
    memberId: id,
    personId: existing.personId,
    person: { lastName, firstName, ...personContactFromBody(body), birthDate: birthDate || null },
    dates: { entryDate, firstEntryDate, exitDate: exitDate || null, deathDate: deathDate || null },
    bank,
    wasArchived: !!(existing.exitDate || existing.deathDate),
    reopenAutoClosed: isReactivation && reactivateParam === "1",
  });

  if (body.eventMailsForm) {
    await setEventMailsEnabled(existing.personId, body.eventMails === "on", "admin");
    await saveTopicPrefs(existing.personId, [body.topics ?? []].flat().map(String), "admin");
  }
  setFlash(c, t("members.flash.saved"), "success");
  // Fällt das Mitglied durch die Änderung aus dem Lesebereich (Austritt, Geburtsdatum), wäre das Detail ein 404.
  const after = await fetchMember(id);
  return c.redirect(
    after && inScope(user.memberScope?.read, after.status)
      ? withReturnTo(`/members/${id}`, returnTo)
      : "/members",
  );
});

// ── Funktionszuweisungen (Edit: sofort persistent) ───────────────────────────

async function assignmentsAfterChange(
  c: Context<{ Variables: Variables }>,
  id: string,
  more: boolean,
) {
  const m = (await fetchMember(id))!;
  const roles = await fetchRoles();
  const form = (
    <AssignmentModalForm
      roles={roles}
      action={`/members/${id}/assignments`}
      title={t("members.assignment.titleNew")}
    />
  );
  return assignmentResult(
    c,
    <AssignmentsBox rows={m.assignments.map(toRowData)} memberId={id} />,
    more,
    form,
    <StatusBadgeSlot saved={m.status} oob />,
  );
}

const isArchived = (m: { exitDate: string | null; deathDate: string | null }) =>
  !!(m.exitDate || m.deathDate);

memberRoutes.get("/:id/assignments/new", requireAuth("members:write"), async (c) => {
  const id = c.req.param("id");
  if (!(await fetchScoped(c, id, "write"))) return c.notFound();
  return c.html(
    <AssignmentModalForm
      roles={await fetchRoles()}
      action={`/members/${id}/assignments`}
      title={t("members.assignment.titleNew")}
    />,
  );
});

memberRoutes.get("/:id/assignments/:aid/edit", requireAuth("members:write"), async (c) => {
  const id = c.req.param("id");
  const a = (await fetchScoped(c, id, "write"))?.assignments.find(
    (x) => x.id === c.req.param("aid"),
  );
  if (!a) return c.notFound();
  return c.html(
    <AssignmentModalForm
      roles={await fetchRoles()}
      action={`/members/${id}/assignments/${a.id}`}
      title={t("members.assignment.titleEdit")}
      values={{
        roleId: a.memberRoleId,
        from: a.from ?? undefined,
        to: a.to ?? "",
        note: a.note ?? "",
      }}
    />,
  );
});

async function saveAssignment(c: Context<{ Variables: Variables }>, aid?: string) {
  const id = c.req.param("id")!;
  const m = await fetchScoped(c, id, "write");
  if (!m) return c.notFound();
  if (isArchived(m)) return c.body(null, 403);
  if (aid && !m.assignments.some((a) => a.id === aid)) return c.notFound();
  const body = await c.req.parseBody({ all: true });
  const roles = await fetchRoles();
  const v = parseAssignmentForm(body);
  const err = validateAssignment(
    { ...v, id: aid },
    m.assignments.map((a) => ({ id: a.id, roleId: a.memberRoleId, to: a.to })),
    roles,
  );
  if (err) {
    const action = aid ? `/members/${id}/assignments/${aid}` : `/members/${id}/assignments`;
    return c.html(
      <AssignmentModalForm
        roles={roles}
        action={action}
        title={t(aid ? "members.assignment.titleEdit" : "members.assignment.titleNew")}
        values={v}
        error={err}
      />,
      422,
    );
  }
  const vals = { memberId: id, memberRoleId: v.roleId, from: v.from, to: v.to, note: v.note };
  if (aid)
    await db
      .update(memberRoleAssignments)
      .set(vals)
      .where(and(eq(memberRoleAssignments.id, aid), eq(memberRoleAssignments.memberId, id)));
  else await db.insert(memberRoleAssignments).values(vals);
  return assignmentsAfterChange(c, id, trimmed(body, "more") === "1" && !aid);
}

memberRoutes.post("/:id/assignments", requireAuth("members:write"), (c) => saveAssignment(c));
memberRoutes.post("/:id/assignments/:aid", requireAuth("members:write"), (c) =>
  saveAssignment(c, c.req.param("aid")),
);

memberRoutes.post("/:id/assignments/:aid/delete", requireAuth("members:write"), async (c) => {
  const id = c.req.param("id");
  const m = await fetchScoped(c, id, "write");
  if (!m) return c.notFound();
  if (isArchived(m)) return c.body(null, 403);
  await db
    .delete(memberRoleAssignments)
    .where(
      and(eq(memberRoleAssignments.id, c.req.param("aid")), eq(memberRoleAssignments.memberId, id)),
    );
  const fresh = (await fetchMember(id))!;
  return c.html(
    <>
      <AssignmentsBox rows={fresh.assignments.map(toRowData)} memberId={id} />
      <StatusBadgeSlot saved={fresh.status} oob />
    </>,
  );
});

// POST /members/:id/delete — permanently deletes the member AND its person record
// (name, address, contact data). Role assignments cascade at the DB level. Blocked
// (not cascaded further) if the same person still has a donor profile or is linked
// to an application — see findPersonBlockingLink.
memberRoutes.post("/:id/delete", requireAuth("members:delete"), async (c) => {
  const id = c.req.param("id");
  const existing = await fetchScoped(c, id, "delete");
  if (!existing) return c.notFound();

  const blockedBy = await findPersonBlockingLink(existing.personId);
  if (blockedBy) {
    setFlash(
      c,
      t(
        `members.delete.blocked${blockedBy === "donor" ? "Donor" : blockedBy === "loan" ? "Loan" : "Application"}`,
      ),
      "error",
    );
    return c.redirect(`/members/${id}`);
  }

  await db.transaction(async (tx) => {
    await tx.delete(members).where(eq(members.id, id));
    await tx.delete(persons).where(eq(persons.id, existing.personId));
  });

  setFlash(c, t("members.flash.deleted"), "success");
  return c.redirect("/members");
});
