import { Icon } from "./icon.js";
import { StatusBadge, STATUS_LABELS } from "./status-badge.js";
import { formatDate } from "../lib/format.js";
import { t } from "../i18n/index.js";
import type { MemberStatus, StatusReason } from "../lib/status.js";

// Hilfeanker je Grund (/help/members); case-1..3 sind die Fehlerfälle "Erwartet Aktiv, ist Fördernd" / "Passiv".
const HELP_HREF: Record<StatusReason["kind"], string> = {
  deceased: "#status",
  left: "#status",
  runningRole: "#status",
  runningRoleNoBirthDate: "#status",
  passiveAtCutoff: "#status",
  noOpenRole: "#case-1",
  openRoleNotActive: "#case-2",
  noRoleAtCutoff: "#case-3",
};

export function statusReasonText(status: MemberStatus, r: StatusReason): string {
  switch (r.kind) {
    case "deceased":
      return t("members.statusReason.deceased", { datum: formatDate(r.date) });
    case "left":
      return t("members.statusReason.left", { datum: formatDate(r.date) });
    case "runningRole":
      return status === "active"
        ? t("members.statusReason.active", { titel: r.roleTitle })
        : t("members.statusReason.ageGroup", {
            status: STATUS_LABELS[status],
            titel: r.roleTitle,
            alter: r.age,
          });
    case "runningRoleNoBirthDate":
      return t("members.statusReason.runningRoleNoBirthDate", { titel: r.roleTitle });
    case "passiveAtCutoff":
      return t("members.statusReason.passive", {
        alter: r.age,
        titel: r.roleTitle,
        datum: formatDate(r.cutoff),
        grenze: r.limit,
      });
    case "noOpenRole":
      return t("members.statusReason.noOpenRole");
    case "openRoleNotActive":
      return t("members.statusReason.openRoleNotActive", { titel: r.roleTitle });
    case "noRoleAtCutoff":
      return t("members.statusReason.noRoleAtCutoff", {
        datum: formatDate(r.cutoff),
        grenze: r.limit,
      });
  }
}

// Verhalten (Hover nur Maus, Klick heftet an, Esc/Klick daneben schließt): src/browser/popovers.ts, global im Layout geladen.

let seq = 0;

export function StatusReasonPopover({
  status,
  reason,
}: {
  status: MemberStatus;
  reason: StatusReason;
}) {
  const id = `status-reason-${++seq}`;
  return (
    <span class="inline-block align-middle" data-status-reason-wrap>
      <button
        type="button"
        class="inline-flex items-center gap-1 cursor-pointer rounded"
        data-status-reason={id}
        aria-expanded="false"
        aria-controls={id}
        aria-label={`${STATUS_LABELS[status]}: ${t("members.statusReason.aria")}`}
        style={`anchor-name:--${id}`}
      >
        <StatusBadge status={status} />
        <Icon name="icon-[tabler--info-circle]" class="h-4 w-4 opacity-60" />
      </button>
      <div
        id={id}
        popover="manual"
        class="status-reason-popover bg-base-100 border border-base-300 rounded-box shadow p-3 text-sm font-normal whitespace-normal text-left"
        style={`position-anchor:--${id};font-family:var(--font-body)`}
      >
        <p class="max-w-[min(20rem,90vw)]">{statusReasonText(status, reason)}</p>
        <a
          href={`/help/members${HELP_HREF[reason.kind]}`}
          class="link link-primary mt-2 inline-block"
        >
          {t("members.statusReason.more")}
        </a>
      </div>
    </span>
  );
}
