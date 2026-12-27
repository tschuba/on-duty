// Terminliste (src/routes/events.tsx): Kalender neben der Liste, Monatsfenster mit Nachladen, Scroll-Sync.
// ES-Modul: `vanilla-calendar-pro` wird beim Bauen auf /js/vanilla-calendar.min.js umgebogen (nicht mitgebündelt).
// Daten kommen aus `<script type="application/json" id="ev-data">`.
import { Calendar, type DateAny, months as monthsExt } from "vanilla-calendar-pro";

type Month = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

type Cfg = {
  days: string[];
  months: string[];
  focus: string;
  base: string;
  tags: string[];
  dayColors: Record<string, { c: string; l: string }>;
};
const cfg = JSON.parse(
  (document.getElementById("ev-data") as HTMLElement).textContent ?? "{}",
) as Cfg;
const { days, months } = cfg;
const wrap = document.getElementById("ev-wrap") as HTMLElement;
const tbody = document.getElementById("ev-rows") as HTMLElement;
const ITEM = "[data-month]";
const sw = document.getElementById("ev-switch") as HTMLButtonElement;
const rows = (sel: string) => [...tbody.querySelectorAll<HTMLElement>(sel)];
const isDesktop = () => matchMedia("(min-width: 1024px)").matches;
const isWide = () => matchMedia("(min-width: 1280px)").matches; // ab xl steht der Kalender neben der Liste
const pad = (n: number) => String(n).padStart(2, "0");

wrap.dataset.dc = localStorage.getItem("ev-cal") === "0" ? "0" : "1";
// Das Icon zeigt den Zustand nach dem Klick. Gleicher Button auf allen Breiten: Desktop = Kalender neben der Liste an/aus; mobil = Kalender- statt Listenansicht.
function syncSwitch() {
  const on = isDesktop() ? wrap.dataset.dc === "1" : wrap.dataset.m === "cal";
  sw.setAttribute("aria-pressed", String(on));
  sw.classList.toggle("btn-outline", !on);
  sw.classList.toggle("btn-soft", on);
  sw.blur();
  (sw.querySelector("[data-ev-icon]") as HTMLElement).className =
    `${on ? "icon-[tabler--calendar-off]" : "icon-[tabler--calendar]"} h-5 w-5`;
}
sw.onclick = () => {
  if (isDesktop()) {
    wrap.dataset.dc = wrap.dataset.dc === "1" ? "0" : "1";
    localStorage.setItem("ev-cal", wrap.dataset.dc);
    syncOff();
  } else wrap.dataset.m = wrap.dataset.m === "cal" ? "list" : "cal";
  syncSwitch();
};
addEventListener("resize", syncSwitch);

const idxOf = (m: string) => {
  const i = months.findIndex((x) => x >= m);
  return i < 0 ? months.length - 1 : i;
};
// Die Liste scrollt unter dem klebenden Kalender: dessen Höhe wird zum oberen Versatz für Ankerzeile und Scroll-Ziel.
const calEl = (document.getElementById("ev-calendar") as HTMLElement).parentElement as HTMLElement;
let off = 80;
// Liste nicht unter den klebenden Kopf scrollen
const hdrBottom = () => {
  const h = document.querySelector(".page-header");
  return h ? h.getBoundingClientRect().bottom + 8 : 80;
};
const syncOff = () => {
  const top = isDesktop() ? Number.parseFloat(getComputedStyle(calEl).top) || 80 : hdrBottom();
  off = top + (isDesktop() && !isWide() && wrap.dataset.dc === "1" ? calEl.offsetHeight : 0);
  wrap.style.setProperty("--ev-off", `${off}px`);
};
new ResizeObserver(syncOff).observe(calEl);
addEventListener("resize", syncOff);
syncSwitch();
const topRow = () => rows(ITEM).find((tr) => tr.getBoundingClientRect().bottom > off + 10) || null;

// Fenster = Monate i-1..i+2 (ein Monat Vorlauf, damit das Seitenende nie erst nach dem Kürzen nachwächst und springt); ältere/entfernte Monate fliegen raus, Scrollposition wird am obersten Eintrag festgehalten.
async function ensureWindow(i: number, extra = 0): Promise<void> {
  const want = months.slice(Math.max(0, i - 1), i + 3 + extra);
  const have = new Set(rows(ITEM).map((tr) => tr.dataset.month));
  const need = want.filter((m) => !have.has(m));
  const drop = [...have].filter((m) => !want.includes(m as string));
  if (!need.length && !drop.length) return fill(i, extra);
  const qs = cfg.tags.map((t) => `&tag=${encodeURIComponent(t)}`).join("");
  const parts = await Promise.all(
    need.map(async (m) => {
      const res = await fetch(`${cfg.base}?rows=${m}${qs}`);
      return [m, res.ok ? await res.text() : ""] as const;
    }),
  );
  const anchor = topRow();
  const before = anchor ? anchor.getBoundingClientRect().top : 0;
  for (const tr of rows(ITEM)) if (drop.includes(tr.dataset.month)) tr.remove();
  for (const [m, html] of parts) {
    const tpl = document.createElement("template");
    tpl.innerHTML = html;
    tbody.insertBefore(tpl.content, rows(ITEM).find((tr) => (tr.dataset.month ?? "") > m) || null);
  }
  if (anchor?.isConnected) scrollBy(0, anchor.getBoundingClientRect().top - before);
  (window as unknown as { localTimes?: (el: HTMLElement) => void }).localTimes?.(tbody);
  return fill(i, extra);
}
// Passt die Liste in den Viewport, löst Scrollen nie das Nachladen aus: Fenster so lange vergrößern, bis die Seite scrollbar ist.
const fill = (i: number, extra: number): Promise<void> | undefined =>
  document.documentElement.scrollHeight - innerHeight < off + 50 && i + 3 + extra < months.length
    ? ensureWindow(i, extra + 1)
    : undefined;
let chain: Promise<void | undefined> = Promise.resolve();
const ensure = (i: number, extra = 0) => {
  chain = chain.then(() => ensureWindow(i, extra));
  return chain;
};

let lock = 0;
let markedDate = "";
let shownYm = cfg.focus;
let curMonth = "";
function setUrl() {
  const u = new URL(location.href);
  u.searchParams.set("month", curMonth);
  history.replaceState(null, "", u);
}
function mark(d: string) {
  markedDate = d;
  shownYm = d.slice(0, 7);
  calendar.set({
    selectedDates: [d],
    selectedMonth: (Number(d.slice(5, 7)) - 1) as Month,
    selectedYear: Number(d.slice(0, 4)),
  });
}
function flash(d: string) {
  for (const tr of rows(`[data-date="${d}"]`)) {
    tr.style.transition = "background-color .4s, box-shadow .4s";
    tr.style.backgroundColor = "color-mix(in oklab, var(--color-primary) 10%, transparent)";
    tr.style.boxShadow = "0 0 0 .5rem color-mix(in oklab, var(--color-primary) 10%, transparent)";
    setTimeout(() => {
      tr.style.backgroundColor = "";
      tr.style.boxShadow = "";
    }, 1500);
  }
}
// target: "YYYY-MM-DD" (erster Eintrag des Tages) oder "YYYY-MM" (erster Eintrag ab diesem Monat)
async function jump(target: string, initial?: boolean) {
  lock = Number.POSITIVE_INFINITY;
  await ensure(idxOf(target.slice(0, 7)));
  const tr =
    target.length > 7
      ? rows(`[data-date="${target}"]`)[0]
      : rows(ITEM).find((r) => (r.dataset.month ?? "") >= target);
  if (tr) {
    tr.scrollIntoView();
    curMonth = tr.dataset.month ?? "";
    if (!initial) setUrl(); // beim ersten Laden die URL nicht umschreiben
    if (target.length > 7) flash(target);
  }
  lock = Date.now() + 250;
}

function syncFromCalendar(self: { selectedYear: number; selectedMonth: number }) {
  const ym = `${self.selectedYear}-${pad(self.selectedMonth + 1)}`;
  if (ym === shownYm) return;
  shownYm = ym;
  if (isDesktop()) jump(ym);
}
const calendar = new Calendar(document.getElementById("ev-calendar") as HTMLElement, {
  locale: "de-DE",
  firstWeekday: 1,
  extensions: [monthsExt],
  type: "multiple",
  displayMonthsCount: 3, // Spalten umbrechen bei schmalem Viewport (Mobil: untereinander)
  dateMin: days[0] as DateAny,
  dateMax: days[days.length - 1] as DateAny,
  disableAllDates: true,
  enableDates: days,
  enableDateToggle: false,
  selectedMonth: (Number(cfg.focus.slice(5)) - 1) as Month,
  selectedYear: Number(cfg.focus.slice(0, 4)),
  onClickDate(self) {
    const d = self.context.selectedDates[0];
    if (!d) return;
    markedDate = d;
    shownYm = d.slice(0, 7);
    wrap.dataset.m = "list"; // mobil: zur Liste wechseln
    syncSwitch();
    jump(d);
  },
  onCreateDateEls(_self, el) {
    const dc = cfg.dayColors[el.dataset.vcDate ?? ""];
    if (!dc) return;
    (el.firstElementChild as HTMLElement).style.setProperty("--ev-dot", `var(--color-${dc.c})`);
    el.title = dc.l;
  },
  onClickArrow: syncFromCalendar,
  onClickMonth: syncFromCalendar,
  onClickYear: syncFromCalendar,
});
calendar.init();

let ticking = false;
addEventListener(
  "scroll",
  () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (Date.now() < lock) return;
      const tr = topRow();
      if (!tr) return;
      if (tr.dataset.date !== markedDate) mark(tr.dataset.date ?? "");
      if (tr.dataset.month !== curMonth) {
        curMonth = tr.dataset.month ?? "";
        setUrl();
        ensure(idxOf(curMonth));
      }
    });
  },
  { passive: true },
);

curMonth = cfg.focus;
jump(cfg.focus, true);
