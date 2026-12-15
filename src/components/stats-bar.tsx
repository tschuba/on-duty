import type { Child } from "hono/jsx";
import { Icon } from "./icon.js";
import { t } from "../i18n/index.js";

// Einklappbare Statistik: antippbare Leiste (Kurzfassung als Badges, wenn eingeklappt) + animierter Kartenbereich.
// `storageKey` hält den Zustand in localStorage ("0" = eingeklappt). Doku: docs/style-guide.md → „Statistikkarten".
const JS = `(function(){
if(!window.toggleStatsBar){
function apply(root){var show=localStorage.getItem(root.dataset.key)!=='0';
root.querySelector('[data-stats-body]').toggleAttribute('data-collapsed',!show);
root.querySelector('[data-stats-body]').toggleAttribute('inert',!show);
root.querySelector('[data-stats-toggle]').setAttribute('aria-expanded',show);
var s=root.querySelector('[data-stats-summary]');s.classList.toggle('hidden',show);s.classList.toggle('flex',!show);}
window.toggleStatsBar=function(btn){var r=btn.closest('[data-stats-bar]');localStorage.setItem(r.dataset.key,localStorage.getItem(r.dataset.key)==='0'?'1':'0');apply(r);};
window.initStatsBars=function(){document.querySelectorAll('[data-stats-bar]').forEach(apply);};}
window.initStatsBars();})();`;

// Stufe = ab welcher Container-Breite das Badge erscheint (0 immer); @6xl (4) zeigt wie die Karten alles.
const TIER = [
  "",
  "hidden @sm:inline-flex",
  "hidden @2xl:inline-flex",
  "hidden @4xl:inline-flex",
  "hidden @6xl:inline-flex",
];
export function SummaryBadge({
  tone,
  tier = 0,
  children,
}: {
  tone: string;
  tier?: 0 | 1 | 2 | 3 | 4;
  children?: Child;
}) {
  return <span class={`badge badge-sm shrink-0 ${tone} ${TIER[tier]}`}>{children}</span>;
}

export function StatsBar({
  storageKey,
  label,
  summary,
  children,
}: {
  storageKey: string;
  label?: string;
  summary?: Child;
  children?: Child;
}) {
  return (
    <div data-stats-bar data-key={storageKey} class="@container">
      <button
        type="button"
        data-stats-toggle
        class="group flex w-full items-center gap-2 px-1 py-0.5 mb-1 text-xs text-base-content/60 hover:text-base-content aria-[expanded=false]:rounded-box aria-[expanded=false]:bg-base-200 aria-[expanded=false]:hover:bg-base-300 aria-[expanded=false]:px-3 aria-[expanded=false]:py-2 aria-[expanded=false]:mb-3 aria-[expanded=false]:text-sm aria-[expanded=false]:text-base-content focus-visible:outline-2 focus-visible:outline-primary"
        aria-expanded="true"
        onclick="toggleStatsBar(this)"
      >
        <Icon
          name="icon-[tabler--chevron-right]"
          class="h-4 w-4 shrink-0 order-2 group-aria-[expanded=false]:order-none transition-transform group-aria-expanded:rotate-90"
        />
        <span class="order-1 group-aria-[expanded=false]:order-none font-semibold uppercase tracking-wide group-aria-[expanded=false]:hidden">
          {label ?? t("common.statistics")}
        </span>
        <span
          class="order-3 flex-1 border-t border-base-300 group-aria-[expanded=false]:hidden"
          aria-hidden="true"
        />
        <span
          data-stats-summary
          class="hidden min-w-0 flex-1 items-center justify-start gap-1 overflow-x-auto [scrollbar-width:none]"
        >
          {summary}
        </span>
      </button>
      <div
        data-stats-body
        class="grid grid-rows-[1fr] transition-[grid-template-rows] duration-200 motion-reduce:transition-none [&[data-collapsed]]:grid-rows-[0fr] [&[data-collapsed]>div]:invisible [&>div]:transition-[visibility] [&>div]:duration-200"
      >
        <div class="min-h-0 overflow-hidden -mx-2 px-2 -my-1 py-1">{children}</div>
      </div>
      <script dangerouslySetInnerHTML={{ __html: JS }} />
    </div>
  );
}
