import { Hono } from "hono";
import { asc } from "drizzle-orm";
import * as XLSX from "xlsx";
import { db } from "../db/index.js";
import { members, persons, anniversaryYears } from "../db/schema/index.js";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { Layout } from "../components/layout.js";
import { HeaderAction, PageHeader } from "../components/page-header.js";
import { setFlash } from "../lib/flash.js";
import { memberStatus } from "../lib/member-status.js";
import { loadMembersWithRelations } from "../lib/members-query.js";
import {
  filterByYears,
  generateEvents,
  mergeEvents,
  type AnniversaryEvent,
} from "../lib/anniversaries.js";
import { buildListUrl, parseMulti } from "../lib/list-query.js";
import { FilterDialog, navFilterLabels } from "../components/filter-dialog.js";
import { Icon } from "../components/icon.js";
import { QuickRangeFilter } from "../components/quick-range-filter.js";
import { addMonths, parseRange, rangeParams, rangePresets, todayStr } from "../lib/quick-range.js";
import { formatDate } from "../lib/format.js";
import { env } from "../env.js";
import { inScope } from "../lib/member-scope.js";
import { StatusBadge, STATUS_LABELS } from "../components/status-badge.js";
import { t } from "../i18n/index.js";
import { TitleSwitch } from "../components/title-switch.js";
import { anniversaryViews, renderYears } from "./anniversary-years.js";

export const anniversaryRoutes = new Hono<{ Variables: Variables }>();

// ── Types ────────────────────────────────────────────────────────────────────

type Person = typeof persons.$inferSelect;
type MemberRow = typeof members.$inferSelect;
// birthDate is nullable in `persons` and optional for a member too (sometimes unknown).
type Member = Omit<Person, "id" | "birthDate"> & MemberRow & { birthDate: string | null };

function flattenMember({
  person,
  ...m
}: { person: Person | null } & MemberRow & Record<string, unknown>): Member {
  return { ...(person as Person), ...m } as Member;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const MONTH_KEYS = [
  "month.january",
  "month.february",
  "month.march",
  "month.april",
  "month.may",
  "month.june",
  "month.july",
  "month.august",
  "month.september",
  "month.october",
  "month.november",
  "month.december",
] as const satisfies ReadonlyArray<Parameters<typeof t>[0]>;

function formatMonth(yyyymm: string): string {
  const [y, m] = yyyymm.split("-");
  return `${t(MONTH_KEYS[parseInt(m, 10) - 1])} ${y}`;
}

// ── Components ────────────────────────────────────────────────────────────────

const KIND_FILTERS = ["service", "membership", "birthdays"] as const;
const BIRTHDAYS_FILTER = "birthdays";

// Empty/invalid selection means "all kinds active" (also covers legacy ?filter=all).
function parseKindFilters(raw: string[] | undefined): string[] {
  const parsed = parseMulti(raw, KIND_FILTERS);
  return parsed.length ? parsed : [...KIND_FILTERS];
}

// OR across the active kinds.
function filterEvents(events: AnniversaryEvent[], filters: string[]): AnniversaryEvent[] {
  return events.filter((e) =>
    e.kind === "birthday"
      ? filters.includes(BIRTHDAYS_FILTER)
      : e.types?.some((ty) => filters.includes(ty)),
  );
}

function anniversaryLabel(e: AnniversaryEvent): string {
  if (e.types?.length === 2) return t("anniversaries.event.serviceAndMembership");
  return t(
    e.types?.[0] === "membership"
      ? "anniversaries.event.membership"
      : "anniversaries.event.service",
  );
}

function EventRow({
  event: e,
  past,
  divider,
}: {
  event: AnniversaryEvent;
  past: boolean;
  divider: boolean;
}) {
  const yearsCol =
    e.kind === "birthday"
      ? t("anniversaries.event.yearsDisplay", { years: e.years })
      : e.title
        ? t("anniversaries.event.yearsWithTitle", { title: e.title, years: e.years })
        : t("anniversaries.event.yearsDisplay", { years: e.years });
  const border = divider ? " border-t border-base-300" : "";

  // Fördernde bekommen in der Liste kein Status-Badge.
  const statusBadge = e.status === "supporting" ? null : <StatusBadge status={e.status} compact />;
  const kindBadge =
    e.kind === "birthday" ? (
      <span class="badge badge-outline badge-sm">{t("anniversaries.event.birthday")}</span>
    ) : (
      <span class="badge badge-warning badge-outline badge-sm">{anniversaryLabel(e)}</span>
    );

  // unter sm: Grid statt Tabellenzeile (Name | Jahre, darunter Datum, Ehrung und Badges)
  const m = "max-sm:border-0 max-sm:p-0";
  return (
    <tr
      class={`max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:gap-y-1 max-sm:px-3 max-sm:py-3 ${divider ? "max-sm:border-t max-sm:border-base-300" : ""}${past ? " opacity-40" : ""}`}
    >
      <td
        class={`whitespace-nowrap text-sm pl-6 max-sm:order-3 max-sm:col-span-2 max-sm:flex max-sm:flex-wrap max-sm:items-baseline max-sm:gap-x-3 max-sm:gap-y-1 max-sm:whitespace-normal max-sm:text-base-content/60 ${m}${border}`}
      >
        {(e.days ?? [e.date]).map((d) => (
          <div>{formatDate(d)}</div>
        ))}
        {e.ceremonyDate && (
          <div class="text-xs text-base-content/60">
            {t("anniversaries.event.jubDate", { date: formatDate(e.ceremonyDate) })}
          </div>
        )}
        <div class="sm:hidden flex flex-wrap gap-1">
          {statusBadge}
          {kindBadge}
        </div>
      </td>
      <td class={`max-sm:order-1 ${m}${border}`}>
        <a
          href={`/members/${e.memberId}`}
          data-return
          class="link link-hover font-medium max-sm:font-bold"
        >
          {e.lastName}, {e.firstName}
        </a>
      </td>
      <td class={`max-sm:hidden${border}`}>{statusBadge}</td>
      <td class={`max-sm:hidden${border}`}>{kindBadge}</td>
      <td
        class={`text-right text-sm tabular-nums whitespace-nowrap max-sm:order-2 max-sm:font-bold ${m}${border}`}
      >
        {yearsCol}
      </td>
    </tr>
  );
}

function EventList({
  events,
  today,
  filters,
}: {
  events: AnniversaryEvent[];
  today: string;
  filters: string[];
}) {
  const filtered = mergeEvents(filterEvents(events, filters));

  if (!filtered.length) {
    return <p class="text-center opacity-50 py-8">{t("anniversaries.empty")}</p>;
  }

  const groups = new Map<string, AnniversaryEvent[]>();
  for (const e of filtered) {
    const key = e.date.slice(0, 7);
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = [];
      groups.set(key, bucket);
    }
    bucket.push(e);
  }

  return (
    <div>
      <table class="table sm:table-zebra w-full [&_tbody_td]:border-b-0">
        {[...groups.entries()].map(([month, evs], gi, all) => (
          <tbody>
            <tr class="month-row">
              <td
                colspan={5}
                class="bg-neutral text-lg font-bold text-neutral-content border-l-4 border-gold pt-2 pb-1"
              >
                {formatMonth(month)}
              </td>
            </tr>
            {evs.map((e, i) => (
              <EventRow event={e} past={(e.ceremonyDate ?? e.date) < today} divider={i > 0} />
            ))}
            {gi < all.length - 1 && (
              <tr aria-hidden="true" class="!bg-transparent">
                <td colspan={5} class="h-8 p-0 max-sm:h-3"></td>
              </tr>
            )}
          </tbody>
        ))}
      </table>
    </div>
  );
}

// ── Export modal ─────────────────────────────────────────────────────────────

function AnniversariesExportModal() {
  return (
    <>
      <dialog id="ann-export-modal" class="modal">
        <div class="modal-box">
          <h3 class="font-bold text-lg mb-4">{t("common.excelExport")}</h3>
          <p class="text-sm opacity-60 mb-4">{t("anniversaries.export.subtitle")}</p>
          <div class="space-y-3">
            <label class="flex items-center gap-2 cursor-pointer pointer-coarse:min-h-11">
              <input type="checkbox" id="exp-ann-contact" class="checkbox checkbox-sm" />
              <span>
                {t("anniversaries.export.contact")}{" "}
                <span class="opacity-50 text-xs">{t("anniversaries.export.contactHint")}</span>
              </span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer pointer-coarse:min-h-11">
              <input type="checkbox" id="exp-ann-addr" class="checkbox checkbox-sm" />
              <span>
                {t("anniversaries.export.address")}{" "}
                <span class="opacity-50 text-xs">{t("anniversaries.export.addressHint")}</span>
              </span>
            </label>
          </div>
          <div class="modal-action">
            <button id="ann-export-download" class="btn btn-primary">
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
          var fields=['contact','addr'];
          fields.forEach(function(f){
            var el=document.getElementById('exp-ann-'+f);
            var s=localStorage.getItem('ann_export_'+f);
            el.checked=s===null?false:s==='1';
            el.addEventListener('change',function(){localStorage.setItem('ann_export_'+f,el.checked?'1':'0');});
          });
          document.getElementById('ann-export-download').addEventListener('click',function(){
            var url=new URL(window.location.href);
            var p=new URLSearchParams();
            ['range','rel','dir','ref','yr','start','end'].forEach(function(k){var v=url.searchParams.get(k);if(v)p.set(k,v);});
            url.searchParams.getAll('filter').forEach(function(f){p.append('filter',f)});
            var gte=url.searchParams.get('gte');if(gte)p.set('gte',gte);
            url.searchParams.getAll('mod').forEach(function(m){p.append('mod',m)});
            if(document.getElementById('exp-ann-contact').checked)p.set('contact','1');
            if(document.getElementById('exp-ann-addr').checked)p.set('addr','1');
            var fr=document.createElement('iframe');fr.hidden=true;fr.src='/anniversaries/export?'+p;document.body.appendChild(fr);setTimeout(function(){fr.remove()},60000);
            document.getElementById('ann-export-modal').close();
          });
        })();
      `,
        }}
      />
    </>
  );
}

// ── Route ─────────────────────────────────────────────────────────────────────

anniversaryRoutes.get("/", requireAuth(["members:read", "anniversary-years:read"]), async (c) => {
  const user = c.get("user")!;
  const perms = user.permissions as Set<string>;
  // Jahre-Ansicht, wenn gewünscht oder wenn nur dieses Recht vorhanden ist.
  if (
    (c.req.query("view") === "years" || !perms.has("members:read")) &&
    perms.has("anniversary-years:read")
  )
    return renderYears(c);
  const today = todayStr();

  const range = parseRange(
    c.req.query(),
    today,
    "future",
    { start: today, end: addMonths(today, 12) },
    env.ANNIVERSARY_CUTOFF,
  );
  const baseRange = parseRange(
    {},
    today,
    "future",
    { start: today, end: addMonths(today, 12) },
    env.ANNIVERSARY_CUTOFF,
  );
  const { start, end } = range;
  const rp = rangeParams(range);
  const filters = parseKindFilters(c.req.queries("filter"));
  const gteRaw = c.req.query("gte") || "";
  const gte = parseInt(gteRaw, 10) || 0;
  const mods = c.req.queries("mod") ?? [];

  const [memberRows, ayRows] = await Promise.all([
    loadMembersWithRelations(),
    db
      .select()
      .from(anniversaryYears)
      .orderBy(asc(anniversaryYears.kind), asc(anniversaryYears.year)),
  ]);

  const membersWithStatus = memberRows.map((row) => {
    const m = flattenMember(row);
    return {
      ...m,
      status: memberStatus(m, m.birthDate, row.assignments),
    };
  });

  let events = generateEvents(
    membersWithStatus.filter((m) => inScope(user.memberScope?.read, m.status)),
    ayRows,
    env.ANNIVERSARY_CUTOFF,
    start,
    end,
  );
  events = filterEvents(events, filters);
  events = filterByYears(events, gte, mods);

  // alle Arten aktiv = keine Einschränkung, nicht in der URL
  const kindsParam = filters.length === KIND_FILTERS.length ? [] : filters;
  const qs = (extra: Record<string, string | string[]>) =>
    buildListUrl(
      "/anniversaries",
      { ...rp, filter: kindsParam, gte: gte > 0 ? gte : undefined, mod: mods },
      extra,
    );

  const presets = rangePresets(today, "future", env.ANNIVERSARY_CUTOFF);

  return c.html(
    <Layout title={t("anniversaries.title")} user={user}>
      <div class="max-w-4xl mx-auto">
        <div class="contents">
          <PageHeader
            title={<TitleSwitch items={anniversaryViews(perms, false)} />}
            actions={
              <HeaderAction
                icon="icon-[tabler--download]"
                label={t("common.export")}
                onclick="document.getElementById('ann-export-modal').showModal()"
                disabled={events.length === 0 ? t("common.exportEmpty") : undefined}
              />
            }
          />

          <FilterDialog
            navbar
            id="anniversaries-filter-dialog"
            labels={navFilterLabels()}
            hidden={[]}
            sections={[
              {
                type: "custom",
                param: "range",
                half: true,
                title: t("filter.quick.label"),
                selected: range.mode === "default" ? [] : ["1"],
                node: (
                  <QuickRangeFilter
                    presets={presets}
                    range={range}
                    base={baseRange}
                    dir="future"
                    action="/anniversaries"
                    cutoff
                    note={t("anniversaries.rangeHint")}
                    bare
                    href={(p) => qs(p)}
                  />
                ),
              },
              {
                type: "custom",
                param: "gte",
                half: true,
                last: true,
                title: t("anniversaries.minYears.label"),
                selected: gte > 0 ? ["1"] : [],
                defaults: [],
                node: (
                  <label class="input h-11 w-full">
                    <input
                      type="number"
                      inputmode="numeric"
                      name="gte"
                      min="1"
                      value={gte > 0 ? String(gte) : ""}
                      placeholder={t("anniversaries.minYears.placeholder")}
                    />
                    <span class="opacity-60">{t("anniversaries.minYears.unit")}</span>
                  </label>
                ),
              },
              {
                type: "chips",
                param: "filter",
                title: t("anniversaries.filter.kind"),
                selected: filters,
                defaults: [...KIND_FILTERS],
                minOne: true,
                options: [
                  {
                    value: "service",
                    label: t("anniversaries.filter.service"),
                    icon: "icon-[tabler--award]",
                    color: "var(--color-info)",
                  },
                  {
                    value: "membership",
                    label: t("anniversaries.filter.membership"),
                    icon: "icon-[tabler--users]",
                    color: "var(--color-success)",
                  },
                  {
                    value: "birthdays",
                    label: t("anniversaries.filter.birthdays"),
                    icon: "icon-[tabler--cake]",
                    color: "var(--color-warning)",
                  },
                ],
              },
              {
                type: "custom",
                param: "mod",
                title: t("anniversaries.filter.years"),
                selected: mods,
                defaults: [],
                node: (
                  <div class="grid grid-cols-2 gap-2">
                    {(
                      [
                        ["5", "halfRoundYears", [5, 15, 25, 35]],
                        ["10", "roundYears", [10, 20, 30, 40]],
                      ] as const
                    ).map(([v, k, ex]) => (
                      <label class="group flex cursor-pointer select-none flex-col gap-2 rounded-box border-[1.5px] border-base-300 px-3 py-2 text-base-content/60 has-checked:border-primary has-checked:bg-primary/10 has-checked:text-base-content has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary">
                        <input
                          type="checkbox"
                          class="sr-only"
                          name="mod"
                          value={v}
                          checked={mods.includes(v)}
                        />
                        <span class="flex items-center justify-between gap-2">
                          <b class="text-sm">{t(`anniversaries.filter.${k}`)}</b>
                          <span class="grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] border-base-300 text-transparent group-has-checked:border-primary group-has-checked:bg-primary group-has-checked:text-primary-content">
                            <Icon name="icon-[tabler--check]" class="h-3.5 w-3.5" />
                          </span>
                        </span>
                        <span class="flex flex-wrap items-center gap-1">
                          {ex.map((n) => (
                            <span class="grid h-6 min-w-6 place-items-center rounded-full bg-base-200 px-1 text-xs font-bold text-base-content/60 group-has-checked:bg-primary group-has-checked:text-primary-content">
                              {n}
                            </span>
                          ))}
                          <span class="text-xs opacity-50">…</span>
                        </span>
                      </label>
                    ))}
                  </div>
                ),
              },
            ]}
          />
        </div>

        <EventList events={events} today={today} filters={filters} />
        <AnniversariesExportModal />
      </div>
    </Layout>,
  );
});

// GET /anniversaries/export — xlsx download
anniversaryRoutes.get("/export", requireAuth("members:read"), async (c) => {
  const scope = c.get("user").memberScope?.read;
  const q = c.req.query();
  const today = todayStr();
  const { start, end } = parseRange(
    q,
    today,
    "future",
    { start: today, end: addMonths(today, 12) },
    env.ANNIVERSARY_CUTOFF,
  );
  const filters = parseKindFilters(c.req.queries("filter"));
  const inclContact = q.contact === "1";
  const inclAddr = q.addr === "1";
  const gte = parseInt(q.gte || "", 10) || 0;
  const mods = c.req.queries("mod") ?? [];

  const [memberRows, ayRows] = await Promise.all([
    loadMembersWithRelations(),
    db
      .select()
      .from(anniversaryYears)
      .orderBy(asc(anniversaryYears.kind), asc(anniversaryYears.year)),
  ]);

  const flatMembers = memberRows.map((row) => flattenMember(row));

  const membersWithStatus = flatMembers.map((m, i) => ({
    ...m,
    status: memberStatus(m, m.birthDate, memberRows[i].assignments),
  }));

  let events = generateEvents(
    membersWithStatus.filter((m) => inScope(scope, m.status)),
    ayRows,
    env.ANNIVERSARY_CUTOFF,
    start,
    end,
  );
  events = filterEvents(events, filters);
  events = filterByYears(events, gte, mods);

  if (events.length === 0) {
    setFlash(c, t("common.exportEmpty"), "error");
    const back = new URLSearchParams();
    for (const [k, v] of new URL(c.req.url).searchParams)
      if (k !== "contact" && k !== "addr") back.append(k, v);
    return c.redirect(`/anniversaries?${back}`, 302);
  }

  const memberMap = new Map(flatMembers.map((m) => [m.id, m]));

  const header: string[] = [
    t("anniversaries.export.colDate"),
    t("anniversaries.export.colCeremony"),
    t("members.form.lastName"),
    t("members.form.firstName"),
    t("members.table.status"),
    t("anniversaries.export.colEventType"),
    t("anniversaries.export.colYears"),
    t("anniversaries.export.colTitle"),
  ];
  if (inclContact)
    header.push(t("members.form.phone"), t("members.form.mobile"), t("members.form.email"));
  if (inclAddr)
    header.push(
      t("members.form.street"),
      t("members.form.houseNumber"),
      t("members.form.zip"),
      t("members.form.city"),
    );

  const rows = events.map((e) => {
    const row: (string | Date | number | null)[] = [
      new Date(e.date + "T00:00:00"),
      e.ceremonyDate ? new Date(e.ceremonyDate + "T00:00:00") : "",
      e.lastName,
      e.firstName,
      STATUS_LABELS[e.status],
      e.kind === "birthday" ? t("anniversaries.event.birthday") : anniversaryLabel(e),
      e.years,
      e.title ?? "",
    ];
    const m = memberMap.get(e.memberId);
    if (inclContact) row.push(m?.phone ?? "", m?.mobile ?? "", m?.email ?? "");
    if (inclAddr) row.push(m?.street ?? "", m?.houseNumber ?? "", m?.zip ?? "", m?.city ?? "");
    return row;
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([header, ...rows]),
    t("anniversaries.export.sheetName"),
  );

  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const exportDate = today.replace(/-/g, "");
  const filename = `${env.ORG_NAME.replace(/\s+/g, "_")}_jubilaeen_${exportDate}_${start.replace(/-/g, "")}_${end.replace(/-/g, "")}.xlsx`;

  c.header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  c.header("Content-Disposition", `attachment; filename="${filename}"`);
  return c.body(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
});
