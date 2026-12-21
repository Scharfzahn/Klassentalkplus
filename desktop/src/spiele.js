// Spiel-Erkennung (reine Funktionen, ohne Electron – dadurch gut testbar).
// Eingabe: Liste laufender Programme { name, pfad?, befehl? }. Ausgabe: Anzeigename des Spiels oder null.
// Drei Wege, in dieser Reihenfolge:
//   1. eigene Spiele des Nutzers (Programmname → Anzeigename)
//   2. bekannte Spiele (spiele-liste.json)
//   3. Installationsordner der Spiele-Launcher (Steam, Epic, GOG, Riot, Xbox, EA, Ubisoft, Rockstar): der Ordnername ist der Spielname
// Nichts davon verlässt den Rechner außer dem Spielnamen, und den schickt die Web-App nur, wenn die Person „Spiel anzeigen“ an hat.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createRequire } from 'node:module';

const bekannte = Object.entries(createRequire(import.meta.url)('./spiele-liste.json'))
  .filter(([k, v]) => !k.startsWith('_') && typeof v === 'string');

export const BEKANNT = new Map(bekannte);

// Ordner, in denen Launcher Spiele ablegen. Gruppe 1 = Ordnername des Spiels.
const LAUNCHER_ORDNER = [
  /[\\/]steamapps[\\/]common[\\/]([^\\/]+)[\\/]/i,
  /[\\/]epic games[\\/](?!launcher[\\/]|epiconlineservices[\\/])([^\\/]+)[\\/]/i,
  /[\\/]gog galaxy[\\/]games[\\/]([^\\/]+)[\\/]/i,
  /[\\/]gog games[\\/]([^\\/]+)[\\/]/i,
  /[\\/]riot games[\\/](?!riot client[\\/])([^\\/]+)[\\/]/i,
  /[\\/]xboxgames[\\/]([^\\/]+)[\\/]/i,
  /[\\/]ea games[\\/]([^\\/]+)[\\/]/i,
  /[\\/]origin games[\\/]([^\\/]+)[\\/]/i,
  /[\\/]ubisoft game launcher[\\/]games[\\/]([^\\/]+)[\\/]/i,
  /[\\/]rockstar games[\\/](?!launcher[\\/]|social club[\\/])([^\\/]+)[\\/]/i,
];
// Hilfsprogramme, die im Spielordner liegen, aber kein Spiel sind
const KEIN_SPIEL = /crash|report|helper|redist|vc_?redist|setup|install|unins|updater|launcher|anti-?cheat|battleye|beclient|webhelper|cefprocess|dxwebsetup|dotnet|prereq|benchmark|server|editor|workshop|steamwebhelper|gameoverlay|overlay|cleanup|config/i;
// Ordner, die zwar unter steamapps/common liegen, aber keine Spiele sind
const KEIN_ORDNER = /^(steamworks shared|steam controller configs|steamvr|proton[\w .-]*|steam linux runtime[\w .-]*)$/i;

const bereinigen = (t) => String(t).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 64).trim();

/** Ordnername → hübscher Spielname (Unterstriche weg, sonst unverändert). */
export const ordnerName = (o) => bereinigen(o.replace(/_/g, ' '));

const dateiName = (p) => String(p ?? '').split(/[\\/]/).pop().toLowerCase();

/**
 * @param {{name:string,pfad?:string,befehl?:string}[]} prozesse
 * @param {{eigene?:Record<string,string>, ignoriert?:string[], ignorierteSpiele?:string[]}} optionen eigene = { 'meinspiel.exe': 'Mein Spiel' };
 *   ignoriert = Programmnamen, ignorierteSpiele = Anzeigenamen (der Nutzer hat „ignorieren“ gewählt)
 * @returns {string[]} alle erkannten Spiele (ohne Doppelte), in Reihenfolge der Prozesse
 */
export function erkenneAlle(prozesse, { eigene = {}, ignoriert = [], ignorierteSpiele = [] } = {}) {
  const eig = new Map(Object.entries(eigene).map(([k, v]) => [k.toLowerCase(), bereinigen(v)]));
  const weg = new Set(ignoriert.map((n) => n.toLowerCase()));
  const wegNamen = new Set(ignorierteSpiele.map((n) => String(n).toLowerCase())); // nach Spielname: gilt für alle Programme des Spiels
  const treffer = [];
  const merke = (n) => { if (n && !wegNamen.has(n.toLowerCase()) && !treffer.includes(n)) treffer.push(n); };
  for (const p of prozesse) {
    const name = String(p?.name ?? '').toLowerCase();
    if (!name || weg.has(name)) continue;
    if (eig.has(name)) { merke(eig.get(name)); continue; }
    if (BEKANNT.has(name)) { merke(BEKANNT.get(name)); continue; }
    // Minecraft (Java) läuft als javaw.exe – nur erkennbar an der Befehlszeile
    if ((name === 'javaw.exe' || name === 'java.exe' || name === 'java') && /net\.minecraft|[\\/]\.minecraft[\\/]|minecraft[\\/]versions/i.test(p.befehl ?? '')) { merke('Minecraft'); continue; }
    const pfad = p.pfad ?? '';
    if (!pfad || KEIN_SPIEL.test(dateiName(pfad))) continue;
    for (const muster of LAUNCHER_ORDNER) {
      const m = muster.exec(pfad);
      if (m && !KEIN_ORDNER.test(m[1])) { merke(ordnerName(m[1])); break; }
    }
  }
  return treffer;
}

/**
 * Ruhige Anzeige: ein neues Spiel wird sofort übernommen, das Ende erst nach `verzoegerung` Durchgängen ohne Treffer
 * (Launcher starten das Spiel oft neu, dann soll der Status nicht flackern). Läuft das aktuelle Spiel weiter, bleibt es.
 */
export function wachter({ verzoegerung = 2 } = {}) {
  let aktuell = null;
  let fehlt = 0;
  return {
    get aktuell() { return aktuell; },
    /** @returns {{name:string|null}|null} bei Änderung { name }, sonst null */
    schritt(spiele) {
      if (aktuell && spiele.includes(aktuell)) { fehlt = 0; return null; }
      if (spiele.length) { fehlt = 0; aktuell = spiele[0]; return { name: aktuell }; }
      if (!aktuell) return null;
      if (++fehlt >= verzoegerung) { aktuell = null; fehlt = 0; return { name: null }; }
      return null;
    },
    zuruecksetzen() { const hatte = aktuell !== null; aktuell = null; fehlt = 0; return hatte ? { name: null } : null; },
  };
}

/** Datei aus der Auswahl → { programm: 'meinspiel.exe', name: 'Mein Spiel' } (Name aus dem Dateinamen, ohne .exe, _ - . → Leerzeichen). */
export function eigenesSpielAusDatei(pfad) {
  const datei = String(pfad ?? '').split(/[\\/]/).pop();
  const name = ordnerName(datei.replace(/\.(exe|app|bat|x86_64|appimage)$/i, '').replace(/[._-]+/g, ' '));
  return datei && name ? { programm: datei.toLowerCase(), name } : null;
}
