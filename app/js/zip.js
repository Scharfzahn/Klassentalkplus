// Minimaler ZIP-Leser (nur Lesen, nur gespeichert/deflate) – für WhatsApp-Sticker-Pakete (.wastickers sind ZIP-Dateien).
// Entpackt im Browser mit DecompressionStream; es wird nichts hochgeladen, bevor die Person es bestätigt.
// SPDX-License-Identifier: AGPL-3.0-or-later

const MAX_EINTRAEGE = 200;
const MAX_GROESSE = 4 * 1024 * 1024; // pro Datei (entpackt)

/** Inhalt von deflate-raw entpacken. */
async function inflate(daten) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Dieser Browser kann ZIP-Dateien nicht öffnen. Wähle die Bilder einzeln aus.');
  const strom = new Blob([daten]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(strom).arrayBuffer());
}

/**
 * Dateien aus einem ZIP lesen.
 * @param {ArrayBuffer} puffer
 * @param {number} [maxGroesse] höchste Größe je Datei (entpackt)
 * @returns {Promise<{ name: string, daten: Uint8Array }[]>} ohne Ordner; wirft verständliche Fehler
 */
export async function zipLesen(puffer, maxGroesse = MAX_GROESSE) {
  const b = new Uint8Array(puffer);
  const v = new DataView(puffer);
  // Ende des zentralen Verzeichnisses suchen (steht in den letzten ~64 KB)
  let ende = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { ende = i; break; }
  }
  if (ende < 0) throw new Error('Das ist keine gültige ZIP-Datei.');
  const anzahl = v.getUint16(ende + 10, true);
  let pos = v.getUint32(ende + 16, true);
  if (anzahl > MAX_EINTRAEGE) throw new Error(`Das Paket hat zu viele Dateien (höchstens ${MAX_EINTRAEGE}).`);
  const text = new TextDecoder();
  const ausgabe = [];
  for (let i = 0; i < anzahl; i++) {
    if (pos + 46 > b.length || v.getUint32(pos, true) !== 0x02014b50) throw new Error('Die ZIP-Datei ist beschädigt.');
    const methode = v.getUint16(pos + 10, true);
    const komprimiert = v.getUint32(pos + 20, true);
    const groesse = v.getUint32(pos + 24, true);
    const nameLen = v.getUint16(pos + 28, true);
    const extraLen = v.getUint16(pos + 30, true);
    const kommLen = v.getUint16(pos + 32, true);
    const lokal = v.getUint32(pos + 42, true);
    const name = text.decode(b.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + kommLen;
    if (name.endsWith('/')) continue; // Ordner
    if (groesse > maxGroesse) throw new Error(`„${name}“ ist zu groß.`);
    if (lokal + 30 > b.length || v.getUint32(lokal, true) !== 0x04034b50) throw new Error('Die ZIP-Datei ist beschädigt.');
    const start = lokal + 30 + v.getUint16(lokal + 26, true) + v.getUint16(lokal + 28, true);
    const roh = b.subarray(start, start + komprimiert);
    if (methode === 0) ausgabe.push({ name, daten: roh.slice() });
    else if (methode === 8) ausgabe.push({ name, daten: await inflate(roh) });
    else throw new Error('Diese ZIP-Datei nutzt ein Format, das ich nicht öffnen kann.');
  }
  return ausgabe;
}
