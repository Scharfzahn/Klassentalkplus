# KlassenTalk+ Desktop (Windows)

Ein schlankes Fenster um die Web-App (Electron). Die Oberfläche lädt sich selbst aus
`https://scharfzahn.github.io/Klassentalkplus/` – ein Update der App braucht **keine** neue Installation.
Die Desktop-App ergänzt, was ein Browser nicht kann:

* **Spiel-Erkennung → Status „Zocken“.** Läuft ein Spiel, meldet die App „Spielt …“ an KlassenTalk+; wer unter „Mein Status“ nichts
  gewählt hat („Online (automatisch)“), steht dann automatisch auf **Zocken**. Eine eigene Wahl (Schule, Lernen, Nicht stören,
  Unsichtbar) gilt immer. Spiel beendet → wieder Online. Nichts davon wird gespeichert (nur Presence, wie „online“);
  mit **„Spiel anzeigen“ aus** (Einstellungen) oder **Unsichtbar** sieht niemand etwas.
* **Keine Admin-Rechte**, nirgends: Installation pro Benutzer, Autostart nur im Benutzer-Teil der Registrierung, die Erkennung liest
  nur Programme des eigenen Benutzers.
* **Infobereich** (neben der Uhr): Schließen = im Hintergrund weiterlaufen (Sprachkanal bleibt offen). Rechtsklick auf das Symbol:
  Spiel-Erkennung an/aus, „Beim Anmelden an Windows starten“, „Beim Schließen im Infobereich bleiben“, „Eigene Spiele bearbeiten …“, Beenden.
* **Taskleiste:** roter Zähler mit der Zahl ungelesener Nachrichten, Blinken bei neuer Erwähnung.
* **Bildschirm teilen** im Sprachkanal (kleine Auswahl: Bildschirm oder Fenster; unter Windows mit Systemton).
* Fensterlage und Zoom werden gemerkt, nur eine Instanz gleichzeitig, Hinweisseite ohne Internet (versucht es alle 10 s neu).
* Tastenkürzel (auch im Browser): `Alt+↑/↓` Kanal wechseln, `Alt+Umschalt+↑/↓` nächster Kanal mit Ungelesenem, einfach lostippen = ins
  Nachrichtenfeld, Rechtsklick auf eine Nachricht = Aktionen. Desktop: `Strg+R` neu laden, `Strg +/−/0` Zoom, `F11` Vollbild.

## Updates

Die installierte App sucht selbst nach neuen Versionen (GitHub Releases dieses Repos, ohne Konto und ohne Token; es wird nichts über dich
übertragen): 20 Sekunden nach dem Start und danach alle 4 Stunden. Eine neue Version wird still geladen, im Infobereich-Menü erscheint
**„Update … installieren (startet neu)“**; installiert wird sonst beim nächsten Beenden. Auch von Hand: Infobereich → „Nach Updates suchen“;
abschalten: „Automatisch nach Updates suchen“. Bei „nur für mich“ braucht das Update keine Admin-Rechte (bei „alle Benutzer“ fragt Windows).
Neue Version veröffentlichen: Workflow **Desktop-Installer** starten (zählt die Version selbst hoch und legt das Release an).
Die Web-App selbst (Oberfläche) braucht das nicht: sie aktualisiert sich über Pages.

## Installer bauen

Der Installer (`KlassenTalkPlus-Setup-<Version>.exe`) entsteht auf Windows (GitHub Actions, Workflow **Desktop-Installer**:
Actions → Desktop-Installer → Run workflow, danach unter „Artifacts“ herunterladen) oder lokal:

```bash
cd desktop
npm ci
npm test            # Spiel-Erkennung, Einstellungen (läuft überall)
npm run dist        # → desktop/dist/KlassenTalkPlus-Setup-1.0.0.exe (nur bauen, nichts veröffentlichen)
```

Der Installer fragt: **nur für mich** (Standard, ohne Admin) oder **für alle Benutzer** (dann fragt Windows nach Admin), den
**Zielordner**, und legt Desktop- und Startmenü-Verknüpfung an. Eigene Bilder: Seitenleiste, Kopfbild und Symbole kommen aus
`build/` und werden von `npm run bilder` (`scripts/installer-bilder.mjs`, braucht Playwright) aus `app/img/icon.svg` erzeugt – zum
Austauschen einfach die Dateien in `build/` ersetzen (Seitenleiste 164×314 BMP, Kopf 150×57 BMP, Symbol `icon.ico`).

Hinweis: Der Installer ist nicht code-signiert, Windows SmartScreen zeigt beim ersten Start „Unbekannter Herausgeber“ → „Weitere
Informationen“ → „Trotzdem ausführen“.

## Spiele ignorieren

Läuft ein Spiel, das niemand sehen soll: Infobereich → Rechtsklick → **„<Spiel> nicht mehr anzeigen“**. Dann zählt das nächste laufende Spiel, und läuft keins, wird nichts gemeldet (Status bleibt „Online“). Unter **„Ignorierte Spiele“** im selben Menü holt ein Klick es zurück. Ganz abschalten: „Laufende Spiele erkennen“ ausschalten.

## Eigene Spiele

Erkannt werden (1) bekannte Spiele (`src/spiele-liste.json`), (2) alles, was in einem Ordner der Launcher liegt (Steam `steamapps\common`,
Epic, GOG, Riot, Xbox, EA, Ubisoft, Rockstar – der Ordnername ist der Spielname). Für alles andere: Infobereich → Rechtsklick →
**„Eigenes Spiel hinzufügen …“**, die `.exe` des Spiels auswählen – der Name kommt aus dem Dateinamen (`Mein_Spiel.exe` → „Mein Spiel“).
Unter **„Eigene Spiele“** im selben Menü entfernt ein Klick einen Eintrag wieder. Anderen Namen gewünscht: „Einstellungsdatei öffnen“ und
in `eigeneSpiele` den Wert ändern (`"meinspiel.exe": "Mein Spiel"`).

## Entwickeln

`npm start` (Electron, lädt die Pages-Seite; mit `KT_URL=http://localhost:8080/` die lokale App aus `app/`),
`npm run test:e2e` (Linux, echtes Electron unter xvfb mit nachgebautem Supabase und einem Fake-Spiel).

Aufbau: `src/main.js` (Fenster, Infobereich, Sicherheit), `src/preload.cjs` (Brücke `window.klassentalkDesktop`, nur auf der App-Adresse),
`src/spiele.js` + `src/prozesse.js` (Erkennung), `src/einstellungen.js` (JSON im Benutzerordner).
