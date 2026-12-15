import { t } from "../i18n/index.js";
import { OptionCard } from "./option-card.js";
import { FiscalStartPicker, FiscalStartResult } from "./fiscal-start-picker.js";
import { formatDate } from "../lib/format.js";
import { anniversaryHint } from "../lib/cash.js";
import type { CashSettings } from "../lib/cash.js";

type Year = { label: string; startDate: string; endDate: string; basis: string };

// Nur die Felder (ohne <form>), damit auch das Eröffnungsformular sie mitschicken kann.
export function CashSettingsFields({
  settings,
  year,
  id,
  editable = true,
  next,
}: {
  settings: CashSettings;
  year?: Year;
  id: string;
  editable?: boolean;
  next?: string;
}) {
  const modes = ["calendar", "anniversary", "custom"] as const;
  return (
    <div class="group flex flex-col gap-4 max-w-3xl">
      <section class="card card-border bg-base-100 border-base-300">
        <div class="card-body gap-3">
          <h3 class="text-lg font-semibold">{t("cash.open.q.year")}</h3>
          <p class="text-sm opacity-70 -mt-2">{t("cash.open.q.yearHint")}</p>
          <div class="flex flex-col gap-2">
            {modes.map((m) => (
              <OptionCard
                name="mode"
                value={m}
                id={`${id}-mode-${m}`}
                checked={settings.mode === m}
                disabled={!editable}
                title={t(`cash.settings.mode.${m}`)}
                text={
                  m === "anniversary"
                    ? anniversaryHint(settings.mode === "anniversary" ? settings.cutoff : undefined)
                    : t(`cash.open.mode.${m}.hint`)
                }
                selected={
                  m === "custom" ? (
                    <FiscalStartResult id={id} cutoff={settings.cutoff} />
                  ) : undefined
                }
              />
            ))}
          </div>
          <div class="hidden group-has-[input[name=mode][value=custom]:checked]:block">
            <FiscalStartPicker cutoff={settings.cutoff} id={id} editable={editable} />
          </div>
        </div>
      </section>
      <section class="card card-border bg-base-100 border-base-300">
        <div class="card-body gap-3">
          <h3 class="text-lg font-semibold">{t("cash.open.q.basis")}</h3>
          <p class="text-sm opacity-70 -mt-2">{t("cash.open.q.basisHint")}</p>
          <div class="grid sm:grid-cols-2 gap-2">
            {(["paid", "booked"] as const).map((b) => (
              <OptionCard
                name="basis"
                value={b}
                checked={settings.basis === b}
                disabled={!editable}
                title={t(`cash.settings.basis.${b}`)}
                text={t(`cash.settings.basis.${b}.hint`)}
              />
            ))}
          </div>
        </div>
      </section>
      {year && (
        <p class="rounded-box bg-base-200 p-3 text-sm">
          {t("cash.settings.current", {
            label: year.label,
            from: formatDate(year.startDate),
            to: formatDate(year.endDate),
          })}
          {next && <> {t("cash.settings.applies", { label: next })}</>}
        </p>
      )}
    </div>
  );
}

// Eine Quelle (org_config), zwei Einstiege (/organisation, Dialog auf /cash); beide posten nach /cash/settings.
// `bare`: ohne eigenen Speichern-Button (die Seite legt ihn in den Seitenkopf, `FormActions` mit `form={id}`).
export function CashSettingsForm({
  id = "cash-settings",
  back,
  bare,
  ...rest
}: {
  settings: CashSettings;
  year?: Year;
  back: string;
  id?: string;
  editable?: boolean;
  next?: string;
  bare?: boolean;
}) {
  return (
    <form id={id} method="post" action="/cash/settings" class="flex flex-col gap-4">
      <input type="hidden" name="back" value={back} />
      <CashSettingsFields id={id} {...rest} />
      {rest.editable !== false && !bare && (
        <div>
          <button type="submit" class="btn btn-primary">
            {t("common.save")}
          </button>
        </div>
      )}
    </form>
  );
}
