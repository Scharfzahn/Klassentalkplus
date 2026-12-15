// Profil einer Person ansehen (Bild, Name, Rolle, Status, Badges, Bio) und die eigene Bio bearbeiten.
// Admins vergeben hier Badges; Moderation/Admins kommen von hier aus in die Verwaltung der Person.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { avatarKnoten } from './avatar.js';
import * as chat from './chat.js';
import { icon } from './icons.js';
import { rendern } from './markdown.js';
import * as status from './status.js';
import { blatt } from './ui.js';
import { verwaltungOeffnen } from './ui-admin.js';
import { statusPunkt, statusUntertitel } from './ui-status.js';
import { buntFarbe, el, farbeFuer, haptik, leeren, toast } from './util.js';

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

// ---------------------------------------------------------------- Bio bearbeiten
/** Editor für die eigene Bio mit Zeichenzähler und Vorschau. Gibt { knoten } zurück. */
export function bioEditor() {
  const ich = chat.ich();
  const feld = el('textarea', {
    class: 'feld bio__feld', id: 'bio-feld', rows: '4', maxlength: String(chat.BIO_MAX), spellcheck: 'true',
    placeholder: 'Schreib etwas über dich … mit **fett**, *kursiv*, Listen und Links.',
  });
  feld.value = ich?.bio ?? '';
  const zaehler = el('small', { class: 'bio__zaehler', 'aria-live': 'polite' });
  const vorschau = el('div', { class: 'bio__vorschau', 'aria-live': 'polite' });
  const speichern = el('button', { class: 'btn btn--primaer', type: 'button', text: 'Bio speichern' });
  const fehler = el('p', { class: 'meldung meldung--fehler', role: 'alert', hidden: true });

  const aktualisieren = () => {
    const n = feld.value.length;
    zaehler.textContent = `${n} / ${chat.BIO_MAX}`;
    leeren(vorschau);
    if (feld.value.trim()) vorschau.append(el('small', { class: 'bio__vorschau-titel', text: 'Vorschau' }), rendern(feld.value));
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
    } catch (e) {
      haptik('fehler');
      fehler.textContent = e.message;
      fehler.hidden = false;
    }
    aktualisieren();
  });
  aktualisieren();
  const knoten = el('section', { class: 'verw-abschnitt bio' }, [
    el('label', { for: 'bio-feld' }, [el('h4', { text: 'Meine Bio' })]),
    feld,
    el('div', { class: 'bio__zeile' }, [el('small', { class: 'verw-hilfe', text: 'Markdown: **fett**, *kursiv*, ~~durchgestrichen~~, `Code`, [Text](https://…), - Liste, > Zitat' }), zaehler]),
    vorschau, fehler, speichern,
  ]);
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
    inhalt.append(
      el('div', { class: 'profil__banner', style: { '--farbe': farbeFuer(p.id) }, 'aria-hidden': 'true' }),
      el('div', { class: 'profil__kopf' }, [
        avatarKnoten(p.id, p.display_name, { klasse: 'avatar--gross', kinder: [statusPunkt(p.id)] }),
        el('div', { class: 'profil__name' }, [
          el('strong', { class: `profil-name ${f.klasse}`.trim(), style: f.style, text: p.display_name + (ich ? ' (du)' : '') }),
          el('small', { class: `profil-rolle profil-rolle--${p.role}`, text: ROLLEN[p.role] ?? p.role }),
          el('small', { class: sub.spiel ? 'profil__spiel' : null }, sub.knoten),
        ]),
      ]),
      badges.length > 0 && el('section', { class: 'verw-abschnitt' }, [
        el('h4', { text: 'Badges' }),
        el('div', { class: 'badges', role: 'list' }, badges.map((b) => el('div', { role: 'listitem' }, [badgePille(b)]))),
      ]),
    );
    if (ich) inhalt.append(bioEditor().knoten);
    else {
      inhalt.append(el('section', { class: 'verw-abschnitt' }, [
        el('h4', { text: 'Über mich' }),
        p.bio ? rendern(p.bio) : el('p', { class: 'verw-hilfe', text: 'Noch keine Bio.' }),
      ]));
    }
    if (chat.ich()?.role === 'admin' && chat.state.badges.length > 0) inhalt.append(badgeVergabe(p));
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

  const zu = blatt([el('h2', { class: 'nur-vorlesen', text: `Profil von ${chat.person(id).display_name}` }), inhalt], {
    klasse: 'blatt--hoch blatt--profil', beiSchliessen: () => { abos.forEach((f) => f()); },
  });
  // Zeichnen erst, wenn sich etwas Sichtbares ändert; ein halb getipptes Bio-Feld darf dabei nicht verloren gehen.
  const neuZeichnen = () => { if (!inhalt.contains(document.activeElement) || document.activeElement?.tagName !== 'TEXTAREA') zeichne(); };
  const abos = [status.beobachten(neuZeichnen), chat.beobachten((art) => { if (art === 'badges' || art === 'leute') neuZeichnen(); })];
  zeichne();
  return zu;
}
