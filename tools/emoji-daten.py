#!/usr/bin/env python3
# Erzeugt app/js/emoji-daten.js (alle Emojis mit deutschen Suchwörtern) aus emojibase-data (MIT, https://emojibase.dev).
# Start: python3 -I tools/emoji-daten.py <Pfad zu emojibase-data/package/de/data.json>
# Nur Emojis bis Version 15.1 (ältere Geräte zeigen neuere als leeres Kästchen); ohne Hautfarben-Varianten.
# SPDX-License-Identifier: AGPL-3.0-or-later
import json, pathlib, sys

MAX_VERSION = 15.1
GRUPPEN = ['Smileys & Gefühle', 'Menschen & Körper', None, 'Tiere & Natur', 'Essen & Trinken', 'Reisen & Orte', 'Aktivitäten', 'Gegenstände', 'Symbole', 'Flaggen']

def main(pfad):
    daten = json.loads(pathlib.Path(pfad).read_text(encoding='utf-8'))
    liste = []
    for e in sorted(daten, key=lambda e: e.get('order', 10**9)):
        g = e.get('group')
        if g is None or g == 2 or e.get('version', 99) > MAX_VERSION:
            continue
        such = ' '.join(dict.fromkeys([e['label'].lower()] + [t.lower() for t in e.get('tags', [])]))
        liste.append([e['emoji'], g, such])
    ziel = pathlib.Path(__file__).resolve().parent.parent / 'app' / 'js' / 'emoji-daten.js'
    zeilen = ',\n'.join(json.dumps(x, ensure_ascii=False, separators=(',', ':')) for x in liste)
    ziel.write_text(
        '// Erzeugt von tools/emoji-daten.py aus emojibase-data (MIT, Lizenz: app/vendor/LICENSE-emojibase.txt). Nicht von Hand ändern.\n'
        '// Je Eintrag: [Emoji, Gruppe, Suchwörter (deutsch)].\n'
        '// SPDX-License-Identifier: AGPL-3.0-or-later\n'
        f'export const GRUPPEN = {json.dumps(GRUPPEN, ensure_ascii=False)};\n'
        f'export const EMOJIS = [\n{zeilen}\n];\n', encoding='utf-8')
    print(len(liste), 'Emojis →', ziel)

if __name__ == '__main__':
    main(sys.argv[1])
