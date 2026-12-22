// Gemeinsame Bausteine der Oberfläche: Bottom-Sheet-Dialoge.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { el } from './util.js';

/** Unten einblendendes Fenster. Gibt eine Funktion zum Schließen zurück. */
export function blatt(inhalt, { beiSchliessen, klasse = '', huelle = null } = {}) { // huelle: Element um das Fenster (Profilrahmen)
  const vorher = document.activeElement;
  const griff = el('div', { class: 'blatt__griff', 'aria-hidden': 'true' }, [el('span')]);
  const fenster = el('div', { class: `blatt${klasse ? ` ${klasse}` : ''}` }, [griff, ...inhalt]);
  huelle?.append(fenster);
  const schleier = el('div', { class: 'schleier', role: 'dialog', 'aria-modal': 'true' }, [huelle ?? fenster]);
  let geschlossen = false;
  const zu = () => {
    if (geschlossen) return;
    geschlossen = true;
    // Schon beim Ausblenden kein Dialog mehr (Screenreader, Tastatur, ein nachfolgender Dialog)
    schleier.classList.add('schleier--zu');
    schleier.removeAttribute('role');
    schleier.setAttribute('inert', '');
    document.removeEventListener('keydown', esc);
    const weg = () => {
      const fokusImBlatt = schleier.contains(document.activeElement) || document.activeElement === document.body;
      schleier.remove();
      if (fokusImBlatt) vorher?.focus?.();
      beiSchliessen?.();
    };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) weg(); else setTimeout(weg, 180);
  };
  const esc = (e) => { if (e.key === 'Escape') zu(); };

  // Am Griff nach unten ziehen schließt das Blatt (weit genug oder schnell genug), sonst federt es zurück.
  let zug = null;
  griff.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || !e.isPrimary || zug) return;
    zug = { id: e.pointerId, y: e.clientY, t: performance.now() };
    try { griff.setPointerCapture(e.pointerId); } catch { /* Zeiger schon weg */ }
    fenster.classList.add('blatt--zieht');
  });
  griff.addEventListener('pointermove', (e) => {
    if (!zug || e.pointerId !== zug.id) return;
    const dy = Math.max(0, e.clientY - zug.y);
    (huelle ?? fenster).style.translate = `0 ${dy}px`;
    schleier.style.setProperty('--zug', String(Math.min(1, dy / 320)));
  });
  const zugEnde = (e, abbruch) => {
    if (!zug || e.pointerId !== zug.id) return;
    const dy = e.clientY - zug.y;
    const tempo = dy / Math.max(1, performance.now() - zug.t); // Pixel pro Millisekunde
    zug = null;
    fenster.classList.remove('blatt--zieht');
    if (!abbruch && (dy > 110 || (dy > 36 && tempo > 0.5))) { zu(); return; }
    (huelle ?? fenster).style.translate = '';
    schleier.style.removeProperty('--zug');
  };
  griff.addEventListener('pointerup', (e) => zugEnde(e, false));
  griff.addEventListener('pointercancel', (e) => zugEnde(e, true));
  schleier.addEventListener('click', (e) => { if (e.target === schleier) zu(); });
  document.addEventListener('keydown', esc);
  document.body.append(schleier);
  schleier.querySelector('input, textarea, button')?.focus({ preventScroll: true });
  return zu;
}

/** Aktionsliste (z. B. unter einer Nachricht). aktionen: [{ text, symbol (Icon-Element), ton (Farbe), gefahr, tu }] */
export function aktionsBlatt(titel, aktionen) {
  const zu = blatt([
    titel && el('h2', { text: titel }),
    ...aktionen.map((a) => el('button', {
      class: `btn btn--voll btn--links${a.gefahr ? ' btn--gefahr' : ''}`, type: 'button',
      onclick: () => { zu(); a.tu(); },
    }, [a.symbol && el('span', { class: 'kachel', 'aria-hidden': 'true', style: a.ton ? { '--ton': a.ton } : {} }, [a.symbol]), a.text])),
    el('button', { class: 'btn btn--voll', type: 'button', text: 'Abbrechen', onclick: () => zu() }),
  ].filter(Boolean));
  return zu;
}

export function bestaetigen(titel, text, knopf, tu, gefahr = true) {
  const zu = blatt([
    el('h2', { text: titel }),
    el('p', { text }),
    el('button', {
      class: `btn btn--voll ${gefahr ? 'btn--gefahr' : 'btn--primaer'}`, type: 'button', text: knopf,
      onclick: async (e) => { e.currentTarget.disabled = true; try { await tu(); zu(); } catch { e.currentTarget.disabled = false; } },
    }),
    el('button', { class: 'btn btn--voll', type: 'button', text: 'Abbrechen', onclick: () => zu() }),
  ]);
  return zu;
}
