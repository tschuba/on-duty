import { t } from "../i18n/index.js";
import { STATUS_LABELS } from "./status-badge.js";
import type { MemberStatus } from "../lib/status.js";
import { groupPermissionsForBadges, type Permission } from "../lib/roles.js";

export const PERMISSION_LABELS: Record<Permission, string> = {
  "members:read": t("admin.permissions.key.membersRead"),
  "members:write": t("admin.permissions.key.membersWrite"),
  "members:delete": t("admin.permissions.key.membersDelete"),
  "members:bank-data:read": t("admin.permissions.key.membersBankDataRead"),
  "members:bank-data:write": t("admin.permissions.key.membersBankDataWrite"),
  "system:admin": t("admin.permissions.key.systemAdmin"),
  "donations:read": t("admin.permissions.key.donationsRead"),
  "donations:record": t("admin.permissions.key.donationsRecord"),
  "donations:delete": t("admin.permissions.key.donationsDelete"),
  "donations:issue-receipts": t("admin.permissions.key.donationsIssueReceipts"),
  "applications:read": t("admin.permissions.key.applicationsRead"),
  "applications:record": t("admin.permissions.key.applicationsRecord"),
  "applications:review": t("admin.permissions.key.applicationsReview"),
  "applications:manage": t("admin.permissions.key.applicationsManage"),
  "inventory:read": t("admin.permissions.key.inventoryRead"),
  "inventory:manage": t("admin.permissions.key.inventoryManage"),
  "inventory:configure": t("admin.permissions.key.inventoryConfigure"),
  "inventory:inspect": t("admin.permissions.key.inventoryInspect"),
  "inventory:inspection:delete": t("admin.permissions.key.inventoryInspectionDelete"),
  "lending:read": t("admin.permissions.key.lendingRead"),
  "lending:manage": t("admin.permissions.key.lendingManage"),
  "org:read": t("admin.permissions.key.orgRead"),
  "org:write": t("admin.permissions.key.orgWrite"),
  "org:tax-data:read": t("admin.permissions.key.orgTaxDataRead"),
  "org:tax-data:write": t("admin.permissions.key.orgTaxDataWrite"),
  "import:run": t("admin.permissions.key.importRun"),
  "member-roles:read": t("admin.permissions.key.memberRolesRead"),
  "member-roles:write": t("admin.permissions.key.memberRolesWrite"),
  "member-roles:delete": t("admin.permissions.key.memberRolesDelete"),
  "member-role-types:read": t("admin.permissions.key.memberRoleTypesRead"),
  "member-role-types:write": t("admin.permissions.key.memberRoleTypesWrite"),
  "member-role-types:delete": t("admin.permissions.key.memberRoleTypesDelete"),
  "anniversary-years:read": t("admin.permissions.key.anniversaryYearsRead"),
  "anniversary-years:write": t("admin.permissions.key.anniversaryYearsWrite"),
  "anniversary-years:delete": t("admin.permissions.key.anniversaryYearsDelete"),
  "events:manage": t("admin.permissions.key.eventsManage"),
  "mail:templates": t("admin.permissions.key.mailTemplates"),
  "mail:send": t("admin.permissions.key.mailSend"),
  "training:read": t("admin.permissions.key.trainingRead"),
  "training:write": t("admin.permissions.key.trainingWrite"),
  "training:delete": t("admin.permissions.key.trainingDelete"),
  "cash:report": t("admin.permissions.key.cashReport"),
  "cash:read": t("admin.permissions.key.cashRead"),
  "cash:manage": t("admin.permissions.key.cashManage"),
  "cash:cancel": t("admin.permissions.key.cashCancel"),
  "cash:lending": t("admin.permissions.key.cashLending"),
  "cash:reopen": t("admin.permissions.key.cashReopen"),
};

export const RESOURCE_LABELS: Record<string, string> = {
  members: t("admin.permissions.resource.members"),
  system: t("admin.permissions.resource.system"),
  donations: t("admin.permissions.resource.donations"),
  applications: t("admin.permissions.resource.applications"),
  inventory: t("admin.permissions.resource.inventory"),
  lending: t("admin.permissions.resource.lending"),
  org: t("admin.permissions.resource.org"),
  "anniversary-years": t("admin.permissions.resource.anniversary-years"),
  events: t("admin.permissions.resource.events"),
  training: t("admin.permissions.resource.training"),
  cash: t("admin.permissions.resource.cash"),
  "member-roles": t("admin.permissions.resource.member-roles"),
  "member-role-types": t("admin.permissions.resource.member-role-types"),
  import: t("admin.permissions.resource.import"),
  mail: t("admin.permissions.resource.mail"),
};

type BadgeGroup = ReturnType<typeof groupPermissionsForBadges>[number];

function badgeLabel(g: BadgeGroup): string {
  if (g.kind === "full") return t("admin.permissions.badge.full");
  if (g.kind === "resource-full")
    return t("admin.permissions.badge.resourceFull", {
      resource: RESOURCE_LABELS[g.resource] ?? g.resource,
    });
  return PERMISSION_LABELS[g.permission];
}

// `max` kürzt auf die ersten N Badges; der Rest steht im Tooltip von „+N weitere“.
export function PermissionBadges({
  permissions,
  scope = [],
  max,
}: {
  permissions: Permission[];
  scope?: MemberStatus[];
  max?: number;
}) {
  const all = groupPermissionsForBadges(permissions);
  const shown = max === undefined ? all : all.slice(0, max);
  const rest = all.slice(shown.length);
  return (
    <div class="flex flex-wrap gap-1">
      {shown.map((g) => {
        if (g.kind === "full") {
          return (
            <span
              key="full"
              class="badge badge-primary badge-sm h-auto max-w-full whitespace-normal py-0.5 text-left"
            >
              {badgeLabel(g)}
            </span>
          );
        }
        if (g.kind === "resource-full") {
          return (
            <span
              key={g.resource}
              class="badge badge-outline badge-primary badge-sm h-auto max-w-full whitespace-normal py-0.5 text-left"
            >
              {badgeLabel(g)}
            </span>
          );
        }
        return (
          <span
            key={g.permission}
            class="badge badge-outline badge-sm h-auto max-w-full whitespace-normal py-0.5 text-left"
          >
            {badgeLabel(g)}
          </span>
        );
      })}
      {rest.length > 0 && (
        <span
          class="badge badge-ghost badge-sm h-auto max-w-full whitespace-normal py-0.5 text-left"
          title={rest.map(badgeLabel).join(", ")}
        >
          {t("admin.permissions.badge.more", { count: rest.length })}
        </span>
      )}
      {scope.length > 0 &&
        permissions.some((p) => p.startsWith("members:") && !p.startsWith("members:bank")) && (
          <span class="badge badge-warning badge-outline badge-sm h-auto max-w-full whitespace-normal py-0.5 text-left">
            {t("admin.permissions.scope.badge", {
              statuses: scope.map((s) => STATUS_LABELS[s]).join(", "),
            })}
          </span>
        )}
    </div>
  );
}
