# Deployment

## Via Coolify

Coolify konsumiert fertige Docker-Images aus ghcr.io — kein Build auf dem Server.
`DATABASE_URL`, `BETTER_AUTH_SECRET` und `ADMIN_PASSWORD` werden von Coolify automatisch generiert (Magic Values in `docker-compose.prod.yml`).

## Ersteinrichtung

### 1. Service anlegen

1. Coolify → **New Resource → Docker Compose**
2. Inhalt von `docker-compose.prod.yml` einfügen
3. Name: `on-duty`

### 2. Umgebungsvariablen setzen

Coolify generiert automatisch (keine manuelle Eingabe nötig):

| Variable | Generiert als |
|---|---|
| `DATABASE_URL` | aus `SERVICE_PASSWORD_POSTGRES` zusammengesetzt |
| `BETTER_AUTH_SECRET` | `SERVICE_PASSWORD_BETTERAUTH` |
| `ADMIN_PASSWORD` | `SERVICE_PASSWORD_ADMIN` |
| `POSTGRES_PASSWORD` | `SERVICE_PASSWORD_POSTGRES` |

Manuell setzen unter **Environment Variables**:

| Variable | Beispiel | Beschreibung |
|---|---|---|
| `ORG_NAME` | `Feuerwehr Musterstadt` | Anzeigename in der App |
| `OIDC_PROVIDER` | `keycloak` | OIDC-Provider-Name |
| `OIDC_CLIENT_ID` | | Client-ID aus dem Provider |
| `OIDC_CLIENT_SECRET` | | Client-Secret aus dem Provider |
| `OIDC_APP_URL` | `https://on-duty.example.com` | Öffentliche App-URL (kein trailing `/`) |

Optional (Defaults in der App):

| Variable | Default | Beschreibung |
|---|---|---|
| `APP_VERSION` | `latest` | Image-Tag |
| `POSTGRES_USER` | `onduty` | DB-Benutzername |
| `POSTGRES_DB` | `onduty` | DB-Name |
| `SESSION_LIFETIME` | `7d` | Session-Gültigkeitsdauer |
| `DB_STATEMENT_TIMEOUT_MS` | `30000` | Abbruch hängender DB-Abfragen der App nach so vielen Millisekunden (`statement_timeout` am Verbindungspool). Migrationen und Seed laufen mit eigenen Verbindungen und sind nicht betroffen |
| `ANNIVERSARY_CUTOFF` | `01-06` | Ehrungstermin für Jubiläen (MM-DD) |
| `TILE_CACHE_DIR` | `./tile-cache` | Verzeichnis für den Kartenkachel-Cache (Compose: Volume `tile-cache`, höchstens 500 MB) |
| `UPLOAD_PATH` | `./uploads` | Verzeichnis für hochgeladene Dateien (Compose: Volume `uploads`). `pg_dump` enthält sie nicht – das Volume separat sichern |
| `TILE_UPSTREAM_HOST` | `tile.openstreetmap.org` | Kachelserver für die Inventarkarte (z. B. eigener Tileserver) |
| `SMTP_HOST` | — | SMTP-Server für E-Mail-Benachrichtigungen bei Anträgen (leer = Versand deaktiviert) |
| `SMTP_PORT` | `587` | SMTP-Port |
| `SMTP_USER` | — | SMTP-Benutzername |
| `SMTP_PASS` | — | SMTP-Passwort |
| `SMTP_FROM` | — | Absenderadresse für E-Mail-Benachrichtigungen |
| `CAP_API_ENDPOINT` | — | Bot-Schutz ([Cap](https://trycap.dev/), selbst gehostet) für `/apply`, `/apply/youth`, `/lend/:itemId`: Endpunkt inkl. Site-Key, z. B. `https://cap.example.org/<siteKey>/`. Nur zusammen mit `CAP_SECRET`; beide leer = Schutz aus. In Produktion Pflicht. Der Cap-Server (Docker-Image, braucht Redis/Valkey) muss öffentlich per HTTPS erreichbar sein und die Client-IP weitergeben |
| `CAP_SECRET` | — | Secret des Cap-Servers für `POST <CAP_API_ENDPOINT>/siteverify` |
| `SENTRY_DSN` | — | Fehlererfassung an ein Sentry-kompatibles Backend (Bugsink, GlitchTip, Sentry); leer = aus. Browser-JS-Fehler laufen über `POST /sentry-tunnel` (nur eingeloggt, 100 KB, 20/min je Nutzer); die DSN bleibt serverseitig. Der Browser-Teil ist clientgesteuert, die Server-Allowlist greift dort nicht inhaltlich. Bundle `public/js/sentry.min.js`: 91 KB / 31 KB gzip |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | — | Traces/Metriken per OpenTelemetry (OTLP/HTTP, z. B. OpenObserve `https://<host>/api/default`); leer = aus. Basic-Auth aus `OPENOBSERVE_USER`/`OPENOBSERVE_PASSWORD`, `OTEL_EXPORTER_OTLP_HEADERS` überschreibt; `OTEL_TRACES_SAMPLER_ARG` = Anteil 0..1 (Standard 1). Spans tragen `request_id`, `http.route`, `user_id` (Pseudonym), DB-Spans nur Statement ohne Werte; Logzeilen `trace_id`. Assets und `/health` werden nicht getraced. Hinweis: `GET /loan-requests` räumt abgelehnte Anfragen lazy auf – an Tagen mit Löschungen ist dessen Trace länger und enthält zusätzliche DB-Spans. Start per `node --import ./dist/lib/otel.js` (im Docker-Image gesetzt) |
| `ERROR_TRACKER_URL` | — | Link zum Fehler-Tracker-Dashboard unter Admin → Konfiguration; leer = kein Link |
| `OBSERVABILITY_URL` | — | Link zum Monitoring (z. B. OpenObserve `https://<host>/`) im Admin-Menü und unter Admin → Konfiguration; leer = kein Link. Login erfolgt dort separat |

### 3. Erste Version deployen

1. **Deploy** klicken
2. Logs abwarten — Drizzle-Migrationen laufen beim Container-Start automatisch

## Upgrade

```bash
git tag v1.2.3
git push --tags
```

1. CI-Workflow abwarten (~5 min, Multi-Arch Build)
2. In Coolify: `APP_VERSION=1.2.3` setzen
3. **Redeploy** klicken

## Rollback

`APP_VERSION` auf die vorherige Version zurücksetzen → **Redeploy**.

Migrationen laufen nur vorwärts: Das Schema bleibt auf dem neuen Stand. Die alte Version läuft nur, wenn die neuen Migrationen abwärtskompatibel waren. Ist das nicht sicher, hilft nur ein Restore der Datenbank aus der Sicherung vor dem Upgrade. Deshalb vor jedem Upgrade ein Backup ziehen (`pg_dump`).

---

## Via Docker Compose

Direktes Deployment ohne Coolify — Docker und Docker Compose müssen auf dem Server installiert sein.
Migrationen und Seed laufen beim Container-Start automatisch.

Beim Start wartet die App höchstens 60 s auf die Datenbank (Wiederholung mit Backoff, nur bei Verbindungsfehlern) und auf die Migrationssperre einer anderen Instanz (Postgres-Advisory-Lock). Fehler in Migration oder Seed brechen sofort ab. Der Healthcheck braucht deshalb `start_period` von mindestens 90 s. `/health` prüft die Datenbank; ein getrenntes `/live` gibt es nicht, solange kein Orchestrator eine Liveness-Prüfung verlangt. Beim Beenden (SIGTERM) wartet die App bis zu 8 s auf laufende Anfragen und im Hintergrund versendete Mails.

### Prod-Server (direkt)

#### Ersteinrichtung

1. `docker-compose.prod.yml` aus dem Repo in ein Arbeitsverzeichnis auf dem Server kopieren.
2. `.env.prod` im selben Verzeichnis anlegen — Vorlage: `.env.prod.example` im Repo.

3. Starten:

```bash
docker compose --file docker-compose.prod.yml --env-file .env.prod up -d
```

4. Logs prüfen:

```bash
docker compose --file docker-compose.prod.yml logs -f app
```

#### Upgrade

```bash
# APP_VERSION in .env.prod auf neue Version setzen, dann:
docker compose --file docker-compose.prod.yml --env-file .env.prod pull && docker compose --file docker-compose.prod.yml --env-file .env.prod up -d
```

#### Rollback

`APP_VERSION` in `.env.prod` auf die vorherige Version zurücksetzen:

```bash
docker compose --file docker-compose.prod.yml --env-file .env.prod pull && docker compose --file docker-compose.prod.yml --env-file .env.prod up -d
```

---

### Lokales Staging

Zum lokalen Testen des Prod-Stacks im geklonten Repo:

1. `.env.prod` im Repo-Root anlegen (Vorlage: `.env.prod.example`):

```env
# Staging — einfache Testwerte ausreichend
APP_VERSION=latest

POSTGRES_USER=onduty
POSTGRES_DB=onduty
SERVICE_PASSWORD_POSTGRES=testpassword       # lokal: beliebiger String

SERVICE_PASSWORD_BETTERAUTH=testpassword     # lokal: beliebiger String
SERVICE_PASSWORD_ADMIN=admin123

ORG_NAME=Feuerwehr Test
OIDC_PROVIDER=keycloak
OIDC_CLIENT_ID=on-duty
OIDC_CLIENT_SECRET=test
OIDC_APP_URL=http://localhost:3000
```

2. Image lokal bauen:

```bash
docker build -t ghcr.io/tschuba/on-duty:latest .
```

3. Starten:

```bash
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
```

4. App läuft auf [http://localhost:3000](http://localhost:3000).
