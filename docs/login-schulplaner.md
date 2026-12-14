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

## Vorschlag: Änderung im Schulplaner-Repo (noch NICHT umgesetzt)

Der Schulplaner kennt Partnerseiten in `server/wermachtwas.js` (`PARTNER`). Für KlassenTalk+ braucht es
eine dritte Partnerseite `klassentalk` – kleine, rein additive Änderung in **zwei Dateien**. Alles andere
(Route `/verbinden/klassentalk`, Freigabe-Seite, Rückleitung nur an die eingetragene Adresse, Ausweis,
Admin-Schalter-API) übernimmt der vorhandene Code automatisch, weil er über `PARTNER` läuft.

**1. `server/wermachtwas.js`** – Eintrag in `PARTNER`:

```js
  klassentalk: {
    id: 'klassentalk',
    name: 'KlassenTalk+',
    emoji: '📻',
    logo: null, // optional später: '/img/partner/klassentalk.svg'
    zweck: 'damit dein Name im Klassenchat echt ist.',
    standardAdresse: 'https://scharfzahn.github.io/Klassenfunkplus/',
  },
```

(Ohne `logo` zeigt die Freigabe-Seite das Emoji – genau wie bei WerMachtWas.)

**2. `public/js/manage.js`** – Karte unter „Einstellungen“:

```js
// in PARTNER_TEXTE
  klassentalk: {
    name: 'KlassenTalk+',
    was: 'der Klassenchat',
    admin: 'in den Supabase-Einstellungen von KlassenTalk+ (Secret SCHULPLANER_KEY)',
  },

// Zeile ~699: nach der Geoquest-Karte anhängen
//   …, el('div', { style: 'height:22px' }), partnerCard(ctx, 'klassentalk')
```

**Optional (nur Kommentare/Doku):** Erwähnung in `server/index.js:75`, `public/css/verbinden.css:1`
und im README-Abschnitt „Mit Schulplaner anmelden“.

**Einrichten danach (Admin im Schulplaner):** Verwaltung → Einstellungen → **KlassenTalk+** →
*Einschalten* → der angezeigte Schlüssel kommt in Supabase als Secret `SCHULPLANER_KEY`.
Jede Seite hat einen eigenen Schlüssel; ein Schlüssel passt nur zu einer Seite (`aud`).

Es wird nichts am Schulplaner-Repo geändert, bis du zustimmst.
