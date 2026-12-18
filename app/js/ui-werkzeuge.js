// Werkzeuge am Chat: Gedrückthalten (Aktionsblatt auf dem Handy), Angepinnte Nachrichten, Suche im Kanal, Weiterleiten.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { blatt } from './ui.js';
import { icon, kanalIcon } from './icons.js';
import { el, haptik, leeren, toast } from './util.js';

const hm = (iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

const HALTEN_MS = 450;   // so lange gedrückt = Aktionen
const WEG_PX = 10;       // mehr Bewegung = Scrollen/Wischen, kein Halten

/**
 * Nach dem Halten erscheint das Blatt unter dem Finger; das Loslassen darf dort keinen Knopf „antippen“.
 * Deshalb wird der nächste Klick im ganzen Dokument verschluckt (spätestens nach 1 Sekunde wieder frei).
 */
function klickSchlucken() {
  const weg = () => { document.removeEventListener('click', fang, true); clearTimeout(t); };
  const fang = (e) => { if (e.target.closest?.('[data-haptik]')) return; e.stopImmediatePropagation(); e.preventDefault(); weg(); };
  const t = setTimeout(weg, 1000);
  document.addEventListener('click', fang, true);
}

/**
 * Gedrückthalten für Touch und Stift: ruft `fn` nach kurzem Halten auf. Maus und Tastatur nutzen weiter den Klick.
 * Folgt auf ein Halten das „click“, wird es unterdrückt (`halteKlick`); Links, Knöpfe und Felder in der Blase bleiben normal bedienbar.
 */
export function halten(knoten, fn) {
  let timer = 0;
  let start = null;
  let ausgeloest = false;
  const stopp = () => { clearTimeout(timer); timer = 0; start = null; };
  knoten.addEventListener('pointerdown', (e) => {
    ausgeloest = false; // jedes neue Drücken (auch auf einen Knopf in der Blase) gibt den Klick wieder frei
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    if (e.target.closest?.('a, button, input, textarea, video, [role="slider"], .faden, .umfrage')) return;
    start = { x: e.clientX, y: e.clientY, id: e.pointerId };
    clearTimeout(timer);
    timer = setTimeout(() => { timer = 0; ausgeloest = true; haptik('tipp'); klickSchlucken(); fn(); }, HALTEN_MS);
  });
  knoten.addEventListener('pointermove', (e) => {
    if (start && e.pointerId === start.id && Math.hypot(e.clientX - start.x, e.clientY - start.y) > WEG_PX) stopp();
  });
  // Nur das Ende des eigenen Fingers bricht ab (eine Maus, die nebenbei die Blase verlässt, soll das Halten nicht stören)
  for (const art of ['pointerup', 'pointercancel']) knoten.addEventListener(art, (e) => { if (start && e.pointerId === start.id) stopp(); });
  // Auf Touch/Stift gibt es kein Antippen-Öffnen mehr; ein Klick direkt nach dem Halten wird ebenfalls geschluckt.
  knoten.addEventListener('click', (e) => {
    if (ausgeloest) { ausgeloest = false; e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
  // Langes Drücken löst auf Android ein Kontextmenü aus, das hier nicht erwünscht ist
  knoten.addEventListener('contextmenu', (e) => { if (e.pointerType !== 'mouse' && (timer || ausgeloest || matchMedia('(pointer: coarse)').matches)) e.preventDefault(); });
}
/** Wurde der Klick von Touch/Stift ausgelöst? Dann soll er nicht mehr das Aktionsblatt öffnen (das macht das Gedrückthalten). */
// Safari (iPhone/iPad) liefert beim Klick nicht immer pointerType mit → die Art der letzten Berührung/des letzten Drückens merken.
let letzteArt = { typ: '', zeit: 0 };
addEventListener('touchstart', () => { letzteArt = { typ: 'touch', zeit: Date.now() }; }, { capture: true, passive: true });
addEventListener('pointerdown', (e) => { letzteArt = { typ: e.pointerType || letzteArt.typ, zeit: Date.now() }; }, { capture: true, passive: true });
// Zuerst zählt, womit zuletzt wirklich gedrückt wurde: Safari auf dem iPhone meldet beim Klick nach einem Fingertipp
// oft pointerType „mouse“ – sonst würde einmal Tippen wie ein Mausklick das Menü öffnen.
export const klickIstTouch = (e) => ((letzteArt.typ === 'touch' || letzteArt.typ === 'pen') && Date.now() - letzteArt.zeit < 1500)
  || e.pointerType === 'touch' || e.pointerType === 'pen' || !!e.sourceCapabilities?.firesTouchEvents;

const kurz = (t, n = 120) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const absender = (m) => (m.bot_slug ? 'Klasse8TBot' : (chat.person(m.author_id)?.display_name ?? 'Unbekannt'));

function zeile(m, vorschau, beiWahl) {
  return el('button', { class: 'treffer', type: 'button', onclick: () => beiWahl(m) }, [
    el('span', { class: 'treffer__kopf' }, [el('strong', { text: absender(m) }), el('time', { datetime: m.created_at, text: `${new Date(m.created_at).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })}, ${hm(m.created_at)}` })]),
    el('span', { class: 'treffer__text', text: vorschau(m) }),
  ]);
}

/** Angepinnte Nachrichten des Kanals; Antippen springt zur Nachricht. */
export async function angepinntBlatt(kanal, vorschau, springe, loesen) {
  const liste = el('div', { class: 'treffer-liste', role: 'list' }, [el('p', { class: 'treffer-leer', text: 'Lädt …' })]);
  const zu = blatt([el('h2', { text: 'Angepinnt' }), liste, el('button', { class: 'btn btn--voll', type: 'button', text: 'Schließen', onclick: () => zu() })]);
  try {
    const msgs = await chat.ladeAngepinnte(kanal.id);
    leeren(liste);
    if (!msgs.length) liste.append(el('p', { class: 'treffer-leer', text: 'Noch nichts angepinnt.' }));
    for (const m of msgs) {
      liste.append(el('div', { class: 'treffer-zeile', role: 'listitem' }, [
        zeile(m, vorschau, (x) => { zu(); springe(x.id); }),
        chat.darfAnpinnen() && el('button', {
          class: 'knopf-klein', type: 'button', 'aria-label': 'Nicht mehr anpinnen', title: 'Lösen',
          onclick: async (e) => { e.currentTarget.disabled = true; try { await loesen(m); haptik('erfolg'); zu(); } catch (err) { toast(err.message, 'fehler'); e.currentTarget.disabled = false; } },
        }, [icon('schliessen')]),
      ]));
    }
  } catch { leeren(liste).append(el('p', { class: 'treffer-leer', text: 'Das hat nicht geklappt.' })); }
}

/** Suche in einem Kanal: Text eingeben, Treffer antippen springt zur Nachricht. */
export function suchBlatt(kanal, vorschau, springe) {
  const feld = el('input', { class: 'event__feld suche__feld', type: 'search', placeholder: `In ${kanal.is_announcement ? '' : '#'}${kanal.name} suchen …`, 'aria-label': 'Suchbegriff', autocomplete: 'off', enterkeyhint: 'search', maxlength: '60' });
  const liste = el('div', { class: 'treffer-liste', role: 'list', 'aria-live': 'polite' }, [el('p', { class: 'treffer-leer', text: 'Mindestens 2 Buchstaben.' })]);
  const zu = blatt([el('h2', { text: 'Suchen' }), feld, liste, el('button', { class: 'btn btn--voll', type: 'button', text: 'Schließen', onclick: () => zu() })], { klasse: 'blatt--suche' });
  let timer = 0;
  let nr = 0;
  async function los() {
    const mein = ++nr;
    const t = feld.value.trim();
    if (t.length < 2) { leeren(liste).append(el('p', { class: 'treffer-leer', text: 'Mindestens 2 Buchstaben.' })); return; }
    try {
      const r = await chat.suchen(kanal.id, t);
      if (mein !== nr) return;
      leeren(liste);
      if (!r.length) liste.append(el('p', { class: 'treffer-leer', text: 'Nichts gefunden.' }));
      for (const m of r) liste.append(el('div', { role: 'listitem' }, [zeile(m, vorschau, (x) => { zu(); springe(x.id); })]));
    } catch (e) { if (mein === nr) leeren(liste).append(el('p', { class: 'treffer-leer', text: e.message })); }
  }
  feld.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(los, 250); });
  feld.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); los(); } });
  setTimeout(() => feld.focus(), 60);
}

/** Textnachricht in einen anderen Kanal schicken, in dem ich schreiben darf. */
export function weiterleitenBlatt(msg) {
  const ziele = chat.state.kanaele.filter((k) => chat.darfSchreiben(k));
  const zu = blatt([
    el('h2', { text: 'Weiterleiten an …' }),
    ...ziele.map((k) => el('button', {
      class: 'btn btn--voll btn--links', type: 'button',
      onclick: async (e) => {
        e.currentTarget.disabled = true;
        try { await chat.weiterleiten(msg, k.id); haptik('erfolg'); toast(`Weitergeleitet an ${k.is_announcement ? '' : '#'}${k.name}.`, 'ok'); zu(); } catch (err) { haptik('fehler'); toast(err.message, 'fehler'); e.currentTarget.disabled = false; }
      },
    }, [el('span', { class: 'kachel', 'aria-hidden': 'true' }, [kanalIcon(k)]), k.name])),
    !ziele.length && el('p', { class: 'treffer-leer', text: 'Du darfst in keinem Kanal schreiben.' }),
    el('button', { class: 'btn btn--voll', type: 'button', text: 'Abbrechen', onclick: () => zu() }),
  ].filter(Boolean));
}

// ---- Link-Vorschau: Karte unter dem Text mit Titel und Beschreibung (die Seite ruft die Funktion „linkvorschau“ ab, nicht dein Gerät)
/** Erste Webadresse im Text (ohne Satzzeichen am Ende) oder null. */
export function ersterLink(text) {
  const m = /https?:\/\/[^\s<>"]+/i.exec(text ?? '');
  if (!m) return null;
  const url = m[0].replace(/[.,;:!?)\]]+$/, '');
  try { return new URL(url).href; } catch { return null; }
}
export function vorschauKarte(text) {
  const url = ersterLink(text);
  if (!url) return null;
  const z = chat.linkVorschau(url);
  const halter = el('div', { class: 'vorschau', hidden: true });
  const fuellen = () => {
    const d = z.daten;
    if (!d) return;
    const v = halter.closest('.verlauf');
    const warUnten = v ? v.scrollHeight - v.scrollTop - v.clientHeight < 80 : false;
    let host = '';
    try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* bleibt leer */ }
    halter.append(el('a', { class: 'vorschau__karte', href: url, target: '_blank', rel: 'noopener noreferrer nofollow', onclick: (e) => e.stopPropagation() }, [
      el('small', { class: 'vorschau__seite', text: d.seite || host }),
      d.titel && el('strong', { class: 'vorschau__titel', text: d.titel }),
      d.beschreibung && el('span', { class: 'vorschau__text', text: d.beschreibung }),
    ].filter(Boolean)));
    halter.hidden = false;
    if (warUnten && v) v.scrollTop = v.scrollHeight;
  };
  if (z.fertig) fuellen(); else z.warten.then(() => { if (halter.isConnected) fuellen(); });
  if (z.fertig && z.daten) halter.hidden = false;
  return halter;
}
