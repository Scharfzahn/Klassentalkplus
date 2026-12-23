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
| 7. Profilbild, Spiel-Anzeige (Desktop-App vorbereitet), Antworten unter Ankündigungen, flaches Design, Farb-Themes, mehr Animationen | ✅ Code + Tests fertig (Migrationen 0006, 0007) |
| 8a. Sticker: eigene Sammlung je Person (privat), WhatsApp-Import (.webp, .wastickers), gesendete Sticker für alle sichtbar und übernehmbar, Sticker-Pause, Einstellungen | ✅ live (Migration 0008 eingespielt am 15.12.2026) |
| 8b. Bots: /umfrage (Alias /poll, mit Abstimmen), /mute (Alias /stumm), /sticker, /hilfe (Alias /help) | ✅ live (Migration 0009 und Edge Function `bot` eingespielt am 15.12.2026). Alle Antworten kommen von einem Bot, **Klasse8TBot** (Bild `app/img/klasse8t-bot.jpg`); Antworten nur für die Person selbst stehen im Verlauf mit „Löschen“ (wie bei Discord, nur im Browser, nichts gespeichert); Vorschlagsliste beim „/“ und nach dem Befehl (bei /mute erst die Personen, dann die Dauer 10 Min. · 1 Std. · 1 Tag · 7 Tage · aufheben; bei /sticker die Einstellungen). /würfel entfällt (Migration 0010). **/event** (Alias /termin, Migration 0011; seit Migration 0021 nur für Moderation und Admins, Mitglieder machen bei Terminen weiter mit): `/event Titel | 12.3. | Kuchen (3) | Getränke` legt eine Mitmach-Liste in **WerMachtWas** (Server klasse8t) an und zeigt im Chat eine Karte „Wer macht was“: Aufgaben mit Höchstzahl, „Ich mach das“ trägt dort ein (mit ✓, weil über den Schulplaner angemeldet), Eintragungen von der WerMachtWas-Seite erscheinen auch im Chat; Link „Zur Liste“. Vorschläge beim Tippen: Titel, Datum (Morgen, Freitag …) und Aufgaben (Kuchen, Getränke …). **@-Erwähnungen:** Vorschlagsliste beim „@“, Hervorhebung, farbiger Rand bei Nachrichten an mich. Mitgliederliste nach Rollen. |
| 9d. Push-Benachrichtigungen (Mitteilungen aufs Gerät, auch bei geschlossener App): Einstellungen → Mitteilungen: Gerät ein-/ausschalten, Erwähnungen, Ankündigungen, Shop-News, „alle Nachrichten“ je Kanal, „Test senden“; iPhone nur als Home-Bildschirm-App (iOS ab 16.4). In der Mitteilung steht nie der Nachrichtentext. Web Push ohne Zusatzpaket (`webpush.ts`: VAPID + aes128gcm mit WebCrypto, RFC-8291-Testvektor), Empfänger in `push-ziele.ts`, Edge Function `push`, Trigger per pg_net | ✅ Migration `0037` + pg_net und Edge Function `push` live; echter Test auf dem Handy steht aus. Dazu: Knopf „Schulplaner-Erinnerung schicken“ unter der Kanalliste: Die Edge Function (Aktion `schulplaner`) lässt den **Schulplaner selbst** per signierter Anfrage (`POST /api/partner/klassentalk/erinnerung`, Secret `SCHULPLANER_KEY`) eine Mitteilung schicken, ein Tipp öffnet dann die Schulplaner-App; ausblendbar unter Einstellungen → Bedienung und Schalter „Mitteilungen auf diesem Gerät“ in der Einführung |
| 11. Ungelesen-Anzeige (Punkt / roter Kreis bei Erwähnungen), **Emoji-Reaktionen** (WhatsApp-Menü), **Namensschilder** (animierte SVG-Hintergründe, über Aura freigeschaltet, Migration 0026), **Tags** neben dem Namen (Migration 0027) | ⏳ Code + Tests fertig; Migrationen 0026 und 0027 von Noah im SQL-Editor einzuspielen |
| 9c. Bilder, Videos und Dateien: Büroklammer, Einfügen und Ziehen, Vorschau vor dem Senden mit Bildunterschrift; Bilder werden auf 1600 px verkleinert und verlieren dabei EXIF/GPS; Bild-Vorschau mit Großansicht, Video-Player, Datei-Karte mit Download; Löschen entfernt auch die Datei | ✅ live (Migration 0014 eingespielt am 15.12.2026; Videos bis 25 MB, Bilder und Dateien bis 10 MB) |
| 9e. Profile: Tipp auf eine Person (Mitgliederliste, Name oder Bild im Chat) öffnet das Profil mit Bild, Rolle, Status, **Badges** und **Bio** (Markdown, bis 600 Zeichen, sicher gerendert; bearbeiten in „Mein Konto“). Admins vergeben Badges im Profil. Namen: **Admins rot, Moderation grün, alle anderen bunt**. | ✅ live (Migration 0012 eingespielt am 15.12.2026) |
| 10. Sprachkanäle (Live-Sprachchat wie bei Discord): Admin legt einen Sprachkanal an (Schalter „Sprachkanal“), Beitreten per Klick, WebRTC direkt zwischen den Geräten (bis 8 Personen, nichts wird aufgenommen), Teilnehmer unter dem Kanal, Sprechring, Stumm/Taub, Lautstärke je Person, Leiste „Verbunden“ in jeder Ansicht, Moderation (stummschalten, aus dem Raum entfernen), **Bildschirm teilen** (nur Desktop-Browser, eine Person gleichzeitig, Vollbild-Ansicht), Lebenszeichen gegen „Geister“ in der Teilnehmerliste | ⏳ Code + Tests fertig (Migration `0020`, **noch nicht live eingespielt**); echte Tests übers Internet/Handy stehen aus. Nur STUN (kein TURN) – in Schulnetz/Mobilfunk kann die Verbindung scheitern |
| 12. Tags kosten Aura (einmal freischalten, 20 Aura, auch für Admins); gratis nur der feste **Admin-Tag „ADMN“** (rot, Schild, nur Admins); „MOD“ für Moderation. **Avatar-Deko** (Rahmen/Effekt ums Profilbild wie bei Discord): im Shop kaufen (fünf eingebaute, Admins laden eigene Bilder hoch), unter „Mein Konto“ tragen | ✅ Live (Migrationen `0038`, `0039` eingespielt) |
| 13. **Admin-Reset zum Testen** (eigene Shop-Käufe und den eigenen Tag zurückgeben, Aura kommt zurück), **Shop-Varianten** (gleicher Artikel in mehreren Farben = eine Karte mit Farbpunkten), **Shop-Bundles** (mehrere Artikel zum Vorteilspreis, bei Teilbesitz anteilig günstiger; Admins legen sie über „+“ → „Neues Bundle“ an) | ✅ Live (Migrationen `0040`, `0041`, `0042` eingespielt); Bundle-Kategorie (`0043`) und „Als Mitglied ansehen“ ebenfalls live; Bundles mit Varianten (Auswahl oder alle, Migration `0044`) ebenfalls live; **tägliche Aura nach Serie gestaffelt** (1/2/3/4 pro Tag je Woche, jeder 7. Tag 7 Aura, Migration `0045`) ebenfalls live. **Ansehen als** (Auge, ohne Migration): Admins sehen die ganze App wie Moderation oder Mitglied, Moderation wie ein Mitglied (Kanäle nach Leserecht, Schloss „nur lesen“, Eingabe gesperrt, Verwaltung weg; nur Anzeige, die Datenbank prüft weiter mit der echten Rolle). **Bundles** lassen sich in ihrer Kategorie nach vorne/hinten schieben (Reihenfolge bei „Empfohlen“). iPhone: In langen Listen (Mitglieder, Verwaltung) liegt kein Haptik-Schalter über den Zeilen, damit das Scrollen klappt; Android: jeder Knopf gibt ein kurzes Tipp-Feedback, außer Zeilen in diesen Listen; **Shop schneller** (kein Neuaufbau ohne Änderung, Videos nur im Bild); **/clear** (Alias /leeren, nur Moderation und Admins, Migration `0046`, live): `/clear 20` löscht im Kanal die letzten 20 Nachrichten, `/clear` alle; mit Rückfrage; Admins löschen alles, Moderation lässt Nachrichten von Admins und anderer Moderation stehen; Inhalt und Dateien sind weg, der Platzhalter bleibt (Aura aus „Danke“ bleibt erhalten) |
| 14. **Desktop-App für Windows** (`desktop/`, Electron): Installer (nur für mich ohne Admin oder alle Benutzer, Zielordner wählbar, eigene Bilder), **Spiel-Erkennung → Status „Zocken“ automatisch** (nur bei „Online (automatisch)“ und „Spiel anzeigen“; nichts gespeichert), Infobereich, Autostart, Ungelesen-Zähler in der Taskleiste, Bildschirm teilen. PC-Komfort in der Web-App: `Alt+↑/↓` Kanalwechsel, Lostippen, Rechtsklick auf Nachrichten, schmale Rollbalken, blaues Download-Banner am Windows-PC (wegklickbar) | ⏳ Code + Tests fertig; **eigenes Namensschild ab 30 Aura** (Migration `0047`, am 22.12.2026 eingespielt); Status: „Bitte nicht stören“ & Co. ersetzen nur „Online“, wer nicht verbunden ist, ist immer Offline ([desktop/README.md](desktop/README.md)); der Installer entsteht per GitHub-Workflow „Desktop-Installer“ (auf Windows noch nicht ausprobiert, nicht signiert) |
| 15. **Profilrahmen** (um die ganze Profilkarte) und **Profildeko** (Animation beim Öffnen des Profils, läuft einmal) wie bei Discord: je drei eigene im Shop, Admins laden weitere als ZIP mit `layout.json` hoch, tragen unter „Mein Konto“ | ✅ Migration `0048` am 22.12.2026 eingespielt; größere Bilder (10 MB) mit `0049`, noch nicht live |

## Bedienung

* **Wischen statt Gedrückthalten:** Eine Nachricht mit dem Finger **von rechts nach links** ziehen → „Gelesen von …“,
  **von links nach rechts** ziehen → darauf antworten. Beides geht auch über das Menü an der Nachricht (Handy: Nachricht **gedrückt halten**; Maus: klicken; Tastatur: Enter) – wie bei WhatsApp hebt sich die Nachricht ab, **darüber stehen Emojis zum Reagieren** (👍 ❤️ 😂 😮 😢 🙏, „+“ für mehr), darunter die Aktionen (Weiterleiten, Anpinnen für Moderation/Admins, Kopieren …). **Reaktionen:** eine je Person und Nachricht (ein anderes Emoji ersetzt die alte), stehen als Chips unter der Nachricht; Chip antippen = genauso reagieren bzw. zurücknehmen (Tabelle `message_reactions`, seit Migration 0001, live über Realtime). Unter dem Eingabefeld steht „Lena schreibt …“, wenn andere tippen. Mit @alle (nur Moderation/Admins), @Moderation und @Admins meinst du ganze Gruppen. **Kanal-Verweise wie bei Discord:** „#“ tippen zeigt die Kanäle, die du sehen darfst (Pfeiltasten/Enter oder antippen); in der Nachricht steht dann `#kanalname` als Link, ein Klick öffnet den Kanal. Für Leute ohne Leserecht bleibt es einfacher Text. **Aura:** Hat dir jemand geholfen, antworte auf seine Nachricht mit „Danke!“ oder „thx“ (oder schreibe „Danke @Name“; auch ein einfaches „Danke“ direkt nach einer Nachricht zählt, wenn sie höchstens 3 Minuten alt und von jemand anderem ist; höchstens 120 Zeichen) – die App erkennt das automatisch, unter der Nachricht steht „+1 Aura“ und du bekommst kurz eine Meldung, wenn du Aura erhältst. Die Person bekommt +1 Aura (Summe im Profil, ab 10 das Badge „Hilfsbereit“, ab 50 „Aura-Meister“). Grenzen: nicht an dich selbst, einmal je Nachricht, höchstens 5 am Tag, höchstens 2 je Person und Tag. Oben im Kanal: Lupe = im Kanal suchen, Stecknadel = angepinnte Nachrichten.
* **Design:** flach, an Discord und WhatsApp angelehnt – graue Flächen, eine Akzentfarbe, keine Verläufe oder Leuchteffekte.
  Nachrichten sind Zeilen mit Avatar, Name und Uhrzeit; ab ca. 1180 px steht rechts eine Mitgliederspalte.
  Farben stehen als Variablen am Anfang von `app/css/style.css` (hell und dunkel).
* **Aussehen:** Mein Konto → Aussehen. **Modus** (System / Hell / Dunkel) und **Farb-Theme** (Indigo, Blau, Türkis, Grün, Orange, Rot, Pink, Violett).
  Die Wahl gilt nur auf diesem Gerät (`localStorage`: `kf_modus`, `kf_farbe`), wird vor dem Start gesetzt (`js/theme-start.js`, kein Aufblitzen)
  und nie an den Server geschickt. Neue Farben: Zeile `:root[data-farbe="…"]` in `app/css/style.css` plus Eintrag in `app/js/theme.js`.
* **Status „Zocken“** ist eine Pille (Kreis = online, Quadrat = Schule, Raute = Lernen, Strich = nicht stören, Ring = offline).
* **Anmelde-Knopf:** zeigt das farbige Schulplaner-Logo (`app/img/schulplaner.svg`, selbst gezeichnet – gegen das echte Logo austauschbar).
* **Menüs** (Blätter von unten) lassen sich am Griff oben nach unten ziehen und schließen; kurzes Ziehen federt zurück.
* **Profilbild:** Mein Konto → Bild ändern. Das Bild wird mittig quadratisch zugeschnitten, auf 256 × 256 verkleinert,
  erst nach einer Vorschau gespeichert (Bucket `avatars`) und das alte gelöscht.
* **Ankündigungen:** Mitglieder antworten unter einer Nachricht in einem Faden („Antworten“ aufklappen, oder die
  Nachricht nach rechts wischen). Der Hauptverlauf bleibt Admins vorbehalten.
* **Spiel-Anzeige (Desktop-App `desktop/` liefert sie; wer „Online (automatisch)“ hat, steht beim Spielen automatisch auf „Zocken“):** Die App hört auf `window.klassentalkDesktop.beiSpielWechsel(fn)`
  und auf das Ereignis `klassentalk:spiel`. Zum Ausprobieren in der Konsole:
  `window.dispatchEvent(new CustomEvent('klassentalk:spiel', { detail: { name: 'Minecraft' } }))`
  (`detail: null` beendet es). Das Spiel reist nur über Realtime Presence und wird nie gespeichert; wer es nicht zeigen
  will, schaltet „Spiel anzeigen“ im Konto aus (`profiles.share_activity`) oder stellt sich auf „Unsichtbar“.
* **Icons** sind SVGs aus [Lucide](https://lucide.dev) (ISC) und [Tabler Icons](https://tabler.io/icons) (MIT), eingetragen in `app/js/icons.js` und per DOM gebaut – keine Emojis, keine externen Ressourcen. Lizenztexte: `app/vendor/`.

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
supabase/tests/run.sh                                   # Schema + RLS (zuletzt 363 Prüfungen), braucht PostgreSQL
node --test supabase/functions/_shared/*.test.ts  # Ausweis-Prüfung, Bots, Web Push (webpush, push-ziele, Edge Function push), Node ≥ 22.18
node --test tests/unit/*.test.mjs                 # Markdown und die Push-Handler im Service Worker
node tests/e2e/login.mjs                                # kompletter Login im Browser, braucht Playwright
node tests/e2e/chat.mjs                                 # Kanäle, Nachrichten, Antworten, Reaktionen
node tests/e2e/admin.mjs                                # Rollen, Verwaltung
node tests/e2e/status.mjs                               # Status und Presence
node tests/e2e/lesen.mjs                                # Lesebestätigungen
node tests/e2e/theme.mjs                                # Schulplaner-Knopf, Modus und Farb-Theme, Zocken-Punkt
node tests/e2e/profil.mjs                               # Profilbild, Spiel-Anzeige, Menü-Griff, Antworten in Ankündigungen
node tests/e2e/sprache.mjs                              # Sprachnachrichten (Chromium mit Fake-Mikrofon)
node tests/e2e/zocken.mjs                               # automatischer Status „Zocken“
node tests/e2e/kanalverweise.mjs                        # #kanal: Vorschläge, Link in der Nachricht, Klick öffnet den Kanal
node tests/e2e/pc.mjs                                   # Alt+Pfeil, Lostippen, Rechtsklick, Zähler für die Desktop-App
cd desktop && npm test                                  # Spiel-Erkennung der Desktop-App (xvfb-run -a node test/e2e.mjs: echtes Electron)
node tests/e2e/push.mjs                                 # Push: Einstellungen → Mitteilungen (PushManager und Notification gestubbt)
node tests/e2e/sprachraum.mjs                           # Sprachkanäle: echte WebRTC-Verbindung zwischen mehreren Browsern, Moderation, Bildschirm teilen, Geister, kein „null/false“ als Text
node tests/e2e/shop-buendel.mjs                           # Shop-Bundles: kaufen, anlegen, ausblenden, Reihenfolge verschieben
node tests/e2e/ansehen-als.mjs                          # „Ansehen als“ (Auge): Kanäle nach Leserecht, Schloss, Eingabe gesperrt, Verwaltung weg
node tests/e2e/shop-leistung.mjs                        # Shop-Leistung: kein Neuaufbau ohne Änderung, Videos nur im Bild
node tests/e2e/clear.mjs                               # /clear (Moderation/Admins): letzte N oder alle Nachrichten löschen, mit Rückfrage
node tests/e2e/haptik-android.mjs                       # Tipp-Feedback auf Android: jeder Knopf, nicht in langen Listen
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
