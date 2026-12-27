// ChipInput (src/components/chip-input.tsx): Chips mit je eigenem Hidden-Input, optional Vorschläge, Presets, Maximum.
// Einmal je Seite gebunden (Delegation am document.body, pro Instanz über [data-chip-input]); bei jedem
// htmx:load werden alle Instanzen neu abgeglichen (Overlays). `window.chipAdd`/`window.chipRefresh` bleiben
// für Aufrufer (z. B. Inventar-Nummernliste) erhalten.
type Preset = {
  key: string;
  label: string;
  badge: string;
  direction?: "income" | "expense" | null;
};
type Root = HTMLElement;
const w = window as unknown as {
  __chipInputBound?: boolean;
  chipAdd?: (root: Root, value: string) => void;
  chipRefresh?: (root: Root) => void;
};

const all = <T extends Element>(el: ParentNode, s: string) => Array.from(el.querySelectorAll<T>(s));
const q = <T extends Element>(el: ParentNode, s: string) => el.querySelector(s) as T;
const closest = (e: Event, sel: string) => (e.target as Element | null)?.closest?.(sel) ?? null;
const text = (root: Root) => q<HTMLInputElement>(root, ".chip-text");

function chipMax(root: Root): number {
  if (root.dataset.maxFrom) {
    const f = document.querySelector<HTMLInputElement>(root.dataset.maxFrom);
    const n = f ? Number.parseInt(f.value, 10) : Number.NaN;
    if (n > 0) return n;
  }
  return root.dataset.max ? Number.parseInt(root.dataset.max, 10) : Number.POSITIVE_INFINITY;
}

function refresh(root: Root) {
  const count = all(root, "[data-chip]").length;
  const max = chipMax(root);
  // readonly statt disabled: bleibt fokussierbar, nimmt aber nichts mehr an
  text(root).readOnly = count >= max;
  let any = false;
  for (const b of all<HTMLButtonElement>(root, ".chip-preset")) {
    const used = root.querySelector(`[data-chip="${b.dataset.preset}"]`);
    b.hidden = !!used || count >= max;
    if (!b.hidden) any = true;
  }
  const pc = root.querySelector<HTMLElement>(".chip-presets");
  if (pc) pc.hidden = !any;
  q(root, ".chip-counter").textContent =
    root.dataset.hint && max !== Number.POSITIVE_INFINITY
      ? root.dataset.hint.replace("{n}", String(count)).replace("{max}", String(max))
      : "";
}

// Vokabular: Serverliste + Chips aller Instanzen mit gleichem suggestionsFrom (Serverschreibweise gewinnt, sonst erste im DOM).
function vocab(root: Root): string[] {
  const sel = root.dataset.suggestionsFrom;
  if (!sel) return [];
  const out: string[] = [];
  const seen: Record<string, 1> = {};
  const add = (v: unknown) => {
    const k = String(v).toLowerCase();
    if (!seen[k]) {
      seen[k] = 1;
      out.push(String(v));
    }
  };
  const el = document.querySelector(sel);
  try {
    for (const v of el ? (JSON.parse(el.textContent ?? "[]") as unknown[]) : []) add(v);
  } catch {}
  for (const r of all<HTMLElement>(document, "[data-chip-input]"))
    if (r.dataset.suggestionsFrom === sel)
      for (const c of all<HTMLElement>(r, "[data-chip]")) add(c.dataset.label || c.dataset.chip);
  return out;
}

function close(root: Root) {
  const ul = root.querySelector<HTMLElement>(".chip-list");
  if (!ul) return;
  ul.hidden = true;
  ul.textContent = "";
  const i = text(root);
  i.setAttribute("aria-expanded", "false");
  i.removeAttribute("aria-activedescendant");
}

function open(root: Root) {
  const ul = root.querySelector<HTMLElement>(".chip-list");
  if (!ul) return;
  const input = text(root);
  const query = input.value.trim().toLowerCase();
  const own: string[] = [];
  for (const s of all<HTMLElement>(root, "[data-chip]")) {
    own.push((s.dataset.chip ?? "").toLowerCase());
    if (s.dataset.label) own.push(s.dataset.label.toLowerCase());
  }
  const hits = vocab(root)
    .filter((v) => {
      const l = v.toLowerCase();
      return own.indexOf(l) < 0 && l.indexOf(query) >= 0;
    })
    .slice(0, 8);
  ul.textContent = "";
  if (!hits.length || input.readOnly) {
    close(root);
    return;
  }
  hits.forEach((v, n) => {
    const li = document.createElement("li");
    li.id = `${ul.id}-${n}`;
    li.setAttribute("role", "option");
    li.setAttribute("aria-selected", "false");
    const a = document.createElement("a");
    a.textContent = v;
    li.appendChild(a);
    ul.appendChild(li);
  });
  ul.hidden = false;
  input.setAttribute("aria-expanded", "true");
  input.removeAttribute("aria-activedescendant");
}

function move(root: Root, dir: number) {
  const ul = q<HTMLElement>(root, ".chip-list");
  const input = text(root);
  if (ul.hidden) {
    open(root);
    if (ul.hidden) return;
  }
  const opts = Array.from(ul.children) as HTMLElement[];
  const cur = opts.findIndex((o) => o.getAttribute("aria-selected") === "true");
  const next = cur < 0 ? (dir > 0 ? 0 : opts.length - 1) : (cur + dir + opts.length) % opts.length;
  opts.forEach((o, n) => {
    o.setAttribute("aria-selected", n === next ? "true" : "false");
    (o.firstChild as HTMLElement).classList.toggle("menu-active", n === next);
  });
  input.setAttribute("aria-activedescendant", opts[next].id);
}

function add(root: Root, raw: string) {
  let value = raw.trim();
  if (!value) return;
  let preset: Preset | null = null;
  if (root.dataset.presets) {
    const lv = value.toLowerCase();
    preset =
      (JSON.parse(root.dataset.presets) as Preset[]).find(
        (p) => p.key === lv || p.label.toLowerCase() === lv,
      ) || null;
    if (preset) value = preset.key;
  }
  if (!preset && root.dataset.suggestionsFrom && !root.dataset.case) {
    const known = vocab(root).find((v) => v.toLowerCase() === value.toLowerCase());
    if (known) value = known;
  }
  let fresh: string | null = null;
  if (!preset && root.dataset.createFrom) {
    const df = document.querySelector<HTMLInputElement>(root.dataset.createFrom);
    fresh = value;
    value = df?.value ? `new:${df.value}:${value}` : `new:?:${value}`;
  }
  const ci = !root.dataset.case;
  const key = ci ? value.toLowerCase() : value;
  const exists = all<HTMLElement>(root, "[data-chip]").some(
    (s) => (ci ? (s.dataset.chip ?? "").toLowerCase() : s.dataset.chip) === key,
  );
  if (exists || all(root, "[data-chip]").length >= chipMax(root)) return;
  const chip = document.createElement("span");
  chip.className = `badge gap-1 pr-1 ${preset ? preset.badge : fresh ? "badge-outline border-dashed" : "badge-outline"}`;
  chip.dataset.chip = value;
  if (preset) chip.dataset.label = preset.label;
  else if (fresh) chip.dataset.label = fresh;
  chip.appendChild(document.createTextNode(preset ? preset.label : fresh || value));
  if (preset?.direction) {
    const dot = document.createElement("span");
    dot.className = `dir-dot inline-block size-2 rounded-full shrink-0 ${preset.direction === "income" ? "bg-success" : "bg-error"}`;
    dot.setAttribute("role", "img");
    const label =
      (preset.direction === "income" ? root.dataset.dirIncome : root.dataset.dirExpense) || "";
    dot.title = label;
    dot.setAttribute("aria-label", label);
    chip.appendChild(dot);
  }
  const rm = document.createElement("button");
  rm.type = "button";
  rm.className = root.dataset.chipClass ?? "chip-remove";
  rm.textContent = "×";
  rm.setAttribute("aria-label", root.dataset.removeLabel ?? "");
  chip.appendChild(rm);
  const h = document.createElement("input");
  h.type = "hidden";
  h.name = root.dataset.name ?? "";
  h.value = value;
  chip.appendChild(h);
  q(root, ".chip-box").insertBefore(chip, text(root));
  root.dispatchEvent(new CustomEvent("chip:change", { bubbles: true }));
}

function commit(input: HTMLInputElement) {
  const root = input.closest("[data-chip-input]") as Root;
  const parts = root.dataset.split ? input.value.split(",") : [input.value];
  for (const p of parts) add(root, p);
  input.value = "";
  refresh(root);
  close(root);
}

const refreshAll = () => {
  for (const r of all<HTMLElement>(document, "[data-chip-input]")) refresh(r);
};

if (!w.__chipInputBound) {
  w.__chipInputBound = true;
  w.chipAdd = add;
  w.chipRefresh = refresh;
  const body = document.body;
  body.addEventListener("keydown", (e) => {
    const input = closest(e, "[data-chip-input] .chip-text") as HTMLInputElement | null;
    if (!input) return;
    const root = input.closest("[data-chip-input]") as Root;
    const ul = root.querySelector<HTMLElement>(".chip-list");
    if (ul) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        move(root, e.key === "ArrowDown" ? 1 : -1);
        return;
      }
      if (e.key === "Escape" && !ul.hidden) {
        e.preventDefault();
        close(root);
        return;
      }
      const act = !ul.hidden && ul.querySelector("[aria-selected=true]");
      if ((e.key === "Enter" || e.key === "Tab") && act) {
        e.preventDefault();
        input.value = "";
        add(root, act.textContent ?? "");
        refresh(root);
        close(root);
        return;
      }
    }
    if (input.readOnly && e.key === "Enter") {
      e.preventDefault();
      return;
    }
    if (e.key === "Enter" || (e.key === "," && root.dataset.split)) {
      e.preventDefault();
      commit(input);
    }
  });
  body.addEventListener("mousedown", (e) => {
    if (closest(e, ".chip-list, .chip-preset")) e.preventDefault();
  });
  body.addEventListener("focusin", (e) => {
    const i = closest(e, "[data-chip-input] .chip-text");
    if (i) open(i.closest("[data-chip-input]") as Root);
  });
  body.addEventListener("focusout", (e) => {
    const r = closest(e, "[data-chip-input]") as Root | null;
    if (r) close(r);
  });
  body.addEventListener("click", (e) => {
    const pb = closest(e, ".chip-preset") as HTMLElement | null;
    if (pb) {
      const pr = pb.closest("[data-chip-input]") as Root;
      add(pr, pb.dataset.preset ?? "");
      refresh(pr);
      return;
    }
    const opt = closest(e, ".chip-list li") as HTMLElement | null;
    if (opt) {
      const r = opt.closest("[data-chip-input]") as Root;
      const ti = text(r);
      ti.value = "";
      add(r, opt.textContent ?? "");
      refresh(r);
      close(r);
      ti.focus();
      return;
    }
    const box = closest(e, ".chip-box");
    const rm = closest(e, ".chip-remove");
    if (box && !rm) q<HTMLInputElement>(box, ".chip-text").focus();
    if (!rm) return;
    const root = rm.closest("[data-chip-input]") as Root;
    rm.closest("[data-chip]")?.remove();
    refresh(root);
    root.dispatchEvent(new CustomEvent("chip:change", { bubbles: true }));
  });
  body.addEventListener(
    "submit",
    (e) => {
      for (const i of all<HTMLInputElement>(e.target as ParentNode, "[data-chip-input] .chip-text"))
        if (i.value.trim()) commit(i);
    },
    true,
  );
  body.addEventListener("input", (e) => {
    const ti = closest(e, "[data-chip-input] .chip-text");
    if (ti) open(ti.closest("[data-chip-input]") as Root);
    for (const r of all<HTMLElement>(document, "[data-chip-input][data-max-from]")) refresh(r);
  });
  // Per htmx nachgeladene Instanzen (Overlay) bekommen ihren Zähler/Preset-Zustand hier.
  body.addEventListener("htmx:load", refreshAll);
  document.addEventListener("DOMContentLoaded", refreshAll);
}
refreshAll();

export {};
