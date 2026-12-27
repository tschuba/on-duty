import { t } from "../i18n/index.js";
import { Icon } from "./icon.js";

const hx = (target: string) => ({
  "hx-get": "/search",
  "hx-trigger": "input changed delay:250ms, focus",
  "hx-sync": "this:replace",
  "hx-target": target,
  "hx-swap": "innerHTML",
  name: "q",
});

// Feld in der Navbar-Mitte (ab lg) plus Lupen-Button und Dialog darunter.
export function GlobalSearch() {
  const chip = (
    <a
      data-gs-chip
      class="badge badge-neutral badge-sm hidden max-w-28 gap-1"
      aria-label={t("search.pageReset")}
      title={t("search.pageReset")}
    >
      <span data-gs-chip-t class="truncate" />
      <Icon name="icon-[tabler--x]" class="h-3.5 w-3.5 shrink-0" />
    </a>
  );
  const filterBtn = (cls: string, label: boolean) => (
    <button
      type="button"
      data-gs-filter
      class={`btn btn-ghost btn-sm hidden ${cls}`}
      aria-label={t("search.filter")}
      title={t("search.filter")}
    >
      {label ? (
        <Icon name="icon-[tabler--filter]" class="h-4 w-4 shrink-0" />
      ) : (
        <span class="indicator">
          <span data-gs-fcount class="indicator-item badge badge-primary badge-xs hidden" />
          <Icon name="icon-[tabler--filter]" class="h-5 w-5" />
        </span>
      )}
      {label && <span class="max-lg:hidden">{t("search.filter")}</span>}
      {label && <span data-gs-fcount class="badge badge-primary badge-xs hidden" />}
    </button>
  );
  return (
    <>
      <div class="mx-auto hidden w-full min-w-0 max-w-72 items-center gap-2 sm:flex md:max-w-xl">
        <div class="group relative min-w-0 flex-1">
          <label class="input input-sm flex w-full items-center gap-2">
            <span data-gs-globalico class="icon-[tabler--search] h-4 w-4 opacity-60" />
            <button
              type="button"
              data-gs-pageico
              data-idle={t("search.thisPage")}
              data-reset={t("search.pageReset")}
              title={t("search.thisPage")}
              aria-label={t("search.thisPage")}
              tabIndex={-1}
              class="group/pi hidden [&:not(.hidden)]:inline-flex h-5 shrink-0 cursor-default items-center gap-0.5 rounded px-0.5 text-primary data-[on]:cursor-pointer data-[on]:bg-primary/15 data-[on]:hover:bg-primary/25"
            >
              <Icon name="icon-[tabler--list-search]" class="h-4 w-4" />
              <Icon
                name="icon-[tabler--x]"
                class="hidden h-3.5 w-3.5 group-data-[on]/pi:inline-block"
              />
            </button>
            {chip}
            <input
              id="gs-input"
              type="search"
              class="grow"
              placeholder={t("search.placeholder")}
              aria-label={t("search.placeholder")}
              autocomplete="off"
              data-hint={t("search.minChars")}
              data-page-text={t("search.thisPage")}
              {...hx("#gs-results")}
            />
            <kbd class="kbd kbd-xs max-lg:hidden">/</kbd>
            <kbd class="kbd kbd-xs max-sm:hidden" data-gs-mod>
              Strg K
            </kbd>
          </label>
          <div
            id="gs-results"
            role="listbox"
            class="absolute inset-x-0 top-full z-50 mt-1 hidden max-h-96 overflow-auto rounded-box border border-base-300 bg-base-200 py-1 shadow group-focus-within:block empty:hidden!"
          />
        </div>
        {filterBtn("shrink-0 border-base-300 bg-base-200", true)}
      </div>
      <button
        type="button"
        class="btn btn-ghost btn-sm btn-square relative sm:hidden"
        data-gs-sbtn
        aria-label={t("search.open")}
        title={t("search.open")}
      >
        <Icon name="icon-[tabler--search]" class="h-5 w-5" />
        <span
          data-gs-sdot
          class="absolute right-1 top-1 hidden size-2 rounded-full bg-primary ring-2 ring-base-100"
        />
      </button>
      {filterBtn("btn-square sm:hidden", false)}
      <dialog id="gs-dialog" class="modal modal-top">
        <div class="modal-box p-2">
          <label class="input flex w-full items-center gap-2">
            <span data-gs-globalico class="icon-[tabler--search] h-4 w-4 opacity-60" />
            <button
              type="button"
              data-gs-pageico
              data-idle={t("search.thisPage")}
              data-reset={t("search.pageReset")}
              title={t("search.thisPage")}
              aria-label={t("search.thisPage")}
              tabIndex={-1}
              class="group/pi hidden [&:not(.hidden)]:inline-flex h-5 shrink-0 cursor-default items-center gap-0.5 rounded px-0.5 text-primary data-[on]:cursor-pointer data-[on]:bg-primary/15 data-[on]:hover:bg-primary/25"
            >
              <Icon name="icon-[tabler--list-search]" class="h-4 w-4" />
              <Icon
                name="icon-[tabler--x]"
                class="hidden h-3.5 w-3.5 group-data-[on]/pi:inline-block"
              />
            </button>
            {chip}
            <input
              id="gs-input-m"
              type="search"
              class="grow"
              placeholder={t("search.placeholder")}
              aria-label={t("search.placeholder")}
              autocomplete="off"
              data-hint={t("search.minChars")}
              {...hx("#gs-results-m")}
            />
          </label>
          <div id="gs-results-m" role="listbox" class="mt-2 max-h-[60dvh] overflow-auto" />
        </div>
        <form method="dialog" class="modal-backdrop">
          <button type="submit" aria-label={t("common.cancel")} />
        </form>
      </dialog>
    </>
  );
}
