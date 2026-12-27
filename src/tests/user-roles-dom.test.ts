// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { PERMISSION_LABELS, RESOURCE_LABELS } from "../components/permission-badges.js";
import { PERMISSIONS, groupPermissionsForBadges } from "../lib/roles.js";

const res0 = PERMISSIONS[0].split(":")[0];
const roleDefs: Record<string, string[]> = {
  all: [...PERMISSIONS],
  res: PERMISSIONS.filter((p) => p.split(":")[0] === res0),
  one: [PERMISSIONS[PERMISSIONS.length - 1]],
  none: [],
};
const totals: Record<string, number> = {};
for (const p of PERMISSIONS) totals[p.split(":")[0]] = (totals[p.split(":")[0]] ?? 0) + 1;
const cfg = {
  byRole: roleDefs,
  all: PERMISSIONS,
  totals,
  labels: PERMISSION_LABELS,
  resources: RESOURCE_LABELS,
  full: "Alle Rechte",
  resourceFull: "Alle {resource}",
};

const form = (id: string) => `<form id="${id}">
${Object.keys(roleDefs)
  .map((r) => `<input type="checkbox" name="roles" value="${r}">`)
  .join("")}
<div data-effective-root><script type="application/json" data-effective-config>${JSON.stringify(cfg)}</script>
<div data-effective><span>server</span></div></div></form>`;
const picker = `<div class="role-picker"><input data-role-search>
<label data-role-item="admin kasse"></label><label data-role-item="mitglieder"></label>
<label><button type="button" data-role-toggle aria-expanded="false"><span aria-hidden="true"></span></button><div hidden id="panel"></div></label></div>`;

const set = (formId: string, ids: string[]) => {
  const f = document.getElementById(formId)!;
  f.querySelectorAll<HTMLInputElement>("input[name=roles]").forEach((i) => {
    i.checked = ids.includes(i.value);
  });
  f.querySelector("input[name=roles]")!.dispatchEvent(new Event("change", { bubbles: true }));
};
const badges = (formId: string) =>
  [...document.querySelectorAll(`#${formId} [data-effective] span`)].map((s) => s.textContent);

describe("user roles", () => {
  beforeEach(async () => {
    vi.resetModules();
    delete (window as any).__userRolesBound;
    document.body.innerHTML = form("a") + form("b") + picker;
    await import("../browser/user-roles.js");
  });

  it("renders the same badges as groupPermissionsForBadges", () => {
    for (const combo of [["all"], ["res"], ["one"], ["res", "one"], ["none"], []]) {
      set("a", combo);
      const perms = [...new Set(combo.flatMap((id) => roleDefs[id]))] as any[];
      const expected = groupPermissionsForBadges(perms).map((g) =>
        g.kind === "full"
          ? cfg.full
          : g.kind === "resource-full"
            ? cfg.resourceFull.replace(
                "{resource}",
                (RESOURCE_LABELS as any)[g.resource] ?? g.resource,
              )
            : (PERMISSION_LABELS as any)[g.permission],
      );
      expect(badges("a")).toEqual(expected);
    }
  });

  it("does not render before the first change and keeps forms independent", () => {
    expect(badges("a")).toEqual(["server"]);
    set("a", ["one"]);
    expect(badges("b")).toEqual(["server"]);
  });

  it("ignores changes without a container", () => {
    document.getElementById("b")!.querySelector("[data-effective-root]")!.remove();
    expect(() => set("b", ["one"])).not.toThrow();
  });

  it("filters roles by search text", () => {
    const input = document.querySelector<HTMLInputElement>("[data-role-search]")!;
    input.value = "KASSE";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const items = [...document.querySelectorAll<HTMLElement>("[data-role-item]")];
    expect(items.map((i) => i.hidden)).toEqual([false, true]);
  });

  it("toggle opens details once, rotates the chevron and prevents the label click", async () => {
    await import("../browser/user-roles.js");
    const btn = document.querySelector<HTMLElement>("[data-role-toggle]")!;
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    btn.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(document.getElementById("panel")!.hidden).toBe(false);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(btn.querySelector("[aria-hidden]")!.classList.contains("rotate-180")).toBe(true);
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(document.getElementById("panel")!.hidden).toBe(true);
  });
});
