# Mitgelieferte Bibliotheken

| Datei | Quelle | Version | Lizenz |
| --- | --- | --- | --- |
| `supabase.js` | [@supabase/supabase-js](https://www.npmjs.com/package/@supabase/supabase-js) (`dist/umd/supabase.js`) | 2.120.0 | MIT (`LICENSE-supabase-js.txt`) |

| – | Formen in `app/js/icons.js`: [Lucide](https://lucide.dev) (`lucide-static`) | 1.93.0 | ISC (`LICENSE-lucide.txt`) |
| – | Emoji-Liste mit deutschen Suchwörtern in `app/js/emoji-daten.js`: [emojibase-data](https://emojibase.dev) (`de/data.json`, erzeugt mit `tools/emoji-daten.py`) | 18.0.0 | MIT (`LICENSE-emojibase.txt`) |
| – | Formen in `app/js/icons.js`: [Tabler Icons](https://tabler.io/icons) (`@tabler/icons`) | 3.59.0 | MIT (`LICENSE-tabler-icons.txt`) |

Lokal eingebunden, damit die Seite keine externen Ressourcen laden muss (strenge CSP, kein Tracking).
Icons: kein Laufzeit-Download – die Pfade stehen direkt in `icons.js` (Quelle je Zeile im Kommentar).
Aktualisieren: `npm pack @supabase/supabase-js@2`, Datei aus `dist/umd/` ersetzen, Version hier eintragen.
