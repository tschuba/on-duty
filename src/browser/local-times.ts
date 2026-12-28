// Umrechnung in die Zone des Nutzers: "(bei dir …)" an Terminen und "= … bei dir" im Formular.
// Zone der Wehr (data-tz) und Label (data-here) kommen vom Script-Tag. Läuft bei jeder Ausführung
// (htmx-Overlays laden das Script neu) und definiert `window.localTimes` für nachgeladene Listen neu.

export {};

type LocalTimesWindow = Window & { localTimes?: (root?: ParentNode) => void };

function init(tz: string, here: string): void {
  const fmtParts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const tzOffset = (ms: number): number => {
    const p: Record<string, string> = {};
    for (const x of fmtParts.formatToParts(new Date(ms))) p[x.type] = x.value;
    return (
      Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) -
      Math.floor(ms / 1000) * 1000
    );
  };
  const differs = (ms: number): boolean =>
    tzOffset(ms) !== -new Date(ms).getTimezoneOffset() * 60000;
  const tf = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
  const df = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit" });
  const fmt = (ms: number): string => {
    const d = new Date(ms);
    const wallDay = new Date(ms + tzOffset(ms)).getUTCDate();
    return (d.getDate() !== wallDay ? `${df.format(d)} ` : "") + tf.format(d);
  };
  const wallToMs = (v: string): number => {
    const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(v);
    if (!m) return Number.NaN;
    const g = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
    return g - tzOffset(g - tzOffset(g));
  };

  const w = window as LocalTimesWindow;
  w.localTimes = (root) => {
    for (const el of (root ?? document).querySelectorAll<HTMLElement>("[data-utc-start]")) {
      if (el.dataset.done) continue;
      el.dataset.done = "1";
      const s = Number(el.dataset.utcStart);
      const e = Number(el.dataset.utcEnd);
      if (!differs(s)) continue;
      const span = document.createElement("span");
      span.className = "opacity-70";
      span.textContent = ` (${here} ${fmt(s)}–${fmt(e)})`;
      el.appendChild(span);
    }
  };
  w.localTimes();

  for (const hint of document.querySelectorAll<HTMLElement>("[data-local-hint]")) {
    const input = document.getElementById(hint.dataset.localHint ?? "") as HTMLInputElement | null;
    if (!input) continue;
    const allDay = document.getElementById("event-allday") as HTMLInputElement | null;
    const update = (): void => {
      const ms = allDay?.checked ? Number.NaN : wallToMs(input.value);
      hint.hidden = Number.isNaN(ms) || !differs(ms);
      if (!hint.hidden) hint.textContent = `= ${fmt(ms)} ${here}`;
    };
    input.addEventListener("input", update);
    allDay?.addEventListener("change", update);
    update();
  }
}

const scripts = document.querySelectorAll<HTMLScriptElement>("script[data-local-times]");
const script = scripts[scripts.length - 1];
if (script?.dataset.tz) init(script.dataset.tz, script.dataset.here ?? "");
