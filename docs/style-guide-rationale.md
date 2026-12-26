# Styleguide: Begründungen und Belege

Hierher ausgelagert, damit [style-guide.md](style-guide.md) nur Regeln enthält. Jeder Abschnitt hat einen stabilen Anker, auf den der Guide verweist. Nur Historie, Messungen und Status; keine Regeln.

## Icons

Die Strichstärke war früher 1,5 und ist jetzt die Tabler-Standardstärke 2.

## Datumsfelder

Geprüft in `src/routes/inventory.tsx` (leer und vorbelegt, Desktop und mobil): Das native Datumsformat kollidiert nicht mit dem Floating Label.

## Dialoge (iOS Safari)

- Belegt per Einzeltest im iOS-Simulator (iPhone 13 Pro): Allein der Fokus war die Ursache. `max-h-dvh`, `transition-none`, `overscroll-contain touch-pan-y` und eine kleinere Listenhöhe waren nicht nötig. Chrome zeigt das Problem nicht.
- Fokus direkt im Klick-Handler wurde auf dem Gerät geprüft: Die Tastatur öffnet sich wie gewollt.
- Vermutung, nicht gemessen: Das Problem entsteht nur, wenn der Fokus ohne Geste gesetzt wird (`setTimeout`, nach htmx-Request).

## Sticky

Das Fehlerbild „Leiste scrollt nach kurzer Strecke weg“ trat zuvor in `/anniversaries` auf (Leiste und Liste lagen nicht im selben Container).

## Haupt-Listen-Tabellen

Der Pager hängt unten am Viewport; einen fixen Footer gibt es nicht mehr.

## Empty State

`admin.tsx` hat keine Leerzeile. Leere Listen dort wurden nicht gemessen.

## Terminliste

Rahmen und Schatten (Card-Optik) wirkten im Test unschön; deshalb Trennung allein durch Abstand.

## table-cards

Stand der Umstellung: Im Einsatz in Mitglieder, Ausbildung, Spenden, Leihe, Inventar (Felder, Vorlagen, Prüfungen) und Admin-Benutzer. Weitere Listen werden schrittweise umgestellt.
