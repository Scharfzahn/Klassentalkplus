// Bots: Umfrage-Nachrichten (Antworten mit Balken, Abstimmen) und die private Antwort auf einen Befehl.
// Die Befehle selbst führt die Edge Function "bot" aus (chat.befehl); Bot-Nachrichten kommen per Echtzeit.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { blatt } from './ui.js';
import { el, haptik, toast } from './util.js';

/** Umfrage: Frage, Antworten als Knöpfe mit Balken (Anteil der Stimmen), eigene Wahl hervorgehoben. */
export function umfrageKnoten(msg) {
  const p = msg.payload ?? {};
  const optionen = Array.isArray(p.options) ? p.options : [];
  const tally = msg.tally ?? {};
  const zahl = (i) => Number(tally[String(i)] ?? 0);
  const summe = optionen.reduce((n, _, i) => n + zahl(i), 0);
  const meine = chat.meineStimme(msg.id);
  const knoepfe = optionen.map((text, i) => {
    const n = zahl(i);
    const anteil = summe ? Math.round((n * 100) / summe) : 0;
    return el('button', {
      class: `umfrage__opt${meine === i ? ' umfrage__opt--meine' : ''}`, type: 'button', 'aria-pressed': String(meine === i),
      'aria-label': `${text}: ${n} ${n === 1 ? 'Stimme' : 'Stimmen'}${meine === i ? ', deine Wahl' : ''}`,
      onclick: async () => {
        haptik('tipp');
        try { await chat.abstimmen(msg, i); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
      },
    }, [
      el('span', { class: 'umfrage__balken', 'aria-hidden': 'true', style: { '--anteil': `${anteil}%` } }),
      el('span', { class: 'umfrage__text', text }),
      el('span', { class: 'umfrage__zahl', 'aria-hidden': 'true', text: p.anonymous ? `${anteil} %` : `${n}` }),
    ]);
  });
  const von = chat.person(p.by)?.display_name;
  return el('div', { class: 'umfrage' }, [
    el('strong', { class: 'umfrage__frage', text: p.question ?? msg.body ?? 'Umfrage' }),
    el('div', { class: 'umfrage__liste', role: 'group', 'aria-label': 'Antworten' }, knoepfe),
    el('small', { class: 'umfrage__meta', text: `${summe} ${summe === 1 ? 'Stimme' : 'Stimmen'}${p.anonymous ? ' · anonym' : ''}${von ? ` · von ${von}` : ''} · nochmal tippen nimmt die Stimme zurück` }),
  ]);
}

/** Private Antwort auf einen Befehl (z. B. /hilfe): nur die Person selbst sieht sie. */
export function befehlAntwort(text) {
  blatt([
    el('h2', { text: 'Antwort vom Bot' }),
    ...text.split('\n').map((zeile) => el('p', { class: 'bot-antwort', text: zeile })),
  ]);
}
