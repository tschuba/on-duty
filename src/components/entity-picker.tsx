import { Icon } from "./icon.js";
import { t } from "../i18n/index.js";
import { MemberMark } from "./member-mark.js";
import { SEARCH_DEBOUNCE_MS } from "../lib/constants.js";

// Combobox-Autocomplete für Personenauswahlen (ein <input> bleibt durchgehend im DOM). Die Suchroute
// bleibt pro Stelle (eigene Query + requireAuth) und liefert <PickerOptions> als Ergebnis-Markup.
// Verhalten: src/browser/entity-picker.ts (einmal pro Seite gebunden, wie ChipInput). Ereignisse auf dem Wurzelelement:
// `picker:select` (detail = data-* der Trefferzeile), `picker:create`, `picker:clear`.
let instanceCount = 0;
const CHIP_REMOVE_CLASS =
  "picker-chip-remove inline-flex items-center justify-center rounded-full h-4 w-4 ml-0.5 bg-base-300 text-xs leading-none cursor-pointer [-webkit-tap-highlight-color:transparent] hover:bg-error hover:text-error-content";
export function EntityPicker({
  id,
  name,
  searchUrl,
  selectedId,
  selectedName,
  placeholder,
  required,
  suggest,
  include,
  extraParams,
  error,
  multiple,
  selected,
  label,
}: {
  /** Mehrfachauswahl: Auswahl erscheint als Chips (je ein Hidden-Feld `name`) vor dem Suchfeld, das leer und aktiv bleibt. Ereignisse: `picker:select` und `picker:change` (Chip hinzugefügt/entfernt). */
  multiple?: boolean;
  /** Nur mit `multiple`: bereits gewählte Einträge. */
  selected?: { id: string; name: string }[];
  /** Nur mit `multiple`: schwebendes Label wie bei ChipInput, steht dauerhaft oben auf dem Rand. */
  label?: string;
  /** id des Hidden-Felds; steht auch als data-picker-id am Wurzelelement (Filter für `picker:*`-Ereignisse). */
  id?: string;
  /** Feldname des Hidden-Felds; ohne Namen wird nichts abgeschickt (z. B. Mehrfachauswahl). */
  name?: string;
  searchUrl: string;
  selectedId?: string;
  selectedName?: string;
  placeholder?: string;
  required?: boolean;
  /** Beim Fokus auf das leere Feld ebenfalls `searchUrl` abfragen (die Route liefert dann Vorschläge). */
  suggest?: boolean;
  /** CSS-Selektor weiterer Formularfelder, die an die Suche angehängt werden. */
  include?: string;
  extraParams?: Record<string, string>;
  error?: boolean;
}) {
  const listId = `picker-list-${++instanceCount}`;
  const sel = Boolean(selectedId);
  // Mehrfach: ein <div>, denn ein <label> würde Klicks auf den ersten Chip-×-Button umleiten.
  const Box = multiple ? "div" : "label";
  return (
    <div
      class="relative"
      data-picker
      data-multiple={multiple ? "1" : ""}
      data-name={name ?? ""}
      data-remove-label={t("common.remove")}
      data-chip-class={CHIP_REMOVE_CLASS}
      data-picker-id={id ?? ""}
      data-required-msg={required ? t("picker.selectPerson") : ""}
      data-suggest={suggest ? "1" : ""}
    >
      {multiple && label && (
        <span class="pointer-events-none absolute z-[2] start-3 top-0 scale-75 -translate-x-[12.5%] -translate-y-1/2 px-1 rounded-sm bg-base-100 text-sm leading-none">
          {label}
        </span>
      )}
      <Box
        onclick={
          multiple
            ? "if(!event.target.closest('button'))this.querySelector('.picker-input').focus()"
            : undefined
        }
        class={`input flex items-center w-full${multiple ? " h-auto min-h-10 py-1.5 flex-wrap gap-1" : " gap-2"}${error ? " input-error" : ""}`}
      >
        {multiple ? (
          <span class="contents" data-picker-chips>
            {(selected ?? []).map((m) => (
              <span class="badge badge-outline gap-1 pr-1" data-chip={m.id}>
                <input type="hidden" name={name} value={m.id} />
                {m.name}
                <button type="button" class={CHIP_REMOVE_CLASS} aria-label={t("common.remove")}>
                  ×
                </button>
              </span>
            ))}
          </span>
        ) : (
          <Icon name="icon-[tabler--search]" class="w-4 h-4 opacity-60" />
        )}
        <input
          type="text"
          name="q"
          class={
            multiple
              ? "picker-input w-auto h-6! ms-1 grow min-w-24 outline-none bg-transparent"
              : "picker-input grow min-w-0"
          }
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="false"
          aria-controls={listId}
          autocomplete="off"
          placeholder={placeholder}
          value={selectedName ?? ""}
          readonly={sel}
          hx-get={searchUrl}
          hx-trigger={`input changed delay:${SEARCH_DEBOUNCE_MS}ms${suggest ? ", picker-suggest" : ""}`}
          hx-target={`#${listId}`}
          hx-swap="innerHTML"
          hx-include={include}
          hx-vals={extraParams ? JSON.stringify(extraParams) : undefined}
        />
        {!multiple && (
          <button
            type="button"
            class="picker-clear btn btn-ghost btn-xs btn-circle"
            aria-label={t("common.remove")}
            hidden={!sel}
          >
            <Icon name="icon-[tabler--x]" class="w-4 h-4" />
          </button>
        )}
      </Box>
      {!multiple && <input type="hidden" id={id} name={name} value={selectedId ?? ""} />}
      <ul
        id={listId}
        role="listbox"
        hidden
        class="picker-list menu menu-sm w-full absolute left-0 right-0 top-full z-50 mt-1 max-h-60 flex-nowrap overflow-y-auto rounded-box border border-base-300 bg-base-100 shadow"
      />
      <script src="/js/entity-picker.min.js" defer />
    </div>
  );
}

export type PickerOption = {
  id: string;
  name: string;
  /** Zweitzeile zur Unterscheidung gleichnamiger Personen. */
  sub?: string;
  /** Person ist Mitglied: zeigt das Mitglied-Icon hinter dem Namen. */
  member?: boolean;
  /** Weitere Felder (camelCase) für `picker:select`, landen als data-*. */
  data?: Record<string, string | null | undefined>;
};

const kebab = (k: string) => k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

// Ergebnis-Markup der Suchrouten. `createLabel` nur setzen, wenn der Benutzer hier Personen anlegen darf.
export function PickerOptions({
  options,
  empty,
  createLabel,
  heading,
}: {
  options: PickerOption[];
  empty?: string;
  createLabel?: string;
  heading?: string;
}) {
  return (
    <>
      {heading && options.length > 0 && <li class="menu-title">{heading}</li>}
      {options.map((o) => {
        const data = Object.fromEntries(
          Object.entries(o.data ?? {}).map(([k, v]) => [`data-${kebab(k)}`, v ?? ""]),
        );
        return (
          <li role="option" data-id={o.id} data-name={o.name} {...data}>
            <a class="flex flex-col items-start gap-0 pointer-coarse:min-h-11">
              <span>
                {o.name}
                {o.member && <MemberMark memberId="1" />}
              </span>
              {o.sub && <span class="block text-xs opacity-60">{o.sub}</span>}
            </a>
          </li>
        );
      })}
      {options.length === 0 && empty && <li class="px-3 py-2 text-sm opacity-60">{empty}</li>}
      {createLabel && (
        <li
          role="option"
          data-create
          class={options.length > 0 ? "border-t border-base-300 pt-1 mt-1" : ""}
        >
          <a class="text-primary pointer-coarse:min-h-11">
            <Icon name="icon-[tabler--plus]" class="w-4 h-4" />
            {createLabel}
          </a>
        </li>
      )}
    </>
  );
}
