// Öffnet den Dialog `data-dialog-id` sofort und entfernt Query-Parameter aus der Adresszeile.

export {};

const scripts = document.querySelectorAll<HTMLScriptElement>("script[data-auto-show-modal]");
const id = scripts[scripts.length - 1]?.dataset.dialogId;
const dialog = id ? document.getElementById(id) : null;
if (dialog instanceof HTMLDialogElement) {
  dialog.showModal();
  history.replaceState(null, "", location.pathname);
}
