// Spiel-Anzeige ("Spielt Minecraft") – vorbereitet für die spätere Desktop-App.
//
// So soll es später laufen: Die Desktop-App erkennt ein laufendes Spiel und meldet es an diese Seite.
// Dafür gibt es zwei Wege (beide ruft die Desktop-App einfach auf, hier ist nichts weiter nötig):
//   1. Brücke:  window.klassentalkDesktop = { beiSpielWechsel(rueckruf) }   → rueckruf({ name: 'Minecraft' }) bzw. rueckruf(null)
//   2. Ereignis: window.dispatchEvent(new CustomEvent('klassentalk:spiel', { detail: { name: 'Minecraft' } }))   (detail: null = beendet)
// Zum Ausprobieren reicht die Konsole des Browsers mit Weg 2.
//
// Datenschutz: Das Spiel wird NIE gespeichert. Es reist nur flüchtig mit der Presence (wie "online") und
// verschwindet, sobald man das Spiel beendet oder die App schließt. In der Datenbank steht nur der Schalter
// profiles.share_activity ("darf ich anderen zeigen, was ich spiele?"). Alles, was von anderen Geräten ankommt,
// wird hier bereinigt, bevor es angezeigt wird (nur Text, begrenzte Länge, keine Steuerzeichen).
// SPDX-License-Identifier: AGPL-3.0-or-later

export const MAX_NAME = 64;
const STEUERZEICHEN = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;

const lauscher = new Set();
let aktuell = null;

/** Rohdaten (z. B. aus der Presence einer anderen Person) in eine sichere Aktivität verwandeln – oder null. */
export function bereinigen(roh) {
  if (!roh || typeof roh !== 'object' || roh.art !== 'spielt' || typeof roh.name !== 'string') return null;
  const name = roh.name.replace(STEUERZEICHEN, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim();
  return name ? { art: 'spielt', name } : null;
}

export const text = (a) => `Spielt ${a.name}`;

/** Was ich selbst gerade spiele (null = nichts). Ob es anderen gezeigt wird, entscheidet status.js (Freigabe, Unsichtbar). */
export const meine = () => aktuell;

export function beobachten(fn) { lauscher.add(fn); return () => lauscher.delete(fn); }

/** Spiel melden. Erlaubt: 'Minecraft', { name: 'Minecraft' } oder null/leer (= kein Spiel mehr). */
export function setzen(roh) {
  const neu = typeof roh === 'string' ? bereinigen({ art: 'spielt', name: roh }) : bereinigen(roh ? { art: 'spielt', ...roh } : null);
  if (neu?.name === aktuell?.name) return;
  aktuell = neu;
  for (const fn of lauscher) { try { fn(aktuell); } catch (e) { console.error('Aktivität:', e); } }
}
export const loeschen = () => setzen(null);

/** Hört auf die Desktop-App (Brücke und Ereignis). Gibt eine Funktion zum Abbestellen zurück. */
export function desktopAnbinden() {
  const beiEreignis = (e) => setzen(e.detail ?? null);
  addEventListener('klassentalk:spiel', beiEreignis);
  let abbestellen = null;
  try { abbestellen = window.klassentalkDesktop?.beiSpielWechsel?.((s) => setzen(s ?? null)); } catch (e) { console.error('Desktop-Brücke:', e); }
  return () => {
    removeEventListener('klassentalk:spiel', beiEreignis);
    if (typeof abbestellen === 'function') abbestellen();
  };
}
