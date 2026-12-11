import { t } from "../i18n/index.js";
import { startFromCutoff } from "../lib/fiscal-start.js";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"] as const;
const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const pad = (n: number) => String(n).padStart(2, "0");

// Kalender ohne Jahr: wählt den Beginn des Geschäftsjahres (Formularfeld `start`, „MM-TT“). Der Server rechnet auf den
// Stichtag um (`cutoffFromStart`). Ohne JavaScript bleibt die Auswahl voll bedienbar; `fiscal-start.min.js` ergänzt
// nur die Markierung des letzten Tags und den Klartext. Der 29.02. ist bewusst nicht wählbar.
export function FiscalStartPicker({ cutoff, id, editable = true, selectedStart }: { cutoff: string; id: string; editable?: boolean; selectedStart?: string }) {
  const selected = selectedStart ?? startFromCutoff(cutoff);
  const months = MONTHS.map((m) => t(`month.${m}`));
  return (
    <fieldset class="group/fs fieldset p-0 gap-2" data-fiscal-start data-months={months.join("|")}
      data-leap-text={t("cash.settings.start.summaryLeap")} data-text={t("cash.settings.start.summary")}
      data-begin={t("cash.settings.start.begin")} data-end={t("cash.settings.start.end")} data-both={t("cash.settings.start.both")}
      data-label-prev={t("cash.settings.start.prev")} data-label-next={t("cash.settings.start.next")} data-pick-label={t("cash.settings.start.pickMonth")} data-jump={t("cash.settings.start.jump")}>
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
                      <label class="fs-day relative grid place-items-center aspect-square text-xs rounded cursor-pointer pointer-coarse:min-h-11 hover:bg-primary/15 has-checked:bg-primary has-checked:text-primary-content has-checked:font-bold has-focus-visible:outline-2 has-focus-visible:outline-primary has-disabled:cursor-default" data-m={m} data-d={d}>
                        <input type="radio" name="start" value={value} id={`${id}-start-${value}`} class="sr-only" checked={selected === value} disabled={!editable} aria-label={`${d}. ${months[mi]}`} />
                        {d}
                      </label>
                    );
                  })}
                  {Array.from({ length: ghosts }, (_, i) => (
                    <span class="grid place-items-center aspect-square text-xs rounded bg-base-200 opacity-45 pointer-coarse:min-h-11" aria-hidden="true" data-next={next}>{i + 1}</span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div class="hidden group-data-[narrow]/fs:block max-w-xs w-full mx-auto" data-sheet />
      <p class="text-sm" aria-live="polite" data-summary>{t("cash.settings.start.none")}</p>
      <p class="label text-xs opacity-70 whitespace-normal">{t("cash.settings.cutoffHint")}</p>
      <script src="/js/fiscal-start.min.js" defer />
    </fieldset>
  );
}
