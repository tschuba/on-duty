# Beitragen

Beiträge sind willkommen. Bitte halte dich an folgende Konventionen.

## Branch-Benennung

Branch-Namen sind immer auf **Englisch**.

```
feature/<description>
fix/<description>
chore/<description>
```

## Commit-Nachrichten

Dieses Projekt verwendet [Conventional Commits](https://www.conventionalcommits.org/). Commit-Titel und -Text sind immer auf **Englisch**.

```
<type>[optional scope]: <description>
```

Erlaubte Typen (maßgeblich: `pr-version-bump.yml`): `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `perf`, `ci`, `build`, `revert`

Beispiele:
```
feat: add member export
fix(auth): fix session expiry on OIDC redirect
chore: update dependencies
```

Geprüft wird nur der PR-Titel (siehe „Pull Requests“); einzelne Commits auf dem Branch sind frei, da per Squash gemergt wird.

## Pull Requests

- Kein direktes Pushen auf `master`, ausschließlich per PR. Squash Merge.
- PR-Titel und -Beschreibung sind immer auf **Englisch**.
- Der PR-Titel muss dem Conventional-Commits-Format (erlaubte Typen siehe oben) entsprechen und den Check **PR Title** bestehen (`.github/workflows/pr-version-bump.yml`). Er wird beim Squash Merge zur Commit-Nachricht und bestimmt die Version (siehe „Release“).

## Sprache

| Bereich | Sprache |
|---|---|
| Quellcode, Bezeichner, Routen, Logs | Englisch |
| Code-Kommentare, Tests (Titel, Kommentare) | Englisch |
| Entwicklerwerkzeuge (Git-Hooks, `scripts/`: Kommentare, Ausgaben) | Englisch |
| Dokumentation (README, Docs) | Deutsch |
| UI-Texte | i18n-Datei `src/i18n/de.ts` |

⚠️ Abweichung im Bestand: `.githooks/` und die meisten Skripte in `scripts/` sind noch deutsch. Neue Werkzeuge sind englisch; Bestand wird angeglichen, sobald eine Datei angefasst wird.

⚠️ Abweichung im Bestand: Kommentare und Tests sind überwiegend noch deutsch. Neuer Code und neue Tests sind englisch (Testtitel, Kommentare); Bestand wird angeglichen, sobald eine Datei angefasst wird. Erwartete UI-Texte in Assertions bleiben deutsch.

Log-Nachrichten (Pino) sind durchgehend englisch, ohne Namen, E-Mails oder IBANs; Details als strukturierte Felder (`logger.error({ err }, "…")`).

Keine UI-Texte direkt in Templates, ausschließlich über i18n-Schlüssel. Neue Texte kommen in `src/i18n/de.ts` und werden mit `t("<key>")` verwendet.

## Konstanten statt Magic Values

Zahlen und Strings dürfen nicht direkt im Code stehen — sie erhalten einen benannten Bezeichner.

**Neuer Code** darf keine Magic Values enthalten. **Bestehender Code** wird bereinigt, sobald eine Datei angefasst wird.

Wo Konstanten ablegen:

- Modullokal: als `const` exportieren in derselben Datei
- Projektübergreifend: in `src/lib/constants.ts`

Dasselbe gilt für projektübergreifend genutzte **Funktionen** (nicht nur Konstanten): in eine thematisch benannte `src/lib/*.ts`-Datei (z. B. `flash.ts`, `format.ts`, `list-query.ts`), nicht in eine Catch-all-`utils.ts`/`helpers.ts`.

```ts
// ❌
if (member.age >= 18) { ... }
if (member.status === "active") { ... }

// ✅
const MIN_ADULT_AGE = 18;
const ACTIVE_STATUS = "active";
if (member.age >= MIN_ADULT_AGE) { ... }
if (member.status === ACTIVE_STATUS) { ... }
```

## Lokale Entwicklung

Siehe [README](README.md).

## Datenbankmigrationen

Das Schema steht in `src/db/schema/*.ts` (Einstieg `index.ts`), die Migrationen in `drizzle/`. Migrationen werden **nur generiert**, nie von Hand geschrieben.

**Schema-Änderung**

1. Schema in `src/db/schema/` ändern.
2. `pnpm db:generate` ausführen. Das erzeugt `drizzle/NNNN_<name>.sql`, einen Snapshot in `drizzle/meta/` und den Eintrag in `drizzle/meta/_journal.json`.
3. Die erzeugte SQL-Datei prüfen (Datenverlust? Default für neue `NOT NULL`-Spalten?), SQL, Snapshot und Journal zusammen committen.
4. Lokal mit `pnpm db:migrate` anwenden und `pnpm test` ausführen. Die DB-Tests spielen alle Migrationen ein.

**Reiner SQL-Backfill** (Daten, kein Schema): `pnpm db:generate --custom --name=<name>` legt eine leere Migration an, das SQL kommt hinein.

Beim Start der App (`src/entrypoint.ts`) werden ausstehende Migrationen automatisch angewendet.

**Nie von Hand ändern:** `drizzle/meta/_journal.json`, `when`-Werte und Snapshots. Der Migrator überspringt jede Migration, deren `when` nicht größer ist als das höchste bereits angewendete `created_at`. `src/tests/migration-journal.test.ts` prüft das in der CI.

**Merge-Konflikt im Journal:** Eigene Migration samt Snapshot löschen, auf `master` rebasen und `pnpm db:generate` neu ausführen.

**Ausnahme (Zukunfts-Timestamps):** Tragen die letzten Journal-Einträge ein `when` in der Zukunft (handgesetzt, weil Dev/Prod die Vorgänger schon angewendet hatten), würde ein echter Uhrwert von Prod übersprungen. Dann `pnpm db:generate` ausführen, `when` des neuen Eintrags auf den höchsten bisherigen Wert + 1 setzen, `LEGACY_MAX_IDX` in `src/tests/migration-journal.test.ts` auf den neuen `idx` anheben und dort einen Kommentar ergänzen (Migration, Issue, Grund). Ob eine Migration auf Prod schon angewendet ist, zeigt `select max(created_at) from drizzle.__drizzle_migrations;`. Entfällt, sobald die Uhr die Timestamps überholt hat.

## Mail-Vorlagen

Neue Mail = Katalogeintrag in `src/lib/mail-templates.ts` (Variablen, Pflichtplatzhalter, Beispiele, Builder) + Migration mit der `system`-Zeile in `mail_templates` + `pnpm mail:docs` (erzeugt `docs/mail-variables.md`; ein Test prüft, dass sie aktuell ist).

## Tests

Vor jedem PR (CI prüft zusätzlich beides):

```bash
pnpm typecheck
pnpm test
pnpm check
```

`pnpm test` überspringt die DB-Tests ohne `TEST_DATABASE_URL`. Lokal mit echter DB: `pnpm test:db [Dateien]` (`scripts/test-db.sh`). Das Skript legt im Dev-Stack-Postgres eine frische Wegwerf-DB an, startet Vitest ohne parallele Dateien dagegen und löscht die DB wieder. Eine wiederverwendete DB scheitert beim zweiten Lauf an doppelten Tags.

Biome prüft Lint (`pnpm lint`) und Format (`pnpm format`); `pnpm check` führt beides aus und ist, was der CI-Job `lint` (Pflicht-Check) aufruft. Beide Prüfungen sind Fehler. Zum Korrigieren die Option durchreichen: `pnpm format --write`. Der Format-Lauf von #468 steht in `.git-blame-ignore-revs`.

Geteilte Test-Helper (z. B. Request-Builder) gehören nach `src/tests/test-utils.ts`, geteilte Daten-Fixtures nach `src/tests/fixtures.ts`, nicht pro Testdatei neu definieren.

### Coverage

CI blockt PRs, die die Coverage ggü. `master` verschlechtern, sowie neue Zeilen mit <80% Abdeckung (siehe PR-Kommentar).

Beim Nachziehen von Coverage auf Code, der Entscheidungen mit I/O mischt (z. B. Auth-/Berechtigungsprüfungen): nicht die Logik mit `v8 ignore` wegkommentieren oder in eine separate Pure-Function extrahieren, die die echten Verzweigungen nur nachbildet — beides lässt die eigentliche Entscheidung ungetestet und macht die Metrik hohl. Stattdessen an einer dünnen, stabilen Grenze mocken (der eine externe Call, die eine Query) und die echte Funktion end-to-end durchlaufen lassen.

## Release

Der Check `Bump Version` setzt daraus die Version in `package.json` und pusht einen Bump-Commit auf den PR-Branch:

| Titel | Bump |
| --- | --- |
| `fix:`, `perf:`, `refactor:`, `style:`, `revert:` | patch (nur wenn der PR Image-Dateien ändert) |
| `feat:` | minor |
| Label `major` am PR (bestehender PR) | major |
| `feat!:` / `BREAKING CHANGE` im PR-Text ohne Label `major` | minor, der Check warnt |
| `chore:`, `docs:`, `test:`, `ci:`, `build:` | kein Bump |

Ändert ein PR Dateien, die ins Image einfließen (`src/`, `drizzle/`, `public/`, `package.json`, Lockfile, `Dockerfile`, `tsup.config.ts`, `drizzle.config.ts`, `branding/`, `scripts/zitadel-init.mjs`, `scripts/copy-fonts.mjs`, `scripts/copy-htmx.mjs`; maßgeblich ist `FILTER` in `pr-version-bump.yml`), ist ein Bump-Typ (`feat`, `fix`, `perf`, `refactor`, `style`, `revert`) Pflicht, sonst schlägt der Check fehl. `src/tests/` zählt nicht dazu. Die Typenliste im Workflow `pr-version-bump.yml` ist maßgeblich.

Eigener Major-Release-PR: Actions → „Release Major“ → Run workflow. Der Workflow öffnet einen PR `feat!: release X.0.0` mit Label `major` und angehobener Version.

Nach dem Merge mit neuer Version entstehen Tag `vX.Y.Z` und ein Release-**Draft**; ältere, unveröffentlichte Drafts (inkl. Tags) werden dabei gelöscht. Das Veröffentlichen des Drafts baut die Docker-Tags `latest`, `X.Y.Z`, `X.Y`, `X`; `edge` kommt bei jedem Push auf `master`.

## Lizenz

Beiträge stehen unter der [AGPL-3.0-or-later](LICENSE) (inbound = outbound). Es gibt kein Contributor License Agreement (CLA): Du unterschreibst nichts Zusätzliches, und deine Beiträge stehen unter derselben Lizenz wie das Projekt.
