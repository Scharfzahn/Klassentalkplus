// Paket für einen Profilrahmen oder eine Profildeko lesen: eine ZIP mit den Bildern und einer layout.json (Aufbau wie bei Discord).
// Entpackt wird im Browser; erst „In den Shop stellen“ lädt die Bilder hoch. Alle Werte aus der layout.json werden geprüft.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { zipLesen } from './zip.js';

const DATEI_MAX = 10 * 1024 * 1024; // Grenze des Buckets namensschilder (Migration 0049)
const ZIP_MAX = 60 * 1024 * 1024;
const kurz = (n) => String(n ?? '').split(/[\\/]/).pop().normalize('NFC');
const num = (v, sonst = 0) => { const n = Number.parseFloat(v); return Number.isFinite(n) ? Math.round(n * 100) / 100 : sonst; };

/** Bildart an den ersten Bytes erkennen (nicht am Namen); nur Formate mit Transparenz. */
function bildTyp(d) {
  const s = String.fromCharCode(...d.subarray(0, 12));
  if (s.startsWith('\x89PNG\r\n')) return { endung: 'png', mime: 'image/png' };
  if (s.startsWith('GIF8')) return { endung: 'gif', mime: 'image/gif' };
  if (s.startsWith('RIFF') && s.slice(8) === 'WEBP') return { endung: 'webp', mime: 'image/webp' };
  return null;
}

const ANKER = { top: 'oben', bottom: 'unten', center: 'mitte' };
function rahmenEbenen(teile) {
  return teile.filter((t) => t.style.role === 'frame_layer')
    .sort((a, b) => num(a.style.layer_index) - num(b.style.layer_index))
    .map(({ filename, style: s }) => ({ filename, werte: {
      ebene: s.order === 'front' ? 'vorn' : 'hinten', anker: ANKER[s.anchor] ?? 'mitte', innen: num(s.inner_width, 1200),
      seite: num(s.overflow_horizontal), oben: num(s.overflow_top), unten: num(s.overflow_bottom),
    } }));
}
function effektEbenen(teile) {
  let laeuft = teile.filter((t) => t.style.role === 'effect');
  // Bei uns läuft die Deko nur einmal: Endlos-Teile braucht es nur, wenn es nichts anderes gibt
  if (laeuft.some((t) => !t.style.loop)) laeuft = laeuft.filter((t) => !t.style.loop);
  if (!laeuft.length) return [];
  const ab = Math.min(...laeuft.map((t) => num(t.style.start)));
  const einzeln = (rolle, name) => teile.filter((t) => t.style.role === rolle).slice(0, 1).map((t) => ({ filename: t.filename, werte: { rolle: name } }));
  return [
    ...laeuft.sort((a, b) => num(a.style.layer_index) - num(b.style.layer_index)).map(({ filename, style: s }) => ({ filename, werte: {
      rolle: 'effekt', start: num(s.start) - ab, dauer: num(s.duration, 3000), links: num(s.left), hoch: num(s.top), breite: num(s.width, 450),
    } })),
    ...einzeln('thumbnail', 'bild'), ...einzeln('reduced_motion', 'ruhig'),
  ];
}

/** ZIP-Datei → { name, teile: [{ werte, blob, endung }] } für art 'rahmen' oder 'effekt'. Wirft verständliche Fehler. */
export async function paketLesen(datei, art) {
  if (!datei) throw new Error('Bitte eine ZIP-Datei wählen.');
  if (datei.size > ZIP_MAX) throw new Error('Die ZIP-Datei ist zu groß (höchstens 60 MB).');
  const dateien = new Map();
  for (const d of await zipLesen(await datei.arrayBuffer(), DATEI_MAX)) if (!d.name.startsWith('__MACOSX/')) dateien.set(kurz(d.name), d.daten);
  const roh = dateien.get('layout.json');
  if (!roh) throw new Error('In der ZIP fehlt die layout.json.');
  let plan;
  try { plan = JSON.parse(new TextDecoder().decode(roh)); } catch { throw new Error('Die layout.json ist kaputt.'); }
  const alle = (Array.isArray(plan?.parts) ? plan.parts : []).filter((t) => t && typeof t.style === 'object' && t.style);
  const ebenen = { rahmen: rahmenEbenen, effekt: effektEbenen };
  const teile = ebenen[art](alle);
  if (!teile.length) {
    if (ebenen[art === 'rahmen' ? 'effekt' : 'rahmen'](alle).length) throw new Error(art === 'rahmen' ? 'Das ist eine Profildeko, kein Rahmen. Stell oben die Art um.' : 'Das ist ein Profilrahmen, keine Profildeko. Stell oben die Art um.');
    throw new Error('In der layout.json stehen keine passenden Teile.');
  }
  if (teile.length > 12) throw new Error('Das Paket hat zu viele Teile (höchstens 12).');
  return {
    name: String(plan.itemName ?? '').trim().slice(0, 40),
    teile: teile.map(({ filename, werte }) => {
      const daten = dateien.get(kurz(filename));
      if (!daten) throw new Error(`In der ZIP fehlt das Bild „${kurz(filename)}“.`);
      const typ = bildTyp(daten);
      if (!typ) throw new Error(`„${kurz(filename)}“ ist kein PNG, WebP oder GIF.`);
      if (daten.length > DATEI_MAX) throw new Error(`„${kurz(filename)}“ ist zu groß (höchstens 10 MB je Bild).`);
      return { werte, endung: typ.endung, blob: new Blob([daten], { type: typ.mime }) };
    }),
  };
}
