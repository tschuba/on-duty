import { Icon } from "./icon.js";
import type { IconName } from "./icon.js";
export type FilterOption = {
  value: string;
  label: string;
  dim?: boolean;
  hint?: string;
  group?: string;
  icon?: IconName;
  unused?: boolean;
  tone?: string;
  color?: string;
};

// Semantikneutral: rendert nur Auswahl und sendet wiederholte Parameter (?p=a&p=b).
// autoApply: Schließen navigiert (page=1). Sonst gehören die Checkboxen (name=param)
// zu einem umgebenden <form method="get">, das beim Schließen mit geänderter Auswahl abgeschickt wird. UND/ODER entscheidet die Route.
// Verhalten: src/browser/multi-select-filter.ts (einmal je Seite).
export function MultiSelectFilter({
  param,
  options,
  selected,
  allLabel,
  countLabel,
  applyLabel,
  resetLabel,
  searchPlaceholder,
  emptyLabel,
  searchable = false,
  autoApply = false,
  labelOverride,
  single,
  ariaLabel,
  tone,
  disabled,
}: {
  param: string;
  options: FilterOption[];
  selected: string[];
  allLabel: string;
  countLabel: (count: number) => string;
  applyLabel: string;
  resetLabel: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  searchable?: boolean;
  autoApply?: boolean;
  labelOverride?: string;
  // Einfachauswahl für Formulare: Wert steckt in einem Hidden-Feld (name=param), Radios haben bewusst keinen name; Auswahl schließt und feuert `change`.
  single?: boolean;
  ariaLabel?: string;
  tone?: "warning" | "info";
  disabled?: boolean;
}) {
  const id = `msf-${param}`;
  const label =
    labelOverride ??
    (selected.length === 0
      ? allLabel
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? countLabel(1))
        : countLabel(selected.length));

  return (
    <div
      class="msf inline-block"
      data-msf-param={param}
      data-msf-auto={autoApply ? "1" : undefined}
      data-msf-single={single ? "1" : undefined}
    >
      {single ? (
        <>
          <button
            type="button"
            class={`input input-sm w-56 items-center gap-1 m-0 pointer-coarse:min-h-11 ${tone ? `input-${tone}` : ""}`}
            popovertarget={id}
            aria-label={ariaLabel}
            disabled={disabled}
          >
            <span class="grow min-w-0 truncate text-left" data-msf-label>
              {label}
            </span>
            <Icon
              name="icon-[tabler--chevron-down]"
              class="pointer-events-none h-4 w-4 shrink-0 opacity-60"
            />
          </button>
          <input type="hidden" name={param} value={selected[0] ?? ""} disabled={disabled} />
        </>
      ) : (
        <button type="button" class="btn btn-ghost m-0" popovertarget={id}>
          {label} ▾
        </button>
      )}
      <div
        id={id}
        popover="auto"
        class="msf-panel bg-base-100 border border-base-300 rounded-box shadow-lg w-64 p-2 m-0"
      >
        {searchable && (
          <label class="input flex items-center gap-2 w-full mb-2">
            <Icon name="icon-[tabler--search]" class="w-4 h-4 opacity-60" />
            <input
              type="text"
              placeholder={searchPlaceholder}
              class="grow min-w-0"
              data-msf-search
            />
          </label>
        )}
        <ul class="space-y-0.5 max-h-64 overflow-y-auto">
          {options.length === 0 && emptyLabel && (
            <li class="text-sm opacity-50 px-2 py-1">{emptyLabel}</li>
          )}
          {options.map((o, i) => (
            <>
              {o.group && o.group !== options[i - 1]?.group && (
                <li class="text-xs font-semibold opacity-60 px-2 pt-2" data-msf-group>
                  {o.group}
                </li>
              )}
              <li
                key={o.value}
                data-title={o.label.toLowerCase()}
                data-unused={o.unused && !selected.includes(o.value) ? "1" : undefined}
              >
                <label
                  class={`flex items-center gap-2 px-2 py-1 min-h-11 rounded cursor-pointer hover:bg-base-200${o.dim ? " opacity-50" : ""}`}
                >
                  {single ? (
                    <input
                      type="radio"
                      class="radio radio-sm"
                      value={o.value}
                      checked={selected.includes(o.value)}
                      data-msf-radio
                    />
                  ) : (
                    <input
                      type="checkbox"
                      class="checkbox checkbox-sm"
                      name={param}
                      value={o.value}
                      checked={selected.includes(o.value)}
                    />
                  )}
                  {o.icon && <Icon name={o.icon} class="w-4 h-4" />}
                  <span class="text-sm flex-1">{o.label}</span>
                  {o.hint && <span class="text-xs opacity-60">{o.hint}</span>}
                </label>
              </li>
            </>
          ))}
        </ul>
        {!single && (
          <div class="flex gap-1 mt-2">
            <button
              type="button"
              class="btn btn-primary flex-1"
              popovertarget={id}
              popovertargetaction="hide"
            >
              {applyLabel}
            </button>
            {selected.length > 0 && (
              <button
                type="button"
                class="btn btn-ghost"
                data-msf-reset
                popovertarget={id}
                popovertargetaction="hide"
              >
                {resetLabel}
              </button>
            )}
          </div>
        )}
      </div>
      <script src="/js/multi-select-filter.min.js" defer />
    </div>
  );
}
