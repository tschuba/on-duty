import { raw } from "hono/html";
import { renderSVG } from "uqr";

// Immer dunkel auf hell (Scanner-Kontrast, gilt auch im Dark-Theme und beim Druck). Größe nur per Klasse: das SVG skaliert über die viewBox.
export function QrCode({ value, class: cls = "w-40 h-40" }: { value: string; class?: string }) {
  const svg = renderSVG(value, { ecc: "M", border: 2, blackColor: "#000", whiteColor: "#fff" });
  return <div class={`${cls} [&>svg]:w-full [&>svg]:h-full rounded`} role="img" aria-label="QR-Code">{raw(svg)}</div>;
}
