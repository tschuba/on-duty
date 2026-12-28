// Rollenformular (RoleForm in roles.tsx): Der Schalter „gewährt Status aktiv“ gilt nur bei Rollentypen
// mit allowsActiveStatus (data-allows am Typ-Select, JSON id → boolean); sonst wird er abgewählt,
// deaktiviert und ein Hinweis eingeblendet. Läuft bei jedem Laden des Skript-Tags (Overlay per htmx).
function sync() {
  const sel = document.getElementById("role-type-select") as HTMLSelectElement | null;
  const cb = document.getElementById("role-grants-active") as HTMLInputElement | null;
  const hint = document.getElementById("role-grants-hint");
  if (!sel || !cb || !hint) return;
  let allows: Record<string, boolean> = {};
  try {
    allows = JSON.parse(sel.dataset.allows ?? "{}");
  } catch {}
  const ok = !!allows[sel.value];
  if (!ok) cb.checked = false;
  cb.disabled = !ok;
  hint.classList.toggle("hidden", ok);
}

const w = window as unknown as { __roleFormBound?: boolean };
if (!w.__roleFormBound) {
  w.__roleFormBound = true;
  document.addEventListener("change", (e) => {
    if ((e.target as Element | null)?.id === "role-type-select") sync();
  });
}
sync();

export {};
