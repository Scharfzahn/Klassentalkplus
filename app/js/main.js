// KlassenTalk+ – Start: Anmelde-Rücksprung auswerten, Sitzung prüfen, passende Ansicht zeigen.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { bedienungAbschnitt } from './ui-reaktionen.js';
import { cfg } from './config.js';
import { abmelden, anmelden, anmeldungStarten, datenExportieren, kontoLoeschen, rueckkehrLesen, sb } from './auth.js';
import { append, el, haptik, leeren, toast } from './util.js';
import * as chat from './chat.js';
import * as lesen from './lesen.js';
import * as sprache from './sprache.js';
import * as sprachraum from './sprachraum.js';
import * as status from './status.js';
import { chatStarten } from './ui-chat.js';
import { lesenSchalter } from './ui-lesen.js';
import { aktivitaetAbschnitt, namensschildAbschnitt, profilKopf } from './ui-profil.js';
import { tagAbschnitt } from './tag.js';
import { bioEditor } from './ui-profil-ansicht.js';
import { statusAbschnitt } from './ui-status.js';
import { desktopAnbinden } from './aktivitaet.js';
import { icon } from './icons.js';
import { blatt } from './ui.js';
import { themeAnwenden } from './theme.js';
import { aussehenAbschnitt } from './ui-theme.js';

const app = document.getElementById('app');

function zeige(...knoten) {
  leeren(app);
  append(app, knoten);
}

function ladeAnsicht(text) {
  zeige(el('div', { class: 'laden ansicht' }, [el('div', { class: 'kringel', role: 'status', 'aria-label': text }), el('div', { text })]));
}

function loginAnsicht(fehler = '', info = '') {
  const knopf = el('button', {
    class: 'btn btn--schulplaner btn--gross btn--voll', type: 'button',
    onclick: () => { haptik('tipp'); knopf.disabled = true; knopf.classList.add('btn--laeuft'); anmeldungStarten(); },
  }, [el('img', { class: 'btn__logo', src: 'img/schulplaner.svg', alt: '', width: 28, height: 28 }), 'Mit Schulplaner anmelden']);
  zeige(el('main', { class: 'login ansicht' }, [
    el('section', { class: 'karte' }, [
      el('img', { class: 'logo', src: 'img/icon.svg', alt: '', width: 84, height: 84 }),
      el('div', {}, [
        el('h1', { class: 'titel', text: 'KlassenTalk+' }),
        el('p', { class: 'untertitel', text: 'Der Chat für unsere Klasse.' }),
      ]),
      fehler && el('div', { class: 'meldung meldung--fehler', role: 'alert', text: fehler }),
      info && el('div', { class: 'meldung meldung--info', text: info }),
      knopf,
      el('p', { class: 'hinweis', text: 'Du meldest dich beim Schulplaner an. KlassenTalk+ erfährt nur deinen Namen und eine Kennung – kein Passwort.' }),
    ]),
    el('footer', { class: 'fuss' }, [
      el('a', { href: cfg.quellcodeUrl, rel: 'noopener noreferrer', text: 'Quellcode (AGPL-3.0)' }),
      el('span', { text: 'Keine Tracker, keine Werbung' }),
    ]),
  ]));
}

function loeschenDialog() {
  const feld = el('input', { class: 'feld', placeholder: 'LÖSCHEN', autocomplete: 'off', 'aria-label': 'Zur Bestätigung LÖSCHEN eintippen' });
  const weg = el('button', { class: 'btn btn--gefahr btn--voll', type: 'button', disabled: true, text: 'Konto endgültig löschen' });
  feld.addEventListener('input', () => { weg.disabled = feld.value.trim() !== 'LÖSCHEN'; });
  const zu = blatt([
    el('h2', { text: 'Konto löschen?' }),
    el('p', { text: 'Dein Profil, alle deine Nachrichten, Reaktionen, Sprachnachrichten und Dateien werden gelöscht. Das geht nicht rückgängig.' }),
    el('p', { text: 'Tippe zur Bestätigung LÖSCHEN ein.' }),
    feld, weg,
    el('button', { class: 'btn btn--voll', type: 'button', text: 'Abbrechen', onclick: () => zu() }),
  ]);
  weg.addEventListener('click', async () => {
    weg.disabled = true;
    try {
      await kontoLoeschen();
      zu();
      haptik('erfolg');
      chatBeenden();
      loginAnsicht('', 'Dein Konto wurde gelöscht.');
    } catch (e) {
      weg.disabled = false;
      haptik('fehler');
      toast(e.message, 'fehler');
    }
  });
}

function kontoBlatt() {
  const kopf = profilKopf();
  const spiel = aktivitaetAbschnitt();
  const schild = namensschildAbschnitt();
  const tag = tagAbschnitt();
  const zu = blatt([
    el('h2', { class: 'nur-vorlesen', text: 'Mein Konto' }),
    kopf.knoten,
    bioEditor().knoten,
    statusAbschnitt(),
    aussehenAbschnitt(),
    tag.knoten,
    schild.knoten,
    spiel.knoten,
    bedienungAbschnitt(),
    lesenSchalter(),
    el('button', { class: 'btn btn--voll', type: 'button', onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await datenExportieren(); toast('Deine Daten wurden heruntergeladen.', 'ok'); } catch (err) { toast(err.message, 'fehler'); }
      e.currentTarget.disabled = false;
    } }, [icon('download'), 'Meine Daten herunterladen']),
    el('button', { class: 'btn btn--voll', type: 'button', text: 'Abmelden', onclick: async () => { zu(); await abmelden(); } }),
    el('button', { class: 'btn btn--gefahr btn--voll', type: 'button', text: 'Konto löschen …', onclick: () => { zu(); loeschenDialog(); } }),
  ], { klasse: 'blatt--hoch blatt--profil', beiSchliessen: () => { kopf.ende(); spiel.ende(); schild.ende(); } });
}

let chatUi = null;
function chatBeenden() {
  chatUi?.beenden();
  chatUi = null;
  status.stoppen();
  lesen.stoppen();
  sprache.linksVergessen();
  sprachraum.stoppen();
  chat.stoppen();
}

let ladeFuer = null;
async function hauptAnsicht(userId) {
  if (ladeFuer === userId || (chatUi && chat.state.meId === userId)) return; // läuft schon
  ladeFuer = userId;
  try { await hauptAnsichtBauen(userId); } finally { ladeFuer = null; }
}

async function hauptAnsichtBauen(userId) {
  chatBeenden();
  ladeAnsicht('Lade deine Kanäle …');
  try {
    await chat.start(userId);
  } catch (e) {
    console.error(e);
  }
  if (!chat.ich()) {
    chatBeenden();
    await sb.auth.signOut({ scope: 'local' });
    loginAnsicht('Dein Profil wurde nicht gefunden. Bitte melde dich neu an.');
    return;
  }
  const huelle = el('div', { class: 'huelle' });
  zeige(huelle);
  status.starten(userId);
  lesen.starten();
  sprachraum.starten();
  chatUi = chatStarten(huelle, { beiKonto: () => kontoBlatt() });
}

async function start() {
  themeAnwenden();
  updatesAktivieren();
  desktopAnbinden(); // Spiel-Anzeige: hört auf die (spätere) Desktop-App

  const rueck = rueckkehrLesen();
  if (rueck?.abgebrochen) loginAnsicht('', 'Anmeldung abgebrochen.');
  else if (rueck?.fehler) loginAnsicht(rueck.fehler);
  else if (rueck?.ausweis) {
    ladeAnsicht('Anmeldung läuft …');
    try { await anmelden(rueck); } catch (e) { loginAnsicht(e.message); return abonnieren(); }
  }

  const { data } = await sb.auth.getSession();
  if (data.session) await hauptAnsicht(data.session.user.id);
  else if (!rueck) loginAnsicht();
  abonnieren();
}

function abonnieren() {
  sb.auth.onAuthStateChange((ereignis, sitzung) => {
    if (ereignis === 'SIGNED_OUT') { chatBeenden(); loginAnsicht(); }
    // SIGNED_IN nach verifyOtp wird oben in start() behandelt
    if (ereignis === 'SIGNED_IN' && sitzung && !app.querySelector('.huelle-chat')) setTimeout(() => hauptAnsicht(sitzung.user.id), 0);
  });
}

start();

/**
 * Neue App-Version ohne App-Schließen: beim Zurückkehren in die App nach einer neuen Version fragen; ist sie da, lädt die
 * Seite neu – aber nie mitten in einem Sprachkanal oder während man etwas eintippt (dann beim nächsten Wechsel in den Hintergrund).
 */
function updatesAktivieren() {
  if (!('serviceWorker' in navigator)) return;
  const hatteAlte = !!navigator.serviceWorker.controller; // bei der allerersten Installation nicht neu laden
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    setInterval(() => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); }, 30 * 60_000);
  }).catch(() => {});
  let wartet = false;
  const beschaeftigt = () => !!document.querySelector('.huelle-chat--voice')
    || [...document.querySelectorAll('textarea, input[type="text"], input:not([type])')].some((f) => f.value.trim());
  const neuLaden = () => { if (!beschaeftigt() || document.visibilityState === 'hidden') location.reload(); else wartet = true; };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hatteAlte) neuLaden(); });
  document.addEventListener('visibilitychange', () => { if (wartet && document.visibilityState === 'hidden' && !document.querySelector('.huelle-chat--voice')) location.reload(); });
}

