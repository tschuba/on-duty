# Rollen × Berechtigungen (Standardrollen)

Quelle der Wahrheit: `APP_ROLES` in `src/db/seed.ts`, Permission-Liste in `src/lib/roles.ts`.
Diese Matrix bei jeder Änderung dort mitpflegen. Aufgeführt sind die Werte aus dem Seed.

| Permission                 | Administrator | Bearbeiter | Leser | Vorstand | Führung | Finanzen | Ausbildung | Verleih |
|----------------------------|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `members:read`             |   | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |   |
| `members:write`            |   | ✔ |   | ✔ | ✔ |   |   |   |
| `members:bank-data:read`   |   |   |   |   |   |  ✔ |   |   |
| `members:bank-data:write`  |   |   |   |   |   |  ✔ |   |   |
| `members:delete`           |   |   |   | ✔ | ✔ |   |   |   |
| `system:admin`             | ✔ |   |   |   |   |   |   |   |
| `donations:read`           |   | ✔ |   | ✔ |   |   |   |   |
| `donations:record`         |   | ✔ |   | ✔ |   |   |   |   |
| `donations:delete`         |   |   |   | ✔ |   |   |   |   |
| `donations:issue-receipts` |   |   |   | ✔ |   |   |   |   |
| `applications:read`        |   | ✔ |   | ✔ |   |   |   |   |
| `applications:record`      |   | ✔ |   | ✔ |   |   |   |   |
| `applications:review`      |   |   |   | ✔ |   |   |   |   |
| `applications:manage`      | ✔ | ✔ |   | ✔ |   |   |   |   |
| `inventory:read`           |   |   | ✔ | ✔ | ✔ |   |   |   |
| `inventory:manage`         |   |   |   | ✔ | ✔ |   |   |   |
| `inventory:configure`      |   |   |   | ✔ | ✔ |   |   |   |
| `inventory:inspect`        |   |   |   | ✔ | ✔ |   |   |   |
| `inventory:inspection:delete` |   |   |   | ✔ | ✔ |   |   |   |
| `lending:read`             |   |   | ✔ | ✔ | ✔ |   |   | ✔ |
| `lending:manage`           |   |   |   | ✔ |   |   |   | ✔ |
| `org:read`                 |   |   | ✔ | ✔ | ✔ | ✔ |   |   |
| `org:write`                |   | ✔ |   | ✔ | ✔ |   |   |   |
| `org:tax-data:read`        |   |   |   | ✔ |   | ✔ |   |   |
| `org:tax-data:write`       |   |   |   |   |   | ✔ |   |   |
| `import:run`               | ✔ |   |   |   |   |   |   |   |
| `member-roles:read`        | ✔ | ✔ |   | ✔ | ✔ |   |   |   |
| `member-roles:write`       | ✔ | ✔ |   |   |   |   |   |   |
| `member-roles:delete`      | ✔ |   |   |   |   |   |   |   |
| `member-role-types:read`   | ✔ | ✔ |   | ✔ | ✔ |   |   |   |
| `member-role-types:write`  | ✔ |   |   |   |   |   |   |   |
| `member-role-types:delete` | ✔ |   |   |   |   |   |   |   |
| `anniversary-years:read`   | ✔ | ✔ |   | ✔ | ✔ |   |   |   |
| `anniversary-years:write`  | ✔ | ✔ |   |   |   |   |   |   |
| `anniversary-years:delete` | ✔ |   |   |   |   |   |   |   |
| `mail:templates`           | ✔ |   |   |   |   |   |   |   |
| `cash:report`              |   |   |   | ✔ |   |   |   |   |
| `cash:read`                |   |   |   |   |   |   |   |   |
| `cash:manage`              |   |   |   |   |   | ✔ |   |   |
| `cash:cancel`              |   |   |   |   |   |   |   |   |
| `cash:lending`             |   |   |   | ✔ |   |   |   | ✔ |
| `cash:reopen`              |   |   |   | ✔ |   |   |   |   |

## Hinweis

- Die Hilfeseite `/help/rights` zeigt dem Benutzer seine tatsächlichen Rechte aus `PERMISSIONS`/`PERMISSION_AREAS`. Neue Rechte erscheinen dort automatisch, nur das Label in `PERMISSION_LABELS` pflegen.

- `cash:manage` schließt `cash:read`, `cash:report`, `cash:cancel` und `cash:lending` ein (Auswertung in `hasCash`, `src/lib/cash.ts`), `cash:read` schließt `cash:report` ein. `cash:reopen` ist bewusst nicht eingeschlossen (Vier-Augen-Hürde). Die Spalten zeigen nur die Seed-Vergabe, nicht die eingeschlossenen Rechte.
- Die Rolle „Verleih“ gibt es seit der Kasse (180). Sie ist geschützt und liegt nur im Seed (`APP_ROLES`), Bestandsinstallationen bekommen sie beim nächsten Start (`src/entrypoint.ts`: Migration, dann Seed).
- Änderungen an Standardrollen brauchen eine Migration, wenn ein Recht auf bestehende (auch selbst angelegte) Rollen kopiert werden soll; die Vergabe nur an eine Standardrolle übernimmt der Seed (Vorbild `events:manage`). Der Seed ergänzt nur fehlende Einträge, daher: der Seed nur fehlende Einträge ergänzt (zuletzt `drizzle/0026_role_permissions_backfill.sql`).
- Neue Permission-Werte (Enum) und ihre Vergabe an Standardrollen dürfen nicht in derselben Migration stehen, und Drizzle führt alle offenen Migrationen in einer Transaktion aus (Postgres: „unsafe use of new value"). Deshalb legt eine Migration nur den Enum-Wert an, die Vergabe übernimmt `APP_ROLES` im Seed beim nächsten Start (`src/entrypoint.ts` führt Migration und Seed nacheinander aus).

## Mitglieder-Eingrenzung nach Status

Eine Rolle mit `members:read`/`write`/`delete` kann optional auf Status eingegrenzt werden (Kinder, Jugend, Aktiv, Passiv, Fördernd, Ausgetreten, Verstorben). Nichts angehakt = alle (wie bisher). Gilt für Liste, Detail, Bearbeiten, Löschen, Export und Jubiläen; Zugriff außerhalb → 404. Die Startseite (`/`) hält sich daran: Mitgliederzahl, Ein-/Austritte und der Jubiläen-Block zählen nur Mitglieder im Bereich der Rolle, die Jubiläen außerdem nur mit `members:read`.

- Mehrere Rollen: Sichtbereiche werden vereinigt; eine Rolle ohne Eingrenzung ergibt „alle“. Je Recht getrennt berechnet.
- Der Status ist abgeleitet: ein Statuswechsel (z. B. Geburtstag Jugend → aktiv) verschiebt das Mitglied automatisch aus dem Bereich.
- Nicht gescopt: Mail-/Termin-Empfängerlisten, Spenden-, Verleih-, Ausbildungs- und Importseiten; Bankdaten-Rechte wirken nur innerhalb des Bereichs.

## Startseite (`/`)

Eine Seite für alle; jeder Block prüft sein Recht serverseitig (auch die nachgeladenen Fragmente `/home/soon` und `/home/stats`). Details und Darstellung: `docs/style-guide.md` → „Startseite“.

| Block | Recht |
|---|---|
| Schnellaktionen | je Aktion wie im Menü (`createLinks`): `events:manage`, `members:write`, `donations:record`, `cash:manage`, `inventory:manage`, `lending:manage` |
| Für mich (Leihe, Leihanfrage, Ausbildung, Termin ohne Antwort) | keines; nötig ist ein Login, der über `persons.userId` mit einer Person (für Ausbildung und Termine mit einem aktiven Mitglied) verknüpft ist |
| Kachel Offene Anträge | `applications:read` |
| Kachel Quittungen offen | `donations:issue-receipts` |
| Kacheln Offene Kassenposten, Spenden ohne Kassenbuchung | `cash:manage` |
| Kachel Prüfungen überfällig | `inventory:read` |
| Kachel Leihen nicht zurückgegeben / Leihanfragen / Abholung nicht erfasst | `lending:manage` |
| Kachel Neue Nutzer | `system:admin` |
| Hinweise Mail-Konflikte, fehlgeschlagene Mails, SMTP | `system:admin` |
| Hinweise Impressum, Quittungs-Pflichtfelder | `org:write` (Quittungsfelder nur für lesbare Reiter) |
| Termine | Sichtbarkeit wie `/events` |
| Jubiläen | `members:read`, gefiltert nach Mitgliederbereich |
| Kennzahl Mitglieder | `members:read`, Mitgliederbereich |
| Kennzahl Spenden | `donations:read` |
| Kennzahl Kassenstand | `cash:read` (schließt `cash:manage` ein); `cash:report` allein genügt nicht |
| Kennzahl Inventar | `inventory:read` |
| Kennzahl Verleih | `lending:read` oder `lending:manage` |
| Kennzahl Ausbildung | `training:read` |
