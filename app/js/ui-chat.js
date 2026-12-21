// Chat-Oberfläche: Kanalliste (links bzw. Startseite) und Verlauf mit Eingabe.
// Mobil: eine Ansicht nach der anderen; breit: beides nebeneinander.
// Alles wird als DOM gebaut (nie als HTML-Text) – Nachrichten können kein Skript einschleusen.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { rendern } from './markdown.js';
import { aktionsBlatt, bestaetigen } from './ui.js';
import { verwaltungOeffnen } from './ui-admin.js';
import * as status from './status.js';
import { mitgliederKnopf, mitgliederListe, punkteAktualisieren, statusPunkt } from './ui-status.js';
import { nutzerLeiste } from './ui-profil.js';
import { avatarKnoten } from './avatar.js';
import { hakenKnoten, lesenAktion, lesenStart, letzteSichtbare, zaehlerKnoten } from './ui-lesen.js';
import { wischen } from './ui-wischen.js';
import { icon, kanalIcon } from './icons.js';
import { alleStoppen, spielerAbgleichen, spracheEingabe, sprachPlayer, sprachText } from './ui-sprache.js';
import { stickerBlatt, stickerKnoten, stickerText } from './ui-sticker.js';
import { eventKnoten, umfrageKnoten, vorschlagsliste } from './ui-bots.js';
import { badgeSymbole, nameFarbe, profilOeffnen } from './ui-profil-ansicht.js';
import { anhangEingabe, anhangKnoten } from './ui-dateien.js';
import { anhangText } from './dateien.js';
import { reaktionsLeiste, reaktionsMenue, tippen } from './ui-reaktionen.js';
import { shopOeffnen } from './ui-shop.js';
import { schulplanerKnopf } from './ui-schulplaner.js';
import { tagPille } from './tag.js';
import { angepinntBlatt, halten, klickIstTouch, suchBlatt, vorschauKarte, weiterleitenBlatt } from './ui-werkzeuge.js';
import { sprachOberflaeche } from './ui-sprachraum.js';
import { append, el, farbeFuer, haptik, leeren, reduziert, toast } from './util.js';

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
const vorschau = (m, n) => (m.kind === 'poll' ? kurz(`${m.payload?.event ? 'Termin' : 'Umfrage'}: ${m.payload?.question ?? m.body ?? ''}`, n) : m.kind === 'voice' ? sprachText(m) : m.kind === 'sticker' ? stickerText(m) : m.kind === 'image' || m.kind === 'file' ? kurz(`${anhangText(m)}${m.body ? ` – ${m.body}` : ''}`, n) : kurz(m.body ?? '', n));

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
  return teile.flatMap((t) => (typeof t === 'string' ? mitErwaehnungen(t) : [t]));
}
/** „@Lena“ im Text hervorheben (bin ich gemeint, stärker). */
function mitErwaehnungen(text, autorId = null) {
  const teile = erwaehnungsTeile(text, autorId);
  return teile.flatMap((t) => (typeof t === 'string' ? mitKanalVerweisen(t) : [t]));
}
/** „#hausaufgaben“ im Text: Link zum Kanal (nur für Kanäle, die ich sehen darf). */
function mitKanalVerweisen(text) {
  const treffer = chat.kanalVerweiseIn(text);
  if (!treffer.length) return [text];
  const teile = [];
  let ende = 0;
  for (const t of treffer) {
    teile.push(text.slice(ende, t.start));
    teile.push(el('a', {
      class: 'kanalverweis', href: `#/k/${encodeURIComponent(t.kanal.name)}`, title: `Zum Kanal ${t.kanal.name}`,
      onclick: (e) => { e.stopPropagation(); haptik('tipp'); }, // nicht das Aktionsblatt der Nachricht öffnen
    }, [text.slice(t.start, t.ende)]));
    ende = t.ende;
  }
  teile.push(text.slice(ende));
  return teile.filter((x) => x !== '');
}
function erwaehnungsTeile(text, autorId) {
  const treffer = chat.erwaehnungenIn(text);
  if (!treffer.length) return [text];
  const teile = [];
  let ende = 0;
  for (const t of treffer) {
    teile.push(text.slice(ende, t.start));
    const ich = t.person?.id === chat.state.meId || (t.gruppe && chat.gruppeMeintMich(t.gruppe, autorId));
    teile.push(el('span', { class: `erwaehnung${ich ? ' erwaehnung--ich' : ''}${t.person ? ` ${chat.rollenKlasse(t.person.id)}` : ''}${t.gruppe ? ' erwaehnung--gruppe' : ''}`.trim(), text: text.slice(t.start, t.ende) }));
    ende = t.ende;
  }
  teile.push(text.slice(ende));
  return teile;
}

/** Text einer Nachricht: Markdown (Überschriften, fett, Listen, …) mit hervorgehobenen @Erwähnungen; Bots und lokale Antworten bleiben reiner Text. */
function nachrichtText(msg) {
  const text = msg.body ?? '';
  if (msg.bot_slug || msg.lokal) return textKnoten(text);
  return [rendern(text, { text: (t) => mitErwaehnungen(t, msg.author_id), link: { class: 'link', onclick: (e) => e.stopPropagation() } })];
}

/** „Diese Nachricht wurde gelöscht.“, dazu (für Autor/Autorin und Moderation) „Für alle entfernen“ – damit der Kanal nicht voller Platzhalter bleibt. */
function geloeschtKnoten(msg) {
  return el('div', { class: 'blase__text blase__text--geloescht' }, [
    'Diese Nachricht wurde gelöscht.',
    chat.darfEntfernen(msg) && el('button', {
      class: 'geloescht__weg', type: 'button', text: 'Für alle entfernen', 'aria-label': 'Gelöschte Nachricht für alle entfernen',
      onclick: async (e) => {
        e.stopPropagation();
        haptik('tipp');
        e.currentTarget.disabled = true;
        try { await chat.entfernen(msg.id); haptik('erfolg'); } catch (err) { e.currentTarget.disabled = false; haptik('fehler'); toast(err.message, 'fehler'); }
      },
    }),
  ].filter(Boolean));
}

// Alle Bot-Nachrichten kommen von einem einzigen Bot.
const autorName = (m) => (m.bot_slug ? chat.BOT_NAME : (chat.person(m.author_id)?.display_name ?? 'Unbekannt'));
const farbQuelle = (m) => m?.author_id ?? (m?.bot_slug ? 'klasse8tbot' : null);

function avatar(id, name, klasse = '', bot = false) {
  const mitPunkt = id && !bot && chat.person(id);
  const a = avatarKnoten(id, name, { klasse: `avatar--nachricht ${klasse}`.trim(), bot, kinder: [mitPunkt && statusPunkt(id)] });
  // Antippen öffnet das Profil (für Tastatur und Screenreader gibt es den Namen als Knopf)
  if (mitPunkt) { a.classList.add('avatar--profil'); a.addEventListener('click', (e) => { e.stopPropagation(); haptik('tipp'); profilOeffnen(id); }); }
  return a;
}

/** Name über einer Nachricht: bei Personen ein Knopf zum Profil (Admins rot, Moderation grün, sonst bunt), bei Bots Text. */
function nameKnoten(quelle, name, klasse = 'blase__name', tag = 'span') {
  const person = quelle && chat.person(quelle);
  if (!person) return el(tag, { class: klasse, style: { '--farbe': farbeFuer(quelle ?? 'klasse8tbot') }, text: name });
  const f = nameFarbe(quelle);
  return el('button', {
    class: `${klasse} name-knopf ${f.klasse}`.trim(), type: 'button', style: f.style, text: name, 'aria-label': `Profil von ${name}`,
    onclick: (e) => { e.stopPropagation(); haptik('tipp'); profilOeffnen(quelle); },
  });
}

// ---------------------------------------------------------------- Hauptteil
/**
 * Baut die Chat-Oberfläche in `wurzel`.
 * @param {{ beiKonto: () => void, beiEinstellungen: () => void }} opt
 */
export function chatStarten(wurzel, { beiKonto, beiEinstellungen }) {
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
  const shopKnopf = el('button', {
    class: 'knopf-rund', type: 'button', 'aria-label': 'Shop', title: 'Shop',
    onclick: () => { haptik('tipp'); shopOeffnen(); },
  }, [icon('laden')]);
  const zeichneVerwaltungsknopf = () => { verwaltungKnopf.hidden = !chat.istModeration(); };
  // „Ansehen als“ (Admins: Mitglied oder Moderation, Moderation: Mitglied): nur Anzeige, die Datenbank prüft weiter mit der echten Rolle
  const ANSICHT_TEXT = { member: 'Mitglied', moderator: 'Moderation' };
  const augeKnopf = el('button', {
    class: 'knopf-rund', type: 'button', 'aria-label': 'Ansehen als', title: 'Die App so ansehen, wie andere Rollen sie sehen', hidden: true,
    onclick: () => {
      haptik('tipp');
      if (!chat.echtAdmin()) { chat.setzeAnsichtAls(chat.ansichtAls.rolle ? null : 'member'); return; }
      aktionsBlatt('Ansehen als', [
        { text: 'Mitglied', symbol: icon('auge'), tu: () => chat.setzeAnsichtAls('member') },
        { text: 'Moderation', symbol: icon('schild'), tu: () => chat.setzeAnsichtAls('moderator') },
        { text: 'Admin (normale Ansicht)', symbol: icon('haken'), tu: () => chat.setzeAnsichtAls(null) },
      ]);
    },
  }, [icon('auge')]);
  const ansichtBanner = el('div', { class: 'ansicht-banner', role: 'status', hidden: true });
  const zeichneAuge = () => {
    const als = chat.ansichtAls.rolle;
    augeKnopf.hidden = !chat.echtModeration();
    augeKnopf.setAttribute('aria-pressed', String(!!als));
    augeKnopf.classList.toggle('knopf-rund--an', !!als);
    ansichtBanner.hidden = !als || !chat.echtModeration();
    leeren(ansichtBanner);
    if (als) ansichtBanner.append(el('span', { text: `Du siehst die App als ${ANSICHT_TEXT[als]} (nur Anzeige).` }), el('button', { class: 'btn', type: 'button', text: 'Zurück', onclick: () => { haptik('tipp'); chat.setzeAnsichtAls(null); } }));
  };
  const nutzer = nutzerLeiste({ beiOeffnen: beiKonto, beiEinstellungen });
  const seite = el('aside', { class: 'seite' }, [
    el('header', { class: 'leiste' }, [
      el('h1', { class: 'leiste__titel', text: TITEL }),
      shopKnopf,
      augeKnopf,
      verwaltungKnopf,
    ]),
    bannerEl,
    ansichtBanner,
    listeEl,
    el('div', { class: 'seite__fuss' }, [schulplanerKnopf(), nutzer.knoten]),
  ]);
  const haupt = el('section', { class: 'haupt', 'aria-live': 'off' });
  const mitglieder = mitgliederListe(); // feste Spalte rechts (nur auf sehr breiten Bildschirmen sichtbar)
  const spalte = el('aside', { class: 'mitglieder-spalte', 'aria-label': 'Mitglieder' }, [mitglieder.knoten]);
  const huelle = el('div', { class: 'huelle-chat ansicht' }, [seite, haupt, spalte]);
  leeren(wurzel).append(huelle);
  const sprach = sprachOberflaeche(huelle); // Sprachkanäle: Leiste „Verbunden mit …“, Teilnehmer in der Liste, Sprachraum-Ansicht

  const kategorienZu = (() => { try { return new Set(JSON.parse(localStorage.getItem('kf_kategorien_zu') ?? '[]')); } catch { return new Set(); } })();
  let ersteListe = true; // nur beim ersten Zeichnen einblenden (sonst flackert die Liste bei jedem Update)
  function zeichneListe() {
    leeren(listeEl);
    const ohneText = chat.state.kanaele.filter((k) => chat.kanalGruppe(k) === '-text');
    const ohneSprache = chat.state.kanaele.filter((k) => chat.kanalGruppe(k) === '-sprache');
    if (!chat.state.kanaele.length) {
      listeEl.append(el('p', { class: 'leer-hinweis', text: 'Noch keine Kanäle sichtbar.' }));
    }
    let nr = 0;
    const eintrag = (k) => {
      const n = chat.state.ungelesen.get(k.id) ?? 0;
      const e = n > 0 ? (chat.state.erwaehnungen.get(k.id) ?? 0) : 0;
      listeEl.append(el('a', {
        class: `kanal${kanal?.id === k.id ? ' kanal--aktiv' : ''}${n ? ' kanal--neu' : ''}${ersteListe ? ' kanal--rein' : ''}`,
        href: `#/k/${encodeURIComponent(k.name)}`, style: { '--i': Math.min(nr++, 12) },
        'aria-current': kanal?.id === k.id ? 'page' : null,
        onclick: () => haptik('tipp'),
      }, [
        el('span', { class: 'kanal__symbol', 'aria-hidden': 'true' }, [kanalIcon(k)]),
        el('span', { class: 'kanal__text' }, [
          el('span', { class: 'kanal__name', text: k.name }),
          k.topic && el('span', { class: 'kanal__thema', text: k.topic }),
        ]),
        // Ansehen als: wer darf hier schreiben? (Schloss = die gewählte Rolle darf nur lesen)
        chat.ansichtAls.rolle && k.kind !== 'voice' && el('span', { class: 'kanal__recht', 'aria-label': chat.darfSchreiben(k) ? 'Schreiben erlaubt' : `Nur lesen, schreiben dürfen ${k.min_write_role === 'admin' ? 'nur Admins' : 'nur Moderation und Admins'}` }, [
          !chat.darfSchreiben(k) && icon('schloss'), chat.darfSchreiben(k) ? 'schreiben' : 'nur lesen',
        ].filter(Boolean)),
        // Erwähnungen: roter Kreis mit Zahl; sonst nur ein Punkt für neue Nachrichten
        e > 0 ? el('span', { class: 'plakette', 'aria-label': `${e} ${e === 1 ? 'Erwähnung' : 'Erwähnungen'}, ${n} ungelesen`, text: e > 99 ? '99+' : String(e) })
          : n > 0 && el('span', { class: 'kanal__punkt', role: 'img', 'aria-label': `${n} ungelesen` }),
      ]));
      if (k.kind === 'voice') listeEl.append(sprach.liste(k.id));
    };
    if (ohneText.length) listeEl.append(el('div', { class: 'kanalliste__titel', 'aria-hidden': 'true', text: 'Kanäle' }));
    ohneText.forEach(eintrag);
    if (ohneSprache.length) listeEl.append(el('div', { class: 'kanalliste__titel', 'aria-hidden': 'true', text: 'Sprachkanäle' }));
    ohneSprache.forEach(eintrag);
    // Eigene Kategorien (Migration 0023): Überschrift zum Auf- und Zuklappen, zugeklappt bleiben nur der offene Kanal und Ungelesenes sichtbar
    for (const kat of chat.state.kategorien) {
      const ks = chat.state.kanaele.filter((k) => k.kategorie_id === kat.id);
      if (!ks.length && !chat.istAdmin()) continue; // leere Kategorien sehen nur Admins
      const offen = !kategorienZu.has(kat.id);
      listeEl.append(el('button', {
        class: `kanalliste__titel kanalliste__kategorie${offen ? '' : ' kanalliste__kategorie--zu'}`, type: 'button', 'data-kategorie': kat.id,
        'aria-expanded': String(offen), 'aria-label': `Kategorie ${kat.name}, ${ks.length} ${ks.length === 1 ? 'Kanal' : 'Kanäle'}, ${offen ? 'zuklappen' : 'aufklappen'}`,
        onclick: () => {
          haptik('tipp');
          if (offen) kategorienZu.add(kat.id); else kategorienZu.delete(kat.id);
          try { localStorage.setItem('kf_kategorien_zu', JSON.stringify([...kategorienZu])); } catch { /* egal */ }
          zeichneListe();
          listeEl.querySelector(`[data-kategorie="${kat.id}"]`)?.focus({ preventScroll: true });
        },
      }, [el('span', { class: 'kanalliste__pfeil', 'aria-hidden': 'true' }, [icon('runter')]), el('span', { text: kat.name })]));
      for (const k of ks) if (offen || kanal?.id === k.id || (chat.state.ungelesen.get(k.id) ?? 0) > 0) eintrag(k);
      if (!ks.length) listeEl.append(el('p', { class: 'kanalliste__leer', text: 'Noch keine Kanäle – ordne sie in der Verwaltung zu.' }));
    }
    ersteListe = false;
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
    if (k.kind === 'voice') { abbau.push(sprach.ansicht(haupt, k)); return; } // Sprachkanal: kein Verlauf, sondern der Sprachraum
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
    const pinKnopf = el('button', {
      class: 'knopf-rund knopf-rund--pin', type: 'button', hidden: true, 'aria-label': 'Angepinnte Nachrichten', title: 'Angepinnt',
      onclick: () => { haptik('tipp'); angepinntBlatt(kanal, (m) => vorschau(m, 120), springeZu, (m) => chat.pinSetzen(m.id, false)); },
    }, [icon('pin')]);
    const kopf = el('header', { class: 'leiste leiste--chat' }, [
      el('a', { class: 'zurueck', href: '#/', 'aria-label': 'Zurück zu den Kanälen', onclick: () => haptik('tipp') }, [icon('zurueck')]),
      titel,
      pinKnopf,
      el('button', { class: 'knopf-rund', type: 'button', 'aria-label': 'Im Kanal suchen', title: 'Suchen', onclick: () => { haptik('tipp'); suchBlatt(kanal, (m) => vorschau(m, 120), springeZu); } }, [icon('suche')]),
      mitgliederKnopf(),
    ]);

    // Eingabe
    const banner = el('div', { class: 'eingabe__banner', hidden: true });
    const feld = el('textarea', {
      class: 'eingabe__feld', rows: 1, maxlength: chat.MAX_LAENGE, enterkeyhint: 'send',
      'aria-label': 'Nachricht schreiben', autocomplete: 'off',
    });
    const sendeKnopf = el('button', { class: 'sende', type: 'button', 'aria-label': 'Senden' }, [icon('senden')]);
    const stickerKnopf = el('button', {
      class: 'knopf-rund eingabe__sticker', type: 'button', 'aria-label': 'Sticker auswählen', title: 'Sticker',
      onclick: () => { haptik('tipp'); stickerBlatt({ beiWahl: stickerSenden }); },
    }, [icon('sticker')]);
    const form = el('div', { class: 'eingabe__zeile' }, [stickerKnopf, feld, sendeKnopf]);
    const gesperrt = el('p', { class: 'eingabe__gesperrt', hidden: true });
    const vorschlaege = vorschlagsliste(feld, () => ansicht?.modus.art !== 'bearbeiten');
    const tippt = el('div', { class: 'tippt', role: 'status', 'aria-live': 'polite' });
    const fuss = el('footer', { class: 'eingabe' }, [vorschlaege.liste, banner, tippt, form, gesperrt]);

    const chatEl = el('div', { class: 'chat ansicht' }, [kopf, verlaufEl, pille, fuss]);
    leeren(haupt).append(chatEl);
    ansicht = { verlauf: verlaufEl, pille, titel, pinKnopf, tippt, feld, sendeKnopf, stickerKnopf, banner, form, gesperrt, gerendert: new Set(), neuZaehler: 0, modus: { art: 'neu' }, laeuft: false, laedtAlt: false, geladen: false, timer: null, faden: new Set(), entwuerfe: new Map(), vorschlaege };
    zeichneKopf();
    zeichneEingabe();
    pinsZeigen();

    // Sprachnachrichten: Mikrofon statt Senden bei leerem Feld, Aufnahmeleiste über der Eingabe
    const sprache = spracheEingabe({
      kanal: () => kanal, feld, sendeKnopf, fuss,
      antwortId: () => (ansicht?.modus.art === 'antwort' ? ansicht.modus.msg.id : null),
      modusArt: () => ansicht?.modus.art ?? 'neu',
      beiGesendet: () => { if (ansicht) setzeModus({ art: 'neu' }); },
      anhangDa: () => !!ansicht?.anhang && (ansicht.anhang.hat() || ansicht.anhang.laeuft()),
    });
    form.append(sprache.mikro);
    fuss.insertBefore(sprache.leiste, form);
    ansicht.sprache = sprache;
    abbau.push(() => { sprache.beenden(); alleStoppen(); });

    // Bilder, Videos und Dateien: Büroklammer neben dem Feld, Vorschau über der Eingabe, Einfügen und Ziehen
    const anhang = anhangEingabe({ kanal: () => kanal, feld, ziel: chatEl, beiAenderung: () => ansicht?.sprache?.aktualisieren() });
    form.insertBefore(anhang.knopf, feld);
    form.append(anhang.eingabe);
    fuss.insertBefore(anhang.leiste, form);
    ansicht.anhang = anhang;
    abbau.push(() => anhang.beenden());

    const autosize = () => { feld.style.height = 'auto'; feld.style.height = `${Math.min(feld.scrollHeight, 150)}px`; sprache.aktualisieren(); vorschlaege.aktualisieren(); };
    feld.addEventListener('input', autosize);
    // „schreibt gerade …“ für die anderen (nicht bei Befehlen, nicht beim Bearbeiten)
    feld.addEventListener('input', () => { if (feld.value.trim() && !/^\s*\//.test(feld.value) && ansicht?.modus.art !== 'bearbeiten') chat.tippenMelden(kanal.id); });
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
    append(leeren(ansicht.titel), [
      el('h2', { class: 'chat-kopf__name' }, [kanalIcon(kanal), kanal.name]),
      kanal.topic && el('p', { class: 'chat-kopf__thema', text: kanal.topic }),
    ]);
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
        : (kanal.min_write_role === 'admin' ? 'Hier schreiben nur Admins.' : kanal.min_write_role === 'moderator' ? 'Hier schreibt nur die Moderation.' : 'Du darfst hier nicht schreiben.')
          + (chat.darfFadenAntworten(kanal) ? ' Unter jeder Ankündigung kannst du antworten.' : '');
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
    ansicht.stickerKnopf.hidden = modus.art === 'bearbeiten';
    ansicht.anhang?.sperren(modus.art === 'bearbeiten');
    if (modus.art === 'bearbeiten') ansicht.anhang?.leeren();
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

  async function stickerSenden(s) {
    if (!ansicht || ansicht.laeuft) return;
    ansicht.laeuft = true;
    const { modus } = ansicht;
    try {
      await chat.sendeSticker(kanal.id, s.id, modus.art === 'antwort' ? modus.msg.id : null);
      if (ansicht) setzeModus({ art: 'neu' });
      haptik('erfolg');
    } catch (e) {
      toast(e.message, 'fehler');
      haptik('fehler');
    } finally {
      if (ansicht) ansicht.laeuft = false;
    }
  }

  async function abschicken() {
    if (!ansicht || ansicht.laeuft) return;
    const text = ansicht.feld.value;
    const mitAnhang = ansicht.anhang?.hat() && ansicht.modus.art !== 'bearbeiten';
    if (!text.trim() && !mitAnhang) return;
    if (ansicht.anhang?.laeuft()) return;
    ansicht.laeuft = true;
    ansicht.sendeKnopf.disabled = true;
    const { modus } = ansicht;
    try {
      if (mitAnhang) { // Bild/Video/Datei, der Text im Feld wird zur Bildunterschrift
        const m = await ansicht.anhang.senden({ text, antwortAuf: modus.art === 'antwort' ? modus.msg.id : null });
        if (!ansicht || !m) return; // abgebrochen: Text und Anhang bleiben
        ansicht.feld.value = '';
        ansicht.autosize();
        setzeModus({ art: 'neu' });
        haptik('erfolg');
        return;
      }
      const clear = modus.art !== 'bearbeiten' ? chat.clearBefehl(text) : null;
      if (clear) {
        // /clear: die App führt es selbst aus, mit Rückfrage (löscht für alle, nicht rückgängig zu machen)
        const vomBot = (t) => Object.assign(new Error(t), { vomServer: true }); // Antwort vom Bot nur für mich, der Text bleibt zum Korrigieren stehen
        if (clear.fehler) throw vomBot(clear.fehler);
        if (!chat.istModeration()) throw vomBot('/clear dürfen nur Moderation und Admins nutzen.');
        const kanalId = kanal.id, ziel = `${kanal.is_announcement ? '' : '#'}${kanal.name}`;
        ansicht.feld.value = '';
        ansicht.autosize();
        setzeModus({ art: 'neu' });
        bestaetigen(
          clear.anzahl === null ? `Alle Nachrichten in ${ziel} löschen?` : `Die letzten ${clear.anzahl} Nachrichten in ${ziel} löschen?`,
          `Inhalt und Dateien werden für alle gelöscht, das lässt sich nicht rückgängig machen.${chat.istAdmin() ? '' : ' Nachrichten von Admins und anderer Moderation bleiben stehen.'}`,
          'Löschen',
          async () => {
            try {
              const r = await chat.kanalLeeren(kanalId, clear.anzahl);
              haptik('erfolg');
              chat.lokalerBot(kanalId, `${r.geloescht} ${r.geloescht === 1 ? 'Nachricht' : 'Nachrichten'} gelöscht.${r.uebersprungen ? ` ${r.uebersprungen} von Admins oder anderer Moderation ${r.uebersprungen === 1 ? 'bleibt' : 'bleiben'} stehen.` : ''}`);
            } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); throw e; }
          },
        );
        return;
      }
      if (modus.art !== 'bearbeiten' && chat.istBefehl(text)) {
        const antwort = await chat.befehl(kanal.id, text); // der Bot legt seine Nachricht selbst in den Kanal
        if (!ansicht) return;
        ansicht.feld.value = '';
        ansicht.autosize();
        setzeModus({ art: 'neu' });
        haptik('erfolg');
        if (antwort) chat.lokalerBot(kanal.id, antwort);
        return;
      }
      if (modus.art === 'bearbeiten') await chat.bearbeiten(modus.msg.id, text);
      else await chat.senden(kanal.id, text, modus.art === 'antwort' ? modus.msg.id : null);
      if (!ansicht) return;
      ansicht.feld.value = '';
      ansicht.autosize();
      setzeModus({ art: 'neu' });
      haptik('tipp');
    } catch (e) {
      haptik('fehler');
      if (e.vomServer) chat.lokalerBot(kanal.id, e.message); // „Den Befehl gibt es nicht …“: Antwort vom Bot, nur für mich; der Text bleibt zum Korrigieren stehen
      else toast(e.message, 'fehler');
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

  function nachrichtEl(msg, vorg, neu, antworten = []) {
    const eigen = msg.author_id === chat.state.meId;
    const gruppiert = vorg && vorg.author_id === msg.author_id && !!vorg.bot_slug === !!msg.bot_slug && !!vorg.lokal === !!msg.lokal
      && tagSchluessel(vorg.created_at) === tagSchluessel(msg.created_at)
      && new Date(msg.created_at) - new Date(vorg.created_at) < 5 * 60_000;
    const name = autorName(msg);
    const geloescht = !!msg.deleted_at;
    const inhalt = [];
    // Kopfzeile wie in Discord: Name und Uhrzeit; bei Folgenachrichten derselben Person steht die Uhrzeit unten rechts.
    if (!gruppiert) {
      inhalt.push(el('div', { class: 'blase__kopf' }, [
        nameKnoten(msg.bot_slug ? null : msg.author_id, name),
        !msg.bot_slug && tagPille(chat.person(msg.author_id), { klein: true }),
        !msg.bot_slug && badgeSymbole(msg.author_id),
        msg.bot_slug && el('span', { class: 'blase__marke', text: 'BOT' }),
        el('time', { class: 'blase__zeit', datetime: msg.created_at, text: hm(msg.created_at) }),
      ]));
    }
    if (msg.reply_to && !geloescht) inhalt.push(zitat(msg.reply_to));
    inhalt.push(geloescht
      ? geloeschtKnoten(msg)
      : msg.kind === 'voice' ? sprachPlayer(msg)
        : msg.kind === 'image' || msg.kind === 'file' ? el('div', { class: 'anhang-blase' }, [anhangKnoten(msg), msg.body && el('div', { class: 'blase__text' }, nachrichtText(msg))])
        : msg.kind === 'sticker' ? stickerKnoten(msg)
        : msg.kind === 'poll' ? (msg.payload?.event ? eventKnoten(msg) : umfrageKnoten(msg))
        : el('div', { class: 'blase__text' }, nachrichtText(msg)));
    if (msg.kind === 'text' && !msg.lokal && !geloescht && !msg.bot_slug && msg.body) inhalt.push(vorschauKarte(msg.body));
    const dank = !msg.lokal && !geloescht ? chat.auraAn(msg.id) : null;
    if (dank) {
      const ichGebe = dank.giver === chat.state.meId;
      inhalt.push(el('div', { class: 'aura-hinweis' }, [icon('stern'), ichGebe ? ` Aura für ${chat.person(dank.receiver)?.display_name ?? 'jemanden'}` : ` +1 Aura von ${chat.person(dank.giver)?.display_name ?? 'jemandem'}`]));
    }
    if (!msg.lokal && !geloescht) inhalt.push(reaktionsLeiste(msg));
    if (!msg.lokal) inhalt.push(zaehlerKnoten(msg, kanal));
    if (msg.lokal) {
      inhalt.push(el('div', { class: 'lokal-hinweis' }, [
        icon('auge'), el('span', { text: 'Nur du siehst diese Nachricht.' }),
        el('button', {
          class: 'lokal-hinweis__weg', type: 'button', 'aria-label': 'Nachricht von Klasse8TBot löschen',
          onclick: () => { haptik('tipp'); chat.lokalEntfernen(msg); },
        }, [icon('loeschen'), 'Löschen']),
      ]));
    }
    const metaTeile = [
      chat.istAngepinnt(msg.id) && !geloescht && el('span', { class: 'blase__pin', title: 'Angepinnt' }, [icon('pin'), ' angepinnt']),
      msg.edited_at && !geloescht && el('span', { text: 'bearbeitet' }),
      gruppiert && el('time', { datetime: msg.created_at, text: hm(msg.created_at) }),
      !msg.lokal && hakenKnoten(msg, kanal),
    ].filter(Boolean);
    // Ohne Kopfzeile (Folgenachricht): oben rechts schwebend, der Inhalt weicht aus. Mit Kopfzeile: rechts in der Kopfzeile.
    if (metaTeile.length) {
      const meta = el('div', { class: 'blase__meta' }, metaTeile);
      if (gruppiert) inhalt.unshift(meta);
      else inhalt[0].append(meta);
    }
    if (kanal.is_announcement && !geloescht && !msg.lokal) inhalt.push(fadenEl(msg, antworten));
    const aktionen = !geloescht && (aktionenFuer(msg).length > 0 || kannReagieren(msg));
    const blase = el('div', {
      class: `blase${aktionen ? ' blase--aktiv' : ''}`, tabindex: aktionen ? '0' : null, role: aktionen ? 'button' : null,
      'aria-label': aktionen ? `Nachricht von ${name}, Aktionen öffnen` : null,
      // Maus und Tastatur: Klick/Enter öffnet das Blatt; Touch und Stift: Gedrückthalten (siehe halten())
      onkeydown: aktionen ? (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === blase) { e.preventDefault(); oeffneAktionen(msg, blase); } } : null,
    }, inhalt.filter(Boolean));
    if (aktionen) {
      halten(blase, () => oeffneAktionen(msg, blase));
      // PC: Rechtsklick öffnet die Aktionen (Kopieren, Antworten, Löschen …); mit markiertem Text oder auf Links/Knöpfen bleibt das Browser-Menü
      blase.addEventListener('contextmenu', (e) => {
        if (klickIstTouch(e) || e.target.closest('a, button, input, textarea, video, .faden, .umfrage, .reaktionen') || String(getSelection()).trim()) return;
        e.preventDefault();
        oeffneAktionen(msg, blase);
      });
      // Maus: Klick öffnet das Menü · Doppeltippen/Doppelklick: Standardreaktion (ui-reaktionen.js)
      tippen(blase, msg, { oeffnen: () => oeffneAktionen(msg, blase), darfReagieren: () => kannReagieren(msg), ignorieren: '.faden, .umfrage, .reaktionen' });
    }
    const zeile = el('article', {
      class: `nachricht${eigen ? ' nachricht--eigen' : ''}${gruppiert ? ' nachricht--gleich' : ''}${neu ? ' nachricht--neu' : ''}${msg.bot_slug ? ' nachricht--bot' : ''}${msg.lokal ? ' nachricht--lokal' : ''}${chat.erwaehntMich(msg) ? ' nachricht--erwaehnt' : ''}`,
      'data-id': msg.id,
    }, [gruppiert ? el('div', { class: 'avatar-platz' }) : avatar(msg.author_id, name, '', !!msg.bot_slug), blase]);
    // Wischen (ohne Gedrückthalten): nach links → wer hat gelesen? · nach rechts → antworten.
    // Beides steht auch im Aktionsblatt (Tastatur und Screenreader).
    const lesenA = !geloescht && !msg.lokal && lesenAktion(msg, kanal);
    const antwortenA = !geloescht && !msg.lokal && kannAntwortenAuf(msg);
    if (lesenA) zeile.append(el('div', { class: 'wisch-hinweis wisch-hinweis--links', 'aria-hidden': 'true' }, [icon('auge'), el('small', { text: 'Gelesen von' })]));
    if (antwortenA) zeile.append(el('div', { class: 'wisch-hinweis wisch-hinweis--rechts', 'aria-hidden': 'true' }, [icon('antworten'), el('small', { text: 'Antworten' })]));
    if (lesenA || antwortenA) {
      wischen(blase, zeile, {
        beiLinks: lesenA ? () => { haptik('tipp'); lesenA.tu(); } : null,
        beiRechts: antwortenA ? () => { if (!ansicht || !kannAntwortenAuf(msg)) return; haptik('tipp'); antwortStarten(msg); } : null,
      });
    }
    return zeile;
  }

  // ---- Antworten: normale Kanäle zitieren die Nachricht über dem Eingabefeld; in Ankündigungen ist es ein Faden darunter
  const kannAntwortenAuf = (msg) => (kanal.is_announcement ? !msg.reply_to && (chat.darfSchreiben(kanal) || chat.darfFadenAntworten(kanal)) : chat.darfSchreiben(kanal));
  function antwortStarten(msg) {
    if (kanal.is_announcement) fadenOeffnen(msg.id, { fokus: true });
    else setzeModus({ art: 'antwort', msg });
  }

  function antwortEl(m) {
    const name = autorName(m);
    const geloescht = !!m.deleted_at;
    const aktionen = !geloescht && (aktionenFuer(m).length > 0 || kannReagieren(m));
    const knoten = el('div', {
      class: `antwort${aktionen ? ' antwort--aktiv' : ''}`, 'data-id': m.id, tabindex: aktionen ? '0' : null, role: aktionen ? 'button' : null,
      'aria-label': aktionen ? `Antwort von ${name}, Aktionen öffnen` : null,
      onkeydown: aktionen ? (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === knoten) { e.preventDefault(); oeffneAktionen(m, knoten); } } : null,
    }, [
      avatar(m.author_id, name, 'avatar--faden'),
      el('div', { class: 'antwort__inhalt' }, [
        el('div', { class: 'antwort__kopf' }, [
          nameKnoten(m.bot_slug ? null : m.author_id, name),
          !m.bot_slug && tagPille(chat.person(m.author_id), { klein: true }),
          !m.bot_slug && badgeSymbole(m.author_id),
          el('time', { class: 'blase__zeit', datetime: m.created_at, text: hm(m.created_at) }),
          m.edited_at && !geloescht && el('span', { class: 'blase__zeit', text: 'bearbeitet' }),
        ]),
        geloescht ? geloeschtKnoten(m)
          : el('div', { class: 'blase__text' }, nachrichtText(m)),
        !geloescht && reaktionsLeiste(m),
      ]),
    ]);
    if (aktionen) {
      halten(knoten, () => oeffneAktionen(m, knoten));
      tippen(knoten, m, { oeffnen: () => oeffneAktionen(m, knoten), darfReagieren: () => kannReagieren(m) });
    }
    return knoten;
  }

  /** Antwort-Faden unter einer Ankündigung: Kopf zum Auf-/Zuklappen, die Antworten und (wenn erlaubt) ein Eingabefeld. */
  function fadenEl(parent, antworten) {
    const darf = chat.darfFadenAntworten(kanal) || chat.darfSchreiben(kanal);
    if (!antworten.length && !darf) return null;
    const offen = ansicht.faden.has(parent.id);
    const n = antworten.length;
    const kopf = el('button', {
      class: 'faden__kopf', type: 'button', 'aria-expanded': String(offen),
      onclick: () => { haptik('tipp'); fadenUmschalten(parent.id); },
    }, [
      icon('faden'),
      el('span', { class: 'faden__titel', text: n ? `${n} ${n === 1 ? 'Antwort' : 'Antworten'}` : 'Antworten' }),
      el('span', { class: 'faden__pfeil', 'aria-hidden': 'true' }, [icon(offen ? 'hoch' : 'runter')]),
    ]);
    const teile = [el('div', { class: 'faden__liste' }, antworten.map(antwortEl))];
    if (darf) {
      const feld = el('textarea', {
        class: 'faden__feld', rows: 1, maxlength: chat.MAX_LAENGE, enterkeyhint: 'send', autocomplete: 'off',
        placeholder: 'Antworten …', 'aria-label': `Auf diese Ankündigung antworten`, 'data-faden-feld': parent.id,
      });
      feld.value = ansicht.entwuerfe.get(parent.id) ?? '';
      const knopf = el('button', { class: 'faden__senden', type: 'button', 'aria-label': 'Antwort senden' }, [icon('senden')]);
      const passen = () => { feld.style.height = 'auto'; feld.style.height = `${Math.min(feld.scrollHeight, 120)}px`; };
      feld.addEventListener('input', () => { ansicht.entwuerfe.set(parent.id, feld.value); passen(); });
      feld.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer: coarse)').matches) { e.preventDefault(); fadenSenden(parent, feld, knopf); }
      });
      knopf.addEventListener('click', () => fadenSenden(parent, feld, knopf));
      teile.push(el('div', { class: 'faden__form' }, [feld, knopf]));
      if (offen) queueMicrotask(passen);
    }
    return el('div', { class: `faden${offen ? ' faden--offen' : ''}`, 'data-faden': parent.id }, [
      kopf,
      el('div', { class: 'faden__inhalt', hidden: !offen }, teile),
    ]);
  }

  function fadenKnoten(id) { return ansicht?.verlauf.querySelector(`.faden[data-faden="${CSS.escape(id)}"]`); }
  function fadenZeigen(id, offen, fokus = false) {
    const f = fadenKnoten(id);
    if (!f) return;
    f.classList.toggle('faden--offen', offen);
    f.querySelector('.faden__kopf').setAttribute('aria-expanded', String(offen));
    leeren(f.querySelector('.faden__pfeil')).append(icon(offen ? 'hoch' : 'runter'));
    f.querySelector('.faden__inhalt').hidden = !offen;
    const feld = f.querySelector('.faden__feld');
    if (offen && feld) { feld.style.height = 'auto'; feld.style.height = `${Math.min(feld.scrollHeight, 120)}px`; }
    if (offen && fokus) {
      feld?.focus({ preventScroll: true });
      f.scrollIntoView({ block: 'nearest', behavior: reduziert() ? 'auto' : 'smooth' });
    }
  }
  function fadenUmschalten(id) {
    const offen = !ansicht.faden.has(id);
    if (offen) ansicht.faden.add(id); else ansicht.faden.delete(id);
    fadenZeigen(id, offen, offen);
  }
  function fadenOeffnen(id, { fokus = false } = {}) {
    ansicht.faden.add(id);
    fadenZeigen(id, true, fokus);
  }

  async function fadenSenden(parent, feld, knopf) {
    if (!ansicht || knopf.disabled) return;
    const text = feld.value;
    if (!text.trim()) return;
    // Entwurf und Feld zuerst leeren: Das Senden zeichnet den Verlauf neu, das neue Feld darf nicht den alten Text bekommen.
    ansicht.entwuerfe.delete(parent.id);
    feld.value = '';
    knopf.disabled = true;
    try {
      await chat.senden(kanal.id, text, parent.id);
      haptik('tipp');
    } catch (e) {
      ansicht?.entwuerfe.set(parent.id, text);
      const f = fadenKnoten(parent.id)?.querySelector('.faden__feld');
      if (f) f.value = text;
      toast(e.message, 'fehler');
      haptik('fehler');
    }
    knopf.disabled = false;
  }

  function zitat(id) {
    const q = chat.state.index.get(id);
    const inhalt = !q ? 'Nachricht nicht verfügbar'
      : q.deleted_at ? 'Gelöschte Nachricht' : vorschau(q, 80);
    return el('button', {
      class: 'zitat', type: 'button', onclick: (e) => { e.stopPropagation(); springeZu(id); },
      'aria-label': `Antwort auf ${q ? autorName(q) : 'unbekannt'}: ${inhalt}`,
    }, [
      el('span', { class: 'zitat__name', style: { '--farbe': farbeFuer(farbQuelle(q) ?? id) }, text: q ? autorName(q) : '…' }),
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
    const { liste: alle, mehrAlt } = chat.verlauf(kanal.id);
    // Ankündigungen: Antworten hängen als Faden unter ihrer Ankündigung und stehen nicht im Verlauf selbst.
    let liste = alle;
    const faeden = new Map();
    if (kanal.is_announcement) {
      liste = alle.filter((m) => !m.reply_to);
      for (const m of alle) if (m.reply_to) (faeden.get(m.reply_to) ?? faeden.set(m.reply_to, []).get(m.reply_to)).push(m);
    }
    // Wer gerade in einem Faden tippt, behält Fokus und Cursor, auch wenn der Verlauf neu gezeichnet wird.
    const tippt = document.activeElement?.closest?.('[data-faden-feld]') && v.contains(document.activeElement) ? document.activeElement : null;
    const tipptId = tippt?.dataset.fadenFeld;
    const cursor = tippt ? [tippt.selectionStart, tippt.selectionEnd] : null;
    // Ebenso im Eintragsfeld einer Eintragliste (/event ohne Aufgaben)
    const eintragFeld = document.activeElement?.dataset?.eintragFeld && v.contains(document.activeElement) ? document.activeElement : null;
    const eintragId = eintragFeld?.dataset.eintragFeld;
    const eintragCursor = eintragFeld ? [eintragFeld.selectionStart, eintragFeld.selectionEnd] : null;
    const frag = document.createDocumentFragment();
    if (!mehrAlt) {
      frag.append(el('div', { class: 'anfang' }, [
        el('div', { class: 'anfang__symbol', 'aria-hidden': 'true' }, [kanalIcon(kanal)]),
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
      frag.append(nachrichtEl(msg, vorg, neu, faeden.get(msg.id) ?? []));
      ansicht.gerendert.add(msg.id);
      vorg = msg;
    }
    leeren(v).append(frag);
    if (wasUnten) v.scrollTop = v.scrollHeight;
    else v.scrollTop = topVorher + (v.scrollHeight - hoeheVorher);
    if (tipptId) {
      const neuesFeld = fadenKnoten(tipptId)?.querySelector('.faden__feld');
      if (neuesFeld) { neuesFeld.focus({ preventScroll: true }); if (cursor) neuesFeld.setSelectionRange(cursor[0], cursor[1]); }
    }
    if (eintragId) {
      const neu = [...v.querySelectorAll('[data-eintrag-feld]')].find((f) => f.dataset.eintragFeld === eintragId);
      if (neu) { neu.focus({ preventScroll: true }); if (eintragCursor) neu.setSelectionRange(eintragCursor[0], eintragCursor[1]); }
    }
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

  /** Zu einer Nachricht springen (auch wenn sie älter ist: bis zu 15 Seiten nachladen) und kurz hervorheben. */
  async function springeZu(id) {
    if (!ansicht) return;
    const finde = () => ansicht?.verlauf.querySelector(`[data-id="${CSS.escape(id)}"]`);
    let n = 0;
    while (!finde() && n++ < 15 && ansicht && chat.verlauf(kanal.id).mehrAlt) {
      try { if (!(await chat.ladeAeltere(kanal.id))) break; } catch { break; }
      zeichneVerlauf();
    }
    const z = finde();
    if (!z) { toast('Die Nachricht ist nicht mehr zu finden.'); return; }
    z.scrollIntoView({ block: 'center', behavior: reduziert() ? 'auto' : 'smooth' });
    z.classList.add('nachricht--spring');
    setTimeout(() => z.classList.remove('nachricht--spring'), 1800);
  }
  /** „Lena schreibt …“ unter dem Verlauf (nur der geöffnete Kanal). */
  function tipptZeigen() {
    if (!ansicht) return;
    const n = chat.tipptGerade(kanal.id);
    ansicht.tippt.textContent = !n.length ? '' : n.length === 1 ? `${n[0]} schreibt …` : n.length === 2 ? `${n[0]} und ${n[1]} schreiben …` : n.length === 3 ? `${n[0]}, ${n[1]} und ${n[2]} schreiben …` : 'Mehrere schreiben …';
    ansicht.tippt.classList.toggle('tippt--an', n.length > 0);
  }
  const pinsZeigen = () => { if (ansicht) ansicht.pinKnopf.hidden = chat.pinsVon(kanal.id).length === 0; };

  // ---- Aktionen an Nachrichten
  function aktionenFuer(msg) {
    const a = [];
    if (msg.lokal) return a; // nur für mich sichtbar: eigener Löschen-Knopf in der Nachricht
    const schreiben = chat.darfSchreiben(kanal);
    if (kannAntwortenAuf(msg)) a.push({ text: 'Antworten', symbol: icon('antworten'), ton: 'var(--blau)', tu: () => antwortStarten(msg) });
    const sticker = msg.kind === 'sticker' && !msg.deleted_at ? chat.stickerNachId(msg.sticker_id) : null;
    if (sticker && !chat.stickerHatKopie(sticker)) {
      a.push({
        text: 'Zu meinen Stickern', symbol: icon('plus'), ton: 'var(--ok)',
        tu: async () => {
          try { await chat.stickerKopieren(sticker); toast(`„${sticker.name}“ ist jetzt in deinen Stickern.`, 'ok'); haptik('erfolg'); } catch (e) { toast(e.message, 'fehler'); haptik('fehler'); }
        },
      });
    }
    if (msg.kind === 'text' && msg.body && !msg.bot_slug && chat.state.kanaele.some((k) => chat.darfSchreiben(k))) {
      a.push({ text: 'Weiterleiten', symbol: icon('weiterleiten'), ton: 'var(--violett)', tu: () => weiterleitenBlatt(msg) });
    }
    if (chat.darfAnpinnen() && !msg.reply_to) {
      const an = chat.istAngepinnt(msg.id);
      a.push({
        text: an ? 'Nicht mehr anpinnen' : 'Anpinnen', symbol: icon('pin'), ton: 'var(--orange)',
        tu: async () => { try { await chat.pinSetzen(msg.id, !an); haptik('erfolg'); toast(an ? 'Nicht mehr angepinnt.' : 'Angepinnt.', 'ok'); } catch (e) { toast(e.message, 'fehler'); haptik('fehler'); } },
      });
    }
    if (msg.body) {
      a.push({ text: 'Text kopieren', symbol: icon('kopieren'), ton: 'var(--akzent)', tu: () => navigator.clipboard?.writeText(msg.body).then(() => toast('Kopiert.', 'ok'), () => toast('Kopieren nicht möglich.', 'fehler')) });
    }
    if (schreiben && chat.darfBearbeiten(msg)) a.push({ text: 'Bearbeiten', symbol: icon('bearbeiten'), ton: 'var(--orange)', tu: () => setzeModus({ art: 'bearbeiten', msg }) });
    const lesenA = !(kanal.is_announcement && msg.reply_to) && lesenAktion(msg, kanal);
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
  // Reagieren darf, wer die Nachricht sieht (RLS: can_read_channel); nicht bei gelöschten und nur-für-mich-Nachrichten
  const kannReagieren = (msg) => !msg.lokal && !msg.deleted_at;
  /** WhatsApp-Menü: Emojis über der Nachricht, Aktionen darunter. Ohne Element (z. B. aus der Suche) das Blatt wie bisher. */
  function oeffneAktionen(msg, knoten = null) {
    haptik('tipp');
    const a = aktionenFuer(msg);
    // Wurde die Nachricht während des Haltens neu gezeichnet (neue Nachricht, Lesebestätigung …), ist `knoten` nicht mehr im Dokument:
    // dann die frische Blase derselben Nachricht nehmen, statt auf das alte Blatt auszuweichen.
    let ziel = knoten;
    if (knoten && !knoten.isConnected) {
      const zeile = ansicht?.verlauf.querySelector(`[data-id="${CSS.escape(msg.id)}"]`);
      ziel = zeile?.matches('.antwort') ? zeile : zeile?.querySelector('.blase') ?? null;
    }
    if (ziel?.isConnected) reaktionsMenue(ziel, msg, a, kannReagieren(msg));
    else if (a.length) aktionsBlatt(null, a);
  }

  // ---- Ereignisse aus der Datenschicht
  const ab = chat.beobachten(robust((art, d) => {
    if (art === 'belohnung') { haptik('erfolg'); toast(`+${d.n} Aura · ${d.text}`, 'ok'); }
    if (art === 'leute' || art === 'ansicht') { zeichneVerwaltungsknopf(); zeichneAuge(); }
    if (art === 'ansicht' && ansicht) { zeichneEingabe(); if (ansicht.geladen && !document.activeElement?.closest?.('[data-faden-feld]')) zeichneVerlauf(); }
    if (art === 'leute') punkteAktualisieren(huelle);
    if (art === 'ungelesen' || art === 'leute') zeichneListe();
    if (art === 'kanaele') {
      if (kanal) {
        const neu = chat.kanalNachId(kanal.id);
        if (!neu) { toast('Dieser Kanal ist nicht mehr verfügbar.'); location.hash = '#/'; }
        else if (neu.kind === 'voice' && kanal.kind === 'voice') kanal = neu;
        else { kanal = neu; zeichneKopf(); zeichneEingabe(); }
        // Umbenannt: Adresse nachziehen, sonst findet route() den alten Namen nicht und schließt den Kanal
        if (neu && location.hash.startsWith('#/k/') && location.hash !== `#/k/${encodeURIComponent(neu.name)}`) history.replaceState(null, '', `#/k/${encodeURIComponent(neu.name)}`);
      }
      zeichneListe();
      route();
    }
    if (art === 'leute' && ansicht) { zeichneEingabe(); if (ansicht.geladen && !document.activeElement?.closest?.('[data-faden-feld]')) zeichneVerlauf(); }
    if (art === 'verbindung') zeichneVerbindung();
    if (art === 'tippen' && ansicht && d?.kanalId === kanal?.id) tipptZeigen();
    if (art === 'pins' && ansicht) { pinsZeigen(); if (ansicht.geladen && !document.activeElement?.closest?.('[data-faden-feld]')) zeichneVerlauf(); }
    if ((art === 'stimmen' || art === 'reaktionen') && ansicht?.geladen && !document.activeElement?.closest?.('[data-faden-feld]')) zeichneVerlauf();
    if (art === 'aura-erhalten') { haptik('erfolg'); toast(`+1 Aura von ${chat.person(d?.von)?.display_name ?? 'jemandem'}`, 'ok'); }
    if (art === 'aura' && ansicht?.geladen && !document.activeElement?.closest?.('[data-faden-feld]')) zeichneVerlauf();
    if (art === 'badges' && ansicht?.geladen && !document.activeElement?.closest?.('[data-faden-feld]')) zeichneVerlauf();
    if (art === 'sticker' && ansicht?.geladen && !document.activeElement?.closest?.('[data-faden-feld]')) zeichneVerlauf();
    if (art === 'nachricht' && ansicht?.geladen) {
      const betrifft = d.nachgeholt ? d.nachgeholt === kanal.id : d.msg?.channel_id === kanal.id;
      if (!betrifft) return;
      const warUnten = amUnten();
      const istFaden = kanal.is_announcement && !!d.msg?.reply_to; // Antwort im Faden: nicht ans Ende springen
      zeichneVerlauf({ unten: d.eigen && d.neu && !istFaden });
      if (d.neu && !d.eigen && !d.nachgeholt && !istFaden) {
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
      const erster = chat.state.kanaele.find((k) => k.name === 'allgemein') ?? chat.state.kanaele.find((k) => k.kind !== 'voice') ?? chat.state.kanaele[0];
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
  zeichneAuge();
  zeichneVerbindung();
  route();

  return {
    beenden() {
      ab();
      abStatus();
      nutzer.ende();
      mitglieder.ende();
      removeEventListener('hashchange', route);
      removeEventListener('online', zeichneVerbindung);
      removeEventListener('offline', zeichneVerbindung);
      schliesseChat();
      sprach.ende();
      document.title = TITEL;
    },
  };
}
