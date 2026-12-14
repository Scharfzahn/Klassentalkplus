// Chat-Oberfläche: Kanalliste (links bzw. Startseite) und Verlauf mit Eingabe.
// Mobil: eine Ansicht nach der anderen; breit: beides nebeneinander.
// Alles wird als DOM gebaut (nie als HTML-Text) – Nachrichten können kein Skript einschleusen.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { aktionsBlatt, bestaetigen } from './ui.js';
import { verwaltungOeffnen } from './ui-admin.js';
import * as status from './status.js';
import { mitgliederKnopf, punkteAktualisieren, statusPunkt } from './ui-status.js';
import { hakenKnoten, lesenAktion, lesenStart, letzteSichtbare, zaehlerKnoten } from './ui-lesen.js';
import { wischen } from './ui-wischen.js';
import { icon, kanalIcon, kanalTon } from './icons.js';
import { alleStoppen, spielerAbgleichen, spracheEingabe, sprachPlayer, sprachText } from './ui-sprache.js';
import { el, farbeFuer, haptik, initiale, leeren, reduziert, toast } from './util.js';

const TITEL = 'KlassenTalk+';
const breit = () => matchMedia('(min-width: 860px)').matches;
const robust = (fn) => (...a) => { try { return fn(...a); } catch (e) { console.error(e); } };

// ---------------------------------------------------------------- Zeit und Text
const hm = (iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const tagSchluessel = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
function tagText(iso) {
  const d = new Date(iso);
  const heute = new Date();
  const gestern = new Date(heute.getTime() - 86_400_000);
  if (tagSchluessel(iso) === tagSchluessel(heute.toISOString())) return 'Heute';
  if (tagSchluessel(iso) === tagSchluessel(gestern.toISOString())) return 'Gestern';
  return d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== heute.getFullYear() && { year: 'numeric' }) });
}
const kurz = (t, n = 90) => (t.length > n ? `${t.slice(0, n).trimEnd()} …` : t).replace(/\s+/g, ' ');
/** Kurztext einer Nachricht für Zitate und Antwort-Banner (Sprachnachrichten haben keinen Text). */
const vorschau = (m, n) => (m.kind === 'voice' ? sprachText(m) : kurz(m.body ?? '', n));

const LINK = /\bhttps?:\/\/[^\s<>"']+/gi;
/** Text mit anklickbaren Links (nur http/https), sonst reiner Text. */
function textKnoten(text) {
  const teile = [];
  let ende = 0;
  for (const m of text.matchAll(LINK)) {
    teile.push(text.slice(ende, m.index));
    const url = m[0].replace(/[.,;:!?)\]]+$/, '');
    try {
      const u = new URL(url);
      teile.push(el('a', { class: 'link', href: u.href, target: '_blank', rel: 'noopener noreferrer nofollow', text: url, onclick: (e) => e.stopPropagation() }));
    } catch { teile.push(url); }
    teile.push(m[0].slice(url.length));
    ende = m.index + m[0].length;
  }
  teile.push(text.slice(ende));
  return teile;
}

const botName = (slug) => ({ wuerfel: 'Würfel', umfrage: 'Umfrage', hilfe: 'Hilfe' })[slug] ?? slug;
const autorName = (m) => (m.bot_slug ? botName(m.bot_slug) : (chat.person(m.author_id)?.display_name ?? 'Unbekannt'));

function avatar(id, name, klasse = '', bot = false) {
  return el('div', { class: `avatar avatar--klein ${klasse}`, style: { '--farbe': farbeFuer(id ?? name) }, 'aria-hidden': 'true' },
    [bot ? icon('roboter') : initiale(name), id && chat.person(id) && statusPunkt(id)]);
}

// ---------------------------------------------------------------- Hauptteil
/**
 * Baut die Chat-Oberfläche in `wurzel`.
 * @param {{ beiKonto: () => void }} opt
 */
export function chatStarten(wurzel, { beiKonto }) {
  const me = () => chat.ich();
  let kanal = null;                 // geöffneter Kanal
  let ansicht = null;               // Verweise auf Elemente des geöffneten Chats
  let abbau = [];                   // Aufräum-Funktionen für den geöffneten Chat

  // ---- Kanalliste (Seitenleiste)
  const listeEl = el('nav', { class: 'kanalliste', 'aria-label': 'Kanäle' });
  const bannerEl = el('div', { class: 'verbindung', role: 'status', hidden: true, text: 'Keine Verbindung – ich versuche es weiter …' });
  const verwaltungKnopf = el('button', {
    class: 'knopf-rund', type: 'button', 'aria-label': 'Verwaltung', hidden: true,
    onclick: () => { haptik('tipp'); verwaltungOeffnen(); },
  }, [icon('schild')]);
  const zeichneVerwaltungsknopf = () => { verwaltungKnopf.hidden = !chat.istModeration(); };
  const seite = el('aside', { class: 'seite' }, [
    el('header', { class: 'leiste' }, [
      el('h1', { class: 'leiste__titel', text: TITEL }),
      verwaltungKnopf,
      el('button', {
        class: 'avatar', type: 'button', style: { '--farbe': farbeFuer(chat.state.meId) },
        'aria-label': 'Mein Konto', text: initiale(me()?.display_name), onclick: () => { haptik('tipp'); beiKonto(); },
      }, [statusPunkt(chat.state.meId)]),
    ]),
    bannerEl,
    listeEl,
  ]);
  const haupt = el('section', { class: 'haupt', 'aria-live': 'off' });
  const huelle = el('div', { class: 'huelle-chat ansicht' }, [seite, haupt]);
  leeren(wurzel).append(huelle);

  function zeichneListe() {
    leeren(listeEl);
    if (!chat.state.kanaele.length) {
      listeEl.append(el('p', { class: 'leer-hinweis', text: 'Noch keine Kanäle sichtbar.' }));
    }
    chat.state.kanaele.forEach((k, i) => {
      const n = chat.state.ungelesen.get(k.id) ?? 0;
      listeEl.append(el('a', {
        class: `kanal${kanal?.id === k.id ? ' kanal--aktiv' : ''}${n ? ' kanal--neu' : ''}`,
        href: `#/k/${encodeURIComponent(k.name)}`, style: { '--i': Math.min(i, 12) },
        'aria-current': kanal?.id === k.id ? 'page' : null,
        onclick: () => haptik('tipp'),
      }, [
        el('span', { class: 'kanal__symbol', 'aria-hidden': 'true', style: { '--ton': kanalTon(k) } }, [kanalIcon(k)]),
        el('span', { class: 'kanal__text' }, [
          el('span', { class: 'kanal__name', text: k.name }),
          k.topic && el('span', { class: 'kanal__thema', text: k.topic }),
        ]),
        n > 0 && el('span', { class: 'plakette', 'aria-label': `${n} ungelesen`, text: n > 99 ? '99+' : String(n) }),
      ]));
    });
    const gesamt = [...chat.state.ungelesen.values()].reduce((a, b) => a + b, 0);
    document.title = gesamt ? `(${gesamt}) ${TITEL}` : TITEL;
  }

  function zeichneVerbindung() {
    bannerEl.hidden = navigator.onLine && chat.state.verbunden;
  }

  // ---- Chat öffnen / schließen
  function schliesseChat() {
    abbau.forEach((f) => f());
    abbau = [];
    ansicht = null;
    kanal = null;
    chat.setzeAktiv(null);
    leeren(haupt);
  }

  async function oeffne(k) {
    if (kanal?.id === k.id && ansicht) return;
    schliesseChat();
    kanal = k;
    chat.setzeAktiv(k.id);
    huelle.classList.add('huelle-chat--chat');
    zeichneListe();
    baueChat(k);
    try {
      await chat.ladeNachrichten(k.id);
    } catch (e) {
      if (kanal?.id !== k.id) return;
      leeren(ansicht.verlauf).append(el('p', { class: 'leer-hinweis', role: 'alert', text: e.message }));
      return;
    }
    if (kanal?.id !== k.id) return;
    ansicht.geladen = true;
    zeichneVerlauf({ unten: true });
    ansicht.lesen = lesenStart(k, ansicht.verlauf);
    abbau.push(() => ansicht?.lesen?.ende());
    ansicht.lesen.gezeichnet();
    gelesenMelden();
  }

  function baueChat(k) {
    const verlaufEl = el('div', { class: 'verlauf', role: 'log', 'aria-live': 'polite', 'aria-label': `Nachrichten in ${k.name}`, tabindex: '0' },
      [el('div', { class: 'laden-klein' }, [el('div', { class: 'kringel' })])]);
    const pille = el('button', { class: 'neu-pille', type: 'button', hidden: true, onclick: () => { scrollUnten(true); } });
    const titel = el('div', { class: 'chat-kopf__text' });
    const kopf = el('header', { class: 'leiste leiste--chat' }, [
      el('a', { class: 'zurueck', href: '#/', 'aria-label': 'Zurück zu den Kanälen', onclick: () => haptik('tipp') }, [icon('zurueck')]),
      titel,
      mitgliederKnopf(),
    ]);

    // Eingabe
    const banner = el('div', { class: 'eingabe__banner', hidden: true });
    const feld = el('textarea', {
      class: 'eingabe__feld', rows: 1, maxlength: chat.MAX_LAENGE, enterkeyhint: 'send',
      'aria-label': 'Nachricht schreiben', autocomplete: 'off',
    });
    const sendeKnopf = el('button', { class: 'sende', type: 'button', 'aria-label': 'Senden' }, [icon('senden')]);
    const form = el('div', { class: 'eingabe__zeile' }, [feld, sendeKnopf]);
    const gesperrt = el('p', { class: 'eingabe__gesperrt', hidden: true });
    const fuss = el('footer', { class: 'eingabe' }, [banner, form, gesperrt]);

    leeren(haupt).append(el('div', { class: 'chat ansicht' }, [kopf, verlaufEl, pille, fuss]));
    ansicht = { verlauf: verlaufEl, pille, titel, feld, sendeKnopf, banner, form, gesperrt, gerendert: new Set(), neuZaehler: 0, modus: { art: 'neu' }, laeuft: false, laedtAlt: false, geladen: false, timer: null };
    zeichneKopf();
    zeichneEingabe();

    // Sprachnachrichten: Mikrofon statt Senden bei leerem Feld, Aufnahmeleiste über der Eingabe
    const sprache = spracheEingabe({
      kanal: () => kanal, feld, sendeKnopf, fuss,
      antwortId: () => (ansicht?.modus.art === 'antwort' ? ansicht.modus.msg.id : null),
      modusArt: () => ansicht?.modus.art ?? 'neu',
      beiGesendet: () => { if (ansicht) setzeModus({ art: 'neu' }); },
    });
    form.append(sprache.mikro);
    fuss.insertBefore(sprache.leiste, form);
    ansicht.sprache = sprache;
    abbau.push(() => { sprache.beenden(); alleStoppen(); });

    const autosize = () => { feld.style.height = 'auto'; feld.style.height = `${Math.min(feld.scrollHeight, 150)}px`; sprache.aktualisieren(); };
    feld.addEventListener('input', autosize);
    feld.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer: coarse)').matches) {
        e.preventDefault();
        abschicken();
      }
    });
    sendeKnopf.addEventListener('click', () => abschicken());
    ansicht.autosize = autosize;
    sprache.aktualisieren();

    verlaufEl.addEventListener('scroll', robust(() => {
      if (!ansicht?.geladen) return;
      if (amUnten()) { ansicht.pille.hidden = true; ansicht.neuZaehler = 0; }
      if (document.visibilityState === 'visible' && (amUnten() || kanal.is_announcement)) gelesenMelden();
      if (verlaufEl.scrollTop < 140) aeltereLaden();
    }), { passive: true });

    const sichtbar = () => { if (ansicht?.geladen && (amUnten() || kanal.is_announcement) && document.visibilityState === 'visible') gelesenMelden(); };
    document.addEventListener('visibilitychange', sichtbar);
    abbau.push(() => document.removeEventListener('visibilitychange', sichtbar));
    abbau.push(() => clearTimeout(ansicht?.timer));
  }

  /** Als gelesen melden: normale Kanäle bis zur neuesten, Ankündigungen nur bis zur letzten sichtbaren Nachricht. */
  function gelesenMelden() {
    if (!kanal || !ansicht) return;
    if (!kanal.is_announcement) { chat.gelesen(kanal.id); return; }
    const m = letzteSichtbare(ansicht.verlauf);
    if (m) chat.gelesen(kanal.id, m.created_at);
  }

  function zeichneKopf() {
    if (!ansicht) return;
    leeren(ansicht.titel).append(
      el('h2', { class: 'chat-kopf__name' }, [kanalIcon(kanal), kanal.name]),
      kanal.topic && el('p', { class: 'chat-kopf__thema', text: kanal.topic }),
    );
  }

  function zeichneEingabe() {
    if (!ansicht) return;
    const darf = chat.darfSchreiben(kanal);
    ansicht.form.hidden = !darf;
    ansicht.gesperrt.hidden = darf;
    if (!darf) {
      const bis = chat.stummBis();
      ansicht.gesperrt.textContent = bis
        ? `Du bist stummgeschaltet bis ${hm(bis)} Uhr.`
        : (kanal.min_write_role === 'admin' ? 'Hier schreiben nur Admins.' : kanal.min_write_role === 'moderator' ? 'Hier schreibt nur die Moderation.' : 'Du darfst hier nicht schreiben.');
      if (bis) { clearTimeout(ansicht.timer); ansicht.timer = setTimeout(zeichneEingabe, bis - Date.now() + 500); }
      if (ansicht.modus.art !== 'neu') setzeModus({ art: 'neu' });
    }
    ansicht.feld.placeholder = `Nachricht an ${kanal.is_announcement ? '' : '#'}${kanal.name}`;
  }

  function setzeModus(modus) {
    ansicht.modus = modus;
    const b = ansicht.banner;
    leeren(b);
    b.hidden = modus.art === 'neu';
    if (modus.art !== 'neu') {
      const m = modus.msg;
      b.append(
        el('div', { class: 'eingabe__banner-text' }, [
          el('strong', { text: modus.art === 'antwort' ? `Antwort an ${autorName(m)}` : 'Nachricht bearbeiten' }),
          el('span', { text: vorschau(m, 100) }),
        ]),
        el('button', { class: 'knopf-klein', type: 'button', 'aria-label': 'Abbrechen', onclick: () => { setzeModus({ art: 'neu' }); if (modus.art === 'bearbeiten') { ansicht.feld.value = ''; ansicht.autosize(); } } }, [icon('schliessen')]),
      );
      if (modus.art === 'bearbeiten') { ansicht.feld.value = m.body; ansicht.autosize(); }
      ansicht.feld.focus();
    }
  }

  async function abschicken() {
    if (!ansicht || ansicht.laeuft) return;
    const text = ansicht.feld.value;
    if (!text.trim()) return;
    ansicht.laeuft = true;
    ansicht.sendeKnopf.disabled = true;
    const { modus } = ansicht;
    try {
      if (modus.art === 'bearbeiten') await chat.bearbeiten(modus.msg.id, text);
      else await chat.senden(kanal.id, text, modus.art === 'antwort' ? modus.msg.id : null);
      if (!ansicht) return;
      ansicht.feld.value = '';
      ansicht.autosize();
      setzeModus({ art: 'neu' });
      haptik('tipp');
    } catch (e) {
      toast(e.message, 'fehler');
      haptik('fehler');
    } finally {
      if (ansicht) { ansicht.laeuft = false; ansicht.sendeKnopf.disabled = false; ansicht.feld.focus(); }
    }
  }

  // ---- Verlauf zeichnen
  const amUnten = () => ansicht && ansicht.verlauf.scrollHeight - ansicht.verlauf.scrollTop - ansicht.verlauf.clientHeight < 120;
  function scrollUnten(weich = false) {
    if (!ansicht) return;
    const v = ansicht.verlauf;
    v.scrollTo({ top: v.scrollHeight, behavior: weich && !reduziert() ? 'smooth' : 'auto' });
    ansicht.pille.hidden = true;
    ansicht.neuZaehler = 0;
  }

  function nachrichtEl(msg, vorg, neu) {
    const eigen = msg.author_id === chat.state.meId;
    const gruppiert = vorg && vorg.author_id === msg.author_id && vorg.bot_slug === msg.bot_slug
      && tagSchluessel(vorg.created_at) === tagSchluessel(msg.created_at)
      && new Date(msg.created_at) - new Date(vorg.created_at) < 5 * 60_000;
    const name = autorName(msg);
    const geloescht = !!msg.deleted_at;
    const inhalt = [];
    if (!eigen && !gruppiert) inhalt.push(el('div', { class: 'blase__name', style: { '--farbe': farbeFuer(msg.author_id ?? msg.bot_slug) } }, [msg.bot_slug && icon('roboter'), name]));
    if (msg.reply_to && !geloescht) inhalt.push(zitat(msg.reply_to));
    inhalt.push(geloescht
      ? el('div', { class: 'blase__text blase__text--geloescht', text: 'Diese Nachricht wurde gelöscht.' })
      : msg.kind === 'voice' ? sprachPlayer(msg)
        : el('div', { class: 'blase__text' }, textKnoten(msg.body ?? '')));
    inhalt.push(zaehlerKnoten(msg, kanal));
    inhalt.push(el('div', { class: 'blase__meta' }, [
      msg.edited_at && !geloescht && el('span', { text: 'bearbeitet · ' }),
      el('time', { datetime: msg.created_at, text: hm(msg.created_at) }),
      hakenKnoten(msg, kanal),
    ]));
    const aktionen = !geloescht && aktionenFuer(msg).length > 0;
    const blase = el('div', {
      class: `blase${aktionen ? ' blase--aktiv' : ''}`, style: eigen ? {} : { '--ton': farbeFuer(msg.author_id ?? msg.bot_slug ?? name) }, tabindex: aktionen ? '0' : null, role: aktionen ? 'button' : null,
      'aria-label': aktionen ? `Nachricht von ${name}, Aktionen öffnen` : null,
      onclick: aktionen ? () => oeffneAktionen(msg) : null,
      onkeydown: aktionen ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); oeffneAktionen(msg); } } : null,
    }, inhalt);
    const zeile = el('article', {
      class: `nachricht${eigen ? ' nachricht--eigen' : ''}${gruppiert ? ' nachricht--gleich' : ''}${neu ? ' nachricht--neu' : ''}${msg.bot_slug ? ' nachricht--bot' : ''}`,
      'data-id': msg.id,
    }, [eigen ? null : (gruppiert ? el('div', { class: 'avatar-platz' }) : avatar(msg.author_id, name, '', !!msg.bot_slug)), blase]);
    // Wischen (ohne Gedrückthalten): nach links → wer hat gelesen? · nach rechts → antworten.
    // Beides steht auch im Aktionsblatt (Tastatur und Screenreader).
    const lesenA = !geloescht && lesenAktion(msg, kanal);
    const antwortenA = !geloescht && chat.darfSchreiben(kanal);
    if (lesenA) zeile.append(el('div', { class: 'wisch-hinweis wisch-hinweis--links', 'aria-hidden': 'true' }, [icon('auge'), el('small', { text: 'Gelesen von' })]));
    if (antwortenA) zeile.append(el('div', { class: 'wisch-hinweis wisch-hinweis--rechts', 'aria-hidden': 'true' }, [icon('antworten'), el('small', { text: 'Antworten' })]));
    if (lesenA || antwortenA) {
      wischen(blase, zeile, {
        beiLinks: lesenA ? () => { haptik('tipp'); lesenA.tu(); } : null,
        beiRechts: antwortenA ? () => { if (!ansicht || !chat.darfSchreiben(kanal)) return; haptik('tipp'); setzeModus({ art: 'antwort', msg }); } : null,
      });
    }
    return zeile;
  }

  function zitat(id) {
    const q = chat.state.index.get(id);
    const inhalt = !q ? 'Nachricht nicht verfügbar'
      : q.deleted_at ? 'Gelöschte Nachricht' : vorschau(q, 80);
    return el('button', {
      class: 'zitat', type: 'button', onclick: (e) => { e.stopPropagation(); springeZu(id); },
      'aria-label': `Antwort auf ${q ? autorName(q) : 'unbekannt'}: ${inhalt}`,
    }, [
      el('span', { class: 'zitat__name', style: { '--farbe': farbeFuer(q?.author_id ?? q?.bot_slug ?? id) }, text: q ? autorName(q) : '…' }),
      el('span', { class: 'zitat__text', text: inhalt }),
    ]);
  }

  function springeZu(id) {
    const n = ansicht?.verlauf.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!n) { toast('Diese Nachricht ist weiter oben – scrolle nach oben, um mehr zu laden.'); return; }
    n.scrollIntoView({ block: 'center', behavior: reduziert() ? 'auto' : 'smooth' });
    n.classList.remove('nachricht--blitz');
    void n.offsetWidth; // Animation neu starten
    n.classList.add('nachricht--blitz');
  }

  function zeichneVerlauf({ unten = false } = {}) {
    if (!ansicht) return;
    const v = ansicht.verlauf;
    const wasUnten = unten || amUnten();
    const hoeheVorher = v.scrollHeight;
    const topVorher = v.scrollTop;
    const { liste, mehrAlt } = chat.verlauf(kanal.id);
    const frag = document.createDocumentFragment();
    if (!mehrAlt) {
      frag.append(el('div', { class: 'anfang' }, [
        el('div', { class: 'anfang__symbol', 'aria-hidden': 'true', style: { '--ton': kanalTon(kanal) } }, [kanalIcon(kanal)]),
        el('strong', { text: `Hier beginnt ${kanal.name}` }),
        kanal.topic && el('span', { text: kanal.topic }),
      ]));
    } else {
      frag.append(el('div', { class: 'laden-klein' }, [el('div', { class: 'kringel' })]));
    }
    if (!liste.length) {
      frag.append(el('p', { class: 'leer-hinweis', text: chat.darfSchreiben(kanal) ? 'Noch keine Nachrichten. Schreib die erste!' : 'Noch keine Nachrichten.' }));
    }
    let vorg = null;
    for (const msg of liste) {
      if (!vorg || tagSchluessel(vorg.created_at) !== tagSchluessel(msg.created_at)) {
        frag.append(el('div', { class: 'tag', role: 'separator' }, [el('span', { text: tagText(msg.created_at) })]));
        vorg = null;
      }
      const neu = ansicht.geladen && !ansicht.gerendert.has(msg.id);
      frag.append(nachrichtEl(msg, vorg, neu));
      ansicht.gerendert.add(msg.id);
      vorg = msg;
    }
    leeren(v).append(frag);
    if (wasUnten) v.scrollTop = v.scrollHeight;
    else v.scrollTop = topVorher + (v.scrollHeight - hoeheVorher);
    ansicht.lesen?.gezeichnet();
    spielerAbgleichen();
  }

  async function aeltereLaden() {
    if (!ansicht || ansicht.laedtAlt || !chat.verlauf(kanal.id).mehrAlt) return;
    ansicht.laedtAlt = true;
    const id = kanal.id;
    try {
      const n = await chat.ladeAeltere(id);
      if (n && kanal?.id === id) zeichneVerlauf();
      else if (kanal?.id === id) zeichneVerlauf();
    } catch (e) { toast(e.message, 'fehler'); }
    if (ansicht) ansicht.laedtAlt = false;
  }

  // ---- Aktionen an Nachrichten
  function aktionenFuer(msg) {
    const a = [];
    const schreiben = chat.darfSchreiben(kanal);
    if (schreiben) a.push({ text: 'Antworten', symbol: icon('antworten'), ton: 'var(--blau)', tu: () => setzeModus({ art: 'antwort', msg }) });
    if (msg.body) {
      a.push({ text: 'Text kopieren', symbol: icon('kopieren'), ton: 'var(--akzent)', tu: () => navigator.clipboard?.writeText(msg.body).then(() => toast('Kopiert.', 'ok'), () => toast('Kopieren nicht möglich.', 'fehler')) });
    }
    if (schreiben && chat.darfBearbeiten(msg)) a.push({ text: 'Bearbeiten', symbol: icon('bearbeiten'), ton: 'var(--orange)', tu: () => setzeModus({ art: 'bearbeiten', msg }) });
    const lesenA = lesenAktion(msg, kanal);
    if (lesenA) a.push(lesenA);
    if (chat.darfLoeschen(msg)) {
      a.push({
        text: 'Löschen', symbol: icon('loeschen'), ton: 'var(--fehler)', gefahr: true,
        tu: () => bestaetigen('Nachricht löschen?', 'Die Nachricht wird für alle gelöscht.', 'Löschen', async () => {
          try { await chat.loeschen(msg.id); haptik('erfolg'); } catch (e) { toast(e.message, 'fehler'); haptik('fehler'); throw e; }
        }),
      });
    }
    return a;
  }
  function oeffneAktionen(msg) {
    haptik('tipp');
    const a = aktionenFuer(msg);
    if (a.length) aktionsBlatt(null, a);
  }

  // ---- Ereignisse aus der Datenschicht
  const ab = chat.beobachten(robust((art, d) => {
    if (art === 'leute') zeichneVerwaltungsknopf();
    if (art === 'leute') punkteAktualisieren(huelle);
    if (art === 'ungelesen' || art === 'leute') zeichneListe();
    if (art === 'kanaele') {
      if (kanal) {
        const neu = chat.kanalNachId(kanal.id);
        if (!neu) { toast('Dieser Kanal ist nicht mehr verfügbar.'); location.hash = '#/'; }
        else { kanal = neu; zeichneKopf(); zeichneEingabe(); }
      }
      zeichneListe();
      route();
    }
    if (art === 'leute' && ansicht) { zeichneEingabe(); if (ansicht.geladen) zeichneVerlauf(); }
    if (art === 'verbindung') zeichneVerbindung();
    if (art === 'nachricht' && ansicht?.geladen) {
      const betrifft = d.nachgeholt ? d.nachgeholt === kanal.id : d.msg?.channel_id === kanal.id;
      if (!betrifft) return;
      const warUnten = amUnten();
      zeichneVerlauf({ unten: d.eigen && d.neu });
      if (d.neu && !d.eigen && !d.nachgeholt) {
        if (warUnten && document.visibilityState === 'visible') gelesenMelden();
        else { ansicht.neuZaehler += 1; leeren(ansicht.pille).append(icon('pfeilRunter'), `${ansicht.neuZaehler} neue Nachricht${ansicht.neuZaehler > 1 ? 'en' : ''}`); ansicht.pille.hidden = false; }
      }
    }
  }));

  const abStatus = status.beobachten(robust(() => punkteAktualisieren(huelle))); // Presence: nur Punkte nachführen

  // ---- Navigation über die Adresse (#/k/<Kanal>)
  function route() {
    const m = location.hash.match(/^#\/k\/(.+)$/);
    if (m) {
      let name;
      try { name = decodeURIComponent(m[1]); } catch { name = ''; }
      const k = chat.kanalNachName(name);
      if (k) { oeffne(k); return; }
      if (chat.state.kanaele.length) { history.replaceState(null, '', '#/'); }
    }
    if (breit() && chat.state.kanaele.length) {
      const erster = chat.state.kanaele.find((k) => k.name === 'allgemein') ?? chat.state.kanaele[0];
      history.replaceState(null, '', `#/k/${encodeURIComponent(erster.name)}`);
      oeffne(erster);
      return;
    }
    if (kanal) { schliesseChat(); zeichneListe(); }
    huelle.classList.remove('huelle-chat--chat');
    if (!kanal) leeren(haupt).append(el('div', { class: 'leer' }, [el('div', {}, [
      el('div', { class: 'leer__symbol', 'aria-hidden': 'true' }, [icon('chat')]),
      el('h2', { text: 'Wähle einen Kanal' }),
      el('p', { text: 'Links findest du alle Kanäle der Klasse.' }),
    ])]));
  }
  addEventListener('hashchange', route);
  addEventListener('online', zeichneVerbindung);
  addEventListener('offline', zeichneVerbindung);

  zeichneListe();
  zeichneVerwaltungsknopf();
  zeichneVerbindung();
  route();

  return {
    beenden() {
      ab();
      abStatus();
      removeEventListener('hashchange', route);
      removeEventListener('online', zeichneVerbindung);
      removeEventListener('offline', zeichneVerbindung);
      schliesseChat();
      document.title = TITEL;
    },
  };
}
