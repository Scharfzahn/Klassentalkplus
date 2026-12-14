// KlassenTalk+ – Start: Anmelde-Rücksprung auswerten, Sitzung prüfen, passende Ansicht zeigen.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { cfg } from './config.js';
import { abmelden, anmelden, anmeldungStarten, datenExportieren, kontoLoeschen, rueckkehrLesen, sb } from './auth.js';
import { append, el, farbeFuer, haptik, initiale, leeren, toast } from './util.js';

const app = document.getElementById('app');
const ROLLEN = { member: 'Mitglied', moderator: 'Moderator', admin: 'Admin' };

function zeige(...knoten) {
  leeren(app);
  append(app, knoten);
}

function ladeAnsicht(text) {
  zeige(el('div', { class: 'laden ansicht' }, [el('div', { class: 'kringel', role: 'status', 'aria-label': text }), el('div', { text })]));
}

function loginAnsicht(fehler = '', info = '') {
  const knopf = el('button', {
    class: 'btn btn--primaer btn--gross btn--voll', type: 'button',
    onclick: () => { haptik('tipp'); knopf.disabled = true; anmeldungStarten(); },
  }, ['🎒 Mit Schulplaner anmelden']);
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

/** Unten einblendendes Fenster. Gibt eine Funktion zum Schließen zurück. */
function blatt(inhalt) {
  const schleier = el('div', { class: 'schleier', role: 'dialog', 'aria-modal': 'true' }, [
    el('div', { class: 'blatt' }, [el('div', { class: 'blatt__griff' }), ...inhalt]),
  ]);
  const zu = () => { schleier.remove(); document.removeEventListener('keydown', esc); };
  const esc = (e) => { if (e.key === 'Escape') zu(); };
  schleier.addEventListener('click', (e) => { if (e.target === schleier) zu(); });
  document.addEventListener('keydown', esc);
  document.body.append(schleier);
  schleier.querySelector('button, input')?.focus();
  return zu;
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
      loginAnsicht('', 'Dein Konto wurde gelöscht.');
    } catch (e) {
      weg.disabled = false;
      haptik('fehler');
      toast(e.message, 'fehler');
    }
  });
}

function kontoBlatt(profil) {
  const zu = blatt([
    el('h2', { text: 'Mein Konto' }),
    el('div', { class: 'blatt__wer' }, [
      el('div', { class: 'avatar', style: { '--farbe': farbeFuer(profil.id) }, 'aria-hidden': 'true', text: initiale(profil.display_name) }),
      el('div', {}, [el('strong', { text: profil.display_name }), el('small', { text: `${ROLLEN[profil.role] ?? profil.role} · angemeldet über den Schulplaner` })]),
    ]),
    el('button', { class: 'btn btn--voll', type: 'button', text: '⬇️ Meine Daten herunterladen', onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await datenExportieren(); toast('Deine Daten wurden heruntergeladen.', 'ok'); } catch (err) { toast(err.message, 'fehler'); }
      e.currentTarget.disabled = false;
    } }),
    el('button', { class: 'btn btn--voll', type: 'button', text: 'Abmelden', onclick: async () => { zu(); await abmelden(); } }),
    el('button', { class: 'btn btn--gefahr btn--voll', type: 'button', text: 'Konto löschen …', onclick: () => { zu(); loeschenDialog(); } }),
  ]);
}

async function hauptAnsicht(userId) {
  const { data: profil, error } = await sb.from('profiles').select('id, display_name, role').eq('id', userId).maybeSingle();
  if (error || !profil) {
    await sb.auth.signOut({ scope: 'local' });
    loginAnsicht('Dein Profil wurde nicht gefunden. Bitte melde dich neu an.');
    return;
  }
  zeige(el('div', { class: 'huelle ansicht' }, [
    el('header', { class: 'leiste' }, [
      el('h1', { class: 'leiste__titel', text: 'KlassenTalk+' }),
      el('button', {
        class: 'avatar', type: 'button', style: { '--farbe': farbeFuer(profil.id) },
        'aria-label': `Mein Konto (${profil.display_name})`, text: initiale(profil.display_name),
        onclick: () => { haptik('tipp'); kontoBlatt(profil); },
      }),
    ]),
    el('main', { class: 'leer' }, [el('div', {}, [
      el('h2', { text: `Hallo ${profil.display_name}! 👋` }),
      el('p', { text: 'Du bist angemeldet. Die Kanäle kommen im nächsten Schritt.' }),
    ])]),
  ]));
}

async function start() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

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
    if (ereignis === 'SIGNED_OUT') loginAnsicht();
    // SIGNED_IN nach verifyOtp wird oben in start() behandelt
    if (ereignis === 'SIGNED_IN' && sitzung && !app.querySelector('.leiste')) setTimeout(() => hauptAnsicht(sitzung.user.id), 0);
  });
}

start();
