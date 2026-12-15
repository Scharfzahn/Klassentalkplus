// Slash-Befehle der Bots: Befehl erkennen und die Eingaben prüfen (reine Funktionen, ohne Datenbank).
// Läuft in Supabase (Deno) und in Node (Tests). Die Ausführung steht in bot.ts.
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface BotZeile {
  slug: string;
  display_name: string;
  command: string;
  aliases: string[];
  description: string;
  usage: string | null;
  function_name: string | null;
  min_role: 'member' | 'moderator' | 'admin';
  enabled: boolean;
}

export const RANG = { member: 1, moderator: 2, admin: 3 } as const;
export type Rolle = keyof typeof RANG;

export class BefehlFehler extends Error {}

/** „/würfel 20“ → { befehl: 'würfel', rest: '20' }; kein Befehl → null. Groß-/Kleinschreibung egal. */
export function befehlLesen(text: string): { befehl: string; rest: string } | null {
  const m = /^\/([a-zäöüß0-9_-]{1,30})(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return m ? { befehl: m[1].toLowerCase(), rest: (m[2] ?? '').trim() } : null;
}

/** Bot zu einem Befehl (oder Alias) finden. */
export function botFinden(befehl: string, bots: BotZeile[]): BotZeile | null {
  return bots.find((b) => b.enabled && (b.command === befehl || b.aliases.includes(befehl))) ?? null;
}

// ---------------------------------------------------------------- /würfel [Seiten]
export function wuerfelParsen(rest: string): number {
  if (!rest) return 6;
  if (!/^\d{1,4}$/.test(rest)) throw new BefehlFehler('Nutze: /würfel [Seiten], z. B. /würfel 20.');
  const n = Number(rest);
  if (n < 2 || n > 1000) throw new BefehlFehler('Der Würfel hat 2 bis 1000 Seiten.');
  return n;
}

// ---------------------------------------------------------------- /umfrage [anonym] Frage? | Antwort 1 | Antwort 2
export interface UmfrageDaten {
  question: string;
  options: string[];
  anonymous: boolean;
}
export const UMFRAGE_USAGE = '/umfrage [anonym] Frage? | Antwort 1 | Antwort 2';

export function umfrageParsen(rest: string): UmfrageDaten {
  let text = rest.trim();
  let anonymous = false;
  const m = /^anonym(?:\s+|$)/i.exec(text);
  if (m) { anonymous = true; text = text.slice(m[0].length).trim(); }
  const teile = text.split('|').map((t) => t.replace(/\s+/g, ' ').trim());
  if (teile.length < 3 || teile.some((t) => !t)) {
    throw new BefehlFehler(`Eine Umfrage braucht eine Frage und mindestens 2 Antworten, getrennt mit |. Beispiel: ${UMFRAGE_USAGE}`);
  }
  const [question, ...options] = teile;
  if (question.length > 200) throw new BefehlFehler('Die Frage ist zu lang (höchstens 200 Zeichen).');
  if (options.length > 6) throw new BefehlFehler('Höchstens 6 Antworten.');
  if (options.some((o) => o.length > 60)) throw new BefehlFehler('Jede Antwort darf höchstens 60 Zeichen haben.');
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) throw new BefehlFehler('Die Antworten müssen verschieden sein.');
  return { question, options, anonymous };
}

// ---------------------------------------------------------------- /event Titel | Datum | Aufgabe (Anzahl) | Aufgabe …
// Ohne Aufgaben entsteht eine Eintragliste („Was bringst du mit?“): /event Grillen | 12.3.
export const EVENT_USAGE = '/event Titel | 12.3. | Kuchen (3) | Getränke | Musik (1)';
export interface EventDaten { title: string; datum: string | null; options: string[]; max: (number | null)[] }
const DATUM = /^\d{1,2}\.\s?\d{1,2}\.?(\d{2,4})?(\s+\d{1,2}[:.]\d{2}(\s*Uhr)?)?$/i;

/** „Frühstück | 12.3. | Kuchen (3) | Getränke“ → Titel, Datum (optional) und Aufgaben mit Höchstzahl (optional, in Klammern). Keine Aufgaben = Eintragliste. */
export function eventParsen(rest: string): EventDaten {
  const teile = rest.split('|').map((t) => t.replace(/\s+/g, ' ').trim());
  const title = teile.shift() ?? '';
  let datum: string | null = null;
  if (teile.length && DATUM.test(teile[0])) datum = teile.shift()!;
  if (!title || teile.some((t) => !t)) throw new BefehlFehler(`Ein Termin braucht einen Titel; Aufgaben sind optional, getrennt mit |. Ohne Aufgaben entsteht eine Eintragliste. Beispiel: ${EVENT_USAGE}`);
  if (title.length > 100) throw new BefehlFehler('Der Titel ist zu lang (höchstens 100 Zeichen).');
  if (teile.length > 10) throw new BefehlFehler('Höchstens 10 Aufgaben.');
  const options: string[] = [];
  const max: (number | null)[] = [];
  for (const t of teile) {
    const m = /^(.*?)\s*\((\d{1,2})\)$/.exec(t);
    const name = (m ? m[1] : t).trim();
    const n = m ? Number(m[2]) : null;
    if (!name) throw new BefehlFehler(`Die Aufgabe „${t}“ hat keinen Namen.`);
    if (n !== null && n < 1) throw new BefehlFehler('Die Anzahl in Klammern muss mindestens 1 sein.');
    if (name.length > 60) throw new BefehlFehler('Jede Aufgabe darf höchstens 60 Zeichen haben.');
    options.push(name); max.push(n);
  }
  if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) throw new BefehlFehler('Die Aufgaben müssen verschieden sein.');
  return { title, datum, options, max };
}

/** „12.3.“ / „12.03.2027“ → „2027-03-12“ (ohne Jahr: das nächste Mal, das noch nicht vorbei ist); sonst ''. Für die Liste in WerMachtWas. */
export function datumIso(datum: string | null, jetzt: Date): string {
  const m = datum ? /^(\d{1,2})\.\s?(\d{1,2})\.?(\d{2,4})?/.exec(datum) : null;
  if (!m) return '';
  const tag = Number(m[1]), monat = Number(m[2]);
  let jahr = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : jetzt.getUTCFullYear();
  const heute = Date.UTC(jetzt.getUTCFullYear(), jetzt.getUTCMonth(), jetzt.getUTCDate());
  const bau = (j: number) => new Date(Date.UTC(j, monat - 1, tag));
  let d = bau(jahr);
  if (!m[3] && d.getTime() < heute) { jahr += 1; d = bau(jahr); }
  if (d.getUTCMonth() !== monat - 1 || d.getUTCDate() !== tag) return '';
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- /mute Name [Dauer]
export const MUTE_USAGE = '/mute Name [Dauer], z. B. /mute Lena 10m · /mute Lena aus';
const DAUER = /^(\d{1,4})\s*(m|min|h|d|t)?$/i;
const MAX_MUTE_MS = 7 * 86_400_000;

/** „10m“, „2h“, „1d“, „30“ (= Minuten) → Millisekunden; „aus“ → null (Stummschaltung beenden). Kein Dauer-Wort → undefined. */
export function dauerParsen(wort: string): number | null | undefined {
  const w = wort.trim().toLowerCase();
  if (['aus', 'ende', 'stop', 'frei', 'weg', 'off'].includes(w)) return null;
  const m = DAUER.exec(w);
  if (!m) return undefined;
  const n = Number(m[1]);
  const einheit = (m[2] ?? 'm').toLowerCase();
  const ms = n * (einheit === 'h' ? 3_600_000 : einheit === 'd' || einheit === 't' ? 86_400_000 : 60_000);
  if (n === 0) return null;
  if (ms > MAX_MUTE_MS) throw new BefehlFehler('Höchstens 7 Tage. Für länger: Verwaltung → Personen.');
  return ms;
}

export interface Person { id: string; display_name: string; role: Rolle }

/** „Lena Müller 10m“ → { person, dauerMs } (Standard 1 Stunde; null = aufheben). */
export function muteParsen(rest: string, leute: Person[]): { person: Person; dauerMs: number | null } {
  const woerter = rest.replace(/^@/, '').trim().split(/\s+/).filter(Boolean);
  if (!woerter.length) throw new BefehlFehler(`Wen? ${MUTE_USAGE}`);
  let dauerMs: number | null = 3_600_000;
  if (woerter.length > 1) {
    const d = dauerParsen(woerter[woerter.length - 1]);
    if (d !== undefined) { dauerMs = d; woerter.pop(); }
  }
  const name = woerter.join(' ').replace(/^@/, '').toLowerCase();
  const genau = leute.filter((p) => p.display_name.toLowerCase() === name);
  const treffer = genau.length ? genau : leute.filter((p) => p.display_name.toLowerCase().startsWith(name));
  if (!treffer.length) throw new BefehlFehler(`Ich kenne niemanden, der „${woerter.join(' ')}“ heißt.`);
  if (treffer.length > 1) throw new BefehlFehler(`Mehrere passen: ${treffer.slice(0, 5).map((p) => p.display_name).join(', ')}. Schreib den Namen genauer.`);
  return { person: treffer[0], dauerMs };
}

// ---------------------------------------------------------------- /sticker [an|aus|status|Sekunden|upload an|aus]
export const STICKER_USAGE = '/sticker [an | aus | 30 | upload an | upload aus | status]';
export type StickerAktion =
  | { art: 'status' }
  | { art: 'pause'; sekunden: number }
  | { art: 'upload'; an: boolean };
export const STANDARD_PAUSE_S = 60;

export function stickerParsen(rest: string): StickerAktion {
  const w = rest.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!w.length || w[0] === 'status') return { art: 'status' };
  if (w[0] === 'upload' || w[0] === 'hinzufügen') {
    if (w[1] === 'an' || w[1] === 'ein') return { art: 'upload', an: true };
    if (w[1] === 'aus') return { art: 'upload', an: false };
    throw new BefehlFehler('Nutze: /sticker upload an oder /sticker upload aus.');
  }
  if (w[0] === 'an' || w[0] === 'ein') return { art: 'pause', sekunden: STANDARD_PAUSE_S };
  if (w[0] === 'aus') return { art: 'pause', sekunden: 0 };
  if (/^\d{1,4}$/.test(w[0])) {
    const s = Number(w[0]);
    if (s > 3600) throw new BefehlFehler('Die Pause darf höchstens 3600 Sekunden dauern.');
    return { art: 'pause', sekunden: s };
  }
  throw new BefehlFehler(`Nutze: ${STICKER_USAGE}`);
}

export const sekundenText = (s: number) => (s % 60 === 0 && s >= 60 ? `${s / 60} ${s === 60 ? 'Minute' : 'Minuten'}` : `${s} ${s === 1 ? 'Sekunde' : 'Sekunden'}`);

/** „bis 14:30 Uhr“ (heute) bzw. „bis Do., 14:30 Uhr“ in deutscher Zeit. */
export function bisText(bis: Date, jetzt: Date): string {
  const zone = 'Europe/Berlin';
  const tag = (d: Date) => d.toLocaleDateString('de-DE', { timeZone: zone });
  const uhr = bis.toLocaleTimeString('de-DE', { timeZone: zone, hour: '2-digit', minute: '2-digit' });
  return tag(bis) === tag(jetzt) ? `${uhr} Uhr` : `${bis.toLocaleDateString('de-DE', { timeZone: zone, weekday: 'short', day: 'numeric', month: 'numeric' })}, ${uhr} Uhr`;
}
