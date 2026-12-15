# Übergabe für den nächsten Chat (Stand: App-Version `kf-v21`)

Kopiere alles unter dem Strich als erste Nachricht in den neuen Chat.

---

Du arbeitest an **KlassenTalk+** (Repo `Scharfzahn/Klassentalkplus`, Vanilla-JS-PWA ohne Build, Supabase-Projekt `cxqdcbdijcksawqydyrh`).
Lies zuerst `docs/prompts/_gemeinsam.md` (Regeln), `README.md` und `docs/schema.md`. Antworte **auf Deutsch**, in **kleinen Schritten**,
und sag nach jedem Schritt kurz: was fertig ist und was Noah selbst tun muss. Noah kann im Chat nichts kopieren: SQL und kurze Texte
immer direkt im Chat als Codeblock geben. Er will schnelle Ergebnisse, möglichst wenige Tests; sag kurz, was gerade läuft.

## Harte Regeln
* Keine PRs, kein Force-Push. **Nichts an der Live-Supabase** (Migrationen, Edge Functions, Secrets) ohne vorherige Rückfrage mit konkretem „Ja“.
* Arbeitsbranch `claude/sharp-pascal-df67hx`, Haupt-Branch `claude/practical-davinci-y48eqc` (nur Fast-Forward). Auf den Haupt-Branch nur nach Noahs Ansage pushen,
  und Arbeits- und Haupt-Branch **in getrennten Befehlen** pushen.
* Commit-Nachrichten auf Deutsch. Nach jedem Push, der `app/` ändert: Noah sagen, er soll den Pages-Lauf **einmal** starten
  (GitHub → Actions → Pages → Run workflow, nicht doppelt) und die App neu laden. `VERSION` in `app/sw.js` erhöhen, neue JS-Dateien in `HUELLE`.
* VAPID-Schlüssel o. ä. Geheimnisse nie im Chat. Das `WMW_SECRET` der Brücke trägt Noah selbst im Supabase-Dashboard ein.
* Tests: `node --test supabase/functions/_shared/*.test.ts`, `bash supabase/tests/run.sh`, E2E `node tests/e2e/<name>.mjs`
  (`bots`, `chat`, `login`, `status`, `sprache` mit `KF_MIKROFON=1`, `profil`). Alles grün, bevor du pushst.

## Was schon fertig ist
Chat, Rollen/Rechte (RLS), Status und Lesebestätigung, Sprachnachrichten, Sticker, Bots (`/umfrage`, `/mute`, `/sticker`, `/event`; `/würfel` aus),
@-Erwähnungen mit Vorschlagsliste und Markierung, Mitgliederliste nach Rollen, `/event` verbunden mit **WerMachtWas** (eigenes Supabase-Projekt
`ndfbdzylcuvedkxkigjo`, Edge Functions `bot` v2 und `event` v1 live, Migration 0011 live, WerMachtWas-SQL `docs/wermachtwas/update-21-klassentalk-bruecke.sql` von Noah eingespielt).
Noah hat bestätigt: `/event` **funktioniert jetzt** (das Secret war mit dem falschen Konto angelegt).

## Schritt 9 (gemeinsamer Auftrag von Noah: „das ganze Zeugs, plus Bilder, Videos und Dateien“, dazu Profile mit Badges und Bio)
Setze 9a bis 9e nacheinander um, jeden Teil einzeln mit Noah abstimmen, committen und berichten (README-Stand-Tabelle um „9“ ergänzen).

### 9a: Gedrückt halten statt Tippen für das Aktionsblatt (angefragt, noch nicht umgesetzt)
Heute öffnet ein einfaches Tippen auf eine Nachricht das Aktionsblatt (Löschen usw.) – bei Karten wie dem Termin stört das.
* `app/js/ui-chat.js`: `blase` (Zeile ~405, `onclick` → `oeffneAktionen(msg)`) und `antwortEl` (~440).
* Auf Touch/Stift (`pointerType` touch/pen): ca. 450–500 ms halten öffnet das Blatt (`haptik('tipp')`), Abbruch bei Bewegung > 10 px / `pointerup` / `pointercancel`;
  das folgende Click danach unterdrücken. Ziele in `button, a, input, textarea` ausnehmen. Maus-Klick und Tastatur (Enter/Leertaste) bleiben.
  `contextmenu` auf Touch unterdrücken, CSS `-webkit-touch-callout: none` an `.blase`. Wischen (Gelesen von / Antworten) darf nicht kaputtgehen.
* Kleiner E2E-Test (`pointerdown` mit `pointerType: 'touch'`, 600 ms warten), `VERSION` → `kf-v22`, Doku-Zeile (README „Bedienung“ nennt noch Antippen).

### 9b: Eintragliste für `/event` ohne Aufgaben (Noah wollte das; Antwort „ja“ steht noch aus – kurz nachfragen)
`/event Titel | Datum` ohne Aufgaben soll in WerMachtWas eine **normale Liste** (Art `normal`) anlegen. Im Chat eine Karte mit Eingabefeld
„Was bringst du mit?“ und Knopf „Eintragen“; Einträge mit Namen und ✓ (verifiziert), eigene Einträge löschbar.
Braucht: neue WerMachtWas-SQL `docs/wermachtwas/update-22-…sql` (z. B. `bridge_list_create/add/remove`, Stand mit who/owner; Noah spielt sie selbst im
WerMachtWas-SQL-Editor ein – als Codeblock im Chat geben), Parser (`_shared/befehle.ts`: Aufgaben optional), Edge Function `event` erweitern,
Kartenvariante in `app/js/ui-bots.js`, Vorschläge in `chat.js`. Das Schema von WerMachtWas liegt lesbar unter `Scharfzahn/WerMachtWas` (per `add_repo` anhängen).

### 9c: Bilder, Videos und Dateien senden und anzeigen (neu)
Im Schema ist vieles vorbereitet: `message_kind` kennt `image` und `file`, `messages.attachment_path`, privater Bucket `chat-files`
(10 MB; Bilder, Audio, PDF, Text, Office; Pfad `<autor-id>/<kanal-id>/<uuid>.<endung>`, signierte Links), Upload-Muster in `app/js/sprache.js`
(wie Sprachnachrichten). **Videos fehlen noch**: `message_kind` hat kein `video` und der Bucket erlaubt keine `video/*`-Typen.
Dafür neue Migration `0012_videos.sql` (`alter type … add value 'video'`, Bucket-Typen `video/mp4`, `video/webm`, `video/quicktime`, Größe z. B. 25 MB,
Check-Constraints/RLS prüfen) – **erst nach Rückfrage mit konkretem „Ja“ einspielen**. Die Push-Migration (9d) wird dann `0013`. Die Oberfläche kann es noch **nicht**. Vorschlag:
* Büroklammer-Knopf (SVG-Icon, kein Emoji) in der Eingabe: Bild, Video oder Datei wählen, auch Einfügen per Zwischenablage und Ziehen (breit).
* Bilder vor dem Hochladen verkleinern (max. ca. 1600 px, JPEG/WebP), EXIF/GPS **entfernen** (Datenschutz); Fortschritt/Abbruch; Größen- und Typprüfung vor dem Senden.
* Videos: im Browser nicht umkodieren; Größe/Typ prüfen, zu große mit klarer Meldung ablehnen; Vorschaubild aus dem ersten Frame (Canvas) vor dem Hochladen
  als zweite Datei ablegen; Wiedergabe mit `<video controls playsinline preload="metadata">`, signierte Links erneuern, nie automatisch abspielen.
* Anzeige: Bild als Vorschau in der Blase (Lazy-Load, signierte Links erneuern), Antippen öffnet eine Großansicht (Wischen/Esc zum Schließen, Fokusfalle);
  Dateien als Karte mit Symbol, Name, Größe und Download. Löschen wie bei Sprachnachrichten (Datei im Bucket mit löschen, `chat.js` ~615).
* Rechte weiter nur per RLS (Rolle darf schreiben, Kanal lesbar); Stummgeschaltete dürfen nichts hochladen. Service-Worker: Bilder und Videos nicht dauerhaft cachen.
* Test im nachgebauten Supabase (`tests/e2e/fake-supabase.mjs`: Storage-Upload/Signierung ergänzen), `tests/e2e/dateien.mjs` neu; RLS-Tests für den Bucket prüfen.

### 9d: Push-Benachrichtigungen (8c; Noah: „das Push machen wir danach“)
Vorbild ist der Schulplaner (`Scharfzahn/Schulplaner-`: web-push, Service-Worker-Events `push`/`notificationclick`, Abos pro Gerät, Einstellungen je Konto).
* Service-Worker `push` + `notificationclick`, Abo-Oberfläche in den Einstellungen (Schalter, pro Kanal/Erwähnungen), Tabelle für Abos und Einstellungen
  (nächste freie Migration nach 9c: `0013`), Edge Function zum Senden.
* **VAPID-Schlüssel erzeugt der Server beim ersten Aufruf selbst** und legt sie in einer nur serverseitig lesbaren Tabelle ab – Noah muss nichts eingeben.
* Auslöser: @-Erwähnung, neue Nachricht in Kanälen mit eingeschaltetem Push, optional Termin-Erinnerung. iPhone: nur als Home-Bildschirm-App (iOS ≥ 16.4) – in der Oberfläche erklären.
* Datenschutz: keine Geräte-Kennungen über das Nötige hinaus, Abos beim Abmelden löschen. Nachrichtentext in der Push nur kurz oder neutral („Neue Nachricht in #Kanal“).

### 9e: Profile, Badges, Bio und Rollenfarben (neu, Wunsch von Noah)
* **Profil öffnen:** In der Mitgliederliste (`mitgliederListe` in `app/js/ui-status.js`, Blatt und Spalte) und beim Antippen von Avatar/Name in Nachrichten
  öffnet ein Tipp auf die Person ein **Profilblatt** (neue Datei `app/js/ui-profil-ansicht.js`, bestehende `ui-profil.js` ist „Mein Konto“): großes Bild,
  Name, Rolle, Status/Spiel, Badges, Bio, bei Admins/Moderation die schon vorhandenen Verwaltungsknöpfe (Rolle, Stummschalten aus `ui-admin.js` wiederverwenden).
  Die Listeneinträge werden dafür echte `button`s (Tastatur, Screenreader-Beschriftung „Profil von …“).
* **Bio:** Eigener Text in „Mein Konto“, bis ca. 300 Zeichen, mit **Markdown** (fett, kursiv, Links, Listen, Zitate, Code; **keine** Bilder/rohes HTML).
  Sicher rendern: eigener kleiner Markdown-Parser ohne `innerHTML` (DOM-Knoten bauen, Links nur `http/https`, `rel="noopener noreferrer"`, `target="_blank"`),
  mit Unit-Test inkl. XSS-Fällen. Spalte `profiles.bio text check (char_length(bio) <= 300)`; Schreiben nur für die eigene Zeile
  (Spalten-Grant wie bei `display_name`/`avatar`, `docs/schema.md` und RLS-Tests nachziehen). Vorschau beim Bearbeiten.
* **Badges:** Kleine Abzeichen am Profil und neben dem Namen (klein, nur wenige). Vorschlag: Tabelle `badges` (Schlüssel, Name, Beschreibung, Symbol, Farbe) und
  `profile_badges (profile_id, badge_key, vergeben_von, am)`; **vergeben und entziehen nur Admins** (über `security definer`-Funktionen), lesen dürfen alle.
  Erst kurz mit Noah klären, welche Badges es geben soll (Liste vorschlagen, z. B. Klassensprecher, Neu dabei, Event-Held, Helfer), Symbole als SVG in `app/js/icons.js`
  – keine Emojis. Auch automatische Badges später möglich (z. B. „Erster Termin“), vorerst nur manuell.
* **Rollenfarben:** Gruppierung nach Admins, Moderation, Mitglieder gibt es schon. Neu: **Admins rot, Moderatoren grün, alle anderen bunt** – gilt für Namen in der
  Mitgliederliste, im Chat (Nachrichtenkopf), im Profil und in Erwähnungen. Rot/Grün als CSS-Variablen `--rolle-admin`/`--rolle-mod` (hell und dunkel, Kontrast ≥ 4,5:1,
  Rolle zusätzlich als Text/Icon, nicht nur Farbe). „Bunt“ = je Person eine feste Farbe aus einer Palette, abgeleitet aus der Profil-ID (Hash), bei Dunkel/Hell angepasst;
  die Namensfarbe darf **nicht** gleich Rot/Grün wirken (diese Töne aus der Palette auslassen).
* Tests: Unit-Test Markdown, E2E `tests/e2e/profil-ansicht.mjs` (Liste → Profil öffnen, Bio bearbeiten, Rollenfarbe per Klasse prüfen), RLS-Tests für `bio` und Badges.
  Migration (`0014`, danach nächste) wie immer erst nach Rückfrage einspielen.

### Danach (Ideen, vorher mit Noah wählen)
Zähler „Erwähnungen“ am Kanal, „Für andere eintragen“ als Admin bei Terminen, neue Bot-Befehle (zuerst als Liste vorschlagen),
Befehlsgeber darf eigene Bot-Nachrichten löschen, Handy-Test der letzten Fixes (Sprachnachricht erster Abspielversuch, Ausrichtung) von Noah bestätigen lassen.

## Hinweise zur Umgebung
Der Proxy erreicht `*.supabase.co` nicht; Datenbank/Funktionen nur über die Supabase-MCP-Tools (per ToolSearch laden:
`apply_migration`, `execute_sql`, `deploy_edge_function`, `get_edge_function`). Edge-Function-Layout: `source/index.ts` + `_shared/*.ts`,
`entrypoint_path: "source/index.ts"`. Node 22 testet `.ts` nur mit „erasable syntax“.
