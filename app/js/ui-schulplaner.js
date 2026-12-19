// „Schulplaner-Erinnerung“: kleiner Knopf unter der Kanalliste (schickt mir eine Mitteilung, ein Tipp darauf öffnet den Schulplaner)
// und der Schalter „Mitteilungen auf diesem Gerät“ für die Einführung. Beides baut auf push.js (9d) auf und ist tolerant:
// fehlt Migration 0037 oder die Edge Function `push`, gibt es eine kurze Meldung und sonst passiert nichts.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { icon } from './icons.js';
import * as push from './push.js';
import { el, haptik, toast } from './util.js';

const NUR_APP = 'Mitteilungen gehen auf dem iPhone nur, wenn du KlassenTalk+ zum Home-Bildschirm hinzufügst (iOS ab 16.4) und von dort öffnest.';
const NICHT_DA = 'Dieses Gerät kann keine Mitteilungen empfangen.';
const hinweisFuer = (u) => (u.grund === 'ios-app' ? NUR_APP : NICHT_DA);

/** Aktiv = erlaubt und ein Abo in diesem Browser (sonst „aus“). */
async function geraetAn() {
  return push.berechtigung() === 'granted' && !!(await push.abo());
}

// Der Knopf lässt sich pro Gerät ausblenden (Einstellungen → Bedienung). Standard: sichtbar.
const KNOPF_AUS = 'kf_schulplaner_knopf';
export const schulplanerKnopfAn = () => { try { return localStorage.getItem(KNOPF_AUS) !== 'aus'; } catch { return true; } };
export function schulplanerKnopfSetzen(an) {
  try { if (an) localStorage.removeItem(KNOPF_AUS); else localStorage.setItem(KNOPF_AUS, 'aus'); } catch { /* egal */ }
  document.dispatchEvent(new CustomEvent('kf-schulplaner-knopf'));
}

/**
 * Erinnerung schicken: Die Edge Function lässt den SCHULPLANER selbst eine Mitteilung schicken (sie kommt aus seiner eigenen App,
 * ein Tipp darauf öffnet also die Schulplaner-App und nicht Safari). Dafür braucht dieses Gerät hier keine Mitteilungen;
 * sie müssen nur im Schulplaner eingeschaltet sein.
 */
export async function schulplanerErinnern() {
  let r;
  try { r = await push.schulplanerSenden(); } catch (e) {
    // Gibt es die Edge Function `push` noch nicht, antwortet Supabase ohne eigene Fehlermeldung
    throw e.vomServer || e.message.startsWith('Keine Verbindung') ? e : new Error('Push ist noch nicht eingerichtet.');
  }
  if (!r.geraete) throw new Error('Im Schulplaner sind noch keine Mitteilungen eingeschaltet. Schalte sie dort in den Einstellungen ein.');
  if (!r.gesendet) throw new Error('Die Mitteilung konnte nicht zugestellt werden. Prüfe im Schulplaner die Mitteilungen.');
}

/** Kleiner Knopf unter der Kanalliste. */
export function schulplanerKnopf() {
  const text = el('span', { class: 'schulplaner-knopf__text', text: 'Schulplaner-Erinnerung schicken' });
  const knopf = el('button', { class: 'schulplaner-knopf', type: 'button', title: 'Der Schulplaner schickt dir eine Mitteilung. Ein Tipp darauf öffnet ihn.', hidden: !schulplanerKnopfAn() }, [icon('glocke'), text]);
  document.addEventListener('kf-schulplaner-knopf', () => { knopf.hidden = !schulplanerKnopfAn(); });
  knopf.addEventListener('click', async () => {
    haptik('tipp');
    knopf.disabled = true;
    knopf.classList.add('schulplaner-knopf--laeuft');
    try {
      await schulplanerErinnern();
      haptik('erfolg');
      toast('Erinnerung gesendet. Tippe auf die Mitteilung, um den Schulplaner zu öffnen.');
    } catch (e) { haptik('fehler'); toast(e.message, 'fehler'); }
    knopf.disabled = false;
    knopf.classList.remove('schulplaner-knopf--laeuft');
  });
  return knopf;
}

/** Schalter „Mitteilungen auf diesem Gerät“ (Einführung). id muss je Fenster eindeutig sein. */
export function geraeteSchalter(id) {
  const u = push.unterstuetzung();
  const box = el('input', { class: 'schalter', type: 'checkbox', role: 'switch', id, disabled: !u.ok });
  if (u.ok) geraetAn().then((an) => { box.checked = an; });
  box.addEventListener('change', async () => {
    const an = box.checked;
    box.disabled = true;
    haptik('tipp');
    try { if (an) await push.einschalten(); else await push.ausschalten(); haptik('erfolg'); } catch (e) { box.checked = !an; haptik('fehler'); toast(e.message, 'fehler'); }
    box.disabled = false;
  });
  return el('label', { class: 'schalter-zeile', for: id }, [
    el('span', { class: 'verw-zeile__text' }, [
      el('strong', { text: 'Mitteilungen auf diesem Gerät' }),
      el('small', { text: u.ok ? 'Du bekommst eine Mitteilung bei Erwähnungen und Ankündigungen. Genauer einstellbar unter Einstellungen → Mitteilungen.' : hinweisFuer(u) }),
    ]),
    box,
  ]);
}
