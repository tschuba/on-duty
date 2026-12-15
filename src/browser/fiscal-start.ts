// Ergänzt <FiscalStartPicker> (src/components/fiscal-start-picker.tsx): Markierung „Ende“ am letzten Tag des Geschäftsjahres,
// Monatsmarken „Beginn“/„Ende“, Klartext und – bei schmaler Breite – ein Monatsblatt mit Blättern statt der Jahresübersicht.
// Die Auswahl selbst sind native Radios (`input[name=start]`) und funktioniert auch ohne dieses Skript; das Monatsblatt
// schreibt nur in dieselben Radios.
import { cutoffFromStart } from "../lib/fiscal-start.js";

const END_CLASSES = ["ring-2", "ring-inset", "ring-primary", "text-primary", "font-bold"];
const SHEET_BELOW = 512; // px Containerbreite, wie `@lg` der Jahresübersicht
const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const DAY =
  "grid place-items-center text-sm rounded cursor-pointer min-h-10 pointer-coarse:min-h-11 hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-primary";
const pad = (n: number) => String(n).padStart(2, "0");

type State = { view: number; picking: boolean };
const states = new WeakMap<HTMLElement, State>();

function markers(
  root: HTMLElement,
): { sm: number; sd: number; em: number; ed: number; leap: boolean } | null {
  const checked = root.querySelector<HTMLInputElement>("input[name=start]:checked");
  if (!checked) return null;
  const cutoff = cutoffFromStart(checked.value);
  if (!cutoff) return null;
  const [sm, sd] = checked.value.split("-").map(Number);
  const leap = cutoff === "02-29";
  const [em, ed] = leap ? [2, 28] : cutoff.split("-").map(Number);
  return { sm, sd, em, ed, leap };
}

// Ergebnis in der Karte „Eigener Stichtag“ (Satz, Hinweis, „Ändern“); liegt außerhalb des Fieldsets.
const result = (root: HTMLElement): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-fs-for="${root.dataset.fsId ?? ""}"]`);

function setCollapsed(root: HTMLElement, collapsed: boolean): void {
  root.toggleAttribute("data-collapsed", collapsed);
  result(root)
    ?.querySelector<HTMLElement>("[data-fs-expand]")
    ?.classList.toggle("hidden", !collapsed);
}

function update(root: HTMLElement): void {
  const months = (root.dataset.months ?? "").split("|");
  const mk = markers(root);
  root
    .querySelectorAll<HTMLElement>(".fs-day")
    .forEach((el) => el.classList.remove(...END_CLASSES));
  root.querySelectorAll<HTMLElement>("[data-tag]").forEach((el) => (el.textContent = ""));
  const out = result(root);
  const summary = out?.querySelector<HTMLElement>("[data-fs-summary]");
  if (mk) {
    const end = root.querySelector<HTMLElement>(`.fs-day[data-m="${mk.em}"][data-d="${mk.ed}"]`);
    if (end && !end.querySelector("input:checked")) end.classList.add(...END_CLASSES);
    const tag = (m: number) => root.querySelector<HTMLElement>(`[data-month="${m}"] [data-tag]`);
    const begin = tag(mk.sm),
      endTag = tag(mk.em);
    if (mk.sm !== mk.em) {
      if (begin) begin.textContent = root.dataset.begin ?? "";
      if (endTag) endTag.textContent = root.dataset.end ?? "";
    }
    if (summary) {
      summary.textContent = (root.dataset.text ?? "")
        .replace("{start}", `${mk.sd}. ${months[mk.sm - 1]}`)
        .replace("{end}", `${mk.ed}. ${months[mk.em - 1]}`);
    }
  }
  out?.querySelector<HTMLElement>("[data-fs-hint]")?.classList.toggle("hidden", !mk?.leap);
  renderSheet(root);
}

// ── Monatsblatt (schmale Breite) ─────────────────────────────────────────────

function renderSheet(root: HTMLElement): void {
  const sheet = root.querySelector<HTMLElement>("[data-sheet]");
  if (!sheet || !root.hasAttribute("data-narrow")) return;
  const st = states.get(root) ?? { view: 1, picking: false };
  states.set(root, st);
  const months = (root.dataset.months ?? "").split("|");
  const mk = markers(root);
  const view = st.view;

  const head = `<div class="flex items-center justify-between mb-2">
    <button type="button" class="btn btn-outline btn-square" data-nav="-1" aria-label="${root.dataset.labelPrev ?? ""}">‹</button>
    <button type="button" class="btn btn-ghost font-semibold text-base" data-pick aria-expanded="${st.picking}" aria-label="${root.dataset.pickLabel ?? ""}">${months[view - 1]} ${st.picking ? "▴" : "▾"}</button>
    <button type="button" class="btn btn-outline btn-square" data-nav="1" aria-label="${root.dataset.labelNext ?? ""}">›</button></div>`;

  let body: string;
  if (st.picking) {
    body = `<div class="grid grid-cols-3 gap-2">${months.map((n, i) => `<button type="button" class="btn btn-sm btn-outline" data-month-pick="${i + 1}">${n.slice(0, 3)}</button>`).join("")}</div>`;
  } else {
    const cells: string[] = [];
    for (let d = 1; d <= DIM[view - 1]; d++) {
      const radio = root.querySelector<HTMLInputElement>(
        `input[name=start][value="${pad(view)}-${pad(d)}"]`,
      );
      const on = radio?.checked;
      const isEnd = mk && mk.em === view && mk.ed === d && !on;
      cells.push(
        `<button type="button" data-day="${d}" aria-pressed="${!!on}" class="${DAY} ${on ? "bg-primary text-primary-content font-bold" : ""} ${isEnd ? END_CLASSES.join(" ") : ""}" ${radio?.disabled ? "disabled" : ""}>${d}</button>`,
      );
    }
    const ghosts = (7 - (DIM[view - 1] % 7)) % 7;
    for (let i = 1; i <= ghosts; i++)
      cells.push(
        `<span class="grid place-items-center text-sm rounded bg-base-200 opacity-45 min-h-10" aria-hidden="true">${i}</span>`,
      );
    body = `<div class="grid grid-cols-7 gap-0.5" role="group" aria-label="${months[view - 1]}">${cells.join("")}</div>`;
  }

  // Sprunglink, wenn die Auswahl in einem anderen Monat liegt als der angezeigte.
  const jump =
    mk && mk.sm !== view && !st.picking
      ? `<button type="button" class="link link-primary text-sm mt-2" data-jump>${(root.dataset.jump ?? "").replace("{start}", `${mk.sd}. ${months[mk.sm - 1]}`)}</button>`
      : "";
  sheet.innerHTML = head + body + jump;
}

function onSheetClick(root: HTMLElement, sheet: HTMLElement, target: Element): void {
  const st = states.get(root) ?? { view: 1, picking: false };
  states.set(root, st);
  // Nur Elemente im Blatt auswerten; closest() dürfte sonst Attribute des Wurzelelements treffen.
  const inSheet = <T extends HTMLElement>(sel: string): T | null => {
    const el = target.closest<T>(sel);
    return el && sheet.contains(el) ? el : null;
  };
  const nav = inSheet<HTMLElement>("[data-nav]");
  if (nav) {
    st.view = ((st.view - 1 + Number(nav.dataset.nav) + 12) % 12) + 1;
    st.picking = false;
    return renderSheet(root);
  }
  if (inSheet("[data-pick]")) {
    st.picking = !st.picking;
    return renderSheet(root);
  }
  const mp = inSheet<HTMLElement>("[data-month-pick]");
  if (mp) {
    st.view = Number(mp.dataset.monthPick);
    st.picking = false;
    return renderSheet(root);
  }
  if (inSheet("[data-jump]")) {
    const mk = markers(root);
    if (mk) st.view = mk.sm;
    return renderSheet(root);
  }
  const day = inSheet<HTMLElement>("[data-day]");
  if (day) {
    const radio = root.querySelector<HTMLInputElement>(
      `input[name=start][value="${pad(st.view)}-${pad(Number(day.dataset.day))}"]`,
    );
    if (radio && !radio.disabled) {
      radio.checked = true;
      radio.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
}

// ── Anbindung ────────────────────────────────────────────────────────────────

function setup(root: HTMLElement): void {
  if (root.dataset.fsReady) return;
  root.dataset.fsReady = "1";
  const mk = markers(root);
  states.set(root, { view: mk?.sm ?? 1, picking: false });
  // Mit gespeicherter Auswahl startet der Kalender eingeklappt; ohne Skript bleibt er offen.
  const checked = root.querySelector<HTMLInputElement>("input[name=start]:checked");
  setCollapsed(root, !!checked && !checked.disabled);
  const box = root.querySelector<HTMLElement>(".\\@container");
  const apply = () => {
    const w = box?.getBoundingClientRect().width ?? 0;
    // Im verborgenen Dialog ist die Breite 0: dann nichts ändern, sonst springt die Ansicht beim Öffnen.
    if (!w) return;
    const narrow = w < SHEET_BELOW;
    if (narrow === root.hasAttribute("data-narrow")) return;
    root.toggleAttribute("data-narrow", narrow);
    update(root);
  };
  if (box) new ResizeObserver(apply).observe(box);
  const sheet = root.querySelector<HTMLElement>("[data-sheet]");
  if (sheet) sheet.addEventListener("click", (e) => onSheetClick(root, sheet, e.target as Element));
  root.addEventListener("click", (e) => {
    // Nur nach Maus/Tipp einklappen (detail > 0); Pfeiltasten wechseln die Radios, ohne zu klicken.
    if (
      e.detail > 0 &&
      (e.target as Element).closest(".fs-day, [data-day]") &&
      root.querySelector("input[name=start]:checked")
    ) {
      setCollapsed(root, true);
      result(root)?.querySelector<HTMLElement>("[data-fs-expand]")?.focus();
    }
  });
  update(root);
  apply();
}

const roots = (): HTMLElement[] =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-fiscal-start]"));
document.addEventListener("click", (e) => {
  const btn = (e.target as Element).closest?.<HTMLElement>("[data-fs-expand]");
  const id = btn?.closest<HTMLElement>("[data-fs-for]")?.dataset.fsFor;
  const root = roots().find((r) => r.dataset.fsId === id);
  if (!root) return;
  setCollapsed(root, false);
  (
    root.querySelector<HTMLElement>("[data-day][aria-pressed=true]") ??
    root.querySelector<HTMLElement>("input[name=start]:checked")
  )?.focus();
});
document.addEventListener("change", (e) => {
  const root = (e.target as Element).closest?.<HTMLElement>("[data-fiscal-start]");
  if (root) update(root);
});
const init = () => roots().forEach(setup);
init();
document.addEventListener("htmx:load", init);
