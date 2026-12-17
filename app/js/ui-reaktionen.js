// Reaktionen wie bei WhatsApp: Nachricht gedrückt halten (Maus: klicken, Tastatur: Enter) → die Nachricht hebt sich ab,
// darüber eine Leiste mit Emojis, darunter die Aktionen als kleines Menü (statt des Blatts von unten).
// Unter der Nachricht stehen die Reaktionen als Chips; antippen = selbst so reagieren bzw. zurücknehmen.
// Daten: chat.reagieren / chat.reaktionGruppen (Tabelle message_reactions).
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { icon } from './icons.js';
import { el, haptik, toast } from './util.js';

const namen = (ids) => ids.map((id) => (id === chat.state.meId ? 'du' : chat.person(id)?.display_name ?? 'jemand')).join(', ');

async function reagieren(msgId, emoji) {
  try { await chat.reagieren(msgId, emoji); haptik('erfolg'); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
}

/** Chips unter einer Nachricht (oder null, wenn niemand reagiert hat). */
export function reaktionsLeiste(msg) {
  const gruppen = chat.reaktionGruppen(msg.id);
  if (!gruppen.length) return null;
  return el('div', { class: 'reaktionen', role: 'group', 'aria-label': 'Reaktionen' }, gruppen.map((g) => el('button', {
    class: `reaktion${g.ich ? ' reaktion--ich' : ''}`, type: 'button', 'aria-pressed': String(g.ich),
    'aria-label': `${g.emoji} ${g.n}: ${namen(g.leute)}. ${g.ich ? 'Antippen nimmt deine Reaktion zurück.' : 'Antippen, um auch so zu reagieren.'}`,
    title: namen(g.leute),
    onclick: (e) => { e.stopPropagation(); haptik('tipp'); reagieren(msg.id, g.emoji); },
  }, [el('span', { class: 'reaktion__emoji', 'aria-hidden': 'true', text: g.emoji }), el('span', { class: 'reaktion__zahl', 'aria-hidden': 'true', text: String(g.n) })])));
}

let offen = null;
/**
 * Das Menü über der Nachricht öffnen. blase = das Element der Nachricht (wird als Kopie hervorgehoben),
 * aktionen = [{ text, symbol, ton, gefahr, tu }] wie beim Aktionsblatt, darfReagieren = Emojis anbieten?
 */
export function reaktionsMenue(blase, msg, aktionen, darfReagieren = true) {
  offen?.();
  const vorher = document.activeElement;
  const rechteck = blase.getBoundingClientRect();
  const eigen = !!blase.closest('.nachricht--eigen');
  const meine = chat.meineReaktion(msg.id);

  const kopie = blase.cloneNode(true);
  kopie.removeAttribute('tabindex'); kopie.removeAttribute('role'); kopie.removeAttribute('aria-label');
  kopie.setAttribute('aria-hidden', 'true');
  kopie.classList.add('rmenue__kopie');
  const PX = 10, PY = 6; // Innenabstand der Kopie (siehe .rmenue__kopie): die Nachricht bleibt genau an ihrer Stelle
  Object.assign(kopie.style, { left: `${rechteck.left - PX}px`, top: `${rechteck.top - PY}px`, width: `${rechteck.width + 2 * PX}px` });

  const emojiKnopf = (emoji, klasse = '') => el('button', {
    class: `rmenue__emoji${emoji === meine ? ' rmenue__emoji--an' : ''}${klasse}`, type: 'button', 'aria-pressed': String(emoji === meine), 'aria-label': emoji === meine ? `${emoji} – deine Reaktion, zurücknehmen` : `Mit ${emoji} reagieren`,
    onclick: () => { zu(); reagieren(msg.id, emoji); },
  }, [el('span', { 'aria-hidden': 'true', text: emoji })]);

  const mehrGitter = el('div', { class: 'rmenue__mehr', hidden: true, role: 'group', 'aria-label': 'Weitere Emojis' }, chat.MEHR_REAKTIONEN.map((e) => emojiKnopf(e)));
  const leiste = darfReagieren && el('div', { class: 'rmenue__leiste', role: 'group', 'aria-label': 'Reagieren' }, [
    ...chat.REAKTIONEN.map((e) => emojiKnopf(e)),
    el('button', {
      class: 'rmenue__emoji rmenue__plus', type: 'button', 'aria-label': 'Weitere Emojis', 'aria-expanded': 'false',
      onclick: (e) => {
        haptik('tipp');
        const auf = mehrGitter.hidden;
        mehrGitter.hidden = !auf;
        e.currentTarget.setAttribute('aria-expanded', String(auf));
        platzieren();
        if (auf) mehrGitter.querySelector('button')?.focus();
      },
    }, [icon('plus')]),
  ]);
  const oben = darfReagieren && el('div', { class: 'rmenue__oben' }, [leiste, mehrGitter]);

  const karte = aktionen.length > 0 && el('div', { class: 'rmenue__karte', role: 'group', 'aria-label': 'Aktionen' }, aktionen.map((a) => el('button', {
    class: `rmenue__aktion${a.gefahr ? ' rmenue__aktion--gefahr' : ''}`, type: 'button',
    onclick: () => { zu(); a.tu(); },
  }, [el('span', { text: a.text }), a.symbol && el('span', { class: 'rmenue__symbol', 'aria-hidden': 'true', style: a.ton ? { '--ton': a.ton } : {} }, [a.symbol])])));

  const schleier = el('div', { class: 'rmenue', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Reagieren und Aktionen' }, [kopie, oben, karte]);

  // Leiste über, Karte unter der Nachricht; reicht der Platz nicht, rückt alles in den sichtbaren Bereich
  function platzieren() {
    const rand = 8, vh = window.innerHeight, vw = window.innerWidth;
    const hO = oben ? oben.offsetHeight : 0, hK = karte ? karte.offsetHeight : 0;
    const hoehe = Math.min(rechteck.height + 2 * PY, vh * .4);
    let top = rechteck.top - PY;
    const noetig = hO + 8 + hoehe + 8 + hK;
    if (top - hO - 8 < rand) top = rand + hO + 8;
    if (top + hoehe + 8 + hK > vh - rand) top = Math.max(rand + hO + 8, vh - rand - hK - 8 - hoehe);
    if (noetig > vh - 2 * rand) top = rand + hO + 8; // sehr lange Nachricht: Kopie wird unten abgeschnitten
    kopie.style.top = `${top}px`;
    kopie.style.maxHeight = `${hoehe}px`;
    const x = (b) => Math.max(rand, Math.min(vw - rand - b, eigen ? rechteck.right + PX - b : rechteck.left - PX));
    if (oben) Object.assign(oben.style, { top: `${top - hO - 8}px`, left: `${x(oben.offsetWidth)}px` });
    if (karte) Object.assign(karte.style, { top: `${top + hoehe + 8}px`, left: `${x(karte.offsetWidth)}px` });
  }

  const esc = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); zu(); return; }
    if (e.key !== 'Tab') return;
    const knoepfe = [...schleier.querySelectorAll('button')].filter((b) => b.offsetParent !== null);
    if (!knoepfe.length) return;
    const i = knoepfe.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); knoepfe.at(-1).focus(); } else if (!e.shiftKey && i === knoepfe.length - 1) { e.preventDefault(); knoepfe[0].focus(); }
  };
  function zu() {
    if (offen !== zu) return;
    offen = null;
    document.removeEventListener('keydown', esc, true);
    window.removeEventListener('resize', zu);
    schleier.classList.add('rmenue--zu');
    schleier.inert = true; schleier.setAttribute('aria-hidden', 'true'); // sofort raus aus dem Bedienbaum (Ausblenden läuft noch)
    setTimeout(() => schleier.remove(), 160);
    if (vorher?.isConnected) vorher.focus?.({ preventScroll: true });
  }
  schleier.addEventListener('click', (e) => { if (e.target === schleier || e.target === kopie || kopie.contains(e.target)) zu(); });
  document.addEventListener('keydown', esc, true);
  window.addEventListener('resize', zu);
  document.body.append(schleier);
  platzieren();
  offen = zu;
  schleier.querySelector('.rmenue__emoji--an, .rmenue__emoji, .rmenue__aktion')?.focus({ preventScroll: true });
  return zu;
}
