# KlassenTalk+ – Hinweise für Claude

Vanilla-JS-PWA (`app/`, kein Build) mit Supabase-Backend (`supabase/`, Projekt `cxqdcbdijcksawqydyrh`). Antworte **auf Deutsch**, in **kleinen Schritten**,
und sag nach jedem Schritt kurz: was fertig ist und was Noah selbst tun muss. Noah kann im Chat nichts kopieren: SQL und kurze Texte direkt als Codeblock geben.

## Zuerst lesen
1. `docs/prompts/_gemeinsam.md` – Regeln für Code, Tests, Umgebung (strenge CSP, RLS, Animationen, Barrierefreiheit).
2. `README.md` (Stand-Tabelle) und `docs/schema.md`.
3. Den passenden Auftrag unter `docs/prompts/`:
   * `schritt-9-uebergabe.md` – Stand und Auftrag zu Schritt 9 (9a, 9b, 9c, 9e fertig; 9d Push: Code + Tests fertig, Migration `0037` und Edge Function `push` noch nicht live) samt aktueller Dauer-Erlaubnisse von Noah.
   * `schritt-10-sprachchat.md` – Sprachchat (Live-Sprachkanäle mit WebRTC). Umgesetzt (Code + Tests), Migration `0020` noch nicht live eingespielt. Nächste freie Migration: `0021` (Stand beim Schreiben; mit `ls supabase/migrations` prüfen).

   * `desktop/README.md` – Windows-Desktop-App (Electron, NSIS-Installer, Spiel-Erkennung → Status „Zocken“). Installer baut der Workflow „Desktop-Installer“ auf Windows; Tests: `cd desktop && npm test`, `xvfb-run -a node desktop/test/e2e.mjs`.

## Harte Regeln
* Keine PRs, kein Force-Push. **Nichts an der Live-Supabase** (Migrationen, Edge Functions, Secrets) ohne vorherige Rückfrage mit konkretem „Ja“.
* Arbeitsbranch `claude/sharp-pascal-df67hx`, Haupt-Branch `claude/practical-davinci-y48eqc` (nur Fast-Forward). Auf den Haupt-Branch nur nach Noahs Ansage,
  beide Branches in **getrennten** Push-Befehlen.
* Commit-Nachrichten auf Deutsch. Nach jedem Push, der `app/` ändert: Noah sagen, er soll den Pages-Lauf **einmal** starten
  (GitHub → Actions → Pages → Run workflow, nicht doppelt) und die App neu laden. `VERSION` in `app/sw.js` erhöhen, neue JS-Dateien in `HUELLE`.
* Geheimnisse (VAPID, `WMW_SECRET`, TURN-Zugang) nie im Chat; Noah trägt sie selbst im Supabase-Dashboard ein.
* Der Sandbox-Proxy erreicht `*.supabase.co` nicht: Datenbank/Funktionen nur über die Supabase-MCP-Tools (per ToolSearch laden).
* Tests (alle grün vor dem Push): `node --test supabase/functions/_shared/*.test.ts`, `bash supabase/tests/run.sh`, `node tests/e2e/<name>.mjs`.
