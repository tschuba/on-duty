// Link in der Hauptzelle einer klickbaren Tabellenzeile (<tr onclick="location=…">): macht die Zeile per Tastatur und
// Screenreader erreichbar und erlaubt „in neuem Tab öffnen“. Die Zeile behält ihren onclick für die Mausfläche; gleiches Ziel.
// `ret`: Ziel merkt sich die aktuelle Seite als Rücksprung (?returnTo=, siehe data-return in layout.tsx); Zeile: rowClick(href, true).
export function RowLink({
  href,
  children,
  class: cls = "",
  ret,
}: {
  href: string;
  children?: any;
  class?: string;
  ret?: boolean;
}) {
  return (
    <a
      href={href}
      data-return={ret ? "" : undefined}
      class={`link link-hover${cls ? ` ${cls}` : ""}`}
    >
      {children}
    </a>
  );
}

// onclick einer klickbaren Zeile; mit `ret` wird die aktuelle Seite als returnTo angehängt.
export function rowClick(href: string, ret?: boolean): string {
  return ret
    ? `window.location='${href}${href.includes("?") ? "&" : "?"}returnTo='+encodeURIComponent(location.pathname+location.search)`
    : `window.location='${href}'`;
}
