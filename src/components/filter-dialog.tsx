import type { Child } from "hono/jsx";
import { t } from "../i18n/index.js";
import { Icon } from "./icon.js";
import type { FilterOption } from "./multi-select-filter.js";

type Base = { param: string; title: string; selected: string[]; defaults?: string[] };
// chips: Checkbox-Buttons (daisyUI `filter`; `minOne`: wird das letzte gewählte Chip abgewählt, werden die übrigen gewählt, Standard = alle gewählt); list: durchsuchbare Mehrfachliste; toggle: einzelnes Flag (Wert `value`, Standard "1");
// mehrere toggles mit gleichem `param` bilden zusammen eine Gruppe (je mit der vollen `selected`-Liste).
export type FilterSection =
  | (Base & {
      type: "chips";
      options: FilterOption[];
      help?: { href: string; label: string };
      minOne?: boolean;
    })
  | (Base & {
      type: "list";
      options: FilterOption[];
      compact?: boolean;
      unused?: { label: string; storageKey: string };
    })
  | (Base & { type: "toggle"; value?: string })
  // chips mit `color` an allen Optionen (CSS-Farbe, z. B. var(--color-info)) und `icon`: Karten (schmal) bzw. Segmentleiste (breit).
  // custom: `half` = halbe Breite ab md (zwei nebeneinander), `last` = auf kleinen Schirmen ans Ende.
  // select: Einzelauswahl (Wert "" = alle); custom: eigener Inhalt (z. B. QuickRangeFilter bare), `selected` nicht leer = aktiv.
  | (Base & { type: "select"; options: FilterOption[]; allLabel: string })
  | (Base & { type: "custom"; node: Child; half?: boolean; last?: boolean });
export type QuickFilter = { label: string; values: Record<string, string[]> };

type Props = {
  id: string;
  hidden: [string, string][];
  labels: {
    button: string;
    title: string;
    quick?: string;
    apply: string;
    close: string;
    reset: string;
    searchPlaceholder: string;
    noResults: string;
  };
  sections: FilterSection[];
  quick?: QuickFilter[];
  // true: kein eigener Button, die Navbar (global-search.tsx) öffnet den Dialog über data-page-filter.
  navbar?: boolean;
};

// Allgemeine Beschriftungen für Dialoge, die die Navbar öffnet (ohne Schnellfilter).
export const navFilterLabels = (): Props["labels"] => ({
  button: t("search.filter"),
  title: t("search.filter"),
  apply: t("common.apply"),
  close: t("common.cancel"),
  reset: t("common.reset"),
  searchPlaceholder: t("common.searchPlaceholder"),
  noResults: t("common.nav.noResults"),
});

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((v) => b.includes(v));

// Ein Dialog statt mehrerer Dropdowns: ein GET-Formular, "Anwenden" sendet alles auf einmal; Schnellfilter setzen nur die Felder, gesendet wird erst mit „Anwenden“.
// Die Komponente kennt keine Fachbegriffe, Parameternamen kommen aus den Abschnitten.
export function FilterDialog({ id, hidden, labels, sections, quick = [], navbar }: Props) {
  const active = new Set(
    sections.filter((s) => !sameSet(s.selected, s.defaults ?? [])).map((s) => s.param),
  ).size;
  const formId = `${id}-form`;
  const extra = sections.some((s) => s.type === "custom" && !s.defaults && s.selected.length > 0);
  const def = Object.fromEntries(
    sections
      .filter((s) => s.type !== "custom" || s.defaults)
      .map((s) => [s.param, s.defaults ?? []]),
  );
  const lists = sections.filter((s) => s.type === "list");
  const multiList = lists.length > 1;
  const unusedKeys = Object.fromEntries(
    lists.flatMap((s) => (s.type === "list" && s.unused ? [[s.param, s.unused.storageKey]] : [])),
  );

  const chips = (s: FilterSection & { type: "chips" }) => (
    <fieldset data-fd-min1={s.minOne ? s.param : undefined}>
      <legend class="text-xs font-semibold uppercase tracking-wide text-base-content/60 mb-2">
        {s.title}
      </legend>
      <div class="filter gap-y-1">
        {s.options.map((o) => (
          <input
            class={`btn btn-sm rounded-full${o.tone ? ` btn-outline ${o.tone}` : ""}`}
            type="checkbox"
            name={s.param}
            value={o.value}
            aria-label={o.label}
            checked={s.selected.includes(o.value)}
          />
        ))}
      </div>
      {s.help && (
        <a
          href={s.help.href}
          class="link link-hover text-xs opacity-70 inline-flex items-center gap-1 mt-1"
        >
          <Icon name="icon-[tabler--help]" class="w-4 h-4" />
          {s.help.label}
        </a>
      )}
    </fieldset>
  );
  const cards = (s: FilterSection & { type: "chips" }) => (
    <fieldset class="w-full" data-fd-min1={s.minOne ? s.param : undefined}>
      <legend class="text-xs font-semibold uppercase tracking-wide text-base-content/60 mb-2">
        {s.title}
      </legend>
      <div class="flex flex-col gap-2 @lg:flex-row @lg:gap-0 @lg:overflow-hidden @lg:rounded-field @lg:border-[1.5px] @lg:border-base-300">
        {s.options.map((o) => (
          <label
            style={`--c:${o.color}`}
            class="group flex flex-1 cursor-pointer select-none items-center gap-3 rounded-box border-[1.5px] border-base-300 bg-base-100 px-3 py-2 text-base-content/60 pointer-coarse:min-h-11 has-checked:border-(--c) has-checked:bg-[color-mix(in_oklab,var(--c)_10%,var(--color-base-100))] has-checked:text-base-content has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary @lg:flex-col @lg:justify-center @lg:gap-1 @lg:rounded-none @lg:border-0 @lg:border-r @lg:border-r-base-300 @lg:py-3 @lg:last:border-r-0 @lg:has-checked:bg-[color-mix(in_oklab,var(--c)_14%,var(--color-base-100))] @lg:has-checked:text-[color-mix(in_oklab,var(--c)_60%,var(--color-base-content))] @lg:has-checked:shadow-[inset_0_-3px_0_var(--c)]"
          >
            <input
              type="checkbox"
              class="sr-only"
              name={s.param}
              value={o.value}
              checked={s.selected.includes(o.value)}
            />
            {o.icon && (
              <span class="grid size-9 place-items-center rounded-full bg-base-200 opacity-60 group-has-checked:bg-(--c) group-has-checked:text-white group-has-checked:opacity-100 @lg:size-auto @lg:bg-transparent @lg:opacity-100 @lg:group-has-checked:bg-transparent @lg:group-has-checked:text-[color-mix(in_oklab,var(--c)_60%,var(--color-base-content))]">
                <Icon name={o.icon} class="h-5 w-5 @lg:h-6 @lg:w-6" />
              </span>
            )}
            <span class="text-sm font-semibold">{o.label}</span>
            <span class="ml-auto grid size-5 place-items-center rounded-full border-[1.5px] border-base-300 text-transparent group-has-checked:border-(--c) group-has-checked:bg-(--c) group-has-checked:text-white @lg:hidden">
              <Icon name="icon-[tabler--check]" class="h-3.5 w-3.5" />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
  const list = (s: FilterSection & { type: "list" }) => (
    <section
      data-fd-list={s.param}
      class={`border border-base-300 rounded-box p-3${multiList ? "" : " md:col-span-2"}`}
    >
      <h4 class="text-xs font-semibold uppercase tracking-wide text-base-content/60 mb-3 flex items-center gap-2">
        {s.title}
        <span class="badge badge-primary badge-sm" data-fd-count hidden={s.selected.length === 0}>
          {s.selected.length}
        </span>
      </h4>
      <label class="input flex items-center gap-2 w-full mb-2">
        <Icon name="icon-[tabler--search]" class="w-4 h-4 opacity-60" />
        <input
          type="text"
          id={`${id}-search-${s.param}`}
          placeholder={labels.searchPlaceholder}
          class="grow min-w-0"
          data-fd-search
        />
      </label>
      {s.unused && (
        <label class="flex items-center gap-2 px-2 py-1 cursor-pointer text-sm text-base-content/80">
          <input type="checkbox" class="toggle toggle-xs" data-fd-unused />
          {s.unused.label}
        </label>
      )}
      <ul
        class={`space-y-0.5 min-h-24 overflow-y-auto ${s.compact ? "max-h-40" : "max-h-[40dvh]"}`}
      >
        {s.options.map((o, i) => (
          <>
            {o.group && o.group !== s.options[i - 1]?.group && (
              <li class="text-xs font-semibold opacity-60 px-2 pt-2" data-fd-group>
                {o.group}
              </li>
            )}
            <li
              data-title={o.label.toLowerCase()}
              data-unused={o.unused && !s.selected.includes(o.value) ? "1" : undefined}
            >
              <label
                class={`flex items-center gap-2 px-2 py-1 pointer-coarse:min-h-11 rounded cursor-pointer hover:bg-base-200${o.dim ? " opacity-50" : ""}`}
              >
                <input
                  type="checkbox"
                  class="checkbox checkbox-sm"
                  name={s.param}
                  value={o.value}
                  checked={s.selected.includes(o.value)}
                />
                <span class="text-sm flex-1">{o.label}</span>
                {o.hint && <span class="text-xs opacity-60">{o.hint}</span>}
              </label>
            </li>
          </>
        ))}
      </ul>
      <p class="px-2 py-3 text-sm text-base-content/70" data-fd-empty hidden>
        {labels.noResults}
      </p>
    </section>
  );
  const toggle = (s: FilterSection & { type: "toggle" }) => (
    <label class="flex items-center gap-2 cursor-pointer text-sm pointer-coarse:min-h-11">
      <input
        type="checkbox"
        class="toggle toggle-sm"
        name={s.param}
        value={s.value ?? "1"}
        checked={s.selected.includes(s.value ?? "1")}
      />
      {s.title}
    </label>
  );

  const select = (s: FilterSection & { type: "select" }) => (
    <label class="flex flex-col gap-1 text-sm md:col-span-1">
      <span class="font-semibold">{s.title}</span>
      <select name={s.param} class="select w-full">
        <option value="">{s.allLabel}</option>
        {s.options.map((o) => (
          <option value={o.value} selected={s.selected.includes(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );

  // Aufeinanderfolgende `chips` und `toggle` bilden eine Gruppe; aufeinanderfolgende toggles teilen sich eine eigene Zeile unter den Chips.
  const blocks: (FilterSection | FilterSection[])[] = [];
  for (const s of sections) {
    const last = blocks[blocks.length - 1];
    if (s.type === "list" || s.type === "select" || s.type === "custom") blocks.push(s);
    else if (Array.isArray(last)) last.push(s);
    else blocks.push([s]);
  }
  const group = (b: FilterSection[]) => {
    const rows: FilterSection[][] = [];
    for (const s of b) {
      if (s.type === "chips" || !rows.length || rows[rows.length - 1][0].type === "chips")
        rows.push([s]);
      else rows[rows.length - 1].push(s);
    }
    return (
      <div class="flex flex-col gap-5 md:col-span-2">
        {rows.map((r) => (
          <>
            <div class="flex flex-wrap items-center gap-x-6 gap-y-2">
              {r.map((s) =>
                s.type === "chips"
                  ? s.options.every((o) => o.color)
                    ? cards(s)
                    : chips(s)
                  : s.type === "toggle"
                    ? toggle(s)
                    : null,
              )}
            </div>
          </>
        ))}
      </div>
    );
  };

  return (
    <>
      {!navbar && (
        <button
          type="button"
          class={`btn ${active ? "btn-primary" : ""}`}
          aria-label={labels.button}
          title={labels.button}
          onclick={`document.getElementById('${id}').showModal()`}
        >
          <Icon name="icon-[tabler--filter]" class="h-5 w-5 shrink-0" />
          <span class="max-md:hidden">{labels.button}</span>
          {active > 0 && <span class="badge badge-sm">{active}</span>}
        </button>
      )}
      <dialog
        id={id}
        class="modal modal-bottom sm:modal-middle"
        data-page-filter={navbar ? "" : undefined}
        data-count={navbar ? active : undefined}
      >
        <form
          id={formId}
          method="get"
          class="modal-box @container max-w-2xl flex flex-col max-h-[90dvh]"
        >
          {hidden.map(([k, v]) => (
            <input type="hidden" name={k} value={v} />
          ))}
          <div class="flex items-center justify-between mb-4">
            <h3 class="font-bold text-lg">{labels.title}</h3>
            <button
              type="button"
              class={`btn btn-ghost btn-sm text-primary${active ? "" : " invisible"}`}
              data-fd-reset
              data-fd-resetbtn
              data-extra={extra ? "1" : undefined}
            >
              {labels.reset}
            </button>
          </div>
          <div class="flex-1 min-h-0 overflow-y-auto -ml-1 pl-1 -mr-3 pr-3 py-1 grid grid-cols-1 md:grid-cols-2 gap-6 content-start">
            {quick.length > 0 && (
              <section class="md:col-span-2">
                <h4 class="text-xs font-semibold uppercase tracking-wide text-base-content/60 mb-2">
                  {labels.quick}
                </h4>
                <div class="flex flex-wrap gap-2">
                  {quick.map((f) => (
                    <button
                      type="button"
                      class="btn btn-sm btn-primary btn-outline rounded-full"
                      data-fd-quick
                      data-values={JSON.stringify(f.values)}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {blocks.map((b) =>
              Array.isArray(b) ? (
                group(b)
              ) : b.type === "list" ? (
                list(b)
              ) : b.type === "select" ? (
                select(b)
              ) : b.type === "custom" ? (
                <fieldset
                  class={`${b.half ? "" : "md:col-span-2 "}${b.last ? "max-md:order-last" : ""}`}
                >
                  <legend class="text-xs font-semibold uppercase tracking-wide text-base-content/60 mb-2">
                    {b.title}
                  </legend>
                  {b.node}
                </fieldset>
              ) : null,
            )}
          </div>
          <div class="modal-action">
            <button type="button" class="btn" onclick="this.closest('dialog').close()">
              {labels.close}
            </button>
            <button type="submit" class="btn btn-primary">
              {labels.apply}
            </button>
          </div>
        </form>
        <form method="dialog" class="modal-backdrop">
          <button>{labels.close}</button>
        </form>
      </dialog>
      <script
        dangerouslySetInnerHTML={{
          __html: `
        (function() {
          var dlg = document.getElementById(${JSON.stringify(id)}), f = document.getElementById(${JSON.stringify(formId)});
          var def = ${JSON.stringify(def)}, keys = ${JSON.stringify(unusedKeys)};
          var q = function(s, r) { return Array.from((r || f).querySelectorAll(s)); };
          var vals = function(n) { return q('[name=' + n + ']').filter(function(c) { return c.tagName === 'SELECT' || c.type === 'number' ? c.value !== '' : c.type === 'hidden' ? !c.disabled : c.checked; }).map(function(c) { return c.value; }); };
          var same = function(a, b) { return a.slice().sort().join() === b.slice().sort().join(); };
          var secs = q('[data-fd-list]');
          var unusedOf = function(s) { return s.querySelector('[data-fd-unused]'); };
          function loadUnused() { secs.forEach(function(s) { var u = unusedOf(s); if (u) try { u.checked = localStorage.getItem(keys[s.dataset.fdList]) === '1'; } catch (e) {} }); }
          function view(s) {
            var u = unusedOf(s), term = s.querySelector('[data-fd-search]').value.toLowerCase(), lis = q('li', s);
            lis.forEach(function(li) {
              if (!li.dataset.title) return;
              li.hidden = (!!li.dataset.unused && !(u && u.checked)) || li.dataset.title.indexOf(term) < 0;
            });
            s.querySelector('[data-fd-empty]').hidden = lis.some(function(li) { return li.dataset.title && !li.hidden; });
            lis.forEach(function(li, i) {
              if (!('fdGroup' in li.dataset)) return;
              var any = false;
              for (var j = i + 1; j < lis.length && !('fdGroup' in lis[j].dataset); j++) if (!lis[j].hidden) any = true;
              li.hidden = !any;
            });
          }
          var rangeDirty = false;
          f.addEventListener('fd:range', function(e) { rangeDirty = e.detail; sync(); });
          function sync() {
            var dirty = rangeDirty || Object.keys(def).some(function(n) { return !same(vals(n), def[n]); });
            var rb = f.querySelector('[data-fd-resetbtn]'); if (rb) rb.classList.toggle('invisible', !dirty && !rb.dataset.extra);
                        secs.forEach(function(s) {
              var n = vals(s.dataset.fdList).length, c = s.querySelector('[data-fd-count]');
              c.textContent = n; c.hidden = n === 0;
            });
            q('[data-fd-quick]').forEach(function(b) {
              var v = JSON.parse(b.dataset.values);
              b.classList.toggle('btn-outline', !Object.keys(v).every(function(n) { return same(vals(n), v[n]); }));
            });
          }
          function set(n, v) { if (n === 'range') { var pb = q('[data-qrf-preset="' + v[0] + '"]')[0]; if (pb) pb.click(); return; } q('[name=' + n + ']').forEach(function(c) { if (c.tagName === 'SELECT') c.value = v[0] || ''; else if (c.type === 'number') c.value = ''; else c.checked = v.indexOf(c.value) >= 0; }); }
          f.addEventListener('click', function(e) {
            var r = e.target.closest('[data-fd-reset]'), b = e.target.closest('[data-fd-quick]');
            if (r) { Object.keys(def).forEach(function(n) { set(n, def[n]); }); rangeDirty = false; f.dispatchEvent(new CustomEvent('fd:reset')); sync(); }
            if (b) { var v = JSON.parse(b.dataset.values); Object.keys(v).forEach(function(n) { set(n, v[n]); }); sync(); }
          });
          f.addEventListener('input', function(e) { if (e.target.type === 'number') sync(); });
          f.addEventListener('change', function(e) {
            var m = e.target.closest('[data-fd-min1]');
            if (m && !e.target.checked && vals(m.dataset.fdMin1).length === 0) q('[name=' + m.dataset.fdMin1 + ']').forEach(function(c) { c.checked = c !== e.target; });
            var s = e.target.closest('[data-fd-list]');
            if (s && e.target === unusedOf(s)) { try { localStorage.setItem(keys[s.dataset.fdList], e.target.checked ? '1' : '0'); } catch (x) {} view(s); }
            sync();
          });
          secs.forEach(function(s) { s.querySelector('[data-fd-search]').addEventListener('input', function() { view(s); }); });
          // Schließen (Esc, Abbrechen, Backdrop) verwirft nicht angewendete Änderungen.
          dlg.addEventListener('close', function() { f.reset(); secs.forEach(function(s) { s.querySelector('[data-fd-search]').value = ''; }); loadUnused(); secs.forEach(view); sync(); });
          loadUnused(); secs.forEach(view); sync();
        })();
      `,
        }}
      />
    </>
  );
}
