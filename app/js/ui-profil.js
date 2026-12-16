// Profil: Nutzer-Leiste unten in der Kanalliste (Bild, Name, Status bzw. Spiel), Profilkopf mit Bild ändern
// und der Schalter für die Spiel-Anzeige im Konto-Blatt.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as aktivitaet from './aktivitaet.js';
import { avatarEntfernen, avatarKnoten, avatarSpeichern, bildVorbereiten } from './avatar.js';
import * as chat from './chat.js';
import { icon } from './icons.js';
import * as status from './status.js';
import { avatarMitStatus, statusPunkt, statusUntertitel } from './ui-status.js';
import { badgeSymbole, nameFarbe } from './ui-profil-ansicht.js';
import { el, farbeFuer, haptik, leeren, toast } from './util.js';

const ROLLEN = { member: 'Mitglied', moderator: 'Moderator', admin: 'Admin' };

// ---------------------------------------------------------------- Nutzer-Leiste (wie in Discord unten links)
/** Kleine Leiste mit meinem Bild, Namen und Status/Spiel; antippen öffnet das Profil. Gibt { knoten, ende } zurück. */
export function nutzerLeiste({ beiOeffnen }) {
  const knopf = el('button', { class: 'nutzer', type: 'button', 'aria-label': 'Mein Konto', onclick: () => { haptik('tipp'); beiOeffnen(); } });
  const zeichne = () => {
    const ich = chat.ich();
    if (!ich) return;
    const sub = statusUntertitel(ich.id);
    leeren(knopf).append(
      avatarMitStatus(ich.id, ich.display_name, ''),
      el('span', { class: 'nutzer__text' }, [
        el('strong', { text: ich.display_name }),
        el('small', { class: sub.spiel ? 'nutzer__spiel' : null }, sub.knoten),
      ]),
      el('span', { class: 'nutzer__zahnrad', 'aria-hidden': 'true' }, [icon('einstellungen')]),
    );
  };
  zeichne();
  const abos = [status.beobachten(zeichne), chat.beobachten((art) => { if (art === 'leute') zeichne(); })];
  return { knoten: knopf, ende: () => abos.forEach((f) => f()) };
}

// ---------------------------------------------------------------- Profilkopf (Bild ändern)
export function profilKopf() {
  const ich = chat.ich();
  const eingabe = el('input', { class: 'nur-vorlesen', type: 'file', accept: 'image/*', tabindex: '-1', 'aria-hidden': 'true' });
  const bildPlatz = el('div', { class: 'profil__bild' });
  const namensBlock = el('div', { class: 'profil__name' });
  const zeichneName = () => {
    const p = chat.ich();
    if (!p) return;
    const f = nameFarbe(p.id);
    leeren(namensBlock).append(
      el('div', { class: 'profil__namezeile' }, [el('strong', { class: `profil-name ${f.klasse}`.trim(), style: f.style, text: p.display_name }), badgeSymbole(p.id, 6)]),
      el('small', { text: `${ROLLEN[p.role] ?? p.role} · über den Schulplaner` }),
    );
  };
  const aktionen = el('div', { class: 'profil__aktionen' });
  const fehler = el('p', { class: 'meldung meldung--fehler', role: 'alert', hidden: true });
  let vorschau = null; // { blob, url }
  let laeuft = false;

  const vorschauVerwerfen = () => { if (vorschau) URL.revokeObjectURL(vorschau.url); vorschau = null; };
  const meldung = (text) => { fehler.textContent = text ?? ''; fehler.hidden = !text; };

  const zeichne = () => {
    const p = chat.ich();
    leeren(bildPlatz);
    const gross = vorschau
      ? el('div', { class: 'avatar avatar--gross', style: { '--farbe': farbeFuer(p.id) }, 'aria-hidden': 'true' }, [
        el('img', { class: 'avatar__bild', src: vorschau.url, alt: '' })])
      : avatarKnoten(p.id, p.display_name, { klasse: 'avatar--gross', kinder: [statusPunkt(p.id)] });
    bildPlatz.append(
      el('button', {
        class: 'profil__aendern', type: 'button', 'aria-label': 'Profilbild ändern', disabled: laeuft || !!vorschau,
        onclick: () => { meldung(''); eingabe.click(); },
      }, [gross]),
    );
    leeren(aktionen);
    if (vorschau) {
      aktionen.append(
        el('button', { class: 'btn btn--primaer', type: 'button', disabled: laeuft, text: laeuft ? 'Speichere …' : 'Übernehmen', onclick: uebernehmen }),
        el('button', { class: 'btn', type: 'button', disabled: laeuft, text: 'Verwerfen', onclick: () => { vorschauVerwerfen(); zeichne(); } }),
      );
    } else {
      aktionen.append(...[
        el('button', { class: 'btn', type: 'button', disabled: laeuft, onclick: () => { meldung(''); eingabe.click(); } }, [icon('kamera'), 'Bild ändern']),
        p.avatar_path && el('button', { class: 'btn btn--gefahr', type: 'button', disabled: laeuft, text: 'Entfernen', onclick: entfernen }),
      ].filter(Boolean));
    }
  };

  async function uebernehmen() {
    if (!vorschau || laeuft) return;
    laeuft = true;
    zeichne();
    try {
      await avatarSpeichern(vorschau.blob);
      vorschauVerwerfen();
      haptik('erfolg');
      toast('Profilbild gespeichert.', 'ok');
    } catch (e) {
      haptik('fehler');
      meldung(e.message);
    }
    laeuft = false;
    zeichne();
  }

  async function entfernen() {
    if (laeuft) return;
    laeuft = true;
    zeichne();
    try { await avatarEntfernen(); haptik('erfolg'); toast('Profilbild entfernt.', 'ok'); } catch (e) { haptik('fehler'); meldung(e.message); }
    laeuft = false;
    zeichne();
  }

  eingabe.addEventListener('change', async () => {
    const datei = eingabe.files?.[0];
    eingabe.value = '';
    if (!datei) return;
    try {
      const blob = await bildVorbereiten(datei);
      vorschauVerwerfen();
      vorschau = { blob, url: URL.createObjectURL(blob) };
    } catch (e) {
      meldung(e.message);
      haptik('fehler');
    }
    zeichne();
  });

  const abo = chat.beobachten((art) => {
    if ((art === 'leute' || art === 'badges') && namensBlock.isConnected) zeichneName();
    if (art === 'leute' && !vorschau && !laeuft && bildPlatz.isConnected) zeichne();
  });
  const knoten = el('section', { class: 'profil' }, [
    el('div', { class: 'profil__kopf' }, [
      bildPlatz,
      namensBlock,
    ]),
    aktionen, fehler, eingabe,
  ]);
  zeichne();
  zeichneName();
  return { knoten, ende: () => { abo(); vorschauVerwerfen(); } };
}

// ---------------------------------------------------------------- Spiel-Anzeige (Schalter + Vorschau)
export function aktivitaetAbschnitt() {
  const box = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id: 'konto-spiel' });
  box.checked = chat.ich()?.share_activity !== false;
  const jetzt = el('p', { class: 'verw-hilfe profil__jetzt', 'aria-live': 'polite' });
  const zeigeJetzt = () => {
    const akt = aktivitaet.meine();
    jetzt.hidden = !akt;
    leeren(jetzt);
    if (akt) jetzt.append(icon('spiel'), `${aktivitaet.text(akt)} – ${box.checked ? 'andere sehen das jetzt.' : 'für andere unsichtbar.'}`);
  };
  box.addEventListener('change', async () => {
    const an = box.checked;
    box.disabled = true;
    haptik('tipp');
    try { await chat.einstellungSetzen({ share_activity: an }); haptik('erfolg'); } catch (e) { box.checked = !an; haptik('fehler'); toast(e.message, 'fehler'); }
    box.disabled = false;
    zeigeJetzt();
  });
  const abo = aktivitaet.beobachten(zeigeJetzt);
  zeigeJetzt();
  const knoten = el('section', { class: 'verw-abschnitt' }, [
    el('h4', { text: 'Aktivität' }),
    el('label', { class: 'schalter-zeile', for: 'konto-spiel' }, [
      el('span', { class: 'verw-zeile__text' }, [
        el('strong', { text: 'Spiel anzeigen' }),
        el('small', { text: 'Mit der Desktop-App (kommt später) sehen andere „Spielt …“ neben deinem Namen. Es wird nirgends gespeichert und verschwindet, sobald du aufhörst.' }),
      ]),
      box,
    ]),
    jetzt,
  ]);
  return { knoten, ende: abo };
}
