// Einführung beim ersten Start (einmal) und der Schalter für @shop, den es auch in den Einstellungen gibt.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as chat from './chat.js';
import { blatt } from './ui.js';
import { geraeteSchalter } from './ui-schulplaner.js';
import { el, haptik, toast } from './util.js';

/** Schalter „Shop-News (@shop)“. id muss je Fenster eindeutig sein; beiAenderung(an) meldet das Ergebnis (nur nach Erfolg). */
export function shopPingSchalter(id, beiAenderung) {
  const da = chat.state.meine.da;
  const box = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id, disabled: !da });
  box.checked = chat.state.meine.shop_ping;
  box.addEventListener('change', async () => {
    const an = box.checked;
    box.disabled = true;
    haptik('tipp');
    try { await chat.meineSetzen({ shop_ping: an }); haptik('erfolg'); beiAenderung?.(an); } catch (e) { box.checked = !an; haptik('fehler'); toast(e.message, 'fehler'); }
    box.disabled = !chat.state.meine.da;
  });
  return el('label', { class: 'schalter-zeile', for: id }, [
    el('span', { class: 'verw-zeile__text' }, [
      el('strong', { text: 'Shop-News (@shop)' }),
      el('small', { text: da ? 'Du wirst erwähnt, wenn Admins neue Schilder oder Aktionen im Shop ankündigen. Jederzeit in den Einstellungen änderbar.' : 'Noch nicht freigeschaltet (Migration 0035 fehlt).' }),
    ]),
    box,
  ]);
}

/** Zeigt die Einführung, wenn ich sie noch nicht (in dieser Version) gesehen habe. Jedes Schließen zählt als gesehen. */
export function einfuehrungZeigen() {
  const m = chat.state.meine;
  if (!m.da || m.einfuehrung >= chat.EINFUEHRUNG_VERSION) return;
  let zu = null;
  const fertig = el('button', { class: 'btn btn--primaer btn--voll', type: 'button', text: 'Los geht’s', onclick: () => { haptik('tipp'); zu?.(); } });
  zu = blatt([
    el('h2', { text: 'Willkommen bei KlassenTalk+' }),
    el('ul', { class: 'einfuehrung__liste' }, [
      el('li', {}, [el('strong', { text: 'Aura sammeln: ' }), 'Sag „danke“, mach bei Umfragen mit und schau täglich vorbei.']),
      el('li', {}, [el('strong', { text: 'Shop: ' }), 'Kauf dir mit Aura Namensschilder (Taschen-Symbol oben).']),
      el('li', {}, [el('strong', { text: 'Schulplaner: ' }), 'Der Glocken-Knopf unter der Kanalliste lässt den Schulplaner dir eine Mitteilung schicken; ein Tipp darauf öffnet ihn (Mitteilungen im Schulplaner müssen an sein). Ausblendbar in den Einstellungen.']),
      el('li', {}, [el('strong', { text: 'Einstellungen: ' }), 'Das Zahnrad unten links: Aussehen, Bedienung, Privatsphäre.']),
    ]),
    shopPingSchalter('einfuehrung-shop'),
    geraeteSchalter('einfuehrung-mitteilungen'),
    fertig,
  ], {
    klasse: 'blatt--einfuehrung',
    beiSchliessen: () => { chat.meineSetzen({ einfuehrung: chat.EINFUEHRUNG_VERSION }).catch(() => {}); },
  });
  fertig.focus();
}
