# (ERLEDIGT, Endpunkt im Schulplaner gebaut; KlassenTalk+ ruft ihn auf) Auftrag für den Schulplaner: „Erinnerung“ von KlassenTalk+ als Schulplaner-Mitteilung

**Für wen:** eine Sitzung im Repo `Scharfzahn/Schulplaner-` (dort `CLAUDE.md` zuerst lesen). In KlassenTalk+ wird nichts verändert, bevor dieser Endpunkt live ist.

## Warum
In KlassenTalk+ gibt es unter der Kanalliste den Knopf „Schulplaner-Erinnerung schicken“. Bisher schickt KlassenTalk+ dafür eine **eigene** Mitteilung, deren Tipp `https://schulplaner.cyou` in Safari öffnet. iOS lässt eine Web-App aber keine andere installierte Web-App öffnen, deshalb landet man auf der Website statt in der Schulplaner-App.
Eine Mitteilung, die der **Schulplaner selbst** verschickt (sein eigener Service Worker `public/sw.js`), öffnet beim Tippen die Schulplaner-App. Dafür braucht der Schulplaner einen Endpunkt, den KlassenTalk+ (Server zu Server) aufrufen darf.

## Was gebaut werden soll
`POST /api/partner/klassentalk/erinnerung`, ohne Cookie-Anmeldung (Server-zu-Server), vor `requireLogin` eingehängt (eigener Router, z. B. in `server/routes-verbinden.js` oder `server/wermachtwas.js` daneben).

**Anfrage** (JSON): `{ "ausweis": "<payload>.<sig>" }`
Gleiches Format wie der Anmelde-Ausweis in `server/wermachtwas.js`, mit demselben Partner-Schlüssel (`settings.klassentalk.schluessel`, hex):
* `payload` = base64url(JSON), `sig` = base64url(HMAC-SHA256(Schlüssel als Bytes aus hex, payload)).
* Inhalt: `{ "v": 1, "typ": "erinnerung", "aud": "klassentalk", "sub": "<Schulplaner-Konto-ID>", "iat": <Sekunden>, "exp": <iat + 60>, "nonce": "<16–80 Zeichen A–Z a–z 0–9 _ ->" }`

**Prüfen (alles muss stimmen, sonst `401 { error: "Nicht erlaubt." }` ohne Einzelheiten):**
1. Partner `klassentalk` ist aktiv und hat einen Schlüssel (`partnerStatus(p).aktiv`).
2. Unterschrift stimmt (Vergleich mit `timingSafeEqual`).
3. `v === 1`, `typ === 'erinnerung'`, `aud === 'klassentalk'`, `exp` nicht abgelaufen, `exp - iat <= 120`, `iat` nicht mehr als 30 s in der Zukunft.
4. `nonce` passt zu `nonceOk()` und wurde **noch nie** benutzt (im Speicher merken, ca. 5 Minuten, danach vergessen; Einmal-Nutzung gegen Wiederholung).
5. Es gibt ein Konto mit `String(user.id) === sub` und es ist nicht `disabled` (sonst `404 { error: "Konto nicht gefunden." }`).
6. Tempo: höchstens 5 Aufrufe je Konto und Minute (sonst `429`).

**Wirkung:** `push.senden(user, { title: 'Schulplaner', body: 'Tippe, um den Schulplaner zu öffnen', tag: 'klassentalk-erinnerung', url: '/' })` (`server/push.js`). Das ist die normale Schulplaner-Mitteilung an alle Geräte des Kontos, die dort Mitteilungen eingeschaltet haben; abgelaufene Geräte werden von `senden()` schon entfernt. Es gilt **keine** der Kategorien aus `einstellungenVon()` (der Knopf ist eine ausdrückliche Aktion der Person), aber ohne Abo passiert nichts.

**Antwort:** `200 { "geraete": push.aboAnzahl(user), "geschickt": <Zahl aus senden()> }`. Ohne Gerät also `{ geraete: 0, geschickt: 0 }` (kein Fehler; KlassenTalk+ sagt dann „Schalte im Schulplaner Mitteilungen ein“).

## Nicht tun
* Keinen Nachrichtentext, keine Personendaten oder Daten aus Untis in die Mitteilung oder die Antwort packen.
* Den Schlüssel nie loggen oder in die Antwort schreiben; Fehlermeldungen bleiben allgemein.
* Nichts an der Anmeldung (`/verbinden/…`) ändern.
* Der Endpunkt muss nicht in der Schulplaner-Oberfläche auftauchen. Kein neues Paket nötig (`web-push` ist da).

## Tests und Doku
* Tests nach der `CLAUDE.md` des Schulplaners (mindestens: gültiger Ausweis → ruft `senden` auf; falsche Unterschrift, falsche `aud`/`typ`, abgelaufen, wiederverwendete `nonce`, unbekanntes Konto, deaktiviertes Konto, Partner ausgeschaltet → 401/404 und es wird nichts gesendet).
* Kurz in der Doku des Schulplaners vermerken (Partner-Schnittstelle).
* **Deploy auf dem Server macht Noah.** Danach Bescheid sagen, damit KlassenTalk+ umgestellt wird.

## Was danach in KlassenTalk+ passiert (nicht Teil dieses Auftrags)
Die Edge Function `push`, Aktion `schulplaner`, schlägt `profiles.sp_id` des Aufrufers nach, baut den Ausweis (Secret `SCHULPLANER_KEY` gibt es dort schon für die Anmeldung) und ruft diesen Endpunkt auf. Der Knopf braucht dann keine eigene Anmeldung für Mitteilungen mehr. `_shared/ausweis.ts` lehnt Ausweise mit `typ` ab, damit sich ein Erinnerungs-Ausweis nie zum Anmelden verwenden lässt.
