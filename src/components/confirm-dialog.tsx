import type { Child } from "hono/jsx";
import { t } from "../i18n/index.js";
import { OverlayContent } from "./overlay.js";

const TONES = { error: "btn-error", warning: "btn-warning", primary: "btn-primary" } as const;

/**
 * Bestätigungsdialog als compact-Overlay, serverseitig mit der Seite gerendert (kein Auslöser enthalten).
 * Öffnen per `document.getElementById('<id>').showModal()`. Felder und Hinweise als `children`; die
 * Felder gehören zum Formular des Dialogs und werden per POST an `action` gesendet.
 */
export function ConfirmDialog({
  id,
  action,
  title,
  body,
  confirmLabel,
  tone = "primary",
  children,
}: {
  id: string;
  action: string;
  title: string;
  body?: string;
  confirmLabel: string;
  tone?: keyof typeof TONES;
  children?: Child;
}) {
  return (
    <dialog
      id={id}
      class="modal modal-bottom md:modal-middle"
      data-overlay
      onclick="event.stopPropagation()"
    >
      <div class="modal-box overlay-box" data-overlay-body>
        <OverlayContent
          title={title}
          size="compact"
          formProps={{ method: "post", action }}
          actions={
            <>
              <button type="button" class="btn" data-overlay-close>
                {t("common.cancel")}
              </button>
              <button type="submit" class={`btn ${TONES[tone]}`}>
                {confirmLabel}
              </button>
            </>
          }
        >
          {body && <p class="opacity-70">{body}</p>}
          {children}
        </OverlayContent>
      </div>
      <form method="dialog" class="modal-backdrop">
        <button>{t("common.close")}</button>
      </form>
    </dialog>
  );
}
