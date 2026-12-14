# KlassenFunk+

Klassenchat als Web-App (PWA, mobil zuerst, Deutsch) – Kanäle, Rollen, Echtzeit, Sprachnachrichten,
Sticker, Bots und Push. Anmeldung über den eigenen Schulplaner.

* **Frontend:** Vanilla HTML/CSS/JS, kein Build-Schritt, Hosting auf GitHub Pages
* **Backend:** Supabase (Frankfurt): Postgres + Row Level Security, Realtime, Storage, Edge Functions
* **Lizenz:** [AGPL-3.0-or-later](LICENSE)

## Stand

| Schritt | Status |
| --- | --- |
| 1. Datenbankschema + RLS ([docs/schema.md](docs/schema.md)) | ✅ fertig, getestet – **wartet auf Freigabe** |
| 2. Login über den Schulplaner ([docs/login-schulplaner.md](docs/login-schulplaner.md)) | geplant |
| 3. Kanäle und Nachrichten | geplant |
| 4. Rollen, Status, Lesebestätigung | geplant |
| 5. Sprachnachrichten, Sticker, Bots, Push | geplant |

## Schema testen

```bash
supabase/tests/run.sh   # startet ein temporäres Postgres, spielt Migration + RLS-Tests ein
```

Braucht nur PostgreSQL (`initdb`, `pg_ctl`, `psql`). Die Tests laufen gegen eine kleine
Supabase-Attrappe (`supabase/tests/stub_supabase.sql`) und melden sich mit echten Rollen
(`anon`, `authenticated`, `service_role`) an.

## Einrichtung in Supabase (kommt mit Schritt 2)

* Projekt in Region **Frankfurt (eu-central-1)**
* Auth: **E-Mail-Registrierung ausschalten** („Allow new users to sign up“ aus) – Konten legt nur die
  Edge Function `login` an
* Secret `SCHULPLANER_KEY` (aus dem Schulplaner)
* Migration aus `supabase/migrations/` einspielen

## Datenschutz in Kürze

Nur Kennung + Anzeigename aus dem Schulplaner, keine E-Mail, keine Tracker, keine externen
Ressourcen. Auskunft (`export_my_data`) und Löschen des eigenen Kontos samt Dateien sind eingebaut.
