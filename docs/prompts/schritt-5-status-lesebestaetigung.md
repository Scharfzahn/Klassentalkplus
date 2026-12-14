# Teil 5 – Status (Presence) und Lesebestätigungen

Lies zuerst `docs/prompts/_gemeinsam.md`. Ausgangsstand: Schritte 1–4 fertig (Login, Kanäle, Nachrichten in Echtzeit,
Verwaltung). Ziel: Man sieht, **wer online ist** und welchen **Status** jemand gewählt hat, und man sieht, **wer was
gelesen hat** – mit Datenschutz-Schalter.

## A) Status
Datenbank ist schon da: `profiles.status_manual` (Enum `user_status`: `online, offline, in_class, studying, gaming, dnd`;
`null` = automatisch) und die Spaltenrechte (jede Person darf nur ihre eigene `status_manual` setzen).

1. **Automatisch online/offline über Supabase Realtime Presence** – flüchtig, **nie in der Datenbank speichern**.
   Eigener Realtime-Kanal mit `config: { presence: { key: <meine Profil-ID> } }`, `track({ ... })` beim Start,
   `untrack()` beim Abmelden/Schließen; `visibilitychange`: im Hintergrund weiter „online“ nur solange der Tab lebt.
   Bei Verbindungsabbruch sauber neu verbinden (wie `chat.js`).
2. **Manueller Status** wählen (Konto-Blatt oder eigener Statusknopf): „Online (automatisch)“, „In der Schule“
   (`in_class`), „Lernen“ (`studying`), „Zocken“ (`gaming`), „Bitte nicht stören“ (`dnd`), „Unsichtbar“ (`offline`).
   Speichern per `sb.from('profiles').update({ status_manual }).eq('id', ich)`. Anzeige = manuell, sonst Presence.
3. **Anzeige:** farbiger Punkt am Avatar (Kanalliste-Kopf, Nachrichten, Verwaltung > Personen) mit Text/Symbol für
   Farbenblinde; eine **Mitgliederliste** („Wer ist da?“, z. B. Knopf in der Chat-Kopfzeile) gruppiert nach
   Online / Offline; Status steht im `aria-label`. „Bitte nicht stören“ blockt später Push (Teil 10) – hier nur anzeigen.
4. Änderungen anderer kommen live (Realtime auf `profiles` läuft schon in `chat.js` → `personEreignis`; `PERSON` um
   `status_manual` ist schon enthalten).

## B) Lesebestätigungen
Datenbank ist schon da (siehe `docs/schema.md`): `channel_reads` (ein Lesezeiger pro Person und Kanal; fremde nur sichtbar,
wenn die Person `share_read_receipts` teilt), `message_reads` (pro Nachricht, nur Ankündigungskanäle), RPCs `mark_read`,
`announcement_stats` (Zahlen für alle), `announcement_readers` (Namen nur Autor + Moderation). `chat.gelesen()` ruft
`mark_read` schon auf.

1. **Normale Kanäle:** unter eigenen Nachrichten ein Haken-Symbol: ✓ gesendet, ✓✓ von allen *teilenden* Mitgliedern
   gelesen, farbig wenn alle. Antippen der eigenen Nachricht zeigt „Gelesen von: Lena, Emanuel“ (nur Personen, die ihre
   Bestätigung teilen; die anderen erscheinen als „N Personen ohne Bestätigung“). Daten: `channel_reads` des Kanals
   laden + per Realtime nachführen (Tabelle ist in der Publikation). Wer selbst **nicht teilt**, sieht auch bei anderen nichts
   (das ist die Regel „wie bei WhatsApp“ – prüfe, ob das schon aus der RLS folgt, sonst in der Oberfläche umsetzen).
2. **Ankündigungskanäle** (`is_announcement`): unter jeder Nachricht „12 von 25 gelesen“ (`announcement_stats`, live
   aktualisieren); Autor und Moderation tippen darauf und sehen **Namen + Uhrzeit** (`announcement_readers`), alle anderen
   nur die Zahl. Als gelesen gilt, wenn die Nachricht im sichtbaren Bereich war (`mark_read` bis zur sichtbaren Nachricht).
3. **Schalter „Lesebestätigung teilen“** im Konto-Blatt (`profiles.share_read_receipts`), mit kurzer Erklärung: Wer es
   ausschaltet, sieht auch bei anderen nichts. Ankündigungen sind davon **ausgenommen** (dort zählt immer „gelesen“).
4. Fehlertexte freundlich, Ladezustände, leere Zustände („Noch niemand hat gelesen“).

## Tests (alle Pflicht)
* `tests/e2e/status.mjs` (neu): Presence im nachgebauten Realtime (Fake muss `presence_state`/`presence_diff` und
  `track`/`untrack` im Phoenix-v2-Format beherrschen: `[join_ref, ref, topic, 'presence_state'|'presence_diff', payload]`),
  manueller Status setzt `status_manual` und überschreibt Presence, Mitgliederliste, Live-Änderung, Dunkelmodus, breit.
* `tests/e2e/lesen.mjs` (neu): ✓/✓✓, Namensliste, Teilen aus → keine Anzeige, Ankündigungs-Zähler und Namen nur für
  Autor/Moderation.
* Datenbank: falls du RLS/RPC anfasst, Tests in `supabase/tests/rls_test.sql` ergänzen und `run.sh` grün halten.
* Bildschirmfotos prüfen. Danach committen, mergen/rebasen auf den Basisbranch, alle Tests, pushen.
