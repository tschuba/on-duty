import { t } from "../i18n/index.js";
import { cutoffFromStart, startFromCutoff } from "../lib/fiscal-start.js";

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;
const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const pad = (n: number) => String(n).padStart(2, "0");

// Ergebnis (Satz, Schaltjahr-Hinweis, „Ändern“) für die Karte „Eigener Stichtag“; `fiscal-start.min.js` hält es aktuell.
export function FiscalStartResult({
  id,
  cutoff,
  selectedStart,
}: {
  id: string;
  cutoff: string;
  selectedStart?: string;
}) {
  const start = selectedStart ?? startFromCutoff(cutoff);
  const months = MONTHS.map((m) => t(`month.${m}`));
  const end = start ? cutoffFromStart(start) : null;
  let text = t("cash.settings.start.none");
  if (start && end) {
    const [sm, sd] = start.split("-").map(Number);
    const [em, ed] = end === "02-29" ? [2, 28] : end.split("-").map(Number);
    text = t("cash.settings.start.summary")
      .replace("{start}", `${sd}. ${months[sm - 1]}`)
      .replace("{end}", `${ed}. ${months[em - 1]}`);
  }
  return (
    <span class="flex flex-wrap items-start gap-x-4 gap-y-2" data-fs-for={id}>
      <span class="flex flex-col flex-1 text-sm" style="min-width:12rem">
        <span aria-live="polite" data-fs-summary>
          {text}
        </span>
        <span class={`text-xs mt-1${end === "02-29" ? "" : " hidden"}`} data-fs-hint>
          {t("cash.settings.cutoffHint")}
        </span>
      </span>
      <button
        type="button"
        class="btn btn-sm btn-ghost text-primary gap-1 hidden ml-auto"
        data-fs-expand
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          class="size-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
        {t("cash.settings.start.change")}
      </button>
    </span>
  );
}

// Kalender ohne Jahr: wählt den Beginn des Geschäftsjahres (Formularfeld `start`, „MM-TT“). Der Server rechnet auf den
// Stichtag um (`cutoffFromStart`). Ohne JavaScript bleibt die Auswahl voll bedienbar; `fiscal-start.min.js` ergänzt
// nur die Markierung des letzten Tags und den Klartext. Der 29.02. ist bewusst nicht wählbar.
export function FiscalStartPicker({
  cutoff,
  id,
  editable = true,
  selectedStart,
}: {
  cutoff: string;
  id: string;
  editable?: boolean;
  selectedStart?: string;
}) {
  const selected = selectedStart ?? startFromCutoff(cutoff);
  const months = MONTHS.map((m) => t(`month.${m}`));
  return (
    <fieldset
      class="group/fs fieldset p-0 gap-2 data-[collapsed]:hidden"
      data-fiscal-start
      data-fs-id={id}
      data-months={months.join("|")}
      data-text={t("cash.settings.start.summary")}
      data-begin={t("cash.settings.start.begin")}
      data-end={t("cash.settings.start.end")}
      data-label-prev={t("cash.settings.start.prev")}
      data-label-next={t("cash.settings.start.next")}
      data-pick-label={t("cash.settings.start.pickMonth")}
      data-jump={t("cash.settings.start.jump")}
    >
      <legend class="fieldset-legend">{t("cash.settings.cutoff")}</legend>
      <div class="@container">
        <div class="grid grid-cols-1 @xs:grid-cols-2 @lg:grid-cols-3 gap-x-5 gap-y-4 max-w-3xl group-data-[narrow]/fs:hidden">
          {DIM.map((days, mi) => {
            const m = mi + 1;
            const next = m === 12 ? 1 : m + 1;
            const ghosts = (7 - (days % 7)) % 7;
            return (
              <div>
                <div class="text-sm font-medium mb-1 flex justify-between gap-2" data-month={m}>
                  <span>{months[mi]}</span>
                  <span class="text-primary font-normal text-xs" data-tag />
                </div>
                <div class="grid grid-cols-7 gap-0.5">
                  {Array.from({ length: days }, (_, i) => {
                    const d = i + 1;
                    const value = `${pad(m)}-${pad(d)}`;
                    return (
                      <label
                        class="fs-day relative grid place-items-center aspect-square text-xs rounded cursor-pointer pointer-coarse:min-h-11 hover:bg-primary/15 has-checked:bg-primary has-checked:text-primary-content has-checked:font-bold has-focus-visible:outline-2 has-focus-visible:outline-primary has-disabled:cursor-default"
                        data-m={m}
                        data-d={d}
                      >
                        <input
                          type="radio"
                          name="start"
                          value={value}
                          id={`${id}-start-${value}`}
                          class="sr-only"
                          checked={selected === value}
                          disabled={!editable}
                          aria-label={`${d}. ${months[mi]}`}
                        />
                        {d}
                      </label>
                    );
                  })}
                  {Array.from({ length: ghosts }, (_, i) => (
                    <span
                      class="grid place-items-center aspect-square text-xs rounded bg-base-200 opacity-45 pointer-coarse:min-h-11"
                      aria-hidden="true"
                      data-next={next}
                    >
                      {i + 1}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div class="hidden group-data-[narrow]/fs:block max-w-xs w-full mx-auto" data-sheet />
      <script src="/js/fiscal-start.min.js" defer />
    </fieldset>
  );
}
