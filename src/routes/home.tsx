import { Hono } from "hono";
import { deleteCookie, getCookie } from "hono/cookie";
import { requireAuth, type Variables } from "../middleware/auth.js";
import { Layout } from "../components/layout.js";
import { Icon } from "../components/icon.js";
import { MemberLink } from "../components/member-mark.js";
import { RsvpInline } from "../components/rsvp-inline.js";
import { PageHeader } from "../components/page-header.js";
import { StatCard, StatGrid } from "../components/stat-card.js";
import { StatsBar, SummaryBadge } from "../components/stats-bar.js";
import { createLinks } from "../components/nav-menu.js";
import { t } from "../i18n/index.js";
import { formatDate } from "../lib/format.js";
import {
  formatDayLong,
  formatTime,
  now,
  resolveTimezone,
  todayInAppZone,
} from "../lib/datetime.js";
import { logger } from "../lib/logger.js";
import { safeReturnTo } from "../lib/return-to.js";
import {
  MIN_STATS,
  buildTaskLayout,
  hasLinkedPerson,
  loadOwnTasks,
  loadStats,
  loadSystemNotes,
  loadTaskTiles,
  loadUpcomingAnniversaries,
  loadUpcomingEvents,
  type AnniversaryType,
  type SoonAnniversary,
  type SoonEvent,
  type Stat,
  type TaskItem,
  type TaskLayout,
  type TaskTile,
  type Tone,
} from "../lib/home.js";

// Startseite: Schnellaktionen und Aufgaben kommen mit der Seite, „Demnächst“ und „Übersicht“ laden einzeln per HTMX nach,
// damit ein langsamer oder fehlerhafter Block die übrigen nicht aufhält. Doku: docs/style-guide.md → „Startseite“.
export const homeRoutes = new Hono<{ Variables: Variables }>();

// Farbe nur über den linken Statusrand (siehe style-guide „Linker Statusrand“); Zahlen bleiben neutral.
const EDGE: Record<Tone, string> = {
  err: "border-l-error",
  warn: "border-l-warning",
  info: "border-l-primary",
};

const SOURCE_PERMISSIONS = [
  "applications:read",
  "donations:issue-receipts",
  "cash:manage",
  "inventory:inspect",
  "lending:manage",
  "system:admin",
  "org:write",
] as const;

// Farbe nie allein: der Zustand steht zusätzlich als Text für Screenreader.
const TONE_TEXT = (tone: Tone) => <span class="sr-only">{t(`home.tone.${tone}` as never)}</span>;

function TaskRow({ item }: { item: TaskItem }) {
  // Link und Buttons nebeneinander: Buttons in einem <a> wären ungültig und würden den Zeilenlink auslösen.
  if (item.rsvpEventId && item.href)
    return (
      <div
        class={`rounded-box bg-base-200 border-l-4 ${EDGE[item.tone]} px-3 py-2 flex items-center gap-x-3 gap-y-1 flex-wrap`}
      >
        <a
          href={item.href}
          class="min-w-0 flex-1 basis-48 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
        >
          <div class="font-semibold break-words">
            {TONE_TEXT(item.tone)}
            {item.title}
          </div>
          {item.detail && <div class="text-sm opacity-70">{item.detail}</div>}
        </a>
        <RsvpInline eventId={item.rsvpEventId} />
      </div>
    );
  const body = (
    <>
      <div class="min-w-0 flex-1">
        <div class="font-semibold break-words">
          {TONE_TEXT(item.tone)}
          {item.title}
        </div>
        {item.detail && <div class="text-sm opacity-70">{item.detail}</div>}
      </div>
      {item.href && (
        <Icon name="icon-[tabler--chevron-right]" class="h-4 w-4 shrink-0 opacity-50" />
      )}
    </>
  );
  const cls = `rounded-box bg-base-200 border-l-4 ${EDGE[item.tone]} px-3 py-2 pointer-coarse:min-h-11 flex items-center gap-3`;
  return item.href ? (
    <a
      href={item.href}
      class={`${cls} hover:bg-base-300 focus-visible:outline-2 focus-visible:outline-primary`}
    >
      {body}
    </a>
  ) : (
    <div class={cls}>{body}</div>
  );
}

// Wenige Einträge nutzen die Breite: 1 Zeile einspaltig, 2 Zeilen zweispaltig.
const ROW_COLS = ["", "", "sm:grid-cols-2", "sm:grid-cols-2 lg:grid-cols-3"] as const;
const RowGrid = ({ items }: { items: TaskItem[] }) => (
  <div class={`grid gap-2 ${ROW_COLS[Math.min(items.length, 3)]}`}>
    {items.map((i) => (
      <TaskRow item={i} />
    ))}
  </div>
);

const TileGrid = ({ tiles }: { tiles: TaskTile[] }) => (
  <StatGrid id="home-task-tiles" cols={tiles.length}>
    {tiles.map((x) => (
      <StatCard
        label={x.label}
        value={x.value}
        href={x.href}
        link="view"
        accent={`content-start border-l-4 ${EDGE[x.tone]}`}
      >
        <div class="stat-desc text-sm whitespace-normal">
          {TONE_TEXT(x.tone)}
          {x.detail}
        </div>
      </StatCard>
    ))}
  </StatGrid>
);

const GroupTitle = ({ children }: { children?: unknown }) => (
  <h3 class="text-xs font-semibold uppercase tracking-wide opacity-80 mb-2">{children as never}</h3>
);

export function TasksSection({ layout }: { layout: TaskLayout }) {
  if (layout.mode === "none") return null;
  return (
    <section class="mb-6">
      <h2 class="text-lg font-semibold mb-2">{t("home.tasks")}</h2>
      {layout.mode === "empty" && (
        <p class="rounded-box bg-base-200 text-center py-6">
          <Icon
            name="icon-[tabler--circle-check]"
            class="h-6 w-6 text-success align-text-bottom mr-1"
          />
          <span class="font-semibold">{t("home.tasks.done")}</span>
          <span class="block text-sm opacity-80">{t("home.tasks.doneHint")}</span>
        </p>
      )}
      {layout.mode === "error" && <LoadError area={t("home.tasks")} />}
      {(layout.mode === "flat" || layout.mode === "grouped") && layout.partial && (
        <div role="alert" class="alert alert-soft alert-warning mb-3 text-sm">
          {t("home.partial")}{" "}
          <a class="link" href="/">
            {t("home.reload")}
          </a>
        </div>
      )}
      {layout.mode === "flat" && <RowGrid items={layout.rows} />}
      {layout.mode === "grouped" && (
        <div class="space-y-4">
          {layout.own.length > 0 && (
            <div>
              <GroupTitle>{t("home.tasks.own")}</GroupTitle>
              <RowGrid items={layout.own} />
              {layout.ownExtra > 0 && (
                <p class="text-sm opacity-70 mt-2">
                  {t(layout.ownExtra === 1 ? "home.tasks.ownMore.one" : "home.tasks.ownMore", {
                    count: layout.ownExtra,
                  })}
                </p>
              )}
            </div>
          )}
          {(layout.tiles.length > 0 || layout.notes.length > 0) && (
            <div>
              <GroupTitle>{t("home.tasks.club")}</GroupTitle>
              {layout.tiles.length > 0 && <TileGrid tiles={layout.tiles} />}
              {layout.notes.length > 0 && <RowGrid items={layout.notes} />}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

// „Alle …“-Link unter einer Liste: als Link erkennbar, auf Touch groß genug.
const MORE_LINK =
  "link link-primary no-underline hover:underline text-sm px-4 mt-2 inline-flex items-center gap-1 pointer-coarse:min-h-11";

// Art des Jubiläums als Icon; der Text steht als Label für Screenreader und Tooltip.
function AnniversaryIcon({ type, label }: { type: AnniversaryType; label: string }) {
  const cls = "h-5 w-5 shrink-0 mt-0.5 opacity-80";
  return (
    <span class="shrink-0" title={label} role="img" aria-label={label}>
      {type === "both" ? (
        <Icon name="icon-[tabler--award]" class={cls} />
      ) : type === "membership" ? (
        <Icon name="icon-[tabler--users]" class={cls} />
      ) : (
        <Icon name="icon-[tabler--shield]" class={cls} />
      )}
    </span>
  );
}

const RSVP_DOT = { yes: "status-success", no: "status-error", open: "status-warning" } as const;

function EventRow({ ev, tz }: { ev: SoonEvent; tz: string }) {
  const day = todayInAppZone(ev.startsAt);
  // Liegt der Termin nicht im laufenden Jahr, steht das Datum mit Jahr in der Detailzeile (der Datumsblock hat dafür keinen Platz).
  const otherYear = day.slice(0, 4) !== todayInAppZone().slice(0, 4);
  const noon = new Date(`${day}T12:00:00Z`);
  const fmt = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("de-DE", { timeZone: "UTC", ...o }).format(noon);
  // Datumsblock wie in der Terminliste: öffentlich gefüllt (mit Globus-Plakette), intern umrandet.
  const block = ev.isPublic
    ? "bg-primary text-primary-content"
    : "border-2 border-primary text-primary";
  return (
    <a
      href={`/events/${ev.id}`}
      class="flex gap-3 py-2 px-4 hover:bg-base-300 focus-visible:outline-2 focus-visible:outline-primary"
    >
      <div
        class={`relative rounded-box shrink-0 w-14 h-16 self-start flex flex-col items-center justify-center leading-tight ${block}`}
      >
        <span class="sr-only">{t(ev.isPublic ? "home.event.public" : "home.event.internal")}</span>
        <span class="text-xs">{fmt({ weekday: "short" })}</span>
        <span class="text-xl font-bold">{Number(day.slice(8, 10))}</span>
        <span class="text-xs uppercase">{fmt({ month: "short" })}</span>
        {ev.isPublic && (
          <span
            class="absolute -top-2 -right-2 size-6 rounded-full bg-gold text-black border-2 border-base-100 flex items-center justify-center"
            aria-hidden="true"
          >
            <Icon name="icon-[tabler--world]" class="h-3.5 w-3.5" />
          </span>
        )}
      </div>
      <div class="min-w-0 flex-1 space-y-0.5">
        <div class="font-medium break-words">{ev.title}</div>
        <div class="text-sm opacity-70">
          {[
            otherYear ? formatDate(day) : null,
            ev.allDay ? null : formatTime(ev.startsAt, tz),
            ev.location,
          ]
            .filter(Boolean)
            .join(" · ")}
        </div>
        {ev.rsvp && (
          <div class="inline-flex items-center gap-1.5 text-sm">
            <span class={`status ${RSVP_DOT[ev.rsvp]}`} aria-hidden="true" />
            {t(`home.soon.rsvp.${ev.rsvp}` as never)}
          </div>
        )}
      </div>
    </a>
  );
}

export function SoonSection({
  events,
  anniversaries,
  tz,
}: {
  events: SoonEvent[];
  anniversaries: SoonAnniversary[];
  tz: string;
}) {
  const wide = anniversaries.length > 0;
  return (
    <section class="mb-6">
      <h2 class="text-lg font-semibold mb-2">{t("home.soon")}</h2>
      <div class="grid gap-4 lg:grid-cols-3">
        <div class={`rounded-box bg-base-200 py-3 ${wide ? "lg:col-span-2" : "lg:col-span-3"}`}>
          <h3 class="text-xs font-semibold uppercase tracking-wide opacity-70 px-4 mb-1">
            {t("home.soon.events")}
          </h3>
          {events.length === 0 ? (
            <p class="px-4 text-sm opacity-70">{t("home.soon.noEvents")}</p>
          ) : (
            <div class="divide-y divide-base-300/60">
              {events.map((ev) => (
                <EventRow ev={ev} tz={tz} />
              ))}
            </div>
          )}
          <a href="/events" class={MORE_LINK}>
            {t("home.soon.eventsAll")}
            <Icon name="icon-[tabler--arrow-right]" class="h-4 w-4" />
          </a>
        </div>
        {wide && (
          <div class="rounded-box bg-base-200 py-3">
            <h3 class="text-xs font-semibold uppercase tracking-wide opacity-70 px-4 mb-1">
              {t("home.soon.anniversaries")}
            </h3>
            <ul class="divide-y divide-base-300/60">
              {anniversaries.map((a) => (
                <li class="flex gap-3 px-4 py-2">
                  <AnniversaryIcon type={a.type} label={a.kind} />
                  <div class="min-w-0">
                    <div class="font-medium break-words">
                      <MemberLink memberId={a.memberId} canLink>
                        {a.name}
                      </MemberLink>
                    </div>
                    <div class="text-sm opacity-70">
                      {t("home.soon.years", {
                        kind: a.kind,
                        years: a.years,
                        date: formatDate(a.date).slice(0, 6),
                      })}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <a href="/anniversaries" class={MORE_LINK}>
              {t("home.soon.anniversariesAll")}
              <Icon name="icon-[tabler--arrow-right]" class="h-4 w-4" />
            </a>
          </div>
        )}
      </div>
    </section>
  );
}

export function StatsSection({ stats }: { stats: Stat[] }) {
  if (stats.length < MIN_STATS) return null;
  return (
    <section class="mb-6" aria-label={t("home.stats")}>
      <h2 class="sr-only">{t("home.stats")}</h2>
      <StatsBar
        storageKey="home_statsVisible"
        label={t("home.stats")}
        summary={
          <>
            {stats.slice(0, 3).map((s, i) => (
              <SummaryBadge tone="badge-soft" tier={i === 0 ? 0 : 1}>
                {s.value} {s.label}
              </SummaryBadge>
            ))}
          </>
        }
      >
        <StatGrid id="home-stats" cols={stats.length}>
          {stats.map((s) => (
            <StatCard label={s.label} value={s.value} href={s.href} link="view">
              <div class="stat-desc text-sm whitespace-normal">{s.detail}</div>
            </StatCard>
          ))}
        </StatGrid>
      </StatsBar>
    </section>
  );
}

// Platzhalter, den HTMX nach dem Laden durch den Block ersetzt.
// `data-busy-bar`: nur der Balken, kein Sperren der Seite (sonst hält ein langsamer Block die Bedienung auf).
// Bei Fehlern oder Offline bleibt der Platzhalter nicht stehen, sondern zeigt die Fehlermeldung mit Neu-laden-Link.
const Lazy = ({ src, minH }: { src: string; minH: string }) => (
  <div
    hx-get={src}
    hx-trigger="load"
    hx-swap="outerHTML"
    data-busy-bar
    role="status"
    aria-busy="true"
    class={`skeleton ${minH} rounded-box mb-6`}
    hx-on--response-error="this.outerHTML = this.dataset.error"
    hx-on--send-error="this.outerHTML = this.dataset.error"
    data-error={`<div role="alert" class="alert alert-soft alert-warning mb-6 text-sm">${t("home.loadError")} <a class="link" href="/">${t("home.reload")}</a></div>`}
  >
    <span class="sr-only">{t("home.loading")}</span>
    <noscript>{t("home.loadError")}</noscript>
  </div>
);

// Mit Bereichsname und Neu-laden-Link; ohne Name der allgemeine Text.
const LoadError = ({ area }: { area?: string }) => (
  <div role="alert" class="alert alert-soft alert-warning mb-6 text-sm">
    {area ? t("home.loadError.area", { area }) : t("home.loadError")}{" "}
    <a class="link" href="/">
      {t("home.reload")}
    </a>
  </div>
);

// Ein Ladefehler liefert `null` (nicht „leer“): sonst erschiene bei einem Fehler „Alles erledigt“.
const safe = async <T,>(what: string, load: () => Promise<T>): Promise<T | null> => {
  try {
    return await load();
  } catch (err) {
    logger.error({ err }, `home: ${what} failed`);
    return null;
  }
};

homeRoutes.get("/", requireAuth(), async (c) => {
  const user = c.get("user");
  // Rechteabhängige Werte (Kassenstand, Spenden) gehören nicht in gemeinsame Caches.
  c.header("Cache-Control", "private, no-store");
  // Rücksprung nach dem Login (OIDC-Redirect) hat Vorrang vor der Startseite.
  const returnTo = safeReturnTo(getCookie(c, "returnTo"));
  if (returnTo && returnTo !== "/") {
    deleteCookie(c, "returnTo", { path: "/" });
    return c.redirect(returnTo);
  }

  const tz = resolveTimezone(c);
  const [ownR, tilesR, notesR, linked] = await Promise.all([
    safe("own tasks", () => loadOwnTasks(user)),
    safe("task tiles", () => loadTaskTiles(user)),
    safe("system notes", () => loadSystemNotes(user)),
    safe("linked person", () => hasLinkedPerson(user)),
  ]);
  const own = ownR ?? [];
  const tiles = tilesR ?? [];
  const notes = notesR ?? [];
  const failed = ownR === null || tilesR === null || notesR === null;
  const hasSource =
    SOURCE_PERMISSIONS.some((p) => user.permissions.has(p)) ||
    own.length > 0 ||
    linked === true ||
    failed;
  const layout = buildTaskLayout({ hasSource, own, tiles, notes, failed });
  const quick = createLinks(user);
  const firstName = user.name.trim().split(/\s+/)[0] ?? user.name;

  return c.html(
    <Layout title={t("common.nav.home")} user={user}>
      <PageHeader
        title={t("home.greeting", { name: firstName })}
        subtitle={formatDayLong(now(), tz)}
      />
      {user.permissions.size === 0 && (
        <div role="status" class="alert alert-soft alert-info mb-6 text-sm">
          {t("home.noAccess")}
        </div>
      )}
      {quick.length > 0 && (
        <nav
          aria-label={t("home.quick")}
          class="flex gap-2 overflow-x-auto mb-6 pb-1 [scrollbar-width:none]"
        >
          {quick.map((l) => (
            <a href={l.href} class="btn btn-sm btn-soft shrink-0">
              <Icon name={l.icon} class="h-4 w-4" />
              {l.label}
            </a>
          ))}
        </nav>
      )}
      <TasksSection layout={layout} />
      <Lazy src="/home/soon" minH="min-h-64" />
      {[
        "members:read",
        "donations:read",
        "cash:read",
        "cash:manage",
        "inventory:read",
        "lending:read",
        "lending:manage",
        "training:read",
      ].some((p) => user.permissions.has(p as never)) && <Lazy src="/home/stats" minH="min-h-32" />}
    </Layout>,
  );
});

homeRoutes.get("/home/soon", requireAuth(), async (c) => {
  const user = c.get("user");
  c.header("Cache-Control", "private, no-store");
  try {
    const [events, anniversaries] = await Promise.all([
      loadUpcomingEvents(user),
      loadUpcomingAnniversaries(user).catch((err) => {
        logger.error({ err }, "home: anniversaries failed");
        return [] as SoonAnniversary[];
      }),
    ]);
    return c.html(
      <SoonSection events={events} anniversaries={anniversaries} tz={resolveTimezone(c)} />,
    );
  } catch (err) {
    logger.error({ err }, "home: soon failed");
    return c.html(<LoadError area={t("home.soon")} />);
  }
});

homeRoutes.get("/home/stats", requireAuth(), async (c) => {
  c.header("Cache-Control", "private, no-store");
  try {
    return c.html(<StatsSection stats={await loadStats(c.get("user"))} />);
  } catch (err) {
    logger.error({ err }, "home: stats failed");
    return c.html(<LoadError area={t("home.stats")} />);
  }
});
