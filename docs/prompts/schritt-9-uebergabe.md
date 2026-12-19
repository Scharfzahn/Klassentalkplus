# Übergabe für den nächsten Chat (Stand: App-Version `kf-v29`, 9c und 9e fertig)

Kopiere alles unter dem Strich als erste Nachricht in den neuen Chat.

---

Du arbeitest an **KlassenTalk+** (Repo `Scharfzahn/Klassentalkplus`, Vanilla-JS-PWA ohne Build, Supabase-Projekt `cxqdcbdijcksawqydyrh`).
Lies zuerst `docs/prompts/_gemeinsam.md` (Regeln), `README.md` und `docs/schema.md`. Antworte **auf Deutsch**, in **kleinen Schritten**,
und sag nach jedem Schritt kurz: was fertig ist und was Noah selbst tun muss. Noah kann im Chat nichts kopieren: SQL und kurze Texte
immer direkt im Chat als Codeblock geben. Er will schnelle Ergebnisse, möglichst wenige Tests; sag kurz, was gerade läuft.

## Harte Regeln
* **Dauerhafte Erlaubnis von Noah (15.12.2026: „Beides ja. Das kannst du dir merken.“):** Nicht-destruktive Migrationen (neue Spalten/Tabellen/Funktionen, gelockerte Regeln, Bucket-Einstellungen)
  dürfen nach grünen Tests ohne Rückfrage in die Live-Supabase eingespielt werden, und der Haupt-Branch darf (nur Fast-Forward, getrennter Push) ohne Rückfrage gepusht werden.
  **Weiter fragen:** alles Zerstörende (Daten löschen, Spalten/Tabellen entfernen, Rechte verschärfen, die Anmeldung ändern), Edge Functions und Secrets.
  Danach immer berichten, was eingespielt wurde, und Noah an den Pages-Lauf erinnern.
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
**9e ist fertig** (Profile, Bio, Badges, Rollenfarben; Migrationen `0012` und `0013` (Bio bis 600 Zeichen) sind am 15.12.2026 in Supabase eingespielt). Reihenfolge laut Noah: als Nächstes 9c, dann 9b; danach 9a und 9d. Setze offene Teile nacheinander um, jeden Teil einzeln mit Noah abstimmen, committen und berichten (README-Stand-Tabelle um „9“ ergänzen).

### 9a: Gedrückt halten statt Tippen für das Aktionsblatt – **fertig** (`app/js/ui-werkzeuge.js`, `halten()`; Test `tests/e2e/werkzeuge.mjs`). Dort auch: Anpinnen (Migration `0015`, am 15.12.2026 eingespielt), Suche im Kanal, Weiterleiten. Link-Vorschau ist fertig (Edge Function `linkvorschau` v1, am 15.12.2026 bereitgestellt).
(alte Beschreibung:)
Heute öffnet ein einfaches Tippen auf eine Nachricht das Aktionsblatt (Löschen usw.) – bei Karten wie dem Termin stört das.
* `app/js/ui-chat.js`: `blase` (Zeile ~405, `onclick` → `oeffneAktionen(msg)`) und `antwortEl` (~440).
* Auf Touch/Stift (`pointerType` touch/pen): ca. 450–500 ms halten öffnet das Blatt (`haptik('tipp')`), Abbruch bei Bewegung > 10 px / `pointerup` / `pointercancel`;
  das folgende Click danach unterdrücken. Ziele in `button, a, input, textarea` ausnehmen. Maus-Klick und Tastatur (Enter/Leertaste) bleiben.
  `contextmenu` auf Touch unterdrücken, CSS `-webkit-touch-callout: none` an `.blase`. Wischen (Gelesen von / Antworten) darf nicht kaputtgehen.
* Kleiner E2E-Test (`pointerdown` mit `pointerType: 'touch'`, 600 ms warten), `VERSION` → `kf-v22`, Doku-Zeile (README „Bedienung“ nennt noch Antippen).

### 9b: Eintragliste für `/event` ohne Aufgaben – **fertig und live** (WMW-Update 22 eingespielt, Edge Functions `bot` v4 und `event` v3 am 15.12.2026 bereitgestellt)
Umgesetzt: Parser (Aufgaben optional), `bot.ts`/`bot/index.ts` (`bridge_list_create`), `event/index.ts` (Aktionen `add`/`remove`, Stand über `bridge_list_state`),
Karte `eintragslisteKnoten` in `app/js/ui-bots.js`, `chat.eintragHinzufuegen/-Entfernen`; Test in `tests/e2e/bots.mjs`. WerMachtWas-SQL:
`docs/wermachtwas/update-22-klassentalk-eintragliste.sql` (Noah spielt sie selbst im WerMachtWas-SQL-Editor ein).

### 9c: Bilder, Videos und Dateien – **fertig**
Umgesetzt in `app/js/dateien.js` (prüfen, Bilder auf 1600 px verkleinern ohne EXIF/GPS, hochladen, Links, Download), `app/js/ui-dateien.js`
(Büroklammer, Vorschau, Einfügen/Ziehen, Bild/Video/Datei in der Blase, Großansicht), `chat.sendeAnhang`; Test `tests/e2e/dateien.mjs`.
Videos sind Nachrichten der Art `file` mit Typ `video/*` (keine neue Enum-Art nötig). Migration `0014_videos.sql` (Bucket erlaubt video/mp4, webm, quicktime, 25 MB) ist am 15.12.2026 eingespielt.
Ideen: Vorschaubild für Videos, echter Fortschrittsbalken, mehrere Dateien auf einmal.

### 9d: Push-Benachrichtigungen (8c; Noah: „das Push machen wir danach“)
**Stand: Code und Tests fertig, noch nicht live.** Gebaut: `_shared/webpush.ts` (VAPID + aes128gcm), `_shared/push-ziele.ts` (Empfänger), Migration `0037_push.sql`, Edge Function `push`, Push-Handler in `app/sw.js` (`kf-v80`),
`app/js/push.js` + `app/js/ui-push.js` (Einstellungen → Mitteilungen), Tests `push-ziele.test.ts`, `push-funktion.test.ts`, `tests/unit/sw-push.test.mjs`, `tests/e2e/push.mjs`, RLS-Tests. Zum Einschalten (jeweils nur mit Noahs „Ja“):
Migration 0037 einspielen (mit `create extension pg_net`), Edge Function `push` mit `verify_jwt = false` bereitstellen, dann in der App Mitteilungen einschalten und „Test senden“. Die untenstehende Beschreibung ist der ursprüngliche Plan.
Vorbild ist der Schulplaner (`Scharfzahn/Schulplaner-`: web-push, Service-Worker-Events `push`/`notificationclick`, Abos pro Gerät, Einstellungen je Konto).
* Service-Worker `push` + `notificationclick`, Abo-Oberfläche in den Einstellungen (Schalter, pro Kanal/Erwähnungen), Tabelle für Abos und Einstellungen
  (nächste freie Migration nach 9c: `0015`), Edge Function zum Senden.
* **VAPID-Schlüssel erzeugt der Server beim ersten Aufruf selbst** und legt sie in einer nur serverseitig lesbaren Tabelle ab – Noah muss nichts eingeben.
* Auslöser: @-Erwähnung, neue Nachricht in Kanälen mit eingeschaltetem Push, optional Termin-Erinnerung. iPhone: nur als Home-Bildschirm-App (iOS ≥ 16.4) – in der Oberfläche erklären.
* Datenschutz: keine Geräte-Kennungen über das Nötige hinaus, Abos beim Abmelden löschen. Nachrichtentext in der Push nur kurz oder neutral („Neue Nachricht in #Kanal“).

### 9e: Profile, Badges, Bio und Rollenfarben – **fertig**
Umgesetzt in `app/js/ui-profil-ansicht.js`, `app/js/markdown.js`, Migration `0012_profil_bio_badges.sql`; Tests `tests/e2e/profil-ansicht.mjs`, `tests/unit/markdown.test.mjs`, RLS-Tests „Bio und Badges“.
Offen: Badge-Liste mit Noah abstimmen (Start: Klassensprecher, Helfer, Event-Held, Neu dabei).

### Danach (Ideen, vorher mit Noah wählen)
Ende-zu-Ende-Verschlüsselung (wie WhatsApp) gibt es **nicht**; KlassenTalk+ arbeitet wie Discord (Klartext auf dem Server, dafür Bots, Erwähnungen, Moderation). Mögliche Variante: nur einzelne private Kanäle oder Direktnachrichten verschlüsseln, dort ohne Bots, mit Schlüsselverwaltung pro Gerät (neue Geräte sehen den alten Verlauf nicht). Eigener, großer Schritt – nur auf Noahs Wunsch.
Zähler „Erwähnungen“ am Kanal, „Für andere eintragen“ als Admin bei Terminen, neue Bot-Befehle (zuerst als Liste vorschlagen),
Befehlsgeber darf eigene Bot-Nachrichten löschen, Handy-Test der letzten Fixes (Sprachnachricht erster Abspielversuch, Ausrichtung) von Noah bestätigen lassen.

## Hinweise zur Umgebung
Der Proxy erreicht `*.supabase.co` nicht; Datenbank/Funktionen nur über die Supabase-MCP-Tools (per ToolSearch laden:
`apply_migration`, `execute_sql`, `deploy_edge_function`, `get_edge_function`). Edge-Function-Layout: `source/index.ts` + `_shared/*.ts`,
`entrypoint_path: "source/index.ts"`. Node 22 testet `.ts` nur mit „erasable syntax“.
