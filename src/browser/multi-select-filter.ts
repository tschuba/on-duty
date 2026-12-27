// MultiSelectFilter (src/components/multi-select-filter.tsx): Popover-Panel mit Checkboxen/Radios.
// Delegiert am document (Capture für `toggle`), bindet nur einmal, funktioniert auch für per htmx nachgeladene Filter.
const w = window as unknown as { __msf?: boolean };

const q = <T extends Element>(el: ParentNode, s: string) => Array.from(el.querySelectorAll<T>(s));
const closest = (e: Event, sel: string) => (e.target as Element | null)?.closest?.(sel) ?? null;

if (!w.__msf) {
  w.__msf = true;
  document.addEventListener(
    "toggle",
    (e) => {
      const p = e.target as HTMLElement;
      const root = p.closest?.(".msf") as HTMLElement | null;
      if (!root) return;
      if ((e as ToggleEvent).newState === "open") {
        const r = (root.querySelector("button") as HTMLElement).getBoundingClientRect();
        p.style.position = "fixed";
        p.style.inset = "auto";
        p.style.top = `${r.bottom + 4}px`;
        p.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - p.offsetWidth - 4))}px`;
        return;
      }
      if (root.dataset.msfSingle) return;
      if (!root.dataset.msfAuto) {
        const form = root.closest("form");
        if (
          form &&
          q<HTMLInputElement>(p, "input[type=checkbox]").some((c) => c.checked !== c.defaultChecked)
        )
          form.requestSubmit();
        return;
      }
      const param = root.dataset.msfParam ?? "";
      const next = q<HTMLInputElement>(p, "input[type=checkbox]:checked").map((c) => c.value);
      const params = new URLSearchParams(window.location.search);
      const cur = params.getAll(param);
      if (cur.slice().sort().join("\n") === next.slice().sort().join("\n")) return;
      params.delete(param);
      for (const v of next) params.append(param, v);
      if (params.has("page")) params.set("page", "1");
      window.location.search = params.toString();
    },
    true,
  );
  document.addEventListener("click", (e) => {
    const b = closest(e, "[data-msf-reset]");
    const panel = b?.closest(".msf-panel");
    if (panel)
      for (const c of q<HTMLInputElement>(panel, "input[type=checkbox]")) c.checked = false;
  });
  document.addEventListener("input", (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.matches?.("[data-msf-search]")) return;
    const v = t.value.toLowerCase();
    const panel = t.closest(".msf-panel") as HTMLElement;
    for (const li of q<HTMLElement>(panel, "li[data-title]"))
      li.hidden = !(li.dataset.title ?? "").includes(v);
  });
  document.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    if (!t.matches?.("[data-msf-radio]")) return;
    const root = t.closest(".msf") as HTMLElement;
    const h = root.querySelector("input[type=hidden]") as HTMLInputElement;
    h.value = t.value;
    for (const r of q<HTMLInputElement>(root, "[data-msf-radio]")) r.checked = r === t;
    (root.querySelector("[data-msf-label]") as HTMLElement).textContent =
      (t.closest("label") as HTMLElement).querySelector("span")?.textContent ?? "";
    (t.closest(".msf-panel") as HTMLElement).hidePopover();
    h.dispatchEvent(new Event("change", { bubbles: true }));
  });
  document.addEventListener("keydown", (e) => {
    const cb = closest(
      e,
      ".msf-panel input[type=checkbox], .msf-panel input[type=radio]",
    ) as HTMLInputElement | null;
    if (!cb) return;
    const panel = cb.closest(".msf-panel") as HTMLElement;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const vis = q<HTMLInputElement>(
        panel,
        "li:not([hidden]) input[type=checkbox], li:not([hidden]) input[type=radio]",
      ).filter((c) => c.offsetParent !== null);
      const n = vis.indexOf(cb) + (e.key === "ArrowDown" ? 1 : -1);
      if (n >= 0 && n < vis.length) vis[n].focus();
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (cb.type === "radio") cb.click();
      else panel.hidePopover();
    }
  });
}

export {};
