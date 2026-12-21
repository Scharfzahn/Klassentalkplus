// Einstellungen der Desktop-App: eine kleine JSON-Datei im Benutzerordner (kein Konto, nichts im Netz).
// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const STANDARD = Object.freeze({
  spielErkennung: true,        // laufende Spiele erkennen und an KlassenTalk+ melden (dort wird daraus „Zocken“)
  imTrayBleiben: true,         // Fenster schließen = in den Infobereich verkleinern (Sprachkanal und Erinnerungen laufen weiter)
  mitWindowsStarten: false,    // beim Anmelden automatisch starten (versteckt im Infobereich)
  eigeneSpiele: {},            // { 'meinspiel.exe': 'Mein Spiel' }
  ignorierteProgramme: [],     // Programmnamen, die nie als Spiel zählen (von Hand)
  ignorierteSpiele: [],        // Spielnamen, die der Nutzer im Infobereich-Menü ignoriert hat
  fenster: { breite: 1280, hoehe: 820, maximiert: false }, // x/y kommen dazu, sobald das Fenster bewegt wurde
  zoom: 0,
  updatesSuchen: true,         // nach neuen Versionen der Desktop-App suchen (GitHub) und sie laden
  trayHinweisGezeigt: false,   // der einmalige Hinweis „läuft im Infobereich weiter“
});

const zahl = (v, min, max, ersatz) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : ersatz);
const woerterbuch = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {})
  .filter(([k, v]) => typeof k === 'string' && k.length <= 120 && typeof v === 'string' && v.trim()).slice(0, 200).map(([k, v]) => [k.toLowerCase(), v.slice(0, 64)]));

/** Alles Gelesene prüfen und auf erlaubte Werte begrenzen (die Datei kann von Hand bearbeitet worden sein). */
export function bereinigen(roh) {
  const r = roh && typeof roh === 'object' ? roh : {};
  const f = r.fenster && typeof r.fenster === 'object' ? r.fenster : {};
  const fenster = {
    breite: zahl(f.breite, 800, 10_000, STANDARD.fenster.breite),
    hoehe: zahl(f.hoehe, 600, 10_000, STANDARD.fenster.hoehe),
    maximiert: f.maximiert === true,
  };
  if (Number.isFinite(f.x) && Number.isFinite(f.y)) Object.assign(fenster, { x: Math.round(f.x), y: Math.round(f.y) });
  return {
    spielErkennung: r.spielErkennung !== false,
    imTrayBleiben: r.imTrayBleiben !== false,
    mitWindowsStarten: r.mitWindowsStarten === true,
    eigeneSpiele: woerterbuch(r.eigeneSpiele),
    ignorierteProgramme: Array.isArray(r.ignorierteProgramme) ? r.ignorierteProgramme.filter((s) => typeof s === 'string').slice(0, 200).map((s) => s.toLowerCase().slice(0, 120)) : [],
    ignorierteSpiele: [...new Set((Array.isArray(r.ignorierteSpiele) ? r.ignorierteSpiele : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 64)))].slice(0, 200),
    fenster,
    zoom: zahl(r.zoom, -3, 5, 0),
    updatesSuchen: r.updatesSuchen !== false,
    trayHinweisGezeigt: r.trayHinweisGezeigt === true,
  };
}

export function oeffnen(ordner) {
  const datei = join(ordner, 'einstellungen.json');
  let daten;
  try { daten = bereinigen(JSON.parse(readFileSync(datei, 'utf8'))); } catch { daten = bereinigen({}); }
  let timer = null;
  const schreiben = () => {
    timer = null;
    try {
      mkdirSync(dirname(datei), { recursive: true });
      writeFileSync(`${datei}.neu`, JSON.stringify(daten, null, 2));
      renameSync(`${datei}.neu`, datei); // nie eine halbe Datei zurücklassen
    } catch (e) { console.error('Einstellungen speichern:', e.message); }
  };
  return {
    datei,
    get daten() { return daten; },
    setzen(teil) { daten = bereinigen({ ...daten, ...teil }); if (!timer) timer = setTimeout(schreiben, 400); return daten; },
    sofortSpeichern() { if (timer) clearTimeout(timer); schreiben(); },
  };
}
