// Reaktionen wie bei WhatsApp: Nachricht gedrückt halten (Maus: klicken, Tastatur: Enter) → die Nachricht hebt sich ab,
// darüber eine Leiste mit Emojis, darunter die Aktionen als kleines Menü (statt des Blatts von unten).
// Unter der Nachricht stehen die Reaktionen als Chips; antippen = selbst so reagieren bzw. zurücknehmen.
// Daten: chat.reagieren / chat.reaktionGruppen (Tabelle message_reactions).
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { icon } from './icons.js';
import { emojiWaehler, merken } from './ui-emoji.js';
import { schulplanerKnopfAn, schulplanerKnopfSetzen } from './ui-schulplaner.js';
import { el, haptik, haptikAn, haptikArt, haptikSetzen, reduziert, toast } from './util.js';
import { klickIstTouch } from './ui-werkzeuge.js';

const namen = (ids) => ids.map((id) => (id === chat.state.meId ? 'du' : chat.person(id)?.display_name ?? 'jemand')).join(', ');

async function reagieren(msgId, emoji) {
  merken(emoji);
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

// ---- Standardreaktion: Doppeltippen (Maus: Doppelklick) auf eine Nachricht reagiert damit (nochmal = zurücknehmen)
const STANDARD_KEY = 'kf_standard_reaktion';
export function standardReaktion() {
  try { const e = localStorage.getItem(STANDARD_KEY); return e && e.length <= 16 ? e : '❤️'; } catch { return '❤️'; }
}
function standardSetzen(emoji) { try { localStorage.setItem(STANDARD_KEY, emoji); } catch { /* egal */ } }
/** Die Schnellauswahl im Menü: die Standardreaktion steht immer mit drin. */
const schnellEmojis = () => { const s = standardReaktion(); return chat.REAKTIONEN.includes(s) ? chat.REAKTIONEN : [s, ...chat.REAKTIONEN.slice(0, 5)]; };

/** Kurz ein großes Emoji über der Nachricht aufploppen lassen. */
function ploppen(knoten, emoji) {
  if (reduziert() || !knoten.isConnected) return;
  const r = knoten.getBoundingClientRect();
  const p = el('span', { class: 'doppel-plopp', 'aria-hidden': 'true', text: emoji });
  Object.assign(p.style, { left: `${r.left + r.width / 2}px`, top: `${r.top + r.height / 2}px` });
  document.body.append(p);
  setTimeout(() => p.remove(), 750);
}

/**
 * Antippen/Klicken einer Nachricht: Maus öffnet nach kurzem Warten das Menü (außer es wird doppelt geklickt),
 * Touch/Stift: einmal Tippen tut nichts (Menü = Gedrückthalten), zweimal schnell Tippen = Standardreaktion.
 */
export function tippen(knoten, msg, { oeffnen, darfReagieren, ignorieren = '.reaktionen' }) {
  let letzter = 0;
  let timer = 0;
  knoten.addEventListener('click', (e) => {
    if (e.target.closest(ignorieren)) return;
    const jetzt = Date.now();
    if (darfReagieren() && jetzt - letzter < 350) {
      letzter = 0; clearTimeout(timer); timer = 0;
      const emoji = standardReaktion();
      if (chat.meineReaktion(msg.id) !== emoji) ploppen(knoten, emoji);
      reagieren(msg.id, emoji);
      return;
    }
    letzter = jetzt;
    if (klickIstTouch(e)) return;
    clearTimeout(timer);
    timer = darfReagieren() ? setTimeout(() => { timer = 0; oeffnen(); }, 260) : (oeffnen(), 0);
  });
}

/** Konto → „Bedienung“: Standardreaktion und spürbares Feedback (beides nur auf diesem Gerät). */
export function bedienungAbschnitt() {
  const auswahl = [...new Set([standardReaktion(), ...chat.REAKTIONEN, '🔥', '👏', '😍', '💯'])];
  const knoepfe = auswahl.map((emoji) => el('button', {
    class: 'std-reaktion__knopf', type: 'button', role: 'radio', 'aria-label': emoji, 'data-wert': emoji,
    onclick: (e) => waehlen(e.currentTarget),
  }, [el('span', { 'aria-hidden': 'true', text: emoji })]));
  const gruppe = el('div', { class: 'std-reaktion', role: 'radiogroup', 'aria-label': 'Standardreaktion' }, knoepfe);
  const zeichne = () => knoepfe.forEach((k) => { const an = k.dataset.wert === standardReaktion(); k.setAttribute('aria-checked', String(an)); k.tabIndex = an ? 0 : -1; });
  const waehlen = (k) => { if (k.dataset.wert === standardReaktion()) return; standardSetzen(k.dataset.wert); haptik('tipp'); zeichne(); };
  gruppe.addEventListener('keydown', (e) => {
    const r = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!r) return;
    e.preventDefault();
    const n = knoepfe[(knoepfe.indexOf(document.activeElement) + r + knoepfe.length) % knoepfe.length];
    n.focus(); waehlen(n);
  });
  zeichne();

  const box = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id: 'konto-haptik' });
  box.checked = haptikAn();
  box.addEventListener('change', () => { haptikSetzen(box.checked); haptik('erfolg'); });

  const knopfBox = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id: 'konto-schulplaner-knopf' });
  knopfBox.checked = schulplanerKnopfAn();
  knopfBox.addEventListener('change', () => { schulplanerKnopfSetzen(knopfBox.checked); haptik('tipp'); });

  // „Testen“: spürbares Feedback auslösen und sagen, was dieses Gerät kann und was man bei „spüre nichts“ prüft
  const ergebnis = el('p', { class: 'verw-hilfe', 'aria-live': 'polite', hidden: true });
  const HILFE = {
    vibration: 'Dein Gerät vibriert über den Browser. Spürst du nichts: Prüfe, ob das Handy nicht stumm/im Energiesparmodus ist und ob die Touch-Vibration in den Android-Einstellungen (Ton & Vibration) an ist.',
    flaeche: 'iPhone/iPad: Es klickt, wenn du einen Knopf antippst (nicht aus dem Programm heraus). Dafür muss „Systemhaptik“ an sein (Einstellungen → Töne & Haptik). Probiere es an einem Knopf, z. B. diesem hier.',
    keine: 'Dieses Gerät (Computer) hat keine Vibration. Auf dem Handy funktioniert es.',
  };
  const testen = el('button', { class: 'btn', type: 'button', text: 'Feedback testen', onclick: () => {
    const art = haptikArt();
    ergebnis.hidden = false;
    if (!haptikAn()) { ergebnis.textContent = 'Spürbares Feedback ist ausgeschaltet. Schalte es oben ein.'; return; }
    haptik('erfolg');
    ergebnis.textContent = `Gesendet. ${HILFE[art]}`;
  } });

  return el('section', { class: 'verw-abschnitt' }, [
    el('h4', { text: 'Bedienung' }),
    el('p', { class: 'verw-hilfe', text: 'Standardreaktion: Doppelt auf eine Nachricht tippen (am Computer: doppelt klicken) reagiert damit – nochmal nimmt sie zurück.' }),
    gruppe,
    el('label', { class: 'schalter-zeile', for: 'konto-haptik' }, [
      el('span', { class: 'verw-zeile__text' }, [
        el('strong', { text: 'Spürbares Feedback' }),
        el('small', { text: 'Kurzes Vibrieren bzw. Klicken beim Tippen, Senden und Reagieren (auf dem iPhone beim Antippen von Knöpfen).' }),
      ]),
      box,
    ]),
    testen,
    ergebnis,
    el('label', { class: 'schalter-zeile', for: 'konto-schulplaner-knopf' }, [
      el('span', { class: 'verw-zeile__text' }, [
        el('strong', { text: 'Schulplaner-Knopf' }),
        el('small', { text: 'Glocken-Knopf unter der Kanalliste: der Schulplaner schickt dir eine Mitteilung, ein Tipp darauf öffnet ihn (Mitteilungen im Schulplaner müssen an sein; nur auf diesem Gerät).' }),
      ]),
      knopfBox,
    ]),
  ]);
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

  // „+“: alle Emojis (Blatt mit Suche, ui-emoji.js)
  const leiste = darfReagieren && el('div', { class: 'rmenue__leiste', role: 'group', 'aria-label': 'Reagieren' }, [
    ...schnellEmojis().map((e) => emojiKnopf(e)),
    el('button', {
      class: 'rmenue__emoji rmenue__plus', type: 'button', 'aria-label': 'Alle Emojis',
      onclick: () => {
        haptik('tipp');
        zu();
        emojiWaehler({ aktuell: meine, beiWahl: (emoji) => reagieren(msg.id, emoji) });
      },
    }, [icon('plus')]),
  ]);
  const oben = darfReagieren && el('div', { class: 'rmenue__oben' }, [leiste]);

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
