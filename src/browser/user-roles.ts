// Benutzerformular (RoleCheckboxes, EffectivePermissions): wirksame Rechte der angehakten Rollen,
// Rollensuche und Aufklappen der Rechte-Details. Delegiert am document, damit auch per htmx
// nachgeladene Formulare (Overlay) funktionieren.
import { groupPermissionsForBadges, type Permission } from "../lib/roles.js";

type Config = {
  byRole: Record<string, string[]>;
  labels: Record<string, string>;
  resources: Record<string, string>;
  full: string;
  resourceFull: string;
};

function badge(cls: string, text: string) {
  const e = document.createElement("span");
  e.className = `badge badge-sm whitespace-nowrap ${cls}`;
  e.textContent = text;
  return e;
}

function render(box: Element, c: Config, roleIds: string[]) {
  const set = new Set(roleIds.flatMap((id) => c.byRole[id] ?? []));
  const out = box.querySelector("[data-effective]");
  if (!out) return;
  out.replaceChildren();
  for (const g of groupPermissionsForBadges([...set] as Permission[])) {
    if (g.kind === "full") out.append(badge("badge-primary", c.full));
    else if (g.kind === "resource-full")
      out.append(
        badge(
          "badge-outline badge-primary",
          c.resourceFull.replace("{resource}", c.resources[g.resource] ?? g.resource),
        ),
      );
    else out.append(badge("badge-outline", c.labels[g.permission]));
  }
}

const w = window as unknown as { __userRolesBound?: boolean };
if (!w.__userRolesBound) {
  w.__userRolesBound = true;

  document.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement | null;
    if (input?.name !== "roles" || !input.form) return;
    const roots = input.form.querySelectorAll("[data-effective-root]");
    if (!roots.length) return;
    const ids = Array.from(
      input.form.querySelectorAll<HTMLInputElement>("input[name=roles]:checked"),
      (i) => i.value,
    );
    for (const root of roots) {
      const cfg = root.querySelector("[data-effective-config]")?.textContent;
      if (cfg) render(root, JSON.parse(cfg) as Config, ids);
    }
  });

  document.addEventListener("input", (e) => {
    const el = e.target as HTMLInputElement | null;
    if (!el?.matches?.("[data-role-search]")) return;
    const q = el.value.toLowerCase();
    el.closest(".role-picker")
      ?.querySelectorAll<HTMLElement>("[data-role-item]")
      .forEach((item) => {
        item.hidden = !(item.dataset.roleItem ?? "").includes(q);
      });
  });

  document.addEventListener("click", (e) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLElement>("[data-role-toggle]");
    if (!btn) return;
    e.preventDefault();
    const panel = btn.nextElementSibling as HTMLElement | null;
    if (!panel) return;
    panel.hidden = !panel.hidden;
    btn.setAttribute("aria-expanded", String(!panel.hidden));
    btn.querySelector("[aria-hidden]")?.classList.toggle("rotate-180");
  });
}

export {};
