import { t } from "../i18n/index.js";
import { Icon } from "./icon.js";
import { STATUS_LABELS } from "./status-badge.js";
import type { MemberStatus } from "../lib/status.js";
import {
  groupPermissionsForBadges,
  PERMISSION_AREAS,
  PERMISSIONS,
  type Permission,
} from "../lib/roles.js";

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

const STANDARD_ACTIONS = ["read", "write", "delete"] as const;
const ALL_PERMISSIONS: readonly string[] = PERMISSIONS;

function MatrixMark({ state }: { state: "yes" | "no" | "na" }) {
  return (
    <>
      {state === "yes" && (
        <Icon name="icon-[tabler--check]" class="h-4 w-4 text-success" aria-hidden="true" />
      )}
      {state === "no" && (
        <Icon name="icon-[tabler--x]" class="h-4 w-4 opacity-40" aria-hidden="true" />
      )}
      {state === "na" && <span aria-hidden="true">·</span>}
      <span class="sr-only">{t(`account.permissions.${state}`)}</span>
    </>
  );
}

// Alle Rechte auf einen Blick: Bereiche × Ansehen/Schreiben/Löschen („·“ = gibt es nicht),
// darunter Rechte, die nicht ins Schema passen. Vorhandenes und Fehlendes stehen nebeneinander.
export function PermissionMatrix({ permissions }: { permissions: Permission[] }) {
  const has = new Set<string>(permissions);
  const resources = PERMISSION_AREAS.flatMap((a) => a.resources);
  const extras = PERMISSIONS.filter(
    (p) => !(STANDARD_ACTIONS as readonly string[]).includes(p.split(":").slice(1).join(":")),
  );
  const granted = PERMISSIONS.filter((p) => has.has(p)).length;
  return (
    <div>
      <p class="text-sm opacity-70 mb-4">
        {t("account.permissions.count", { granted, total: PERMISSIONS.length })}
      </p>
      <table class="table table-sm w-full max-w-xl">
        <thead>
          <tr>
            <th>{t("account.permissions.area")}</th>
            {STANDARD_ACTIONS.map((a) => (
              <th class="text-center">{t(`account.permissions.${a}`)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {resources.map((r) => (
            <tr>
              <th scope="row" class="font-medium">
                {RESOURCE_LABELS[r] ?? r}
              </th>
              {STANDARD_ACTIONS.map((a) => {
                const p = `${r}:${a}`;
                return (
                  <td class={`text-center ${ALL_PERMISSIONS.includes(p) ? "" : "opacity-30"}`}>
                    <MatrixMark
                      state={!ALL_PERMISSIONS.includes(p) ? "na" : has.has(p) ? "yes" : "no"}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div class="text-xs font-semibold uppercase opacity-60 mt-6 mb-2">
        {t("account.permissions.extras")}
      </div>
      <ul class="text-sm space-y-1">
        {extras.map((p) => (
          <li class={`flex gap-2 ${has.has(p) ? "" : "opacity-60"}`}>
            <span class="mt-0.5 shrink-0">
              <MatrixMark state={has.has(p) ? "yes" : "no"} />
            </span>
            {PERMISSION_LABELS[p]}
          </li>
        ))}
      </ul>
    </div>
  );
}
