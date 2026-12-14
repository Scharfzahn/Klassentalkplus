// Wischgeste an einer Nachricht: mit dem Finger auf die Blase und nach links ziehen → "Gelesen von …".
//  * senkrechtes Scrollen bleibt unberührt (touch-action: pan-y; die Geste startet erst bei klar waagerechter Bewegung)
//  * die Blase folgt dem Finger mit Widerstand, dahinter erscheint ein Hinweis; ab der Schwelle gibt es ein Haptik-Signal
//  * Loslassen jenseits der Schwelle löst die Aktion aus, davor federt die Blase zurück
//  * Tastatur und Screenreader erreichen dieselbe Aktion über das Aktionsblatt der Nachricht
// SPDX-License-Identifier: AGPL-3.0-or-later
import { haptik } from './util.js';

const START_PX = 10;      // ab hier wird entschieden: scrollen oder wischen
const SCHWELLE_PX = 90;   // so weit muss der Finger nach links
const MAX_PX = 170;       // weiter wird der Finger nicht mehr gezählt
const WIDERSTAND = 0.62;  // die Blase folgt nur zu diesem Teil

/**
 * @param {HTMLElement} blase  die Nachrichtenblase
 * @param {HTMLElement} zeile  Zeile der Nachricht (enthält den Hinweis dahinter)
 * @param {() => void} beiAusloesen
 */
export function wischenZumLesen(blase, zeile, beiAusloesen) {
  let zeiger = null;     // { id, x, y }
  let zieht = false;
  let bereit = false;
  let unterdrueckeKlick = false;

  const zuruecksetzen = () => {
    zeiger = null;
    zieht = false;
    bereit = false;
    blase.classList.remove('blase--zieht', 'blase--bereit');
    blase.style.transform = '';
    zeile.style.removeProperty('--wisch');
  };

  blase.classList.add('blase--wischbar');

  blase.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || !e.isPrimary || zeiger) return;
    if (e.target.closest?.('a, [role="slider"], input, textarea')) return;
    zeiger = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });

  blase.addEventListener('pointermove', (e) => {
    if (!zeiger || e.pointerId !== zeiger.id) return;
    const dx = e.clientX - zeiger.x;
    const dy = e.clientY - zeiger.y;
    if (!zieht) {
      if (Math.abs(dy) > START_PX && Math.abs(dy) > Math.abs(dx)) { zeiger = null; return; } // das war Scrollen
      if (-dx < START_PX || -dx < Math.abs(dy) * 1.5) return;                                  // noch nicht eindeutig
      zieht = true;
      blase.classList.add('blase--zieht');
      if (e.pointerType !== 'touch') { try { blase.setPointerCapture(e.pointerId); } catch { /* Zeiger schon weg */ } } // Touch fängt der Browser selbst
    }
    const weg = Math.max(0, Math.min(MAX_PX, -dx));
    blase.style.transform = `translateX(${-weg * WIDERSTAND}px)`;
    zeile.style.setProperty('--wisch', String(Math.min(1, weg / SCHWELLE_PX)));
    const jetztBereit = weg >= SCHWELLE_PX;
    if (jetztBereit !== bereit) {
      bereit = jetztBereit;
      blase.classList.toggle('blase--bereit', bereit);
      if (bereit) haptik('tipp');
    }
    e.preventDefault();
  });

  const ende = (e, abbruch) => {
    if (!zeiger || e.pointerId !== zeiger.id) return;
    const ausloesen = zieht && bereit && !abbruch;
    if (zieht) {
      unterdrueckeKlick = true; // das Loslassen darf nicht als Antippen (Aktionsblatt) zählen
      setTimeout(() => { unterdrueckeKlick = false; }, 350);
    }
    zuruecksetzen();
    if (ausloesen) beiAusloesen();
  };
  blase.addEventListener('pointerup', (e) => ende(e, false));
  blase.addEventListener('pointercancel', (e) => ende(e, true));
  blase.addEventListener('click', (e) => { if (unterdrueckeKlick) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  blase.addEventListener('contextmenu', (e) => { if (zieht) e.preventDefault(); });
}
