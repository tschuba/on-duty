// Globale Suche: Kürzel (Strg/Cmd+K, /), Pfeiltasten und Enter, Seitensuche ([data-page-search]),
// Filterdialog ([data-page-filter]). Unter 2 Zeichen keine Anfrage, nur Hinweis (Server).
// Alles am document delegiert, Elemente werden bei Bedarf gesucht; so greift es auch nach einer
// htmx-Verlaufswiederherstellung (neues DOM).
const lg = matchMedia("(min-width: 640px)");
const byId = (id: string) => document.getElementById(id);
const dlg = () => byId("gs-dialog") as HTMLDialogElement | null;
const inputs = () => [byId("gs-input"), byId("gs-input-m")] as HTMLInputElement[];
const res = (i: HTMLInputElement) =>
  byId(i.id === "gs-input" ? "gs-results" : "gs-results-m") as HTMLElement;
const ps = () => document.querySelector<HTMLInputElement>("[data-page-search]");
const pc = () => document.querySelector<HTMLAnchorElement>("[data-page-chip]");
const fd = () => document.querySelector<HTMLDialogElement>("[data-page-filter]");
const q = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => [
  ...r.querySelectorAll<T>(s),
];
const isGsInput = (t: EventTarget | null): t is HTMLInputElement =>
  t instanceof HTMLInputElement && (t.id === "gs-input" || t.id === "gs-input-m");

function sync() {
  const p = ps();
  const chip = pc();
  for (const e of q("[data-gs-pageico]")) e.classList.toggle("hidden", !p);
  for (const e of q("[data-gs-globalico]")) e.classList.toggle("hidden", !!p);
  for (const i of inputs()) {
    const label = i.closest("label");
    const c = label?.querySelector<HTMLAnchorElement>("[data-gs-chip]");
    if (c) {
      c.classList.toggle("hidden", !chip);
      if (chip) {
        c.href = chip.href;
        const t = c.querySelector("[data-gs-chip-t]");
        if (t) t.textContent = chip.textContent;
      }
    }
    const b = label?.querySelector<HTMLElement>("[data-gs-pageico]");
    if (!b) continue;
    const on = !!p && p.value !== "" && i.value === p.value;
    b.toggleAttribute("data-on", on);
    b.tabIndex = on ? 0 : -1;
    b.title = (on ? b.dataset.reset : b.dataset.idle) ?? "";
  }
}

// Seiten ohne Formular (client) filtern selbst: nur ein input-Event auslösen.
function go(v: string) {
  const p = ps();
  if (!p) return;
  p.value = v;
  if (!p.hasAttribute("data-client")) p.form?.requestSubmit();
  else {
    p.dispatchEvent(new Event("input", { bubbles: true }));
    const d = dlg();
    if (d?.open) d.close();
    else inputs()[0].blur();
    sync();
  }
}

function pre(i: HTMLInputElement) {
  const p = ps();
  i.value = p ? p.value : "";
  if (i.value) i.dataset.gsPre = i.value;
  else delete i.dataset.gsPre;
}

function entry(i: HTMLInputElement) {
  const p = ps();
  const r = res(i);
  for (const a of q("[data-gs-page]", r)) a.remove();
  const v = i.value.trim();
  if (!p || !v || i.dataset.gsPre === v) return;
  for (const a of q("[data-gs-item]", r)) a.setAttribute("aria-selected", "false");
  const a = document.createElement("a");
  a.href = "#";
  a.setAttribute("role", "option");
  a.setAttribute("data-gs-item", "");
  a.setAttribute("data-gs-page", "");
  a.setAttribute("aria-selected", "true");
  a.className = "flex items-center gap-2 px-3 py-1.5 hover:bg-base-300 aria-selected:bg-base-300";
  const ic = document.createElement("span");
  ic.className = "icon-[tabler--search] h-5 w-5 shrink-0";
  const t = document.createElement("span");
  t.className = "flex-1 truncate";
  t.textContent = `${inputs()[0].dataset.pageText}: \u00ab${v}\u00bb`;
  const l = document.createElement("span");
  l.className = "text-sm opacity-60";
  l.textContent = p.dataset.label ?? "";
  a.append(ic, t, l);
  r.insertBefore(a, r.firstChild);
}

const toggle = () => {
  const d = dlg();
  const [main, mobile] = inputs();
  if (!d || !main) return;
  if (lg.matches) {
    if (document.activeElement === main) main.blur();
    else main.focus();
  } else if (d.open) d.close();
  else {
    d.showModal();
    mobile.focus();
  }
};

function onInputKeydown(i: HTMLInputElement, e: KeyboardEvent) {
  const r = res(i);
  const it = q("[data-gs-item]", r);
  const cur = it.findIndex((a) => a.getAttribute("aria-selected") === "true");
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!it.length) return;
    e.preventDefault();
    const n = (cur + (e.key === "ArrowDown" ? 1 : -1) + it.length) % it.length;
    it.forEach((a, k) => {
      a.setAttribute("aria-selected", k === n ? "true" : "false");
    });
    it[n].scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter" && it[cur]) {
    e.preventDefault();
    it[cur].click();
  } else if (e.key === "Escape" && i === inputs()[0]) {
    i.value = "";
    delete i.dataset.gsPre;
    r.innerHTML = "";
    i.blur();
    sync();
  }
}

// Anfangszustand der Navbar-Elemente (Mac-Kürzel, Seitenchip, Filterknopf); auch nach Verlaufswiederherstellung.
function setup() {
  if (!dlg() || !inputs()[0]) return;
  if (/Mac|iPhone|iPad/.test(navigator.platform))
    for (const k of q("[data-gs-mod]")) k.textContent = "\u2318 K";
  const p = ps();
  if (p) for (const i of inputs()) pre(i);
  sync();
  if (pc() || p?.value)
    for (const d of q("[data-gs-sbtn]")) {
      d.classList.add("btn-soft", "btn-primary");
      d.querySelector("[data-gs-sdot]")?.classList.remove("hidden");
    }
  const f = fd();
  if (f) {
    const n = +(f.dataset.count ?? 0) || 0;
    for (const b of q("[data-gs-filter]")) {
      b.classList.remove("hidden");
      b.classList.toggle("btn-ghost", !n);
      b.classList.toggle("btn-soft", n > 0);
      b.classList.toggle("btn-primary", n > 0);
      const c = b.querySelector("[data-gs-fcount]");
      if (c) {
        c.textContent = String(n);
        c.classList.toggle("hidden", !n);
      }
    }
  }
}

export function initGlobalSearch() {
  setup();
  document.addEventListener("htmx:historyRestore", setup);

  document.addEventListener("keydown", (e) => {
    if (!dlg()) return;
    if (isGsInput(e.target)) onInputKeydown(e.target, e);
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      toggle();
      return;
    }
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const a = document.activeElement as HTMLElement | null;
      if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable)) return;
      e.preventDefault();
      if (lg.matches) inputs()[0].focus();
      else toggle();
    }
  });
  document.addEventListener("input", (e) => {
    const i = e.target;
    if (!isGsInput(i)) return;
    delete i.dataset.gsPre;
    const p = ps();
    if (p?.hasAttribute("data-client") && p.value && i.value !== p.value) go("");
    entry(i);
    sync();
  });
  document.addEventListener("focusin", (e) => {
    if (isGsInput(e.target)) entry(e.target);
  });
  // Vorbelegter Seitenbegriff löst keine globale Suche aus (Fokus-Trigger).
  document.addEventListener("htmx:configRequest", (e) => {
    const el = (e as CustomEvent<{ elt: HTMLInputElement }>).detail.elt;
    if (el.dataset && el.dataset.gsPre !== undefined && el.dataset.gsPre === el.value)
      e.preventDefault();
  });
  document.addEventListener("htmx:afterSwap", (e) => {
    const t = (e as CustomEvent<{ target: Element }>).detail.target;
    if (!dlg()) return;
    for (const i of inputs()) if (t === res(i)) entry(i);
  });
  // close bubbelt nicht: in der Capture-Phase abgreifen.
  document.addEventListener(
    "close",
    (e) => {
      if ((e.target as Element | null)?.id !== "gs-dialog") return;
      pre(inputs()[1]);
      sync();
      const r = byId("gs-results-m");
      if (r) r.innerHTML = "";
    },
    true,
  );
  document.addEventListener("click", (e) => {
    const t = e.target as Element | null;
    if (!t?.closest || !dlg()) return;
    if (t.closest("[data-gs-sbtn]")) {
      toggle();
      return;
    }
    const p = ps();
    const a = t.closest("[data-gs-page]");
    if (a && p) {
      e.preventDefault();
      const i = inputs().find((x) => res(x).contains(a));
      go(i?.value.trim() ?? "");
      return;
    }
    if (p && t.closest("[data-gs-pageico][data-on]")) {
      e.preventDefault();
      for (const x of inputs()) {
        x.value = "";
        delete x.dataset.gsPre;
      }
      go("");
      return;
    }
    if (fd() && t.closest("[data-gs-filter]")) fd()?.showModal();
  });
}
