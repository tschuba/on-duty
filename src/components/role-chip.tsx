import { t } from "../i18n/index.js";

export type RoleItem = { label: string; active: boolean; fromMissing?: boolean };

// Aktiv machende Funktionen: kräftig mit Haken; übrige gedämpft. Warn-Icon nur, wenn `warn` und aktiv machend (nur dort ändert das Von-Datum den Status).
export function RoleChip({
  item,
  warn,
  class: cls = "badge-sm",
}: {
  item: RoleItem;
  warn?: boolean;
  class?: string;
}) {
  const title = item.active ? t("members.view.grantsActiveHint") : undefined;
  return (
    <span
      class={`badge h-auto py-0.5 whitespace-normal text-left gap-1 ${item.active ? "badge-outline border-base-content" : "badge-ghost border-base-300 text-base-content/60"} ${cls}`}
      title={title}
    >
      {item.active && <span class="icon-[tabler--circle-check] shrink-0" aria-hidden="true" />}
      {item.label}
      {warn && item.active && item.fromMissing && (
        <span
          class={`icon-[tabler--alert-triangle] text-warning shrink-0`}
          title={t("members.assignment.fromMissingHint")}
          role="img"
          aria-label={t("members.assignment.fromMissing")}
        />
      )}
    </span>
  );
}

// Aktiv machende zuerst, dann mit Von-Datum vor ohne.
export const sortRoleItems = (items: RoleItem[]) =>
  [...items].sort(
    (a, b) =>
      Number(b.active) - Number(a.active) || Number(!!a.fromMissing) - Number(!!b.fromMissing),
  );
