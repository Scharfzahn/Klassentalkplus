# „Mit Schulplaner anmelden“

Nach dem Vorbild von WerMachtWas und Geoquest (`server/routes-verbinden.js`, `server/wermachtwas.js`
im Schulplaner-Repo).

## Ablauf

```
Browser (GitHub Pages)            Schulplaner                    Supabase
        │                               │                            │
 1. state = 32 Zufallsbytes             │                            │
    (sessionStorage merken)             │                            │
        │── /verbinden/klassentalk?zurueck=…&state=… ─►              │
        │            Anmelden + „Erlauben?“                          │
        │◄── 303  zurueck#sp=<Ausweis>&state=… ──│                  │
 2. state vergleichen, #-Teil sofort entfernen                       │
        │── POST /functions/v1/login {ausweis, state} ──────────────►│
        │                     3. Edge Function prüft:               │
        │                        · HMAC-SHA256 mit SCHULPLANER_KEY   │
        │                        · aud = "klassentalk", v = 1        │
        │                        · exp > jetzt, Laufzeit ≤ 120 s     │
        │                        · nonce == state                    │
        │                        · nonce noch nie benutzt            │
        │                        · legt Konto + Profil an / aktualisiert Namen
        │                        · erzeugt Einmal-Anmeldelink        │
        │◄── { token_hash } ─────────────────────────────────────────│
 4. supabase.auth.verifyOtp({ token_hash, type: 'magiclink' })       │
        │   → ganz normale Supabase-Sitzung (JWT + Refresh-Token)    │
```

Ausweis = `base64url(JSON) + "." + base64url(HMAC-SHA256(Schlüssel, base64url(JSON)))`.
Der Schlüssel ist **hex-kodiert** (`Buffer.from(schluessel, 'hex')`). Inhalt:
`{ v:1, aud:'klassentalk', sub:<Kennung>, name:<Anzeigename>, iat, exp, nonce }`.

Details:

* „**Einmal benutzbar**“ erzwingt der Schulplaner nicht selbst – das ist Sache der Partnerseite.
  Darum die Tabelle `used_login_tokens` (Primärschlüssel `nonce`; zweiter Versuch scheitert).
* Das Supabase-Konto bekommt eine unbenutzbare Platzhalter-Adresse (abgeleitet aus der Kennung,
  z. B. `<hash>@klassentalk.invalid`). Es wird **keine** Mail verschickt; die Adresse sieht niemand.
  Passwort-Anmeldung und offene Registrierung sind in Supabase **abgeschaltet**.
* Der Anzeigename wird bei jeder Anmeldung aktualisiert (kommt vom Schulplaner).
* Das erste Admin-Konto wird einmal per SQL vergeben (statt „wer zuerst kommt“):
  `update public.profiles set role = 'admin' where sp_id = '<deine Kennung>';`

## Änderung im Schulplaner (als Patch vorbereitet, noch nicht eingespielt)

Der Schulplaner kennt Partnerseiten in `server/wermachtwas.js` (`PARTNER`). Für KlassenTalk+ braucht es
eine dritte Partnerseite `klassentalk` – rein additiv. Route `/verbinden/klassentalk`, Freigabe-Seite,
Rückleitung nur an die eingetragene Adresse, Ausweis und Admin-API laufen über den vorhandenen Code.

Der Patch [`schulplaner-klassentalk.patch`](schulplaner-klassentalk.patch) ändert 7 Dateien (+26 / −7):

* `server/wermachtwas.js` – neuer Eintrag `klassentalk` (Name, Emoji 💬, Zweck-Satz,
  Standardadresse `https://scharfzahn.github.io/Klassentalkplus/`); ohne `logo` zeigt die
  Freigabe-Seite das Emoji, wie bei WerMachtWas
* `public/js/manage.js` – Karte „KlassenTalk+“ unter Verwaltung → Einstellungen (Ein-/Ausschalten, Adresse, Schlüssel)
* `README.md` – kurzer Abschnitt; `server/index.js`, `server/routes-*.js`, `public/css/verbinden.css` – nur Kommentare

Einspielen auf dem Pi (Repo `~/Schulplaner`), danach den üblichen Update-Befehl:

```bash
cd ~/Schulplaner
git checkout -b klassentalk-partner
git apply --check /pfad/zu/schulplaner-klassentalk.patch && git apply /pfad/zu/schulplaner-klassentalk.patch
git add -A && git commit -m "Mit Schulplaner anmelden: KlassenTalk+ als dritte Partnerseite"
~/Schulplaner/deploy/update.sh
```

Danach im Schulplaner: Verwaltung → Einstellungen → **KlassenTalk+** → *Einschalten* → der angezeigte
Schlüssel kommt in Supabase als Secret `SCHULPLANER_KEY`. Jede Seite hat einen eigenen Schlüssel;
ein Schlüssel passt nur zu einer Seite (`aud`).

**Geprüft** (`tests/schulplaner-kreuztest.mjs`, gegen eine Kopie des echten Schulplaners mit Patch):
Der Ausweis, den `ausweisErstellen()` für `klassentalk` ausstellt, besteht die Prüfung von KlassenTalk+;
ein Ausweis für `geoquest` wird abgelehnt; `/verbinden/klassentalk` zeigt die Anmeldeseite, fremde
Rücksprung-Adressen ergeben 400, unbekannte Partner 404. Die neue Admin-Karte in `manage.js` ist
nur auf Syntax geprüft (nicht im Browser).
