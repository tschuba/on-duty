import type { Child } from "hono/jsx";
import { Icon } from "./icon.js";
import type { IconName } from "./icon.js";
import { t } from "../i18n/index.js";
import { Menu } from "./menu.js";

// Icon + Label einer Aktion; das Label verschwindet per Container-Query (der nächste @container-Vorfahr zählt).
export function ActionContent({
  icon,
  label,
  variant = "secondary",
  hide: hideOverride,
  endIcon,
}: {
  icon: IconName;
  label: string;
  variant?: "primary" | "secondary";
  hide?: string;
  endIcon?: IconName; // z. B. „×“ an einem aktiven Umschalter; verschwindet mit dem Label
}) {
  // Hauptaktion behält ihr Label eine Stufe länger (bis @xl), Nebenfunktionen verlieren es unter @2xl.
  const hide = hideOverride ?? (variant === "primary" ? "@max-xl:hidden" : "@max-2xl:hidden");
  return (
    <>
      <Icon name={icon} class="h-5 w-5 shrink-0" />
      <span class={hide}>{label}</span>
      {endIcon && <Icon name={endIcon} class={`h-4 w-4 shrink-0 ${hide}`} />}
    </>
  );
}

// Aktions-Button für den Seitenkopf. Label wird per Container-Query ausgeblendet:
// Alle Labels erst ab @2xl (672 px Header-Breite), darunter nur Icon. aria-label/title bleiben immer.
export function HeaderAction({
  variant = "secondary",
  icon,
  label,
  href,
  form,
  type,
  onclick,
  class: cls = "btn-neutral",
  name,
  value,
  attrs,
  disabled,
  hideLabel,
  endIcon,
}: {
  endIcon?: IconName; // zweites Icon hinter dem Label, blendet mit dem Label aus
  hideLabel?: string; // überschreibt die Container-Query-Klasse, die das Label ausblendet (z. B. "hidden" = immer nur Icon)
  variant?: "primary" | "secondary";
  icon: IconName;
  label: string;
  href?: string;
  form?: string; // id des Formulars im Inhalt (kein JS nötig)
  type?: "submit" | "button" | "reset";
  onclick?: string;
  class?: string; // daisyUI-Farbklasse, z. B. "btn-primary", "btn-outline btn-error"
  name?: string;
  value?: string;
  attrs?: Record<string, string>; // z. B. hx-get für Modal-Auslöser
  disabled?: string; // Grund: gesetzt → Button deaktiviert, Grund als Tooltip (am Wrapper, da disabled-Buttons keinen zeigen)
}) {
  const inner = (
    <ActionContent icon={icon} label={label} variant={variant} hide={hideLabel} endIcon={endIcon} />
  );
  const cls2 = `btn ${cls}`;
  if (disabled)
    return (
      <span class="inline-flex" title={disabled}>
        <button type="button" disabled class={cls2} {...attrs} aria-label={label}>
          {inner}
        </button>
      </span>
    );
  return href ? (
    <a href={href} class={cls2} aria-label={label} title={label} {...attrs}>
      {inner}
    </a>
  ) : (
    <button
      type={type ?? (form ? "submit" : "button")}
      form={form}
      name={name}
      value={value}
      onclick={onclick}
      class={cls2}
      {...attrs}
      aria-label={label}
      title={label}
    >
      {inner}
    </button>
  );
}

type HeaderActionProps = Parameters<typeof HeaderAction>[0];

// Sekundäraktionen: ab Header-Breite `@md` inline als Buttons, darunter gebündelt in einem „⋯“-Menü (Label immer sichtbar).
export function ActionMenu({
  items,
  hideLabel = "@max-2xl:hidden",
}: {
  items: (HeaderActionProps | false | null | undefined)[];
  hideLabel?: string;
}) {
  const list = items.filter((i): i is HeaderActionProps => !!i);
  if (!list.length) return <></>;
  return (
    <>
      <span class="hidden @md:contents">
        {list.map((i) => (
          <HeaderAction {...i} hideLabel={hideLabel} />
        ))}
      </span>
      <Menu
        label={t("common.moreActions")}
        triggerClass="btn btn-outline @md:hidden"
        class="w-56 text-base"
        trigger={<Icon name="icon-[tabler--dots]" class="h-5 w-5" />}
      >
        {list.map((i) => (
          <li
            class={
              i.class?.includes("btn-error")
                ? "text-error"
                : i.class?.includes("btn-warning")
                  ? "text-warning"
                  : undefined
            }
          >
            {i.href ? (
              <a href={i.href} {...i.attrs}>
                <Icon name={i.icon} class="h-5 w-5" />
                {i.label}
              </a>
            ) : (
              <button
                type={i.form ? "submit" : "button"}
                form={i.form}
                name={i.name}
                value={i.value}
                onclick={i.onclick}
                {...i.attrs}
                disabled={!!i.disabled}
                title={i.disabled}
              >
                <Icon name={i.icon} class="h-5 w-5" />
                {i.label}
              </button>
            )}
          </li>
        ))}
      </Menu>
    </>
  );
}

// Einheitlicher Seitenkopf: Titel links, Aktionen rechtsbündig (Primär zuletzt), sticky unter Hauptnav/Untermenü.
// `returnTo` (validierter Rücksprungpfad des Aufrufers) ersetzt `backHref`; dann lautet der Link neutral „Zurück“.
export function PageHeader({
  title,
  backHref,
  backLabel,
  returnTo,
  subtitle,
  actions,
}: {
  title: Child;
  backHref?: string;
  backLabel?: string;
  returnTo?: string;
  subtitle?: Child;
  actions?: Child;
}) {
  const href = returnTo ?? backHref;
  const label = returnTo ? t("common.back") : (backLabel ?? t("common.backToList"));
  const bar = findFormActions(actions);
  return (
    <>
      <header
        class="page-header @container sticky z-20 bg-base-100 pt-2 pb-4 min-h-16 flex items-center justify-between gap-4"
        data-bar={bar ? "" : undefined}
      >
        <div class="min-w-0">
          {href && (
            <a href={href} data-keep-filter class="link link-hover text-sm opacity-70">
              {label}
            </a>
          )}
          <h1
            class={`text-2xl font-bold truncate [&:has(details)]:overflow-visible ${href ? "mt-1" : ""}`}
            style="font-family: var(--font-heading)"
          >
            {title}
          </h1>
          {subtitle && <p class="text-sm opacity-60 mt-1">{subtitle}</p>}
        </div>
        {actions && <div class="flex items-center gap-2 shrink-0">{actions}</div>}
      </header>
      {bar && <FormActionBar {...bar.props} />}
    </>
  );
}

type FormActionsProps = Parameters<typeof FormActions>[0];

// Sucht den FormActions-Knoten im `actions`-Baum (Fragment, Array, Bedingung), damit PageHeader die mobile Leiste daneben rendert.
function findFormActions(node: unknown): { props: FormActionsProps } | undefined {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const n of node) {
      const f = findFormActions(n);
      if (f) return f;
    }
    return undefined;
  }
  const n = node as { tag?: unknown; props?: FormActionsProps; children?: unknown };
  if (n.tag === FormActions) return { props: n.props as FormActionsProps };
  return findFormActions(n.children);
}

// Standard-Aktionen für Formularseiten: Verwerfen (sekundär, nur bei ungespeicherten Änderungen), Abbrechen (optional, Link mit Rückfrage bei Änderungen),
// optional Speichern & Neu, Speichern (primär, zuletzt).
// Unter `md` stehen Speichern/Speichern & Neu in einer festen Leiste am unteren Rand (`FormActionBar`, von `PageHeader` neben dem Kopf gerendert); im Kopf bleiben Verwerfen und Abbrechen.
// `summary`: optionaler Inhalt über den Buttons der Leiste (z. B. Betrag der Kassenbuchung).
export function FormActions({
  formId,
  saveAndNew,
  cancelHref,
}: {
  formId: string;
  saveAndNew?: boolean;
  cancelHref?: string;
  summary?: Child;
}) {
  const hide = { "data-bar-hide": "" };
  // Verwerfen-Button ist nur bei Änderungen sichtbar → dient als Dirty-Flag
  const confirmJs = `var d=document.querySelector('[data-discard="${formId}"]');return !d||d.classList.contains('hidden')||confirm(${JSON.stringify(t("common.cancelConfirm"))})`;
  return (
    <>
      <HeaderAction
        icon="icon-[tabler--arrow-back-up]"
        label={t("common.discard")}
        type="reset"
        form={formId}
        class="btn-outline hidden"
        attrs={{ "data-discard": formId }}
      />
      {cancelHref && (
        <HeaderAction
          icon="icon-[tabler--x]"
          label={t("common.cancel")}
          href={cancelHref}
          class="btn-outline"
          attrs={{ onclick: confirmJs }}
        />
      )}
      {saveAndNew && (
        <HeaderAction
          icon="icon-[tabler--stack-plus]"
          label={t("common.saveAndNew")}
          form={formId}
          name="_action"
          value="save_and_new"
          class="btn-outline btn-primary"
          attrs={hide}
        />
      )}
      <HeaderAction
        variant="primary"
        icon="icon-[tabler--check]"
        label={t("common.save")}
        form={formId}
        class="btn-primary"
        attrs={hide}
      />
    </>
  );
}

// Feste Aktionsleiste unter `md` (Speichern & Neu als Icon, Speichern mit Label). Steht als Geschwister hinter dem Kopf,
// weil dessen `@container` sonst den Bezugsrahmen für `fixed` bildet. Buttons hängen per `form=` am Formular.
function FormActionBar({ formId, saveAndNew, summary }: FormActionsProps) {
  return (
    <div
      class="form-action-bar md:hidden fixed inset-x-0 bottom-0 z-30 bg-base-200 border-t border-base-content/15 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
      data-summary={summary ? "" : undefined}
    >
      {summary && <div class="mb-2 min-w-0">{summary}</div>}
      <div class="flex gap-2">
        {saveAndNew && (
          <button
            type="submit"
            form={formId}
            name="_action"
            value="save_and_new"
            class="btn btn-outline btn-primary btn-square"
            aria-label={t("common.saveAndNew")}
            title={t("common.saveAndNew")}
          >
            <Icon name="icon-[tabler--stack-plus]" class="w-5 h-5" />
          </button>
        )}
        <button type="submit" form={formId} class="btn btn-primary flex-1">
          <Icon name="icon-[tabler--check]" class="w-5 h-5" />
          {t("common.save")}
        </button>
      </div>
    </div>
  );
}

// Standard-Aktionen für Read-only-Detailseiten: Löschen (Slot, z. B. Dialog-Trigger) und Bearbeiten (Link auf /:id/edit, nur mit Schreibrecht).
export function DetailActions({
  editHref,
  copyHref,
  remove,
  editAttrs,
}: {
  editAttrs?: Record<string, string>; // z. B. overlayTrigger(editHref): Bearbeiten als Overlay laden
  editHref?: string;
  copyHref?: string;
  remove?: unknown;
}) {
  return (
    <>
      {remove as never}
      {copyHref && (
        <HeaderAction
          icon="icon-[tabler--copy]"
          label={t("common.copy")}
          href={copyHref}
          class="btn-outline btn-primary"
        />
      )}
      {editHref && (
        <HeaderAction
          variant="primary"
          icon="icon-[tabler--pencil]"
          label={t("common.edit")}
          href={editHref}
          attrs={editAttrs}
          class="btn-primary"
        />
      )}
    </>
  );
}
