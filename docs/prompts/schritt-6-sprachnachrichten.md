# Teil 6 – Sprachnachrichten

Lies zuerst `docs/prompts/_gemeinsam.md`. Ausgangsstand: Schritte 1–4 fertig (Login, Kanäle, Nachrichten in Echtzeit,
Verwaltung). Ziel: Sprachnachrichten aufnehmen, senden, abspielen und löschen – mobil zuerst.

## Was die Datenbank schon kann
* `messages`: `kind = 'voice'`, `attachment_path`, `attachment_name`, `attachment_mime`, `attachment_size`,
  `duration_ms` (1…600000), `waveform smallint[]` (höchstens 120 Werte, 0–100). Pflicht bei `voice`:
  `attachment_path` und `duration_ms`. Insert-Rechte auf genau diese Spalten sind vergeben.
* Storage-Bucket **`chat-files`** (privat, 10 MB, erlaubt u. a. `audio/webm, audio/ogg, audio/mp4, audio/mpeg, audio/aac`).
  Pfad **muss** `<meine-user-id>/<kanal-id>/<uuid>.<endung>` sein; ein Trigger prüft `attachment_path` gegen Autor und Kanal.
  Hochladen darf, wer im Kanal schreiben darf (und nicht stumm ist). Lesen nur über **signierte Links**.
* `delete_message(mid)` gibt den **Dateipfad** zurück. **Achtung, Fehler im Bestand:** `chat.loeschen()` verwirft ihn
  bisher – danach muss der Browser die Datei mit `sb.storage.from('chat-files').remove([pfad])` entfernen, sonst bleiben
  Waisen im Speicher. Das gehört zu dieser Aufgabe. `messages_update_own` erlaubt auch `voice` (nur `body`).
* CSP in `app/index.html` erlaubt schon `media-src 'self' blob: https://cxqdcbdijcksawqydyrh.supabase.co`.
  Das Mikrofon braucht HTTPS (GitHub Pages ok) und eine Berechtigungsabfrage.

## Aufnehmen
1. Mikrofonknopf neben dem Senden-Knopf, nur wenn Eingabefeld leer ist (sonst „Senden“, wie bei Messengern). Nur sichtbar, wenn
   `darfSchreiben(kanal)`.
2. Antippen = Aufnahme starten (Haptik), **Aufnahmeleiste** mit Zeit, live-Pegel, „Abbrechen“ (Papierkorb) und „Senden“;
   zusätzlich **Pausieren** ist ein Plus, nicht Pflicht. Höchstens 10 Minuten, bei 9:30 Hinweis, bei 10:00 automatisch stoppen.
3. `MediaRecorder` mit dem ersten unterstützten Typ aus `['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']`
   (Safari/iOS kann nur `audio/mp4`). Dateiendung und `attachment_mime` passend setzen. Mikrofon-Stream **immer** wieder
   freigeben (`track.stop()`), auch bei Abbruch/Fehler/Seitenwechsel.
4. Pegel/Wellenform: `AudioContext` + `AnalyserNode` während der Aufnahme, daraus **≤ 120 Werte (0–100)** für
   `waveform`. Sehr kurze Aufnahmen (< 1 s) verwerfen mit Hinweis.
5. Berechtigung verweigert/kein Mikrofon/Browser kann es nicht → verständliche Meldung, App bleibt benutzbar.
6. Senden: erst hochladen (`sb.storage.from('chat-files').upload(pfad, blob, { contentType, upsert: false })`), dann
   `messages` einfügen (`kind: 'voice'`, `attachment_*`, `duration_ms`, `waveform`, optional `reply_to`). Fortschritts-/Fehlerzustand,
   Wiederholen bei Fehler; schlägt das Einfügen fehl, die hochgeladene Datei wieder löschen.

## Abspielen
* Sprachnachricht-Blase: Play/Pause, **Wellenform** als Balken (Fortschritt eingefärbt, per Tippen/Ziehen suchen), Dauer/
  Restzeit, Geschwindigkeit 1× → 1,5× → 2×. Nur **eine** Nachricht gleichzeitig spielen (neue stoppt die alte).
* Datei erst beim Abspielen über `createSignedUrl(pfad, 3600)` holen und für die Sitzung merken (kein Dauer-Link im DOM);
  Laden/Fehler anzeigen. Eigenes `<audio>`-Element, Tastatur/Screenreader (`role="slider"`, Beschriftungen).
* Gelöschte Sprachnachricht = Platzhalter „Diese Nachricht wurde gelöscht.“ (bestehendes Verhalten).
* Bildschirm bleibt an/Medien-Session (`navigator.mediaSession`) ist ein Plus.

## Anzeige in Listen
Kanalvorschau/Zitate (`zitat()` in `ui-chat.js`) zeigen für `voice` „🎤 Sprachnachricht (0:23)“ statt Text; `textKnoten`/`kurz`
dürfen bei `body = null` nicht brechen.

## Tests (alle Pflicht)
* `tests/e2e/sprache.mjs` (neu). Chromium mit `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream` starten
  (Browser-Start steckt in `tests/e2e/umgebung.mjs` → dort optional machen, ohne die anderen Tests zu ändern) und
  Berechtigung `microphone` erteilen. Der Fake (`fake-supabase.mjs`) braucht Storage-Routen:
  `POST /storage/v1/object/chat-files/<pfad>` (Datei merken), `POST /storage/v1/object/sign/chat-files/<pfad>` (liefert
  `{ signedURL }`), `GET` darauf (Audiodaten), `DELETE /storage/v1/object/chat-files` (Pfadliste), und `delete_message`
  muss den Pfad zurückgeben.
* Szenarien: aufnehmen → senden (richtiger Pfad `<uid>/<kanal>/…`, `duration_ms`, `waveform ≤ 120`), erscheint live;
  Abbrechen sendet nichts und gibt das Mikrofon frei; Zeitlimit; Berechtigung verweigert; Abspielen/Pause/Geschwindigkeit;
  nur eine spielt; Löschen entfernt die Datei im Storage; stummgeschaltet/nur-lesen → kein Mikrofonknopf; Dunkel/breit.
* Falls du Schema oder RLS anfasst: `supabase/tests/rls_test.sql` ergänzen, `run.sh` grün.
* Bildschirmfotos prüfen. Danach committen, mergen/rebasen auf den Basisbranch, alle Tests, pushen.
