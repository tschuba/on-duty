// Rechteformular (/admin/permissions): Die Eingrenzung nach Mitgliederstatus gilt nur mit
// members:read/write/delete und wird sonst ausgeblendet. Ohne JS bleibt sie sichtbar,
// der Server verwirft sie ohne diese Rechte.
const MEMBERS = ["members:read", "members:write", "members:delete"];

function update(form: Element) {
  const scope = form.querySelector<HTMLElement>("[data-scope]");
  if (!scope) return;
  scope.hidden = !MEMBERS.some((p) =>
    form.querySelector(`input[name=permissions][value="${p}"]:checked`),
  );
}

const w = window as unknown as { __permissionFormBound?: boolean };
if (!w.__permissionFormBound) {
  w.__permissionFormBound = true;
  document.addEventListener("change", (e) => {
    const form = (e.target as HTMLInputElement | null)?.closest?.("#admin-permissions-form");
    if (form) update(form);
  });
}
const initial = document.getElementById("admin-permissions-form");
if (initial) update(initial);

export {};
