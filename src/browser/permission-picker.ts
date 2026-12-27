// PermissionPicker (src/components/permission-picker.tsx): durchsuchbare, nach Ressource gruppierte Rechte-Auswahl als Chips.
// Delegiert am document.body, damit auch per htmx nachgeladene Picker (Overlay) funktionieren; bindet nur einmal.
const w = window as unknown as { __permPickerBound?: boolean };

type Root = HTMLElement;
const q = <T extends HTMLElement>(r: ParentNode, sel: string) => r.querySelector(sel) as T;
const rootOf = (e: Event) =>
  (e.target as Element | null)?.closest?.("[data-perm-picker]") as Root | null;
const isText = (e: Event) => (e.target as Element).classList.contains("pp-text");

function filter(r: Root) {
  const text = q<HTMLInputElement>(r, ".pp-text").value.trim().toLowerCase();
  let any = false;
  for (const li of r.querySelectorAll<HTMLElement>(".pp-panel li")) {
    const used = r.querySelector(`[data-chip="${li.dataset.p}"]`);
    li.hidden = !!used || (li.dataset.s ?? "").indexOf(text) < 0;
  }
  for (const g of r.querySelectorAll<HTMLElement>(".pp-panel [data-g]")) {
    const v = g.querySelector("li:not([hidden])");
    g.hidden = !v;
    if (v) any = true;
  }
  q(r, ".pp-empty").classList.toggle("hidden", any);
}

function add(r: Root, p: string, label: string) {
  if (r.querySelector(`[data-chip="${p}"]`)) return;
  const c = document.createElement("span");
  c.className = "badge badge-outline gap-1 pr-1";
  c.dataset.chip = p;
  c.appendChild(document.createTextNode(label));
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = "×";
  b.setAttribute("aria-label", r.dataset.remove ?? "");
  b.className = r.dataset.chipClass ?? "pp-remove";
  const h = document.createElement("input");
  h.type = "hidden";
  h.name = r.dataset.name ?? "";
  h.value = p;
  c.appendChild(b);
  c.appendChild(h);
  const box = q(r, ".pp-box");
  box.insertBefore(c, q(r, ".pp-text"));
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

function pick(r: Root, li: HTMLElement) {
  const i = q<HTMLInputElement>(r, ".pp-text");
  i.value = "";
  add(r, li.dataset.p ?? "", li.textContent ?? "");
  filter(r);
  i.focus();
}

if (!w.__permPickerBound) {
  w.__permPickerBound = true;
  const body = document.body;
  body.addEventListener("focusin", (e) => {
    const r = rootOf(e);
    if (r && isText(e)) {
      filter(r);
      q(r, ".pp-panel").hidden = false;
    }
  });
  body.addEventListener("focusout", (e) => {
    const r = rootOf(e);
    if (r && !r.contains((e as FocusEvent).relatedTarget as Node | null))
      q(r, ".pp-panel").hidden = true;
  });
  body.addEventListener("mousedown", (e) => {
    if ((e.target as Element).closest?.(".pp-panel")) e.preventDefault();
  });
  body.addEventListener("input", (e) => {
    const r = rootOf(e);
    if (r && isText(e)) filter(r);
  });
  body.addEventListener("keydown", (e) => {
    const r = rootOf(e);
    if (!r || !isText(e)) return;
    if (e.key === "Escape") {
      q(r, ".pp-panel").hidden = true;
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const li = r.querySelector<HTMLElement>(".pp-panel li:not([hidden])");
      if (li) pick(r, li);
    }
    if (e.key === "Backspace" && !(e.target as HTMLInputElement).value) {
      const cs = r.querySelectorAll("[data-chip]");
      if (cs.length) {
        cs[cs.length - 1].remove();
        filter(r);
      }
    }
  });
  body.addEventListener("click", (e) => {
    const r = rootOf(e);
    if (!r) return;
    const t = e.target as Element;
    const li = t.closest<HTMLElement>(".pp-panel li");
    if (li) {
      pick(r, li);
      return;
    }
    const rm = t.closest(".pp-remove");
    if (rm) {
      rm.closest("[data-chip]")?.remove();
      filter(r);
      return;
    }
    q(r, ".pp-text").focus();
  });
}

export {};
