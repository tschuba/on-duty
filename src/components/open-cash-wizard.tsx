import { t } from "../i18n/index.js";
import { env } from "../env.js";
import { Field } from "./field.js";
import { OptionCard } from "./option-card.js";
import { FiscalStartPicker, FiscalStartResult } from "./fiscal-start-picker.js";
import { anniversaryHint, todayStr } from "../lib/cash.js";
import type { CashSettings } from "../lib/cash.js";

export type OpenValues = {
  mode: string;
  cutoff: string;
  start: string;
  basis: string;
  date: string;
  amount: string;
};
export type OpenError = {
  field?: "mode" | "cutoff" | "basis" | "date" | "amount";
  message: string;
};

const STEPS = ["year", "basis", "start"] as const;
// Schritt, in dem ein Serverfehler angezeigt wird (Sprung dorthin).
const STEP_OF: Record<NonNullable<OpenError["field"]>, number> = {
  mode: 0,
  cutoff: 0,
  basis: 1,
  date: 2,
  amount: 2,
};

// Kasse eröffnen als Assistent in drei Schritten. Ohne JavaScript bleiben alle Schritte untereinander sichtbar und das
// Formular sendet wie gewohnt; `open-cash.min.js` blendet die Schritte nacheinander ein und sperrt den Button, bis der
// Anfangsbestand bewusst eingegeben ist (auch 0). Nichts ist vorbelegt, außer dem Startdatum (heute).
export function OpenCashWizard({
  settings,
  values,
  error,
}: {
  settings: CashSettings;
  values?: OpenValues;
  error?: OpenError;
}) {
  const v: OpenValues = values ?? {
    mode: "",
    cutoff: settings.cutoff,
    start: "",
    basis: "",
    date: todayStr(),
    amount: "",
  };
  const start = v.start;
  const step = error?.field ? STEP_OF[error.field] : 0;
  const msg = (f: NonNullable<OpenError["field"]>) => (error?.field === f ? error.message : "");
  const modes = ["calendar", "anniversary", "custom"] as const;
  const bases = ["paid", "booked"] as const;
  const labels = STEPS.map((s) => t(`cash.open.step.${s}`));

  return (
    <section
      class="max-w-3xl"
      data-open-wizard
      data-step={step}
      data-today={todayStr()}
      data-anniversary={env.ANNIVERSARY_CUTOFF}
      data-sum-mode={t("cash.open.summary.mode")}
      data-sum-basis={t("cash.open.summary.basis")}
      data-sum-year={t("cash.open.summary.year")}
      data-sum-none={t("cash.open.summary.none")}
      data-locked={t("cash.open.locked")}
      data-busy={t("cash.open.busy")}
      data-future={t("cash.error.future")}
      data-invalid-amount={t("cash.error.invalidOpening")}
      data-need-start={t("cash.open.needStart")}
      data-modes={modes.map((m) => t(`cash.settings.mode.${m}`)).join("|")}
      data-bases={bases.map((b) => t(`cash.settings.basis.${b}`)).join("|")}
      data-months={[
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
      ]
        .map((m) => t(`month.${m}` as never))
        .join("|")}
    >
      <h2 class="text-lg font-semibold mb-1">{t("cash.open.title")}</h2>
      <p class="opacity-70 mb-4">{t("cash.open.body")}</p>

      <ol class="steps w-full mb-4 text-sm" data-steps>
        {labels.map((l, i) => (
          <li class={`step ${i <= step ? "step-primary" : ""}`}>
            <button type="button" class="px-1" data-goto={i} disabled>
              {l}
            </button>
          </li>
        ))}
      </ol>

      {error && (
        <div role="alert" class="alert alert-error alert-soft text-sm mb-3" data-flash>
          <span>{error.message}</span>
        </div>
      )}
      <div role="alert" class="alert alert-error alert-soft text-sm mb-3 hidden" data-flash-client>
        <span data-flash-text />
      </div>

      <form
        method="post"
        action="/cash/open"
        class="card card-border bg-base-100 border-base-300"
        data-wizard-form
      >
        <input type="hidden" name="cutoff" value="" />
        <div class="card-body gap-4">
          <div data-pane="0" class="flex flex-col gap-3">
            <h3 class="text-lg font-semibold">{t("cash.open.q.year")}</h3>
            <p class="text-sm opacity-70 -mt-2">{t("cash.open.q.yearHint")}</p>
            <div class="group flex flex-col gap-2">
              {modes.map((m) => (
                <OptionCard
                  wizard
                  name="mode"
                  value={m}
                  checked={v.mode === m}
                  title={t(`cash.settings.mode.${m}`)}
                  text={m === "anniversary" ? anniversaryHint() : t(`cash.open.mode.${m}.hint`)}
                  selected={
                    m === "custom" ? (
                      <FiscalStartResult id="cash-open" cutoff="" selectedStart={start} />
                    ) : undefined
                  }
                />
              ))}
              <div class="hidden group-has-[input[name=mode][value=custom]:checked]:block mt-1">
                <FiscalStartPicker cutoff="" id="cash-open" selectedStart={start} />
              </div>
            </div>
            <p class="text-error text-sm" data-err="mode">
              {msg("mode") || msg("cutoff")}
            </p>
          </div>

          <div data-pane="1" class="flex flex-col gap-3">
            <h3 class="text-lg font-semibold">{t("cash.open.q.basis")}</h3>
            <p class="text-sm opacity-70 -mt-2">{t("cash.open.q.basisHint")}</p>
            <div class="grid sm:grid-cols-2 gap-2">
              {bases.map((b) => (
                <OptionCard
                  wizard
                  name="basis"
                  value={b}
                  checked={v.basis === b}
                  title={t(`cash.settings.basis.${b}`)}
                  text={t(`cash.settings.basis.${b}.hint`)}
                />
              ))}
            </div>
            <p class="text-error text-sm" data-err="basis">
              {msg("basis")}
            </p>
          </div>

          <div data-pane="2" class="flex flex-col gap-3">
            <h3 class="text-lg font-semibold">{t("cash.open.q.start")}</h3>
            <dl class="rounded-box bg-base-200 p-3 grid grid-cols-[auto_1fr_auto] gap-x-4 gap-y-1 text-sm items-baseline">
              <dt class="opacity-60">{t("cash.settings.mode")}</dt>
              <dd class="font-medium" data-sum="mode"></dd>
              <dd>
                <button type="button" class="link link-primary" data-goto="0">
                  {t("cash.open.change")}
                </button>
              </dd>
              <dt class="opacity-60">{t("cash.settings.basis.short")}</dt>
              <dd class="font-medium" data-sum="basis"></dd>
              <dd>
                <button type="button" class="link link-primary" data-goto="1">
                  {t("cash.open.change")}
                </button>
              </dd>
            </dl>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Field label={t("cash.open.date")} required>
                  <input
                    type="date"
                    name="date"
                    value={v.date}
                    max={todayStr()}
                    class={`input w-full ${msg("date") ? "input-error" : ""}`}
                    data-date
                  />
                </Field>
                <p class="text-error text-sm mt-1" data-err="date">
                  {msg("date")}
                </p>
              </div>
              <div>
                <label class={`input w-full ${msg("amount") ? "input-error" : ""}`} data-amount-box>
                  <span class="label">{t("cash.open.amount")}</span>
                  <input
                    type="text"
                    inputmode="decimal"
                    name="amount"
                    value={v.amount}
                    placeholder={t("cash.open.amountPlaceholder")}
                    class="text-right"
                    autocomplete="off"
                    data-amount
                  />
                  <span class="label">€</span>
                </label>
                <p class="text-xs opacity-60 mt-1">{t("cash.open.amountHint")}</p>
                <p class="text-error text-sm mt-1" data-err="amount">
                  {msg("amount")}
                </p>
              </div>
            </div>
            <div
              class="rounded-box bg-base-200 p-3 text-sm"
              data-year-preview
              aria-live="polite"
            ></div>
          </div>

          <div class="flex flex-col gap-1 pt-2">
            <div class="flex justify-between gap-2">
              <button type="button" class="btn btn-ghost" data-back>
                {t("cash.open.back")}
              </button>
              <button type="button" class="btn btn-primary" data-wz-next>
                {t("cash.open.next")}
              </button>
              <button type="submit" class="btn btn-primary" data-submit>
                {t("cash.open.submit")}
              </button>
            </div>
            <p class="text-xs opacity-70 text-right" data-lock-hint>
              {t("cash.open.locked")}
            </p>
            <p class="text-xs opacity-60 text-right">{t("cash.open.final")}</p>
          </div>
        </div>
      </form>
      <script src="/js/open-cash.min.js" defer />
    </section>
  );
}
