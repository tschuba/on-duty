import type { Child } from "hono/jsx";
import { HeaderAction } from "./page-header.js";
import { ConfirmDialog } from "./confirm-dialog.js";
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
      <ConfirmDialog
        id={`delete-${id}`}
        action={action}
        title={title}
        body={body}
        tone="error"
        confirmLabel={confirmLabel ?? t("common.delete")}
      >
        {children}
      </ConfirmDialog>
    </>
  );
}
