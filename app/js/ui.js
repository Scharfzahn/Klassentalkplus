// Gemeinsame Bausteine der Oberfläche: Bottom-Sheet-Dialoge.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { el } from './util.js';

/** Unten einblendendes Fenster. Gibt eine Funktion zum Schließen zurück. */
export function blatt(inhalt, { beiSchliessen, klasse = '' } = {}) {
  const vorher = document.activeElement;
  const schleier = el('div', { class: 'schleier', role: 'dialog', 'aria-modal': 'true' }, [
    el('div', { class: `blatt${klasse ? ` ${klasse}` : ''}` }, [el('div', { class: 'blatt__griff' }), ...inhalt]),
  ]);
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
  schleier.addEventListener('click', (e) => { if (e.target === schleier) zu(); });
  document.addEventListener('keydown', esc);
  document.body.append(schleier);
  schleier.querySelector('input, textarea, button')?.focus();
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
