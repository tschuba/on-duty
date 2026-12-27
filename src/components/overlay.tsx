import type { Child } from "hono/jsx";
import { t } from "../i18n/index.js";

// Einheitliches Overlay für Bearbeiten-Dialoge (Verhalten: src/browser/overlay.ts, Größen: .overlay-box in app.css).
// Hülle (`Overlay`) einmal pro Seite rendern, Inhalt kommt per htmx (`hx-target="#<bodyId>" hx-swap="innerHTML"`)
// und wird mit `OverlayContent` aufgebaut. Das Overlay öffnet sich nach dem Swap von selbst; 422 bleibt im Overlay.
// Die Größe bestimmt jedes Fragment selbst (`OverlayContent size`): `full` unter md Vollbild mit fester Aktionsleiste,
// `compact` unter md Bottom-Sheet. Ab md ein zentriertes Fenster.
export function Overlay({ id, bodyId }: { id: string; bodyId: string }) {
  return (
    <dialog id={id} class="modal modal-bottom md:modal-middle" data-overlay>
      <div id={bodyId} data-overlay-body class="modal-box overlay-box" />
      <form method="dialog" class="modal-backdrop">
        <button>{t("common.close")}</button>
      </form>
    </dialog>
  );
}

// Inhalt: Kopf (Titel), scrollender Körper, feste Aktionsleiste. Das <form> umschließt Körper und Leiste.
export function OverlayContent({
  title,
  actions,
  children,
  formProps,
  error,
  size = "full",
  bodyClass = "flex flex-col gap-3",
}: {
  title: string;
  size?: "full" | "compact";
  actions: Child;
  children: Child;
  formProps?: Record<string, any>;
  /** Validierungsfehler (Antwort 422): Meldung oben im Körper, das Overlay bleibt offen. */
  error?: string;
  bodyClass?: string;
}) {
  return (
    <div data-size={size} class="flex flex-col min-h-0 grow">
      <div class="flex items-center gap-2 px-4 py-3 border-b border-base-300">
        <h3 class="font-bold text-lg grow">{title}</h3>
        <button
          type="button"
          class="btn btn-sm btn-ghost btn-circle max-md:hidden"
          aria-label={t("common.close")}
          data-overlay-close
        >
          ✕
        </button>
      </div>
      <form {...formProps} class="flex flex-col min-h-0 grow">
        <div class={`grow overflow-y-auto px-4 py-4 ${bodyClass}`}>
          {error && (
            <div class="alert alert-error text-sm" role="alert">
              {error}
            </div>
          )}
          {children}
        </div>
        <div class="@container flex justify-end gap-2 border-t border-base-300 bg-base-200 md:bg-base-100 px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-md:[&>*]:flex-1">
          {actions}
        </div>
      </form>
    </div>
  );
}

export function OverlayCancel({ children }: { children?: Child }) {
  return (
    <button type="button" class="btn btn-ghost" data-overlay-close>
      {children ?? t("common.cancel")}
    </button>
  );
}
