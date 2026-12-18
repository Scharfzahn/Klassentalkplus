// Status-Oberfläche: farbiger Punkt am Avatar (Form + Farbe, damit es auch ohne Farbensehen klappt),
// Mitgliederliste "Wer ist da?" und die Statusauswahl im Konto-Blatt.
// Die Punkte werden direkt am Element nachgeführt (data-status), ohne den Verlauf neu zu zeichnen.
// SPDX-License-Identifier: AGPL-3.0-or-later
import * as aktivitaet from './aktivitaet.js';
import { avatarKnoten, avatareAbgleichen } from './avatar.js';
import * as chat from './chat.js';
import * as status from './status.js';
import { icon } from './icons.js';
import { schildHintergrund } from './namensschild.js';
import { tagPille } from './tag.js';
import { blatt } from './ui.js';
import { badgePille, nameFarbe, profilOeffnen } from './ui-profil-ansicht.js';
import { el, haptik, leeren, toast } from './util.js';

// ---------------------------------------------------------------- Punkt am Avatar
function punktSetzen(n) {
  const st = status.statusVon(n.dataset.statusId);
  n.dataset.status = st;
  n.title = status.statusText(st);
}

/** Kleiner Statuspunkt für die Person `id`; sitzt unten rechts am Avatar (der Avatar braucht position: relative). */
export function statusPunkt(id) {
  const n = el('span', { class: 'statuspunkt', 'aria-hidden': 'true', 'data-status-id': id });
  punktSetzen(n);
  return n;
}

/** Alle Punkte und Zähler unter `wurzel` auf den aktuellen Stand bringen. */
export function punkteAktualisieren(wurzel = document) {
  wurzel.querySelectorAll('[data-status-id]').forEach(punktSetzen);
  avatareAbgleichen(wurzel);
  const da = status.mitglieder().filter((m) => status.istDa(m.status)).length;
  wurzel.querySelectorAll('[data-da-zahl]').forEach((n) => { n.textContent = String(da); });
}

/** Avatar (Bild oder Buchstabe) mit Statuspunkt (für Listen). */
export function avatarMitStatus(id, name, klasse = 'avatar--klein') {
  return avatarKnoten(id, name, { klasse, kinder: [statusPunkt(id)] });
}

/** Zweite Zeile unter einem Namen: "Spielt Minecraft" (mit Controller-Symbol) oder der Status. */
export function statusUntertitel(id) {
  const akt = status.aktivitaetVon(id);
  if (akt) return { text: aktivitaet.text(akt), knoten: [icon('spiel'), aktivitaet.text(akt)], spiel: true };
  const t = status.statusText(status.statusVon(id));
  return { text: t, knoten: [t], spiel: false };
}

const ROLLEN_TEXT = { member: 'Mitglied', moderator: 'Moderation', admin: 'Admin' };

// ---------------------------------------------------------------- Mitgliederliste "Wer ist da?"
/** Knopf für die Chat-Kopfzeile. */
export function mitgliederKnopf() {
  const da = status.mitglieder().filter((m) => status.istDa(m.status)).length;
  return el('button', {
    class: 'knopf-pille', type: 'button', 'aria-label': 'Mitglieder anzeigen', title: 'Mitglieder',
    onclick: () => { haptik('tipp'); mitgliederBlatt(); },
  }, [icon('personen'), el('span', { class: 'knopf-pille__zahl', 'data-da-zahl': '', text: String(da) })]);
}

/**
 * Lebendige Liste "Wer ist da?" (nach Rolle gruppiert, mit Online-Punkt und Spiel-Anzeige). Gibt { knoten, ende } zurück;
 * ende() beim Entfernen aufrufen. Wird als Blatt (schmal) und als feste Spalte (breit) benutzt.
 */
export function mitgliederListe() {
  const inhalt = el('div', { class: 'mitglieder' });
  let erste = true;
  const zeichne = () => {
    leeren(inhalt);
    const alle = status.mitglieder();
    // nach Rolle gruppiert (Admins, Moderation, Mitglieder); darin zuerst, wer da ist, dann nach Namen
    const dar = (m) => (status.istDa(m.status) ? 0 : 1);
    const gruppen = [['Admins', 'admin'], ['Moderation', 'moderator'], ['Mitglieder', 'member']]
      .map(([titel, rolle]) => [titel, alle.filter((m) => m.p.role === rolle).sort((a, b) => dar(a) - dar(b))]);
    let i = 0;
    for (const [titel, liste] of gruppen) {
      if (!liste.length) continue;
      inhalt.append(el('section', { class: 'mitglieder__gruppe', 'aria-label': `${titel}, ${liste.length}` }, [
        el('h3', { class: 'mitglieder__titel', text: `${titel} – ${liste.length}` }),
        el('ul', { class: 'mitglieder__liste' }, liste.map(({ p }) => {
          const ich = p.id === chat.state.meId;
          const st = status.statusVon(p.id);
          const sub = statusUntertitel(p.id);
          const f = nameFarbe(p.id);
          const badges = chat.badgesVon(p.id);
          return el('li', {
            class: `mitglied${erste ? ' mitglied--neu' : ''}${status.istDa(st) ? '' : ' mitglied--aus'}`, style: { '--i': Math.min(i++, 14) },
          }, [
            el('button', {
              class: `mitglied__knopf${schildHintergrund(p.namensschild, p.namensschild_bild) ? ' mitglied__knopf--schild' : ''}`, type: 'button', 'data-person': p.id, 'data-schild': p.namensschild || null,
              'aria-label': `${p.display_name}${ich ? ' (du)' : ''}${p.tag ? `, Tag ${p.tag}` : ''}, ${sub.text}, ${ROLLEN_TEXT[p.role] ?? ''}, Profil öffnen`,
              onclick: () => { haptik('tipp'); profilOeffnen(p.id); },
            }, [
              schildHintergrund(p.namensschild, p.namensschild_bild),
              avatarMitStatus(p.id, p.display_name, ''),
              el('span', { class: 'mitglied__text', 'aria-hidden': 'true' }, [
                el('span', { class: 'name-zeile' }, [
                  el('strong', { class: `profil-name ${f.klasse}`.trim(), style: f.style, text: p.display_name + (ich ? ' (du)' : '') }),
                  tagPille(p, { klein: true }),
                ]),
                el('small', { class: sub.spiel ? 'mitglied__spiel' : null }, sub.knoten),
              ]),
              badges.length > 0 && el('span', { class: 'mitglied__badges', 'aria-hidden': 'true' }, badges.slice(0, 3).map((b) => badgePille(b, { nurSymbol: true }))),
            ]),
          ]);
        })),
      ]));
    }
    erste = false;
  };
  const abos = [status.beobachten(zeichne), chat.beobachten((art) => { if (art === 'leute' || art === 'badges') zeichne(); })];
  zeichne();
  return { knoten: inhalt, ende: () => abos.forEach((f) => f()) };
}

export function mitgliederBlatt() {
  const liste = mitgliederListe();
  blatt([el('h2', { text: 'Mitglieder' }), liste.knoten], { klasse: 'blatt--hoch', beiSchliessen: liste.ende });
}

// ---------------------------------------------------------------- Auswahl im Konto-Blatt
export function statusAbschnitt() {
  const knoepfe = status.STATUS_WAHL.map(([wert, text]) => {
    const k = el('button', {
      class: 'status-knopf', type: 'button', role: 'radio', 'aria-checked': String(status.meineWahl() === wert),
      onclick: async () => {
        if (status.meineWahl() === wert) return;
        haptik('tipp');
        knoepfe.forEach((x) => { x.disabled = true; });
        try {
          await status.statusSetzen(wert);
          haptik('erfolg');
        } catch (e) {
          haptik('fehler');
          toast(e.message, 'fehler');
        }
        knoepfe.forEach((x) => { x.disabled = false; });
        zeichne();
      },
    }, [el('span', { class: 'statuspunkt statuspunkt--inline', 'aria-hidden': 'true', 'data-status': wert ?? 'online' }), text]);
    k.dataset.wert = wert ?? 'auto';
    return k;
  });
  const zeichne = () => knoepfe.forEach((k, i) => k.setAttribute('aria-checked', String(status.meineWahl() === status.STATUS_WAHL[i][0])));
  return el('section', { class: 'verw-abschnitt' }, [
    el('h4', { text: 'Mein Status' }),
    el('div', { class: 'status-wahl', role: 'radiogroup', 'aria-label': 'Mein Status' }, knoepfe),
    el('p', { class: 'verw-hilfe', text: 'Automatisch heißt: Du giltst als online, solange KlassenTalk+ offen ist. „Unsichtbar“ zeigt dich als offline. Gespeichert wird nur, was du hier wählst – nie, wann du zuletzt da warst.' }),
  ]);
}
