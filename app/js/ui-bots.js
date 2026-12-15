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

/** Termin (/event): Titel, Datum und Aufgaben – wer macht was. „Ich mach das“ übernimmt, nochmal tippen gibt ab. */
export function eventKnoten(msg) {
  const p = msg.payload ?? {};
  const optionen = Array.isArray(p.options) ? p.options : [];
  const max = Array.isArray(p.max) ? p.max : [];
  const alle = chat.zusagenVon(msg.id);
  const zeilen = optionen.map((text, i) => {
    const leute = alle.filter((z) => z.option === i).map((z) => z.user);
    const ich = leute.includes(chat.state.meId);
    const grenze = max[i] ?? null;
    const voll = grenze !== null && leute.length >= grenze;
    const namen = leute.map((u) => chat.person(u)?.display_name ?? 'Unbekannt');
    const zahl = grenze !== null ? `${leute.length} von ${grenze}` : String(leute.length);
    return el('li', { class: 'event__aufgabe' }, [
      el('div', { class: 'event__text' }, [
        el('strong', { text }),
        el('small', { class: 'event__namen', text: namen.length ? `${zahl} · ${namen.join(', ')}` : `${zahl} · noch niemand` }),
      ]),
      el('button', {
        class: `event__knopf${ich ? ' event__knopf--ich' : ''}`, type: 'button', 'aria-pressed': String(ich), disabled: voll && !ich,
        'aria-label': `${text}: ${ich ? 'abgeben' : voll ? 'schon voll' : 'ich mach das'}`,
        text: ich ? 'Abgeben' : voll ? 'Voll' : 'Ich mach das',
        onclick: async () => {
          haptik('tipp');
          try { await chat.aufgabeUmschalten(msg, i); } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
        },
      }),
    ]);
  });
  const von = chat.person(p.by)?.display_name;
  return el('div', { class: 'umfrage event' }, [
    el('small', { class: 'event__art', text: p.datum ? `Termin · ${p.datum}` : 'Termin' }),
    el('strong', { class: 'umfrage__frage', text: p.question ?? msg.body ?? 'Termin' }),
    el('ul', { class: 'event__liste', 'aria-label': 'Aufgaben' }, zeilen),
    el('small', { class: 'umfrage__meta', text: `Wer macht was${von ? ` · von ${von}` : ''}` }),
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
        // pointerdown + preventDefault: das Feld behält den Fokus (die Tastatur bleibt offen)
        onpointerdown: (e) => { e.preventDefault(); waehlen(b); },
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
    // „/“ am Anfang: Befehle; sonst „@Name“ an der Schreibmarke: Personen
    eintraege = !aktiv() ? [] : /^\s*\//.test(feld.value) ? chat.botVorschlaege(feld.value) : chat.erwaehnungVorschlaege(feld.value, feld.selectionStart ?? feld.value.length);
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
