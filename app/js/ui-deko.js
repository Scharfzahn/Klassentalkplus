// Vorschau einer Avatar-Deko (Shop-Karten, Details): mein eigenes Profilbild mit der Deko darum (Migration 0039).
// SPDX-License-Identifier: AGPL-3.0-or-later
import { avatarKnoten } from './avatar.js';
import * as chat from './chat.js';
import { el } from './util.js';

/** pfad = Deko (null/'' = keine), gross = größeres Bild (Details). Dekorativ (aria-hidden). */
export function dekoVorschau(pfad, { gross = false } = {}) {
  const ich = chat.ich();
  return el('div', { class: `deko-vorschau${gross ? ' deko-vorschau--gross' : ''}`, 'aria-hidden': 'true' }, [
    avatarKnoten(ich?.id, ich?.display_name ?? 'Du', { klasse: gross ? 'avatar--gross avatar--vorschau' : 'avatar--shop', deko: pfad || '' }),
  ]);
}
