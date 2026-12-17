# Schritt 10: Sprachchat (Live-Sprachkanäle)

> **Stand:** 10a–10e sind umgesetzt (Code + Tests). Es galten die Standardvorschläge: Mesh (bis 8), erst nur STUN (TURN bei Bedarf nachrüsten), nur Sprache, kein Push-to-Talk (immer an mit Stummschalten).
> Dateien: `supabase/migrations/0020_sprachkanaele.sql`, `app/js/sprachraum.js` (WebRTC, Presence), `app/js/ui-sprachraum.js` (Oberfläche), `tests/e2e/sprachraum.mjs`.
> **Offen:** Migration 0020 live einspielen (Auto-Modus hat es blockiert), Test über das Internet/Handy durch Noah, ggf. TURN, Push-to-Talk, Kamera/Bildschirm.
> Unten steht die ursprüngliche Planung.

# (Planung)

Noah will einen **Sprachchat wie bei Discord**: Man tritt einem Sprachkanal bei und spricht live mit den anderen
(nicht zu verwechseln mit den aufgezeichneten Sprachnachrichten aus Schritt 6). Noch **nichts gebaut** – dieser Text ist der Plan für einen neuen Chat.
Vorher mit Noah klären (Fragen unten), dann 10a–10e einzeln umsetzen, committen und berichten.

## Vorschlag zur Technik
* **WebRTC im Browser**, Audio direkt zwischen den Geräten (Mesh: jeder mit jedem). Für eine Klasse (bis ca. 6–8 gleichzeitig) reicht das; ein
  Medienserver (SFU) wäre erst bei größeren Runden nötig und braucht einen eigenen Server (z. B. LiveKit auf dem Pi oder gehostet) – nur wenn Noah das will.
* **Signalisierung über Supabase Realtime** (kein eigener Server): Kanal `voice:<kanal-id>`, **Presence** = wer ist im Raum, **Broadcast** = Angebot/Antwort/ICE-Kandidaten.
  Rechte per RLS auf `realtime.messages` (privater Realtime-Kanal): nur wer den Kanal lesen und sprechen darf, darf beitreten (gleiche Helfer wie bei Textkanälen).
* **STUN** (öffentlich) reicht im Heim-WLAN; in Schulnetz und Mobilfunk braucht man oft **TURN**. Optionen: eigener coturn auf dem Pi (Noah hat dort `update.sh`),
  oder ein gehosteter Dienst mit kostenlosem Kontingent. Zugangsdaten holt eine Edge Function kurzlebig ab (nichts davon im Client-Code oder im Chat).
* **CSP** (`app/index.html`): WebRTC fällt nicht unter `connect-src`; trotzdem prüfen. `media-src`/`blob:` für das Abspielen, Mikrofon-Berechtigung nur nach Klick anfragen.
* **Datenschutz:** nichts aufnehmen, nichts speichern; keine IPs oder Geräte-Kennungen in der Datenbank. Hinweis in der Oberfläche: „Die anderen im Raum sehen deine IP-Adresse (WebRTC)“ bzw. mit TURN-Relay ausblendbar.

## Teilschritte
* **10a – Datenmodell und Rechte:** Kanalart „Sprache“ (im Schema prüfen: gibt es `channels.kind` o. ä.? sonst Migration, nächste freie Nummer, derzeit `0020`; die Dauer-Erlaubnis für Migrationen steht in `schritt-9-uebergabe.md`), Admin legt Sprachkanäle an,
  Sichtbarkeit wie bei Textkanälen, RLS-Tests (`supabase/tests/run.sh`). Migration erst nach Rückfrage live einspielen.
* **10b – Beitreten und Hören:** Seitenleiste zeigt Sprachkanäle mit den Namen der Teilnehmenden darunter (Presence, auch ohne selbst beizutreten). Knopf „Beitreten/Verlassen“,
  Mikrofon nach Klick anfragen, `RTCPeerConnection` je Teilnehmer, `<audio>`-Elemente, Echo-/Rauschunterdrückung (`getUserMedia`-Constraints), sauberes Aufräumen beim Verlassen/Abmelden/Seite schließen.
* **10c – Bedienung:** Stummschalten (Mikro), „Taub“ (alles aus), Sprechanzeige (Ring um den Avatar per `AudioContext`-Pegel), Lautstärke je Person, optional Push-to-Talk;
  Leiste „Verbunden mit #Kanal“ mit Verlassen-Knopf, die in jeder Ansicht sichtbar bleibt. Animationen und `haptik()` nach `_gemeinsam.md`, Tastatur und Screenreader bedenken.
* **10d – Moderation:** Admin/Moderation darf Personen **stummschalten** und **aus dem Raum werfen** (per Broadcast + serverseitig: Presence-Eintrag/Realtime-Recht entziehen, nicht nur Oberfläche).
  Stummgeschaltete (Schritt 4) dürfen nicht sprechen. Optional Kanal-Limit.
* **10e – Handy und Feinschliff:** iOS nur als Home-Bildschirm-App zuverlässig; Audio-Start braucht eine Berührung; Bildschirm-Wachhalten (`Wake Lock`), Hinweis, dass im Hintergrund meist
  das Mikrofon stoppt; Verbindungsanzeige/Wiederverbinden bei Netzwechsel; Doku (README-Stand, `docs/schema.md`, Bedienung); `VERSION` in `app/sw.js` erhöhen, neue Dateien in `HUELLE`.

## Tests
* Nachgebautes Supabase (`tests/e2e/fake-supabase.mjs`) um Realtime-Broadcast und -Presence für `voice:*` erweitern (Phoenix-v2-Format wie vorhanden).
* Playwright mit falschem Mikrofon: Chromium mit `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream` (Muster: `tests/e2e/sprache.mjs`, `KF_MIKROFON=1`).
  Zwei Seiten im selben Browser verbinden sich lokal über Host-Kandidaten, kein STUN nötig → prüfen: Beitreten, Teilnehmerliste, Stummschalten, Verlassen, Aufräumen.
* Echte Tests übers Internet (STUN/TURN, Handy, Schulnetz) kann nur Noah machen: nach dem Push eine Testliste für ihn schreiben (kurz, tippbar).

## Fragen an Noah (zu Beginn stellen, in einer Runde)
1. Wie viele sprechen gleichzeitig (Klasse ≈ 25, aber meist 2–6)? Reicht Mesh, oder soll ein Medienserver her?
2. TURN: eigener coturn auf dem Pi, gehosteter Dienst, oder erst ohne und bei Problemen nachrüsten?
3. Nur Sprache, oder später auch Bildschirm teilen/Kamera?
4. Push-to-Talk gewünscht, oder reicht „immer an, mit Stummschalten“?

## Nachtrag (Bildschirm teilen, Geister, Anzeige)
* Bildschirm teilen umgesetzt (nur Desktop-Browser; Details in `docs/schema.md`). Frage 3 damit für den Bildschirm beantwortet; Kamera weiter offen.
* Geister-Fix: Heartbeat + Ablauf nach 90 s, eigener Eintrag nur wenn wirklich beigetreten.
* Regel: Kinder, die `false`/`null`/`0` sein können, nie mit nativem `Element.append()` anhängen, sondern `el(...)`-Kinderlisten oder `append(eltern, [...])` aus `util.js` (sonst erscheint „false“/„null“ als Text).
