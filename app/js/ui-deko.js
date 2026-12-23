// Vorschauen (Shop-Karten, Details, Konto): mein Profilbild mit Avatar-Deko (0039), meine Profilkarte mit Rahmen/Profildeko (0048).
// SPDX-License-Identifier: AGPL-3.0-or-later
import { avatarKnoten } from './avatar.js';
import * as chat from './chat.js';
import { effektAbspielen, effektSchleife, effektStandbild, rahmenEinsetzen } from './profildeko.js';
import { nameFarbe } from './ui-profil-ansicht.js';
import { el } from './util.js';

/** pfad = Deko (null/'' = keine), gross = größeres Bild (Details). Dekorativ (aria-hidden). */
export function dekoVorschau(pfad, { gross = false } = {}) {
  const ich = chat.ich();
  return el('div', { class: `deko-vorschau${gross ? ' deko-vorschau--gross' : ''}`, 'aria-hidden': 'true' }, [
    avatarKnoten(ich?.id, ich?.display_name ?? 'Du', { klasse: gross ? 'avatar--gross avatar--vorschau' : 'avatar--shop', deko: pfad || '' }),
  ]);
}

/** Kleine Profilkarte mit einem Rahmen oder einer Profildeko (a = Artikel, null = schlicht). gross = Details: die Deko läuft einmal ab. */
export function profilVorschau(a, { gross = false, laufend = false } = {}) {
  const ich = chat.ich();
  const f = nameFarbe(ich?.id);
  const karte = el('span', { class: 'mini-profil__karte' }, [
    avatarKnoten(ich?.id, ich?.display_name ?? 'Du', { klasse: 'avatar--mini-profil', deko: '' }),
    el('strong', { class: `profil-name ${f.klasse}`.trim(), style: f.style, text: ich?.display_name ?? 'Du' }),
    el('i'), el('i'), el('i'),
  ]);
  const huelle = el('span', { class: `mini-profil profil-huelle${gross ? ' mini-profil--gross' : ''}${a?.art === 'effekt' ? ' mini-profil--effekt' : ''}`, 'aria-hidden': 'true' }, [karte]);
  if (a?.art === 'rahmen') rahmenEinsetzen(huelle, a);
  if (a?.art === 'effekt') { if (gross) effektAbspielen(huelle, a); else if (laufend) effektSchleife(huelle, a); else huelle.append(effektStandbild(a)); }
  return huelle;
}
