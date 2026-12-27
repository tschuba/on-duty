// Hover-/Klick-Popover für RolePopover (src/components/role-popover.tsx) und StatusReasonPopover
// (src/components/status-reason-popover.tsx). Delegiert am document, damit auch per htmx nachgeladene Zeilen funktionieren.

// ── RolePopover: Hover und Fokus blenden das Popover ein und aus ──────────────
const roleToggle = (e: Event, show: boolean) => {
  const target = e.target as Element | null;
  const trigger = target?.closest?.<HTMLElement>("[data-role-popover]");
  const pop = trigger && document.getElementById(trigger.dataset.rolePopover ?? "");
  if (!pop) return;
  if (show) pop.showPopover();
  else if (pop.matches(":popover-open")) pop.hidePopover();
};
document.addEventListener("mouseover", (e) => roleToggle(e, true));
document.addEventListener("mouseout", (e) => roleToggle(e, false));
document.addEventListener("focusin", (e) => roleToggle(e, true));
document.addEventListener("focusout", (e) => roleToggle(e, false));

// ── StatusReasonPopover: Hover (nur Maus) blendet ein/aus, Klick heftet an bzw. löst; Esc/Klick daneben schließt ──
type Pair = { b: HTMLElement; p: HTMLElement };

const pairOf = (el: Element | null): Pair | null => {
  const b = el?.closest?.<HTMLElement>("[data-status-reason]");
  const p = b && document.getElementById(b.dataset.statusReason ?? "");
  return b && p ? { b, p } : null;
};
const wrapOf = (el: Element | null) => el?.closest?.("[data-status-reason-wrap]") ?? null;
const show = (x: Pair) => {
  x.p.showPopover();
  x.b.setAttribute("aria-expanded", "true");
};
const hide = (x: Pair) => {
  if (x.p.matches(":popover-open")) x.p.hidePopover();
  x.b.setAttribute("aria-expanded", "false");
  x.b.dataset.pinned = "";
};
const hoverPair = (e: PointerEvent): Pair | null => {
  const w = wrapOf(e.target as Element);
  if (e.pointerType !== "mouse" || !w || w.contains(e.relatedTarget as Node | null)) return null;
  return pairOf(w.querySelector("[data-status-reason]"));
};

document.addEventListener("pointerover", (e) => {
  const x = hoverPair(e);
  if (x) show(x);
});
document.addEventListener("pointerout", (e) => {
  const x = hoverPair(e);
  if (x && !x.b.dataset.pinned) hide(x);
});
document.addEventListener("click", (e) => {
  const target = e.target as Element;
  const a = target.closest?.<HTMLAnchorElement>(".status-reason-popover a");
  if (a && !matchMedia("(display-mode: standalone)").matches) {
    a.target = "_blank";
    a.rel = "noopener";
  }
  const x = pairOf(target);
  if (x && target.closest("button")) {
    if (x.b.dataset.pinned) hide(x);
    else {
      x.b.dataset.pinned = "1";
      show(x);
    }
    return;
  }
  for (const b of document.querySelectorAll<HTMLElement>('[data-status-reason][data-pinned="1"]')) {
    if (!wrapOf(target) || wrapOf(target) !== wrapOf(b)) {
      const y = pairOf(b);
      if (y) hide(y);
    }
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  for (const b of document.querySelectorAll<HTMLElement>("[data-status-reason]")) {
    const y = pairOf(b);
    if (y) hide(y);
  }
});

export {};
