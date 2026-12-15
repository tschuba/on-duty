// Steuert <OpenCashWizard> (src/components/open-cash-wizard.tsx): drei Schritte, Prüfung je Schritt, Vorschau des ersten
// Geschäftsjahres und die Sperre von „Kasse eröffnen“, bis der Anfangsbestand bewusst eingegeben ist (auch 0).
// Ohne dieses Skript sind alle Schritte sichtbar und das Formular sendet normal.
import { cutoffFromStart, yearEnd } from "../lib/fiscal-start.js";

const LAST = 2;
const num = (s: string) => Number(s.trim().replace(/\./g, "").replace(",", "."));
const amountOk = (s: string) =>
  s.trim() !== "" &&
  /^-?\d+([.,]\d{1,2})?$/.test(s.trim().replace(/\./g, "")) &&
  Number.isFinite(num(s));

function setup(root: HTMLElement): void {
  if (root.dataset.ready) return;
  root.dataset.ready = "1";
  root.setAttribute("data-js", "");
  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s);
  const qa = <T extends HTMLElement>(s: string) => Array.from(root.querySelectorAll<T>(s));
  const form = q<HTMLFormElement>("[data-wizard-form]")!;
  const panes = qa("[data-pane]");
  const stepLis = qa<HTMLElement>("[data-steps] .step");
  const next = q<HTMLButtonElement>("[data-wz-next]")!,
    back = q<HTMLButtonElement>("[data-back]")!,
    submit = q<HTMLButtonElement>("[data-submit]")!;
  const hint = q("[data-lock-hint]")!,
    amount = q<HTMLInputElement>("[data-amount]")!,
    date = q<HTMLInputElement>("[data-date]")!;
  const months = (root.dataset.months ?? "").split("|");
  const modeNames = (root.dataset.modes ?? "").split("|"),
    baseNames = (root.dataset.bases ?? "").split("|");
  const modes = ["calendar", "anniversary", "custom"],
    bases = ["paid", "booked"];
  const today = root.dataset.today ?? "";
  const failed = new Set<number>();
  let step = Number(root.dataset.step ?? 0),
    reached = step,
    lastDate = date.value,
    busy = false;

  const checked = (name: string) =>
    form.querySelector<HTMLInputElement>(`input[name=${name}]:checked`)?.value ?? "";
  const err = (id: string, msg = "") => {
    const e = q(`[data-err=${id}]`);
    if (e) e.textContent = msg;
  };
  const flash = (msg = "") => {
    q("[data-flash-client]")?.classList.toggle("hidden", !msg);
    const t = q("[data-flash-text]");
    if (t) t.textContent = msg;
    q("[data-flash]")?.classList.add("hidden");
  };

  // Stichtag aus dem Kalender: Beginn → Vortag. Für „Eigener Stichtag“ gesendet, sonst leer.
  const cutoffInput = form.querySelector<HTMLInputElement>("input[name=cutoff]")!;
  const syncCutoff = () => {
    cutoffInput.value = checked("mode") === "custom" ? cutoffFromStart(checked("start")) : "";
  };

  function validate(k: number): boolean {
    let ok = true;
    if (k === 0) {
      err("mode");
      if (!checked("mode")) {
        err("mode", root.dataset.needStart ?? "");
        ok = false;
      } else if (checked("mode") === "custom" && !cutoffFromStart(checked("start"))) {
        err("mode", root.dataset.needStart ?? "");
        ok = false;
      }
    }
    if (k === 1) {
      err("basis");
      if (!checked("basis")) {
        err("basis", root.dataset.needStart ?? "");
        ok = false;
      }
    }
    if (k === 2) {
      err("date");
      if (!date.value) {
        err("date", " ");
        ok = false;
      } else if (date.value > today) {
        err("date", root.dataset.future ?? "");
        ok = false;
      }
    }
    ok ? failed.delete(k) : failed.add(k);
    return ok;
  }

  function summary(): void {
    const mode = checked("mode"),
      base = checked("basis");
    const set = (key: string, text: string) =>
      qa(`[data-sum=${key}]`).forEach((e) => (e.textContent = text));
    const mi = modes.indexOf(mode);
    let m = mi >= 0 ? modeNames[mi] : "";
    if (mode === "custom") {
      const [sm, sd] = checked("start").split("-").map(Number);
      if (sm) m += ` (${sd}. ${months[sm - 1]})`;
    }
    set("mode", m);
    set("basis", bases.indexOf(base) >= 0 ? baseNames[bases.indexOf(base)] : "");
    preview();
  }

  // Vorschau: erstes Geschäftsjahr zum Startdatum (ohne den Betrag zu nennen).
  function preview(): void {
    const box = q("[data-year-preview]")!;
    const d = date.value;
    if (!d) {
      box.textContent = root.dataset.sumNone ?? "";
      return;
    }
    const mode = checked("mode");
    const cutoff =
      mode === "calendar"
        ? "12-31"
        : mode === "anniversary"
          ? (root.dataset.anniversary ?? "")
          : mode === "custom"
            ? cutoffFromStart(checked("start"))
            : "";
    if (!cutoff) {
      box.textContent = "";
      return;
    }
    const end = yearEnd(d, cutoff),
      fmt = (x: string) => x.split("-").reverse().join(".");
    box.textContent = (root.dataset.sumYear ?? "")
      .replace("{from}", fmt(d))
      .replace("{to}", fmt(end));
  }

  function updateLock(): void {
    const ok = amountOk(amount.value) && !!date.value && date.value <= today && !busy;
    submit.disabled = !ok;
    hint.classList.toggle("hidden", amountOk(amount.value));
  }

  function render(): void {
    panes.forEach((p, i) => p.classList.toggle("hidden", i !== step));
    stepLis.forEach((li, i) => {
      const b = li.querySelector<HTMLButtonElement>("button")!;
      const bad = failed.has(i);
      li.className = `step ${bad ? "step-error" : i <= Math.max(step, reached) ? "step-primary" : ""}`;
      li.dataset.content = bad ? "!" : i < step ? "✓" : "";
      b.disabled = i > reached || busy;
      b.setAttribute("aria-current", i === step ? "step" : "false");
    });
    back.classList.toggle("invisible", step === 0);
    next.classList.toggle("hidden", step === LAST);
    submit.classList.toggle("hidden", step !== LAST);
    hint.classList.toggle("hidden", step !== LAST || amountOk(amount.value));
    if (step === LAST) {
      summary();
      updateLock();
    }
  }

  function go(k: number): void {
    if (k > step)
      for (let s = step; s < k; s++)
        if (!validate(s)) {
          step = s;
          render();
          return;
        }
    step = k;
    reached = Math.max(reached, step);
    render();
  }

  // Ereignisse
  qa<HTMLButtonElement>("[data-goto]").forEach((b) =>
    b.addEventListener("click", () => go(Number(b.dataset.goto))),
  );
  back.addEventListener("click", () => go(step - 1));
  next.addEventListener("click", () => {
    if (validate(step)) go(step + 1);
    else render();
  });
  form.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === "mode" || t.name === "start") {
      syncCutoff();
      err("mode");
      failed.delete(0);
    }
    if (t.name === "basis") {
      err("basis");
      failed.delete(1);
    }
    if (t === date) {
      // Anderes Datum → Anfangsbestand neu bestätigen (er gilt zu diesem Datum).
      if (date.value !== lastDate) {
        lastDate = date.value;
        amount.value = "";
        err("amount");
        q("[data-amount-box]")?.classList.remove("input-error");
      }
      err("date");
      date.classList.remove("input-error");
      if (!validate(2)) date.classList.add("input-error");
    }
    flash("");
    render();
  });
  amount.addEventListener("input", () => {
    err("amount");
    q("[data-amount-box]")?.classList.remove("input-error");
    if (amount.value.trim() !== "" && !amountOk(amount.value)) {
      err("amount", root.dataset.invalidAmount ?? "");
      q("[data-amount-box]")?.classList.add("input-error");
    }
    updateLock();
  });
  form.addEventListener("submit", (e) => {
    syncCutoff();
    for (let s = 0; s <= LAST; s++)
      if (!validate(s)) {
        e.preventDefault();
        step = s;
        render();
        flash(root.dataset.needStart ?? "");
        return;
      }
    if (!amountOk(amount.value)) {
      e.preventDefault();
      updateLock();
      return;
    }
    busy = true;
    submit.disabled = true;
    submit.innerHTML = `<span class="loading loading-spinner loading-sm"></span> ${root.dataset.busy ?? ""}`;
  });

  syncCutoff();
  // Nach einem Serverfehler: betroffenen Schritt rot markieren.
  if (root.querySelector("[data-flash]")) failed.add(step);
  render();
  if (root.querySelector("[data-flash]"))
    (
      q(
        "[data-pane]:not(.hidden) [aria-invalid], [data-pane]:not(.hidden) input",
      ) as HTMLElement | null
    )?.focus?.();
}

const init = () => document.querySelectorAll<HTMLElement>("[data-open-wizard]").forEach(setup);
init();
document.addEventListener("htmx:load", init);
