// Hängt auf iPhone/iPad den unsichtbaren Haptik-Schalter an die wichtigen Knöpfe (siehe haptikFlaeche in util.js).
// Nur auf iOS aktiv. Neue Knöpfe werden per MutationObserver erfasst; Submit-Knöpfe und Links bleiben unberührt.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { IOS, haptikAn, haptikFlaeche } from './util.js';

const KNOEPFE = [
  'button.btn', 'button.knopf-rund', 'button.knopf-klein', 'button.sende', 'button.segment__knopf', 'button.voice-leiste__knopf',
  'button.raumkarte__knopf', 'button.event__knopf', 'button.aufnahme__btn', 'button.gross__knopf', 'button.faden__senden',
  'button.neu-pille', 'button.schulplaner-knopf', 'button.std-reaktion__knopf', 'button.verw-zurueck',
].map((s) => `${s}:not([type="submit"])`).join(',');

function pruefen(n) {
  if (n.nodeType !== 1) return;
  if (n.matches(KNOEPFE)) haptikFlaeche(n);
  for (const k of n.querySelectorAll(KNOEPFE)) haptikFlaeche(k);
  // Schalter bekommen das Attribut „switch“: ein echtes Antippen klickt dann wie ein iOS-Schalter
  const boxen = n.matches?.('input.schalter') ? [n] : [...n.querySelectorAll('input.schalter')];
  for (const b of boxen) if (!b.hasAttribute('switch')) b.setAttribute('switch', '');
}

export function starten() {
  if (!IOS) return false;
  document.documentElement.classList.toggle('haptik-aus', !haptikAn());
  const warte = new Set();
  let geplant = false;
  const lauf = () => { geplant = false; for (const n of warte) if (n.isConnected) pruefen(n); warte.clear(); };
  new MutationObserver((liste) => {
    for (const m of liste) for (const n of m.addedNodes) if (n.nodeType === 1 && !n.classList?.contains('haptik-ueber')) warte.add(n);
    if (warte.size && !geplant) { geplant = true; requestAnimationFrame(lauf); }
  }).observe(document.body, { childList: true, subtree: true });
  pruefen(document.body);
  return true;
}
