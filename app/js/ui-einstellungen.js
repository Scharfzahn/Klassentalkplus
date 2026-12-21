// Einstellungen als eigener Vollbild-Screen (wie der Shop), getrennt vom Konto-Blatt (Profil, Status, Tag, Namensschild).
// Hier: Aussehen, Bedienung, Lesebestätigung, Mitteilungen (Push), Spiel-Anzeige, Daten herunterladen, Abmelden, Konto löschen.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { desktopAbschnitt } from './pc.js';
import { datenExportieren } from './auth.js';
import { icon } from './icons.js';
import { bedienungAbschnitt } from './ui-reaktionen.js';
import { lesenSchalter } from './ui-lesen.js';
import { aktivitaetAbschnitt } from './ui-profil.js';
import { pushAbschnitt } from './ui-push.js';
import { aussehenAbschnitt } from './ui-theme.js';
import { el, haptik, toast } from './util.js';

let offen = null;

/** Öffnet die Einstellungen. beiAbmelden/beiLoeschen kommen aus main.js (dort liegen Abmelden und der Lösch-Dialog). */
export function einstellungenOeffnen({ beiAbmelden, beiLoeschen }) {
  if (offen) return;
  const vorher = document.activeElement;
  const spiel = aktivitaetAbschnitt();
  const mitteilungen = pushAbschnitt();

  const schliessen = () => {
    if (!offen) return;
    offen = null;
    spiel.ende();
    mitteilungen.ende();
    document.removeEventListener('keydown', esc);
    removeEventListener('hashchange', schliessen);
    seite.classList.add('einst--zu');
    setTimeout(() => seite.remove(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200);
    vorher?.focus?.();
  };
  const esc = (e) => { if (e.key === 'Escape' && !document.querySelector('.schleier:not(.schleier--zu)')) schliessen(); };

  const export_ = el('button', { class: 'btn btn--voll', type: 'button', onclick: async (e) => {
    e.currentTarget.disabled = true;
    try { await datenExportieren(); toast('Deine Daten wurden heruntergeladen.', 'ok'); } catch (err) { toast(err.message, 'fehler'); }
    e.currentTarget.disabled = false;
  } }, [icon('download'), 'Meine Daten herunterladen']);

  const seite = el('div', { class: 'einst', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Einstellungen' }, [
    el('header', { class: 'einst__kopf' }, [
      el('button', { class: 'knopf-rund', type: 'button', 'aria-label': 'Einstellungen schließen', onclick: () => { haptik('tipp'); schliessen(); } }, [icon('schliessen')]),
      el('h1', { class: 'einst__titel' }, [icon('einstellungen'), 'Einstellungen']),
    ]),
    el('main', { class: 'einst__inhalt' }, [
      el('div', { class: 'einst__spalte' }, [
        aussehenAbschnitt(),
        bedienungAbschnitt(),
        lesenSchalter(),
        mitteilungen.knoten,
        spiel.knoten,
        desktopAbschnitt(),
        el('section', { class: 'verw-abschnitt' }, [
          el('h4', { text: 'Konto' }),
          export_,
          el('button', { class: 'btn btn--voll', type: 'button', text: 'Abmelden', onclick: async () => { schliessen(); await beiAbmelden(); } }),
          el('button', { class: 'btn btn--gefahr btn--voll', type: 'button', text: 'Konto löschen …', onclick: () => { schliessen(); beiLoeschen(); } }),
        ]),
      ]),
    ]),
  ]);

  offen = schliessen;
  document.addEventListener('keydown', esc);
  addEventListener('hashchange', schliessen);
  document.body.append(seite);
  seite.querySelector('.knopf-rund').focus();
}
