// Link in der Hauptzelle einer klickbaren Tabellenzeile (<tr onclick="location=…">): macht die Zeile per Tastatur und
// Screenreader erreichbar und erlaubt „in neuem Tab öffnen“. Die Zeile behält ihren onclick für die Mausfläche; gleiches Ziel.
export function RowLink({ href, children, class: cls = "" }: { href: string; children?: any; class?: string }) {
  return <a href={href} class={`link link-hover${cls ? ` ${cls}` : ""}`}>{children}</a>;
}
