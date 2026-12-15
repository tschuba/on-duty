import { Icon } from "./icon.js";
import { t } from "../i18n/index.js";

export type Visibility = "public" | "loggedIn" | "members";

export const visibilityIcon = (v: Visibility) =>
  v === "public"
    ? "icon-[tabler--world]"
    : v === "members"
      ? "icon-[tabler--lock]"
      : "icon-[tabler--users]";

// Öffentlich hebt sich ab (primary gefüllt, fett), die internen Stufen bleiben ghost.
export function VisibilityBadge({ visibility }: { visibility: Visibility }) {
  return (
    <span
      class={`badge badge-sm gap-1 ${visibility === "public" ? "badge-primary font-semibold" : "badge-ghost"}`}
    >
      <Icon name={visibilityIcon(visibility)} class="h-3.5 w-3.5" />
      {t(`events.form.visibility.${visibility}`)}
    </span>
  );
}
