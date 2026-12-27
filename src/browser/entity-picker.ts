// EntityPicker (src/components/entity-picker.tsx): Combobox-Autocomplete für Personenauswahlen.
// Das Script steht pro Instanz im Markup (auch in per htmx nachgeladenen Overlays), bindet aber nur einmal;
// bei jedem Lauf werden alle Picker neu synchronisiert (setCustomValidity für Pflichtfelder).
// Ereignisse auf dem Wurzelelement: picker:select | create | clear | change.
type Picker = HTMLElement;
type Win = Window & {
  __pickerBound?: boolean;
  pickerSync?: (root: Picker) => void;
  pickerAddChip?: (root: Picker, id: string, name: string) => boolean;
  htmx?: { trigger: (el: Element, name: string) => void };
};
const w = window as unknown as Win;

const parts = (root: Picker) => ({
  input: root.querySelector<HTMLInputElement>(".picker-input") as HTMLInputElement,
  hidden: root.querySelector<HTMLInputElement>("input[type=hidden]"),
  ul: root.querySelector<HTMLElement>(".picker-list") as HTMLElement,
  clear: root.querySelector<HTMLElement>(".picker-clear"),
});

function sync(root: Picker) {
  const p = parts(root);
  if (!p.hidden) return;
  p.input.setCustomValidity(
    root.dataset.requiredMsg && !p.hidden.value ? root.dataset.requiredMsg : "",
  );
}

const optionsOf = (ul: HTMLElement) =>
  Array.from(ul.querySelectorAll<HTMLElement>("[role=option]"));

function close(root: Picker) {
  const p = parts(root);
  p.ul.hidden = true;
  p.input.setAttribute("aria-expanded", "false");
  p.input.removeAttribute("aria-activedescendant");
  for (const o of optionsOf(p.ul)) {
    o.setAttribute("aria-selected", "false");
    (o.firstChild as HTMLElement).classList.remove("menu-active");
  }
}

function place(root: Picker, ul: HTMLElement) {
  // Unten zu wenig Platz (Fensterrand, mobile Leiste): nach oben öffnen bzw. Höhe begrenzen.
  const r = root.getBoundingClientRect();
  const bar = window.innerWidth < 768 ? 88 : 0;
  const max = 240;
  const below = window.innerHeight - r.bottom - 12 - bar;
  const above = r.top - 80;
  const up = below < 160 && above > below;
  ul.style.top = up ? "auto" : "";
  ul.style.bottom = up ? "100%" : "";
  ul.style.marginTop = up ? "0" : "";
  ul.style.marginBottom = up ? "0.25rem" : "";
  ul.style.maxHeight = `${Math.max(120, Math.min(max, up ? above : below))}px`;
}

function open(root: Picker) {
  const p = parts(root);
  p.ul.hidden = !p.ul.children.length;
  p.input.setAttribute("aria-expanded", p.ul.hidden ? "false" : "true");
  if (!p.ul.hidden) place(root, p.ul);
}

function move(root: Picker, dir: number) {
  const p = parts(root);
  if (p.ul.hidden) open(root);
  const opts = optionsOf(p.ul);
  if (p.ul.hidden || !opts.length) return;
  const cur = opts.findIndex((o) => o.getAttribute("aria-selected") === "true");
  const next = cur < 0 ? (dir > 0 ? 0 : opts.length - 1) : (cur + dir + opts.length) % opts.length;
  opts.forEach((o, n) => {
    o.setAttribute("aria-selected", n === next ? "true" : "false");
    (o.firstChild as HTMLElement).classList.toggle("menu-active", n === next);
  });
  p.input.setAttribute("aria-activedescendant", opts[next].id);
  opts[next].scrollIntoView({ block: "nearest" });
}

const emit = (root: Picker, type: string, detail?: object) =>
  root.dispatchEvent(new CustomEvent(type, { bubbles: true, detail: detail || {} }));

// Mehrfachauswahl: Chip samt Hidden-Feld anhängen (false, wenn schon vorhanden).
function addChip(root: Picker, id: string, name: string) {
  const box = root.querySelector("[data-picker-chips]") as HTMLElement;
  if (box.querySelector(`[data-chip="${id}"]`)) return false;
  const chip = document.createElement("span");
  chip.className = "badge badge-outline gap-1 pr-1";
  chip.dataset.chip = id;
  const h = document.createElement("input");
  h.type = "hidden";
  h.name = root.dataset.name ?? "";
  h.value = id;
  const x = document.createElement("button");
  x.type = "button";
  x.className = root.dataset.chipClass ?? "picker-chip-remove";
  x.textContent = "×";
  x.setAttribute("aria-label", root.dataset.removeLabel ?? "");
  chip.append(h, name, x);
  box.appendChild(chip);
  return true;
}

function select(root: Picker, li: HTMLElement) {
  const p = parts(root);
  close(root);
  if (li.hasAttribute("data-create")) {
    p.ul.textContent = "";
    emit(root, "picker:create");
    return;
  }
  if (root.dataset.multiple) {
    const added = addChip(root, li.dataset.id ?? "", li.dataset.name ?? "");
    p.input.value = "";
    p.ul.textContent = "";
    p.input.focus();
    emit(root, "picker:select", Object.assign({}, li.dataset));
    if (added) emit(root, "picker:change");
    return;
  }
  (p.hidden as HTMLInputElement).value = li.dataset.id ?? "";
  p.input.value = li.dataset.name ?? "";
  p.input.readOnly = true;
  (p.clear as HTMLElement).hidden = false;
  p.ul.textContent = "";
  sync(root);
  emit(root, "picker:select", Object.assign({}, li.dataset));
}

function reset(root: Picker) {
  const p = parts(root);
  (p.hidden as HTMLInputElement).value = "";
  p.input.value = "";
  p.input.readOnly = false;
  (p.clear as HTMLElement).hidden = true;
  p.ul.textContent = "";
  close(root);
  sync(root);
  p.input.focus();
  emit(root, "picker:clear");
}

const closest = (e: Event, sel: string) => (e.target as Element | null)?.closest?.(sel) ?? null;

if (!w.__pickerBound) {
  w.__pickerBound = true;
  w.pickerSync = sync;
  w.pickerAddChip = addChip;
  // document.body (nicht document): Escape stoppt hier die Weitergabe, bevor das Overlay schließt.
  const body = document.body;
  body.addEventListener("htmx:afterSwap", (e) => {
    const ul = closest(e, ".picker-list") as HTMLElement | null;
    if (!ul) return;
    optionsOf(ul).forEach((o, n) => {
      o.id = `${ul.id}-${n}`;
      o.setAttribute("aria-selected", "false");
    });
    open(ul.closest("[data-picker]") as Picker);
  });
  body.addEventListener("keydown", (e) => {
    const input = closest(e, ".picker-input");
    if (!input) return;
    const root = input.closest("[data-picker]") as Picker;
    const ul = parts(root).ul;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(root, e.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (e.key === "Escape" && !ul.hidden) {
      e.preventDefault();
      e.stopPropagation();
      close(root);
      return;
    }
    const act = !ul.hidden && ul.querySelector<HTMLElement>("[aria-selected=true]");
    if (e.key === "Enter" && act) {
      e.preventDefault();
      select(root, act);
    } else if (e.key === "Tab") close(root);
  });
  // mousedown darf den Fokus nicht aus dem Feld nehmen, sonst schließt focusout die Liste vor dem Klick.
  body.addEventListener("mousedown", (e) => {
    if (closest(e, ".picker-list")) e.preventDefault();
  });
  body.addEventListener("click", (e) => {
    const li = closest(e, ".picker-list [role=option]") as HTMLElement | null;
    if (li) {
      select(li.closest("[data-picker]") as Picker, li);
      return;
    }
    const rm = closest(e, ".picker-chip-remove");
    if (rm) {
      const r = rm.closest("[data-picker]") as Picker;
      rm.closest("[data-chip]")?.remove();
      emit(r, "picker:change");
      return;
    }
    const cl = closest(e, ".picker-clear");
    if (cl) reset(cl.closest("[data-picker]") as Picker);
  });
  body.addEventListener("focusin", (e) => {
    const input = closest(e, ".picker-input") as HTMLInputElement | null;
    if (!input) return;
    const root = input.closest("[data-picker]") as Picker;
    if (root.dataset.suggest && !input.readOnly && !input.value)
      w.htmx?.trigger(input, "picker-suggest");
  });
  body.addEventListener("focusout", (e) => {
    const root = closest(e, "[data-picker]") as Picker | null;
    if (root && !root.contains((e as FocusEvent).relatedTarget as Node | null)) close(root);
  });
}
for (const r of document.querySelectorAll<HTMLElement>("[data-picker]")) sync(r);

export {};
