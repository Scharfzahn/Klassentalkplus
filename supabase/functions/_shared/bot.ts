// Bots ausführen: Befehl prüfen (Rechte, Tempo), Wirkung ausführen und die Bot-Nachricht anlegen.
// Alles Datenbank-Spezifische steckt hinter der Schnittstelle BotDb – die Edge Function reicht Supabase hinein,
// die Node-Tests reichen eine Attrappe hinein. Läuft unter Deno und Node.
// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  BefehlFehler, RANG, bisText, datumIso, eventParsen, botFinden, befehlLesen, muteParsen, sekundenText, stickerParsen, umfrageParsen, wuerfelParsen,
  type BotZeile, type Person, type Rolle,
} from './befehle.ts';

/** Fehler mit passendem HTTP-Status und einer Meldung, die die Person lesen darf. */
export class BotFehler extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

export interface PersonMitStumm extends Person { muted_until: string | null }
export interface KanalInfo { id: string; name: string; min_read_role: Rolle; min_write_role: Rolle }
export interface BotNachricht {
  channel_id: string;
  bot_slug: string;
  kind: 'bot' | 'poll';
  body: string | null;
  /** immer mit `by` (Kennung der Person, die den Befehl gegeben hat) – daran erkennt das Tempolimit die Urheberin */
  payload: Record<string, unknown> & { by: string };
}

export interface BotDb {
  bots(): Promise<BotZeile[]>;
  person(id: string): Promise<PersonMitStumm | null>;
  alleLeute(): Promise<PersonMitStumm[]>;
  kanal(id: string): Promise<KanalInfo | null>;
  /** Bot-Nachrichten, die diese Person seit `seit` ausgelöst hat */
  botNachrichtenSeit(userId: string, seit: Date): Promise<number>;
  nachrichtEinfuegen(m: BotNachricht): Promise<void>;
  stummSetzen(zielId: string, bis: Date | null, vonId: string): Promise<void>;
  einstellung(key: 'sticker_pause_s' | 'sticker_upload_members'): Promise<unknown>;
  /** Termin in WerMachtWas anlegen (Mitmach-Liste); liefert die Kennungen für die Karte im Chat */
  eintragliste(t: { titel: string; datumIso: string }): Promise<{ list_id: string; url: string }>;
  termin(t: { titel: string; datumIso: string; aufgaben: { what: string; capacity: number | null }[] }): Promise<{ list_id: string; items: string[]; url: string }>;
  einstellungSetzen(key: 'sticker_pause_s' | 'sticker_upload_members', value: number | boolean, vonId: string): Promise<void>;
}

export interface Ergebnis {
  /** Nur für die aufrufende Person (z. B. /hilfe); die Klasse sieht davon nichts */
  antwort?: string;
  /** true = es wurde eine Bot-Nachricht in den Kanal gelegt */
  gepostet: boolean;
}
export interface Optionen {
  jetzt?: () => Date;
  /** gleichverteilte Ganzzahl von 0 bis n-1 */
  zufall?: (n: number) => number;
}

export const MAX_TEXT = 1000;
export const TEMPO_MAX = 10;        // Bot-Nachrichten je Person …
export const TEMPO_SEKUNDEN = 60;   // … in dieser Zeit

/** Gleichverteilte Zufallszahl 0 … n-1 ohne Modulo-Verzerrung (Kryptografie-Zufall des Browsers/Deno/Node). */
export function sicherZufall(n: number): number {
  const grenze = Math.floor(0x1_0000_0000 / n) * n;
  const puffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(puffer);
    if (puffer[0] < grenze) return puffer[0] % n;
  }
}

const kannLesen = (rolle: Rolle, k: KanalInfo) => RANG[rolle] >= RANG[k.min_read_role];
const kannSchreiben = (rolle: Rolle, k: KanalInfo) => RANG[rolle] >= RANG[k.min_write_role];

/** Einen Slash-Befehl für `userId` im Kanal `kanalId` ausführen. Wirft BotFehler/BefehlFehler mit lesbarer Meldung. */
export async function ausfuehren(
  db: BotDb,
  eingabe: { userId: string; kanalId: string; text: string },
  opt: Optionen = {},
): Promise<Ergebnis> {
  const jetzt = opt.jetzt ?? (() => new Date());
  const zufall = opt.zufall ?? sicherZufall;

  if (eingabe.text.length > MAX_TEXT) throw new BotFehler(`Der Befehl ist zu lang (höchstens ${MAX_TEXT} Zeichen).`);
  const gelesen = befehlLesen(eingabe.text);
  if (!gelesen) throw new BotFehler('Das ist kein Befehl. Befehle beginnen mit /, zum Beispiel /hilfe.');

  const [ich, kanal, bots] = await Promise.all([db.person(eingabe.userId), db.kanal(eingabe.kanalId), db.bots()]);
  if (!ich) throw new BotFehler('Nicht angemeldet.', 401);
  if (!kanal || !kannLesen(ich.role, kanal)) throw new BotFehler('Diesen Kanal gibt es nicht.', 404);

  const bot = botFinden(gelesen.befehl, bots);
  if (!bot) throw new BotFehler(`Den Befehl /${gelesen.befehl} gibt es nicht. /hilfe zeigt alle Befehle.`, 404);
  if (RANG[ich.role] < RANG[bot.min_role]) throw new BotFehler(`/${bot.command} dürfen nur ${bot.min_role === 'admin' ? 'Admins' : 'Moderation und Admins'} nutzen.`, 403);
  if (bot.function_name) throw new BotFehler('Dieser Befehl läuft über eine eigene Funktion, die hier noch nicht angebunden ist.', 501);

  // /hilfe antwortet nur der Person selbst und schreibt nichts in den Kanal – das darf auch, wer hier nicht schreiben darf.
  if (bot.slug === 'hilfe') {
    const zeilen = bots
      .filter((b) => b.enabled && RANG[ich.role] >= RANG[b.min_role])
      .map((b) => `${b.usage ?? `/${b.command}`} – ${b.description}`);
    return { antwort: zeilen.join('\n'), gepostet: false };
  }

  // Alles andere legt eine Nachricht in den Kanal: dafür gelten dieselben Regeln wie beim Schreiben.
  const stummBis = ich.muted_until ? new Date(ich.muted_until) : null;
  if (stummBis && stummBis > jetzt()) throw new BotFehler(`Du bist stummgeschaltet bis ${bisText(stummBis, jetzt())}.`, 403);
  if (!kannSchreiben(ich.role, kanal)) throw new BotFehler('In diesem Kanal darfst du nichts schreiben.', 403);
  const seit = new Date(jetzt().getTime() - TEMPO_SEKUNDEN * 1000);
  if ((await db.botNachrichtenSeit(ich.id, seit)) >= TEMPO_MAX) throw new BotFehler('Zu schnell – bitte kurz warten.', 429);

  const posten = async (m: { kind: BotNachricht['kind']; body: string; payload?: Record<string, unknown> }): Promise<Ergebnis> => {
    await db.nachrichtEinfuegen({ channel_id: kanal.id, bot_slug: bot.slug, kind: m.kind, body: m.body, payload: { ...m.payload, by: ich.id } });
    return { gepostet: true };
  };

  switch (bot.slug) {
    case 'wuerfel': {
      const seiten = wuerfelParsen(gelesen.rest);
      const wurf = zufall(seiten) + 1;
      return posten({ kind: 'bot', body: `${ich.display_name} würfelt eine ${wurf} (1–${seiten}).`, payload: { seiten, wurf } });
    }

    case 'umfrage': {
      const u = umfrageParsen(gelesen.rest);
      return posten({ kind: 'poll', body: u.question, payload: { question: u.question, options: u.options, anonymous: u.anonymous } });
    }

    case 'event': {
      const e = eventParsen(gelesen.rest);
      if (!e.options.length) { // ohne Aufgaben: normale Liste in WerMachtWas, im Chat „Was bringst du mit?“
        const l = await db.eintragliste({ titel: e.title, datumIso: datumIso(e.datum, jetzt()) });
        return posten({ kind: 'poll', body: e.title, payload: { question: e.title, options: [], max: [], datum: e.datum, event: true, liste: true, wmw: { list_id: l.list_id, url: l.url }, anonymous: false } });
      }
      const t = await db.termin({ titel: e.title, datumIso: datumIso(e.datum, jetzt()), aufgaben: e.options.map((what, i) => ({ what, capacity: e.max[i] })) });
      return posten({ kind: 'poll', body: e.title, payload: { question: e.title, options: e.options, max: e.max, datum: e.datum, event: true, wmw: { list_id: t.list_id, items: t.items, url: t.url }, anonymous: false } });
    }

    case 'mute': {
      const { person, dauerMs } = muteParsen(gelesen.rest, await db.alleLeute());
      if (person.id === ich.id) throw new BotFehler('Du kannst dich nicht selbst stummschalten.', 403);
      if (RANG[person.role] >= RANG[ich.role]) throw new BotFehler(`${person.display_name} lässt sich nicht stummschalten.`, 403);
      if (dauerMs === null) {
        const noch = person.muted_until && new Date(person.muted_until) > jetzt();
        if (!noch) return { antwort: `${person.display_name} ist nicht stummgeschaltet.`, gepostet: false };
        await db.stummSetzen(person.id, null, ich.id);
        return posten({ kind: 'bot', body: `${person.display_name} darf wieder schreiben (aufgehoben von ${ich.display_name}).`, payload: { ziel: person.id } });
      }
      const bis = new Date(jetzt().getTime() + dauerMs);
      await db.stummSetzen(person.id, bis, ich.id);
      return posten({ kind: 'bot', body: `${person.display_name} ist bis ${bisText(bis, jetzt())} stummgeschaltet (von ${ich.display_name}).`, payload: { ziel: person.id, bis: bis.toISOString() } });
    }

    case 'sticker': {
      const a = stickerParsen(gelesen.rest);
      if (a.art === 'status') {
        const pause = Number(await db.einstellung('sticker_pause_s') ?? 0);
        const upload = (await db.einstellung('sticker_upload_members')) !== false;
        return {
          antwort: `Sticker-Pause: ${pause > 0 ? sekundenText(pause) : 'aus'}. Mitglieder dürfen Sticker hinzufügen: ${upload ? 'ja' : 'nein'}.\n${'/sticker 30 setzt die Pause, /sticker aus schaltet sie ab, /sticker upload an|aus regelt das Hinzufügen.'}`,
          gepostet: false,
        };
      }
      if (a.art === 'pause') {
        await db.einstellungSetzen('sticker_pause_s', a.sekunden, ich.id);
        return posten({
          kind: 'bot',
          body: a.sekunden > 0 ? `Sticker-Pause: ${sekundenText(a.sekunden)} (eingestellt von ${ich.display_name}).` : `Die Sticker-Pause ist aus (${ich.display_name}).`,
          payload: { pause: a.sekunden },
        });
      }
      await db.einstellungSetzen('sticker_upload_members', a.an, ich.id);
      return posten({
        kind: 'bot',
        body: a.an ? `Alle dürfen jetzt eigene Sticker hinzufügen (${ich.display_name}).` : `Sticker hinzufügen dürfen jetzt nur noch Admins (${ich.display_name}).`,
        payload: { upload: a.an },
      });
    }

    default:
      throw new BefehlFehler('Dieser Befehl ist noch nicht eingerichtet.');
  }
}
