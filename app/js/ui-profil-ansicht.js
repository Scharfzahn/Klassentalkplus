// Profil einer Person ansehen (Bild, Name, Rolle, Status, Badges, Bio) und die eigene Bio bearbeiten.
// Admins vergeben hier Badges; Moderation/Admins kommen von hier aus in die Verwaltung der Person.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { avatarKnoten } from './avatar.js';
import * as chat from './chat.js';
import { tagPille } from './tag.js';
import { icon } from './icons.js';
import { rendern } from './markdown.js';
import { effektAbspielen, getragen, rahmenEinsetzen } from './profildeko.js';
import * as status from './status.js';
import { blatt } from './ui.js';
import { verwaltungOeffnen } from './ui-admin.js';
import { statusPunkt, statusUntertitel } from './ui-status.js';
import { append, buntFarbe, el, haptik, leeren, toast } from './util.js';

const ROLLEN = { member: 'Mitglied', moderator: 'Moderator', admin: 'Admin' };

/** Namensfarbe als Eigenschaften für `el`: Klasse (Admin rot, Moderation grün) und bunte Grundfarbe. */
export function nameFarbe(id) {
  return { klasse: id ? chat.rollenKlasse(id) : '', style: { '--farbe': id ? buntFarbe(id) : 'var(--primaer)' } };
}

function badgeIcon(b) {
  try { return icon(b.icon); } catch { return icon('stern'); }
}

/** Ein Abzeichen als kleine Pille (Symbol + Name). */
export function badgePille(b, { nurSymbol = false } = {}) {
  return el('span', {
    class: `badge badge--${b.color}${nurSymbol ? ' badge--klein' : ''}`, title: `${b.name}${b.description ? ` – ${b.description}` : ''}`,
    ...(nurSymbol ? { role: 'img', 'aria-label': `Badge ${b.name}` } : {}),
  }, [badgeIcon(b), !nurSymbol && el('span', { text: b.name })]);
}

/** Kleine Badge-Symbole direkt neben dem Namen (wie Rollen-Symbole in Discord); null, wenn die Person keine hat. */
export function badgeSymbole(id, max = 3) {
  const badges = id ? chat.badgesVon(id) : [];
  if (!badges.length) return null;
  return el('span', { class: 'name-badges', role: 'group', 'aria-label': `Badges: ${badges.map((b) => b.name).join(', ')}` },
    badges.slice(0, max).map((b) => badgePille(b, { nurSymbol: true })));
}

// ---------------------------------------------------------------- Eigene Bio
/**
 * Eigene Bio: zeigt zuerst nur den fertigen Text und einen Knopf „Bio bearbeiten“.
 * Erst dort erscheint der Markdown-Text zum Ändern (mit Zeichenzähler und Vorschau). Gibt { knoten } zurück.
 */
export function bioEditor() {
  const knoten = el('section', { class: 'verw-abschnitt bio' });
  let bearbeiten = false;

  const zeichneAnsicht = () => {
    const bio = chat.ich()?.bio;
    knoten.append(
      el('h4', { text: 'Meine Bio' }),
      bio ? rendern(bio) : el('p', { class: 'verw-hilfe', text: 'Noch keine Bio.' }),
      el('button', {
        class: 'btn btn--voll', type: 'button', text: 'Bio bearbeiten',
        onclick: () => { haptik('tipp'); bearbeiten = true; zeichne(); knoten.querySelector('textarea')?.focus(); },
      }),
    );
  };

  const zeichneEditor = () => {
    const feld = el('textarea', {
      class: 'feld bio__feld', id: 'bio-feld', rows: '4', maxlength: String(chat.BIO_MAX), spellcheck: 'true',
      placeholder: 'Schreib etwas über dich … mit **fett**, *kursiv*, Listen und Links.',
    });
    feld.value = chat.ich()?.bio ?? '';
    const zaehler = el('small', { class: 'bio__zaehler', 'aria-live': 'polite' });
    const vorschau = el('div', { class: 'bio__vorschau', 'aria-live': 'polite' });
    const speichern = el('button', { class: 'btn btn--primaer', type: 'button', text: 'Bio speichern' });
    const fehler = el('p', { class: 'meldung meldung--fehler', role: 'alert', hidden: true });
    const aktualisieren = () => {
      zaehler.textContent = `${feld.value.length} / ${chat.BIO_MAX}`;
      leeren(vorschau);
      if (feld.value.trim()) vorschau.append(el('small', { class: 'bio__vorschau-titel', text: 'Vorschau' }), rendern(feld.value));
      vorschau.hidden = !feld.value.trim();
      speichern.disabled = feld.value.trim() === (chat.ich()?.bio ?? '');
    };
    feld.addEventListener('input', aktualisieren);
    speichern.addEventListener('click', async () => {
      speichern.disabled = true;
      fehler.hidden = true;
      try {
        await chat.bioSetzen(feld.value);
        haptik('erfolg');
        toast('Bio gespeichert.', 'ok');
        bearbeiten = false;
        zeichne();
      } catch (e) {
        haptik('fehler');
        fehler.textContent = e.message;
        fehler.hidden = false;
        speichern.disabled = false;
      }
    });
    aktualisieren();
    knoten.append(
      el('label', { for: 'bio-feld' }, [el('h4', { text: 'Meine Bio bearbeiten' })]),
      feld,
      el('div', { class: 'bio__zeile' }, [el('small', { class: 'verw-hilfe', text: 'Markdown: **fett**, *kursiv*, __unterstrichen__, ~~durchgestrichen~~, `Code` (Antippen kopiert), [Text](https://…), - Liste, > Zitat' }), zaehler]),
      vorschau, fehler,
      el('div', { class: 'verw-knoepfe' }, [
        speichern,
        el('button', { class: 'btn', type: 'button', text: 'Abbrechen', onclick: () => { bearbeiten = false; zeichne(); } }),
      ]),
    );
  };

  function zeichne() {
    leeren(knoten);
    if (bearbeiten) zeichneEditor(); else zeichneAnsicht();
  }
  zeichne();
  return { knoten };
}

// ---------------------------------------------------------------- Profil ansehen
/** Öffnet das Profilblatt der Person `id`. */
export function profilOeffnen(id) {
  if (!chat.person(id)) return null;
  const inhalt = el('div', { class: 'profil-ansicht' });
  const zeichne = () => {
    const p = chat.person(id);
    leeren(inhalt);
    if (!p) { inhalt.append(el('p', { class: 'leer-hinweis', text: 'Diese Person gibt es nicht mehr.' })); return; }
    const ich = p.id === chat.state.meId;
    const sub = statusUntertitel(p.id);
    const f = nameFarbe(p.id);
    const badges = chat.badgesVon(p.id);
    append(inhalt, [
      el('div', { class: 'profil__kopf' }, [
        avatarKnoten(p.id, p.display_name, { klasse: 'avatar--gross', kinder: [statusPunkt(p.id)] }),
        el('div', { class: 'profil__name' }, [
          el('div', { class: 'profil__namezeile' }, [
            el('strong', { class: `profil-name ${f.klasse}`.trim(), style: f.style, text: p.display_name + (ich ? ' (du)' : '') }),
            tagPille(p),
            badgeSymbole(p.id, 6),
          ]),
          el('small', { class: `profil-rolle profil-rolle--${p.role}`, text: ROLLEN[p.role] ?? p.role }),
          (chat.auraVon(p.id) > 0 || ich) && el('small', { class: 'profil__aura' }, [icon('stern'), ` ${chat.auraVon(p.id)} Aura`]),
          el('small', { class: sub.spiel ? 'profil__spiel' : null }, sub.knoten),
        ]),
      ]),
      badges.length > 0 && el('section', { class: 'verw-abschnitt' }, [
        el('h4', { text: 'Badges' }),
        el('div', { class: 'badges', role: 'list' }, badges.map((b) => el('div', { role: 'listitem' }, [badgePille(b)]))),
      ]),
    ]);
    if (ich) inhalt.append(bioEditor().knoten);
    else {
      inhalt.append(el('section', { class: 'verw-abschnitt' }, [
        el('h4', { text: 'Über mich' }),
        p.bio ? rendern(p.bio) : el('p', { class: 'verw-hilfe', text: 'Noch keine Bio.' }),
      ]));
    }
    if (chat.istAdmin() && chat.state.badges.length > 0) inhalt.append(badgeVergabe(p));
    if (!ich && (chat.darfRolleAendern(p) || chat.darfStummschalten(p))) {
      inhalt.append(el('button', {
        class: 'btn btn--voll', type: 'button', text: 'Rolle und Stummschalten …',
        onclick: () => { haptik('tipp'); zu(); verwaltungOeffnen({ person: p.id }); },
      }));
    }
  };

  function badgeVergabe(p) {
    const hat = new Set(chat.badgesVon(p.id).map((b) => b.key));
    return el('section', { class: 'verw-abschnitt' }, [
      el('h4', { text: 'Badges vergeben (Admin)' }),
      el('div', { class: 'badges' }, chat.state.badges.map((b) => {
        const an = hat.has(b.key);
        return el('button', {
          class: `badge badge--${b.color} badge--knopf${an ? ' badge--an' : ''}`, type: 'button', 'aria-pressed': String(an),
          title: b.description, 'data-badge': b.key,
          onclick: async (e) => {
            const knopf = e.currentTarget;
            knopf.disabled = true;
            try { await chat.badgeSetzen(p.id, b.key, !an); haptik('erfolg'); } catch (err) { haptik('fehler'); toast(err.message, 'fehler'); }
          },
        }, [badgeIcon(b), el('span', { text: b.name })]);
      })),
    ]);
  }

  // Rahmen um die Karte und Profildeko darüber (Migration 0048). Die Deko läuft je Öffnen genau einmal, auch wenn der Shop erst später lädt.
  const huelle = el('div', { class: 'profil-huelle' });
  let rahmenId = null, gespielt = false;
  const schmuecken = () => {
    const p = chat.person(id);
    const rahmen = getragen(p, 'rahmen'), effekt = getragen(p, 'effekt');
    if ((rahmen?.id ?? null) !== rahmenId) { rahmenId = rahmen?.id ?? null; rahmenEinsetzen(huelle, rahmen); }
    huelle.classList.toggle('hat-effekt', !!effekt);
    if (effekt && !gespielt) { gespielt = true; effektAbspielen(huelle, effekt); }
  };

  const zu = blatt([el('h2', { class: 'nur-vorlesen', text: `Profil von ${chat.person(id).display_name}` }), inhalt], {
    klasse: 'blatt--hoch blatt--profil', huelle, beiSchliessen: () => { abos.forEach((f) => f()); },
  });
  // Zeichnen erst, wenn sich etwas Sichtbares ändert; ein halb getipptes Bio-Feld darf dabei nicht verloren gehen.
  const neuZeichnen = () => { if (!inhalt.querySelector('textarea')) zeichne(); };
  const abos = [status.beobachten(neuZeichnen), chat.beobachten((art) => { if (art === 'leute' || art === 'shop') schmuecken(); if (art === 'badges' || art === 'leute' || art === 'aura') neuZeichnen(); })];
  zeichne();
  schmuecken();
  return zu;
}
