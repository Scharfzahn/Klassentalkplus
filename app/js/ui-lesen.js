// Lesebestätigungen in der Oberfläche:
//  * eigene Nachrichten in normalen Kanälen: ein Haken = gesendet, zwei Haken = gelesen (farbig, wenn alle teilenden gelesen haben)
//  * Ankündigungskanäle: "12 von 25 gelesen" unter jeder Nachricht; Namen nur für Autor und Moderation
//  * Schalter "Lesebestätigung teilen" im Konto-Blatt
// Haken und Zähler werden direkt am Element nachgeführt (kein Neuzeichnen des Verlaufs).
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import * as lesen from './lesen.js';
import { icon } from './icons.js';
import { avatarMitStatus } from './ui-status.js';
import { blatt } from './ui.js';
import { el, haptik, leeren, toast } from './util.js';

const AUFFRISCHEN_MS = 20_000;

const zeit = (iso) => {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? `${hm} Uhr` : `${d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })}, ${hm} Uhr`;
};
const personen = (n) => `${n} ${n === 1 ? 'Person' : 'Personen'}`;

// ---------------------------------------------------------------- Haken (normale Kanäle)
function hakenFuellen(n, msg, kanal) {
  const s = lesen.hakenStand(msg, kanal);
  const insgesamt = s.gelesen.length + s.offen.length;
  const text = s.alle ? 'Von allen gelesen' : s.stufe === 2 ? `Von ${s.gelesen.length} von ${insgesamt} gelesen` : 'Gesendet';
  leeren(n).append(icon(s.stufe === 2 ? 'haken2' : 'haken'));
  n.dataset.stufe = String(s.stufe);
  n.classList.toggle('haken--zwei', s.stufe === 2);
  n.classList.toggle('haken--alle', s.alle);
  n.setAttribute('aria-label', text);
  n.title = `${text} – antippen für Details`;
}

/** Haken für eine eigene Nachricht (null, wo er nicht hingehört). */
export function hakenKnoten(msg, kanal) {
  if (kanal.is_announcement || msg.deleted_at || msg.author_id !== chat.state.meId) return null;
  const n = el('span', {
    class: 'haken', role: 'img', 'data-haken': msg.id,
    onclick: (e) => { e.stopPropagation(); haptik('tipp'); lesenBlatt(msg, kanal); },
  });
  hakenFuellen(n, msg, kanal);
  return n;
}

// ---------------------------------------------------------------- Zähler (Ankündigungskanäle)
function zaehlerFuellen(n, msg) {
  const z = lesen.zahl(msg.id);
  n.textContent = z ? `${z.gelesen} von ${z.gesamt} gelesen` : 'gelesen …';
  n.classList.toggle('lese-stand--leer', !z);
}

/** "12 von 25 gelesen" unter einer Ankündigung (null in normalen Kanälen). */
export function zaehlerKnoten(msg, kanal) {
  if (!kanal.is_announcement || msg.deleted_at) return null;
  const tippbar = lesen.darfNamenSehen(msg);
  const n = el('div', {
    class: `lese-stand${tippbar ? ' lese-stand--tippbar' : ''}`, 'data-zaehler': msg.id,
    onclick: tippbar ? (e) => { e.stopPropagation(); haptik('tipp'); lesenBlatt(msg, kanal); } : null,
  });
  zaehlerFuellen(n, msg);
  return n;
}

/** Eintrag für das Aktionsblatt einer Nachricht (Tastatur und Screenreader erreichen so die Details). */
export function lesenAktion(msg, kanal) {
  if (msg.deleted_at) return null;
  if (kanal.is_announcement) {
    return lesen.darfNamenSehen(msg) ? { text: 'Wer hat gelesen?', symbol: icon('auge'), ton: 'var(--violett)', tu: () => lesenBlatt(msg, kanal) } : null;
  }
  return { text: 'Gelesen von …', symbol: icon('haken2'), ton: 'var(--violett)', tu: () => lesenBlatt(msg, kanal) };
}

/** Haken und Zähler unter `wurzel` auf den aktuellen Stand bringen. */
export function lesenAktualisieren(wurzel, kanal) {
  wurzel.querySelectorAll('[data-haken]').forEach((n) => { const m = chat.state.index.get(n.dataset.haken); if (m) hakenFuellen(n, m, kanal); });
  wurzel.querySelectorAll('[data-zaehler]').forEach((n) => { const m = chat.state.index.get(n.dataset.zaehler); if (m) zaehlerFuellen(n, m); });
}

// ---------------------------------------------------------------- Welche Nachricht gilt als gelesen?
/** Die unterste Nachricht, die zu mindestens 60 % im sichtbaren Bereich liegt (oder die Hälfte des Bereichs füllt). */
export function letzteSichtbare(verlaufEl) {
  const r = verlaufEl.getBoundingClientRect();
  let letzte = null;
  for (const n of verlaufEl.querySelectorAll('.nachricht[data-id]')) {
    const b = n.getBoundingClientRect();
    if (b.top >= r.bottom) break;
    const sichtbar = Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top);
    if (sichtbar >= Math.min(b.height, r.height) * 0.6) letzte = chat.state.index.get(n.dataset.id) ?? letzte;
  }
  return letzte;
}

// ---------------------------------------------------------------- Lebenslauf eines geöffneten Kanals
/**
 * Lesedaten für den geöffneten Kanal laden und aktuell halten.
 * Gibt { gezeichnet(), ende() } zurück: gezeichnet() nach jedem Neuzeichnen des Verlaufs, ende() beim Schließen.
 */
export function lesenStart(kanal, verlaufEl) {
  let aktiv = true;
  const sichtbareIds = () => {
    const r = verlaufEl.getBoundingClientRect();
    return [...verlaufEl.querySelectorAll('[data-zaehler]')].filter((n) => { const b = n.getBoundingClientRect(); return b.bottom > r.top - 200 && b.top < r.bottom + 200; }).map((n) => n.dataset.zaehler);
  };
  const aufZaehler = () => {
    if (!aktiv) return;
    const fehlend = [...verlaufEl.querySelectorAll('[data-zaehler]')].map((n) => n.dataset.zaehler).filter((id) => !lesen.zahl(id));
    if (fehlend.length) lesen.ladeZahlen(fehlend);
  };
  const abo = lesen.beobachten(() => { if (aktiv) lesenAktualisieren(verlaufEl, kanal); });
  let timer = null;
  if (kanal.is_announcement) {
    aufZaehler();
    // Wer nicht Autor/Moderation ist, bekommt keine Live-Ereignisse (die Datenbank filtert sie) → regelmäßig nachfragen
    timer = setInterval(() => { if (document.visibilityState === 'visible') lesen.ladeZahlen(sichtbareIds()); }, AUFFRISCHEN_MS);
  } else {
    lesen.ladeZeiger(kanal.id);
  }
  return {
    gezeichnet() { if (kanal.is_announcement) aufZaehler(); },
    ende() { aktiv = false; abo(); clearInterval(timer); },
  };
}

// ---------------------------------------------------------------- Blatt "Gelesen von"
function personZeile(p, text, i) {
  return el('li', { class: 'leser', style: { '--i': Math.min(i, 14) }, 'aria-label': `${p.display_name}${text ? `, ${text}` : ''}` }, [
    avatarMitStatus(p.id ?? p.user_id, p.display_name, 'avatar--klein'),
    el('span', { class: 'leser__text', 'aria-hidden': 'true' }, [el('strong', { text: p.display_name }), text && el('small', { text })]),
  ]);
}

export function lesenBlatt(msg, kanal) {
  const inhalt = el('div', { class: 'leser-blatt', 'aria-live': 'polite' });
  const abos = [];
  const zu = blatt([
    el('h2', { text: kanal.is_announcement ? 'Wer hat gelesen?' : 'Gelesen von' }),
    inhalt,
    el('button', { class: 'btn btn--voll', type: 'button', text: 'Schließen', onclick: () => zu() }),
  ], { klasse: 'blatt--hoch', beiSchliessen: () => abos.forEach((f) => f()) });
  (kanal.is_announcement ? ankuendigung : normal)();

  // -- normale Kanäle
  function normal() {
    const zeichne = () => {
      const s = lesen.hakenStand(msg, kanal);
      leeren(inhalt);
      if (!s.teile) {
        inhalt.append(el('p', { class: 'leser__hinweis', text: 'Du teilst deine Lesebestätigung nicht – darum siehst du auch bei anderen nicht, wer gelesen hat. Im Konto kannst du das ändern.' }));
        return;
      }
      if (!lesen.zeigerGeladen(kanal.id)) { inhalt.append(el('div', { class: 'laden-klein' }, [el('div', { class: 'kringel' })])); return; }
      let i = 0;
      if (s.gelesen.length) {
        inhalt.append(el('h3', { class: 'leser__titel', text: `Gelesen · ${s.gelesen.length}` }), el('ul', { class: 'leser-liste' }, s.gelesen.map((p) => personZeile(p, '', i++))));
      } else {
        inhalt.append(el('p', { class: 'leser__leer', text: 'Noch niemand hat gelesen.' }));
      }
      if (s.offen.length) {
        inhalt.append(el('h3', { class: 'leser__titel', text: `Noch nicht gelesen · ${s.offen.length}` }), el('ul', { class: 'leser-liste leser-liste--leise' }, s.offen.map((p) => personZeile(p, '', i++))));
      }
      if (s.ohneBestaetigung) {
        inhalt.append(el('p', { class: 'leser__hinweis', text: `${personen(s.ohneBestaetigung)} ohne Bestätigung (teilen sie nicht).` }));
      }
    };
    abos.push(lesen.beobachten(zeichne), chat.beobachten((art) => { if (art === 'leute') zeichne(); }));
    zeichne();
    if (!lesen.zeigerGeladen(kanal.id)) lesen.ladeZeiger(kanal.id);
  }

  // -- Ankündigungen: Namen und Uhrzeit (nur Autor und Moderation)
  function ankuendigung() {
    let lauf = 0;
    const laden = async () => {
      const meins = ++lauf;
      try {
        const liste = await lesen.leser(msg.id);
        if (meins !== lauf) return;
        const z = lesen.zahl(msg.id);
        leeren(inhalt);
        if (z) inhalt.append(el('p', { class: 'leser__hinweis', text: `${z.gelesen} von ${z.gesamt} gelesen` }));
        if (!liste.length) { inhalt.append(el('p', { class: 'leser__leer', text: 'Noch niemand hat gelesen.' })); return; }
        inhalt.append(el('ul', { class: 'leser-liste' }, liste.map((r, i) => personZeile({ id: r.user_id, display_name: r.display_name }, zeit(r.read_at), i))));
      } catch (e) {
        if (meins !== lauf) return;
        leeren(inhalt).append(el('p', { class: 'leser__hinweis', role: 'alert', text: e.message }));
      }
    };
    inhalt.append(el('div', { class: 'laden-klein' }, [el('div', { class: 'kringel' })]));
    abos.push(lesen.beobachten((art, d) => { if (art === 'zahlen' && d?.mid === msg.id) laden(); }));
    lesen.ladeZahl(msg.id);
    laden();
  }
}

// ---------------------------------------------------------------- Schalter im Konto-Blatt
export function lesenSchalter() {
  const box = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id: 'konto-lesen' });
  box.checked = chat.ich()?.share_read_receipts !== false;
  box.addEventListener('change', async () => {
    const an = box.checked;
    box.disabled = true;
    haptik('tipp');
    try {
      await lesen.teilenSetzen(an);
      haptik('erfolg');
    } catch (e) {
      box.checked = !an;
      haptik('fehler');
      toast(e.message, 'fehler');
    }
    box.disabled = false;
  });
  return el('section', { class: 'verw-abschnitt' }, [
    el('h4', { text: 'Privatsphäre' }),
    el('label', { class: 'schalter-zeile', for: 'konto-lesen' }, [
      el('span', { class: 'verw-zeile__text' }, [
        el('strong', { text: 'Lesebestätigung teilen' }),
        el('small', { text: 'Andere sehen zwei Haken, wenn du gelesen hast. Wenn du es ausschaltest, siehst du es auch bei anderen nicht. Ankündigungen sind ausgenommen: Dort zählt immer „gelesen“.' }),
      ]),
      box,
    ]),
  ]);
}
