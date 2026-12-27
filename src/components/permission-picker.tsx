import { t } from "../i18n/index.js";
import { PERMISSION_LABELS, RESOURCE_LABELS } from "./permission-badges.js";
import type { Permission } from "../lib/roles.js";

// Durchsuchbare, nach Ressource gruppierte Rechte-Auswahl als Chips (Hidden-Input je Chip).
// Panel öffnet beim Fokus; Tippen filtert, Enter übernimmt den ersten Treffer. Verhalten: src/browser/permission-picker.ts (einmal je Seite).
const CHIP_REMOVE_CLASS =
  "pp-remove inline-flex items-center justify-center rounded-full h-4 w-4 ml-0.5 bg-base-300 text-xs leading-none cursor-pointer hover:bg-error hover:text-error-content";

export function PermissionPicker({
  name,
  options,
  values,
  required,
}: {
  name: string;
  options: Permission[];
  values: string[];
  required?: boolean;
}) {
  const groups = new Map<string, Permission[]>();
  for (const p of options) groups.set(p.split(":")[0], [...(groups.get(p.split(":")[0]) ?? []), p]);
  const chip = (p: string) => (
    <span class="badge badge-outline gap-1 pr-1" data-chip={p}>
      {PERMISSION_LABELS[p as Permission] ?? p}
      <button type="button" class={CHIP_REMOVE_CLASS} aria-label={t("common.remove")}>
        ×
      </button>
      <input type="hidden" name={name} value={p} />
    </span>
  );
  return (
    <div
      class="relative w-full"
      data-perm-picker
      data-name={name}
      data-remove={t("common.remove")}
      data-chip-class={CHIP_REMOVE_CLASS}
    >
      <div class="pp-box group relative input w-full h-auto min-h-10 py-1.5 flex flex-wrap items-center gap-1 cursor-text">
        {values.filter((p) => options.includes(p as Permission)).map(chip)}
        <input
          type="text"
          class="pp-text grow min-w-32 outline-none bg-transparent font-[inherit] text-sm"
          placeholder={t("mailTemplates.custom.permissions.search")}
          aria-label={t("mailTemplates.custom.permissions")}
          autocomplete="off"
        />
        {required && (
          <b
            class="pointer-events-none absolute inset-y-0 left-[calc(0.75rem+1px)] flex items-center gap-1 text-sm font-bold text-error group-focus-within:hidden group-has-[[data-chip]]:hidden"
            aria-hidden="true"
          >
            <i class="invisible not-italic font-normal">
              {t("mailTemplates.custom.permissions.search")}
            </i>
            *
          </b>
        )}
      </div>
      <div
        hidden
        class="pp-panel absolute left-0 right-0 top-full z-10 mt-1 max-h-64 overflow-y-auto rounded-box border border-base-300 bg-base-100 shadow p-2 space-y-2"
      >
        {[...groups].map(([res, perms]) => (
          <section data-g>
            <h4 class="px-1 text-xs font-bold uppercase tracking-wide text-base-content/60">
              {RESOURCE_LABELS[res] ?? res}
            </h4>
            <ul class="menu menu-sm p-0">
              {perms.map((p) => (
                <li
                  data-p={p}
                  data-s={`${p} ${PERMISSION_LABELS[p]} ${RESOURCE_LABELS[res] ?? ""}`.toLowerCase()}
                  hidden={values.includes(p)}
                >
                  <a role="option">{PERMISSION_LABELS[p]}</a>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p class="pp-empty hidden px-1 text-sm opacity-60" role="status">
          {t("mailTemplates.custom.permissions.empty")}
        </p>
      </div>
      <script src="/js/permission-picker.min.js" defer />
    </div>
  );
}
