# Styleguide

Soll-Zustand für die UI von on-duty. Neue Views folgen diesen Regeln von Anfang an. Bekannte Abweichungen im Bestand sind mit „⚠️ Abweichung im Code“ markiert und werden bei Gelegenheit in einem eigenen Task angeglichen.

**Noch nicht abgedeckt:** allgemeine Modals (nur Fokusverhalten, siehe „Dialoge (iOS Safari)“), allgemeine Cards (nur die unten beschriebenen Varianten), allgemeine Dropdowns, Terminologie/Wortwahl.

## Einstieg: Aufgabe → Abschnitt

| Aufgabe | Abschnitt |
|---|---|
| Farbe, Status, Badge wählen | [Farben/Theme](#farbentheme) (Farbsemantik), [Badges](#badges), [Linker Statusrand](#linker-statusrand) |
| Button, Aktion | [Buttons](#buttons), [Zeilenaktionen](#zeilenaktionen), [Seitenkopf](#seitenkopf) |
| Breite, Mobil, Container-Queries | [Responsive Schwellen](#responsive-schwellen) |
| Formular, Dialog | [Formulare & Labels](#formulare--labels), [Formulare im Seitenkopf](#formulare-im-seitenkopf), [Bearbeiten-Overlay](#bearbeiten-overlay), [Dialoge (iOS Safari)](#dialoge-ios-safari) |
| Seitenkopf, Umschalter, „Zurück“ | [Seitenaufbau und Seitenkopf](#seitenaufbau-und-seitenkopf), [Ansichten-Umschalter](#ansichten-umschalter) |
| Suche, Filter, Zeitraum | [Such- und Filterbedienung](#such--und-filterbedienung) |
| Liste, Tabelle | [Tabellen](#tabellen), [Terminliste](#terminliste-datumsblock-liste), [Zeitleisten-Listen](#zeitleisten-listen-mit-zuständen-verleih) |
| Kennzahlen über der Liste | [Statistikkarten](#statistikkarten) |
| Startseite, Dashboard, Aufgaben-Kacheln | [Startseite](#startseite) |
| Detail-, Einstellungs-, Hilfeseite | [Detail-Seiten](#detail-seiten-read-onlyedit), [Einstellungsseiten](#einstellungsseiten-account-organisation), [Hilfeseiten](#hilfeseiten) |
| Welche gemeinsame Komponente gibt es? | [Komponentenindex](#komponentenindex), [Automatisch geprüfte Regeln](#automatisch-geprüfte-regeln) |
| Rechte anzeigen, Auswahl-Cards, QR | [Rechteübersicht](#rechteübersicht-permissionmatrix), [Auswahl-Cards](#auswahl-cards), [QR-Codes](#qr-codes) |

## Farben/Theme

Definiert in `src/styles/app.css`. daisyUI liest die Farbtokens aus `:root`, daher stehen die Werte absichtlich doppelt in `@theme` und `:root` (Workaround, siehe Kommentar dort).

| Token | Wert | Verwendung |
|---|---|---|
| `--color-primary` | `#2a5280` (Dark: `#5b8fd0`) | Blau; treibt alle daisyUI-`primary`-Klassen (`btn-primary`, `text-primary`, Badges, Datumsblock) |
| `--color-error` | `#cc0000` (Dark: `#ff6b6b`) | Feuerwehr-Rot für Fehler, Überfälliges und Destruktives (siehe Farbsemantik) |
| `--color-gold` | `#ffc107` | Menü-Icons (`text-gold`), die Globus-Plakette „Öffentlich“ am Datumsblock (`bg-gold text-black`, siehe „Datumsblock“) und die Aktiv-Linie des `TitleSwitch` (`border-gold/60`); nie als Textfarbe |

Sonst daisyUI-Semantikfarben (`base-100`/`-200`/`-300`, `error`, `success`, `info`, `warning`, `neutral`), keine Hex-Werte oder Arbitrary-Values im Markup.

**Farbsemantik (Überblick):** Eine Farbe hat eine Bedeutung, unabhängig vom Träger (Zeilenfläche, Rand, Badge, Zahl, Band, Button).

| Farbe | Bedeutung | Träger (Details im jeweiligen Abschnitt) |
|---|---|---|
| `error` (Rot) | Fehler, Überfälliges, Destruktives; negative Geldwerte; Pflichtstern | Zeilenrand/Badge Verleih „Überfällig“, `btn-error`, `text-error` in Statistikkarten, Ausgabe/Kassenstand < 0, Statusband „abgelaufen“, Pflichtstern in `Field` |
| `warning` (Gelb) | Offene Aufgabe zur Entscheidung; bald fällig; drohender Konflikt | Zeile „Antrag offen“, Statusband „bald fällig“, offene Buchungen, Verleih-Konflikt, Navigationszähler |
| `success` (Grün) | Gültig, aktiv, Einnahme | Mitgliederrand „aktiv“, Statusband „gültig“, Einnahme/Kassenstand > 0, ✓ „vergeben“ |
| `primary` (Blau) | Primäraktion, wartet auf Entscheidung (nur Verleih), Fristzähler, laufend | `btn-primary`, Datumsblock, Verleih „Offene Anfrage“, laufende Kassen-Veranstaltung |
| `accent` (Türkis) | Fehlende Information | „Geburtsdatum fehlt“; außerdem Inventar-Tag „PSA“ und QR-Code |
| `info`, `secondary` | Zustände bzw. Statuswerte ohne Handlungsbedarf | Kinderfeuerwehr `info`, Jugend `secondary`, Tags (`TAG_STYLES`) |
| `gold` | Dekor, nie Text | siehe Tabelle oben |

**Hervorgehobene Listenzeilen:** Die Farbe sagt, was zu tun ist, deshalb nie dieselbe Farbe für verschiedene Bedeutungen.

| Farbe | Bedeutung | Beispiel |
|---|---|---|
| Gelb (`warning`) | Offene Aufgabe, über die jemand entscheiden muss (Ausnahme Verleih: dort `primary`, Gelb steht für Konflikt, siehe „Zeitleisten-Listen mit Zuständen“) | „Antrag offen“ in `/members` (Zeile `bg-warning/10`, linker Rand, Badge `badge-warning badge-outline`) |
| Türkis (`accent`) | Fehlende Information, die nachgetragen werden soll | „Geburtsdatum fehlt“ in `/members` (Zeile `row-missing` = `accent` 10 %, im Dark-Theme 26 %, weil sie sonst untergeht; Badge `badge-accent` mit `icon-[tabler--alert-triangle]`) |
| Rot (`error`) | Fehler, Überfälliges, Destruktives | Nicht zurückgegeben in `/inventory/lending`, Löschen-Buttons |

Fehlt eine Info, die die Liste bei kleinem Fenster nicht als Spalte zeigt, steht zusätzlich ein Hinweisband über der Liste (`MissingBirthDateBand`: `rounded-box border border-accent/60 bg-accent/10`, Icon, Zähler, Link auf den Filter), nur für Nutzer, die es nachtragen können. Neue Hinweise dieser Art nehmen die passende Zeile, keine eigene Farbe. `accent` steht zusätzlich für den Inventar-Tag „PSA“ und den QR-Code; auf Mitgliederlisten kommt das nicht vor.

## Typografie

- `--font-heading`: **Oswald** (700) für `<h1>`.
- `--font-body`: **Inter** (400/500), Standard über `app.css`, keine Klasse nötig.
- `font-mono` nur für technische Werte (Schlüssel, Thema, Betreff/Text mit Platzhaltern, Header); Rechte-Auswahl und übrige Felder bleiben in Body-Schrift.

**Seitentitel:** Der `<h1>` entsteht nur in `PageHeader`, nie freistehend (Ausnahme: Fehlerseiten 403/404/500, Login-Karten ohne `Layout`-Nav).

**Listenabschnitte:** `h2` mit `text-lg font-semibold mb-2`. Selbst angelegte Inhalte (z. B. „Eigene Vorlagen“ in `/mail/templates`) stehen vor mitgelieferten, mit `border-l-4 border-primary pl-4`, `text-primary` und einem `divider` davor.

Weitere Heading-Ebenen (`h3`) sind nicht festgelegt. Bei Bedarf hier ergänzen, nicht frei erfinden.

## Icons

Quelle: [Tabler Icons](https://tabler.io/icons) über `@iconify/tailwind4`. Icons nur als `<Icon name="icon-[tabler--trash]" />` mit vollständigem Klassenliteral (nie zusammengesetzt, sonst erzeugt Tailwind sie nicht); Namen stehen auf tabler.io. Strichstärke: Tabler-Standard 2 ([Begründung](style-guide-rationale.md#icons)).

## Buttons

Die Bedeutung hängt an der Farb-/Outline-Kombination:

| Klasse | Bedeutung |
|---|---|
| `btn btn-primary` (solid) | Primäre Aktion / Haupt-CTA (Speichern, Anlegen) |
| `btn btn-error` (solid) | Destruktive Aktion, die **direkt** ausführt (z. B. Löschen-Button im Bestätigungsdialog) |
| `btn btn-outline btn-error` | Destruktiver **Trigger**, der zuerst einen Bestätigungsdialog öffnet — solid nur für den ausführenden Button im Dialog |
| `btn rsvp-yes` / `rsvp-no` (`app.css`) | Zu-/Absage und Ausladen (Termine): getönte Fläche mit farbigem Text/Icon statt transparenter Kontur. Offen: beide getönt; gewählt: `btn-success`/`btn-error` gefüllt, Gegenseite schwächer getönt (`rsvp-dim`); gesperrt: grau (`rsvp-lock`), eine schon gegebene Antwort behält ihre Farbe (`rsvp-keep-yes`/`rsvp-keep-no`). In `join` mit `ms-0!`, damit die Mittel-Border nicht überlappt. Siehe `rsvpTone` in `src/routes/events.tsx` |
| `btn btn-ghost` | Sekundäre/tertiäre Aktion, Navigation (Navbar-Links, Dropdown-Trigger) |
| `btn btn-outline btn-primary` | Sekundäre Hauptaktion neben der primären (z. B. „Kopieren“ in `DetailActions`); in der `join-item`-Pillengruppe des `QuickRangeFilter`: aktives Preset, inaktive Geschwister `btn-outline btn-neutral` |
| Pillen im `FilterDialog` (Chips, Schnellauswahl) | Aktiv = gefüllt, inaktiv = `btn-outline` (siehe „Such- und Filterbedienung“) |
| `btn` (ohne Farb-Modifier, `join-item`) | Neutrale Pagination-Controls; Ausnahme: aktuelle Seite = `btn btn-primary` |

Größen: `btn` (ohne Modifier) für Aktionen innerhalb einer Seite (Header-Zeile), `btn-sm` für kompakte, `btn-xs` für sehr kompakte Kontexte (z. B. Tabellenzelle).

## Badges

- Tag-Badges: `badge badge-sm`, neutral (`badge-ghost`) als Standard.
- Die mitgelieferten Vorlagennamen haben feste Stile (`TAG_STYLES` in `components/tag-badges.tsx`, Name ohne Groß-/Kleinschreibung): Fahrzeug `badge-primary`, Atemschutz `badge-info`, Gerät `badge-secondary`, PSA `badge-accent`, Sonstiges `badge-neutral`, Hydrant `badge-secondary badge-outline`. Bei mehreren Treffern erscheinen alle als Badge, das Icon trägt der erste.
- Sichtbarkeit (Termine): `VisibilityBadge` (`components/visibility-badge.tsx`), `badge badge-sm` mit Icon. „Öffentlich“ `badge-primary font-semibold` (gefüllt, Globus), „Alle eingeloggten Nutzer“ und „Nur ausgewählte Mitglieder“ `badge-ghost` (Users, Schloss). In der Terminliste (intern) steht über dem Titel eine Überzeile (`text-xs font-bold uppercase tracking-wider`): „Öffentlich“ in `text-primary`, sonst „Intern“ in `opacity-60`. Der Datumsblock trägt die Sichtbarkeit zusätzlich (siehe „Datumsblock“). Kein Label-Feld in der Detailansicht.
- Termin-Tags (`EventTagBadges`): `badge badge-sm badge-outline` plus Farbe des Tags (`badge-error` Pflicht, `badge-info` Übung usw. aus `lib/event-tags.ts`); das ist die Ausnahme zum Status-Vorbehalt unten. Die Sichtbarkeit steht als gefülltes Badge davor.
- Ergebnis-Anzeige (z. B. Prüfergebnis): daisyUI-`status`-Punkt (`status status-success` / `status-error` / `status-neutral`) mit Klartext daneben, kein Badge.
- `badge-success`, `badge-warning` und `badge-error` sind dem Status vorbehalten (Prüffrist, Verleih), nie für Tags.

## Touch-Ziele

Bei `pointer: coarse` (Handy, Tablet) sind interaktive Elemente mindestens 44×44 px. Das regelt zentral `src/styles/app.css` (`min-height: 2.75rem` für `.btn`, `.join-item`, Menü-Einträge; `min-width` nur für icon-only Buttons). Checkboxen bleiben klein (daisyUI-Größe); die Trefferfläche entsteht über das umgebende `<label>` mit `pointer-coarse:min-h-11`. Einzelne Buttons bekommen dafür keine eigenen Klassen.

## Responsive Schwellen

Alle Schwellen an einer Stelle. `@…` sind Container-Queries (Breite des Containers, nicht des Viewports), `sm`/`md`/`lg` Viewport-Breakpoints.

| Schwelle | Breite | Wirkung | Abschnitt |
|---|---|---|---|
| `sm` | 640 px | Formular-Grids, Label des `ApplyButton`, Terminliste (Abstand, Datumsblock `w-16`), Auswahl-Cards (2 Spalten), feste Leiste der Anmeldetabelle | siehe Ausnahmen unten |
| `md` | 768 px | **Mobil**: kompakter Pager, icon-only `RowAction`, `table-cards`, statische `.filter-bar`, Leiste für Kassenbuchungen | unten |
| `lg` | 1024 px | Hauptnavigation: Sidebar statt Drawer, Globalsuche als Feld statt Lupe | „Navigation“ |
| `@sm` | 384 px | Kategorie-Auswahl Inventar (`<select>` darunter), `SummaryBadge` Stufe 1 | „Statistikkarten“ |
| `@md` | 448 px | `ActionMenu`: inline darüber, „⋯“-Menü darunter | „Nebenfunktionen im „⋯“-Menü“ |
| `@xl` | 576 px | Hauptaktion verliert darunter ihr Label; `StatGrid` 3 Spalten statt Wischleiste; Kategorie-Auswahl: nur Icons bis hier | „Icon-only“, „Statistikkarten“ |
| `@2xl` | 672 px | **Leitschwelle Seitenkopf**: Nebenfunktionen mit Label; `TitleSwitch` darunter Dropdown; `SummaryBadge` Stufe 2 | „Icon-only“ |
| `@3xl` | 768 px | Ausnahme `/events/:id`: Labels der Nebenfunktionen bis hier aus | „Icon-only“ |
| `@4xl` | 896 px | `StatGrid`: alle Karten in einer Zeile (bei < 7 Karten), größeres `StatCard`-Padding; `SummaryBadge` Stufe 3 | „Statistikkarten“ |
| `@6xl` | 1152 px | `StatGrid` ab 7 Karten in einer Zeile; `SummaryBadge` Stufe 4 | „Statistikkarten“ |
| 890 px | Header-Breite | `TitleSwitch`: darunter Icon-Leiste, darüber Text; Hilfe-Link-Rahmen (`@max-[890px]`) | „Ansichten-Umschalter“ |
| 1090 px | Header-Breite | Ausnahme `hideLabel` in `/cash?view=report` und `/members?view=training` | „Icon-only“ |

- **Mobil = `md` (768 px / `48rem`).** Darunter: kompakter Pager, icon-only Zeilenaktionen, statische `.filter-bar`. Neue Mobil-Umschaltungen nutzen `md`, nicht `sm`. Ausnahme: Die Hauptnavigation (Drawer/Burger-Menü, Sidebar, Globalsuche) wechselt bei `lg` (siehe „Navigation“).
- **Ausnahmen:** `sm:` für Formular-Grids (`sm:grid-cols-`, `sm:col-span-`) und das Label des `ApplyButton`; Spalten-Ausblendung (`md:`/`lg:`/`xl:table-cell`); Container-Queries im Seitenkopf (`HeaderAction`) und in der Kategorie-Auswahl des Inventar-Formulars (`@container`: `<select>` unter `@sm`, nur Icons bis `@xl`, darüber Icon + Text; Radios bleiben die einzige submittete Quelle, das `<select>` hat keinen `name`); PageHeader und Monatszeilen der Jubiläumsliste bleiben auch unter `md` sticky.

## QR-Codes

`QrCode` (`src/components/qr-code.tsx`) ist immer dunkel auf Weiß, auch im Dark Mode und im Druck (Scanner-Kontrast); kein `bg-base-*` oder Theme-Farben darum herum ändern. Das Mittel-Icon nennt das Ziel: `world` = Webseite teilen, `calendar` = Kalender abonnieren bzw. Termin hinzufügen.

## Formulare & Labels

daisyUI v5. Die v4-Klassen `form-control`, `label-text`, `input-bordered`, `select-bordered` sind verboten (Grep-Test `daisyui-v4-classes.test.ts`).

- **Text/Select/Textarea/Datum** (`date`, `datetime-local`, `month`): `Field` (`src/components/field.tsx`) mit Floating Label; `placeholder` wiederholt den Labeltext. Pflichtstern (`text-error ml-1`) sitzt in `Field`. Bei leeren, nicht fokussierten Pflichtfeldern zeigt `.req-star` (Script im Layout) den Stern hinter dem Placeholder; er greift bei `required` am Input oder `Field required` (`data-required`), auch ohne natives `required`. Das native Datumsformat kollidiert nicht mit dem Floating Label ([Begründung](style-guide-rationale.md#datumsfelder)).
- **Checkbox/Toggle/Radio:** `<label class="label cursor-pointer justify-start gap-2 pointer-coarse:min-h-11">` um Input + Text.
- **Gruppen** (Radio-Liste, Von/Bis, Kategorie-/Rollen-Auswahl): `Field floating={false}` (`fieldset` + festes Label darüber) bzw. `FieldGroup`.
- **Adressen:** immer `AddressFields` (Formular) bzw. `AddressView` (Ansicht) aus `src/components/address.tsx`: Straße (3) | Nr. (1) / PLZ (1) | Ort (3), mobil einspaltig. `Address` bleibt der Fließtext für Tabellen und Kurzanzeigen.
- **Beispiele/Formatvorgaben:** als `hint` unter dem Feld, nicht als Placeholder.
- **Sonderfälle:** `ChipInput` und Such-Inputs mit Icon bleiben ohne `Field`, nur v5-Klassen.

## Tabs

Tabs (`role="tablist"`, daisyUI `tabs`) schalten Inhalte **innerhalb eines Formulars oder Panels** um. Seitenweite Ansichten sind Sache von `TitleSwitch`, Filter von `FilterDialog`.

- **Panel mit Inhalt** (z. B. Bearbeiten/Vorschau im Vorlagen-Editor): `tabs tabs-lift`, Inhalt in `tab-content bg-base-100 border-base-300 p-4`. Umschaltung per Radio-`input.tab` (kein JS), `aria-label` trägt den Namen.
- **Auswahlleiste ohne eigenes Panel** (z. B. Rollen-Typ-Auswahl): `tabs tabs-border`, `button.tab` mit `tab-active`.

## Bearbeiten-Overlay

Bearbeiten- und Anlegen-Dialoge, die per htmx nachgeladen werden, nutzen `Overlay` und `OverlayContent` (`src/components/overlay.tsx`), Verhalten in `src/browser/overlay.ts`. Nie ein eigenes `<dialog>` mit Inline-`showModal()`-Script bauen.

- **Aufbau:** Kopf (Titel, ✕ nur ab `md`), scrollender Körper, feste Aktionsleiste. Abbrechen links (`OverlayCancel`, ghost), Primäraktion rechts.
- **Größe `full`:** unter `md` Vollbild, die Aktionsleiste bleibt unten fest (Safe-Area). Für Formulare mit mehreren Feldern oder Listen. **`compact`:** unter `md` Bottom-Sheet. Ab `md` immer ein zentriertes Fenster.
- **Öffnen:** Die Hülle einmal pro Seite rendern, der Auslöser lädt per `hx-get` mit `hx-target="#<bodyId>"` und `hx-swap="innerHTML"`. Das Overlay öffnet sich nach dem Swap von selbst; kein `<script>` im Fragment.
- **Fehler:** Antworten mit 422 werden im Overlay angezeigt, es bleibt offen. Standard für alle Overlay-Formulare: Das `<form>` sendet per `hx-post` (`hx-swap="none"`), bei Validierungsfehlern rendert der Handler dasselbe `OverlayContent` mit `error` und den eingegebenen Werten (Status 422), bei Erfolg antwortet `overlayRedirect` (`src/lib/overlay-response.ts`) mit `HX-Redirect` (ohne htmx mit 302). Kein Redirect mit Flash für Validierungsfehler.
- **Eigene Seiten (`/new`, `/:id/edit`) als Overlay:** Dieselbe URL liefert zwei Darstellungen. `isOverlayRequest(c)` (`src/lib/overlay-response.ts`) trennt sie: htmx-Anfragen (ohne `HX-Boosted`/`HX-History-Restore-Request`) bekommen `OverlayContent`, alles andere (direkter Aufruf, Reload, neuer Tab, Link aus Navigation oder Hilfe) die Vollseite mit `Layout`. Die Felder liegen in einer gemeinsamen Komponente für beide Pfade. Der Helper setzt `Vary: HX-Request` und `Cache-Control: private, no-cache`, sonst zeigt der Zurück-Button ein nacktes Fragment. Auslöser bleiben echte Links (`href`) mit `overlayTrigger(href)` als `attrs`, `DetailActions` nimmt `editAttrs`. Die Hülle `<Overlay>` steht einmal auf Liste und Detailseite.
- **Overlay oder Vollseite:** Overlay für Formulare mit wenigen Feldern oder einer Auswahlliste, ohne Inline-Skript. Vollseite bleiben Formulare mit Live-Summe, mobiler Leiste, Karte, Rich-Text, Sub-Zeilen, Editor mit Vorschau oder viele Einstiegspunkte (Kassenbuchung, Veranstaltungen, Inventargegenstand, Mail-Vorlagen, Mitglieder). `returnTo` steht dem Overlay nicht im Weg: Auslöser und `hx-post` tragen es mit (`withReturnTo`), `overlayRedirect` springt dorthin (Kassen-Tags, Kassenevents). Benutzer-Verwaltung (`/admin/users`) und „Neuer Spender“ (`/donors/new`, Skript `src/browser/donor-picker.ts`) sind ebenfalls Overlays; ebenso Ausbildung anlegen/bearbeiten (`/training/new`, `/members/:id/training/:tid/edit`, Skript `src/browser/training-form.ts`, über `overlayOrPage` mit `returnTo`); `/donations/new` bleibt Vollseite (Beleg-Upload, Betrag). Jede Overlay-Route antwortet ohne htmx (direkter Aufruf, Reload, boosted Navigation) mit einer Vollseite (`isOverlayRequest`); Neu-Formulare mit einfachem Aufbau (Rollen, Rollenarten, Jubiläumsjahre) nutzen dafür `overlayOrPage` (`src/lib/overlay-form.tsx`). Reine Fragmente ohne Vollseite (Zuweisungen am Mitglied, Kontoname) leiten direkte Aufrufe auf die zugehörige Seite um.
- **Schließen:** `data-overlay-close` an jedem Button, der nur schließt; sonst Esc oder Backdrop.
- **Fokus:** Das Feld mit `data-autofocus` bekommt den Fokus, auf Touch nie (siehe unten).
- **Bestätigen mit Feldern:** `ConfirmDialog` (`src/components/confirm-dialog.tsx`) für Ablehnen, Ausmustern u. ä.: `compact`, serverseitig gerendert, Felder als `children`, `tone` `error` (zerstörend), `warning` (Ausmustern) oder `primary`. `DeleteDialog` baut darauf auf.
- **Löschen:** `DeleteDialog` (`src/components/delete-dialog.tsx`) ist ein `compact`-Overlay, aber serverseitig mit der Seite gerendert (kein htmx-Nachladen); Auslöser per `showModal()`. Zusätzlicher Inhalt (Hinweise) als `children`, abweichender Button-Text über `confirmLabel`. Keine handgebauten Löschdialoge. Braucht der Dialog ein Pflichtfeld (Konto löschen in `src/routes/account.tsx`: E-Mail eintippen), wird er direkt aus `OverlayContent` mit `size="compact"` gebaut. Der Dialog stoppt die Click-Propagation, damit er in klickbaren Zeilen nicht navigiert.

## Dialoge (iOS Safari)

Dialoge mit Suchfeld (z. B. `AssignmentModalForm` in `src/routes/members.tsx`) dürfen auf Touch-Geräten kein Textfeld automatisch fokussieren. Fehlerbild: Die Liste im Dialog scrollt in iOS Safari beim ersten Öffnen nicht (es scrollt der ganze Dialog), bis man einen Eintrag antippt oder das Gerät dreht; außerdem blinkt ein Cursor ohne Tastatur an einer falschen Stelle.

- `focus()` nur mit `!matchMedia('(pointer:coarse)').matches` aufrufen.
- Nach `showModal()` auf Touch den Standardfokus mit `document.activeElement.blur()` entziehen, denn `showModal()` fokussiert das erste fokussierbare Element selbst.
- Ausnahme: Fokus direkt im Klick-Handler (Nutzergeste, z. B. globale Suche, Platzhalter-Popover in `/mail/templates`) ist unkritisch, die Tastatur öffnet sich wie gewollt.
- Allein der Fokus ist die Ursache; `max-h-dvh`, `transition-none`, `overscroll-contain touch-pan-y` und eine kleinere Listenhöhe sind nicht nötig. Chrome zeigt das Problem nicht ([Begründung](style-guide-rationale.md#dialoge-ios-safari)).

## Navigation

- Sidebar (`src/components/nav-menu.tsx`) statt Tab-Leisten: ab `lg` dauerhaft links (`w-64`, einklappbar auf Icon-Leiste `w-14`), darunter Drawer per Hamburger in der Navbar.
- Untermenüs sind `<details name="nav">` (Akkordeon); die Menüstruktur steht nur in `menuDefinition()`. Neue Seiten dort eintragen, nicht pro Route.
- Dritte Ebene: Ein Eintrag kann `children` haben (z. B. Inventar > Bestand > Prüfvorlagen/Felder). Er bleibt ein Link; die Kinder stehen als verschachteltes `<ul>` (daisyUI-`menu`) darunter und sind nur sichtbar, wenn er oder ein Kind aktiv ist. Kinder erscheinen nur bei sichtbarem Eltern-Eintrag.
- Globale Suche (`src/components/global-search.tsx`, `src/routes/search.tsx`): ab `lg` Feld in der Navbar-Mitte, darunter Lupen-Button mit `<dialog class="modal">`. Kürzel `Strg/Cmd+K` (überall) und `/` (nicht in Eingabefeldern). Treffer gruppiert (Menü, Mitglieder, Inventar, Termine), je Zeile Icon, Titel, gedämpfter Zusatz; max. 5 je Quelle. Neue Quelle = eigener Provider in `search.tsx` mit eigener Rechteprüfung, nie Treffer über Rollengrenzen.
- Suche und Filter der Seite laufen über dieselbe Navbar, siehe „Such- und Filterbedienung“.
- Aktive Unterseite `menu-active`, Obermenü der aktiven Seite fett und offen. Zähler `badge badge-sm badge-warning` (`badge-primary` für Fristen, `badge-error`, sobald im Eintrag etwas überfällig ist, z. B. Verleih); Obermenü zeigt die Summe, außer es ist aktiv.

## Seitenaufbau und Seitenkopf

Jede Seite wird über `Layout` (`src/components/layout.tsx`) gerendert: `<main class="container mx-auto px-4 py-6">` als äußerer Wrapper, direkt darin der Seiteninhalt.

### Seitenkopf

`PageHeader` (`title`, `backHref?`/`backLabel?`, `returnTo?`, `subtitle?`, `actions?`) — Titel links, Aktionen rechtsbündig (Primär zuletzt). Detail- und Formularseiten setzen `backHref` auf die Liste (bei mehreren Einstiegen zusätzlich `returnTo`, siehe unten). Aktionen sind `HeaderAction` (`variant`, `icon`, `label`; setzt `aria-label` + `title`) bzw. `FormActions` (Abbrechen / Speichern & Neu / Speichern). Im Überlaufmenü (`ActionMenu`, unter `@md`) erscheinen Aktionen mit `btn-error`/`btn-warning` als `text-error`/`text-warning`.

### Zurück zum Aufrufer (`returnTo`)

Seiten, die von mehreren Stellen erreichbar sind (Mitglied, Spender, Spende, Veranstaltung, Kassenbuchung, Kasse-Event/-Kategorie, Inventargegenstand und -Prüfung, Verleihvorgang und -anfrage, Antrag, Schulung), führen „Zurück“ zur Seite, von der man kam, nicht pauschal zur Liste. Ein Mechanismus für alle: der Query-Parameter `?returnTo=<Pfad inkl. Query>` (Helper in `src/lib/return-to.ts`).

- **Einstiegslink:** `data-return` am Link (`<a data-return …>`, `RowLink ret`, `MemberLink` hat es schon). Ein Klick-Handler in `layout.tsx` hängt dann `returnTo=<aktueller Pfad + Query>` an, samt Listenfiltern und Seite. Klickbare Tabellenzeilen: `onclick={rowClick(href, true)}`, der Zeilenlink bekommt `ret`.
- **Zielseite:** `const returnTo = returnToOf(c)` (Query, bei POST zusätzlich Formularfeld) und `<PageHeader backHref="/liste" returnTo={returnTo} …>`. Mit `returnTo` heißt der Link „← Zurück“, ohne bleibt „← Zurück zur Liste“ mit `backHref` als Fallback.
- **Kette weiterreichen:** Bearbeiten-Link, Formular-`action`, Abbrechen und Redirect nach Speichern/Aktionen mit `withReturnTo(url, returnTo)` bauen. Abbrechen und Speichern führen zur Detailseite, deren „Zurück“ zeigt weiter auf den ursprünglichen Aufrufer. Ein Hidden-Feld (`<ReturnToField returnTo>`) ist nur nötig, wenn die Form-`action` das Ziel nicht schon in der URL trägt.
- **Sicherheit:** `returnToOf`/`safeReturnTo` lassen nur Pfade der eigenen App durch (`/…`, nicht `//…` oder `https://…`); alles andere entfällt still, es gilt der Fallback.
- **Regel:** Jeder Link auf eine Detailseite bekommt `data-return` (bzw. `ret`/`rowClick(…, true)`), sobald die Seite von mehr als einer Stelle erreichbar ist. Das gilt auch für die Globalsuche (`Hit.ret`). Ausgenommen sind Menü- und „Neu anlegen“-Links.
- **Nicht** Referer oder `?from=` verwenden. Der Browser-Zurück-Button bleibt der Browser-Verlauf: Nach Speichern mit Redirect liegt das Bearbeiten-Formular noch im Verlauf. Die Links der App sind der verlässliche Weg.

### Formulare im Seitenkopf

Speichern/Abbrechen/Verwerfen stehen im Kopf, nicht unter dem Formular. Löschen steht bei Detailseiten nur in der Read-only-Ansicht (siehe „Detail-Seiten“), sonst ebenfalls im Kopf. Jedes Formular bekommt eine feste `id`; der Kopf-Button verweist per `form="<id>"` darauf (kein JS, Enter im Feld funktioniert weiter). Löschen = eigenes kleines `<form>` im Inhalt, Button im Kopf zeigt per `form=` darauf. Bei mehreren Formularen zeigt der Kopf nur auf das Hauptformular.

**Mobile Aktionsleiste (alle Seiten mit `FormActions`):** Unter `md` stehen Speichern (Icon + Label, volle Breite) und, wo vorhanden, Speichern & Neu (Icon-Button links davon) in einer festen Leiste am unteren Rand (`fixed inset-x-0 bottom-0 z-30`, `env(safe-area-inset-bottom)`). Verwerfen und Abbrechen bleiben im Kopf, ebenso Nebenaktionen (Senden, Löschen, Zurücksetzen, Feld-Konfigurator; ab drei Nebenaktionen im „⋯“-Menü, siehe „Icon-only“). Ab `md` steht alles im Kopf, die Leiste entfällt.

- **Umsetzung:** `PageHeader` erkennt `FormActions` im `actions`-Baum und rendert `FormActionBar` als Geschwister **hinter** dem `<header>` (dessen `@container` würde sonst den Bezugsrahmen für `fixed` bilden). Aufrufer ändern nichts. Der Kopf trägt dann `data-bar`; nur dann blendet `app.css` die Kopf-Buttons mit `data-bar-hide` (Speichern, Speichern & Neu) unter `md` aus. Fehlt die Leiste, bleiben sie sichtbar.
- **`summary`:** `FormActions summary={…}` setzt Inhalt über die Buttons der Leiste (Kassenbuchung: Betrag und Kurzfassung, `EntrySummary` in `src/routes/cash.tsx`). Das Flag `mobileBar` gibt es nicht mehr.
- **Platz unten:** `main:has(.form-action-bar)` bekommt unter `md` Innenabstand (6 rem, mit `summary` 9 rem), damit das letzte Feld nicht verdeckt wird. Eigene `pb-…`-Klassen an Formularen entfallen.
- **Tastatur:** Auf Touchgeräten blendet `app.css` die Leiste aus, solange ein Textfeld, eine Textarea oder ein `contenteditable` den Fokus hat. Enter speichert weiter, weil die Buttons per `form=` am Formular hängen.
- **Overlays:** Gilt nicht für `OverlayContent`; dort ist die Aktionsleiste Teil des Overlays (siehe „Bearbeiten-Overlay“).
- **Offen:** `viewport-fit=cover` fehlt in `layout.tsx`; `env(safe-area-inset-bottom)` ist deshalb in Safari 0 (harmlos). Wird es später gesetzt, braucht es einen eigenen Audit für Navbar, Drawer und Toasts.

### Icon-only (Container-Queries)

Eine Leitschwelle für alle Seiten (dazu kommen `@xl` für die Hauptaktion und die zwei `hideLabel`-Ausnahmen unten), gemessen an der Header-Breite (Container, nicht Viewport): **`@2xl` = 672 px** (Tablet hochkant und größer).

- **Unter `@2xl`** (Handy hochkant und quer): `TitleSwitch` als Dropdown, Nebenfunktionen (`HeaderAction`/`ActionMenu`) nur Icon (`aria-label`/`title` tragen den Namen). Die Hauptaktion siehe unten.
- **Ab `@2xl`**: alle Buttons mit Label, `TitleSwitch` als Icon-Leiste (< 890 px) oder Text, per Container-Query.
- **Hauptaktion (`variant="primary"`) behält ihr Label bis `@xl` (576 px)**, Nebenfunktionen verlieren es schon unter `@2xl`. Unter `@xl` ist alles icon-only. Gilt zentral über `ActionContent`; Hauptaktionen mit Handbau-Label (z. B. `CalendarSwitch`) nutzen `@max-xl:hidden`.
- **Kein `hideLabel` mit eigener Schwelle.** Ausnahmen: `/cash?view=report` blendet die Labels der Nebenfunktionen bis 1090 px aus (`hideLabel="@max-[1090px]:hidden"`), damit der Umschalter dort mit 890 px auskommt; dieselbe Schwelle nutzen die Gruppierungs-Buttons in `/members?view=training` (Titel als Text plus drei beschriftete Buttons braucht ca. 1090 px Header-Breite); `/events/:id` blendet die Labels der Nebenfunktionen bis `@3xl` (48 rem) aus (`hideLabel="@max-3xl:hidden"`); außerdem `hideLabel="hidden"` für Buttons, die auf jeder Breite nur Icon zeigen (z. B. der Mail-Protokoll-Button in `/events/:id`), weil Titel plus Labels sonst nicht passen. Eigene `@max-…`-Schwellen pro Seite sind nicht erlaubt. Gilt auch für Labels in Kopfzeilen-Nebenelementen (`@max-xl`/`@max-2xl` bei Statistik-Umschaltern bleiben davon unberührt).
- **Platzbedarf prüfen:** Der Kopf mit dem größten Bedarf ist `/cash?view=report` (ca. 651 px bei Icon-Leiste + 4 beschrifteten Buttons). Neue Köpfe müssen bei 672 px Header-Breite ohne Überlauf passen; wer mehr braucht, bündelt Nebenfunktionen in `ActionMenu` oder lässt Labels per `hideLabel="hidden"` weg.

### Nebenfunktionen im „⋯“-Menü

Sind es mehrere Sekundäraktionen (z. B. CSV, Drucken, Wiederöffnen in `/cash?view=report`), kommen sie in `ActionMenu` (`src/components/page-header.tsx`) statt als einzelne `HeaderAction`:
- Ab Header-Breite `@md` inline als Buttons (Label erst ab `@2xl`, vorher icon-only), darunter gebündelt in einem `btn btn-outline` mit `dots`-Icon und `aria-label` „Weitere Aktionen“; im Menü steht immer Icon + Label.
- Nur Nebenfunktionen gehören hinein. Die Hauptaktion (Primär, z. B. „Abschließen“, „Neue Buchung“) bleibt als `HeaderAction variant="primary"` immer sichtbar, auch auf dem Handy; sie steht rechts neben dem Menü.
- Einträge sind `HeaderAction`-Props (`icon`, `label`, `href` bzw. `onclick`/`attrs`); nicht erlaubte Einträge als `false` übergeben, der Rest rückt nach; leer = kein Menü.
- Komplexe Nebenfunktionen mit mehreren Teilaktionen (z. B. Bewerbungslinks in `/members`) erscheinen im Menü nicht als einzelner Link, sondern mit `menu-title` und derselben Zeile wie im Dropdown (`ApplicationLinkRows`: Status-Icon, Kopieren/Teilen als Hauptbutton, Öffnen, Einstellungen; Touch-Ziele `h-11`).
- Ab drei Nebenfunktionen oder wenn der Umschalter breit ist, ist das Menü der Normalfall auf schmalen Köpfen; bei einer Nebenfunktion reicht eine icon-only `HeaderAction`.

### Sticky

Gestapelt von oben nach unten, jede Ebene klebt direkt unter der vorigen:

| Ebene | Element | z-index | Sichtbar |
|---|---|---|---|
| 1 | Hauptnav | 40 | immer |
| 2 | `PageHeader` | 20 | immer |
| 3 | `.filter-bar` (nur die Sonderfälle oben) | 15 | ab `md` (darunter `static`, da mehrzeilig zu hoch) |
| 3 | `.month-row td` (Monatszeilen der Jubiläumsliste, `/anniversaries`) | 10 | immer (auch unter `md`) |
| 3 | `.group-head` (gemeinsamer Spaltenkopf der gruppierten Ausbildungsliste, `/members?view=training`) | 10 | ab `md` (darunter entfällt er, die Karten tragen `data-label`) |

Der `Pager` klebt unten am Viewport (`z-10`, `z-30` solange die Seitenwahl offen ist) und ist immer sichtbar; Details siehe „Haupt-Listen-Tabellen“.

- Offsets laufen über CSS-Variablen in `app.css` (`--nav-h`, `--header-h`); nie feste Pixel/rem-Werte inline. Neue sticky Ebene = neue Variable + Eintrag in dieser Tabelle.
- Sticky-Elemente brauchen einen deckenden Hintergrund (`bg-base-100`/`bg-base-300`).
- Popover/Dropdowns (`QuickRangeFilter`, `TitleSwitch`, Pager-Seitenwahl) liegen über allen Ebenen unterhalb der Hauptnav (`z-20` bis `z-50` bzw. Top Layer); neue sticky Ebenen bleiben unter dem `PageHeader` (z-index < 20).
- Kein Vorfahr darf `overflow` ≠ `visible` haben, sonst bricht Sticky. Deshalb stehen Pager und `.filter-bar` **außerhalb** von `overflow-x-auto`-Wrappern.
- Sticky gilt nur innerhalb des Eltern-Elements: `.filter-bar` und Liste/Tabelle müssen im selben Container liegen, ohne Zwischen-Wrapper mit kurzer Höhe. Fehlerbild: Die Leiste scrollt nach kurzer Strecke weg.
- `display: contents` am Sticky-Element selbst ist wirkungslos; Klasse an das umgebende `<div>` setzen.
- `--header-h` ist geschätzt (4rem). Ändert sich die Höhe des `PageHeader`, muss der Wert mit.

## Ansichten-Umschalter

Wenn eine Seite zwei bis drei gleichwertige Ansichten derselben Daten hat (z. B. `/donations`: Zuwendungen | Spender; `/roles`: Funktionen | Funktionstypen), stehen sie als Umschalter im Seitentitel statt als eigene Menüeinträge: `TitleSwitch` (`src/components/title-switch.tsx`) als `title` des `PageHeader`.
- Ansicht in der URL (`?view=…`), Links behalten Suche, Zeitraum und `pageSize`; Seite und Sortierung beginnen neu. Standardansicht = kein Parameter. Der Browser-Titel nennt die Ansicht („Spender · Spenden“).
- Die Stufe folgt der **Breite des `.page-header`** (Container-Query, kein Script) und ist auf **allen Seiten gleich**: unter 672 px Dropdown, bis 890 px Icon-Leiste, darüber Text. 890 px ist der Bedarf der breitesten Seite (`/cash?view=report`, dort mit Icon-only-Nebenfunktionen bis 1090 px); wird eine Seite breiter, den Wert in `TitleSwitch` und in den Hilfe-Links (`@max-[890px]`) anheben. Es gibt keine Überlauf-Prüfung.
- Stufe „Text“: feste Reihenfolge, dünner Trenner (1 px, `bg-base-content/20`). Aktiv: `text-2xl` (Header-Standard), fett, Linie `border-b-2 border-gold/60`, `aria-current="page"`. Inaktiv: `text-xl`, `font-normal`, `text-base-content/50`; Hover voller Text plus 1-px-Unterstreichung.
- `icon` je Eintrag ist **Pflicht** (Tabler-Icon, `TitleSwitchItem.icon`): In der Stufe „Icons“ zeigen inaktive Ansichten nur das Icon (Label als `sr-only`). Jeder Link trägt das Label als `title` (Tooltip). Drei Stufen also: Text → Icons → Dropdown.
- Ein Eintrag kann einen Zähler (`count`, `badge badge-sm badge-warning`) tragen; er erscheint nur, solange die Ansicht **nicht** aktiv ist.
- Ansichten mit eigenen Rechten (`/roles`): der Umschalter zeigt nur die lesbaren Ansichten; bleibt eine, entfällt er und es steht nur der Titel.
- Hilfe-Link: Verweist die Seite auf eine Hilfeseite (z. B. `/help/members`), steht er als kleiner Icon-Button **direkt rechts neben dem Umschalter** im `title` des `PageHeader`: `<a class="btn btn-ghost btn-circle btn-sm ml-2 align-middle opacity-60 hover:opacity-100">` mit `icon-[tabler--help]`, `aria-label` und `title` = „Hilfe zu …“, Ziel mit Anker (`#status`); Aufbau der Hilfeseiten: [Hilfeseiten](#hilfeseiten). Nicht in `actions` und nicht im „⋯“-Menü; bewusst dezent, kein Primär-/Neutral-Button. Ohne Umschalter steht er ebenso hinter dem Titel. Zeigt der Umschalter nur Icons (`@2xl:@max-[890px]:`), bekommt der Hilfe-Link zusätzlich einen Rahmen (`@2xl:@max-[890px]:border @2xl:@max-[890px]:border-info/50 @2xl:@max-[890px]:text-info @2xl:@max-[890px]:opacity-100`) und mehr Abstand, damit er nicht wie eine Ansicht wirkt.
- Nicht für Unterseiten mit eigenen Zählern (dort Sidebar) und nicht für Filter (dort `FilterDialog`). Ansichtsspezifische Filter und Aktionen (z. B. Quittungsfilter, „Neuer Spender“) erscheinen nur in ihrer Ansicht.

## Such- und Filterbedienung

Listenseiten haben **keine eigene Such-/Filterleiste**. Die Navbar (`global-search.tsx`) bedient beides:

- **Suche:** Die Seite rendert `PageSearch` (`src/components/page-search.tsx`), ein unsichtbares GET-Formular mit `<input data-page-search data-label="…">` (Parameter `name`, Standard `search`). In der Navbar erscheint ab 1 Zeichen als erster Treffer „Auf dieser Seite suchen: «q»“. Keine Live-Filterung; erst Klick oder Enter sendet das Formular (Vollreload, kein htmx). Der aktive Begriff steht danach im Navbar-Feld hinter einem Badge mit Seitenname und ✕ (setzt nur die Seitensuche zurück); auf Mobil zeigt ein Punkt an der Lupe die aktive Suche.
- **Client-Suche:** `PageSearch client` rendert nur das Feld (ohne Formular, Marker `data-client`); die Navbar löst dann ein `input`-Event aus und die Seite filtert selbst (`/admin`). Der Begriff steht nicht in der URL.
- **Einschränkung ohne Eingabe:** `PageSearch chip={{ label, href }}` zeigt eine Plakette im Navbar-Feld, ✕ folgt `href` (Beispiel: Gegenstand im Verleih).
- **Filter:** `FilterDialog` mit `navbar` (`src/components/filter-dialog.tsx`) rendert nur den Dialog (`data-page-filter`, `data-count`); der Button sitzt rechts vom Suchfeld, auf Mobil neben der Lupe, mit Badge für aktive Filter, und ist nur sichtbar, wenn die Seite einen Dialog hat. Pro Seite und aktiver View höchstens ein Dialog. Abschnittstypen: `chips`, `list`, `toggle`, `select` (Einzelauswahl, „alle“ = leer), `custom` (eigener Inhalt, z. B. `QuickRangeFilter bare`). Beschriftungen: `navFilterLabels()`.
  - **Aufbau:** Abschnittsüberschriften klein, grau, in Großbuchstaben (`text-xs font-semibold uppercase`). Der Titel nennt das Thema („Status“, „Tags“), nicht den Zustand („Alle Status“). `chips` sind runde Pills (`rounded-full`).
  - **Schnellauswahl** (`quick`): setzt nur die Felder darunter, gesendet wird erst mit „Anwenden“. Die zur Auswahl passende ist gefüllt, die übrigen `btn-outline`. Labels sagen selbst, was sie enthalten („Nicht ausgeschieden“), ohne Zusatztext.
  - **Chip-Farben** (`FilterOption.tone`): wie die Badges des Werts (`STATUS_BADGE_CLASS`), z. B. Aktiv `btn-success`; ohne Badge-Farbe neutral. Aktiv = gefüllt, inaktiv = `btn-outline`.
- **Zwei Formulare:** Suche und Filterdialog sind getrennte GET-Formulare. Jedes trägt den Zustand des anderen sowie Sortierung und View als Hidden-Felder mit, sonst geht er beim Absenden verloren.
- **Anwenden:** Änderungen im Dialog wirken erst mit „Anwenden“ (kein Sofort-Anwenden).
- **„Zurücksetzen“** steht als Text-Button (`btn btn-ghost btn-sm text-primary`) rechts in der Titelzeile des Dialogs, nicht in der Aktionsleiste, immer sichtbar (auch bei noch nicht angewendeten Änderungen). Die Aktionsleiste enthält nur „Abbrechen“ und „Anwenden“. Es setzt nur die Felder im Dialog auf den Standard zurück (bei `QuickRangeFilter` über `base` der Seiten-Standard); der Dialog bleibt offen, es wird nichts gesendet. Es gibt keinen Reset-Link (`resetHref` entfällt).

⚠️ Abweichung im Code: `import` (Zusammenfassung mit Aktionen) und `admin` (Konfiguration: Schalter „nur schreibbare“) behalten die Klasse `filter-bar` (`src/styles/app.css`); Sticky-Verhalten siehe „Sticky“. Neue Seiten nutzen sie nicht.

### Zeitraum-Filter

Seiten mit Von/Bis-Filter nutzen `QuickRangeFilter` (`src/components/quick-range-filter.tsx`) und lösen die URL über `parseRange` (`src/lib/quick-range.ts`) auf. Er steht als `custom`-Abschnitt (`bare`) im `FilterDialog`. Das Popover bietet Presets, „Relativ“ und „Benutzerdefiniert“; Datumsfelder erscheinen nur bei „Benutzerdefiniert“. Das Feld zeigt bei Standard und „Benutzerdefiniert“ nur den Zeitraum („01.12.2026 – 15.03.2027“), bei Presets und „Relativ“ Name plus Zeitraum darunter. URL: `range=<preset-id>|rel|custom`; bei `rel` zusätzlich `rel=P<n><D|W|M|Y>` und `dir=past|future|both`. Angewendet wird mit dem gemeinsamen `ApplyButton` (unter `sm` nur Icon). Links, die den Bereich erhalten sollen, übernehmen `rangeParams(range)`.

### Status-Filter

Wenige feste Zustände (z. B. Alle/Anstehend/Erledigt) sind ein `select`-Abschnitt im `FilterDialog` (Einzelauswahl, leer = „Alle“, Standard); mehrere gleichzeitige Werte sind `chips` (mit `tone` in Badge-Farbe; mit `color` und `icon` als Karten bzw. Segmentleiste). Beispiele: `/cash` (Status, Richtung als Chips bzw. Karten), `/inventory/inspections` (`select`). Längere Auswahlen (Kategorien, Veranstaltungen) sind `list` mit Suche.

## Tabellen

Zwei Kategorien. Entscheidend ist nur, ob die Tabelle die **primäre Datenliste ihres Tabs/ihrer Seite** ist, nicht eine Breiten-Einschränkung (`max-w-*` ist ein zusätzlicher Modifier auf Wrapper/Tabelle). Neue Tabelle zuerst einer Kategorie zuordnen, dann deren Muster kopieren; innerhalb einer Kategorie sind Klassen und Empty-State-Padding identisch.

### Haupt-Listen-Tabellen
(members, donors, donations, applications, anniversaries, `admin.tsx`-Tabs)

- `class="table table-zebra w-full"`
- Sortierbare Spalten, wo fachlich sinnvoll (Klick auf Spaltenkopf, `SortIcon` als Indikator).
- Pagination bei potenziell langen Listen: `Pager` (`src/components/pager.tsx`, gekürztes Fenster: erste/letzte Seite, aktuelle ±1, „…“; ab 8 Seiten Sprechblase zur Seitenwahl) mit `sticky bottom-0 z-10 bg-base-100 border-t` (klebt unten am Viewport). Der Pager steht **außerhalb** des `overflow-x-auto`-Wrappers (siehe Sticky-Regeln). Unter `md` bricht er nie um: Zähler, Seitengrößen-Select (nur `aria-label`) und aktuelle Seite; die Seitenwahl läuft immer über die Sprechblase, auch bei ≤ 7 Seiten.
- Empty State: Ist die Liste leer, entfällt die Tabelle samt Kopf. Stattdessen steht `<p class="text-center opacity-50 py-8">{leerer-Text}</p>`, der erklärt, warum nichts angezeigt wird (z. B. Filter, Zeitraum). Pager (und Navbar-Filter) bleiben sichtbar. Umgesetzt in members (inkl. Bewerbungen, `/applications` leitet auf `/members?status=requested`), donations (Spenden und Spender), Ausbildungsübersicht, Inventar (Liste, Felder, Vorlagen, Prüfvorlagen, Prüfungsübersicht). Jubiläen und Termine zeigen bei leerer Liste ebenfalls nur den Absatz. `admin.tsx` hat keine Leerzeile ([Begründung](style-guide-rationale.md#empty-state)).

### Kleine Inline-Sub-Tabellen
(alle Tabellen, die nicht die primäre Datenliste sind, z. B. Rollen-/Berechtigungs-Listen in `admin.tsx`, Zuweisungen in `members.tsx`, Teilnehmer-/Prüfungs-Tabellen in `events`, `training`, `inventory`, `import`)

- `class="table w-full"` (kein `table-zebra`); `w-full` ist der Standard, `table-sm` oder `max-w-*` nur, wenn der Platz es verlangt (z. B. `table-sm` in `mail-templates.tsx`, `max-w-2xl` in `donations.tsx`)
- Keine Sortierung, keine Pagination
- Empty State: `<tr><td colspan={N} class="text-center opacity-50 py-4">{leerer-Text}</td></tr>` (`py-4` statt `py-8`, kompakter)

### Anmeldetabelle mit Zeilenaktionen (`#rsvp-rows`)

Nur Termine (`events.tsx`, CSS in `app.css`): Die Zu-/Absage-Buttons einer Zeile (`data-buttons`) erscheinen erst bei Hover, Fokus oder Auswahl (Tipp/Klick); sonst steht an gleicher Stelle das Status-Icon (`data-status`). Unter `sm` wird die gewählte Zeile zur festen Leiste am unteren Rand. Neu eingetragene Zeilen blinken kurz (`row-flash`, respektiert `prefers-reduced-motion`). Kein allgemeines Tabellenmuster; für andere Listen nicht übernehmen, ohne es hier zu verallgemeinern.

### Karten unter `md` (`table-cards`)

Breite Tabellen (viele Spalten, kein sinnvolles Ausblenden) werden unter `md` zu Karten: `table-cards` auf `<table>`, `data-label={Spaltenname}` auf jedem `<td>` (CSS in `app.css`). `thead` entfällt, leere Zellen werden ausgeblendet, Zellen zeigen Label links und Wert rechts. Kein `overflow-x-auto` nötig. Zellen ohne Wert bekommen `data-empty` und entfallen in der Karte. Zellen ohne `data-label` (z. B. Name/Titel) erscheinen als Kartenkopf ohne Label; mit `max-md:col-start-*`/`row-start-*` wird das Grid je Zeile angeordnet. Im Einsatz u. a. in Mitglieder, Ausbildung, Spenden, Leihe, Inventar (Felder, Vorlagen, Prüfungen) und Admin-Benutzer; weitere Listen folgen ([Begründung](style-guide-rationale.md#table-cards)). Klickbare Zeilen (`onclick`) bleiben unverändert.

### Linker Statusrand

Listenzeilen tragen ihren Zustand als linken Rand. Mechanik für alle Listen: ab `md` `border-l-4` an der **ersten Zelle** (am `tr` wird er dort nicht gezeichnet), ohne Zustand `border-l-transparent`; unter `md` (Karten) am `tr` (`max-md:border-l-4!` plus `max-md:border-l-<farbe>!`). Die Farben folgen der Farbsemantik.

| Liste | Farbe → Zustand |
|---|---|
| Mitglieder (`/members`) | Farbe des `StatusBadge`: aktiv `success`, Jugend `secondary`, Kinderfeuerwehr `info`; andere Status ohne Farbe; Bewerbungen `warning` |
| Verleih (`/inventory/lending`) | überfällig `error`, offene Anfrage `primary`, Konflikt `warning` (Tabelle siehe „Zeitleisten-Listen mit Zuständen“) |
| Kassen-Veranstaltungen | laufend `primary`; vergangen mit offenen Buchungen `warning` |
| Katalogeintrag (Nachweisliste) | abgelaufen `error`, bald fällig `warning`, sonst transparent |

### Zeilenaktionen

Jede Aktion in einer Tabellenzeile (Bearbeiten, Löschen inkl. Modal-Auslöser, Kopieren, Aktivieren, ↑/↓) ist eine `RowAction` (`src/components/row-action.tsx`): `btn btn-xs` mit Icon, das Label verschwindet unter `md` (`max-md:hidden`). `aria-label` ist immer das Label, `title` standardmäßig ebenfalls; bei deaktivierten Buttons trägt `title` die Begründung. Icons (Tabler): Bearbeiten `pencil`, Löschen `trash`, Kopieren `copy`, Aktivieren `check`, Ablehnen `x`, Deaktivieren `ban`, ↑/↓ `arrow-up`/`arrow-down`. Nicht betroffen: Buttons außerhalb von Tabellenzeilen.

## Terminliste (Datumsblock-Liste)

Chronologische Einträge mit hervorgehobenem Datum (`/events`, `/events/public`, Komponente `EventCards`) sind **keine Tabelle und keine Card**: kein Zebra, kein Rahmen, kein Schatten, keine Kartenfläche ([Begründung](style-guide-rationale.md#terminliste)); Trennung allein durch Abstand.

- Monatsüberschrift `h2 text-xl font-bold` über dem ersten Eintrag des Monats (technisch im Wrapper dieses Eintrags).
- Eintrag: `flex gap-3 sm:gap-4`, Wrapper mit `mb-6`. Links der Datumsblock (siehe unten), rechts Textspalte `min-w-0` (Titel `font-medium`, Zeitzeile/Beschreibung `text-sm opacity-70`, Tag-Badges zuletzt).
- Aktionen (Löschen) rechtsbündig in der Zeile als `RowAction`.

### Datumsblock

Element für Termine in `EventCards`; `/cash?view=events` nutzt dieselben Farben: `bg-primary text-primary-content rounded-box w-14 sm:w-16` mit Tag (fett, groß), Monat in Versalien und Jahr abgeblasst. Feste Höhe `h-16 self-start` (nicht `py-*`), damit er unabhängig von der Zeilenhöhe gleich groß bleibt.

| Variante | Darstellung |
|---|---|
| Öffentlicher Termin | gefüllt (`bg-primary`) mit Globus-Plakette `bg-gold text-black` an der Ecke (Icon immer dunkel, auch im Dark Mode) |
| Interner Termin | nur Umriss (`border-2 border-primary text-primary`) |
| Kassen-Veranstaltung (Tabelle) | `bg-primary text-primary-content`, bei vergangenen `bg-base-300` |

## Zeitleisten-Listen mit Zuständen (Verleih)

`/inventory/lending` zeigt Vorgänge und offene Anfragen in einer Monats-Zeitleiste (eine Tabelle, Monatszeilen als Zwischenüberschriften, ein `thead`). Der linke Zeilenrand (siehe „Linker Statusrand“) trägt die Dringlichkeit:

| Zeile | Rand | Badge |
|---|---|---|
| Nicht zurückgegeben (abgeholt, Frist vorbei) | `border-l-error` (Zeitraum `text-error`) | `badge-error` |
| Abholung offen (Frist vorbei, nie abgeholt; Datenpflege) | `border-l-warning` | `badge-warning` |
| Offene Anfrage | `border-l-primary` | `badge-primary badge-outline` |
| Offene Anfrage mit Konflikt | `border-l-warning` + Dreieck `text-warning` vor dem Zeitraum | wie oben |
| Abgelehnte Anfrage | transparent, Zeile `opacity-60` (nur auf Auswahl im Filter) | `badge-ghost` |

Rot = eingetreten, Primär = wartet auf Entscheidung, Gelb = drohender Konflikt. Am selben Tag stehen Anfragen vor Vorgängen. Ist der Standard eines Mehrfach-Filters nicht „alles“, nennt der Button genau, was gilt („Alle außer Abgelehnt“).

## Kassen-Veranstaltungen (`/cash?view=events`, `/cash/events/:id`)

Abwandlung der Datumsblock-Liste als Tabelle (`table-cards` unter `md`): links Datumsblock (siehe „Datumsblock“), Spalten Name / Offen / Ergebnis. Laufende Veranstaltungen tragen einen Balken in `primary` und das Badge „Läuft“.

- **Gruppen:** „Laufend und anstehend“ ist immer sichtbar (`h2`), „Vergangen“ ist ein einklappbares `details` im Archiv-Stil (kleine graue Versalien-Überschrift mit Icon, Zähler und Gesamtergebnis; Tabelle auf `bg-base-200/60` mit dünnem Rand ab `md`). Jahrestrenner nur, wenn die Gruppe mehrere Jahre umfasst.
- **Offen:** Offene Buchungen erscheinen nur als gelbes Badge („{amount} offen ({count})“), das Ergebnis schließt sie aus. Vergangene Veranstaltungen mit offenen Buchungen bekommen einen Balken in `warning`.
- **Detail:** Kopf mit Zeitraum, Termin-Link und Primäraktion „Neue Buchung“; Statistikkarten für Einnahmen, Ausgaben, Ergebnis und Offen. Die Offen-Karte ist eine filternde Kachel (Link auf `/cash?status=open&event=<id>`). Darunter Verhältnisbalken und Buchungstabelle mit offenen Buchungen zuerst.

## Startseite

`/` (`src/routes/home.tsx`, Daten in `src/lib/home.ts`) ist ein Dashboard statt einer Weiterleitung. Eine Seite für alle; jeder Block erscheint nur mit dem passenden Recht, die Seite ist nie leer.

- **Aufbau:** Begrüßung (`PageHeader`, Untertitel Datum), Schnellaktionen, „Aufgaben“, „Demnächst“, „Kennzahlen“. Schnellaktionen und Aufgaben kommen mit der Seite, „Demnächst“ und „Kennzahlen“ laden einzeln per HTMX (`hx-trigger="load"`); ein Fehler betrifft nur seinen Block.
- **Schnellaktionen:** `btn btn-sm btn-soft` mit Icon in einer Zeile, mobil waagerecht scrollbar. Quelle ist `createLinks` (`src/components/nav-menu.tsx`), daher rechtegefiltert. Ohne passende Rechte entfällt die Zeile.
- **Aufgaben:** bis 3 Einträge eine gemeinsame Liste ohne Zwischenüberschriften (eigene zuerst), ab 4 zwei Gruppen mit `h3` („Für mich“, „Für den Verein“): `text-xs font-semibold uppercase tracking-wide opacity-80`. Kacheln und Hinweiszeilen stehen nach Dringlichkeit (rot, gelb, Info), bei gleicher Stufe in fester Reihenfolge; ein Teilausfall einer Quelle zeigt einen `alert-soft alert-warning` über der Liste. „Für mich“ zeigt höchstens 3 Einträge, sortiert überfällig, bald fällig, offen. Vereinsaufgaben sind `StatCard`s (nur mit Recht und Zähler > 0) und Hinweiszeilen. Ist nichts offen, steht „Alles erledigt“ (auch für Mitglieder mit verknüpfter Person); ohne Aufgabenquelle entfällt der Block.
- **Antwort in der Zeile:** Steht genau ein Termin ohne Antwort aus, trägt die Aufgabenzeile `RsvpInline` (Zusagen/Absagen, `rsvp-yes`/`rsvp-no`, wie in der Terminliste); Titel und Buttons stehen nebeneinander, nie Buttons im Link. Nach dem Klick ersetzt HTMX das Formular durch `RsvpInlineResult` (Badge „Zugesagt“/„Abgesagt“, bei gesperrter oder voller Anmeldung „Antwort nicht mehr möglich“); die Zeile bleibt bis zum nächsten Laden. Ab zwei offenen Terminen steht eine Sammelzeile ohne Buttons, die auf `/events` verlinkt.
- **Dringlichkeit:** Die Zahl bleibt neutral, die Farbe steht nur im linken Rand (siehe „Linker Statusrand“): `error` überfällig, `warning` Entscheidung nötig, `primary` wartet. Zeilen sind `rounded-box bg-base-200 border-l-4`, Kacheln nutzen `accent` der `StatCard`.
- **Demnächst:** die nächsten 5 Termine mit Datumsblock wie in der Terminliste (Wochentag ergänzt; öffentlich gefüllt mit Globus-Plakette, intern nur Umriss, siehe „Datumsblock“). Der Block zeigt nie Jahr oder Uhrzeit: Die Detailzeile nennt Uhrzeit (entfällt bei ganztägigen Terminen) und, nur wenn der Termin nicht im laufenden Jahr liegt, das Datum mit Jahr. Eigene Antwort als `status`-Punkt mit Text, Zeilen durch `divide-y` getrennt; daneben Jubiläen des nächsten Monats mit Icon nach Art (`users` Mitgliedschaft, `shield` Dienst, `award` beides, Text als `aria-label`), gefiltert nach dem Mitgliederbereich des Nutzers wie `/anniversaries`. Ohne Jubiläen nehmen die Termine die volle Breite.
- **Kennzahlen:** `StatsBar` (`home_statsVisible`) mit neutralen `StatCard`s, erst ab zwei Kennzahlen. Jede Kennzahl hat ihr eigenes Recht; der Kassenstand verlangt mindestens `cash:read`, Mitgliederzahlen folgen dem Mitgliederbereich. Zeiträume beziehen sich auf das Geschäftsjahr der Kasse (ohne Einstellung das Kalenderjahr).
- **Systemhinweise** (nur wenn zutreffend): Mail-Konflikte und SMTP fehlt (`system:admin`); fehlgeschlagene Mails (7 Tage, Link auf `/mail/logs`) auch für `mail:send` und `mail:templates`; Impressum und Quittungs-Pflichtfelder auch für `org:write`.

## Statistikkarten

Kennzahlen über der Liste (`/members`, `/donations`, `/inventory/lending`, `/cash`); als Überblick, nicht als Daten.

- Raster über `StatGrid` (`src/components/stat-card.tsx`, `cols` = Kartenzahl): Wrapper `@container mb-6`; unter `@xl` wischbare Leiste (Scroll-Snap, Kartenbreite 44 %), ab `@xl` 3 Spalten, ab `@4xl` alle Karten in einer Zeile, bei sieben und mehr Karten erst ab `@6xl`.
- Karte: immer über `StatCard` (`src/components/stat-card.tsx`), nie lokal nachbauen: `stat bg-base-200 rounded-box px-3 py-2 @4xl:p-4` mit `stat-title text-xs`, `stat-value text-2xl @4xl:text-3xl`, optional `stat-desc text-sm`.
- Zahlenfarbe nur mit Bedeutung: `text-error` Überfälliges (nur bei > 0), `text-warning` Offenes, `text-info`/`text-success` Zustände; sonst neutral.
- Geldbeträge (Kasse): Einnahme `text-success`, Ausgabe `text-error`; Kassenstand grün bei > 0, rot bei < 0, sonst neutral; Ergebnis nur bei < 0 rot. Stornierte/gegenbuchte Einträge `opacity-50 line-through`. Ein Zusatz wie „nach offenen Posten“ steht neutral als `stat-desc`. Der gedruckte Kassenbericht bleibt ungefärbt.
- Klickbare Karte (`href`): `hover:bg-base-300`, `focus-visible`-Rahmen und ein Icon oben rechts (`opacity-50`), das auch auf Touch sichtbar ist: `filter` = filtert die Liste, `arrow-right` = wechselt die Ansicht. Eine Filterkarte ist nur klickbar, wenn sie etwas zählt (Wert > 0); bei Wert 0 ist sie reine Anzeige ohne Link (so `/members`, `/training`, `/cash`). Nicht klickbare Karten haben kein Icon. *Bekannte Abweichung im Bestand:* `/donations` („Offen“) und `/inventory/lending` („Überfällig“, „Anfragen“, „Geplant“) lassen die Karte auch bei Wert 0 klickbar; sie werden nicht stillschweigend übernommen.
- Trifft der Filter der Liste genau eine Karte (exakter Vergleich der Filterwerte, ohne Suche/Rollenfilter), hat sie `ring-2 ring-primary`, `aria-current` und das Icon `x`; Klick hebt den Filter auf (`selected`). Eine gewählte Karte bleibt auch bei Wert 0 klickbar, sonst ließe sich der Filter über die Karte nicht mehr aufheben. Bei mehreren oder keinen Treffern keine Hervorhebung.
- Zustandszahlen (Anzahl je Status, z. B. Mitglieder, Verleih) zählen über den ganzen Bestand und ignorieren Suche und Filter der Liste. Summen und Durchschnitte über einen Zeitraum (z. B. Spenden) folgen dem Filter der Liste; der Zeitraum steht im Filter sichtbar daneben.
- Der Link einer Karte muss die Liste so öffnen, dass sie dieselbe Zahl zeigt: Zustandskarten heben einen Standardzeitraum der Liste auf (z. B. `start=&end=` im Verleih), Zeitraumkarten behalten die aktuellen Filter (z. B. Spenden „Offen“).
- Umschalter: Karten immer in `StatsBar` (`src/components/stats-bar.tsx`) – antippbare Leiste mit Chevron, eingeklappt ohne Label, dafür mit Kurzfassung als `SummaryBadge`s (`summary`) mit Stufe: 0 immer, 1 ab `@sm`, 2 ab `@2xl`, 3 ab `@4xl`, 4 ab `@6xl` (dort alle Kennzahlen der Karten); darunter wischbar statt abgeschnitten. Animiert (`grid-template-rows`), Zustand in `localStorage` unter `<seite>_statsVisible` (`"0"` = eingeklappt). Nur in der Ansicht, die Karten hat; kein Schalter im Seitenkopf.

## Detail-Seiten (Read-only/Edit)

Jede Detailseite im Umfang (members, inventory, events, roles, role-types, donors, donations, admin/users, admin/permissions) öffnet zuerst read-only:

- `GET /:id` = Read-only-Ansicht (`ViewGrid` + `ViewField` aus `src/components/field.tsx`, nie lokal neu definieren), `GET /:id/edit` = Formular. Ohne Schreibrecht leitet `/:id/edit` auf `/:id` um (entfällt bei `/inventory/fields`, `/inventory/inspection-templates`, `/inventory/templates`: ein einziges Recht `inventory:configure`, kein Leserecht). „Neu“-Formulare öffnen direkt im Bearbeiten-Modus.
- Listen-Zeilenklick (auch bei Einträgen der Terminliste) führt auf `/:id`. Jede Zeile mit `onclick`-Navigation enthält in der Hauptzelle zusätzlich einen `RowLink` (`src/components/row-link.tsx`) mit demselben Ziel, damit sie per Tastatur und Screenreader erreichbar ist. Nach Speichern: Redirect auf `/:id` + Toast; bei Validierungsfehler im Formular bleiben.
- Read-only-Header: `DetailActions` (`src/components/page-header.tsx`) – „Löschen“ (`btn-outline btn-error`, nur mit Löschrecht), optional „Kopieren“ (`copyHref`, `btn-outline btn-primary`), rechts davon „Bearbeiten“ (`btn-primary`, `pencil`, nur mit Schreibrecht).
- Formular-Header: `FormActions` mit `cancelHref` (Abbrechen → `/:id`, Rückfrage bei Änderungen), Verwerfen (nur bei ungespeicherten Änderungen sichtbar), Speichern. Kein Löschen im Formular.
- Ausgenommen: anniversary-years, applications, Einstellungsseiten ohne Datensatz (`/admin/config`, `/organisation`, `/account`).

### Detailseiten mit Frist-Status (Schulung `/training/:id`, Katalog `/training/catalog/:id`)

Abweichung vom `ViewGrid`-Muster, weil der Status die Hauptinformation ist:

- **Statusband** direkt unter dem Kopf: `rounded-box border px-4 py-3`, Icon, fette Zeile (Status), darunter `text-sm opacity-70` mit Datum und Abstand („seit 12.03.2025 · vor 3 Monaten“). Farbe nach der Regel „Hervorgehobene Listenzeilen“: `error` abgelaufen, `warning` bald fällig, `success` gültig, neutral (`border-base-300 bg-base-200`) ohne Ablauf bzw. ersetzt. `role="status"`, `data-status` trägt den Zustand.
- **Zeitleiste** darunter (nur mit beiden Daten): Von-/Bis-Datum mit Icon, `progress` in der Statusfarbe, `text-xs` Gültigkeitsdauer.
- **Felder** als `dl` (`sm:grid-cols-2`) mit Tabler-Icon vor dem Label. Leere Felder entfallen, kein „–“. Keine Cards, auch nicht für die Felder.
- **Kopf:** Titel der Sache im `<h1>`, Bezug (Mitglied, Veranstalter, Aktiv/Archiviert) im `subtitle`. „Bearbeiten“ ist die Hauptaktion; „Löschen“ und Sprung zum Katalogeintrag stehen im `ActionMenu` (Ausnahme zur `DetailActions`-Regel oben, weil der Kopf sonst überläuft). Löschen mit `DeleteDialog triggerless`, ausgelöst vom Menüeintrag.
- **Katalogeintrag:** `StatsBar` (einklappbar, `training_catalog_statsVisible`, Kurzfassung als `SummaryBadge`) mit `StatGrid` und `StatCard` (abgelaufen, bald fällig; nur bei vorhandenen Nachweisen; bei > 0 Zahl in `text-error`/`text-warning` und getönte Kachel (`border-error/60 bg-error/10`, bzw. `warning`)), darunter Notizen als Absatz und die Nachweisliste (`table-cards`). Sortierung nach Dringlichkeit (abgelaufen, bald fällig, gültig, ohne Ablauf), dann Ablaufdatum. Der linke Rand (siehe „Linker Statusrand“) trägt `error`/`warning`, sonst transparent. Fristen als `StatusBadge`, sonst Punkt (`status`) mit Klartext.

## Einstellungsseiten (`/account`, `/organisation`)

Seiten ohne Datensatz-Detailansicht gliedern sich in Abschnitte: `<section class="mb-8">` mit `h2 text-xl font-semibold mb-4`, darunter `card bg-base-200 shadow` mit `card-body`. Breite `max-w-4xl mx-auto`. Aktionen in der Karte stehen in `card-actions`, damit Buttons nicht auf volle Breite wachsen.

- Schalter (z. B. Benachrichtigungen) sind `toggle toggle-sm` im Label-Muster aus „Formulare & Labels“; speichern sie sofort (`onchange` mit `requestSubmit()`), steht ein Hinweis `text-xs text-base-content/60` in der Karte.
- Der Bereich „Gefahrenbereich“ ist eine normale Karte, nicht rot umrandet; Rot steckt nur im auslösenden Button (`btn btn-outline btn-error`, siehe „Buttons“).
- Externe Links tragen `icon-[tabler--external-link]` (kein Textzeichen „↗“).

## Hilfeseiten

`/help/<thema>` (`src/routes/help.tsx`); Texte unter `help.<thema>.*` in i18n.
- Gerüst: `Layout` → `max-w-4xl mx-auto` → `PageHeader` mit `backProps(from)`; Untertitel = Hero-Text + `HelpLink(from)` (+ optional Sprunglink in die Fachseite). Die Themenkarte auf `/help` und die Route verlangen dasselbe Recht.
- Abschnitte: `Section` mit `collapsible={false}`, `class="scroll-mt-48"` und stabiler englischer `id` (`status`, `rights`, `flow`, `tips`, `trouble` …), gleiche IDs auf allen Seiten. Reihenfolge: Erklärabschnitte, dann `tips`, zuletzt `trouble`.
- Fehlerfälle: Komponente `HelpCases` (`<details id="case-N">`, „Ursache“/„Lösung“ aus `help.common.*`, `OpenCaseOnHash` öffnet per Anker). Fehlerfall-Titel zitieren die echte Meldung; vorhandene i18n-Keys der Meldung wiederverwenden statt neu zu formulieren.
- Schritte: nummerierte Liste, runder `bg-primary`-Zähler (`h-7 w-7`), Überschrift fett, Text `opacity-80`.
- Hinweise: `alert-info` für Merksätze, `alert-warning` für Fallstricke, keine weiteren Alert-Arten.
- Kacheln: Erklärkarten `rounded-box border border-base-300 p-4` im `sm:grid-cols-2`-Raster; Themen `card card-border bg-base-100 border-base-300`. Tipps („Wusstest du schon?“) heben sich bewusst ab: `card bg-base-200` ohne Rahmen, Badge „Tipp“ (`badge badge-sm badge-ghost`). Auf `/help` steht die Tipps-Karte als Banner unter der Überschrift „Entdecken“, getrennt von den Themenkarten („Funktionen erklärt“). Auf Fachhilfeseiten höchstens zwei Tipps (`TipCards max`) plus Link „Alle Tipps ansehen“ nach `/help/tips`; Abschnittstitel „Tipps zu …“, der Name „Wusstest du schon?“ gehört nur zu `/help/tips`.
- Rechte-Badges: `badge-primary` = Nutzer hat das Recht, `badge-ghost` = nicht. Textlinks `link link-primary`.
- Links im Fließtext: Linkwort im i18n-Text als `[Wort]` markieren, per `linkify(text, href | null)` auflösen; kein Suchen nach Phrasen im Text. Ohne Recht auf das Ziel `null` übergeben (Klartext), nie einen toten Link zeigen.
- Tipps: `src/lib/help-tips.ts` je Bereich (`area`) mit Titel, Text, Beispiel, `href` und `perms`.

## Rechteübersicht (`PermissionMatrix`)

Zeigt, was ein Nutzer darf **und was nicht** (`/account`, `/admin/users/:id`); Komponente in `src/components/permission-badges.tsx`, nie lokal nachbauen.

- Kopfzeile „X von N Rechten vergeben“, darunter Tabelle `table table-sm` (Bereich × Ansehen/Schreiben/Löschen): ✓ `text-success` = vergeben, ✕ `opacity-40` = fehlt, `·` = das Recht gibt es für den Bereich nicht. Fehlendes ist grau, nicht rot (Rot bleibt Fehlern und Destruktivem vorbehalten).
- Rechte, die nicht ins Schema Ansehen/Schreiben/Löschen passen, stehen darunter als Liste „Weitere Einzelrechte“ (✓ bzw. ✕ plus Label, fehlende in `opacity-60`).
- Jedes Symbol trägt einen `sr-only`-Text („Ja“, „Nein“, „Nicht vorgesehen“); die Bedeutung hängt nicht allein an Form und Farbe.
- Die Matrix zeigt immer **alle** Rechte, auch bei Nutzern ohne Rechte. Rollen-Chips stehen darüber, nicht in der Matrix.
- Auf `/account` steht sie in einem zugeklappten `<details class="group">` (Summary `text-sm font-semibold text-primary` mit `chevron-down`, der bei `group-open:` dreht). Auf `/admin/users/:id` ist sie ein offener Abschnitt unter den Feldern (`h2 text-lg font-semibold`).
- Die Live-Vorschau im Benutzerformular (`EffectivePermissions` in `admin.tsx`) zeigt weiterhin nur vergebene Rechte als `PermissionBadges`.

## Auswahl-Cards

Muster für „eine von wenigen Optionen wählen“ (z. B. Vorlagenauswahl in `GET /inventory/new`); nicht für Listen oder Daten.

- Raster: 1 Spalte, ab `sm` 2, ab `lg` 3, ab `2xl` auf `max-w-6xl` begrenzt; alle Cards gleich hoch (`h-full`), ab `sm` mindestens `min-h-28`.
- Größe wächst mit dem Viewport: bis `sm` `p-4`, Avatar `size-10`; ab `sm` `p-5`, `size-12`, `gap-4`; ab `lg` `p-6`, `size-14`, Titel `text-lg`, Beschreibung `line-clamp-3`. Inhalt oben ausgerichtet.
- Die ganze Card ist ein Link (`card card-border bg-base-100 border-base-300`), Hover `border-primary`, Tastaturfokus `focus-visible`-Rahmen.
- Inhalt: `TagAvatar` (Icon + Farbe aus `TAG_STYLES`, ohne Eintrag dezent neutral) links, rechts Textblock mit `space-y-1` (ab `lg` `space-y-1.5`): Titel (`font-medium`), Beschreibung (`text-sm opacity-70 line-clamp-2`), Zählzeile (`text-sm opacity-60`, Nullteile entfallen).
- Die Option „leer/ohne“ steht zuerst und ist gestrichelt (`border-dashed`).

## Komponentenindex

Gemeinsame Komponenten werden nie lokal nachgebaut. Der Index wird vom Drift-Test gegen den Code geprüft (Datei und Export müssen existieren).

| Komponenten | Datei | Zweck |
|---|---|---|
| `PageHeader`, `HeaderAction`, `ActionMenu`, `FormActions`, `DetailActions` | `src/components/page-header.tsx` | Seitenkopf, Aktionen, Detail-/Formular-Header; `FormActions` rendert unter `md` die Leiste `FormActionBar` (nicht exportiert, kommt über `PageHeader`) |
| `TitleSwitch` | `src/components/title-switch.tsx` | Ansichten-Umschalter im Titel |
| `HelpLink` | `src/components/help-link.tsx` | Hilfe-Link neben dem Titel |
| `PageSearch` | `src/components/page-search.tsx` | Seitensuche in der Navbar |
| `FilterDialog`, `ToggleFilter` | `src/components/filter-dialog.tsx` | Filterdialog (ToggleFilter: `src/components/toggle-filter.tsx`, nur Sonderfälle) |
| `QuickRangeFilter`, `ApplyButton` | `src/components/quick-range-filter.tsx` | Zeitraum-Filter |
| `StatCard`, `StatGrid` | `src/components/stat-card.tsx` | Statistikkarten und Raster |
| `RsvpInline`, `RsvpInlineResult` | `src/components/rsvp-inline.tsx` | Zu-/Absage direkt in der Startseiten-Aufgabenzeile (HTMX) |
| `StatsBar`, `SummaryBadge` | `src/components/stats-bar.tsx` | Einklappbare Statistikleiste |
| `RowAction` | `src/components/row-action.tsx` | Aktionen in Tabellenzeilen |
| `RowLink` | `src/components/row-link.tsx` | Zeilenlink für Tastatur und Screenreader |
| `Pager` | `src/components/pager.tsx` | Seitenwahl unter Listen |
| `Field`, `FieldGroup`, `ViewGrid`, `ViewField` | `src/components/field.tsx` | Formularfelder und Read-only-Ansicht |
| `AddressFields`, `AddressView`, `Address` | `src/components/address.tsx` | Adressen |
| `QrCode` | `src/components/qr-code.tsx` | QR-Code |
| `PermissionMatrix`, `PermissionBadges` | `src/components/permission-badges.tsx` | Rechteübersicht |
| `VisibilityBadge` | `src/components/visibility-badge.tsx` | Sichtbarkeit von Terminen |
| `StatusBadge` | `src/components/status-badge.tsx` | Mitgliedsstatus |
| `TagAvatar` | `src/components/tag-badges.tsx` | Tag-Icon in Auswahl-Cards (`TAG_STYLES` ebenda) |
| `ConfirmDialog` | `src/components/confirm-dialog.tsx` | Bestätigung mit optionalen Feldern als `compact`-Overlay (`tone` error/warning/primary) |
| `DeleteDialog` | `src/components/delete-dialog.tsx` | Bestätigungsdialog zum Löschen (`compact`-Overlay) |
| `Overlay`, `OverlayContent`, `OverlayCancel` | `src/components/overlay.tsx` | Bearbeiten-Overlay (htmx, mobil Vollbild) |
| `ReturnToField` | `src/components/return-to-field.tsx` | Hidden-Feld für `returnTo` |
| `Icon` | `src/components/icon.tsx` | Tabler-Icons |
| `ChipInput` | `src/components/chip-input.tsx` | Chip-Eingabe |

## Automatisch geprüfte Regeln

Diese Regeln prüft `src/tests/style-guide-rules.test.ts` (Textsuche über `src`). Ein roter Test heißt: Code anpassen, nicht die Allowlist im Test erweitern, außer die Regel hier ändert sich ebenfalls.

| Regel | Abschnitt |
|---|---|
| `<h1>` nur in `PageHeader` (Ausnahmen: Fehlerseiten, Login, 403-Fallback in `organisation.tsx`) | Typografie |
| Keine Hex-Farben und keine Arbitrary-Farbwerte (`bg-[#…]`, `text-[rgb(…)]`) im Markup; Ausnahmen `theme-color`-Meta und `QrCode` | Farben/Theme |
| `hideLabel` nur mit den dokumentierten Werten; `@max-[…px]` nur 890 px und 1090 px | Icon-only |
| Icons nur Tabler, jeder Name existiert im Iconset | Icons |
| `StatCard`, `HelpLink`, `ViewGrid`, `ViewField`, `RowAction`, `StatGrid`, `StatsBar`, `Pager` nur einmal definiert, nicht nachgebaut | Komponentenindex |
| `.filter-bar` nur in `admin.tsx` und `import.tsx` | Such- und Filterbedienung |
| Keine daisyUI-v4-Klassen | Formulare & Labels (`daisyui-v4-classes.test.ts`) |
