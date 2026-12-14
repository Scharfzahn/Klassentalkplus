// Gemeinsame Bausteine der Oberfläche: Bottom-Sheet-Dialoge.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { el } from './util.js';

/** Unten einblendendes Fenster. Gibt eine Funktion zum Schließen zurück. */
export function blatt(inhalt, { beiSchliessen } = {}) {
  const vorher = document.activeElement;
  const schleier = el('div', { class: 'schleier', role: 'dialog', 'aria-modal': 'true' }, [
    el('div', { class: 'blatt' }, [el('div', { class: 'blatt__griff' }), ...inhalt]),
  ]);
  const zu = () => {
    schleier.classList.add('schleier--zu');
    document.removeEventListener('keydown', esc);
    const weg = () => { schleier.remove(); vorher?.focus?.(); beiSchliessen?.(); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) weg(); else setTimeout(weg, 180);
  };
  const esc = (e) => { if (e.key === 'Escape') zu(); };
  schleier.addEventListener('click', (e) => { if (e.target === schleier) zu(); });
  document.addEventListener('keydown', esc);
  document.body.append(schleier);
  schleier.querySelector('input, textarea, button')?.focus();
  return zu;
}

/** Aktionsliste (z. B. unter einer Nachricht). aktionen: [{ text, symbol, gefahr, tu }] */
export function aktionsBlatt(titel, aktionen) {
  const zu = blatt([
    titel && el('h2', { text: titel }),
    ...aktionen.map((a) => el('button', {
      class: `btn btn--voll btn--links${a.gefahr ? ' btn--gefahr' : ''}`, type: 'button',
      onclick: () => { zu(); a.tu(); },
    }, [a.symbol && el('span', { 'aria-hidden': 'true', text: a.symbol }), a.text])),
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
