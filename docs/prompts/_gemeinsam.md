# KlassenTalk+ – gemeinsamer Kontext für Arbeitssitzungen

Lies das zuerst, dann die Aufgabendatei (`schritt-5-…` oder `schritt-6-…`). Antworte Noah auf **Deutsch**,
arbeite in **kleinen Schritten**, und sag nach jedem Schritt kurz, was fertig ist und was Noah tun muss.

## Projekt
Klassenchat als PWA (Vanilla HTML/CSS/JS, **kein Build**, Hosting GitHub Pages) + Supabase (Projekt
`cxqdcbdijcksawqydyrh`, eu-central-1). Login über den Schulplaner (Edge Function `login`). Lizenz AGPL.
Schema und Rechte: `docs/schema.md`, `supabase/migrations/`. Noah und Emanuel sind Admins und testen live.

## Git / Repo (wichtig)
* GitHub-Repo heißt jetzt **`Scharfzahn/Klassentalkplus`** (Pages: `https://scharfzahn.github.io/Klassentalkplus/`).
  Der lokale `origin` zeigt evtl. noch auf den alten Namen `Klassenfunkplus` – das leitet GitHub um, pushen geht.
* Es gibt **kein `main`**. Standard-Branch ist `claude/practical-davinci-y48eqc`. Arbeite auf dem Branch, den deine
  Sitzung vorgibt (Basis = Stand dieses Branches), pushe nur dorthin. **Keine Pull Requests**, kein Force-Push.
* Commit-Nachrichten deutsch, mit den Zeilen aus deinen Systemhinweisen (Co-Authored-By / Claude-Session).
* **Parallelarbeit:** Teil 5 und 6 laufen eventuell gleichzeitig. Berühre die gemeinsamen Dateien (`app/js/ui-chat.js`,
  `app/js/chat.js`, `app/css/style.css`, `app/sw.js`, `tests/e2e/fake-supabase.mjs`) nur **minimal und am Ende
  der Dateien/Abschnitte**; neue Funktionen gehören in **neue Dateien** (z. B. `ui-status.js`, `ui-sprache.js`).
  Vor dem Push: `git fetch origin <Basisbranch>` und mergen, Konflikte lösen, **alle Tests neu laufen lassen**.
* Migrationsnummern sind reserviert: `0003` = Rollen-/Rechte-Umbau (macht eine andere Sitzung), `0004` = Teil 5,
  `0005` = Teil 6. Beide Teile brauchen vermutlich **kein** neues Schema – nur anlegen, wenn wirklich nötig.

## Umgebung
* Der Sandbox-Proxy erreicht `*.supabase.co` **nicht**. SQL, Migrationen, Edge Functions gehen nur über die
  **Supabase-MCP-Tools** (`execute_sql`, `apply_migration`, `deploy_edge_function`, `get_edge_function`).
  Migrationen zuerst lokal testen (`supabase/tests/run.sh`), erst dann einspielen. Nichts Destruktives ohne Rückfrage.
* Echte Tests im Browser gehen nur gegen das **nachgebaute Supabase** (`tests/e2e/fake-supabase.mjs`, REST + Realtime
  im Phoenix-v2-Format). Erweitere es für das, was du brauchst. Gemeinsamer Aufbau: `tests/e2e/umgebung.mjs`
  (`daten()`, `oeffnen()`, `foto()`, `beenden()`), Beispiele: `chat.mjs`, `admin.mjs`.
* Tests: `node tests/e2e/login.mjs`, `chat.mjs`, `admin.mjs` (Bildschirmfotos mit `KF_SHOTS=<Ordner>`),
  `supabase/tests/run.sh` (Postgres 16, 94 Prüfungen). **Alles muss grün sein**, bevor du pushst.
  Schau dir die Bildschirmfotos an (mobil 390 px, breit 1100 px, dunkel) und prüfe Design und Kontrast selbst.

## Regeln im Code
* Keine externen Ressourcen, strenge CSP (siehe `app/index.html`): kein Inline-Script, kein `style`-Attribut im HTML.
  Alles per DOM bauen mit `el()` aus `app/js/util.js` (Texte nie als HTML lesen). Stile über CSS-Klassen/CSSOM.
* Rechte entscheidet **immer die Datenbank (RLS)**. Die Oberfläche blendet nur aus. Nutze die Helfer in `chat.js`
  (`darfSchreiben`, `darfLoeschen`, `istModeration`, `istAdmin`, …) und **vergleiche nie selbst Rollen-Strings** –
  das Rollensystem wird bald auf frei einstellbare Rechte umgebaut.
* **Neue Ansichten/Dialoge/Listen bekommen Animationen** (Stil: `--ease`, `--ease-spring`, `aufsteigen`, `poppen`;
  `prefers-reduced-motion` ist zentral berücksichtigt). **Echte Aktionen** bekommen `haptik('tipp'|'erfolg'|'fehler')`. Auf iPhone/iPad tut `haptik()` nichts (Safari vibriert nicht, programmatische Schalter bleiben stumm): dort klickt nur ein echtes Antippen. `haptikFlaeche(knopf)` (util.js) legt einen unsichtbaren `<input switch>` über den Knopf, `js/haptik-flaechen.js` macht das automatisch für alle Knöpfe (außer Submit) sowie `a.kanal` und `a.zurueck`; bei Links löst der Schalter den Link per `click()` selbst aus. Weitere Links, die wie Knöpfe wirken, dort in `KNOEPFE` eintragen. **Lange Listen** (Mitglieder, Verwaltung, Trefferlisten) bekommen kein Feedback und auf iOS einen durchlässigen Schalter (`pointer-events: none` in `style.css`, Zeilenklassen in `OHNE_TIPP` in `haptik-flaechen.js`), sonst lässt sich dort nicht scrollen. Auf Android vibriert jeder Knopf kurz, auch ohne eigenes `haptik()` (globaler Klick-Hörer in `haptik-flaechen.js`).
* Barrierefrei: Rollen/Labels (`aria-*`), Fokus, Kontrast, Tastatur. Mobil zuerst, breit zweispaltig.
* Datenschutz: nichts Neues speichern ohne Not. Kein „zuletzt online“, keine IP, keine Geräte-Kennungen.
* Neue JS-Dateien in `app/sw.js` (`HUELLE`) eintragen und `VERSION` hochzählen (`kf-v3` → nächste freie Nummer).
* Nach Abschluss: `docs/schema.md`/README-Stand anpassen, wenn sich etwas ändert; committen; pushen.

## Noahs offene Handgriffe (nicht von dir erledigen)
Pages-Lauf starten (GitHub → Actions → Pages → Run workflow), `update.sh` auf dem Pi. Sag ihm nach jedem Push,
ob er den Pages-Lauf neu starten muss (ja, sobald sich `app/` ändert).

## Leistung (Shop und Schilder)
* Ereignisse der Datenschicht (`melden('leute')` kommt auch von Sprachkanälen) dürfen eine Ansicht nicht blind neu bauen: `ui-shop.js` vergleicht vor dem Neuaufbau eine Signatur der sichtbaren Daten und fasst Ereignisse pro Bild zusammen. Neue Shop-Daten, die auf Karten erscheinen, gehören in `signatur()`.
* Schild-/Deko-Videos (`schildVideo` in `namensschild.js`) laufen nur, solange sie im Bild oder knapp davor sind (IntersectionObserver, `preload=metadata`, kein Autoplay-Attribut). In den Shop-Übersichten laufen keine Filter-Animationen der Dekos (nur Drehen/Deckkraft); Abschnitte nutzen `content-visibility: auto`.
