import { t } from "../i18n/index.js";

// Generic chip input: every chip is its own <input type="hidden" name={name}>, so
// values may contain commas. Verhalten: src/browser/chip-input.ts, einmal je Seite gebunden, pro Instanz
// via [data-chip-input] (no fixed ids → several instances per page are fine).
let instanceCount = 0;
const CHIP_REMOVE_CLASS =
  "chip-remove inline-flex items-center justify-center rounded-full h-4 w-4 ml-0.5 bg-base-300 text-xs leading-none cursor-pointer [-webkit-tap-highlight-color:transparent] hover:bg-error hover:text-error-content";
const DOT = { income: "bg-success", expense: "bg-error" } as const;
// Kleiner farbiger Punkt für Kategorien mit fester Art; Text nur als Tooltip/Screenreader (Farbe allein trägt die Info nicht).
function DirDot({ d }: { d?: "income" | "expense" | null }) {
  if (!d) return null;
  const label = t(`cash.direction.${d}`);
  return (
    <span
      class={`dir-dot inline-block size-2 rounded-full shrink-0 ${DOT[d]}`}
      role="img"
      aria-label={label}
      title={label}
    />
  );
}
export function ChipInput({
  name,
  label,
  placeholder,
  values,
  max,
  maxFrom,
  splitOnComma = false,
  caseSensitive = true,
  hint,
  suggestionsFrom,
  presets,
  presetButtons = true,
  quickKeys,
  createDirectionFrom,
}: {
  name: string;
  label: string;
  placeholder?: string;
  values?: string[];
  max?: number;
  /** CSS selector of a number field that provides the live maximum (e.g. `[name=quantity]`). */
  maxFrom?: string;
  splitOnComma?: boolean;
  caseSensitive?: boolean;
  /** Counter text template, "{n}" and "{max}" are replaced. */
  hint?: string;
  /** CSS selector of a `<script type="application/json">` holding a string[] of suggestions (once per page). */
  suggestionsFrom?: string;
  /** Fixed tags: stored by key, shown by label/colour, offered as one-click buttons inside the box. */
  presets?: {
    key: string;
    label: string;
    badge: string;
    direction?: "income" | "expense" | null;
  }[];
  /** false: presets only map key→label, no one-click buttons. */
  presetButtons?: boolean;
  /** Nur diese Presets als Schnellauswahl-Buttons (Standard: alle). */
  quickKeys?: string[];
  /** CSS selector of a field holding "income"|"expense": unknown text then becomes a new chip `new:<direction>:<name>` (server creates the tag). */
  createDirectionFrom?: string;
}) {
  const list = values ?? [];
  const listId = `chip-list-${++instanceCount}`;
  return (
    <div
      class="group/chip flex flex-col relative"
      data-chip-input
      data-suggestions-from={suggestionsFrom ?? ""}
      data-name={name}
      data-split={splitOnComma ? "1" : ""}
      data-case={caseSensitive ? "1" : ""}
      data-max={max ?? ""}
      data-max-from={maxFrom ?? ""}
      data-hint={hint ?? ""}
      data-create-from={createDirectionFrom ?? ""}
      data-presets={presets ? JSON.stringify(presets) : ""}
      data-label={label}
      data-placeholder={placeholder ?? ""}
      data-remove-label={t("common.remove")}
      data-chip-class={CHIP_REMOVE_CLASS}
      data-dir-income={t("cash.direction.income")}
      data-dir-expense={t("cash.direction.expense")}
    >
      <span
        class={`chip-label pointer-events-none absolute z-[2] start-3 -translate-y-1/2 px-1 rounded-sm bg-base-100 text-sm leading-none transition-all${placeholder ? " top-0 scale-75 -translate-x-[12.5%]" : " top-5 opacity-60"} duration-100 group-focus-within/chip:top-0 group-focus-within/chip:scale-75 group-focus-within/chip:-translate-x-[12.5%] group-focus-within/chip:opacity-100 group-has-[[data-chip]]/chip:top-0 group-has-[[data-chip]]/chip:scale-75 group-has-[[data-chip]]/chip:-translate-x-[12.5%] group-has-[[data-chip]]/chip:opacity-100`}
      >
        {label}
      </span>
      <div class="chip-box cursor-text input w-full h-auto min-h-10 py-1.5 flex flex-wrap items-center gap-1">
        {list.map((v) => {
          const p = presets?.find((x) => x.key === v);
          const fresh = !p && v.startsWith("new:") ? v.split(":").slice(2).join(":") : undefined;
          return (
            <span
              class={`badge gap-1 pr-1 ${p ? p.badge : fresh ? "badge-outline border-dashed" : "badge-outline"}`}
              data-chip={v}
              data-label={p?.label ?? fresh}
            >
              {p ? p.label : (fresh ?? v)}
              {p && <DirDot d={p.direction} />}
              <button type="button" class={CHIP_REMOVE_CLASS} aria-label={t("common.remove")}>
                ×
              </button>
              <input type="hidden" name={name} value={v} />
            </span>
          );
        })}
        <input
          type="text"
          id={`${listId}-text`}
          class={`chip-text w-auto h-6! ms-1 grow min-w-24 outline-none bg-transparent ${placeholder ? "" : "placeholder:opacity-0 focus:placeholder:opacity-100"}`}
          placeholder={placeholder}
          {...(suggestionsFrom
            ? {
                role: "combobox",
                "aria-autocomplete": "list",
                "aria-expanded": "false",
                "aria-controls": listId,
                autocomplete: "off",
              }
            : {})}
        />
        {presets && presetButtons && (
          <div class="chip-presets basis-full flex flex-wrap items-center gap-1 border-t border-base-300 mt-1 pt-2">
            {presets
              .filter((p) => !quickKeys || quickKeys.includes(p.key))
              .map((p) => (
                <button
                  type="button"
                  class={`chip-preset badge badge-outline cursor-pointer ${p.badge}`}
                  data-preset={p.key}
                  hidden={list.includes(p.key)}
                >
                  + {p.label}
                  <DirDot d={p.direction} />
                </button>
              ))}
          </div>
        )}
      </div>
      {suggestionsFrom && (
        <ul
          id={listId}
          role="listbox"
          hidden
          class="chip-list menu menu-sm absolute left-0 right-0 top-full z-10 mt-1 max-h-48 flex-nowrap overflow-y-auto rounded-box border border-base-300 bg-base-100 shadow"
        />
      )}
      <span class="text-xs opacity-60 mt-1 chip-counter" />
      {presets?.some((p) => p.direction) && (
        <span class="text-xs opacity-60 mt-1 flex items-center gap-3" data-dir-legend>
          <span class="inline-flex items-center gap-1">
            <span class="inline-block size-2 rounded-full bg-success" aria-hidden="true" />
            {t("cash.direction.income")}
          </span>
          <span class="inline-flex items-center gap-1">
            <span class="inline-block size-2 rounded-full bg-error" aria-hidden="true" />
            {t("cash.direction.expense")}
          </span>
        </span>
      )}
      <script src="/js/chip-input.min.js" defer />
    </div>
  );
}
