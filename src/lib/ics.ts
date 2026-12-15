// Minimaler iCalendar-Export (RFC 5545) für Termine.
export type IcsEvent = {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  location?: string | null;
  description?: string | null;
  cancelledAt?: Date | null;
};

const esc = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const utc = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
// Ganztägig: Datum in der Zeitzone des Betrachters, DTEND exklusiv.
const day = (d: Date, tz: string, plus = 0) =>
  new Date(d.getTime() + plus * 864e5)
    .toLocaleDateString("sv-SE", { timeZone: tz })
    .replace(/-/g, "");

// Zeilen auf 75 Oktette falten, ohne UTF-8-Zeichen zu zerreißen.
function fold(line: string): string {
  const out: string[] = [];
  let cur = "",
    bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function buildIcs(evs: IcsEvent[], tz: string, host: string, name: string): string {
  const stamp = utc(new Date());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//on-duty//events//DE",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${esc(name)}`,
  ];
  for (const e of evs) {
    lines.push("BEGIN:VEVENT", `UID:${e.id}@${host}`, `DTSTAMP:${stamp}`);
    if (e.allDay)
      lines.push(
        `DTSTART;VALUE=DATE:${day(e.startsAt, tz)}`,
        `DTEND;VALUE=DATE:${day(e.endsAt, tz, 1)}`,
      );
    else lines.push(`DTSTART:${utc(e.startsAt)}`, `DTEND:${utc(e.endsAt)}`);
    lines.push(`SUMMARY:${esc(e.title)}`);
    if (e.location) lines.push(`LOCATION:${esc(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${esc(e.description)}`);
    if (e.cancelledAt) lines.push("STATUS:CANCELLED");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
