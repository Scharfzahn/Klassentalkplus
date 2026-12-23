# Datenbankschema

Datei: [`supabase/migrations/0001_schema.sql`](../supabase/migrations/0001_schema.sql)
Getestet mit `supabase/tests/run.sh` (121 Prüfungen mit echten Postgres-Rollen).

## Beziehungen

```mermaid
erDiagram
  auth_users ||--|| profiles : "id (Cascade)"
  profiles ||--o{ messages : schreibt
  channels ||--o{ messages : enthält
  messages |o--o{ messages : "reply_to"
  stickers |o--o{ messages : "sticker_id"
  messages ||--o{ message_reactions : hat
  messages ||--o{ message_reads : "Ankündigungen"
  messages ||--o{ poll_votes : "Umfragen"
  profiles ||--o{ message_reactions : setzt
  profiles ||--o{ message_reads : liest
  profiles ||--o{ poll_votes : stimmt
  profiles ||--o{ channel_reads : "Lesezeiger"
  channels ||--o{ channel_reads : ""
  profiles ||--o{ push_subscriptions : "Geräte (alt, ungenutzt)"
  profiles ||--o{ channel_prefs : "Push pro Kanal (alt, ungenutzt)"
  channels ||--o{ channel_prefs : ""
  profiles ||--o{ push_abos : "Geräte (0037)"
  profiles ||--o{ push_kanaele : "alle Nachrichten (0037)"
  channels ||--o{ push_kanaele : ""
  bots ||..o{ messages : "bot_slug"
  profiles { uuid id PK
    text sp_id UK "Kennung im Schulplaner"
    text display_name
    app_role role "member|moderator|admin"
    user_status status_manual "null = automatisch"
    bool share_read_receipts
    text avatar_path "Profilbild im Bucket avatars"
    bool share_activity "Spiel anzeigen (Standard: ja)"
    timestamptz muted_until }
  channels { uuid id PK
    text name UK
    bool is_announcement
    app_role min_read_role
    app_role min_write_role }
  messages { uuid id PK
    message_kind kind "text|voice|image|file|sticker|poll|bot"
    text body
    uuid author_id "null bei Bots"
    text bot_slug
    timestamptz deleted_at }
```

Alles, was an einer Person hängt, hat `on delete cascade` – wird das Konto gelöscht, ist alles weg.
Ausnahmen mit `set null`: Antworten auf gelöschte Nachrichten, `muted_by`, `created_by`, `deleted_by`.

## Wer darf was? (RLS + Spaltenrechte)

| Tabelle | Lesen | Schreiben |
| --- | --- | --- |
| `profiles` | alle Mitglieder | nur `status_manual`, `share_read_receipts` (und seit 0006/0012 `avatar_path`, `share_activity`, `bio`) der eigenen Zeile. Rolle/Stumm nur über `set_role()` / `set_mute()` |
| `channels` | wer die Leserolle hat | nur Admins (anlegen, umbenennen, löschen, Rollen beschränken) |
| `messages` | wer den Kanal lesen darf | einfügen: Schreibrolle + nicht stumm, Autor = ich (von der DB gesetzt). Bearbeiten: nur eigener `body`. Löschen: nur `delete_message()` |
| `message_reactions` | wer die Nachricht sehen darf | eigene setzen/entfernen |
| `channel_reads` | eigene; fremde nur, wenn die Person Lesebestätigungen teilt | nur `mark_read()` |
| `message_reads` (Ankündigungen) | eigene; Autor und Moderation alle | nur `mark_read()` |
| `poll_votes` | offene Umfragen: wer den Kanal lesen darf; **anonyme** Umfragen (`payload.anonymous`): nur die eigene Stimme | nur `vote()` (1 Stimme, änderbar) |
| `stickers` | **eigene** Sticker + Sticker, die in einer Nachricht stecken, die ich lesen darf (keine gemeinsame Sammlung) | einfügen: nur als eigene Zeile/in den eigenen Ordner; Admins immer, Mitglieder solange `sticker_upload_members` an ist, höchstens 40 pro Person (Admins ohne Grenze). Löschen: eigene; Moderation, was in lesbaren Nachrichten steckt |
| `bots` | alle Mitglieder | nur Admins |
| `app_settings` | alle Mitglieder | nur Admins, nur über `set_app_setting()` (Schlüssel und Werte werden geprüft) |
| `push_subscriptions`, `channel_prefs` | nur eigene | nur eigene |
| `used_login_tokens` | niemand (nur Service-Rolle) | niemand (nur Service-Rolle) |

Grundregeln:

* `anon` hat **keinerlei** Rechte. Ein Supabase-Konto **ohne** Profil sieht und darf nichts
  (jede Regel prüft `is_member()` bzw. die Rolle aus `profiles`).
* Rollen sind geordnet (`member < moderator < admin`): „Mindestrolle“ ist ein einfacher Vergleich.
* Moderation darf nur Personen mit **niedrigerer** Rolle stummschalten und nur deren Nachrichten löschen.
  Admins können sich nicht selbst herabstufen (es bleibt immer ein Admin).
* Bots/Umfragen schreibt nur die Service-Rolle (Edge Function). Der Browser kann weder `bot_slug`
  noch `payload` setzen.
* Umfragen: die Summen stehen in `messages.tally` (ein Trigger pflegt sie) und kommen so live per
  Realtime zu allen – auch bei anonymen Umfragen, ohne zu verraten, wer wie gestimmt hat.
* Bremse: höchstens 15 Nachrichten in 10 Sekunden pro Person.

## Funktionen (RPC)

`set_role`, `set_mute`, `delete_message` (gibt den Dateipfad zurück), `mark_read`,
`announcement_readers` (Namen nur für Autor + Moderation), `announcement_stats` (Zahlen für alle),
`unread_counts`, `vote`, `export_my_data` (Auskunft als JSON).

## Dateien (Storage)

| Bucket | Sichtbarkeit | Pfad | Limit |
| --- | --- | --- | --- |
| `chat-files` | privat (signierte Links) | `<autor-id>/<kanal-id>/<uuid>.<endung>` | 10 MB; Bilder, Audio, PDF, Text, Office |
| `avatars` | öffentliche Adresse (nicht erratbarer Dateiname); Auflisten nur für Mitglieder | `<profil-id>/<uuid>.webp/jpg/png` | 256 KB; nur der eigene Ordner |
| `stickers` | öffentliche Adresse (nicht erratbarer Dateiname); **Auflisten** nur im eigenen Ordner | `<profil-id>/<uuid>.png/webp/gif` | 512 KB; Upload nur in den eigenen Ordner (Admins immer, Mitglieder solange `sticker_upload_members` an ist); Löschen: eigener Ordner |

Hochladen darf nur, wer im Kanal schreiben darf (und nicht stumm ist) – in den **eigenen** Ordner.
Lesen darf, wer den Kanal lesen darf. Löschen: eigene Dateien oder Moderation.
Beim Konto-Löschen lässt sich der Ordner `<autor-id>/` komplett entfernen.

## Datenschutz

Gespeichert wird: Schulplaner-Kennung, Anzeigename, Rolle, selbstgewählter Status, Nachrichten
samt Anhängen, Reaktionen, Lesezeiger, Push-Abos (Browser-Adresse + Schlüssel).
Das Profilbild ist freiwillig und wird nur gespeichert, wenn man selbst eines hochlädt (Beim Konto-Löschen wird es entfernt).
**Nicht** gespeichert: E-Mail, IP-Adressen, „zuletzt online“, Geräte-Kennungen.
Online/offline und das aktuell gespielte Spiel laufen über Realtime Presence – flüchtig, nichts davon landet in der Datenbank. Gespeichert ist nur der Schalter `share_activity`.

**Bots (Migration 0009, Edge Function `bot`):** Der Browser sendet Befehle (`/umfrage`, `/mute` mit Alias `/stumm`, `/sticker`, `/hilfe`) nicht als Nachricht, sondern an die Funktion `bot` (`{ kanal_id, text }`, angemeldet). Sie prüft Rolle (`bots.min_role`), Stummschaltung, Schreibrecht im Kanal und ein Tempolimit (10 Bot-Nachrichten je Person und Minute, erkannt an `payload.by`) und legt die Bot-Nachricht mit der Service-Rolle an (`author_id` leer, `bot_slug` gesetzt; Art `bot` bzw. `poll`). `/hilfe` und `/sticker status` antworten nur der Person selbst. `/mute` darf nur Ränge unter dem eigenen stummschalten (höchstens 7 Tage), `/sticker` stellt `app_settings` ein. `/würfel` ist seit Migration 0010 abgeschaltet (`enabled = false`, Zeile bleibt). Abstimmen läuft über `vote()`, das Ergebnis (`tally`) pflegt ein Trigger und kommt live per Realtime.

**Sticker gehören der Person (Migration 0008):** Es gibt keine gemeinsame Sammlung. In der Auswahl erscheinen nur die eigenen Sticker (z. B. aus WhatsApp importiert). Schickt jemand einen Sticker, wird seine Zeile für alle lesbar, die die Nachricht lesen dürfen – sie sehen das Bild und können ihn per „Zu meinen Stickern“ als eigene Kopie übernehmen (die App kopiert die Datei in den eigenen Ordner, der Dateiname bleibt; danach ist es ein unabhängiger Sticker). Löscht jemand seinen Sticker, zeigen seine Nachrichten „nicht mehr verfügbar“; Kopien anderer bleiben.

**Einstellungen und Sticker-Pause (Migration 0008):** `app_settings` hält zwei Schalter für die ganze Klasse: `sticker_pause_s` (0–3600, Standard 60; höchstens ein Sticker pro Person in dieser Zeit, gelöschte Sticker-Nachrichten zählen mit) und `sticker_upload_members` (Standard an). Die Pause prüft der Einfüge-Trigger `messages_before_insert` nur für Personen, nicht für Bots (Service-Rolle). Die Tabelle ist im Echtzeit-Kanal, die App zeigt Änderungen sofort.

**Antworten in Ankündigungen:** In Ankündigungskanälen dürfen alle, die lesen dürfen und nicht stumm sind, Textnachrichten mit `reply_to` auf eine Hauptnachricht desselben Kanals senden (Policy `messages_insert`, Funktion `private.can_reply_in_announcement`, Migration 0007). Neue Hauptnachrichten bleiben den Admins vorbehalten.

* **Auskunft:** `export_my_data()`
* **Löschen:** Edge Function `delete-account` (entfernt Dateien, dann das Konto → Cascade)
* Gelöschte Nachrichten verlieren sofort Text, Anhang und Pfad.

## Bekannte Grenzen

* **Lesebestätigung gegenseitig:** „Wer selbst nicht teilt, sieht auch bei anderen nichts“ ist eine Regel der
  **Oberfläche** (`app/js/lesen.js`, `hakenStand`), nicht der Datenbank: `channel_reads` zeigt fremde Zeiger,
  sobald die *andere* Person teilt. Das ist Fairness, kein Sicherheitsproblem – niemand sieht mehr, als die Person
  freigegeben hat. Ankündigungen (`message_reads`) sind vom Schalter ausgenommen.

* **Realtime-DELETE** enthält nur den Primärschlüssel und wird nicht per RLS gefiltert
  (bei Reaktionen: Nachricht-ID, Person, Emoji). Inhalte sind nicht betroffen.
* **Kanal löschen** entfernt die Nachrichten, nicht die Dateien im Storage – die räumt später die
  Edge Function für das Kanal-Löschen auf (Schritt „Kanäle“).
* **Sprachnachrichten:** Der Browser lädt die Aufnahme zuerst in `chat-files` hoch (`<uid>/<kanal>/<uuid>.<endung>`)
  und legt danach die Nachricht an; scheitert das, löscht er die Datei wieder. Beim Löschen liefert
  `delete_message()` den Pfad, den der Browser mit der Storage-API entfernt (Fehler dort lassen eine Waise im
  Speicher zurück, aber nie eine sichtbare Nachricht). Abgespielt wird über signierte Links (1 h).
* Dateien lassen sich über SQL nicht sauber löschen (nur über die Storage-API); darum entfernt der
  Browser bzw. die Edge Function sie nach `delete_message()`.


**Kanalnamen (Migration 0022):** Groß- und Kleinbuchstaben, Ziffern, `ä ö ü Ä Ö Ü ß`, `_` und `-` (1–30 Zeichen, keine Leerzeichen); eindeutig ohne Rücksicht auf Groß/Klein (`unique index … (lower(name))`).

**Termine (`/event`, Migration 0011, Brücke zu WerMachtWas):** Anlegen dürfen nur Moderation und Admins (`bots.min_role = 'moderator'`, Migration 0021); Mitglieder können bei einem Termin weiter mitmachen (Funktion `event`, hängt nicht am Rang). Die Mitmach-Liste lebt im WerMachtWas-Projekt (Server `klasse8t`); die Karte im Chat ist eine Umfrage-Nachricht (`kind = 'poll'`) mit `payload.event = true`, `payload.question` (Titel), `payload.datum` (Text), `payload.options` (Aufgaben), `payload.max` (Höchstzahlen) und `payload.wmw = { list_id, items[], url }` (Kennungen in WerMachtWas). `/event Titel | 12.3. | Kuchen (3) | Getränke` (Alias `/termin`) läuft in der Funktion `bot`: sie legt über `bridge_event_create` die Liste mit Unterlisten an und postet die Karte. Die Funktion `event` liefert den Stand (`bridge_event_state`, Namen und ✓) und trägt ein bzw. aus (`bridge_event_set`) – mit der Schulplaner-Kennung der Person (`profiles.sp_id` → `sp:<ID>`), dadurch erscheint sie in WerMachtWas verifiziert. Der Browser fragt den Stand beim Laden und alle 20 Sekunden ab, Eintragungen von der WerMachtWas-Seite erscheinen also nach kurzer Zeit. Zugang: Edge-Function-Secret `WMW_SECRET` (gemeinsames Geheimnis; in WerMachtWas liegt nur der SHA-256-Prüfwert, `docs/wermachtwas/update-21-klassentalk-bruecke.sql`), optional `WMW_URL`, `WMW_KEY`, `WMW_SERVER`, `WMW_SEITE` (Standard: WerMachtWas-Projekt, Server klasse8t). Fehlt etwas, antwortet der Chat „WerMachtWas ist noch nicht verbunden“. **Eintragliste:** `/event Titel | 12.3.` ohne Aufgaben legt über `bridge_list_create` eine normale Liste (Art `normal`) an; die Karte hat `payload.liste = true` (ohne `options`). Die Funktion `event` kennt dafür `add` (`bridge_list_add`, höchstens 5 Einträge pro Person, 100 Zeichen) und `remove` (`bridge_list_remove`, nur eigene) und liefert den Stand mit `bridge_list_state` (`eintraege: [{ id, what, name, verified, ich }]`). WerMachtWas-Seite: `docs/wermachtwas/update-22-klassentalk-eintragliste.sql`.

**@-Erwähnungen:** Reine Oberfläche, ohne Datenbankänderung. Der Text enthält `@Anzeigename`; der Browser erkennt bekannte Namen (längster zuerst, Namen mit Leerzeichen gehen auch), hebt sie hervor und markiert Nachrichten, die mich erwähnen. Die Vorschlagsliste (`erwaehnungVorschlaege` in `chat.js`, Anzeige in `ui-bots.js`) erscheint beim Tippen von „@“ an der Schreibmarke. Push-Benachrichtigung bei Erwähnung kommt mit 8c.

**Bio und Badges (Migration 0012):** `profiles.bio` (Markdown, höchstens 600 Zeichen (Migration 0013, vorher 300); gespeichert wird nur Text, gerendert wird im Browser ohne HTML). `badges` (feste Liste: Schlüssel, Name, Beschreibung, Symbol aus `app/js/icons.js`, Farbwort) und `profile_badges` (Person ↔ Badge); lesen dürfen alle Mitglieder, vergeben und entziehen nur Admins über `give_badge(target, badge)` / `take_badge(target, badge)` (kein direktes Schreiben).


## Angepinnte Nachrichten (Migration 0015)
Tabelle `pins (message_id, channel_id, pinned_by, pinned_at)`: lesen darf, wer den Kanal lesen darf; schreiben nur über `set_pin(msg, pin)` (Moderation/Admins, höchstens 10 je Kanal). Die Nachricht selbst bleibt unverändert. Realtime ist eingeschaltet.

## Link-Vorschau (Edge Function `linkvorschau`)
`{ url }` → `{ vorschau: { titel, beschreibung, seite } | null }`. Der Server ruft die Seite ab (nicht das Gerät der Mitglieder). Schutz: nur http/https auf Standardports, nur öffentliche Adressen (DNS-Prüfung vor jedem Abruf und jeder Weiterleitung, `_shared/vorschau.ts`), höchstens 3 Weiterleitungen, 5 s, 256 KB, nur HTML, 30 Abfragen je Person und Minute. Bilder werden bewusst nicht geladen (Datenschutz, CSP). Der Browser merkt sich das Ergebnis je Adresse und fragt nur einmal. Fehlt die DNS-Auflösung in der Laufzeit, gibt es einfach keine Vorschau (fällt sicher aus).

## „Schreibt gerade …“ und Sammel-Erwähnungen
* **Schreibt gerade:** flüchtiges Realtime-Broadcast (`klassentalk-tippen`, Ereignis `tippt`, Inhalt nur `{ k: Kanal-ID, u: Personen-ID }`), nichts wird gespeichert. Gesendet höchstens alle 2,5 s und nicht bei Befehlen; Empfänger nehmen nur bekannte Personen/Kanäle an und blenden nach 5 s oder bei einer Nachricht der Person aus. Der Kanal ist ein öffentlicher Broadcast (ohne Namen im Inhalt); wer den Publishable Key hat, könnte „Person X tippt“ mitlesen oder vortäuschen – ohne Folgen für Nachrichten.
* **@alle / @Moderation / @Admins:** reine Anzeige-Logik im Browser (`chat.erwaehntMich`). @alle zählt nur, wenn die Autorin Moderation/Admin ist (Rolle aus `profiles`, nicht fälschbar); @Moderation = Moderation + Admins; @Admins = Admins. Heißt jemand so, gilt die Person. Mitglieder bekommen @alle nicht vorgeschlagen. Echte Benachrichtigungen folgen mit Push (9d).

## Aura (Migration 0016)
Tabelle `aura_gifts (giver_id, receiver_id, message_id, created_at)`, nur über `give_aura(msg)` schreibbar. Sehen dürfen nur Geberin/Geber und Empfängerin/Empfänger; die Summen je Person liefert `aura_totals()` (keine Rangliste in der App). Regeln: nicht an sich selbst oder Bots, einmal je Nachricht, höchstens 5 je 24 h, höchstens 2 je Person und 24 h. Badges `aura_10` („Hilfsbereit“) und `aura_50` („Aura-Meister“) werden in `give_aura` automatisch vergeben. Bei gelöschten Konten oder Nachrichten verschwinden die Geschenke (on delete cascade), die Summe sinkt dann entsprechend.

## Aura automatisch (Migration 0017)
`aura_gifts.thanks_id` verweist auf die Dankes-Nachricht. Der Trigger `messages_aura_after_insert` (`private.aura_aus_text()`) erkennt „danke“, „thx“, „thanks“, „merci“ … in Textnachrichten bis 120 Zeichen: als Antwort auf eine Nachricht geht die Aura an deren Autor, sonst an die per `@Name` erwähnte Person. Dieselben Grenzen wie bei `give_aura` (nicht selbst/Bots, einmal je Quelle, höchstens 5 je 24 h, höchstens 2 je Person und 24 h) – bei Verstoß passiert still nichts, das Senden schlägt nie fehl. `give_aura` („Danke sagen“ im Aktionsblatt) bleibt daneben bestehen.

## Aura ohne Antwort (Migration 0019)
Ein „Danke“ ohne Antwort und ohne @Name geht an die Person der Nachricht direkt davor im selben Kanal (höchstens 3 Minuten alt, nicht die eigene). Sonst passiert nichts.

## Badge-Farben (Migrationen 0018/0019)
`badges.color` kennt zusätzlich `magenta` und `tuerkis`. Nur die Aura-Badges nutzen sie (`aura_10` türkis, `aura_50` magenta), die anderen vier behalten ihre Farben.


**Sprachkanäle (Migration 0020, Schritt 10):** `channels.kind` ist `text` (Standard) oder `voice`; die Art lässt sich nach dem Anlegen nicht ändern, ein Sprachkanal kann keine Ankündigung sein und nimmt keine Nachrichten an (Trigger, auch für Bots). Bei Sprachkanälen heißt „Schreiben darf ab“ **Sprechen/Beitreten ab**. Audio läuft per WebRTC direkt zwischen den Geräten (Mesh, bis 8 Personen, Grenze in der App); nichts wird aufgenommen oder gespeichert. Das Verbinden läuft über einen **privaten Realtime-Kanal** `voice:<kanal-id>` (Presence = wer ist im Raum, Broadcast `sig` = Angebot/Antwort/ICE). Die Regeln stehen auf `realtime.messages` (`voice_lesen`: Kanal lesen dürfen; `voice_senden`: Sprechrolle, nicht stummgeschaltet (Schritt 4), nicht aus dem Raum entfernt; nur `broadcast` und `presence`). **Moderation:** `voice_moderieren(kanal, ziel, 'stumm'|'raus', minuten)` (0 = aufheben, höchstens 60; nur niedrigere Rollen, nie sich selbst) schreibt eine kurze Sperre in `voice_sperren` (für alle lesbar, kommt per Realtime). „Raus“ verhindert das erneute Beitreten in der Datenbank; „stumm“ setzen die Browser durch (eigenes Mikrofon aus, die anderen schalten die Leitung stumm). Hinweis: Realtime prüft die Regeln beim Beitritt zum Kanal – wer schon drin ist, bleibt bis zum Verlassen/Neuverbinden verbunden; die App entfernt die Person sofort. Die anderen im Raum sehen die IP-Adresse (WebRTC); der STUN-Server steht in `app/js/config.js` (`iceServers`), ein TURN-Server ist noch nicht eingerichtet.

**Bildschirm teilen und Geister (Sprachkanäle):** Wer teilt, steht im Presence-Eintrag (`s`); das Video läuft als zusätzliche Spur über dieselbe WebRTC-Verbindung (Perfect Negotiation: die Seite mit der kleineren Personen-ID bietet zuerst an, danach darf jede Seite neu verhandeln). Es teilt höchstens eine Person gleichzeitig (Regel im Browser). Funktioniert nur, wo `getDisplayMedia` existiert (Desktop-Browser, nicht Handy); in einer späteren Electron-Desktop-App braucht es `session.setDisplayMediaRequestHandler`. Gegen „Geister“ (Einträge abgestürzter Seiten) sendet jeder Browser regelmäßig ein Lebenszeichen (`track()`); Einträge ohne Änderung länger als 90 s blenden die anderen aus.

**Namensschilder (Migration 0026):** `profiles.namensschild` (`usa`, `stadt`, `schild` oder null), selbst änderbar (`grant update (namensschild)`). Der Trigger `profiles_namensschild_pruefen` (`private.namensschild_pruefen()`) prüft `private.aura_summe()` gegen `private.namensschild_schwelle()` (usa 10, stadt 25, schild 50); ablegen geht immer. Grafiken sind reine CSS-Animationen (`app/js/namensschild.js`), bei `prefers-reduced-motion` stillstehend. Hängt von 0024 ab.

**Tags (Migration 0027):** `profiles.tag` (2–4 Zeichen `A–Z 0–9 ÄÖÜ`, Check `profiles_tag_form`), `tag_symbol` (feste Liste: stern, herz, funke, schild, spiel, kopfhoerer, wuerfel, glocke) und `tag_farbe` (rot, orange, gelb, gruen, tuerkis, blau, violett, pink); selbst änderbar (`grant update (tag, tag_symbol, tag_farbe)`). `tag_entfernen(ziel)` (nur Moderation/Admins, `private.is_staff()`) setzt einen unpassenden Tag auf null. Anzeige als Pille neben dem Namen (Chat, Mitgliederliste, eigene Leiste, Profil; `app/js/tag.js`).

**Reaktionen:** Tabelle `message_reactions` (seit 0001, PK `message_id, user_id, emoji`, RLS: lesen wer den Kanal lesen darf, eigene setzen/entfernen, Realtime). Die App erlaubt eine Reaktion je Person und Nachricht (ein neues Emoji ersetzt das alte); die Datenbank ließe mehrere zu.

### Migration 0028 – eigene Namensschilder
* `profiles.namensschild` erlaubt zusätzlich `eigen`; neue Spalte `profiles.namensschild_bild` (Pfad `<uid>/<uuid>.<png|jpg|webp|gif>`, nur eigener Ordner).
* Bucket `namensschilder` (öffentlich lesbar, 1 MB, PNG/JPEG/WebP/GIF). Hochladen nur im eigenen Ordner und ab 30 Aura (`private.darf_eigenes_schild()`); löschen: eigener Ordner oder Admin/Moderator.

### Migration 0029 – Namensschild als WebM
* `namensschild_bild` darf auch auf `.webm` enden; Bucket `namensschilder`: zusätzlich `video/webm`, Grenze 3 MB.

### Migration 0030 – Shop
* `shop_artikel` (Namensschilder im Shop: Name, Beschreibung, Preis in Aura, Datei `shop/<uuid>.<ext>` im Bucket `namensschilder`). Lesen: Mitglieder; anlegen/ändern/löschen: Admins.
* `shop_kaeufe` (wer hat was gekauft). Schreiben nur über `shop_kaufen(artikel)`: prüft Aura, zieht den Preis über `aura_korrektur` ab.
* `profiles.namensschild_artikel`: getragenes Shop-Schild, nur wenn gekauft (Trigger). Admins laden Shop-Dateien in den Ordner `shop/`.
* Die eingebauten Schilder (usa/stadt/schild) zeigt die App nicht mehr an.

### Migration 0031 – Shop-Kategorien
* `shop_artikel.kategorie` (Text, 1–30 Zeichen, Standard „Allgemein“). Der Shop ist eine eigene Seite mit Kategorien.

### Migration 0032 – Shop-Banner und Reihenfolge
* `shop_kategorien` (name, untertitel, banner_pfad, position): Banner und Reihenfolge je Kategorie, schreiben nur Admins.
* `shop_artikel.position`: Reihenfolge innerhalb der Kategorie. Mitglieder können zusätzlich nach Preis oder Datum sortieren (nur im Gerät).

### Migration 0033 – Aura-Belohnungen
* `aura_belohnungen` (profile_id, art taeglich/serie/umfrage/event/admin, bezug, menge, grund, von); (profile_id, art, bezug) eindeutig.
* `aura_taeglich()` (seit 0045 gestaffelt nach Serie, siehe dort), `vote()` gibt +1 für die erste Stimme je Umfrage, Edge Function `event` +3 fürs Eintragen, `aura_schenken(ziel, menge, grund)` für Admins.
* `aura_summe` = Geschenke + Belohnungen + Korrektur; `aura_setzen` rechnet die Belohnungen mit ein.

### Migration 0034 – Shop-Schilder ausblenden
* `shop_artikel.sichtbar_bis` (timestamptz, NULL = unbegrenzt). Von Hand ausblenden: `aktiv = false`. Beides ändern nur Admins (bestehende Update-Regel).
* `shop_kaufen()` verkauft nur Schilder mit `aktiv` und (`sichtbar_bis` leer oder in der Zukunft). Die Zeile bleibt für alle Mitglieder lesbar,
  weil getragene Schilder anderer Personen daraus angezeigt werden; die Oberfläche blendet für Nicht-Admins aus. Gekaufte Schilder bleiben im Besitz und tragbar.

### Migration 0035 – @shop und Einführung
* `profiles.shop_ping` (boolean, Standard false): wer `@shop` eingeschaltet hat. `profiles.einfuehrung` (smallint 0–100, Standard 0): zuletzt gesehene Version der Einführung.
  Beide stellt jede Person nur bei sich selbst ein (`grant update`, wie `share_read_receipts`).
* `@shop` ist eine Gruppen-Erwähnung wie `@alle` (`GRUPPEN` in `chat.js`): nur Admins dürfen sie nutzen, gemeint sind alle mit `shop_ping`. Ausgewertet wird sie in der App (`erwaehntMich`), es gibt keine Push-Nachricht.
* Chat-Nachrichten (außer Bot und lokale Antworten) werden als Markdown dargestellt (`markdown.js`: `#`–`###`, fett, kursiv, Listen, Zitate, Code, Links); @Erwähnungen bleiben hervorgehoben.

### Migration 0037 – Push-Benachrichtigungen (9d)
* **`push_abos`** (`user_id`, `endpoint` unique, `p256dh`, `auth`, `geraet`, `created_at`): ein Eintrag je Gerät/Browser. Lesen und Löschen nur die eigenen Zeilen (RLS), **Anlegen nur über `push_abonnieren(endpoint, p256dh, auth, geraet)`**
  (`security definer`): derselbe Endpunkt wechselt bei einem Kontowechsel zur neuen Person (`on conflict (endpoint) do update set user_id = ich`), höchstens 10 Geräte je Person (die ältesten fallen weg), nur `https://`-Endpunkte.
  `geraet` ist eine grobe Anzeige-Bezeichnung („iPhone · Safari“, höchstens 60 Zeichen), keine Kennung. Die App meldet das Gerät beim Abmelden ab; Abos, auf die der Push-Dienst mit 404/410 antwortet, löscht die Edge Function.
* **`profiles.push_erwaehnungen`**, **`profiles.push_ankuendigungen`** (Standard `true`): Schalter für Erwähnungen und Ankündigungen; jede Person stellt nur sich selbst ein (`grant update`). Shop-News steuert weiter `profiles.shop_ping` (0035).
* **`push_kanaele`** (`user_id`, `channel_id`): „alle Nachrichten“ dieses Kanals als Mitteilung. Keine Zeile = nur Erwähnungen/Ankündigungen. Einfügen nur für Kanäle, die ich lesen darf; Lesen/Löschen nur eigene.
* **`push_konfig`** (Einzelzeile, **nur `service_role`**, für `anon`/`authenticated` gesperrt): `vapid_public`, `vapid_private` (JWK als Text), `geheimnis`, `funktion_url`. Die Migration legt die Zeile mit einem zufälligen `geheimnis` an;
  die VAPID-Schlüssel erzeugt die Edge Function beim allerersten Aufruf von `schluessel` (nur der erste Aufruf gewinnt). Niemand muss etwas eintragen; Geheimnis und privater Schlüssel stehen nie im Chat oder im Repo.
* **Trigger** `messages_push_after_insert` (nach dem Einfügen, nur wenn `deleted_at is null`) → `private.push_ausloesen()` ruft per **pg_net** (`net.http_post`, asynchron) die Edge Function `push` mit `{ aktion: 'nachricht', id }` und dem Kopf `x-push-geheimnis` auf.
  Er läuft nur, wenn VAPID-Schlüssel und mindestens ein Gerät da sind, und fängt **jeden** Fehler ab (fehlendes pg_net, Netz, Konfiguration): das Senden einer Nachricht wird nie blockiert. Die Migration versucht `create extension pg_net` in einem Block mit Fehlerabfang.
* **Edge Function `push`** (`verify_jwt = false`, eigene Prüfung): `schluessel` (Nutzer-JWT → öffentlicher Schlüssel), `test` (Nutzer-JWT → Test-Mitteilung an die eigenen Geräte, höchstens 5 je Minute), `nachricht` (Kopf `x-push-geheimnis` → Empfänger bestimmen und senden).
  Empfänger berechnet die reine Funktion `_shared/push-ziele.ts` (gleiche Regeln wie `erwaehntMich` in `chat.js`): nicht der Autor, nicht stummgeschaltet, Rang ≥ `min_read_role`, mindestens ein Gerät; Grund (stärkster gewinnt, eine Mitteilung je Person):
  Erwähnung (@Name, @alle ab Moderation, @moderation, @admins) > Shop-News (@shop, Autor Admin, Empfänger mit `shop_ping`) > Ankündigung (`is_announcement`, nicht bei Antworten im Faden) > Kanal-Abo.
  Verschlüsselt und gesendet wird mit `_shared/webpush.ts` (VAPID + aes128gcm, nur WebCrypto). **In der Mitteilung steht nie der Nachrichtentext**: „Erwähnung in #kanal / Lena hat dich erwähnt“, „Neue Ankündigung / #kanal“, „Shop-News / #kanal“, „#kanal / Neue Nachricht“.
* Die älteren, nie benutzten Tabellen `push_subscriptions` und `channel_prefs` (Migration 0001) bleiben unberührt; `export_my_data()` kennt die neuen Tabellen noch nicht.


### Migration 0038 – Tags kosten Aura (nur der Admin-Tag ADMN ist gratis)
* **`profiles.tag_frei`** (boolean, Standard false): Tags sind freigeschaltet. Nicht per `grant update` änderbar; die Migration setzt es für alle, die schon einen Tag haben. Freischalten nur über **`tag_freischalten()`** (`security definer`): zieht `private.tag_preis()` (20 Aura) über `aura_korrektur` ab (Advisory-Lock je Person, einmalig; ein zweiter Aufruf scheitert mit „schon freigeschaltet“). **Gilt für alle, auch Admins.**
* Trigger `profiles_tag_pruefen` (`private.tag_pruefen()`, vor Änderung von `tag`, `tag_symbol`, `tag_farbe`): ohne `tag_frei` darf man weder Kürzel noch Symbol oder Farbe ändern; **ablegen** (`tag = null`) und `tag_entfernen()` (Moderation) bleiben frei. **Ausnahme „ADMN“:** nur Admins, gratis und ohne Freischalten; der Trigger setzt Symbol und Farbe **fest auf `schild`/`rot`**. **„MOD“** nur für Moderation und Admins (sie zahlen wie alle).
* Shop-Käufe, Namensschild-Schwellen und das eigene Schild kosten **für Admins genauso** wie für alle.
* App: „Mein Konto → Tag“ zeigt bei gesperrten Tags „Einmalig 20 Aura“ mit Freischalt-Knopf (`tag.js`, `chat.tagFreischalten()`); Admins haben zusätzlich den Kasten „Admin-Tag“ mit dem Knopf „Admin-Tag nehmen“ (`chat.ADMIN_TAG`). Fehlt die Spalte (Migration noch nicht live), bleibt alles frei wie vorher.

### Migration 0039 – Avatar-Deko
* **`shop_artikel.art`** (`schild` | `deko`, Standard `schild`): Dekos sind Shop-Artikel wie die Namensschilder (Kaufen, Preis, Ausblenden, Reihenfolge, Kategorie funktionieren gleich). `pfad` einer Deko: Datei in `shop/` im Bucket `namensschilder` (PNG/WebP/GIF/WebM, **kein JPEG**: keine Transparenz) **oder** eingebauter Schlüssel `deko:<name>` (reines CSS, `.deko--<name>` in `style.css`). Fünf eingebaute liegen nach der Migration im Shop (Kategorie „Avatar-Deko“): gold, regenbogen, neon, flammen, eis.
* **`profiles.avatar_deko_artikel`** (→ `shop_artikel`, `on delete set null`), selbst änderbar; Trigger `profiles_shop_deko_pruefen` erlaubt nur gekaufte Artikel mit `art = deko`. `profiles_shop_schild_pruefen` erlaubt als Namensschild nur noch `art = schild`.
* App: `deko.js` (Knoten, `dekoPfadVon`), `avatar.js` setzt die Deko in `avatarKnoten()`/`avatareAbgleichen()` hinter das Profilbild (nicht bei `avatar--klein`), `ui-deko.js` (Vorschau), Shop (Art-Auswahl beim Anlegen, Deko-Vorschau, Reiter „Meine Artikel“), „Mein Konto → Avatar-Deko“ (`dekoAbschnitt()` in `ui-profil.js`).

### Migration 0040 – Admin-Reset zum Testen
* **`admin_shop_zuruecksetzen()`** (nur Admins, nur das eigene Konto): löscht meine `shop_kaeufe`, legt getragenes Schild und Deko ab und schreibt die Summe der gezahlten Preise als `+delta` in `aura_korrektur` zurück. Gibt die neue Aura zurück.
* **`admin_tag_zuruecksetzen()`**: Tag, Symbol und Farbe leeren, `tag_frei` wieder auf false; war `tag_frei` true, kommen `private.tag_preis()` (20) Aura zurück (auch wenn die Freischaltung nur aus dem Bestand von 0038 stammte). Das reine ADMN gibt nichts zurück.
* App: „Mein Konto → Nur für Admins: Zurücksetzen“ (`adminResetAbschnitt()` in `ui-profil.js`, Rückfrage vor jedem Reset).

### Migration 0041 – Shop-Varianten
* `shop_artikel.gruppe` (≤ 40 Zeichen), `variante` (≤ 20), `variante_farbe` (`#rrggbb`), alle optional. Artikel mit gleicher Gruppe und gleicher Art zeigt die App als **eine** Karte mit Farbpunkten; jede Variante bleibt ein eigener Artikel (eigener Preis, eigener Kauf). Admins pflegen die Felder über „Bearbeiten“ / „Neuer Artikel“.

### Migration 0042 – Shop-Bundles
* `shop_buendel` (Name, Beschreibung, Preis, `aktiv`, `sichtbar_bis`, `position`) und `shop_buendel_artikel` (Zuordnung, löschen kaskadiert). Lesen: Mitglieder, Schreiben: Admins.
* **`shop_buendel_kaufen(buendel)`**: Preis = Bundle-Preis, anteilig gekürzt, wenn man Teile schon besitzt (`round(preis * Summe_fehlend / Summe_alle)`). Die fehlenden Artikel landen einzeln in `shop_kaeufe`, der gezahlte Betrag ist anteilig verteilt (Summe stimmt genau), daher gibt der Admin-Reset (0040) alles korrekt zurück. Fehler, wenn schon alles gekauft ist.

### Migration 0043 – Kategorie für Bundles
* `shop_buendel.kategorie` (Standard „Allgemein“, 1–30 Zeichen) wie bei `shop_artikel`. Der Shop zeigt ein Bundle in der Reihe seiner Kategorie, **vor** den Artikeln; es gibt keinen eigenen Bundles-Reiter. Eine Kategorie, in der nur Bundles liegen, erscheint ebenfalls. Fehlt die Migration, speichert die App das Bundle ohne Kategorie (liegt dann in „Allgemein“).
* App (kein Datenbank-Teil): Admins haben im Shop einen Augen-Knopf „Als Mitglied ansehen“. Er blendet alle Admin-Knöpfe sowie ausgeblendete Artikel und Bundles aus; nur Anzeige. Seit „Ansehen als“ (siehe unten) schaltet er die Ansicht der **ganzen App** um.

### Migration 0044 – Bundles mit Varianten
* `shop_buendel.varianten_alle` (Standard false). Liegen mindestens zwei Varianten derselben Gruppe und Art (0041) im Bundle, wählt der Käufer bei `false` **genau eine** davon aus; bei `true` bekommt er alle. Der Bundle-Preis ist in beiden Fällen derselbe.
* **`shop_buendel_kaufen(buendel, wahl uuid[] default null)`** ersetzt die Fassung mit nur einem Parameter. `wahl` = die gewählten Varianten-IDs. Fehler bei fehlender, doppelter oder fremder Auswahl. Preis und anteiliger Nachlass bei Teilbesitz (0042) gelten für die Artikel, die der Käufer tatsächlich bekommt. Ohne Varianten im Bundle verhält sich der Kauf wie vorher.
* App: Ohne die Spalte (vor 0044) behandelt die App Bundles als „alle bekommen“, wie die alte Funktion.

### Migration 0045 – Tägliche Aura nach Serie gestaffelt
* `aura_taeglich()` zählt die Tage am Stück bis gestern (Tag nach deutscher Zeit, höchstens 400) und zahlt nach dem heutigen Serientag: Woche 1 (Tag 1–6) **1**, Woche 2 (Tag 8–13) **2**, Woche 3 (Tag 15–20) **3**, ab Woche 4 (Tag 22+) **4** Aura am Tag. Jeder **7. Tag der Serie** (7, 14, 21, 28 …) zahlt zusammen **7** Aura (1 als `taeglich`, 6 als `serie`). Eine Lücke von einem Tag setzt die Serie auf 1 zurück. Frühere Auszahlungen bleiben unverändert (vorher: ab dem 7. Tag jeden Tag +5).
* Beispiel nur mit täglichem Öffnen: Summe nach Tag 7 = 13, Tag 14 = 32, Tag 21 = 57, Tag 28 = 88 (danach 4 pro Tag, jeder 7. Tag 7).

**Edge Function `push`, Aktion `schulplaner`** (ohne neue Migration): schlägt `profiles.sp_id` der aufrufenden Person nach und schickt dem Schulplaner eine unterschriebene Anfrage (`erinnerungsAusweis` in `_shared/ausweis.ts`: `typ` erinnerung, 60 s, Einmal-Kennung, HMAC mit `SCHULPLANER_KEY`) an `POST <Schulplaner>/api/partner/klassentalk/erinnerung`. Der Schulplaner schickt die Mitteilung selbst (Tipp öffnet die Schulplaner-App) und antwortet mit `{ geraete, geschickt }`; KlassenTalk+ sendet dabei nichts. Gleiches Tempolimit (5 pro Minute) wie `test`. `ausweisPruefen` lehnt Ausweise mit `typ` ab. Client: `ui-schulplaner.js` (Knopf unter der Kanalliste, Schalter in der Einführung).

### App ohne Migration – „Ansehen als“ und Bundle-Reihenfolge
* **Ansehen als (Auge)**: Admins sehen die App wie **Moderation** oder **Mitglied**, Moderation wie ein **Mitglied**. Nur Anzeige und nur auf diesem Gerät (nichts wird gespeichert, bis zum Neuladen); die Datenbank prüft weiter mit der **echten** Rolle (RLS). In `chat.js`: `ansichtAls`, `eigeneRolle()` (echte oder gewählte niedrigere Rolle), `setzeAnsichtAls(rolle)`; die Helfer `darfSchreiben`, `darfLoeschen`, `istModeration`, `istAdmin`, `darfStummschalten`, `darfAnpinnen`, Bot-/@-Vorschläge und `erwaehntMich` nehmen `eigeneRolle()`. `echtModeration()`/`echtAdmin()` entscheiden, ob das Auge erscheint. Die Kanalliste wird nach `min_read_role` gefiltert (`state.kanaeleAlle` = alles, was die Datenbank liefert, `state.kanaele` = was die gewählte Ansicht lesen darf). Ist ein offener Kanal in der gewählten Ansicht nicht lesbar, kommt der Hinweis „Dieser Kanal ist nicht mehr verfügbar.“ und die App geht zur Liste.
* **Oberfläche**: Auge-Knopf oben in der Kanalliste (Admin: Menü Mitglied / Moderation / Admin; Moderation: schaltet direkt), Hinweisleiste mit „Zurück“, pro Kanal „schreiben“ bzw. Schloss „nur lesen“, gesperrtes Eingabefeld („Hier schreiben nur Admins.“), Verwaltungsknopf weg. Das Auge im Shop schaltet dieselbe globale Ansicht um. Test: `tests/e2e/ansehen-als.mjs`.
* **Bundles verschieben**: Admins verschieben ein Bundle in den Details mit „Nach vorne“ / „Nach hinten“ innerhalb seiner Kategorie (`shopBuendelVerschieben` schreibt `shop_buendel.position`, 0, 1, 2 …). Die Reihenfolge bestimmt auch „Empfohlen“; Bundles stehen vor den Artikeln. Test: `tests/e2e/shop-buendel.mjs` (Abschnitt 5).

### Migration 0046 – /clear (Kanal leeren)
* **`kanal_leeren(kanal uuid, anzahl int default null)`** (nur Moderation und Admins, Kanal muss lesbar sein): löscht die letzten `anzahl` noch nicht gelöschten Nachrichten des Kanals, ohne Zahl alle. Gelöscht wird **weich** wie bei `delete_message` (Inhalt, Anhänge und Umfrage-Daten weg, `deleted_at`/`deleted_by` gesetzt, Platzhalter bleibt), damit die Aura aus „Danke“ erhalten bleibt (`aura_gifts` hängt per `on delete cascade` an der Nachrichten-Zeile). Rechte wie `delete_message`: Admins löschen alles; Moderation nur eigene, Bot- und Mitglieder-Nachrichten, **nicht** die von Admins oder anderer Moderation (sie zählen bei „letzte N“ mit, werden aber übersprungen). Angepinnte gelöschte Nachrichten werden gelöst. Antwort: `{ geloescht, uebersprungen, dateien, ids }`; die Dateien entfernt die App über die Storage-API.
* Eintrag in `bots` (`clear`, Alias `leeren`, `min_role` moderator): damit erscheint der Befehl bei „/“ und in `/hilfe`. **Ausgeführt wird er in der App** (mit Rückfrage), nicht in der Edge Function `bot`; diese muss dafür nicht neu deployt werden.

### Migration 0048 – Profilrahmen und Profildeko
* **`shop_artikel.art`** kennt zusätzlich `rahmen` (Profilrahmen um die ganze Profilkarte) und `effekt` (Profildeko: Animation über der Karte, läuft **bei jedem Öffnen des Profils genau einmal** und verschwindet). Kaufen, Preis, Varianten, Bundles, Ausblenden funktionieren wie bisher. `pfad`: eingebauter Schlüssel (`rahmen:katze|sterne|ranken`, `effekt:schnee|konfetti|funken`) oder die erste Datei in `shop/`.
* **`shop_artikel.teile`** (jsonb, 1–12 Ebenen, geprüft von `private.shop_teile_ok`): nur bei hochgeladenen Rahmen/Profildekos. Rahmen: `{ pfad, ebene: vorn|hinten, anker: oben|unten|mitte, innen, seite, oben, unten }` (Karte = `innen` Einheiten breit, der Rest = Überstand). Profildeko: `{ pfad, rolle: effekt|bild|ruhig, start, dauer (ms), links, hoch, breite }` (Vorlage 450 breit; `bild` = Vorschau, `ruhig` = bei „Bewegung reduzieren“).
* **`profiles.profil_rahmen_artikel`**, **`profiles.profil_effekt_artikel`** (`on delete set null`), selbst änderbar; Trigger `profiles_shop_profil_pruefen` erlaubt nur Gekauftes der passenden Art. `admin_shop_zuruecksetzen()` legt beides mit ab.
* App: `profildeko.js` (Anzeige), `profildeko-paket.js` (ZIP mit `layout.json` im Aufbau von Discord lesen; Endlos-Teile fallen weg, wenn es einen einmaligen gibt), `ui-profil-ansicht.js` (Hülle um das Profilblatt), `profilVorschau()` in `ui-deko.js`, `chat.SHOP_ARTEN` (Spalte und Wörter je Art). Eingebaute Rahmen: eigene SVGs in `app/img/rahmen/`. Test: `tests/e2e/profilrahmen.mjs`.
* Live seit 22.12.2026. App-Fassungen vor `kf-v99` kennen die neuen Arten nicht und zeigen sie als Namensschilder an: App neu laden.

### Migration 0049 – größere Profildekos
* Bucket `namensschilder`: Grenze 10 MB je Datei (vorher 3 MB). Für Rahmen/Profildekos prüft die App 10 MB je Bild und 60 MB je ZIP; Schilder, Avatar-Dekos und Banner bleiben in der App bei 3 MB (der Server begrenzt sie nur noch auf 10 MB). Live seit 23.12.2026.
