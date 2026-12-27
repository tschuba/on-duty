import type { Child } from "hono/jsx";
import { HeaderAction } from "./page-header.js";
import { OverlayContent } from "./overlay.js";
import { RowAction } from "./row-action.js";
import { t } from "../i18n/index.js";

// Löschen mit Bestätigungsdialog: Trigger `btn-outline btn-error`, ausführender Button solid. `header`: Trigger im Seitenkopf statt in einer Tabellenzeile.
export function DeleteDialog({
  id,
  action,
  title,
  body,
  header,
  triggerless,
  confirmLabel,
  children,
}: {
  id: string;
  action: string;
  title: string;
  body?: string;
  header?: boolean;
  triggerless?: boolean;
  confirmLabel?: string;
  children?: Child;
}) {
  const open = `event.stopPropagation(); document.getElementById('delete-${id}').showModal()`;
  return (
    <>
      {triggerless ? null : header ? (
        <HeaderAction
          icon="icon-[tabler--trash]"
          label={t("common.delete")}
          class="btn-outline btn-error"
          onclick={open}
        />
      ) : (
        <RowAction
          icon="icon-[tabler--trash]"
          label={t("common.delete")}
          class="btn-outline btn-error"
          onclick={open}
        />
      )}
      <dialog
        id={`delete-${id}`}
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
                <button type="submit" class="btn btn-error">
                  {confirmLabel ?? t("common.delete")}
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
    </>
  );
}
