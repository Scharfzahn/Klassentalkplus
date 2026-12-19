// Wer bekommt eine Push-Mitteilung zu einer neuen Nachricht? Reine Funktion (kein Netz, keine Datenbank), damit sie sich testen lässt.
// Vorbild für Erwähnungen und Gruppen ist app/js/chat.js (GRUPPEN, erwaehnungenIn, erwaehntMich) – beide müssen gleich rechnen.
// Texte sind absichtlich neutral: der Nachrichtentext selbst steht nie in der Mitteilung.
// SPDX-License-Identifier: AGPL-3.0-or-later

export type Rolle = 'member' | 'moderator' | 'admin';
export const RANG: Record<Rolle, number> = { member: 1, moderator: 2, admin: 3 };
const rang = (r: string | null | undefined): number => RANG[r as Rolle] ?? 0;

/** Sammel-Erwähnungen wie in chat.js: `nur` = mindestens diese Rolle muss die schreibende Person haben. */
export const GRUPPEN: { wort: string; nur: Rolle | null }[] = [
  { wort: 'alle', nur: 'moderator' },
  { wort: 'moderation', nur: null },
  { wort: 'admins', nur: null },
  { wort: 'shop', nur: 'admin' },
];

export type Person = {
  id: string;
  display_name: string | null;
  role: Rolle;
  muted_until: string | null;
  shop_ping: boolean;
  push_erwaehnungen: boolean;
  push_ankuendigungen: boolean;
};
export type Kanal = { id: string; name: string; is_announcement: boolean; min_read_role: Rolle };
export type Nachricht = { id: string; channel_id: string; author_id: string | null; kind: string; body: string | null; reply_to: string | null; deleted_at: string | null };
export type Abo = { user_id: string; endpoint: string; p256dh: string; auth: string };

export type Grund = 'erwaehnung' | 'shop' | 'ankuendigung' | 'kanal';
export type Ziel = {
  user_id: string;
  grund: Grund;
  /** Inhalt der Mitteilung (wird als JSON an den Service Worker geschickt). */
  nachricht: { titel: string; text: string; url: string; tag: string };
  abos: Abo[];
};

export type Eingabe = {
  nachricht: Nachricht;
  kanal: Kanal;
  /** Alle Profile (für Namen und Rollen); wer nicht darin steht, wird nie benachrichtigt. */
  personen: Person[];
  abos: Abo[];
  /** Personen, die für diesen Kanal „alle Nachrichten“ eingeschaltet haben (Tabelle push_kanaele). */
  kanalAbos: Iterable<string>;
  jetzt?: number;
};

const regexEsc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @Name im Text (Namen mit Leerzeichen gehen auch, längste zuerst); Gruppenwörter nur, wenn niemand so heißt. Wie erwaehnungenIn in chat.js. */
export function erwaehnungenIn(text: string | null, personen: Pick<Person, 'id' | 'display_name'>[]): { person: string | null; gruppe: string | null }[] {
  if (!text || !text.includes('@')) return [];
  const leute = personen.filter((p) => p.display_name);
  const namen = [...leute.map((p) => p.display_name as string), ...GRUPPEN.map((g) => g.wort)].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(^|[\\s(])@(${namen.map(regexEsc).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  return [...text.matchAll(re)].map((m) => {
    const name = m[2].toLowerCase();
    const person = leute.find((p) => (p.display_name as string).toLowerCase() === name);
    const gruppe = person ? null : GRUPPEN.find((g) => g.wort === name)?.wort ?? null;
    return { person: person?.id ?? null, gruppe };
  });
}

/** Gehört die Person (mit dieser Rolle) zur Gruppe? alle = jede Person, moderation = Moderation + Admins, admins = Admins, shop = wer @shop eingeschaltet hat. */
const inGruppe = (wort: string, p: Person): boolean =>
  wort === 'shop' ? p.shop_ping === true
    : wort === 'alle' ? true
      : wort === 'moderation' ? rang(p.role) >= RANG.moderator
        : wort === 'admins' ? p.role === 'admin'
          : false;

const gruppeNutzbar = (wort: string, autor: Person | null): boolean => {
  const nur = GRUPPEN.find((g) => g.wort === wort)?.nur;
  return rang(autor?.role) >= (nur ? RANG[nur] : 0);
};

/** Adresse, die ein Tipp auf die Mitteilung öffnet (relativ zum Service Worker, wie die Hash-Route der App). */
export const kanalUrl = (kanal: Kanal): string => `./#/k/${encodeURIComponent(kanal.name)}`;

/**
 * Empfänger einer neuen Nachricht. Eine Person bekommt höchstens eine Mitteilung; gewinnt der stärkste Grund:
 * Erwähnung > Shop-News > Ankündigung > Kanal-Abo.
 * Ausgeschlossen: der Autor, Stummgeschaltete (muted_until in der Zukunft), wer den Kanal nicht lesen darf, wer kein Gerät angemeldet hat.
 */
export function pushZiele(e: Eingabe): Ziel[] {
  const { nachricht: n, kanal, personen } = e;
  if (n.deleted_at || n.channel_id !== kanal.id) return [];
  const jetzt = e.jetzt ?? Date.now();
  const autor = personen.find((p) => p.id === n.author_id) ?? null;
  const autorName = autor?.display_name?.trim() || 'Jemand';
  const kanalAbos = new Set(e.kanalAbos);

  const abosJe = new Map<string, Abo[]>();
  for (const a of e.abos) abosJe.set(a.user_id, [...(abosJe.get(a.user_id) ?? []), a]);

  // Erwähnungen gibt es nur in Textnachrichten (wie erwaehntMich in chat.js).
  const erw = n.kind === 'text' ? erwaehnungenIn(n.body, personen) : [];
  const namentlich = new Set(erw.map((x) => x.person).filter((x): x is string => !!x));
  const gruppen = new Set(erw.map((x) => x.gruppe).filter((x): x is string => !!x && gruppeNutzbar(x, autor)));

  const tag = `kanal-${kanal.id}`;
  const url = kanalUrl(kanal);
  const kanalName = `#${kanal.name}`;
  const ziele: Ziel[] = [];

  for (const p of personen) {
    if (p.id === n.author_id) continue;
    const meineAbos = abosJe.get(p.id);
    if (!meineAbos?.length) continue;
    if (p.muted_until && Date.parse(p.muted_until) > jetzt) continue;
    if (rang(p.role) < rang(kanal.min_read_role)) continue;

    let grund: Grund | null = null;
    let msg: { titel: string; text: string } | null = null;
    const gemeint = namentlich.has(p.id) || [...gruppen].some((g) => g !== 'shop' && inGruppe(g, p));
    if (gemeint && p.push_erwaehnungen) {
      grund = 'erwaehnung';
      msg = { titel: `Erwähnung in ${kanalName}`, text: `${autorName} hat dich erwähnt` };
    } else if (gruppen.has('shop') && inGruppe('shop', p)) {
      grund = 'shop';
      msg = { titel: 'Shop-News', text: kanalName };
    } else if (kanal.is_announcement && !n.reply_to && p.push_ankuendigungen) {
      grund = 'ankuendigung';
      msg = { titel: 'Neue Ankündigung', text: kanalName };
    } else if (kanalAbos.has(p.id)) {
      grund = 'kanal';
      msg = { titel: kanalName, text: 'Neue Nachricht' };
    }
    if (grund && msg) ziele.push({ user_id: p.id, grund, nachricht: { ...msg, url, tag }, abos: meineAbos });
  }
  return ziele;
}
