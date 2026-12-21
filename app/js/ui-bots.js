// Bots: Umfrage-Nachrichten (Antworten mit Balken, Abstimmen) und die private Antwort auf einen Befehl.
// Die Befehle selbst führt die Edge Function "bot" aus (chat.befehl); Bot-Nachrichten kommen per Echtzeit.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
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

/** Termin (/event): Titel, Datum und Aufgaben – wer macht was. Die Liste lebt in WerMachtWas; „Ich mach das“ trägt dort ein. */
const eintragEntwuerfe = new Map(); // Nachricht-ID → angefangener Text im Eintragsfeld (überlebt das Neuzeichnen)

/** Eintragliste (/event ohne Aufgaben): alle schreiben auf, was sie mitbringen; Name und ✓ dahinter, eigene Einträge löschbar. */
function eintragslisteKnoten(msg) {
  const p = msg.payload ?? {};
  const stand = chat.terminStand(msg.id);
  const eintraege = stand?.eintraege ?? [];
  const zeilen = eintraege.map((e) => el('li', { class: 'event__aufgabe' }, [
    el('div', { class: 'event__text' }, [
      el('strong', { text: e.what }),
      el('small', { class: 'event__namen' }, [el('span', { class: 'event__name' }, [e.name, e.verified ? el('span', { class: 'event__haken', title: 'Über den Schulplaner bestätigt', 'aria-label': 'bestätigt', text: ' ✓' }) : null])]),
    ]),
    e.ich ? el('button', {
      class: 'event__knopf event__knopf--ich', type: 'button', 'aria-label': `${e.what} entfernen`, text: 'Entfernen',
      onclick: async (ev) => {
        const knopf = ev.currentTarget;
        haptik('tipp');
        knopf.disabled = true;
        try { await chat.eintragEntfernen(msg, e.id); } catch (err) { haptik('fehler'); toast(err.message, 'fehler'); knopf.disabled = false; }
      },
    }) : null,
  ]));
  const feld = el('input', {
    class: 'event__feld', type: 'text', maxlength: '100', placeholder: 'Was bringst du mit?', 'aria-label': 'Was bringst du mit?',
    'data-eintrag-feld': msg.id, autocomplete: 'off', enterkeyhint: 'send', value: eintragEntwuerfe.get(msg.id) ?? '',
    oninput: () => eintragEntwuerfe.set(msg.id, feld.value),
  });
  const knopf = el('button', { class: 'event__knopf', type: 'button', text: 'Eintragen', disabled: !stand || stand.geloescht });
  let laeuft = false;
  async function eintragen() {
    const text = feld.value.replace(/\s+/g, ' ').trim();
    if (!text || laeuft) return;
    laeuft = true;
    knopf.disabled = true;
    haptik('tipp');
    eintragEntwuerfe.delete(msg.id); // vorher löschen: beim Neuzeichnen soll das Feld schon leer sein
    try {
      await chat.eintragHinzufuegen(msg, text);
    } catch (err) { eintragEntwuerfe.set(msg.id, text); feld.value = text; haptik('fehler'); toast(err.message, 'fehler'); laeuft = false; knopf.disabled = false; }
  }
  knopf.addEventListener('click', eintragen);
  feld.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); eintragen(); } });
  const von = chat.person(p.by)?.display_name;
  const url = typeof p.wmw?.url === 'string' && /^https:\/\//.test(p.wmw.url) ? p.wmw.url : null;
  return el('div', { class: 'umfrage event' }, [
    el('small', { class: 'event__art', text: p.datum ? `Liste · ${p.datum}` : 'Liste' }),
    el('strong', { class: 'umfrage__frage', text: p.question ?? msg.body ?? 'Liste' }),
    el('ul', { class: 'event__liste', 'aria-label': 'Einträge' }, zeilen.length ? zeilen : [el('li', { class: 'event__leer', text: stand ? 'Noch nichts eingetragen.' : 'Lädt …' })]),
    stand?.geloescht ? el('small', { class: 'umfrage__meta', text: 'Diese Liste gibt es nicht mehr.' }) : el('div', { class: 'event__eingabe' }, [feld, knopf]),
    el('small', { class: 'umfrage__meta' }, [
      `Wer bringt was mit${von ? ` · von ${von}` : ''}`,
      url ? ' · ' : null,
      url ? el('a', { class: 'link', href: url, target: '_blank', rel: 'noopener noreferrer', text: 'Zur Liste in WerMachtWas', onclick: (e) => e.stopPropagation() }) : null,
    ]),
  ]);
}

export function eventKnoten(msg) {
  if (msg.payload?.liste) return eintragslisteKnoten(msg);
  const p = msg.payload ?? {};
  const optionen = Array.isArray(p.options) ? p.options : [];
  const max = Array.isArray(p.max) ? p.max : [];
  const stand = chat.terminStand(msg.id);
  const zeilen = optionen.map((text, i) => {
    const leute = stand?.items?.[p.wmw?.items?.[i]] ?? [];
    const ich = leute.some((s) => s.ich);
    const grenze = max[i] ?? null;
    const voll = grenze !== null && leute.length >= grenze;
    const zahl = grenze !== null ? `${leute.length} von ${grenze}` : String(leute.length);
    const namen = leute.length
      ? leute.flatMap((s, k) => [k ? ', ' : '', el('span', { class: 'event__name' }, [s.name, s.verified ? el('span', { class: 'event__haken', title: 'Über den Schulplaner bestätigt', 'aria-label': 'bestätigt', text: ' ✓' }) : null])])
      : ['noch niemand'];
    return el('li', { class: 'event__aufgabe' }, [
      el('div', { class: 'event__text' }, [
        el('strong', { text }),
        el('small', { class: 'event__namen' }, [`${zahl} · `, ...namen]),
      ]),
      el('button', {
        class: `event__knopf${ich ? ' event__knopf--ich' : ''}`, type: 'button', 'aria-pressed': String(ich), disabled: !stand || (voll && !ich),
        'aria-label': `${text}: ${ich ? 'abgeben' : voll ? 'schon voll' : 'ich mach das'}`,
        text: ich ? 'Abgeben' : voll ? 'Voll' : 'Ich mach das',
        onclick: async (e) => {
          const knopf = e.currentTarget;
          haptik('tipp');
          knopf.disabled = true;
          try { await chat.aufgabeUmschalten(msg, i); } catch (err) { haptik('fehler'); toast(err.message, 'fehler'); knopf.disabled = false; }
        },
      }),
    ]);
  });
  const von = chat.person(p.by)?.display_name;
  const url = typeof p.wmw?.url === 'string' && /^https:\/\//.test(p.wmw.url) ? p.wmw.url : null;
  return el('div', { class: 'umfrage event' }, [
    el('small', { class: 'event__art', text: p.datum ? `Termin · ${p.datum}` : 'Termin' }),
    el('strong', { class: 'umfrage__frage', text: p.question ?? msg.body ?? 'Termin' }),
    el('ul', { class: 'event__liste', 'aria-label': 'Aufgaben' }, zeilen),
    el('small', { class: 'umfrage__meta' }, [
      `Wer macht was${von ? ` · von ${von}` : ''}`,
      url ? ' · ' : null,
      url ? el('a', { class: 'link', href: url, target: '_blank', rel: 'noopener noreferrer', text: 'Zur Liste in WerMachtWas', onclick: (e) => e.stopPropagation() }) : null,
    ]),
  ]);
}

/**
 * Vorschlagsliste beim Tippen von „/“ (Pfeiltasten, Enter/Tab übernehmen, Esc schließt; antippen geht auch).
 * `aktiv()` sagt, ob gerade Vorschläge erlaubt sind (nicht beim Bearbeiten). `aktualisieren()` nach jeder Änderung am Feld rufen.
 */
let zaehler = 0;
export function vorschlagsliste(feld, aktiv = () => true) {
  const id = `vorschlaege-${++zaehler}`;
  const liste = el('ul', { class: 'vorschlaege', role: 'listbox', id, 'aria-label': 'Vorschläge', hidden: true });
  let eintraege = [];
  let markiert = 0;
  let geschlossen = false; // per Esc zugeklappt, bis sich der Text ändert
  let letzterText = null;
  // Das Feld bleibt ein Textfeld (Rolle „Textfeld“ für Screenreader); die Liste hängt per aria-controls/-activedescendant daran.
  feld.setAttribute('aria-controls', id);
  feld.setAttribute('aria-haspopup', 'listbox');

  function zeichnen() {
    liste.replaceChildren();
    const offen = eintraege.length > 0 && !geschlossen;
    liste.hidden = !offen;
    if (!offen) { feld.removeAttribute('aria-activedescendant'); return; }
    eintraege.forEach((b, i) => {
      const o = el('li', {
        class: `vorschlag${i === markiert ? ' vorschlag--an' : ''}`, role: 'option', id: `${id}-${i}`, 'aria-selected': String(i === markiert),
        // pointerdown/mousedown + preventDefault: das Feld behält den Fokus (die Tastatur bleibt offen).
        // Gewählt wird erst beim Loslassen (click): sonst verschwindet die Liste unter dem Finger und der Tipp landet auf
        // dem, was darunter liegt (z. B. eine Nachricht) – das schloss auf dem Handy die Tastatur.
        onpointerdown: (e) => e.preventDefault(),
        onmousedown: (e) => e.preventDefault(),
        onclick: (e) => { e.preventDefault(); waehlen(b); },
      }, [
        el('strong', { class: 'vorschlag__befehl', text: b.titel }),
        el('span', { class: 'vorschlag__text', text: b.text }),
      ]);
      liste.append(o);
    });
    feld.setAttribute('aria-activedescendant', `${id}-${markiert}`);
  }

  function waehlen(b) {
    haptik('tipp');
    feld.value = b.einfuegen;
    const ziel = b.cursor ?? feld.value.length;
    feld.setSelectionRange(ziel, ziel); // vor „input“, damit die Liste mit der richtigen Schreibmarke neu entsteht
    feld.dispatchEvent(new Event('input'));
    feld.focus();
    feld.setSelectionRange(ziel, ziel);
  }

  function aktualisieren() {
    if (feld.value !== letzterText) { letzterText = feld.value; geschlossen = false; markiert = 0; }
    // „/“ am Anfang: Befehle; sonst „@Name“ (Personen) oder „#kanal“ (Kanäle) an der Schreibmarke
    const caret = feld.selectionStart ?? feld.value.length;
    eintraege = !aktiv() ? [] : /^\s*\//.test(feld.value) ? chat.botVorschlaege(feld.value) : (() => { const p = chat.erwaehnungVorschlaege(feld.value, caret); return p.length ? p : chat.kanalVorschlaege(feld.value, caret); })();
    if (markiert >= eintraege.length) markiert = 0;
    zeichnen();
  }

  // Capture: läuft vor dem Enter-zum-Senden-Handler des Feldes
  feld.addEventListener('keydown', (e) => {
    if (liste.hidden || e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      markiert = (markiert + (e.key === 'ArrowDown' ? 1 : eintraege.length - 1)) % eintraege.length;
      zeichnen();
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation(); geschlossen = true; zeichnen();
    } else if ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && !e.shiftKey)) {
      // Steht der Befehl (oder die Dauer) schon komplett da, sendet Enter (Tab ergänzt trotzdem).
      if (e.key === 'Enter' && eintraege.length === 1 && eintraege[0].sende) return;
      e.preventDefault(); e.stopPropagation();
      waehlen(eintraege[markiert]);
    }
  }, true);
  feld.addEventListener('keyup', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') aktualisieren(); });
  feld.addEventListener('blur', () => { geschlossen = true; zeichnen(); });
  feld.addEventListener('focus', () => { geschlossen = false; aktualisieren(); });

  return { liste, aktualisieren };
}
