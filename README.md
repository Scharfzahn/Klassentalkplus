# KlassenTalk+

Klassenchat als Web-App (PWA, mobil zuerst, Deutsch) – Kanäle, Rollen, Echtzeit, Sprachnachrichten,
Sticker, Bots und Push. Anmeldung über den eigenen Schulplaner.

* **Frontend:** Vanilla HTML/CSS/JS, kein Build-Schritt, Hosting auf GitHub Pages
* **Backend:** Supabase (Frankfurt): Postgres + Row Level Security, Realtime, Storage, Edge Functions
* **Lizenz:** [AGPL-3.0-or-later](LICENSE)

## Stand

| Schritt | Status |
| --- | --- |
| 1. Datenbankschema + RLS ([docs/schema.md](docs/schema.md)) | ✅ fertig, getestet (noch nicht in Supabase eingespielt) |
| 2. Login über den Schulplaner ([docs/login-schulplaner.md](docs/login-schulplaner.md)) | ✅ Code + Tests fertig; wartet auf Supabase-Projekt und Schulplaner-Partnerseite |
| 3. Kanäle und Nachrichten | ✅ Code + Tests fertig |
| 4. Rollen und Verwaltung | ✅ Code + Tests fertig |
| 5. Status (Presence) und Lesebestätigung | ✅ Code + Tests fertig |
| 6. Sprachnachrichten (aufnehmen, abspielen, löschen) | ✅ Code + Tests fertig |
| 7. Sticker, Bots, Push | geplant |

## Bedienung

* **Wischen statt Gedrückthalten:** Eine Nachricht mit dem Finger **von rechts nach links** ziehen → „Gelesen von …“,
  **von links nach rechts** ziehen → darauf antworten. Beides geht auch per Antippen (Aktionsblatt) und Tastatur.
* **Icons** sind selbst gezeichnete SVGs (`app/js/icons.js`, per DOM gebaut) – keine Emojis. Farben und Verläufe
  kommen aus den Variablen am Anfang von `app/css/style.css` (hell und dunkel).

## Aufbau

```
app/                    das Frontend (wird 1:1 auf GitHub Pages veröffentlicht)
supabase/migrations/    Datenbankschema + RLS
supabase/functions/     Edge Functions (login, delete-account)
supabase/tests/         RLS-Tests gegen echtes Postgres
tests/e2e/              Browser-Tests (Chromium) mit nachgebautem Supabase
docs/                   Schema, Login-Ablauf, Vorschlag für den Schulplaner
```

## Tests

```bash
supabase/tests/run.sh                                   # Schema + RLS (94 Prüfungen), braucht PostgreSQL
node --test supabase/functions/_shared/ausweis.test.ts  # Ausweis-Prüfung (12 Tests), Node ≥ 22.18
node tests/e2e/login.mjs                                # kompletter Login im Browser, braucht Playwright
node tests/e2e/chat.mjs                                 # Kanäle, Nachrichten, Antworten, Reaktionen
node tests/e2e/admin.mjs                                # Rollen, Verwaltung
node tests/e2e/status.mjs                               # Status und Presence
node tests/e2e/lesen.mjs                                # Lesebestätigungen
node tests/e2e/sprache.mjs                              # Sprachnachrichten (Chromium mit Fake-Mikrofon)
```

Braucht nur PostgreSQL (`initdb`, `pg_ctl`, `psql`). Die Tests laufen gegen eine kleine
Supabase-Attrappe (`supabase/tests/stub_supabase.sql`) und melden sich mit echten Rollen
(`anon`, `authenticated`, `service_role`) an.

## Einrichtung in Supabase (kommt mit Schritt 2)

* Projekt in Region **Frankfurt (eu-central-1)**; dessen Adresse und den „publishable key“ in
  `app/js/config.js` und die Adresse in der CSP in `app/index.html` eintragen (bereits eingetragen: `cxqdcbdijcksawqydyrh`)
* GitHub: Settings → Pages → Source **GitHub Actions** (veröffentlicht `app/` bei jedem Push auf `main`)
* Auth: **E-Mail-Registrierung ausschalten** („Allow new users to sign up“ aus) – Konten legt nur die
  Edge Function `login` an
* Secret `SCHULPLANER_KEY` (aus dem Schulplaner), Edge Function `login` **ohne** JWT-Prüfung deployen
  (der Ausweis ist der Nachweis), `delete-account` **mit**
* Migration aus `supabase/migrations/` einspielen

## Datenschutz in Kürze

Nur Kennung + Anzeigename aus dem Schulplaner, keine E-Mail, keine Tracker, keine externen
Ressourcen. Auskunft (`export_my_data`) und Löschen des eigenen Kontos samt Dateien sind eingebaut.
