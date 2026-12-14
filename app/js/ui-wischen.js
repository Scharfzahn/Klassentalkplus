// Wischgesten an einer Nachricht – ohne Gedrückthalten, einfach mit dem Finger über die Nachricht ziehen:
//  * von rechts nach links (Blase nach links ziehen) → "Gelesen von …"
//  * von links nach rechts (Nachricht nach rechts ziehen) → Antworten
//  * senkrechtes Scrollen bleibt unberührt (touch-action: pan-y; die Geste startet erst bei klar waagerechter Bewegung)
//  * die Nachricht folgt dem Finger mit Widerstand, ein Hinweis erscheint dahinter; ab der Schwelle gibt es ein Haptik-Signal
//  * Loslassen jenseits der Schwelle löst die Aktion aus, davor federt die Nachricht zurück
//  * Tastatur und Screenreader erreichen dieselben Aktionen über das Aktionsblatt der Nachricht
// SPDX-License-Identifier: AGPL-3.0-or-later
import { haptik } from './util.js';

const START_PX = 10;      // ab hier wird entschieden: scrollen oder wischen
const SCHWELLE_PX = 90;   // so weit muss der Finger gezogen werden
const MAX_PX = 170;       // weiter wird der Finger nicht mehr gezählt
const WIDERSTAND = 0.62;  // die Nachricht folgt nur zu diesem Teil

/**
 * @param {HTMLElement} blase  die Nachrichtenblase (hier startet die Geste)
 * @param {HTMLElement} zeile  Zeile der Nachricht (enthält Avatar, Blase und die Hinweise dahinter)
 * @param {{ beiLinks?: (() => void) | null, beiRechts?: (() => void) | null }} aktionen
 *        beiLinks = nach links gezogen, beiRechts = nach rechts gezogen; fehlt eine, ist diese Richtung wirkungslos
 */
export function wischen(blase, zeile, { beiLinks = null, beiRechts = null }) {
  let zeiger = null;     // { id, x, y }
  let richtung = 0;      // -1 = nach links, +1 = nach rechts (steht fest, sobald die Geste beginnt)
  let zieht = false;
  let bereit = false;
  let unterdrueckeKlick = false;

  const zuruecksetzen = () => {
    zeiger = null;
    zieht = false;
    bereit = false;
    richtung = 0;
    blase.classList.remove('blase--zieht', 'blase--bereit');
    zeile.classList.remove('nachricht--zieht', 'nachricht--bereit');
    zeile.style.translate = '';
    zeile.style.removeProperty('--wisch');
    zeile.removeAttribute('data-wisch');
  };

  blase.classList.add('blase--wischbar');

  blase.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || !e.isPrimary || zeiger) return;
    if (e.target.closest?.('a, [role="slider"], input, textarea, .faden')) return;
    zeiger = { id: e.pointerId, x: e.clientX, y: e.clientY };
  });

  blase.addEventListener('pointermove', (e) => {
    if (!zeiger || e.pointerId !== zeiger.id) return;
    const dx = e.clientX - zeiger.x;
    const dy = e.clientY - zeiger.y;
    if (!zieht) {
      if (Math.abs(dy) > START_PX && Math.abs(dy) > Math.abs(dx)) { zeiger = null; return; } // das war Scrollen
      if (Math.abs(dx) < START_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;               // noch nicht eindeutig
      if (!(dx < 0 ? beiLinks : beiRechts)) { zeiger = null; return; }                         // diese Richtung hat keine Aktion
      richtung = dx < 0 ? -1 : 1;
      zieht = true;
      zeile.setAttribute('data-wisch', richtung < 0 ? 'links' : 'rechts');
      zeile.classList.add('nachricht--zieht');
      blase.classList.add('blase--zieht');
      if (e.pointerType !== 'touch') { try { blase.setPointerCapture(e.pointerId); } catch { /* Zeiger schon weg */ } } // Touch fängt der Browser selbst
    }
    const weg = Math.max(0, Math.min(MAX_PX, dx * richtung));
    // Die ganze Zeile (Bild, Name, Text) folgt dem Finger; der Hinweis wartet außerhalb des Bildschirms und rutscht mit ins Bild.
    zeile.style.translate = `${richtung * weg * WIDERSTAND}px 0`;
    zeile.style.setProperty('--wisch', String(Math.min(1, weg / SCHWELLE_PX)));
    const jetztBereit = weg >= SCHWELLE_PX;
    if (jetztBereit !== bereit) {
      bereit = jetztBereit;
      blase.classList.toggle('blase--bereit', bereit);
      zeile.classList.toggle('nachricht--bereit', bereit);
      if (bereit) haptik('tipp');
    }
    e.preventDefault();
  });

  const ende = (e, abbruch) => {
    if (!zeiger || e.pointerId !== zeiger.id) return;
    const aktion = zieht && bereit && !abbruch ? (richtung < 0 ? beiLinks : beiRechts) : null;
    if (zieht) {
      unterdrueckeKlick = true; // das Loslassen darf nicht als Antippen (Aktionsblatt) zählen
      setTimeout(() => { unterdrueckeKlick = false; }, 350);
    }
    zuruecksetzen();
    aktion?.();
  };
  blase.addEventListener('pointerup', (e) => ende(e, false));
  blase.addEventListener('pointercancel', (e) => ende(e, true));
  blase.addEventListener('click', (e) => { if (unterdrueckeKlick) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  // Markierter Text würde sonst als Ziehen-und-Ablegen beginnen und die Geste mit "pointercancel" abbrechen
  blase.addEventListener('dragstart', (e) => { if (zeiger) e.preventDefault(); });
  blase.addEventListener('contextmenu', (e) => { if (zieht) e.preventDefault(); });
}
