import { Hono, type Context } from "hono";
import { RowLink, rowClick } from "../components/row-link.js";
import { returnToOf, withReturnTo } from "../lib/return-to.js";
import { and, asc, desc, eq, ilike, isNull, or } from "drizzle-orm";
import { db } from "../db/index.js";
import { events, mailLog, members, persons } from "../db/schema/index.js";
import { requireAuth, type Variables, type AuthedUser } from "../middleware/auth.js";
import { Layout } from "../components/layout.js";
import {
  ActionContent,
  ActionMenu,
  DetailActions,
  FormActions,
  HeaderAction,
  PageHeader,
} from "../components/page-header.js";
import { Field, FieldGroup, ViewField, ViewGrid } from "../components/field.js";
import { Icon } from "../components/icon.js";
import { Menu } from "../components/menu.js";
import type { IconName } from "../components/icon.js";
import { LocationPicker } from "../components/location-picker.js";
import { osmUrl, parseCoordinates } from "../lib/coordinates.js";
import { Section } from "../components/section.js";
import { SortIcon, ariaSort } from "./members.js";
import { ChipInput } from "../components/chip-input.js";
import { FilterDialog, navFilterLabels } from "../components/filter-dialog.js";
import { addMonths, todayStr } from "../lib/quick-range.js";
import { parseMulti } from "../lib/list-query.js";
import { setFlash } from "../lib/flash.js";
import { EntityPicker, PickerOptions } from "../components/entity-picker.js";
import { HTTP_STATUS, SEARCH_DEBOUNCE_MS } from "../lib/constants.js";
import { getSettings, setSetting } from "../lib/settings.js";
import { VisibilityBadge, type Visibility } from "../components/visibility-badge.js";
import { PublicFooter } from "../components/public-form.js";
import { ImpressumHint } from "../components/impressum-hint.js";
import { env } from "../env.js";
import { buildIcs } from "../lib/ics.js";
import { slugify } from "../lib/slug.js";
import { QrCode } from "../components/qr-code.js";
import { isSmtpConfigured } from "../lib/mail.js";
import {
  countRecipients,
  createdTargets,
  infoMailRecipients,
  sendEventInfoMail,
  eventChanges,
  eventDelivery,
  eventMailRecipients,
  mailRecipientsFor,
  sendChangeMails,
  snapshot,
  startEventMails,
  type DeliveryState,
  type EventMailRecipient,
} from "../lib/event-mail.js";
import { detachCashEvent, eventSummary, hasCash } from "../lib/cash.js";
import { t } from "../i18n/index.js";
import { tagSuggestionsJson, TAG_SUGGESTIONS_ID } from "../lib/tags.js";
import {
  EVENT_TAGS,
  eventTagDef,
  eventTagLabel,
  normalizeEventTags,
  sortEventTags,
  firstEventTagDef,
} from "../lib/event-tags.js";
import {
  eventTagVocabulary,
  overlapsRange,
  parseEventForm,
  saveEventTagsAndInvitees,
  findMembersByStatus,
  loadMemberNames,
  validateEventForm,
  visibilityCondition,
  canDelete,
  countYes,
  effectiveDeadline,
  invitedMembers,
  isActiveMember,
  isFull,
  loadOpenMembers,
  loadRsvps,
  loadRsvpSummaries,
  memberForUser,
  resetRsvp,
  rsvpLock,
  setRsvp,
  withoutRsvp,
  type Event,
  type RsvpStatus,
  type EventFormValues,
} from "../lib/events.js";
import { loadOrgNameSafe } from "../lib/org-config.js";
import {
  formatDateTime,
  formatDay,
  formatDayLong,
  formatTime,
  now,
  resolveTimezone,
  toLocalDate,
  toLocalInput,
} from "../lib/datetime.js";

export const eventRoutes = new Hono<{ Variables: Variables }>();
const manage = requireAuth("events:manage");

type EventRow = Event & {
  tags: { tag: string }[];
  invitees: { memberId: string }[];
  rsvp?: { yes: number; mine: RsvpStatus | null; invited: boolean };
};

// Platzzeile und eigener Status für die interne Liste; public setzt rsvp nicht.
async function withRsvpInfo(rows: EventRow[], user: AuthedUser): Promise<EventRow[]> {
  const enabled = rows.filter((ev) => ev.rsvpEnabled);
  if (!enabled.length) return rows;
  const member = await memberForUser(user.id);
  const active = !!member && isActiveMember(member);
  const sums = await loadRsvpSummaries(
    enabled.map((ev) => ev.id),
    member?.id,
  );
  return rows.map((ev) => {
    const s = sums.get(ev.id);
    if (!s) return ev;
    const invited =
      active && (ev.visibility !== "members" || ev.invitees.some((i) => i.memberId === member!.id));
    return { ...ev, rsvp: { ...s, invited } };
  });
}

// Zu-/Absage-Farbe (Klassen in app.css): offen = getönte Fläche, gewählt = gefüllt, Gegenseite einer Wahl schwächer getönt, gesperrt = grau (eine Antwort bleibt gefüllt sichtbar).
// ms-0!: join-item überlappt sonst die Border des Nachbarn, die Mitte zeigt nur eine Farbe.
function rsvpTone(status: RsvpStatus, mine: RsvpStatus | null, locked = false) {
  if (mine === status)
    return locked
      ? `ms-0! rsvp-keep-${status}`
      : `ms-0! ${status === "yes" ? "btn-success" : "btn-error"}`;
  return `ms-0! ${locked ? "rsvp-lock" : `rsvp-${status}${mine ? " rsvp-dim" : ""}`}`;
}

// Zu-/Absage direkt in der Listenzeile (normales Formular, Antwort leitet zurück; Klick löst keinen Zeilen-Link aus).
function RsvpQuick({ ev, mine, full }: { ev: EventRow; mine: RsvpStatus | null; full: boolean }) {
  return (
    <form
      method="post"
      action={`/events/${ev.id}/rsvp/quick`}
      class="inline-flex join align-middle ml-1"
      onclick="event.stopPropagation()"
    >
      <button
        name="status"
        value="yes"
        disabled={full && mine !== "yes"}
        class={`btn btn-xs join-item ${rsvpTone("yes", mine, full && mine !== "yes")}`}
        aria-pressed={mine === "yes"}
      >
        <Icon name="icon-[tabler--check]" class="h-4 w-4" />
        {t("events.rsvp.yes")}
      </button>
      <button
        name="status"
        value="no"
        class={`btn btn-xs join-item ${rsvpTone("no", mine)}`}
        aria-pressed={mine === "no"}
      >
        <Icon name="icon-[tabler--x]" class="h-4 w-4" />
        {t("events.rsvp.no")}
      </button>
    </form>
  );
}

function RsvpLine({ ev }: { ev: EventRow }) {
  const r = ev.rsvp;
  if (!ev.rsvpEnabled || !r || ev.cancelledAt) return null;
  const free = ev.maxParticipants == null ? null : ev.maxParticipants - r.yes;
  const canAnswer = r.invited && !rsvpLock(ev, false);
  const mine = canAnswer ? (
    <RsvpQuick ev={ev} mine={r.mine} full={free != null && free <= 0} />
  ) : r.mine ? (
    <span class={`badge badge-sm ${r.mine === "yes" ? "badge-success" : "badge-ghost"}`}>
      {t(r.mine === "yes" ? "events.rsvp.mineYes" : "events.rsvp.mineNo")}
    </span>
  ) : r.invited && !rsvpLock(ev, false) ? (
    <span class="badge badge-sm badge-primary">{t("events.rsvp.mineOpen")}</span>
  ) : null;
  return (
    <div class="text-sm opacity-70">
      {free == null ? (
        t("events.rsvp.yesCount", { n: r.yes })
      ) : free <= 0 ? (
        <span class="badge badge-sm badge-warning">{t("events.rsvp.soldOut")}</span>
      ) : free === 1 ? (
        t("events.rsvp.listFreeOne")
      ) : (
        t("events.rsvp.listFree", { n: free })
      )}
      {mine && <> · {mine}</>}
    </div>
  );
}

async function fetchEvents(
  user: AuthedUser | undefined,
  where: ReturnType<typeof and>,
): Promise<EventRow[]> {
  const cond = and(visibilityCondition(user), where);
  return db.query.events.findMany({
    where: cond,
    with: { tags: true, invitees: true },
    orderBy: asc(events.startsAt),
  }) as Promise<EventRow[]>;
}

// ── Umrechnung in die Zone des Nutzers ──────────────────────────────────────
// Nur bei abweichendem UTC-Offset (Browser vs. Wehr) erscheint "(bei dir …)" bzw. im Formular "= … bei dir".
// shortcut: Eingabe in der DST-Lücke wird im Hinweis nicht normalisiert, serverseitig schon (parseLocal).
function LocalTimes({ tz }: { tz: string }) {
  return (
    <script
      dangerouslySetInnerHTML={{
        __html: `
    (function () {
      var TZ = ${JSON.stringify(tz)}, here = ${JSON.stringify(t("events.localTime.here"))};
      var fmtParts = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
      function tzOffset(ms) {
        var p = {}; fmtParts.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
        return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
      }
      function differs(ms) { return tzOffset(ms) !== -new Date(ms).getTimezoneOffset() * 60000; }
      var tf = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
      var df = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit" });
      function fmt(ms) {
        var d = new Date(ms), wallDay = new Date(ms + tzOffset(ms)).getUTCDate();
        return (d.getDate() !== wallDay ? df.format(d) + " " : "") + tf.format(d);
      }
      window.localTimes = function (root) {
        (root || document).querySelectorAll("[data-utc-start]").forEach(function (el) {
          if (el.dataset.done) return;
          el.dataset.done = "1";
          var s = +el.dataset.utcStart, e = +el.dataset.utcEnd;
          if (!differs(s)) return;
          var span = document.createElement("span");
          span.className = "opacity-70";
          span.textContent = " (" + here + " " + fmt(s) + "–" + fmt(e) + ")";
          el.appendChild(span);
        });
      };
      window.localTimes();
      function wallToMs(v) {
        var m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(v);
        if (!m) return NaN;
        var g = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
        return g - tzOffset(g - tzOffset(g));
      }
      document.querySelectorAll("[data-local-hint]").forEach(function (hint) {
        var input = document.getElementById(hint.dataset.localHint), allDay = document.getElementById("event-allday");
        function update() {
          var ms = allDay && allDay.checked ? NaN : wallToMs(input.value);
          hint.hidden = isNaN(ms) || !differs(ms);
          if (!hint.hidden) hint.textContent = "= " + fmt(ms) + " " + here;
        }
        input.addEventListener("input", update);
        if (allDay) allDay.addEventListener("change", update);
        update();
      });
    })();
  `,
      }}
    />
  );
}

// ── Liste/Kalender ───────────────────────────────────────────────────────────

function EventTimeLabel({ ev, tz, card }: { ev: Event; tz: string; card?: boolean }) {
  if (ev.allDay) {
    const sameDay = toLocalDate(ev.startsAt, tz) === toLocalDate(ev.endsAt, tz);
    if (card && sameDay) return <>{t("events.allDayShort")}</>; // Datum steht schon im Datumsblock
    return (
      <>
        {formatDay(ev.startsAt, tz)}
        {!sameDay && <> – {formatDay(ev.endsAt, tz)}</>}
      </>
    );
  }
  const sameDay = toLocalDate(ev.startsAt, tz) === toLocalDate(ev.endsAt, tz);
  const start = card && sameDay ? formatTime(ev.startsAt, tz) : formatDateTime(ev.startsAt, tz); // Datum steht schon im Datumsblock
  return (
    <span data-utc-start={ev.startsAt.getTime()} data-utc-end={ev.endsAt.getTime()}>
      {start} – {formatTime(ev.endsAt, tz)}
    </span>
  );
}

// Ort in der Liste: bei Koordinaten OSM-Link (neuer Tab, ohne Zeilenklick), sonst Text.
function EventPlace({ ev }: { ev: Pick<Event, "location" | "latitude" | "longitude"> }) {
  const pin = (
    <Icon name="icon-[tabler--map-pin]" class="h-4 w-4 inline-block align-[-0.2em] mr-0.5" />
  );
  if (ev.latitude == null || ev.longitude == null)
    return (
      <>
        {pin}
        {ev.location}
      </>
    );
  return (
    <a
      href={osmUrl(ev.latitude, ev.longitude)}
      target="_blank"
      rel="noopener"
      class="link link-hover"
      onclick="event.stopPropagation()"
    >
      {pin}
      {ev.location || t("events.location.onMap")}
    </a>
  );
}

// Koordinatenfeld des Formulars -> Spaltenwerte (leer = null).
const rsvpColumns = (
  v: EventFormValues,
  r: { maxParticipants: number | null; rsvpDeadline: Date | null },
) => ({
  rsvpEnabled: v.rsvpEnabled,
  maxParticipants: r.maxParticipants,
  rsvpDeadline: r.rsvpDeadline,
});
const dbCoords = (raw: string) => {
  const c = parseCoordinates(raw);
  return { latitude: c.latitude || null, longitude: c.longitude || null };
};

function EventTagBadges({ tags, children }: { tags: string[]; children?: any }) {
  if (!tags.length && !children) return null;
  return (
    <div class="flex flex-wrap gap-1 mt-1">
      {children}
      {sortEventTags(tags).map((tag) => (
        <span class={`badge badge-sm badge-outline ${eventTagDef(tag)?.badge ?? ""}`}>
          {eventTagLabel(tag)}
        </span>
      ))}
    </div>
  );
}

const MONTH_RE = /^\d{4}-\d{2}$/;
const MONTH_ABBR = [
  "JAN",
  "FEB",
  "MÄR",
  "APR",
  "MAI",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OKT",
  "NOV",
  "DEZ",
];

// Terminliste (öffentlich + intern): Monatsüberschrift steckt im Wrapper der ersten Karte des Monats.
function EventCards({
  rows,
  tz,
  linked,
}: {
  rows: EventRow[];
  tz: string;
  canManage: boolean;
  linked: boolean;
}) {
  let prev = "";
  return (
    <>
      {rows.map((ev) => {
        const day = toLocalDate(ev.startsAt, tz);
        const month = day.slice(0, 7);
        const heading = month !== prev;
        prev = month;
        const orphanMembers = ev.visibility === "members" && ev.invitees.length === 0;
        const monthIdx = Number(day.slice(5, 7)) - 1;
        return (
          <div
            data-date={day}
            data-month={month}
            class="scroll-mt-[var(--ev-off,5rem)] mb-6 rounded-box"
          >
            {heading && (
              <h2 class="text-xl font-bold mt-4 mb-3">
                {new Intl.DateTimeFormat("de-DE", {
                  timeZone: "UTC",
                  month: "long",
                  year: "numeric",
                }).format(new Date(`${day}T12:00:00Z`))}
              </h2>
            )}
            <div
              class={`flex gap-3 sm:gap-4 py-1 ${linked ? "cursor-pointer" : ""}`}
              onclick={linked ? rowClick(`/events/${ev.id}`, true) : undefined}
            >
              <div
                class={`relative rounded-box shrink-0 w-14 sm:w-16 h-16 self-start flex flex-col items-center justify-center leading-tight ${linked && ev.visibility !== "public" ? "border-2 border-primary text-primary" : "bg-primary text-primary-content"}`}
              >
                <span class="text-xl sm:text-2xl font-bold">{Number(day.slice(8, 10))}</span>
                <span class="text-xs uppercase">{MONTH_ABBR[monthIdx]}</span>
                {linked && ev.visibility === "public" && (
                  <span
                    class="absolute -top-2 -right-2 size-6 rounded-full bg-gold text-black border-2 border-base-100 flex items-center justify-center"
                    title={t("events.form.visibility.public")}
                  >
                    <Icon name="icon-[tabler--world]" class="h-3.5 w-3.5" />
                  </span>
                )}
              </div>
              <div class="min-w-0 space-y-1 lg:space-y-1.5">
                {linked && (
                  <div
                    class={`text-xs font-bold uppercase tracking-wider ${ev.visibility === "public" ? "text-primary" : "opacity-60"}`}
                  >
                    {t(
                      ev.visibility === "public"
                        ? "events.form.visibility.public"
                        : "events.visibility.internal",
                    )}
                  </div>
                )}
                <div class="font-medium lg:text-lg">
                  <span class={ev.cancelledAt ? "line-through" : ""}>
                    {linked ? (
                      <RowLink href={`/events/${ev.id}`} ret>
                        {ev.title}
                      </RowLink>
                    ) : (
                      ev.title
                    )}
                  </span>
                  {ev.cancelledAt && (
                    <span class="badge badge-sm badge-error ml-2">{t("events.cancelled")}</span>
                  )}
                  {orphanMembers && (
                    <span class="badge badge-sm badge-warning ml-2">
                      {t("events.orphanMembers")}
                    </span>
                  )}
                </div>
                <div class="text-sm opacity-70">
                  <EventTimeLabel ev={ev} tz={tz} card />
                  {(ev.location || ev.latitude != null) && (
                    <>
                      {" "}
                      · <EventPlace ev={ev} />
                    </>
                  )}
                </div>
                <RsvpLine ev={ev} />
                {ev.description && <p class="text-sm opacity-70 line-clamp-3">{ev.description}</p>}
                <EventTagBadges tags={ev.tags.map((x) => x.tag)} />
              </div>
            </div>
          </div>
        );
      })}
    </>
  );
}

// ?rows=YYYY-MM liefert nur die Einträge dieses Monats (Nachladen beim Scrollen).
function monthFragment(
  c: Context,
  rows: EventRow[],
  tz: string,
  canManage: boolean,
  linked: boolean,
) {
  const m = c.req.query("rows");
  if (!m || !MONTH_RE.test(m)) return null;
  const month = rows.filter((ev) => toLocalDate(ev.startsAt, tz).startsWith(m));
  return c.html(<EventCards rows={month} tz={tz} canManage={canManage} linked={linked} />);
}

// Ein Schalter im PageHeader: ab lg blendet er den Kalender neben der Liste ein/aus (gedrückt = sichtbar),
// darunter wechselt er zwischen Liste und Kalender (Label der jeweils anderen Ansicht). Zustand setzt EVENTS_SCRIPT.
const feedHttp = () => new URL("/events/public.ics", env.OIDC_APP_URL).toString();
const pageUrl = () => new URL("/events/public", env.OIDC_APP_URL).toString();
const feedWebcal = () => feedHttp().replace(/^https?:/, "webcal:");

// Zwei getrennte Wege: QR-Code (Seite teilen bzw. Feed scannen) und Button (Feed am Gerät hinzufügen).
// target="page" (Admin-Dialog auf /events): Code öffnet die öffentliche Seite. "feed" (/events/public): Code abonniert den Kalender.
function SubscribePanel({
  target = "feed",
  size = "w-40 h-40",
}: {
  target?: "page" | "feed";
  size?: string;
}) {
  const page = target === "page";
  const heading = (title: string, hint: string) => (
    <div class="text-center">
      <h3 class="font-semibold">{title}</h3>
      <p class="text-xs opacity-70">{hint}</p>
    </div>
  );
  const button = (
    <a class="btn btn-sm btn-primary" href={feedWebcal()}>
      <Icon name="icon-[tabler--calendar-plus]" class="h-4 w-4" />
      {t("events.subscribe.open")}
    </a>
  );
  return (
    <div class="flex flex-col items-center gap-2">
      {page
        ? heading(t("events.subscribe.shareTitle"), t("events.subscribe.shareHint"))
        : heading(t("events.subscribe.aboTitle"), t("events.subscribe.scanHint"))}
      <QrCode
        value={page ? pageUrl() : feedWebcal()}
        icon={page ? "world" : "calendar"}
        class={size}
        label={t(page ? "qr.eventPage" : "qr.eventFeed")}
      />
      <div class="divider text-xs my-1 w-full">
        {page ? t("events.subscribe.or") : t("events.subscribe.orDevice")}
      </div>
      {page && heading(t("events.subscribe.aboTitle"), t("events.subscribe.aboHint"))}
      {button}
    </div>
  );
}

// Abo-Aktion im Seitenkopf neben dem Kalender-Schalter; im Druck stattdessen ein großer Aushang (CalendarPrintSheet).
function CalendarSubscribe() {
  return (
    <Menu
      id="menu-events-subscribe"
      panel
      label={t("events.subscribe.short")}
      triggerClass="btn btn-outline print:hidden"
      class="w-64 print:hidden"
      trigger={<ActionContent icon="icon-[tabler--bell]" label={t("events.subscribe.short")} />}
    >
      <div class="p-1">
        <SubscribePanel />
      </div>
    </Menu>
  );
}

// Zweiter Weg am Seitenende (Aushang/Bildschirm): QR erst ab sm, am Handy kann man den eigenen Bildschirm nicht scannen.
function CalendarFooterCard() {
  return (
    <section class="mt-10 flex flex-col sm:flex-row items-center gap-4 p-4 rounded-box bg-base-200">
      <QrCode
        value={feedWebcal()}
        class="hidden sm:block w-24 h-24 shrink-0"
        label={t("qr.eventFeed")}
      />
      <div class="text-sm space-y-1 text-center sm:text-left">
        <h2 class="font-semibold">{t("events.subscribe.title")}</h2>
        <p class="opacity-70">{t("events.subscribe.benefit")}</p>
        <a class="link" href={feedWebcal()}>
          {t("events.subscribe.open")}
        </a>
      </div>
    </section>
  );
}

// Nachbau der Navbar des öffentlichen Kalenders (im Druck ist die echte ausgeblendet, eingeloggt zeigt sie nur "on-duty").
function OrgPrintBar({ org }: { org: string }) {
  return (
    <div class="navbar justify-center self-stretch bg-base-200/80 shadow-sm px-4 border-b border-base-300 rounded-box mb-4">
      <span class="font-bold text-primary text-lg" style="font-family: var(--font-heading)">
        {org}
      </span>
    </div>
  );
}

function CalendarPrintSheet({ org }: { org: string }) {
  return (
    <div class="print-aushang hidden print:flex flex-col items-center gap-4 text-center py-8">
      <OrgPrintBar org={org} />
      <p class="text-4xl font-bold">{t("events.subscribe.title")}</p>
      <QrCode value={feedWebcal()} class="w-72 h-72" label={t("qr.eventFeed")} />
      <p class="text-lg font-semibold">{t("events.subscribe.print")}</p>
      <p class="text-sm">{t("events.subscribe.fallback")}</p>
      <p class="font-mono text-sm">{pageUrl()}</p>
    </div>
  );
}

const eventIcsUrl = (id: string) =>
  new URL(`/events/public/${id}.ics`, env.OIDC_APP_URL).toString();

// Einzeltermin: öffentliche Termine bekommen einen QR (ohne Login abrufbar), interne nur den Button (Login-Link).
function EventCalendarCard({ ev }: { ev: Event }) {
  const isPublic = ev.visibility === "public" && !ev.cancelledAt;
  return (
    <section class="mt-6 flex flex-col sm:flex-row items-center gap-4 p-4 rounded-box bg-base-200 print:hidden">
      {isPublic && (
        <QrCode
          value={eventIcsUrl(ev.id)}
          class="hidden sm:block w-24 h-24 shrink-0"
          label={t("qr.eventIcs")}
        />
      )}
      <div class="text-sm space-y-1 text-center sm:text-left">
        <h2 class="font-semibold">{t("events.addToCal.title")}</h2>
        {isPublic && <p class="opacity-70 hidden sm:block">{t("events.addToCal.scanHint")}</p>}
        <a class="btn btn-sm btn-primary" data-no-busy href={`/events/${ev.id}/ics`}>
          <Icon name="icon-[tabler--calendar-plus]" class="h-4 w-4" />
          {t("events.subscribe.open")}
        </a>
        {isPublic && (
          <button type="button" class="btn btn-sm btn-ghost ml-2" onclick="window.print()">
            <Icon name="icon-[tabler--printer]" class="h-4 w-4" />
            {t("events.addToCal.printButton")}
          </button>
        )}
      </div>
    </section>
  );
}

// Aushang: Datum groß ausgeschrieben, Uhrzeit darunter; Fallback ist die kurze Kalenderadresse statt der .ics-URL.
function EventPrintSheet({ ev, tz, org }: { ev: Event; tz: string; org: string }) {
  const sameDay = toLocalDate(ev.startsAt, tz) === toLocalDate(ev.endsAt, tz);
  const date = sameDay
    ? formatDayLong(ev.startsAt, tz)
    : `${formatDayLong(ev.startsAt, tz)} – ${formatDayLong(ev.endsAt, tz)}`;
  const time = ev.allDay
    ? t("events.allDayShort")
    : sameDay
      ? `${formatTime(ev.startsAt, tz)} – ${formatTime(ev.endsAt, tz)} Uhr`
      : `${formatTime(ev.startsAt, tz)} Uhr – ${formatTime(ev.endsAt, tz)} Uhr`;
  return (
    <div class="print-aushang hidden print:flex flex-col items-center gap-4 text-center py-8">
      <OrgPrintBar org={org} />
      <p class="text-4xl font-bold">{ev.title}</p>
      <p class="text-2xl font-semibold">{date}</p>
      <p class="text-xl">
        {time}
        {ev.location && (
          <>
            <br />
            {ev.location}
          </>
        )}
      </p>
      <QrCode value={eventIcsUrl(ev.id)} class="w-72 h-72" label={t("qr.eventIcs")} />
      <p class="text-lg font-semibold">{t("events.addToCal.print")}</p>
      <p class="text-sm">{t("events.addToCal.all")}</p>
      <p class="font-mono text-sm">{pageUrl()}</p>
    </div>
  );
}

function CalendarSwitch() {
  return (
    <button type="button" id="ev-switch" class="btn btn-soft gap-2" aria-pressed="true">
      <span data-ev-icon class="icon-[tabler--calendar-off] h-5 w-5" aria-hidden="true" />
      <span data-ev-label class="@max-xl:hidden">
        {t("events.view.calendar")}
      </span>
    </button>
  );
}

// Kalender + Liste. Die Liste zeigt ein gleitendes Fenster aus Fokusmonat ± 1 (nur Monate mit Terminen), der Rest kommt per ?rows= nach.
function EventsBrowser({
  rows,
  tz,
  canManage,
  base,
  tagFilter,
  monthParam,
}: {
  rows: EventRow[];
  tz: string;
  canManage: boolean;
  base: string;
  tagFilter: string[];
  monthParam?: string;
}) {
  if (!rows.length)
    return (
      <p class="text-center opacity-50 py-8">
        {t(tagFilter.length ? "events.emptyFiltered" : "events.empty")}
      </p>
    );
  const days = [...new Set(rows.map((ev) => toLocalDate(ev.startsAt, tz)))];
  const months = [...new Set(days.map((d) => d.slice(0, 7)))];
  const wanted = monthParam && MONTH_RE.test(monthParam) ? monthParam : todayStr().slice(0, 7);
  const fi = Math.max(
    0,
    months.findIndex((m) => m >= wanted) < 0
      ? months.length - 1
      : months.findIndex((m) => m >= wanted),
  );
  const shown = new Set(months.slice(Math.max(0, fi - 1), fi + 2));
  const dayTags = new Map<string, string[]>();
  for (const ev of rows) {
    const d = toLocalDate(ev.startsAt, tz);
    dayTags.set(d, [...(dayTags.get(d) ?? []), ...ev.tags.map((x) => x.tag)]);
  }
  const dayColors: Record<string, { c: string; l: string }> = {};
  for (const [d, tg] of dayTags) {
    const def = firstEventTagDef(tg);
    if (def) dayColors[d] = { c: def.color, l: eventTagLabel(def.key) };
  }
  const data = { days, months, focus: months[fi], base, tags: tagFilter, dayColors };
  return (
    <>
      <div
        id="ev-wrap"
        data-m="list"
        data-dc="1"
        class="group xl:data-[dc=1]:grid xl:data-[dc=1]:grid-cols-[19rem_minmax(0,1fr)] xl:data-[dc=1]:gap-8 xl:data-[dc=1]:items-start"
      >
        <div class="hidden group-data-[m=cal]:block lg:group-data-[dc=1]:block lg:group-data-[dc=0]:hidden lg:sticky lg:top-[calc(var(--nav-h)+var(--header-h))] lg:z-10 bg-base-100 pb-2 mb-4 lg:group-data-[dc=1]:border-b lg:group-data-[dc=1]:border-base-300 xl:group-data-[dc=1]:border xl:group-data-[dc=1]:rounded-box xl:group-data-[dc=1]:p-2">
          <div id="ev-calendar"></div>
        </div>
        <div class="min-w-0 group-data-[m=cal]:hidden lg:group-data-[m=cal]:block">
          <div id="ev-rows">
            <EventCards
              rows={rows.filter((ev) => shown.has(toLocalDate(ev.startsAt, tz).slice(0, 7)))}
              tz={tz}
              canManage={canManage}
              linked={base === "/events"}
            />
          </div>
        </div>
      </div>
      <script
        type="application/json"
        id="ev-data"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
      />
      <link rel="stylesheet" href="/css/vanilla-calendar.css" />
      <style>{`#ev-calendar [data-vc-date][data-vc-date-month=prev],#ev-calendar [data-vc-date][data-vc-date-month=next]{visibility:hidden}@media(min-width:1024px) and (max-width:1279px){#ev-calendar .vc-column:nth-child(3){display:none}}@media(min-width:1280px){#ev-calendar .vc-column:nth-child(2){display:none}#ev-calendar .vc-column:nth-child(3){display:none}}@media(min-width:1280px) and (min-height:900px){#ev-calendar .vc-column:nth-child(2){display:block}}@media(min-width:1280px) and (min-height:1180px){#ev-calendar .vc-column:nth-child(3){display:block}}#ev-calendar [data-vc=grid]{column-gap:2.5rem;justify-content:center}#ev-calendar .vc-column{flex:0 0 auto;width:17.5rem}#ev-calendar{--vc-date-disabled-color:color-mix(in oklab,var(--color-base-content) 55%,transparent);--vc-date-weekend-disabled-color:color-mix(in oklab,var(--color-error) 55%,transparent)}#ev-calendar [data-vc-date-disabled] [data-vc-date-btn]{opacity:1}#ev-calendar [data-vc-date]:not([data-vc-date-disabled]) [data-vc-date-btn]{font-weight:700}#ev-calendar [data-vc-date-today] [data-vc-date-btn]{outline:2px solid var(--color-primary);outline-offset:-2px;border-radius:.5rem;opacity:1;font-weight:700}#ev-calendar [data-vc-date]:not([data-vc-date-disabled]) [data-vc-date-btn]{background-image:radial-gradient(circle at 50% calc(100% - 5px),var(--ev-dot,currentColor) 2.5px,transparent 3px)}`}</style>
      <script type="module" dangerouslySetInnerHTML={{ __html: EVENTS_SCRIPT }} />
    </>
  );
}

const EVENTS_SCRIPT = `
  import { Calendar, months as monthsExt } from "/js/vanilla-calendar.min.js";
  const cfg = JSON.parse(document.getElementById("ev-data").textContent);
  const { days, months } = cfg;
  const wrap = document.getElementById("ev-wrap");
  const tbody = document.getElementById("ev-rows");
  const ITEM = "[data-month]";
  const sw = document.getElementById("ev-switch");
  const rows = (sel) => [...tbody.querySelectorAll(sel)];
  const isDesktop = () => matchMedia("(min-width: 1024px)").matches;
  const isWide = () => matchMedia("(min-width: 1280px)").matches; // ab xl steht der Kalender neben der Liste
  const pad = (n) => String(n).padStart(2, "0");

  wrap.dataset.dc = localStorage.getItem("ev-cal") === "0" ? "0" : "1";
  // Das Icon zeigt den Zustand nach dem Klick. Gleicher Button auf allen Breiten: Desktop = Kalender neben der Liste an/aus; mobil = Kalender- statt Listenansicht.
  function syncSwitch() {
    const on = isDesktop() ? wrap.dataset.dc === "1" : wrap.dataset.m === "cal";
    sw.setAttribute("aria-pressed", String(on));
    sw.classList.toggle("btn-outline", !on); sw.classList.toggle("btn-soft", on); sw.blur();
    sw.querySelector("[data-ev-icon]").className = (on ? "icon-[tabler--calendar-off]" : "icon-[tabler--calendar]") + " h-5 w-5";
  }
  sw.onclick = () => {
    if (isDesktop()) { wrap.dataset.dc = wrap.dataset.dc === "1" ? "0" : "1"; localStorage.setItem("ev-cal", wrap.dataset.dc); syncOff(); }
    else wrap.dataset.m = wrap.dataset.m === "cal" ? "list" : "cal";
    syncSwitch();
  };
  addEventListener("resize", syncSwitch);

  const idxOf = (m) => { const i = months.findIndex((x) => x >= m); return i < 0 ? months.length - 1 : i; };
  // Die Liste scrollt unter dem klebenden Kalender: dessen Höhe wird zum oberen Versatz für Ankerzeile und Scroll-Ziel.
  const calEl = document.getElementById("ev-calendar").parentElement;
  let off = 80;
  const hdrBottom = () => { const h = document.querySelector(".page-header"); return h ? h.getBoundingClientRect().bottom + 8 : 80; }; // Liste nicht unter den klebenden Kopf scrollen
  const syncOff = () => { const top = isDesktop() ? parseFloat(getComputedStyle(calEl).top) || 80 : hdrBottom(); off = top + (isDesktop() && !isWide() && wrap.dataset.dc === "1" ? calEl.offsetHeight : 0); wrap.style.setProperty("--ev-off", off + "px"); };
  new ResizeObserver(syncOff).observe(calEl);
  addEventListener("resize", syncOff);
  syncSwitch();
  const topRow = () => rows(ITEM).find((tr) => tr.getBoundingClientRect().bottom > off + 10) || null;

  // Fenster = Monate i-1..i+2 (ein Monat Vorlauf, damit das Seitenende nie erst nach dem Kürzen nachwächst und springt); ältere/entfernte Monate fliegen raus, Scrollposition wird am obersten Eintrag festgehalten.
  async function ensureWindow(i, extra = 0) {
    const want = months.slice(Math.max(0, i - 1), i + 3 + extra);
    const have = new Set(rows(ITEM).map((tr) => tr.dataset.month));
    const need = want.filter((m) => !have.has(m));
    const drop = [...have].filter((m) => !want.includes(m));
    if (!need.length && !drop.length) return fill(i, extra);
    const qs = cfg.tags.map((t) => "&tag=" + encodeURIComponent(t)).join("");
    const parts = await Promise.all(need.map(async (m) => {
      const res = await fetch(cfg.base + "?rows=" + m + qs);
      return [m, res.ok ? await res.text() : ""];
    }));
    const anchor = topRow();
    const before = anchor ? anchor.getBoundingClientRect().top : 0;
    rows(ITEM).forEach((tr) => { if (drop.includes(tr.dataset.month)) tr.remove(); });
    for (const [m, html] of parts) {
      const tpl = document.createElement("template");
      tpl.innerHTML = html;
      tbody.insertBefore(tpl.content, rows(ITEM).find((tr) => tr.dataset.month > m) || null);
    }
    if (anchor && anchor.isConnected) scrollBy(0, anchor.getBoundingClientRect().top - before);
    if (window.localTimes) window.localTimes(tbody);
    return fill(i, extra);
  }
  // Passt die Liste in den Viewport, löst Scrollen nie das Nachladen aus: Fenster so lange vergrößern, bis die Seite scrollbar ist.
  const fill = (i, extra) => (document.documentElement.scrollHeight - innerHeight < off + 50 && i + 3 + extra < months.length ? ensureWindow(i, extra + 1) : undefined);
  let chain = Promise.resolve();
  const ensure = (i, extra = 0) => (chain = chain.then(() => ensureWindow(i, extra)));

  let lock = 0, markedDate = "", shownYm = cfg.focus, curMonth = "";
  function setUrl() {
    const u = new URL(location.href);
    u.searchParams.set("month", curMonth);
    history.replaceState(null, "", u);
  }
  function mark(d) {
    markedDate = d; shownYm = d.slice(0, 7);
    calendar.set({ selectedDates: [d], selectedMonth: Number(d.slice(5, 7)) - 1, selectedYear: Number(d.slice(0, 4)) });
  }
  function flash(d) {
    rows('[data-date="' + d + '"]').forEach((tr) => {
      tr.style.transition = "background-color .4s, box-shadow .4s";
      tr.style.backgroundColor = "color-mix(in oklab, var(--color-primary) 10%, transparent)";
      tr.style.boxShadow = "0 0 0 .5rem color-mix(in oklab, var(--color-primary) 10%, transparent)";
      setTimeout(() => { tr.style.backgroundColor = ""; tr.style.boxShadow = ""; }, 1500);
    });
  }
  // target: "YYYY-MM-DD" (erster Eintrag des Tages) oder "YYYY-MM" (erster Eintrag ab diesem Monat)
  async function jump(target, initial) {
    lock = Infinity;
    await ensure(idxOf(target.slice(0, 7)));
    const tr = target.length > 7 ? rows('[data-date="' + target + '"]')[0] : rows(ITEM).find((r) => r.dataset.month >= target);
    if (tr) {
      tr.scrollIntoView();
      curMonth = tr.dataset.month; if (!initial) setUrl(); // beim ersten Laden die URL nicht umschreiben
      if (target.length > 7) flash(target);
    }
    lock = Date.now() + 250;
  }

  function syncFromCalendar(self) {
    const ym = self.selectedYear + "-" + pad(self.selectedMonth + 1);
    if (ym === shownYm) return;
    shownYm = ym;
    if (isDesktop()) jump(ym);
  }
  const first = new Date(days[0] + "T00:00:00");
  const calendar = new Calendar(document.getElementById("ev-calendar"), {
    locale: "de-DE", firstWeekday: 1,
    extensions: [monthsExt], type: "multiple", displayMonthsCount: 3, // Spalten umbrechen bei schmalem Viewport (Mobil: untereinander)
    dateMin: days[0], dateMax: days[days.length - 1],
    disableAllDates: true, enableDates: days, enableDateToggle: false,
    selectedMonth: Number(cfg.focus.slice(5)) - 1, selectedYear: Number(cfg.focus.slice(0, 4)),
    onClickDate(self) {
      const d = self.context.selectedDates[0];
      if (!d) return;
      markedDate = d; shownYm = d.slice(0, 7);
      setMobile("list");
      jump(d);
    },
    onCreateDateEls(self, el) {
      const dc = cfg.dayColors[el.dataset.vcDate];
      if (!dc) return;
      el.firstElementChild.style.setProperty("--ev-dot", "var(--color-" + dc.c + ")");
      el.title = dc.l;
    },
    onClickArrow: syncFromCalendar, onClickMonth: syncFromCalendar, onClickYear: syncFromCalendar,
  });
  calendar.init();

  let ticking = false;
  addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (Date.now() < lock) return;
      const tr = topRow();
      if (!tr) return;
      if (tr.dataset.date !== markedDate) mark(tr.dataset.date);
      if (tr.dataset.month !== curMonth) { curMonth = tr.dataset.month; setUrl(); ensure(idxOf(curMonth)); }
    });
  }, { passive: true });

  curMonth = cfg.focus;
  jump(cfg.focus, true);
`;

// ── /events ──────────────────────────────────────────────────────────────────

eventRoutes.get("/", requireAuth(), async (c) => {
  c.header("Cache-Control", "private, no-store"); // rechteabhängige Liste: nie in geteilten Caches
  const user = c.get("user")!;
  const canManage = user.permissions.has("events:manage");
  const tz = resolveTimezone(c);
  const freeTags = await eventTagVocabulary(user);
  const allTags = [...EVENT_TAGS.map((d) => d.key as string), ...freeTags];
  const tagFilter = parseMulti(normalizeEventTags(c.req.queries("tag") ?? []), allTags);
  const publicEnabled = (await getSettings()).eventsPublicEnabled === "true";
  const infoMail = canManage ? await infoMailRecipients() : null;

  // shortcut: lädt alle sichtbaren Termine für Kalendertage/Monatsliste, bei sehr vielen Terminen auf Monatsabfragen umstellen.
  let rows = await withRsvpInfo(await fetchEvents(user, undefined), user);
  if (tagFilter.length)
    rows = rows.filter((ev) => tagFilter.every((tag) => ev.tags.some((x) => x.tag === tag)));
  const fragment = monthFragment(c, rows, tz, canManage, true);
  if (fragment) return fragment;

  return c.html(
    <Layout title={t("events.title")} user={user}>
      <div class="max-w-6xl mx-auto">
        <PageHeader
          title={t("events.title")}
          actions={
            <>
              {rows.length > 0 && <CalendarSwitch />}
              {canManage ? (
                <Menu
                  id="menu-events-settings"
                  panel
                  label={t("events.settings")}
                  trigger={<Icon name="icon-[tabler--settings]" class="h-5 w-5" />}
                  class="w-72"
                >
                  <div class="px-2 py-2">
                    <form
                      method="post"
                      action="/events/public-settings"
                      class="flex items-center gap-2 text-sm"
                    >
                      <span
                        class={`inline-block h-2 w-2 shrink-0 rounded-full ${publicEnabled ? "bg-success" : "bg-error"}`}
                      />
                      <span class="font-semibold">{t("events.publicLink")}</span>
                      <span class="text-xs opacity-60 flex-1">
                        {publicEnabled
                          ? t("events.publicSettings.badgeOn")
                          : t("events.publicSettings.badgeOff")}
                      </span>
                      <input
                        type="checkbox"
                        name="enabled"
                        value="1"
                        class="toggle toggle-success toggle-sm"
                        checked={publicEnabled}
                        aria-label={t("events.publicLink")}
                        onchange="this.form.requestSubmit()"
                      />
                    </form>
                    {publicEnabled && (
                      <div class="join w-full mt-2">
                        <>
                          <button
                            type="button"
                            class="btn join-item flex-1 h-11"
                            title={t("applications.links.copy")}
                            aria-label={t("applications.links.copy")}
                            data-url={pageUrl()}
                            onclick={`navigator.clipboard.writeText(this.dataset.url).then(function(){document.body.dispatchEvent(new CustomEvent('showToast',{detail:{message:${JSON.stringify(t("applications.links.copied")).replace(/</g, "\\u003c")},type:'info'}}))})`}
                          >
                            <Icon name="icon-[tabler--clipboard]" class="h-5 w-5" />
                          </button>
                          <a
                            href="/events/public"
                            target="_blank"
                            rel="noopener"
                            class="btn join-item flex-1 h-11"
                            title={t("events.publicSettings.open")}
                            aria-label={t("events.publicSettings.open")}
                          >
                            <Icon name="icon-[tabler--external-link]" class="h-5 w-5" />
                          </a>
                          <button
                            type="button"
                            class="btn join-item flex-1 h-11"
                            title={t("events.subscribe.short")}
                            aria-label={t("events.subscribe.short")}
                            onclick="document.getElementById('events-subscribe-dialog').showModal()"
                          >
                            <Icon name="icon-[tabler--qrcode]" class="h-5 w-5" />
                          </button>
                        </>
                      </div>
                    )}
                    <div class="mt-2 empty:hidden">
                      <ImpressumHint />
                    </div>
                  </div>
                  <div class="divider my-0" />
                  <div class="px-2 py-2 space-y-1">
                    <h3 class="text-xs font-semibold uppercase opacity-60">
                      {t("events.infoMail.section")}
                    </h3>
                    <a
                      href="/mail/templates?category=event"
                      class="btn btn-sm btn-ghost w-full justify-start"
                    >
                      <Icon name="icon-[tabler--mail]" class="h-4 w-4" />
                      {t("mailTemplates.settings")}
                    </a>
                    {infoMail && (
                      <button
                        type="button"
                        class="btn btn-sm btn-ghost w-full justify-start"
                        onclick="document.getElementById('info-mail-dialog').showModal()"
                      >
                        <Icon name="icon-[tabler--mail]" class="h-4 w-4" />
                        {t("events.infoMail.button")}
                      </button>
                    )}
                  </div>
                </Menu>
              ) : (
                publicEnabled && (
                  <HeaderAction
                    icon="icon-[tabler--external-link]"
                    label={t("events.publicLink")}
                    href="/events/public"
                    attrs={{ target: "_blank", rel: "noopener" }}
                  />
                )
              )}
              {canManage && (
                <HeaderAction
                  variant="primary"
                  icon="icon-[tabler--plus]"
                  label={t("events.newEvent")}
                  href="/events/new"
                  class="btn-primary"
                />
              )}
            </>
          }
        />
        {canManage && (
          <>
            {publicEnabled && (
              <dialog id="events-subscribe-dialog" class="modal">
                <div class="modal-box">
                  <SubscribePanel target="page" />
                  <div class="modal-action">
                    <form method="dialog">
                      <button class="btn">{t("common.close")}</button>
                    </form>
                  </div>
                </div>
                <form method="dialog" class="modal-backdrop">
                  <button>{t("common.close")}</button>
                </form>
              </dialog>
            )}
          </>
        )}
        {infoMail && (
          <dialog id="info-mail-dialog" class="modal">
            <div class="modal-box">
              <h3 class="font-bold text-lg">{t("events.infoMail.title")}</h3>
              <p class="py-2">{t("events.infoMail.text")}</p>
              <p class="py-1 opacity-70">
                {infoMail.length
                  ? t("events.notify.counts", countRecipients(infoMail))
                  : t("events.infoMail.none")}
              </p>
              <div class="modal-action">
                <form method="dialog">
                  <button class="btn">{t("common.cancel")}</button>
                </form>
                <form method="post" action="/events/info-mail">
                  <button type="submit" class="btn btn-primary" disabled={!infoMail.length}>
                    {t("events.notify.send")}
                  </button>
                </form>
              </div>
            </div>
            <form method="dialog" class="modal-backdrop">
              <button>{t("common.close")}</button>
            </form>
          </dialog>
        )}
        <LocalTimes tz={tz} />
        <FilterDialog
          navbar
          id="events-filter-dialog"
          labels={navFilterLabels()}
          hidden={[]}
          sections={[
            {
              type: "chips",
              param: "tag",
              title: t("events.filter.allTags"),
              selected: tagFilter,
              options: EVENT_TAGS.map((d) => ({
                value: d.key,
                label: eventTagLabel(d.key),
                tone: `btn-${d.color}`,
              })),
            },
            ...(freeTags.length
              ? [
                  {
                    type: "list" as const,
                    compact: true,
                    param: "tag",
                    title: t("events.filter.freeTags"),
                    options: freeTags.map((tag) => ({ value: tag, label: eventTagLabel(tag) })),
                    selected: tagFilter,
                  },
                ]
              : []),
          ]}
        />

        <EventsBrowser
          rows={rows}
          tz={tz}
          canManage={canManage}
          base="/events"
          tagFilter={tagFilter}
          monthParam={c.req.query("month")}
        />
      </div>
    </Layout>,
  );
});

// ── /events/public ───────────────────────────────────────────────────────────

const PUBLIC_WINDOW_MONTHS = 12;
const PUBLIC_MAX_ROWS = 200;

eventRoutes.post("/public-settings", manage, async (c) => {
  const body = await c.req.parseBody();
  await setSetting("eventsPublicEnabled", body.enabled === "1" ? "true" : "false");
  setFlash(c, t("events.publicSettings.saved"), "success");
  return c.redirect("/events");
});

eventRoutes.post("/info-mail", manage, async (c) => {
  if (!isSmtpConfigured()) setFlash(c, t("events.notify.noSmtp"), "error");
  else {
    const n = await sendEventInfoMail();
    if (n === "no-template") setFlash(c, t("events.infoMail.noTemplate"), "error");
    else
      setFlash(c, n ? t("events.notify.sent") : t("events.infoMail.none"), n ? "success" : "error");
  }
  return c.redirect("/events");
});

const icsFilename = (ev: { title: string; startsAt: Date }, tz: string) =>
  `${slugify(ev.title) || "termin"}-${toLocalDate(ev.startsAt, tz)}.ics`;

eventRoutes.get("/public.ics", async (c) => {
  if ((await getSettings()).eventsPublicEnabled !== "true") return c.notFound();
  const tz = resolveTimezone(c);
  const today = todayStr();
  const rows = await db.query.events.findMany({
    where: and(
      eq(events.visibility, "public"),
      overlapsRange(today, addMonths(today, PUBLIC_WINDOW_MONTHS), tz),
    ),
    orderBy: asc(events.startsAt),
    limit: PUBLIC_MAX_ROWS,
  });
  if (!env.EVENTS_PUBLIC_INDEXING) c.header("X-Robots-Tag", "noindex");
  c.header("Content-Type", "text/calendar; charset=utf-8");
  c.header("Cache-Control", "public, max-age=300");
  return c.body(buildIcs(rows, tz, new URL(env.OIDC_APP_URL).host, t("events.title")));
});

eventRoutes.get("/public/:file{[^/]+\\.ics}", async (c) => {
  if ((await getSettings()).eventsPublicEnabled !== "true") return c.notFound();
  const ev = await db.query.events.findFirst({
    where: and(eq(events.id, c.req.param("file").slice(0, -4)), eq(events.visibility, "public")),
  });
  if (!ev) return c.notFound();
  if (!env.EVENTS_PUBLIC_INDEXING) c.header("X-Robots-Tag", "noindex");
  c.header("Content-Type", "text/calendar; charset=utf-8");
  c.header("Cache-Control", "public, max-age=300");
  c.header("Content-Disposition", `inline; filename="${icsFilename(ev, resolveTimezone(c))}"`);
  return c.body(buildIcs([ev], resolveTimezone(c), new URL(env.OIDC_APP_URL).host, ev.title));
});

eventRoutes.get("/public", async (c) => {
  if ((await getSettings()).eventsPublicEnabled !== "true") return c.notFound();
  const tz = resolveTimezone(c);
  const today = todayStr();
  const rows = (await db.query.events.findMany({
    where: and(
      eq(events.visibility, "public"),
      overlapsRange(today, addMonths(today, PUBLIC_WINDOW_MONTHS), tz),
    ),
    with: { tags: true },
    orderBy: asc(events.startsAt),
    limit: PUBLIC_MAX_ROWS,
  })) as (Event & { tags: { tag: string }[] })[];

  const filtered = rows.map((ev) => ({ ...ev, invitees: [] }));

  if (!env.EVENTS_PUBLIC_INDEXING) c.header("X-Robots-Tag", "noindex");
  c.header("Cache-Control", "public, max-age=60");

  const fragment = monthFragment(c, filtered, tz, false, false);
  if (fragment) return fragment;

  return c.html(
    <Layout title={t("events.title")}>
      <div class="max-w-6xl mx-auto print-page">
        <PageHeader
          title={t("events.title")}
          actions={
            filtered.length > 0 ? (
              <>
                <CalendarSubscribe />
                <span class="print:hidden">
                  <CalendarSwitch />
                </span>
              </>
            ) : undefined
          }
        />
        <LocalTimes tz={tz} />
        <CalendarPrintSheet org={(await loadOrgNameSafe()) || "on-duty"} />
        <div class="print:hidden">
          <EventsBrowser
            rows={filtered}
            tz={tz}
            canManage={false}
            base="/events/public"
            tagFilter={[]}
            monthParam={c.req.query("month")}
          />
          {filtered.length > 0 && <CalendarFooterCard />}
          <PublicFooter />
        </div>
      </div>
    </Layout>,
  );
});

// ── Formular ─────────────────────────────────────────────────────────────────

const DURATION_PRESETS: { key: string; label: string }[] = [
  { key: "1h", label: t("events.form.duration.1h") },
  { key: "2h", label: t("events.form.duration.2h") },
  { key: "3h", label: t("events.form.duration.3h") },
  { key: "halfDay", label: t("events.form.duration.halfDay") },
  { key: "fullDay", label: t("events.form.duration.fullDay") },
];

async function TagSuggestions(user: AuthedUser) {
  return (
    <script
      type="application/json"
      id={TAG_SUGGESTIONS_ID}
      dangerouslySetInnerHTML={{
        __html: tagSuggestionsJson([
          ...EVENT_TAGS.map((d) => eventTagLabel(d.key)),
          ...(await eventTagVocabulary(user)),
        ]),
      }}
    />
  );
}

// hidePicker: die Anmeldungs-Tabelle darunter übernimmt Suchen, Einladen und Ausladen; der Picker bleibt (versteckt) Träger von memberIds.
function MembersPanel({
  invitees,
  hidePicker,
}: {
  invitees: { id: string; name: string }[];
  hidePicker?: boolean;
}) {
  return (
    <div id="event-members" class="hidden group-has-[:checked]:flex flex-col gap-3 mt-3 pl-8">
      <div class={hidePicker ? "hidden" : undefined}>
        <EntityPicker
          multiple
          name="memberIds"
          searchUrl="/events/search-members"
          label={t("events.form.members")}
          placeholder={t("events.form.membersSearch")}
          selected={invitees}
        />
      </div>
      <div class="flex flex-wrap items-center gap-1" id="event-member-groups">
        {(["active", "youth", "children", "passive", "supporting"] as const).map((st) => (
          <button
            type="button"
            class="btn btn-sm btn-outline"
            data-status={st}
            data-label={t(`status.${st}`)}
            disabled
          >
            {t(`status.${st}`)}
          </button>
        ))}
      </div>
      <div class="flex items-center justify-between text-sm">
        <span
          class="opacity-70"
          id="event-member-count"
          data-one={t("events.form.membersCountOne")}
          data-many={t("events.form.membersCountMany")}
          data-none={t("events.form.membersNone")}
        ></span>
        <button
          type="button"
          class="btn btn-ghost btn-xs"
          id="event-member-clear"
          data-confirm={t("events.form.membersClearConfirm")}
        >
          {t("events.form.membersClear")}
        </button>
      </div>
    </div>
  );
}

async function EventForm({
  values,
  errors,
  invitees,
  tz,
  rsvpTable,
}: {
  values: EventFormValues;
  errors: Record<string, string>;
  invitees: { id: string; name: string }[];
  tz: string;
  rsvpTable?: boolean;
}) {
  const publicEnabled = (await getSettings()).eventsPublicEnabled === "true";
  const indexing = publicEnabled && !!env.EVENTS_PUBLIC_INDEXING;
  return (
    <form id="event-form" method="post" class="group/ev space-y-4 max-w-2xl">
      <Field
        label={t("events.form.title")}
        required
        after={errors.title && <span class="text-error text-sm">{errors.title}</span>}
      >
        <input
          type="text"
          name="title"
          value={values.title}
          placeholder={t("events.form.title")}
          maxlength={200}
          class={`input w-full${errors.title ? " input-error" : ""}`}
          required
        />
      </Field>

      <label class="label cursor-pointer justify-start gap-2 pointer-coarse:min-h-11">
        <input
          type="checkbox"
          id="event-allday"
          name="allDay"
          checked={values.allDay}
          class="toggle"
        />
        <span>{t("events.form.allDay")}</span>
      </label>

      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Field label={t("events.form.start")} required>
          <input
            type={values.allDay ? "date" : "datetime-local"}
            id="event-start"
            name="startsAt"
            value={values.startsAt}
            class={`input w-full${errors.dates ? " input-error" : ""}`}
            required
          />
          <p class="text-xs opacity-70 mt-1" data-local-hint="event-start" hidden></p>
        </Field>
        <Field
          label={values.allDay ? t("events.form.endOptional") : t("events.form.end")}
          required={!values.allDay}
          after={
            <div id="event-durations" hidden={values.allDay} class="flex gap-1 flex-wrap mt-1">
              {DURATION_PRESETS.map((p) => (
                <button type="button" class="btn btn-xs" data-duration={p.key}>
                  {p.label}
                </button>
              ))}
            </div>
          }
        >
          <input
            type={values.allDay ? "date" : "datetime-local"}
            id="event-end"
            name="endsAt"
            data-label={t("events.form.end")}
            data-label-optional={t("events.form.endOptional")}
            value={values.endsAt}
            class={`input w-full${errors.dates ? " input-error" : ""}`}
            required={!values.allDay}
          />
          <p class="text-xs opacity-70 mt-1" data-local-hint="event-end" hidden></p>
        </Field>
      </div>
      {errors.dates && <p class="text-error text-sm">{errors.dates}</p>}

      <Field
        label={t("events.form.location")}
        after={errors.location && <span class="text-error text-sm">{errors.location}</span>}
      >
        <input
          type="text"
          name="location"
          value={values.location}
          placeholder={t("events.form.location")}
          maxlength={200}
          class={`input w-full${errors.location ? " input-error" : ""}`}
        />
      </Field>

      <LocationPicker
        value={values.coordinates}
        error={errors.coordinates}
        labels={{
          coordinates: t("inventory.form.coordinates"),
          hint: t("inventory.form.coordinatesHint"),
          geoError: t("inventory.form.geoError"),
          useLocation: t("inventory.form.useLocation"),
          resetView: t("map.resetView"),
          attribution: t("inventory.map.attribution"),
          mapAria: t("inventory.form.mapAria"),
          apply: t("inventory.form.applyCoordinates"),
        }}
      />

      <Field
        label={t("events.form.description")}
        after={errors.description && <span class="text-error text-sm">{errors.description}</span>}
      >
        <textarea
          name="description"
          rows={4}
          maxlength={5000}
          class={`textarea w-full${errors.description ? " textarea-error" : ""}`}
        >
          {values.description}
        </textarea>
      </Field>

      <ChipInput
        name="tags"
        label={t("events.form.tags")}
        placeholder={t("events.form.tagsPlaceholder")}
        values={sortEventTags(values.tags)}
        presets={EVENT_TAGS.map((d) => ({
          key: d.key,
          label: eventTagLabel(d.key),
          badge: d.badge,
        }))}
        splitOnComma
        caseSensitive={false}
        suggestionsFrom={`#${TAG_SUGGESTIONS_ID}`}
      />

      <FieldGroup legend={t("events.form.visibility")}>
        <div class="flex flex-col gap-2">
          {(["loggedIn", "members", "public"] as const).map((v) => {
            const pub = v === "public";
            return (
              <div
                class={`group rounded-box border border-base-300 p-3 pointer-coarse:min-h-11 ${pub ? "has-[:checked]:border-warning has-[:checked]:bg-warning/10" : "has-[:checked]:border-primary has-[:checked]:bg-primary/5"}`}
              >
                <label class={`flex items-start gap-3 cursor-pointer`}>
                  <input
                    type="radio"
                    name="visibility"
                    value={v}
                    checked={values.visibility === v}
                    class="radio mt-1"
                    id={
                      v === "members"
                        ? "event-visibility-members"
                        : pub
                          ? "event-visibility-public"
                          : undefined
                    }
                  />
                  <span class="flex flex-col gap-1">
                    <span class="font-medium">{t(`events.form.visibility.${v}`)}</span>
                    <span class="text-sm text-base-content/70">
                      {t(`events.form.visibility.${v}.desc`)}
                    </span>
                    {pub && (
                      <span class="hidden group-has-[:checked]:flex flex-col gap-1 text-sm">
                        <span>
                          {t(
                            publicEnabled
                              ? "events.form.visibility.public.warnEnabled"
                              : "events.form.visibility.public.warnDisabled",
                          )}
                        </span>
                        {indexing && <span>{t("events.form.visibility.public.warnIndexing")}</span>}
                        <span>{t("events.form.visibility.public.warnPersonal")}</span>
                      </span>
                    )}
                  </span>
                </label>
                {v === "members" && <MembersPanel invitees={invitees} hidePicker={rsvpTable} />}
              </div>
            );
          })}
        </div>
      </FieldGroup>

      <Section
        title={t("events.form.rsvp")}
        collapsible={false}
        class="group/rsvp [&>div]:hidden [&>h2]:rounded-b-box has-[input[name=rsvpEnabled]:checked]:[&>div]:block has-[input[name=rsvpEnabled]:checked]:[&>h2]:rounded-b-none"
        actions={
          <input
            type="checkbox"
            name="rsvpEnabled"
            checked={values.rsvpEnabled}
            class="toggle toggle-primary"
            aria-label={t("events.form.rsvpEnabled")}
          />
        }
      >
        <p class="hidden group-has-[#event-visibility-public:checked]/ev:group-has-[input[name=rsvpEnabled]:checked]/rsvp:block text-sm opacity-70 mb-3">
          {t("events.form.rsvpPublicHint")}
        </p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field
            label={t("events.form.maxParticipants")}
            floating={false}
            hint={t("events.form.maxParticipantsHint")}
            after={
              errors.maxParticipants && (
                <span class="text-error text-sm">{errors.maxParticipants}</span>
              )
            }
          >
            <input
              type="number"
              name="maxParticipants"
              min="1"
              step="1"
              value={values.maxParticipants}
              class={`input w-full${errors.maxParticipants ? " input-error" : ""}`}
            />
          </Field>
          <Field
            label={t("events.form.rsvpDeadline")}
            floating={false}
            hint={t("events.form.rsvpDeadlineHint")}
            after={
              errors.rsvpDeadline && <span class="text-error text-sm">{errors.rsvpDeadline}</span>
            }
          >
            <input
              type="datetime-local"
              id="event-rsvp-deadline"
              name="rsvpDeadline"
              value={values.rsvpDeadline}
              class={`input w-full${errors.rsvpDeadline ? " input-error" : ""}`}
            />
            <p class="text-xs opacity-70 mt-1" data-local-hint="event-rsvp-deadline" hidden></p>
          </Field>
        </div>
      </Section>

      <LocalTimes tz={tz} />
      <script
        dangerouslySetInnerHTML={{
          __html: `
        (function() {
          const allDay = document.getElementById('event-allday');
          const start = document.getElementById('event-start');
          const end = document.getElementById('event-end');
          function setType(isAllDay) {
            document.getElementById('event-durations').hidden = isAllDay;
            start.type = isAllDay ? 'date' : 'datetime-local';
            end.type = isAllDay ? 'date' : 'datetime-local';
            end.required = !isAllDay;
            const lbl = end.parentElement.firstElementChild;
            lbl.textContent = isAllDay ? end.dataset.labelOptional : end.dataset.label;
            if (!isAllDay) { const star = document.createElement('span'); star.className = 'text-error ml-1'; star.textContent = '*'; lbl.appendChild(star); }
            if (isAllDay) { start.value = start.value.slice(0, 10); end.value = end.value.slice(0, 10); }
          }
          allDay.addEventListener('change', function() { setType(allDay.checked); });
          document.querySelectorAll('[data-duration]').forEach(function(btn) {
            btn.addEventListener('click', function() {
              if (!start.value) return;
              const s = new Date(start.value);
              const d = btn.dataset.duration;
              const e = new Date(s);
              if (d === '1h') e.setHours(e.getHours() + 1);
              else if (d === '2h') e.setHours(e.getHours() + 2);
              else if (d === '3h') e.setHours(e.getHours() + 3);
              else if (d === 'halfDay') e.setHours(e.getHours() + 4);
              else if (d === 'fullDay') e.setDate(e.getDate() + 1);
              const pad = (n) => String(n).padStart(2, '0');
              end.value = e.getFullYear() + '-' + pad(e.getMonth() + 1) + '-' + pad(e.getDate()) + 'T' + pad(e.getHours()) + ':' + pad(e.getMinutes());
            });
          });
          // Mitgliederauswahl: Chips mit Hidden-Feld memberIds; Kategorie-Buttons fügen ihre Treffer mit einem Klick hinzu.
          const box = document.getElementById('event-members');
          const picker = box.querySelector('[data-picker]');
          const chips = picker.querySelector('[data-picker-chips]');
          const countEl = document.getElementById('event-member-count');
          const radio = document.getElementById('event-visibility-members');
          let groups = null;
          function has(id) { return !!chips.querySelector('[data-chip="' + id + '"]'); }
          function refresh() {
            const n = chips.children.length;
            countEl.textContent = n === 0 ? countEl.dataset.none : (n === 1 ? countEl.dataset.one : countEl.dataset.many.replace('{n}', n));
            document.getElementById('event-member-clear').hidden = n === 0;
            box.querySelectorAll('[data-status]').forEach(function(b) {
              const all = groups ? groups[b.dataset.status] : [];
              const open = all.filter(function(m) { return !has(m.id); }).length;
              const full = all.length > 0 && open === 0;
              b.dataset.remove = full ? '1' : '';
              b.disabled = all.length === 0;
              b.classList.toggle('btn-primary', full); b.classList.toggle('btn-outline', !full);
              b.textContent = (full ? '× ' : '+ ') + b.dataset.label + (groups ? ' (' + (full ? all.length : open) + ')' : '');
            });
          }
          function addChip(id, name) { window.pickerAddChip(picker, id, name); }
          document.getElementById('event-member-clear').addEventListener('click', function() {
            if (confirm(this.dataset.confirm)) { chips.textContent = ''; refresh(); }
          });
          picker.addEventListener('picker:change', refresh);
          box.querySelectorAll('[data-status]').forEach(function(b) {
            b.addEventListener('click', function() {
              const remove = b.dataset.remove === '1';
              groups[b.dataset.status].forEach(function(m) {
                if (!remove) addChip(m.id, m.name);
                else { const c = chips.querySelector('[data-chip="' + m.id + '"]'); if (c) c.remove(); }
              });
              refresh();
            });
          });
          function loadGroups() {
            if (groups || !radio.checked) return;
            fetch('/events/members-by-status', { headers: { Accept: 'application/json' } })
              .then(function(r) { return r.json(); }).then(function(g) { groups = g; refresh(); });
          }
          document.querySelectorAll('input[name=visibility]').forEach(function(r) { r.addEventListener('change', loadGroups); });
          refresh(); loadGroups();
        })();
      `,
        }}
      />
    </form>
  );
}

function emptyFormValues(): EventFormValues {
  return {
    title: "",
    location: "",
    coordinates: "",
    description: "",
    allDay: false,
    startsAt: "",
    endsAt: "",
    visibility: "loggedIn",
    tags: [],
    memberIds: [],
    rsvpEnabled: false,
    maxParticipants: "",
    rsvpDeadline: "",
  };
}

// GET /events/search-members — Suche für die Mitgliederauswahl (nur aktive Mitglieder).
eventRoutes.get("/search-members", manage, async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  if (q.length < 2) return c.html("");
  const needle = `%${q}%`;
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

// GET /events/members-by-status — aktive Mitglieder je Statusgruppe, für die Kategorie-Buttons.
eventRoutes.get("/members-by-status", manage, async (c) => c.json(await findMembersByStatus()));

eventRoutes.get("/new", manage, async (c) => {
  const user = c.get("user")!;
  const tz = resolveTimezone(c);
  return c.html(
    <Layout title={t("events.form.newTitle")} user={user}>
      <div class="max-w-2xl mx-auto">
        <PageHeader
          title={t("events.form.newTitle")}
          backHref="/events"
          actions={<FormActions formId="event-form" />}
        />
        <EventForm values={emptyFormValues()} errors={{}} invitees={[]} tz={tz} />
        <TagSuggestions {...user} />
      </div>
    </Layout>,
  );
});

eventRoutes.post("/new", manage, async (c) => {
  const user = c.get("user")!;
  const body = await c.req.parseBody({ all: true });
  const values = parseEventForm(body);
  const tz = resolveTimezone(c);
  const result = validateEventForm(values, tz);

  if ("errors" in result) {
    const invitees = await loadMemberNames(values.memberIds);
    return c.html(
      <Layout title={t("events.form.newTitle")} user={user}>
        <div class="max-w-2xl mx-auto">
          <PageHeader
            title={t("events.form.newTitle")}
            backHref="/events"
            actions={<FormActions formId="event-form" />}
          />
          <EventForm values={values} errors={result.errors} invitees={invitees} tz={tz} />
          <TagSuggestions {...user} />
        </div>
      </Layout>,
      HTTP_STATUS.UNPROCESSABLE_ENTITY,
    );
  }

  let newId = "";
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(events)
      .values({
        title: values.title,
        location: values.location || null,
        ...dbCoords(values.coordinates),
        description: values.description || null,
        allDay: values.allDay,
        startsAt: result.startsAt,
        endsAt: result.endsAt,
        visibility: values.visibility,
        ...rsvpColumns(values, result),
      })
      .returning({ id: events.id });
    newId = row.id;
    await saveEventTagsAndInvitees(
      tx as never,
      row.id,
      values.tags,
      values.visibility,
      values.memberIds,
    );
  });

  setFlash(c, t("events.form.created"), "success");
  return c.redirect(`/events/${newId}${isSmtpConfigured() ? "?notify=created" : ""}`);
});

async function fetchEventForEdit(id: string) {
  return db.query.events.findFirst({
    where: eq(events.id, id),
    with: { tags: true, invitees: true },
  });
}

function toEventFormValues(
  ev: NonNullable<Awaited<ReturnType<typeof fetchEventForEdit>>>,
  tz: string,
): EventFormValues {
  return {
    title: ev.title,
    location: ev.location ?? "",
    coordinates:
      ev.latitude != null && ev.longitude != null ? `${ev.latitude}, ${ev.longitude}` : "",
    description: ev.description ?? "",
    allDay: ev.allDay,
    startsAt: ev.allDay
      ? toLocalInput(ev.startsAt, tz).slice(0, 10)
      : toLocalInput(ev.startsAt, tz),
    endsAt: ev.allDay ? toLocalInput(ev.endsAt, tz).slice(0, 10) : toLocalInput(ev.endsAt, tz),
    visibility: ev.visibility,
    tags: ev.tags.map((x) => x.tag),
    memberIds: ev.invitees.map((x) => x.memberId),
    rsvpEnabled: ev.rsvpEnabled,
    maxParticipants: ev.maxParticipants?.toString() ?? "",
    rsvpDeadline: ev.rsvpDeadline ? toLocalInput(ev.rsvpDeadline, tz) : "",
  };
}

async function EventCash({ eventId }: { eventId: string }) {
  const s = await eventSummary(eventId);
  if (!s.any) return <></>;
  const eur = (v: number) => `${v.toLocaleString("de-DE", { minimumFractionDigits: 2 })} €`;
  return (
    <Section
      title={t("cash.event.title")}
      collapsible={false}
      actions={
        <a class="link text-sm" href={`/cash?event=${s.cashEventId}`}>
          {t("cash.event.link")}
        </a>
      }
    >
      <dl class="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <dt class="text-sm opacity-60">{t("cash.event.income")}</dt>
          <dd class="font-medium">{eur(s.income)}</dd>
        </div>
        <div>
          <dt class="text-sm opacity-60">{t("cash.event.expense")}</dt>
          <dd class="font-medium">{eur(s.expense)}</dd>
        </div>
        <div>
          <dt class="text-sm opacity-60">{t("cash.event.result")}</dt>
          <dd class="font-medium">{eur(s.result)}</dd>
        </div>
        <div>
          <dt class="text-sm opacity-60">{t("cash.event.expected")}</dt>
          <dd class="font-medium">{eur(s.expected)}</dd>
        </div>
      </dl>
    </Section>
  );
}

eventRoutes.get("/:id/ics", requireAuth(), async (c) => {
  const ev = await db.query.events.findFirst({
    where: and(eq(events.id, c.req.param("id")), visibilityCondition(c.get("user")!)),
  });
  if (!ev) return c.notFound();
  c.header("Content-Type", "text/calendar; charset=utf-8");
  c.header("Content-Disposition", `attachment; filename="${icsFilename(ev, resolveTimezone(c))}"`);
  return c.body(buildIcs([ev], resolveTimezone(c), new URL(env.OIDC_APP_URL).host, ev.title));
});

eventRoutes.get("/:id", requireAuth(), async (c) => {
  const user = c.get("user")!;
  const returnTo = returnToOf(c);
  const id = c.req.param("id");
  const ev = await db.query.events.findFirst({
    where: and(eq(events.id, id), visibilityCondition(user)),
    with: { tags: true, invitees: true },
  });
  if (!ev) return c.notFound();
  const tz = resolveTimezone(c);
  const canManage = user.permissions.has("events:manage");
  const deletable = canDelete(ev, now());
  const deleteRows = canManage && deletable ? await loadRsvps(ev.id) : [];
  const nYes = deleteRows.filter((r) => r.status === "yes").length;
  const nNo = deleteRows.length - nYes;
  const summary = [
    nYes && t(nYes === 1 ? "events.rsvpCountYesOne" : "events.rsvpCountYesMany", { n: nYes }),
    nNo && t(nNo === 1 ? "events.rsvpCountNoOne" : "events.rsvpCountNoMany", { n: nNo }),
  ]
    .filter(Boolean)
    .join(" und ");
  const confirmDelete = summary
    ? t("events.confirmDeleteRsvps", { title: ev.title, summary })
    : t("events.confirmDelete", { title: ev.title });
  const smtp = isSmtpConfigured();
  const cancelKind = ev.cancelledAt ? "uncancel" : "cancel";
  const askMail = smtp && ev.endsAt > now(); // Rückfrage nur sinnvoll, wenn Mails überhaupt rausgehen können
  const cancelAction =
    canManage &&
    (ev.cancelledAt
      ? ({
          icon: "icon-[tabler--arrow-back-up]",
          label: t("events.uncancel"),
          hideLabel: "@max-3xl:hidden",
          class: "btn-outline",
          ...(askMail
            ? { onclick: "document.getElementById('cancel-dialog').showModal()" }
            : { attrs: { "hx-post": `/events/${ev.id}/uncancel`, "hx-swap": "none" } }),
        } as const)
      : ({
          icon: "icon-[tabler--ban]",
          label: t("events.cancel"),
          hideLabel: "@max-3xl:hidden",
          class: "btn-outline btn-warning",
          ...(askMail
            ? { onclick: "document.getElementById('cancel-dialog').showModal()" }
            : {
                attrs: {
                  "hx-post": `/events/${ev.id}/cancel`,
                  ...{ "hx-confirm": t("events.confirmCancel", { title: ev.title }) },
                  "hx-swap": "none",
                },
              }),
        } as const));
  const deleteAction =
    canManage &&
    ({
      icon: "icon-[tabler--trash]",
      label: t("common.delete"),
      class: "btn-outline btn-error",
      disabled: deletable ? undefined : t("events.deleteHint"),
      attrs: {
        "hx-post": `/events/${ev.id}/delete`,
        "hx-confirm": confirmDelete,
        "hx-swap": "none",
      },
    } as const);
  const aushang = ev.visibility === "public" && !ev.cancelledAt;
  const publicEnabled = (await getSettings()).eventsPublicEnabled === "true";
  const notify =
    canManage && smtp && c.req.query("notify") === "created" && !ev.cancelledAt
      ? await createdTargets(ev)
      : null;
  const cancelRecipients = canManage && askMail ? await eventMailRecipients(ev) : [];
  const delivery = canManage ? await eventDelivery(ev) : [];
  return c.html(
    <Layout title={ev.title} user={user}>
      <div class={`max-w-2xl mx-auto${aushang ? " print-page" : ""}`}>
        {notify && (
          <MailChoiceDialog
            id="notify-dialog"
            auto
            dismiss
            action={withReturnTo(`/events/${ev.id}/notify`, returnTo)}
            title={t("events.notify.title")}
            sections={[{ title: t("events.notify.kind.created"), recipients: notify.recipients }]}
            defaultSend
          />
        )}
        {canManage && askMail && (
          <MailChoiceDialog
            id="cancel-dialog"
            action={withReturnTo(`/events/${ev.id}/${cancelKind}`, returnTo)}
            title={t(ev.cancelledAt ? "events.notify.uncancelTitle" : "events.notify.cancelTitle", {
              title: ev.title,
            })}
            sections={[
              {
                title: t(
                  ev.cancelledAt
                    ? "events.notify.kind.uncancelled"
                    : "events.notify.kind.cancelled",
                ),
                recipients: cancelRecipients,
              },
            ]}
            defaultSend={false}
          />
        )}
        <PageHeader
          title={
            <>
              <span class={ev.cancelledAt ? "line-through" : ""}>{ev.title}</span>
              {ev.cancelledAt && (
                <span class="badge badge-error ml-2 align-middle">{t("events.cancelled")}</span>
              )}
            </>
          }
          backHref="/events"
          returnTo={returnTo}
          actions={
            <DetailActions
              editHref={canManage ? withReturnTo(`/events/${ev.id}/edit`, returnTo) : undefined}
              remove={
                <ActionMenu
                  items={[
                    canManage && {
                      icon: "icon-[tabler--mailbox]",
                      label: t("events.mailLog.link"),
                      href: withReturnTo(`/events/${ev.id}/mail-log`, returnTo),
                      class: "btn-outline",
                    },
                    cancelAction,
                    deleteAction,
                  ]}
                  hideLabel="@max-3xl:hidden"
                />
              }
            />
          }
        />
        <div class="mb-4">
          <VisibilityBadge visibility={ev.visibility as Visibility} />
          {ev.visibility === "public" && (
            <p class="text-sm opacity-70 mt-1">
              {publicEnabled ? (
                <>
                  {t("events.detail.publicHint")}{" "}
                  <a href="/events/public" class="link link-primary">
                    {t("events.publicLink")}
                  </a>
                  .
                </>
              ) : (
                t("events.form.visibility.public.warnDisabled")
              )}
            </p>
          )}
        </div>
        <LocalTimes tz={tz} />
        {aushang && (
          <EventPrintSheet ev={ev} tz={tz} org={(await loadOrgNameSafe()) || "on-duty"} />
        )}
        <ViewGrid>
          <div class="sm:col-span-2">
            <div class="text-sm opacity-60">{t("events.form.start")}</div>
            <div class="font-medium">
              <EventTimeLabel ev={ev} tz={tz} />
            </div>
          </div>
          <ViewField label={t("events.form.location")} value={ev.location} />
          {ev.latitude != null && ev.longitude != null && (
            <div class="sm:col-span-2 space-y-2">
              <link rel="stylesheet" href="/css/leaflet.css" />
              <div
                id="location-view-map"
                role="region"
                aria-label={t("events.location.mapAria")}
                data-lat={ev.latitude}
                data-lng={ev.longitude}
                data-status="none"
                data-reset-label={t("map.resetView")}
                data-icon={(<Icon name="icon-[tabler--calendar]" />).toString()}
                data-attribution={t("inventory.map.attribution")}
                class="h-56 rounded-box border border-base-300 z-0"
              />
              <script src="/js/location-view.min.js" defer></script>
              <a
                href={osmUrl(ev.latitude, ev.longitude)}
                target="_blank"
                rel="noopener noreferrer"
                class="link"
              >
                {t("inventory.location.osm")}
              </a>
            </div>
          )}
          <div class="sm:col-span-2">
            <div class="text-sm opacity-60">{t("events.form.description")}</div>
            <div class="font-medium whitespace-pre-wrap">{ev.description || "—"}</div>
          </div>
          {canManage && ev.cancelledAt && (
            <ViewField
              label={t("events.cancelled")}
              value={t("events.cancelledAt", { date: formatDateTime(ev.cancelledAt, tz) })}
            />
          )}
          <div class="sm:col-span-2">
            <EventTagBadges tags={ev.tags.map((x) => x.tag)} />
          </div>
        </ViewGrid>
        <EventCalendarCard ev={ev} />
        {hasCash(user.permissions, "read") && <EventCash eventId={ev.id} />}
        {ev.rsvpEnabled && <RsvpSection ev={ev} user={user} tz={tz} />}
        {canManage && !ev.rsvpEnabled && <DeliverySection ev={ev} rows={delivery} />}
        <script
          dangerouslySetInnerHTML={{
            __html: `document.body.addEventListener('htmx:beforeSwap', function (e) {
        if (e.detail.xhr.status === 422 && e.detail.requestConfig.elt.closest('#rsvp-section')) { e.detail.shouldSwap = true; e.detail.isError = false; }
      });`,
          }}
        />
      </div>
    </Layout>,
  );
});

eventRoutes.get("/:id/edit", requireAuth(), async (c) => {
  const user = c.get("user")!;
  const returnTo = returnToOf(c);
  const ev = await fetchEventForEdit(c.req.param("id"));
  if (!ev) return c.notFound();
  if (!user.permissions.has("events:manage"))
    return c.redirect(withReturnTo(`/events/${ev.id}`, returnTo));
  const tz = resolveTimezone(c);
  const invitees = await loadMemberNames(ev.invitees.map((x) => x.memberId));
  return c.html(
    <Layout title={t("events.form.editTitle")} user={user}>
      <div class="max-w-2xl mx-auto">
        <PageHeader
          title={t("events.form.editTitle")}
          backHref="/events"
          returnTo={returnTo}
          actions={
            <FormActions
              formId="event-form"
              cancelHref={withReturnTo(`/events/${ev.id}`, returnTo)}
            />
          }
        />
        <EventForm
          values={toEventFormValues(ev, tz)}
          errors={{}}
          invitees={invitees}
          tz={tz}
          rsvpTable={ev.rsvpEnabled}
        />
        <TagSuggestions {...user} />
        {ev.rsvpEnabled && <RsvpSection ev={ev} user={user} tz={tz} edit />}
      </div>
    </Layout>,
  );
});

eventRoutes.post("/:id/edit", manage, async (c) => {
  const user = c.get("user")!;
  const returnTo = returnToOf(c);
  const id = c.req.param("id");
  const existing = await fetchEventForEdit(id);
  if (!existing) return c.notFound();

  const body = await c.req.parseBody({ all: true });
  const values = parseEventForm(body);
  const tz = resolveTimezone(c);
  const result = validateEventForm(values, tz);

  if ("errors" in result) {
    const invitees = await loadMemberNames(values.memberIds);
    return c.html(
      <Layout title={t("events.form.editTitle")} user={user}>
        <div class="max-w-2xl mx-auto">
          <PageHeader
            title={t("events.form.editTitle")}
            backHref="/events"
            returnTo={returnTo}
            actions={
              <FormActions
                formId="event-form"
                cancelHref={withReturnTo(`/events/${id}`, returnTo)}
              />
            }
          />
          <EventForm values={values} errors={result.errors} invitees={invitees} tz={tz} />
          <TagSuggestions {...user} />
        </div>
      </Layout>,
      HTTP_STATUS.UNPROCESSABLE_ENTITY,
    );
  }

  const changes = eventChanges(
    snapshot(existing),
    {
      startsAt: result.startsAt,
      endsAt: result.endsAt,
      allDay: values.allDay,
      location: values.location || null,
      rsvpDeadline: result.rsvpDeadline,
    },
    tz,
  );
  const oldInvitees = new Set(existing.invitees.map((x) => x.memberId));
  const added =
    values.visibility === "members" ? values.memberIds.filter((m) => !oldInvitees.has(m)) : [];
  // Mails nur für anstehende, nicht abgesagte Termine: Mitglieder wissen von der Absage, die Wiederaufnahme-Mail trägt den neuen Stand.
  const smtp = isSmtpConfigured() && !existing.cancelledAt && result.endsAt >= now();

  // Rückfrage vor dem Speichern: alter Stand = DB, neuer Stand = Formular; nichts muss zwischengespeichert werden.
  if (smtp && (changes.length || added.length) && body.notify === undefined) {
    const all =
      values.visibility === "members"
        ? await mailRecipientsFor(values.memberIds)
        : await eventMailRecipients({ id, visibility: values.visibility, endsAt: result.endsAt });
    const sections: MailSection[] = [];
    if (changes.length)
      sections.push({
        title: t("events.notify.kind.changed"),
        lines: changes,
        recipients: all.filter((r) => !added.includes(r.memberId)),
      });
    if (added.length)
      sections.push({
        title: t("events.notify.kind.invited"),
        recipients: all.filter((r) => added.includes(r.memberId)),
      });
    return c.html(
      <Layout title={t("events.form.editTitle")} user={user}>
        <MailChoiceDialog
          id="notify-dialog"
          open
          action={withReturnTo(`/events/${id}/edit`, returnTo)}
          fields={body}
          title={t("events.notify.title")}
          sections={sections}
          defaultSend={false}
          backHref={withReturnTo(`/events/${id}`, returnTo)}
        />
      </Layout>,
    );
  }

  await db.transaction(async (tx) => {
    await tx
      .update(events)
      .set({
        title: values.title,
        location: values.location || null,
        ...dbCoords(values.coordinates),
        description: values.description || null,
        allDay: values.allDay,
        startsAt: result.startsAt,
        endsAt: result.endsAt,
        visibility: values.visibility,
        ...rsvpColumns(values, result),
      })
      .where(eq(events.id, id));
    await saveEventTagsAndInvitees(
      tx as never,
      id,
      values.tags,
      values.visibility,
      values.memberIds,
    );
  });

  if (smtp && body.notify === "send") {
    const updated = await db.query.events.findFirst({ where: eq(events.id, id) });
    if (updated) sendChangeMails(updated, { changes, added });
  }
  setFlash(c, t("events.form.saved"), "success");
  return c.redirect(withReturnTo(`/events/${id}`, returnTo));
});

eventRoutes.post("/:id/delete", manage, async (c) => {
  const id = c.req.param("id");
  const ev = await db.query.events.findFirst({ where: eq(events.id, id) });
  if (!ev) return c.notFound();
  if (!canDelete(ev, now()))
    return c.text(t("events.cannotDelete"), HTTP_STATUS.UNPROCESSABLE_ENTITY);
  await db.transaction(async (tx) => {
    await detachCashEvent(id, tx);
    await tx.delete(events).where(eq(events.id, id));
  });
  setFlash(c, t("events.form.deleted"), "success");
  c.header("HX-Redirect", "/events");
  return c.body(null, 204);
});

// ── Mail-Benachrichtigung ────────────────────────────────────────────────────

interface MailSection {
  title: string;
  lines?: string[];
  recipients: EventMailRecipient[];
}

// Rückfrage-Modal. Zwei POST-Formulare (Ohne Mail / Mail senden) mit den Formularwerten als Hidden-Fields und notify=skip|send.
// dismiss: statt „Ohne Mail“ nur Schließen (Termin existiert, Nachholen bleibt möglich). open: Seite besteht nur aus dem Modal (vor dem Speichern); sonst öffnet ein Skript es beim Laden (id) bzw. der Auslöser per showModal().
function MailChoiceDialog({
  id,
  open,
  auto,
  dismiss,
  action,
  fields = {},
  title,
  sections,
  defaultSend,
  backHref,
}: {
  id: string;
  open?: boolean;
  auto?: boolean;
  dismiss?: boolean;
  action: string;
  fields?: Record<string, unknown>;
  title: string;
  sections: MailSection[];
  defaultSend: boolean;
  backHref?: string;
}) {
  const hidden = (notify: string) => (
    <>
      {Object.entries(fields)
        .filter(([k]) => k !== "notify")
        .flatMap(([k, v]) =>
          (Array.isArray(v) ? v : [v])
            .filter((x) => typeof x === "string")
            .map((x) => <input type="hidden" name={k} value={x as string} />),
        )}
      <input type="hidden" name="notify" value={notify} />
    </>
  );
  return (
    <>
      <dialog id={id} class={`modal${open ? " modal-open" : ""}`}>
        <div class="modal-box">
          <h3 class="font-bold text-lg">{title}</h3>
          <div class="space-y-4 pt-3">
            {sections.map(({ title: sTitle, lines, recipients }) => {
              const c = countRecipients(recipients);
              return (
                <div class="space-y-3">
                  <p class="text-sm">
                    <span class="opacity-70">{t("events.notify.template")}:</span>{" "}
                    <span class="font-semibold">{sTitle}</span>
                  </p>
                  {lines && (
                    <ul class="list-disc pl-5 text-sm">
                      {lines.map((l) => (
                        <li>{l}</li>
                      ))}
                    </ul>
                  )}
                  <StatBar
                    items={[
                      { label: t("events.notify.recipients"), value: recipients.length },
                      {
                        label: t("events.notify.stat.send"),
                        value: c.send,
                        icon: DELIVERY_ICON.pending!.icon,
                        tone: "text-success",
                      },
                      ...(c.noEmail
                        ? [
                            {
                              label: t("events.delivery.no-email"),
                              value: c.noEmail,
                              icon: DELIVERY_ICON["no-email"]!.icon,
                              tone: DELIVERY_ICON["no-email"]!.tone,
                            },
                          ]
                        : []),
                      ...(c.optedOut
                        ? [
                            {
                              label: t("events.delivery.opted-out"),
                              value: c.optedOut,
                              icon: DELIVERY_ICON["opted-out"]!.icon,
                              tone: DELIVERY_ICON["opted-out"]!.tone,
                            },
                          ]
                        : []),
                    ]}
                  />
                  <Section title={t("events.notify.recipients")} collapsible={false}>
                    <div class="p-3">
                      <ul class="max-h-48 overflow-y-auto text-sm">
                        {recipients
                          .filter((r) => r.state !== "no-email")
                          .map((r) => (
                            <li class="flex items-center gap-2 py-0.5">
                              <DeliveryBadge
                                state={r.state === "send" ? "pending" : r.state}
                                tip="tooltip-right relative z-10"
                              />
                              <span class={r.state === "send" ? "" : "opacity-60"}>
                                {r.firstName} {r.lastName}
                              </span>
                            </li>
                          ))}
                      </ul>
                    </div>
                  </Section>
                </div>
              );
            })}
          </div>
          <div class="modal-action">
            {backHref && (
              <a href={backHref} class="btn btn-ghost">
                {t("common.cancel")}
              </a>
            )}
            {dismiss ? (
              <form method="dialog">
                <button class="btn">{t("common.cancel")}</button>
              </form>
            ) : (
              <form method="post" action={action}>
                {hidden("skip")}
                <button type="submit" class="btn" autofocus={!defaultSend}>
                  {t("events.notify.skip")}
                </button>
              </form>
            )}
            <form method="post" action={action}>
              {hidden("send")}
              <button type="submit" class="btn btn-primary" autofocus={defaultSend}>
                {t("events.notify.send")}
              </button>
            </form>
          </div>
        </div>
        {!open && (
          <form method="dialog" class="modal-backdrop">
            <button>{t("common.close")}</button>
          </form>
        )}
      </dialog>
      {auto && (
        <script
          dangerouslySetInnerHTML={{
            __html: `document.getElementById('${id}').showModal();history.replaceState(null,'',location.pathname)`,
          }}
        />
      )}
    </>
  );
}

const DELIVERY_BADGE: Record<DeliveryState, string> = {
  sent: "badge-success",
  failed: "badge-error",
  "no-email": "badge-ghost",
  "opted-out": "badge-ghost",
  pending: "badge-outline",
};

// Nachholen/erneut versuchen: nur wenn Mails möglich sind und noch Empfänger offen sind.
async function CatchUpButton({
  ev,
  header,
  card,
}: {
  ev: Event;
  header?: boolean;
  card?: boolean;
}) {
  if (!isSmtpConfigured() || ev.cancelledAt || ev.endsAt <= now()) return <></>;
  const catchUp = await createdTargets(ev);
  if (!catchUp.recipients.some((r) => r.state === "send")) return <></>;
  const label = t(catchUp.mode === "failed" ? "events.notify.retry" : "events.notify.catchUp");
  if (header)
    return (
      <HeaderAction
        variant="primary"
        icon="icon-[tabler--send]"
        label={label}
        href={`/events/${ev.id}?notify=created`}
        class="btn-primary"
      />
    );
  // card: unsichtbarer Link über die ganze Stat-Karte (Karte ist relative; has-[.stat-link] färbt sie)
  if (card)
    return (
      <a
        class="stat-link absolute inset-0 rounded-[inherit]"
        title={label}
        aria-label={label}
        href={`/events/${ev.id}?notify=created`}
      />
    );
  return (
    <a
      class="tooltip btn btn-primary btn-square btn-sm"
      data-tip={label}
      aria-label={label}
      href={`/events/${ev.id}?notify=created`}
    >
      <Icon name="icon-[tabler--send]" class="h-5 w-5" />
    </a>
  );
}

// Versandstatus je Mitglied (letzter mail_log-Eintrag bzw. berechneter Grund).
function DeliverySection({
  ev,
  rows,
}: {
  ev: Event;
  rows: Awaited<ReturnType<typeof eventDelivery>>;
}) {
  if (!rows.length) return null;
  return (
    <div class="mt-8">
      <Section title={t("events.delivery.title")} badge={rows.length} collapsible={false}>
        {!isSmtpConfigured() && (
          <div role="alert" class="alert alert-warning mb-4">
            {t("events.notify.noSmtp")}
          </div>
        )}
        <div class="mb-4">
          <StatBar
            items={deliveryItems(
              rows.map((r) => r.delivery),
              <CatchUpButton ev={ev} card />,
            )}
          />
        </div>
        <table class="table w-full">
          <thead>
            <tr>
              <th>{t("events.rsvp.colMember")}</th>
              <th class="text-right">{t("events.delivery.colStatus")}</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => r.delivery !== "no-email")
              .map((r) => (
                <tr>
                  <td>
                    {r.lastName}, {r.firstName}
                  </td>
                  <td class="text-right">
                    <DeliveryBadge state={r.delivery} />
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </Section>
    </div>
  );
}

const DELIVERY_ICON: Partial<Record<DeliveryState, { icon: IconName; tone: string }>> = {
  sent: { icon: "icon-[tabler--mail-check]", tone: "text-success" },
  failed: { icon: "icon-[tabler--mail-exclamation]", tone: "text-error" },
  pending: { icon: "icon-[tabler--mail-fast]", tone: "opacity-60" },
  "opted-out": { icon: "icon-[tabler--mail-off]", tone: "opacity-60" },
  "no-email": { icon: "icon-[tabler--at-off]", tone: "opacity-60" },
};

function DeliveryBadge({ state, tip = "" }: { state: DeliveryState; tip?: string }) {
  const label = t(`events.delivery.${state}`);
  const i = DELIVERY_ICON[state];
  // Opacity gehört aufs Icon: auf dem Wrapper würde sie die Sprechblase (::before) mit durchscheinend machen.
  if (i)
    return (
      <span class={`tooltip ${tip} inline-flex`} data-tip={label} role="img" aria-label={label}>
        <Icon name={i.icon} class={`h-5 w-5 ${i.tone}`} />
      </span>
    );
  return <span class={`badge badge-sm ${DELIVERY_BADGE[state]}`}>{label}</span>;
}

type StatItem = {
  key?: string;
  label: string;
  value: string | number;
  icon?: IconName;
  tone?: string;
  action?: unknown;
  warn?: string;
  sub?: string;
};

// Kennzahlen über einer Tabelle. Reagiert auf die Breite des Containers (Sidebar!), nicht des Fensters:
// schmal (< 36rem) = Chips (Label nur als Tooltip/sr-only), breit = eine Zeile mit Label. Ein DOM, nur CSS wechselt.
function StatBar({ items }: { items: StatItem[] }) {
  if (!items.length) return null;
  return (
    <div class="@container">
      <div class="flex flex-wrap gap-2 @xl:grid @xl:grid-flow-col @xl:auto-cols-fr @xl:gap-0 @xl:divide-x @xl:divide-dashed @xl:divide-base-300 @xl:border @xl:border-base-300 @xl:rounded-box">
        {items.map((i) => (
          <div
            title={i.warn ? `${i.label}: ${i.warn}` : i.label}
            class={`${i.warn ? "border-warning bg-warning/10 " : ""}relative has-[.stat-link]:border-primary has-[.stat-link]:bg-primary/10 has-[.stat-link]:hover:bg-primary/20 @xl:has-[.stat-link]:border-0 flex items-center gap-1.5 h-10 px-3 rounded-full border border-base-300 font-bold [&_.btn]:size-7 [&_.btn]:min-h-0 @xl:block @xl:h-auto @xl:min-w-0 @xl:py-2 @xl:rounded-none @xl:border-0 @xl:font-normal @xl:[&_.btn]:size-8`}
          >
            <div class="text-xs opacity-60 @max-xl:sr-only">{i.label}</div>
            <div class="flex items-center justify-between gap-2">
              <div
                class={`flex items-center gap-1.5 font-bold @xl:gap-2 @xl:text-2xl ${i.tone ?? ""}`}
              >
                {i.icon && <Icon name={i.icon} class="h-5 w-5 @xl:h-6 @xl:w-6" />}
                {i.key ? <span data-stat={i.key}>{i.value}</span> : i.value}
                {i.warn && <span class="sr-only">{i.warn}</span>}
              </div>
              {i.action}
            </div>
            {i.sub && <div class="text-xs opacity-70 mt-1 @max-xl:sr-only">{i.sub}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

// Anzahl je Versandstatus; nur Status mit Treffern.
// merge: "ohne Mail"/"abbestellt" wandern als Zusatzzeile in die Karte "ausstehend" (nur wenn es sie gibt).
function deliveryItems(
  states: Iterable<DeliveryState>,
  pendingAction?: unknown,
  merge = false,
): StatItem[] {
  const n = new Map<DeliveryState, number>();
  for (const st of states) n.set(st, (n.get(st) ?? 0) + 1);
  const fold = merge && n.has("pending");
  const sub = fold
    ? (["no-email", "opted-out"] as const)
        .filter((st) => n.has(st))
        .map((st) => `${n.get(st)} ${t(`events.delivery.${st}`)}`)
        .join(" · ")
    : "";
  return (Object.keys(DELIVERY_BADGE) as DeliveryState[])
    .filter((st) => n.has(st) && !(fold && (st === "no-email" || st === "opted-out")))
    .map((st) => ({
      label: t(`events.delivery.${st}`),
      value: n.get(st)!,
      icon: DELIVERY_ICON[st]?.icon,
      tone: DELIVERY_ICON[st]?.tone,
      action: st === "pending" ? pendingAction : undefined,
      sub: st === "pending" && sub ? sub : undefined,
    }));
}

// Mail-Spalte der Anmeldetabelle: nur für Führung und nur, wenn es Empfänger gibt.
async function deliveryByMember(ev: Event) {
  const rows = await eventDelivery(ev);
  return rows.length ? new Map(rows.map((r) => [r.memberId, r.delivery])) : null;
}

// GET /events/:id/mail-log — Versandprotokoll des Termins (alle Vorlagen, neueste zuerst).
eventRoutes.get("/:id/mail-log", manage, async (c) => {
  const returnTo = returnToOf(c);
  const ev = await db.query.events.findFirst({ where: eq(events.id, c.req.param("id")) });
  if (!ev) return c.notFound();
  const rows = await db
    .select({
      status: mailLog.status,
      template: mailLog.template,
      at: mailLog.sentAt,
      firstName: persons.firstName,
      lastName: persons.lastName,
    })
    .from(mailLog)
    .innerJoin(persons, eq(persons.id, mailLog.personId))
    .where(eq(mailLog.eventId, ev.id))
    .orderBy(desc(mailLog.sentAt))
    .limit(200);
  const tz = resolveTimezone(c);
  return c.html(
    <Layout title={ev.title} user={c.get("user")!}>
      <div class="max-w-2xl mx-auto">
        <PageHeader
          title={t("events.mailLog.title", { title: ev.title })}
          backHref={withReturnTo(`/events/${ev.id}`, returnTo)}
          actions={<CatchUpButton ev={ev} header />}
        />
        {!rows.length ? (
          <p class="opacity-70">{t("events.mailLog.empty")}</p>
        ) : (
          <div class="overflow-x-auto">
            <table class="table table-zebra w-full">
              <thead>
                <tr>
                  <th>{t("mailTemplates.log.col.when")}</th>
                  <th>{t("mailTemplates.log.col.person")}</th>
                  <th>{t("events.mailLog.template")}</th>
                  <th class="text-center">{t("mailTemplates.log.col.status")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr>
                    <td>{formatDateTime(r.at, tz)}</td>
                    <td>
                      {r.lastName}, {r.firstName}
                    </td>
                    <td class="opacity-70">{r.template}</td>
                    <td class="text-center">
                      <DeliveryBadge state={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length === 200 && (
          <p class="text-sm opacity-60 mt-2">{t("mailTemplates.log.limit")}</p>
        )}
      </div>
    </Layout>,
  );
});

// POST /events/:id/notify — „Neuer Termin“ (Anlegen/Nachholen), Versand im Hintergrund.
eventRoutes.post("/:id/notify", manage, async (c) => {
  const returnTo = returnToOf(c);
  const ev = await db.query.events.findFirst({ where: eq(events.id, c.req.param("id")) });
  if (!ev) return c.notFound();
  if (!isSmtpConfigured()) setFlash(c, t("events.notify.noSmtp"), "error");
  else if (await startEventMails(ev)) setFlash(c, t("events.notify.sent"), "success");
  else setFlash(c, t("events.notify.already"), "error");
  return c.redirect(withReturnTo(`/events/${ev.id}`, returnTo));
});

// ── Terminabsage ─────────────────────────────────────────────────────────────

for (const [path, cancelledAt] of [
  ["cancel", () => now()],
  ["uncancel", () => null],
] as const) {
  eventRoutes.post(`/:id/${path}`, manage, async (c) => {
    const id = c.req.param("id");
    const returnTo = returnToOf(c);
    const { notify } = await c.req.parseBody();
    const [row] = await db
      .update(events)
      .set({ cancelledAt: cancelledAt() })
      .where(eq(events.id, id))
      .returning();
    if (!row) return c.notFound();
    if (notify === "send" && isSmtpConfigured())
      sendChangeMails(row, { cancel: path === "cancel" ? "cancelled" : "uncancelled" });
    if (c.req.header("HX-Request")) {
      c.header("HX-Redirect", withReturnTo(`/events/${id}`, returnTo));
      return c.body(null, 204);
    }
    return c.redirect(withReturnTo(`/events/${id}`, returnTo));
  });
}

// ── Anmeldung ────────────────────────────────────────────────────────────────

const SECTION = "rsvp-section";
const RANK = { open: 0, yes: 1, no: 2 } as const;
const toStatus = (v: unknown): RsvpStatus | null => (v === "yes" || v === "no" ? v : null);

// Zu-/Absage-Button für Kopf und Tabellenzeilen: unter md Icon, ab md Text. Mit resetUrl setzt ein Klick auf den aktiven Button zurück (nur Führung).
function RsvpButton({
  status,
  mine,
  disabled,
  url,
  resetUrl,
  vals = {},
  size = "btn-sm",
}: {
  status: RsvpStatus;
  mine: RsvpStatus | null;
  disabled: boolean;
  url: string;
  resetUrl?: string;
  vals?: Record<string, string>;
  size?: "btn-sm" | "btn-xs";
}) {
  const active = mine === status;
  const label = t(
    status === "yes"
      ? active
        ? "events.rsvp.isYes"
        : "events.rsvp.yes"
      : active
        ? "events.rsvp.isNo"
        : "events.rsvp.no",
  );
  const cls = rsvpTone(status, mine, disabled);
  const post = active ? resetUrl && { url: resetUrl, vals } : { url, vals: { status, ...vals } };
  return (
    <button
      type="button"
      class={`btn ${size} join-item ${cls}`}
      aria-label={label}
      title={active && resetUrl ? t("events.rsvp.reset") : label}
      aria-pressed={active ? "true" : "false"}
      disabled={disabled}
      {...(post
        ? {
            "hx-post": post.url,
            "hx-vals": JSON.stringify(post.vals),
            "hx-target": `#${SECTION}`,
            "hx-swap": "outerHTML",
          }
        : {})}
    >
      <Icon
        name={status === "yes" ? "icon-[tabler--check]" : "icon-[tabler--x]"}
        class="h-4 w-4 shrink-0 md:hidden"
      />
      <span class="max-md:hidden">{label}</span>
    </button>
  );
}

// Kürzel aus "Nachname, Vorname"; hollow = noch nicht dabei (nur Kontur, keine Füllung).
function Avatar({ name, hollow }: { name: string; hollow?: boolean }) {
  const [last = "", first = ""] = name.split(", ");
  return (
    <span
      class={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${hollow ? "border border-base-300 text-base-content/50" : "bg-primary/10 text-primary"}`}
      aria-hidden="true"
    >
      {`${first[0] ?? ""}${last[0] ?? ""}`.toUpperCase()}
    </span>
  );
}

function RsvpRow({
  m,
  base,
  cancelled,
  sort = "name",
  dir = "asc",
  edit,
  uninvite,
  mail,
}: {
  m: { id: string; name: string; status: RsvpStatus | null };
  base: string;
  cancelled: boolean;
  sort?: string;
  dir?: string;
  edit?: boolean;
  uninvite?: boolean;
  mail?: Map<string, DeliveryState> | null;
}) {
  return (
    <tr
      data-id={m.id}
      data-name={m.name.toLowerCase()}
      tabindex={0}
      class="max-sm:flex max-sm:min-h-12 max-sm:items-center max-sm:gap-2"
    >
      {" "}
      {/* Handy: eine Zeile, Name nimmt den Rest */}
      <td class="max-sm:flex-1 max-sm:min-w-0 max-sm:border-0 max-sm:p-0">
        {edit ? (
          <span class="flex items-center gap-3">
            <span class="max-sm:hidden">
              <Avatar name={m.name} />
            </span>
            {m.name}
          </span>
        ) : (
          m.name
        )}
      </td>
      {/* Status und Buttons teilen sich eine Zelle (Grid-Stapel): im Ruhezustand Status-Icon, bei Hover/Fokus/Auswahl die Buttons. Handy: td = contents, Buttons als Leiste unten. */}
      <td class="text-right max-sm:contents" data-actions>
        <span class="inline-grid max-sm:contents">
          {m.status && (
            <span data-status class="[grid-area:1/1] justify-self-end self-center inline-flex">
              <Icon
                name={m.status === "yes" ? "icon-[tabler--check]" : "icon-[tabler--x]"}
                class={`h-5 w-5 ${m.status === "yes" ? "text-success" : "text-error"}`}
              />
            </span>
          )}
          <span
            data-buttons
            class="[grid-area:1/1] justify-self-end inline-flex items-center gap-2"
          >
            {uninvite && m.status === null && (
              <button
                type="button"
                class="btn btn-xs rsvp-no max-sm:mr-2"
                data-uninvite
                title={t("events.rsvp.uninvite")}
                aria-label={t("events.rsvp.uninvite")}
              >
                <Icon name="icon-[tabler--user-minus]" class="h-4 w-4" />
                <span class="max-md:hidden">{t("events.rsvp.uninvite")}</span>
              </button>
            )}
            <span class="join">
              {(["yes", "no"] as const).map((st) => (
                <RsvpButton
                  status={st}
                  mine={m.status}
                  disabled={cancelled}
                  url={`${base}/${m.id}`}
                  resetUrl={`${base}/${m.id}/delete`}
                  vals={{ sort, sort_dir: dir, ...(edit ? { edit: "1" } : {}) }}
                  size="btn-xs"
                />
              ))}
            </span>
          </span>
        </span>
      </td>
      {mail && (
        <td class="w-10 text-center max-sm:border-0 max-sm:p-0">
          {mail.has(m.id) && <DeliveryBadge state={mail.get(m.id)!} />}
        </td>
      )}{" "}
      {/* eigene schmale Spalte: das Icon bleibt an fester Stelle, egal wie breit die Buttons der Zeile sind */}
    </tr>
  );
}

// Abschnitt "Anmeldung" (Detailseite und HTMX-Fragment). Namen nur, wenn der Nutzer events:manage hat.
// edit: Bearbeiten-Seite des Termins; nur dort darf die Führung Mitglieder hinzufügen (Detailseite: Suche und Filter in der Liste).
async function RsvpSection({
  ev,
  user,
  tz,
  notice,
  sort = "name",
  dir = "asc",
  edit = false,
}: {
  ev: Event;
  user: AuthedUser;
  tz: string;
  notice?: string;
  sort?: "name" | "status";
  dir?: "asc" | "desc";
  edit?: boolean;
}) {
  const manager = user.permissions.has("events:manage");
  const [rows, member] = await Promise.all([loadRsvps(ev.id, ev), memberForUser(user.id)]);
  const invitedIds = manager || member ? await invitedMembers(ev) : [];
  const selfInvited = !!member && invitedIds.includes(member.id);
  const open = manager ? await loadOpenMembers(ev, rows) : [];
  const mail = manager ? await deliveryByMember(ev) : null;
  const yes = countYes(rows);
  const no = rows.filter((r) => r.active && r.status === "no").length;
  const mine = rows.find((r) => r.memberId === member?.id)?.status ?? null;
  const lock = rsvpLock(ev, manager);
  const full = isFull(ev, yes);
  const blockYes = !!lock || (full && !manager && mine !== "yes");
  const reason =
    lock === "cancelled"
      ? t("events.rsvp.lock.cancelled")
      : lock === "deadline"
        ? t("events.rsvp.lock.deadline", { date: formatDateTime(effectiveDeadline(ev), tz) })
        : full && !manager && mine !== "yes"
          ? t("events.rsvp.lock.full", { yes, max: ev.maxParticipants! })
          : null;
  const base = `/events/${ev.id}/rsvp`;
  const people: { id: string; name: string; status: RsvpStatus | null }[] = [
    ...open.map((m) => ({ ...m, status: null })),
    ...rows
      .filter((r) => r.active && r.status)
      .map((r) => ({ id: r.memberId, name: r.name, status: r.status as RsvpStatus })),
  ].sort(
    (x, y) =>
      (sort === "status" ? RANK[x.status ?? "open"] - RANK[y.status ?? "open"] : 0) *
        (dir === "asc" ? 1 : -1) ||
      x.name.localeCompare(y.name, "de") * (sort === "name" && dir === "desc" ? -1 : 1),
  );
  const th = (col: "name" | "status", label: string, cls = "") => (
    <th class={cls} aria-sort={ariaSort(col, sort, dir)}>
      <a
        href="#"
        role="button"
        class="link link-hover"
        hx-get={`${base}/section?sort=${col}&sort_dir=${sort === col && dir === "asc" ? "desc" : "asc"}${edit ? "&edit=1" : ""}`}
        hx-target={`#${SECTION}`}
        hx-swap="outerHTML"
      >
        {label} <SortIcon col={col} active={sort} dir={dir} />
      </a>
    </th>
  );
  return (
    <div id={SECTION} class="mt-8">
      <Section
        title={t("events.rsvp.title")}
        badge={manager ? people.length : undefined}
        tone={
          manager && ev.maxParticipants != null && yes > ev.maxParticipants ? "warning" : undefined
        }
        collapsible={false}
        extra={
          manager && (
            <span data-rsvp-chevron class="inline-flex transition-transform">
              <Icon name="icon-[tabler--chevron-down]" class="h-5 w-5" />
            </span>
          )
        }
        actions={
          selfInvited && (
            <span class="flex items-center gap-2">
              {!mine && (
                <span class="text-sm opacity-70 max-md:hidden">{t("events.rsvp.unanswered")}</span>
              )}
              <span class="join">
                <RsvpButton status="yes" mine={mine} disabled={blockYes} url={base} />
                <RsvpButton status="no" mine={mine} disabled={!!lock} url={base} />
              </span>
            </span>
          )
        }
      >
        <div class="space-y-4">
          {notice && (
            <div role="alert" class="alert alert-warning">
              {notice}
            </div>
          )}
          {reason && <p class="text-sm opacity-70">{reason}</p>}
          {mail && !isSmtpConfigured() && (
            <div role="alert" class="alert alert-warning">
              {t("events.notify.noSmtp")}
            </div>
          )}
          {manager && (
            <div class="space-y-4">
              <StatBar
                items={[
                  {
                    key: "open",
                    label: t("events.rsvp.groupOpen"),
                    value: open.length,
                    icon: "icon-[tabler--clock]",
                    tone: "opacity-60",
                  },
                  {
                    label: t("events.rsvp.groupYes"),
                    value: ev.maxParticipants == null ? yes : `${yes}/${ev.maxParticipants}`,
                    icon: "icon-[tabler--check]",
                    tone:
                      ev.maxParticipants != null && yes > ev.maxParticipants
                        ? "text-warning"
                        : "text-success",
                    warn:
                      ev.maxParticipants != null && yes > ev.maxParticipants
                        ? t("events.rsvp.overbooked")
                        : undefined,
                  },
                  {
                    label: t("events.rsvp.groupNo"),
                    value: no,
                    icon: "icon-[tabler--x]",
                    tone: "text-error",
                  },
                  ...(mail
                    ? deliveryItems(mail.values(), <CatchUpButton ev={ev} card />, true)
                    : []),
                ]}
              />
              <div id="rsvp-list" class="space-y-4" hidden>
                <script
                  dangerouslySetInnerHTML={{
                    __html: `(function(){
            var k = 'rsvpOpen:${ev.id}', h = document.querySelector('#${SECTION} h2'), l = document.getElementById('rsvp-list'), c = h.querySelector('[data-rsvp-chevron]');
            function apply() { var o = open(); l.hidden = !o; if (c) c.classList.toggle('rotate-180', o); h.setAttribute('aria-expanded', o); }
            function open() { try { return sessionStorage.getItem(k) === '1'; } catch (e) { return false; } }
            function toggle() { try { sessionStorage.setItem(k, open() ? '0' : '1'); } catch (e) {} apply(); }
            l.addEventListener('click', function (e) { // Tipp/Klick auf Zeile wählt sie aus: Handy = Leiste unten, größer = Aktionen inline (CSS, [data-selected])
              var r = e.target.closest('tr[data-id]'); if (!r || e.target.closest('[data-buttons]')) return;
              var was = r.hasAttribute('data-selected'); l.querySelectorAll('tr[data-selected]').forEach(function (x) { x.removeAttribute('data-selected'); }); if (!was) r.setAttribute('data-selected', '');
              window.rsvpSel = was ? null : r.dataset.id;
            });
            setTimeout(function () { var s = window.rsvpSel && l.querySelector('tr[data-id="' + window.rsvpSel + '"]'); if (s) s.setAttribute('data-selected', ''); }); // Auswahl überlebt den HTMX-Tausch des Abschnitts (Zu-/Absage)
            h.style.cursor = 'pointer'; h.tabIndex = 0; // Zustand pro Termin und Tab in sessionStorage
            h.addEventListener('click', function (e) { if (!e.target.closest('button,a,input')) toggle(); });
            h.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target === h) { e.preventDefault(); toggle(); } });
            apply();
          })();`,
                  }}
                />
                {/* Edit: Treffer ab 3 Zeichen laden als Gruppe "Nicht eingeladen" unter die Tabelle (nichts verdeckt). */}
                <input
                  type="search"
                  name="q"
                  class="input w-full"
                  data-rsvp-filter
                  autocomplete="off"
                  placeholder={t(edit ? "events.rsvp.filterAdd" : "events.rsvp.filter")}
                  aria-label={t("events.rsvp.filter")}
                  {...(edit
                    ? {
                        "hx-get": `${base}/candidates?edit=1`,
                        "hx-trigger": `input changed delay:${SEARCH_DEBOUNCE_MS}ms`,
                        "hx-target": "#rsvp-candidates",
                        "hx-swap": "innerHTML",
                        "hx-sync": "this:replace",
                      }
                    : {})}
                />
                <script
                  dangerouslySetInnerHTML={{
                    __html: `(function(){
            var i = document.querySelector('[data-rsvp-filter]');
            i.addEventListener('input', function () {
              var q = i.value.trim().toLowerCase();
              document.querySelectorAll('#${SECTION} tr[data-name]').forEach(function (r) { r.hidden = q && r.dataset.name.indexOf(q) < 0; });${
                edit
                  ? `
              if (q.length < 3) { var cl = document.getElementById('rsvp-candidates'); if (cl) cl.textContent = ''; } // zu kurz: Kandidaten sofort weg`
                  : ""
              }
            });${
              edit
                ? `
            var sec = document.getElementById('${SECTION}'), cand = function () { return document.getElementById('rsvp-candidates'); };
            function flash(r) { r.scrollIntoView({ block: 'nearest' }); r.classList.remove('row-flash'); void r.offsetWidth; r.classList.add('row-flash'); }
            var dirty = false; // vorgemerkte Einladungen sind erst mit „Speichern“ gespeichert
            window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
            var form = document.getElementById('event-form'); if (form) form.addEventListener('submit', function () { dirty = false; });
            function bump(sel, d) { var e = document.querySelector(sel); if (e) e.textContent = (parseInt(e.textContent, 10) || 0) + (d || 1); }
            function tidy() { // Zähler nachziehen; ohne Treffer auch Kopf und Hinweis entfernen
              var n = cand().querySelectorAll('[data-cand]').length, c = cand().querySelector('[data-cand-count]');
              if (c) c.textContent = n;
              if (!n && cand().querySelector('[data-cand-head]')) cand().textContent = ''; // Hinweis „kein Treffer“ bleibt stehen
            }
            sec.addEventListener('click', function (e) { // Ausladen: Chip im Formular entfernen, Zeile weg (gespeichert beim Speichern)
              var b = e.target.closest('[data-uninvite]'); if (!b) return;
              var row = b.closest('tr'), pk = document.querySelector('#event-members [data-picker]'), chip = pk && pk.querySelector('[data-chip="' + row.dataset.id + '"]');
              if (chip) { chip.remove(); pk.dispatchEvent(new CustomEvent('picker:change', { bubbles: true })); }
              row.remove(); bump('#' + sec.id + ' h2 .badge', -1); bump('[data-stat=open]', -1); dirty = true;
              var q = document.querySelector('[data-rsvp-filter]'); if (q && q.value.trim().length >= 3) htmx.trigger(q, 'input');
            });
            sec.addEventListener('htmx:afterSwap', function (e) {
              var t = e.detail.target;
              if (t.id === 'rsvp-rows') { // Mitglied per Button eingetragen: Zeile steht oben, Kandidat verschwindet
                var r = t.firstElementChild, id = r.dataset.id, same = t.querySelectorAll('tr[data-id="' + id + '"]');
                var empty = t.querySelector('[data-rsvp-empty]'); if (empty) empty.remove();
                if (same.length > 1) { r.remove(); r = same[1]; }
                var c = cand().querySelector('[data-cand="' + id + '"]');
                if (c && same.length < 2) { // neu in der Liste: Einladung im Formular vormerken (gespeichert beim Speichern), Zähler nachziehen
                  var pk = document.querySelector('#event-members [data-picker]');
                  if (pk && window.pickerAddChip && window.pickerAddChip(pk, id, c.dataset.fullName)) pk.dispatchEvent(new CustomEvent('picker:change', { bubbles: true }));
                  bump('#' + sec.id + ' h2 .badge'); bump('[data-stat=open]');
                  dirty = true;
                }
                if (c) c.remove();
                tidy(); flash(r);
              } else if (t.id === 'rsvp-candidates') { // bereits eingetragene (noch ohne Antwort) ausblenden
                cand().querySelectorAll('[data-cand]').forEach(function (c) { if (document.querySelector('#rsvp-rows tr[data-id="' + c.dataset.cand + '"]')) c.remove(); });
                tidy();
              }
            });`
                : ""
            }
          })();`,
                  }}
                />
                <div class="overflow-x-auto max-sm:overflow-x-clip">
                  <table class="table w-full max-sm:block max-sm:[&_thead]:hidden max-sm:[&_tbody]:block">
                    <thead>
                      <tr>
                        {th("name", t("events.rsvp.colMember"))}
                        {th("status", t("events.rsvp.colStatus"), "text-right")}
                        {mail && (
                          <th class="w-10 max-sm:hidden">
                            <span class="sr-only">{t("events.delivery.title")}</span>
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody id="rsvp-rows">
                      {people.length === 0 ? (
                        <tr data-rsvp-empty>
                          <td colspan={mail ? 3 : 2} class="text-center opacity-50 py-4">
                            {t("events.rsvp.empty")}
                          </td>
                        </tr>
                      ) : (
                        people.map((m) => (
                          <RsvpRow
                            m={m}
                            base={base}
                            cancelled={lock === "cancelled"}
                            sort={sort}
                            dir={dir}
                            edit={edit}
                            uninvite={edit && ev.visibility === "members"}
                            mail={mail}
                          />
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {edit && <div id="rsvp-candidates" />}
              </div>
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}

// Lädt den Termin so, wie ihn der Nutzer sehen darf; nur mit aktivierter Anmeldung.
async function rsvpEvent(c: Context<{ Variables: Variables }>) {
  const user = c.get("user")!;
  const ev = await db.query.events.findFirst({
    where: and(eq(events.id, c.req.param("id")!), visibilityCondition(user)),
  });
  return { user, ev: ev?.rsvpEnabled ? ev : undefined };
}

async function rsvpResponse(
  c: Context<{ Variables: Variables }>,
  ev: Event,
  user: AuthedUser,
  result: string,
  status?: RsvpStatus,
) {
  const tz = resolveTimezone(c);
  const b = await c.req.parseBody();
  const sort = b.sort === "status" ? "status" : "name",
    dir = b.sort_dir === "desc" ? "desc" : "asc",
    edit = b.edit === "1";
  if (result === "ok")
    return c.html(<RsvpSection ev={ev} user={user} tz={tz} sort={sort} dir={dir} edit={edit} />);
  // Die Fragmente zeigen den aktuellen Stand; nur "voll" braucht den zusätzlichen Hinweis.
  const fresh = (await db.query.events.findFirst({ where: eq(events.id, ev.id) })) ?? ev;
  const notice =
    result === "full" && status === "yes"
      ? t("events.rsvp.race.full", {
          yes: countYes(await loadRsvps(ev.id, ev)),
          max: ev.maxParticipants!,
        })
      : undefined;
  return c.html(
    <RsvpSection
      ev={fresh}
      user={user}
      tz={tz}
      notice={notice}
      sort={sort}
      dir={dir}
      edit={edit}
    />,
    HTTP_STATUS.UNPROCESSABLE_ENTITY,
  );
}

// POST /events/:id/rsvp — eigene Zu-/Absage (nur eingeladene, aktive, verknüpfte Mitglieder).
eventRoutes.post("/:id/rsvp", requireAuth(), async (c) => {
  const { user, ev } = await rsvpEvent(c);
  if (!ev) return c.notFound();
  const status = toStatus((await c.req.parseBody()).status);
  const member = await memberForUser(user.id);
  if (!status || !member || !(await invitedMembers(ev)).includes(member.id))
    return c.text("forbidden", HTTP_STATUS.FORBIDDEN);
  return rsvpResponse(
    c,
    ev,
    user,
    await setRsvp(ev.id, member.id, status, user.permissions.has("events:manage")),
    status,
  );
});

// POST /events/:id/rsvp/quick — Zu-/Absage aus der Liste, danach zurück in den Monat des Termins.
eventRoutes.post("/:id/rsvp/quick", requireAuth(), async (c) => {
  const { user, ev } = await rsvpEvent(c);
  if (!ev) return c.notFound();
  const status = toStatus((await c.req.parseBody()).status);
  const member = await memberForUser(user.id);
  if (!status || !member || !(await invitedMembers(ev)).includes(member.id))
    return c.text("forbidden", HTTP_STATUS.FORBIDDEN);
  await setRsvp(ev.id, member.id, status, user.permissions.has("events:manage")); // gesperrt/voll: Liste zeigt danach den echten Stand
  return c.redirect(
    `/events?month=${toLocalDate(ev.startsAt, resolveTimezone(c)).slice(0, 7)}`,
    303,
  );
});

// GET /events/:id/rsvp/section — Abschnitt neu sortiert (HTMX-Fragment).
eventRoutes.get("/:id/rsvp/section", manage, async (c) => {
  const { user, ev } = await rsvpEvent(c);
  if (!ev) return c.notFound();
  return c.html(
    <RsvpSection
      ev={ev}
      user={user}
      tz={resolveTimezone(c)}
      sort={c.req.query("sort") === "status" ? "status" : "name"}
      dir={c.req.query("sort_dir") === "desc" ? "desc" : "asc"}
      edit={c.req.query("edit") === "1"}
    />,
  );
});

// GET /events/:id/rsvp/candidates — Bearbeiten-Seite: aktive Mitglieder ohne Einladung und ohne Antwort als Tabellenzeilen (Gruppe "Nicht eingeladen"), ab 3 Zeichen.
const CANDIDATE_MIN = 3,
  CANDIDATE_MAX = 10;
eventRoutes.get("/:id/rsvp/candidates", manage, async (c) => {
  const { ev } = await rsvpEvent(c);
  if (!ev) return c.notFound();
  if (c.req.query("edit") !== "1") return c.text("forbidden", HTTP_STATUS.FORBIDDEN); // Hinzufügen nur auf der Bearbeiten-Seite
  const q = (c.req.query("q") ?? "").trim();
  if (q.length < CANDIDATE_MIN) return c.html("");
  // Jedes Wort muss in Vor- oder Nachname vorkommen ("max mus" findet "Muster, Max").
  const words = q.split(/\s+/).map((w) => {
    const n = `%${w}%`;
    return or(ilike(persons.firstName, n), ilike(persons.lastName, n));
  });
  const [rows, invited] = await Promise.all([
    db
      .select({ id: members.id, firstName: persons.firstName, lastName: persons.lastName })
      .from(members)
      .innerJoin(persons, eq(persons.id, members.personId))
      .where(and(...words, isNull(members.exitDate), isNull(members.deathDate), withoutRsvp(ev.id)))
      .orderBy(asc(persons.lastName), asc(persons.firstName))
      .limit(50),
    invitedMembers(ev),
  ]);
  const cands = rows.filter((r) => !invited.includes(r.id));
  if (!cands.length)
    return c.html(
      <p data-cand-note class="py-3 text-center text-sm opacity-60">
        {t("events.rsvp.search.none", { query: q })}
      </p>,
    );
  const base = `/events/${ev.id}/rsvp`;
  return c.html(
    <details open class="group mt-4">
      <summary
        data-cand-head
        class="divider cursor-pointer list-none text-sm font-semibold [&::-webkit-details-marker]:hidden"
      >
        <Icon
          name="icon-[tabler--chevron-down]"
          class="h-5 w-5 shrink-0 transition-transform group-not-open:-rotate-90"
        />
        {t("events.rsvp.search.add")} ·{" "}
        <span data-cand-count>{Math.min(cands.length, CANDIDATE_MAX)}</span>
      </summary>
      <table class="table w-full">
        <tbody>
          {cands.slice(0, CANDIDATE_MAX).map((m) => {
            const name = `${m.lastName}, ${m.firstName}`;
            return (
              <tr data-cand={m.id} data-full-name={`${m.firstName} ${m.lastName}`}>
                <td>
                  <span class="flex items-center gap-3">
                    <Avatar name={name} hollow />
                    {name}
                  </span>
                </td>
                <td class="text-right">
                  <button
                    type="button"
                    class="btn btn-xs btn-primary"
                    hx-get={`${base}/${m.id}/row?edit=1`}
                    hx-target="#rsvp-rows"
                    hx-swap="afterbegin"
                  >
                    <Icon name="icon-[tabler--plus]" class="h-4 w-4" />
                    {t("events.rsvp.search.enter")}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {cands.length > CANDIDATE_MAX && (
        <p class="text-center text-xs opacity-60">{t("events.rsvp.search.more")}</p>
      )}
    </details>,
  );
});

// GET /events/:id/rsvp/:memberId/row — Tabellenzeile für ein per Picker gewähltes Mitglied (ohne Eintrag).
eventRoutes.get("/:id/rsvp/:memberId/row", manage, async (c) => {
  const { ev } = await rsvpEvent(c);
  if (!ev) return c.notFound();
  if (c.req.query("edit") !== "1") return c.text("forbidden", HTTP_STATUS.FORBIDDEN);
  const [m] = await db
    .select({
      id: members.id,
      firstName: persons.firstName,
      lastName: persons.lastName,
      exitDate: members.exitDate,
      deathDate: members.deathDate,
    })
    .from(members)
    .innerJoin(persons, eq(persons.id, members.personId))
    .where(eq(members.id, c.req.param("memberId")!));
  if (!m || !isActiveMember(m)) return c.notFound();
  return c.html(
    <RsvpRow
      m={{ id: m.id, name: `${m.lastName}, ${m.firstName}`, status: null }}
      base={`/events/${ev.id}/rsvp`}
      cancelled={!!ev.cancelledAt}
      edit={c.req.query("edit") === "1"}
      uninvite={c.req.query("edit") === "1" && ev.visibility === "members"}
      mail={await deliveryByMember(ev)}
    />,
  );
});

// POST /events/:id/rsvp/:memberId — Stellvertretung (aktive Mitglieder, auch ohne Login oder Einladung).
eventRoutes.post("/:id/rsvp/:memberId", manage, async (c) => {
  const { user, ev } = await rsvpEvent(c);
  if (!ev) return c.notFound();
  const status = toStatus((await c.req.parseBody()).status);
  const [member] = await db
    .select({ id: members.id, exitDate: members.exitDate, deathDate: members.deathDate })
    .from(members)
    .where(eq(members.id, c.req.param("memberId")!));
  if (!status || !member || !isActiveMember(member)) return c.notFound();
  // Nicht eingeladene Mitglieder ohne Eintrag hinzufügen: nur von der Bearbeiten-Seite (edit=1).
  if (
    (await c.req.parseBody()).edit !== "1" &&
    !(await invitedMembers(ev)).includes(member.id) &&
    !(await loadRsvps(ev.id)).some((x) => x.memberId === member.id)
  )
    return c.text("forbidden", HTTP_STATUS.FORBIDDEN);
  return rsvpResponse(c, ev, user, await setRsvp(ev.id, member.id, status, true), status);
});

// POST /events/:id/rsvp/:memberId/delete — zurück auf "offen".
eventRoutes.post("/:id/rsvp/:memberId/delete", manage, async (c) => {
  const { user, ev } = await rsvpEvent(c);
  if (!ev) return c.notFound();
  return rsvpResponse(c, ev, user, await resetRsvp(ev.id, c.req.param("memberId")!));
});
