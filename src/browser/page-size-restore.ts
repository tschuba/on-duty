// Gemerkte Seitengröße der Liste wiederherstellen: fehlt `pageSize` in der URL, aber liegt ein Wert unter
// dem Schlüssel `data-key` im localStorage, wird mit diesem Wert (Seite 1) neu geladen.

export {};

const scripts = document.querySelectorAll<HTMLScriptElement>("script[data-page-size-restore]");
const key = scripts[scripts.length - 1]?.dataset.key;
if (key) {
  const saved = localStorage.getItem(key);
  const url = new URL(window.location.href);
  if (saved && !url.searchParams.has("pageSize")) {
    url.searchParams.set("pageSize", saved);
    url.searchParams.set("page", "1");
    window.location.replace(url.toString());
  }
}
