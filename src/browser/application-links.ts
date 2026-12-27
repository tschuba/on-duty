// ApplicationLinks / ApplicationFormSettings (src/components/application-links.tsx):
// Link kopieren/teilen und Live-Vorschau des Formularstatus in den Einstellungsdialogen.
// Übersetzungen kommen als JSON aus `<script type="application/json" data-app-form-i18n>`.
type I18n = {
  copied: string;
  labels: Record<"active" | "inactive", { start: string; end: string }>;
  status: Record<string, string>;
};
const w = window as unknown as { __appLinksBound?: boolean };

const i18n = (): I18n | null => {
  const el = document.querySelector("[data-app-form-i18n]");
  return el ? (JSON.parse(el.textContent ?? "null") as I18n) : null;
};

const fmt = (iso: string) => {
  const p = iso.split("-");
  return `${p[2]}.${p[1]}.${p[0]}`;
};

function initForm(form: HTMLFormElement, tx: I18n) {
  if (form.dataset.afInit) return;
  form.dataset.afInit = "1";
  const startInput = form.querySelector('input[name="startDate"]') as HTMLInputElement;
  const endInput = form.querySelector('input[name="endDate"]') as HTMLInputElement;
  const statusInput = form.querySelector('input[name="status"]') as HTMLInputElement;
  const startLabel = form.querySelector(".form-start label > span") as HTMLElement;
  const endLabel = form.querySelector(".form-end label > span") as HTMLElement;
  const preview = form.querySelector(".form-status-preview") as HTMLElement;
  const update = () => {
    const mode = statusInput.checked ? "active" : "inactive";
    startLabel.textContent = tx.labels[mode].start;
    endLabel.textContent = tx.labels[mode].end;
    const start = startInput.value;
    const end = endInput.value;
    if (!start && !end) preview.textContent = tx.status[mode];
    else if (start && !end)
      preview.textContent = tx.status[`${mode}From`].replace("{date}", fmt(start));
    else if (!start && end)
      preview.textContent = tx.status[`${mode}Until`].replace("{date}", fmt(end));
    else
      preview.textContent = tx.status[`${mode}Range`]
        .replace("{start}", fmt(start))
        .replace("{end}", fmt(end));
  };
  statusInput.addEventListener("change", update);
  startInput.addEventListener("input", update);
  endInput.addEventListener("input", update);
  form.closest("dialog")?.addEventListener("close", () => {
    form.reset();
    update();
  });
  update();
}

function initForms() {
  const tx = i18n();
  if (!tx) return;
  for (const f of document.querySelectorAll<HTMLFormElement>(".form-settings-form"))
    initForm(f, tx);
}

if (!w.__appLinksBound) {
  w.__appLinksBound = true;
  document.addEventListener("click", (e) => {
    const btn = (e.target as Element | null)?.closest<HTMLElement>(".apply-link-copy");
    if (!btn) return;
    const url = btn.dataset.url ?? "";
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      navigator.share({ url }).catch(() => {});
      return;
    }
    navigator.clipboard.writeText(url).then(() => {
      document.body.dispatchEvent(
        new CustomEvent("showToast", { detail: { message: i18n()?.copied ?? "", type: "info" } }),
      );
    });
  });
  document.body.addEventListener("htmx:load", initForms);
}
initForms();

export {};
