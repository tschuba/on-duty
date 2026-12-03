# GitHub-Konfiguration

Einmalige Einrichtung für ein neues Repository.

## `REPO_SETTINGS_TOKEN` anlegen

Wird von `.github/workflows/apply-repo-settings.yml` benötigt, um Branch-Schutzregeln und Merge-Strategie anzuwenden.

**Token erstellen:** GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens

Berechtigungen (Repository-spezifisch):
- `Administration` → Read and write
- `Contents` → Read-only

**Secret hinterlegen:** Repository → Settings → Secrets and variables → Actions → New repository secret → Name: `REPO_SETTINGS_TOKEN`

Danach einmalig den Workflow triggern: Actions → "Apply repo settings" → Run workflow.

## GitHub App `tschuba-automation` einrichten

Die App liefert den Workflows kurzlebige Tokens (statt eines PAT). Sie wird von `pr-version-bump.yml` (Bump-Commit auf den PR-Branch, damit die Checks erneut laufen), `tag-release.yml` (Tag und Release-Draft nach dem Merge) und `release-major.yml` (Major-PR) genutzt. Pushes mit `GITHUB_TOKEN` starten keine Workflows, daher reicht dieser nicht.

Eine App kann für mehrere eigene Repos dienen. Rechte gelten pro App, nicht pro Repo; Repos mit anderen Rechten brauchen eine eigene App.

**1. App anlegen:** https://github.com/settings/apps/new
- Name `tschuba-automation`, Homepage `https://github.com/tschuba`
- Webhook: „Active“ abwählen
- Repository permissions: `Contents` Read and write, `Pull requests` Read and write, `Metadata` Read-only
- „Only on this account“

**2. Schlüssel und Installation:** In den App-Einstellungen „Generate a private key“ (`.pem`). Unter „Install App“ mit „Only select repositories“ nur die benötigten Repos wählen. Weitere Repos später unter https://github.com/settings/installations → Configure.

**3. Secrets je Repo:** Ein persönliches Konto hat keine Konto-weiten Secrets, daher in jedem Repo einzeln anlegen. Präfix `AUTOMATION_`, damit weitere Apps (z. B. `ADMIN_`) nicht kollidieren.

| Ort | Name | Inhalt |
|---|---|---|
| Actions → Variables | `AUTOMATION_APP_CLIENT_ID` | Client-ID der App (App-Einstellungen → General) |
| Actions → Secrets | `AUTOMATION_APP_PRIVATE_KEY` | gesamter Inhalt der `.pem` |
| Dependabot → Secrets | `AUTOMATION_APP_CLIENT_ID`, `AUTOMATION_APP_PRIVATE_KEY` | wie oben (Dependabot-Läufe sehen nur Dependabot-Secrets) |

Die `.pem`-Datei danach löschen. Im Workflow begrenzt `repositories:` das Token auf das aktuelle Repo.

## Label `major` anlegen

Nur mit diesem Label am PR ergibt der Check `Bump Version` eine Major-Version. Einmalig anlegen:

```bash
gh label create major --color d73a4a --description "Breaking change: major version bump"
```

Verwendung: Label an einen bestehenden PR hängen, oder Actions → „Release Major“ → Run workflow (`release-major.yml`), das einen eigenen PR mit Label und angehobener Version öffnet.
