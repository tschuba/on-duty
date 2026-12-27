// Seitenweite Helfer des Layouts: Toast + Flash-Cookie, Verwerfen-Button, Link-Gedächtnis,
// Pflichtstern für Floating Labels, draft-clear-Cookie.
import { initGlobalSearch } from "./global-search.js";
import { initNavMenu } from "./nav-menu.js";

type ToastType = "error" | "info" | "success" | undefined;

function showToast(message: string, type?: ToastType) {
  const el = document.createElement("div");
  el.className = `alert ${type === "error" ? "alert-error" : type === "info" ? "alert-info" : "alert-success"} shadow-lg`;
  el.textContent = message;
  const isError = type === "error";
  if (isError) el.setAttribute("role", "alert");
  document.getElementById("toast-container")?.appendChild(el);
  // Fehler bleiben länger; Timer pausiert bei Hover/Fokus, Klick schließt.
  const ms = isError ? 10000 : 3000;
  let timer = setTimeout(() => el.remove(), ms);
  const pause = () => clearTimeout(timer);
  const resume = () => {
    timer = setTimeout(() => el.remove(), ms);
  };
  el.tabIndex = 0;
  el.addEventListener("mouseenter", pause);
  el.addEventListener("mouseleave", resume);
  el.addEventListener("focusin", pause);
  el.addEventListener("focusout", resume);
  el.addEventListener("click", () => {
    pause();
    el.remove();
  });
}

function initToast() {
  (window as unknown as { showToast: typeof showToast }).showToast = showToast;
  document.body.addEventListener("showToast", (e) => {
    const d = (e as CustomEvent<{ message: string; type?: ToastType }>).detail;
    showToast(d.message, d.type);
  });
  const flash = document.cookie.split(";").find((c) => c.trim().startsWith("flash="));
  if (flash) {
    try {
      const { message, type } = JSON.parse(decodeURIComponent(flash.split("=").slice(1).join("=")));
      document.cookie = "flash=; Max-Age=0; path=/";
      showToast(message, type);
    } catch {}
  }
}

// Verwerfen-Button nur bei ungespeicherten Änderungen zeigen
const toggleDiscard = (f: HTMLFormElement | null, show: boolean) => {
  if (f?.id)
    for (const b of document.querySelectorAll(`[data-discard="${f.id}"]`))
      b.classList.toggle("hidden", !show);
};
// Geändert = ein Feld weicht vom Ausgangswert (defaultValue/defaultChecked) ab; manuelles Zurücksetzen gilt als unverändert
const isDirty = (f: HTMLFormElement) =>
  (
    [...f.elements] as unknown as Array<HTMLInputElement & { options?: HTMLOptionsCollection }>
  ).some((el) =>
    el.type === "checkbox" || el.type === "radio"
      ? el.checked !== el.defaultChecked
      : el.tagName === "SELECT"
        ? [...(el.options ?? [])].some((o) => o.selected !== o.defaultSelected)
        : el.type !== "file" && "defaultValue" in el && el.value !== el.defaultValue,
  );

function initDiscard() {
  const sync = (e: Event) => {
    const f = (e.target as HTMLInputElement | null)?.form;
    if (f) toggleDiscard(f, isDirty(f));
  };
  document.addEventListener("input", sync);
  document.addEventListener("change", sync);
  document.addEventListener("reset", (e) => toggleDiscard(e.target as HTMLFormElement, false));
}

const closest = (e: Event, sel: string) => {
  const t = e.target as Element | null;
  return (t?.closest?.(sel) ?? null) as HTMLAnchorElement | null;
};

function initLinkMemory() {
  // Listenfilter pro Pfad merken; Zurück-Links (data-keep-filter) auf die nackte Liste bekommen ihn wieder angehängt
  const saveFilter = () => {
    try {
      if (document.querySelector(".filter-bar, [data-page-search], [data-page-filter]"))
        sessionStorage.setItem(`filter:${location.pathname}`, location.search);
    } catch {}
  };
  saveFilter();
  document.body.addEventListener("htmx:afterSettle", saveFilter);
  document.addEventListener(
    "click",
    (e) => {
      const a = closest(e, "a[data-keep-filter]");
      if (
        !a ||
        a.search ||
        a.origin !== location.origin ||
        a.pathname === location.pathname ||
        e.defaultPrevented
      )
        return;
      try {
        const s = sessionStorage.getItem(`filter:${a.pathname}`);
        if (s) a.search = s;
      } catch {}
    },
    true,
  );
  // Links mit data-return merken die aktuelle Seite (?returnTo=), damit die Zielseite dorthin zurückführen kann
  document.addEventListener(
    "click",
    (e) => {
      const a = closest(e, "a[data-return]");
      if (!a || a.origin !== location.origin || e.defaultPrevented) return;
      const q = new URLSearchParams(a.search);
      if (q.has("returnTo")) return;
      q.set("returnTo", location.pathname + location.search);
      a.search = q.toString();
    },
    true,
  );
  // Hilfe-Links merken die Ursprungsseite (?from=), damit die Hilfe dorthin zurückführen kann (PWA ohne Browser-Zurück)
  document.addEventListener(
    "click",
    (e) => {
      const a = closest(e, 'a[href^="/help/"]');
      if (
        !a ||
        a.origin !== location.origin ||
        location.pathname.startsWith("/help") ||
        e.defaultPrevented
      )
        return;
      const q = new URLSearchParams(a.search);
      if (q.has("from")) return;
      q.set("from", location.pathname + location.search);
      a.search = q.toString();
    },
    true,
  );
}

// Pflichtfelder mit Floating Label: der Placeholder ist das einzige sichtbare Label; ein Overlay
// (unsichtbarer Placeholder-Text + roter Stern) markiert sie auch im leeren Zustand (auch nach htmx-Swaps).
function addStars(root: ParentNode) {
  root
    .querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
      ".floating-label :is(input,textarea)[placeholder]:not([data-star])",
    )
    .forEach((e) => {
      if (!e.required && !e.closest("[data-required]")) return;
      e.dataset.star = "1";
      const s = document.createElement("b");
      const i = document.createElement("i");
      s.className = "req-star";
      s.setAttribute("aria-hidden", "true");
      i.textContent = e.placeholder;
      s.append(i, "*");
      e.after(s);
      const u = () => {
        const c = getComputedStyle(e);
        const t = e.tagName === "TEXTAREA";
        s.style.font = c.font;
        s.style.left = `${e.offsetLeft + parseFloat(c.borderLeftWidth) + parseFloat(c.paddingLeft)}px`;
        s.style.top = `${e.offsetTop + (t ? parseFloat(c.borderTopWidth) + parseFloat(c.paddingTop) : 0)}px`;
        s.style.height = t ? "auto" : `${e.offsetHeight}px`;
        s.style.alignItems = t ? "flex-start" : "center";
      };
      u();
      new ResizeObserver(u).observe(e);
    });
}

function initStars() {
  addStars(document);
  document.addEventListener("htmx:load", (e) => addStars(e.target as ParentNode));
}

function clearDraft() {
  const m = document.cookie.match(/(?:^|; )draft-clear=([^;]*)/);
  if (m) {
    localStorage.removeItem(`member-draft:${decodeURIComponent(m[1])}`);
    document.cookie = "draft-clear=; Max-Age=0; path=/";
  }
}

// Nach einem htmx-Verlaufswiederherstellen (hx-push-url) läuft das Skript nicht erneut,
// der Guard schützt trotzdem vor doppelten Listenern.
if (document.body.dataset.layoutInit !== "1") {
  document.body.dataset.layoutInit = "1";
  initToast();
  initDiscard();
  initLinkMemory();
  initStars();
  clearDraft();
  initNavMenu();
  initGlobalSearch();
}
