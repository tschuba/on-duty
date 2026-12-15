import { t } from "../i18n/index.js";
import { raw } from "hono/html";
import { encode } from "uqr";

// Tabler "calendar" (24er Raster, Strich 2)
const ICONS = {
  calendar:
    '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM16 3v4M8 3v4M4 11h16"/>',
  // Tabler "world": Ziel = Webseite
  world:
    '<circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M11.5 3a17 17 0 0 0 0 18M12.5 3a17 17 0 0 1 0 18"/>',
  // Tabler "package": Ziel = Gegenstand (Inventar-Etikett)
  package:
    '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5M16 5.25l-8 4.5"/>',
};
export type QrIcon = keyof typeof ICONS;

// Eigenes SVG aus der Modulmatrix: runde Daten-Module (primary), Eckmarker-Kerne und Mittel-Icon (accent).
// Immer dunkel auf weiß (Scanner-Kontrast, gilt auch im Dark-Theme und beim Druck); ECC Q wegen der freigestellten Mitte.
function renderQr(value: string, icon: QrIcon, mono: boolean): string {
  const DATA = mono ? "#000" : "var(--color-primary)",
    ACCENT = mono ? "#000" : "var(--color-accent)";
  const { data } = encode(value, { ecc: "Q", border: 0 });
  const n = data.length,
    b = 2,
    s = n + 2 * b,
    c = n / 2,
    r = n * 0.11;
  const finder = (x: number, y: number) =>
    (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}"><rect width="${s}" height="${s}" fill="#fff"/><g transform="translate(${b} ${b})" fill="${DATA}">`;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (!data[y]![x] || finder(x, y) || Math.hypot(x + 0.5 - c, y + 0.5 - c) < r + 1.2) continue;
      o += `<rect x="${x + 0.06}" y="${y + 0.06}" width=".88" height=".88" rx=".3"/>`;
    }
  for (const [fx, fy] of [
    [0, 0],
    [n - 7, 0],
    [0, n - 7],
  ]) {
    o += `<rect x="${fx! + 0.5}" y="${fy! + 0.5}" width="6" height="6" rx="2" fill="none" stroke="${DATA}"/><rect x="${fx! + 2}" y="${fy! + 2}" width="3" height="3" rx="1" fill="${ACCENT}"/>`;
  }
  o += `<g transform="translate(${c - r * 0.8} ${c - r * 0.8}) scale(${(r * 1.6) / 24})" fill="none" stroke="${ACCENT}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[icon]}</g>`;
  return o + "</g></svg>";
}

// mono: Schwarz für Etiketten (Druck/Thermo). Größe nur per Klasse: das SVG skaliert über die viewBox.
export function QrCode({
  value,
  icon = "calendar",
  class: cls = "w-40 h-40",
  mono = false,
  label,
}: {
  value: string;
  icon?: QrIcon;
  class?: string;
  mono?: boolean;
  label?: string;
}) {
  return (
    <div
      class={`${cls} [&>svg]:w-full [&>svg]:h-full rounded`}
      role="img"
      aria-label={label ?? t("qr.default")}
    >
      {raw(renderQr(value, icon, mono))}
    </div>
  );
}
