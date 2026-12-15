// Beginn des Geschäftsjahres (Kalenderauswahl) <-> Stichtag (letzter Tag des Jahres, `cutoff` in org_config).
// Beides als „MM-TT“ ohne Jahr. Der Stichtag „02-29“ steht für „letzter Tag im Februar“ (28. bzw. 29.),
// damit ein Jahr von 1. März bis Ende Februar abbildbar ist. Reine Funktionen, ohne DB-Abhängigkeit.

const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const pad = (n: number) => String(n).padStart(2, "0");

function parse(v: string): [number, number] | null {
  const m = /^(\d{2})-(\d{2})$/.exec(v);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** Beginn (MM-TT) -> Stichtag (Vortag). Leer, wenn der Beginn ungültig ist (inkl. 29.02., den es nicht jedes Jahr gibt). */
export function cutoffFromStart(start: string): string {
  const p = parse(start);
  if (!p) return "";
  const [m, d] = p;
  if (m < 1 || m > 12 || d < 1 || d > DIM[m - 1]) return "";
  if (m === 3 && d === 1) return "02-29";
  if (d > 1) return `${pad(m)}-${pad(d - 1)}`;
  const pm = m === 1 ? 12 : m - 1;
  return `${pad(pm)}-${pad(DIM[pm - 1])}`;
}

/** Stichtag (MM-TT) -> Beginn (Folgetag). Leer, wenn kein gültiger Stichtag vorliegt. „02-28“ und „02-29“ ergeben beide den 1. März. */
export function startFromCutoff(cutoff: string): string {
  const p = parse(cutoff);
  if (!p) return "";
  const [m, d] = p;
  if (m < 1 || m > 12 || d < 1 || d > 31) return "";
  if (d >= DIM[m - 1]) return `${pad(m === 12 ? 1 : m + 1)}-01`;
  return `${pad(m)}-${pad(d + 1)}`;
}

const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Erster Stichtag (MM-TT) am oder nach `start` (JJJJ-MM-TT). „02-29“ meint den letzten Februartag. Auch im Browser genutzt (Vorschau). */
export function yearEnd(start: string, cutoff: string): string {
  const y = Number(start.slice(0, 4));
  const at = (yy: number) =>
    cutoff === "02-29" && !isLeapYear(yy) ? `${yy}-02-28` : `${yy}-${cutoff}`;
  return at(y) >= start ? at(y) : at(y + 1);
}
