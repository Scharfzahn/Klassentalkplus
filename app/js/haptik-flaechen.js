// Hängt auf iPhone/iPad den unsichtbaren Haptik-Schalter an die wichtigen Knöpfe (siehe haptikFlaeche in util.js).
// Nur auf iOS aktiv. Neue Knöpfe werden per MutationObserver erfasst; Submit-Knöpfe und Links bleiben unberührt.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { IOS, haptik, haptikAn, haptikFlaeche } from './util.js';

// Alle Knöpfe (außer Submit) und die Links, die wie Knöpfe wirken (Kanalliste, Zurück). Neue Klassen ggf. hier ergänzen.
const KNOEPFE = 'button:not([type="submit"]):not(.name-knopf), a.kanal, a.zurueck';

function pruefen(n) {
  if (n.nodeType !== 1) return;
  if (n.matches(KNOEPFE)) haptikFlaeche(n);
  for (const k of n.querySelectorAll(KNOEPFE)) haptikFlaeche(k);
  // Schalter bekommen das Attribut „switch“: ein echtes Antippen klickt dann wie ein iOS-Schalter
  const boxen = n.matches?.('input.schalter') ? [n] : [...n.querySelectorAll('input.schalter')];
  for (const b of boxen) if (!b.hasAttribute('switch')) b.setAttribute('switch', '');
}

// Android: ein kurzes Tipp-Feedback für jeden Knopf, auch wenn sein Handler kein haptik() aufruft (ein späteres haptik('erfolg') im Handler überschreibt es).
// Nicht in langen Listen (Mitglieder, Verwaltung, Trefferlisten): dort wird gescrollt und sehr oft getippt.
const OHNE_TIPP = '.verw-zeile, .verw-zeile__haupt, .mitglied__knopf, .treffer, .std-reaktion__knopf';
function tippFeedback() {
  document.addEventListener('click', (e) => {
    const k = e.target instanceof Element ? e.target.closest('button, a.kanal, a.zurueck') : null;
    if (!k || k.disabled || k.closest(OHNE_TIPP)) return;
    haptik('tipp'); // prüft selbst, ob das Feedback in den Einstellungen an ist
  }, true);
}

export function starten() {
  if (!IOS) { tippFeedback(); return false; }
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
