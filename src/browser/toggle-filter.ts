// ToggleFilter (src/components/toggle-filter.tsx): Ein Schalter mit data-href navigiert beim Umschalten dorthin.
// Die Komponente kann mehrfach pro Seite stehen, das Script darf aber nur einmal binden.
const w = window as unknown as { __toggleFilterBound?: boolean };
if (!w.__toggleFilterBound) {
  w.__toggleFilterBound = true;
  document.addEventListener("change", (e) => {
    const href = (e.target as HTMLElement | null)?.dataset?.href;
    if (href) location.href = href;
  });
}

export {};
