// Alle Emojis zum Reagieren: Blatt mit Suche (deutsche Suchwörter), Kategorie-Reitern und „Zuletzt benutzt“.
// Die Liste (app/js/emoji-daten.js, ~130 KB) wird erst beim ersten Öffnen geladen. „Zuletzt benutzt“ bleibt nur auf diesem Gerät.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { blatt } from './ui.js';
import { el, haptik, leeren } from './util.js';

const ZULETZT_KEY = 'kf_emoji_zuletzt';
const ZULETZT_MAX = 16;
const SYMBOL = ['😀', '👋', null, '🐶', '🍕', '🚗', '⚽', '💡', '❤️', '🏳️'];

export function zuletzt() {
  try { const l = JSON.parse(localStorage.getItem(ZULETZT_KEY) ?? '[]'); return Array.isArray(l) ? l.filter((e) => typeof e === 'string').slice(0, ZULETZT_MAX) : []; } catch { return []; }
}
export function merken(emoji) {
  try { localStorage.setItem(ZULETZT_KEY, JSON.stringify([emoji, ...zuletzt().filter((e) => e !== emoji)].slice(0, ZULETZT_MAX))); } catch { /* egal */ }
}

let daten = null;
const laden = () => (daten ??= import('./emoji-daten.js'));

/** Blatt mit allen Emojis öffnen; beiWahl(emoji) nach dem Antippen. aktuell = meine bisherige Reaktion (markiert). */
export async function emojiWaehler({ beiWahl, aktuell = null, titel = 'Reagieren' }) {
  const such = el('input', { class: 'feld emoji-wahl__suche', type: 'search', placeholder: 'Emoji suchen (z. B. lachen, Herz, Pizza)', 'aria-label': 'Emoji suchen', autocomplete: 'off', enterkeyhint: 'search' });
  const reiter = el('div', { class: 'emoji-wahl__reiter', role: 'tablist', 'aria-label': 'Kategorien' });
  const liste = el('div', { class: 'emoji-wahl__liste', 'aria-busy': 'true' }, [el('p', { class: 'leer-hinweis', text: 'Emojis werden geladen …' })]);
  let zu = null;
  const knopf = (emoji, name) => el('button', {
    class: `emoji-wahl__emoji${emoji === aktuell ? ' emoji-wahl__emoji--an' : ''}`, type: 'button', 'aria-label': name ? `${emoji} ${name}` : emoji, title: name ?? emoji,
    'aria-pressed': String(emoji === aktuell),
    onclick: () => { haptik('tipp'); merken(emoji); zu?.(); beiWahl(emoji); },
  }, [el('span', { 'aria-hidden': 'true', text: emoji })]);
  const abschnitt = (id, name, emojis) => el('section', { class: 'emoji-wahl__gruppe', 'data-gruppe': id, 'aria-label': name }, [
    el('h3', { class: 'emoji-wahl__titel', text: name }),
    el('div', { class: 'emoji-wahl__gitter' }, emojis),
  ]);

  zu = blatt([el('h2', { text: titel }), reiter, such, liste], { klasse: 'blatt--hoch blatt--emoji' });

  let GRUPPEN, EMOJIS;
  try { ({ GRUPPEN, EMOJIS } = await laden()); } catch {
    leeren(liste).append(el('p', { class: 'leer-hinweis', text: 'Die Emoji-Liste konnte nicht geladen werden.' }));
    return zu;
  }
  const name = new Map(EMOJIS.map(([e, , s]) => [e, s.split(' ')[0]]));

  function zeichneAlle() {
    const teile = [];
    const zl = zuletzt();
    if (zl.length) teile.push(abschnitt('zuletzt', 'Zuletzt benutzt', zl.map((e) => knopf(e, name.get(e)))));
    GRUPPEN.forEach((g, i) => {
      if (!g) return;
      teile.push(abschnitt(String(i), g, EMOJIS.filter((x) => x[1] === i).map(([e, , s]) => knopf(e, s.split(' ')[0]))));
    });
    leeren(liste).append(...teile);
    liste.removeAttribute('aria-busy');
  }
  function zeichneSuche(text) {
    const woerter = text.toLowerCase().split(/\s+/).filter(Boolean);
    const treffer = EMOJIS.filter(([e, , s]) => e === text.trim() || woerter.every((w) => s.includes(w))).slice(0, 240);
    leeren(liste).append(treffer.length
      ? abschnitt('suche', `${treffer.length}${treffer.length === 240 ? '+' : ''} Treffer`, treffer.map(([e, , s]) => knopf(e, s.split(' ')[0])))
      : el('p', { class: 'leer-hinweis', text: 'Kein Emoji gefunden.' }));
  }

  // Reiter: springt zur Kategorie; beim Scrollen wird der passende Reiter markiert
  GRUPPEN.forEach((g, i) => {
    if (!g) return;
    reiter.append(el('button', {
      class: 'emoji-wahl__reiter-knopf', type: 'button', role: 'tab', 'aria-selected': 'false', 'aria-label': g, title: g, 'data-ziel': String(i),
      onclick: () => {
        haptik('tipp');
        if (such.value) { such.value = ''; zeichneAlle(); }
        liste.querySelector(`[data-gruppe="${i}"]`)?.scrollIntoView({ block: 'start' });
      },
    }, [el('span', { 'aria-hidden': 'true', text: SYMBOL[i] })]));
  });
  const markieren = () => {
    const oben = liste.getBoundingClientRect().top + 8;
    let aktiv = null;
    for (const s of liste.querySelectorAll('.emoji-wahl__gruppe')) if (s.getBoundingClientRect().top <= oben) aktiv = s.dataset.gruppe;
    for (const k of reiter.children) k.setAttribute('aria-selected', String(k.dataset.ziel === (aktiv ?? '0')));
  };
  liste.addEventListener('scroll', markieren, { passive: true });
  such.addEventListener('input', () => { if (such.value.trim()) zeichneSuche(such.value); else { zeichneAlle(); markieren(); } });

  zeichneAlle();
  markieren();
  return zu;
}
