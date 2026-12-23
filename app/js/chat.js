// Datenschicht des Chats: laden, senden, bearbeiten, löschen, Echtzeit.
// Die Oberfläche (ui-chat.js) hört nur auf beobachten() und ruft diese Funktionen auf.
// Zugriff regelt die Datenbank (RLS) – hier wird nichts "erlaubt", nur Rückfragen vermieden.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { botAufrufen, eventAufrufen, sb, vorschauAufrufen } from './auth.js';

export const SEITE = 50;
export const MAX_LAENGE = 4000;
const NACHRICHT = 'id, channel_id, author_id, bot_slug, kind, body, reply_to, created_at, edited_at, deleted_at, deleted_by, attachment_path, attachment_name, attachment_mime, attachment_size, duration_ms, waveform, sticker_id, payload, tally';
// Kanäle mit allen Spalten: je nach eingespielten Migrationen fehlen kind (0020, Sprachkanäle) oder kategorie_id (0023).
const KANAL = '*';
const PERSON_ALT = 'id, display_name, role, status_manual, share_read_receipts, muted_until';
const PERSON_MITTE = `${PERSON_ALT}, avatar_path, share_activity`; // Migration 0006: Profilbild und Spiel-Freigabe
const PERSON_NEU = `${PERSON_MITTE}, bio`; // Migration 0012: Bio
const PERSON_SCHILD = `${PERSON_NEU}, namensschild`; // Migration 0026: Namensschild
const PERSON_TAG = `${PERSON_SCHILD}, tag, tag_symbol, tag_farbe`; // Migration 0027: Tag neben dem Namen
const PERSON_BILD = `${PERSON_TAG}, namensschild_bild`; // Migration 0028: eigenes Namensschild
const PERSON_SHOP = `${PERSON_BILD}, namensschild_artikel`; // Migration 0030: Schild aus dem Shop
const PERSON_TAGFREI = `${PERSON_SHOP}, tag_frei`; // Migration 0038: Tags kosten Aura (einmal freischalten)
const PERSON_DEKO = `${PERSON_TAGFREI}, avatar_deko_artikel`; // Migration 0039: Avatar-Deko
const PERSON_PROFIL = `${PERSON_DEKO}, profil_rahmen_artikel, profil_effekt_artikel`; // Migration 0048: Profilrahmen und Profildeko
// Neueste zuerst: fehlt eine Spalte (Migration noch nicht eingespielt, Fehler 42703), läuft die App mit der nächstälteren Auswahl weiter.
const PERSON_STUFEN = [PERSON_PROFIL, PERSON_DEKO, PERSON_TAGFREI, PERSON_SHOP, PERSON_BILD, PERSON_TAG, PERSON_SCHILD, PERSON_NEU, PERSON_MITTE, PERSON_ALT];
let PERSON = PERSON_PROFIL;
export const BIO_MAX = 600;
export const RANG = { member: 1, moderator: 2, admin: 3 };
export const BOT_NAME = 'Klasse8TBot';

export const state = {
  meId: null,
  leute: new Map(),        // id → Person
  kanaele: [],             // sortiert (sichtbar für die gewählte Ansicht)
  kanaeleAlle: [],         // alles, was die Datenbank liefert
  kategorien: [],          // Kategorien der Kanalliste (Tabelle kategorien, Migration 0023), sortiert
  kategorienDa: false,     // gibt es die Tabelle schon?
  ungelesen: new Map(),    // Kanal-ID → Anzahl
  erwaehnungen: new Map(), // Kanal-ID → Anzahl ungelesener Nachrichten, die mich erwähnen (roter Kreis in der Kanalliste)
  verlauf: new Map(),      // Kanal-ID → { liste: [], mehrAlt: bool, geladen: bool }
  index: new Map(),        // Nachrichten-ID → Nachricht (alle Kanäle, für Antwort-Zitate)
  verbunden: true,
  sticker: [],             // Sticker-Katalog (Tabelle stickers)
  bots: [],                // Befehle (Tabelle bots) für die Vorschlagsliste
  einstellungen: { sticker_pause_s: 0, sticker_upload_members: false }, // Tabelle app_settings (Migration 0008); ohne sie gelten diese vorsichtigen Standardwerte
  badges: [],              // Katalog der Abzeichen (Tabelle badges, Migration 0012)
  traeger: new Map(),       // Person-ID → Liste von Badge-Schlüsseln (Tabelle profile_badges)
  aura: new Map(),          // Personen-ID → Aura-Summe (Funktion aura_totals, Migration 0016)
  auraGegeben: new Set(),   // Nachrichten-IDs, für die ich mich schon bedankt habe
  auraDanke: new Map(),     // Dankes-Nachricht-ID → { giver, receiver } (nur Geschenke, an denen ich beteiligt bin)
  pins: new Map(),          // Kanal-ID → [{ message_id, pinned_at }] angepinnte Nachrichten (Tabelle pins, Migration 0015)
  reaktionen: new Map(),    // Nachrichten-ID → [{ user_id, emoji }] (Tabelle message_reactions, Migration 0001)
  meine: { da: false, shop_ping: false, einfuehrung: 1 }, // nur meine Werte aus Migration 0035 (@shop, gesehene Einführung); ohne Migration: aus
};

const lauscher = new Set();
export function beobachten(fn) { lauscher.add(fn); return () => lauscher.delete(fn); }
function melden(art, daten) {
  for (const fn of lauscher) {
    try { fn(art, daten); } catch (e) { console.error('Oberfläche:', e); }
  }
}

// aktiver Kanal (damit neue Nachrichten dort nicht als "ungelesen" zählen)
let aktiv = null;
export function setzeAktiv(kanalId) { aktiv = kanalId; }

const sortiere = (a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : (a.id < b.id ? -1 : 1));
const fehlerText = (e, fallback) => (e && /Zu schnell|Sticker-Pause|row-level security|permission denied/i.test(e.message)
  ? (/Sticker-Pause/i.test(e.message) ? e.message : /Zu schnell/i.test(e.message) ? 'Zu schnell – bitte kurz warten.' : 'Das darfst du hier nicht.') : fallback);

// ---------------------------------------------------------------- Personen und Rechte
export const ich = () => state.leute.get(state.meId) ?? null;
export const person = (id) => state.leute.get(id) ?? null;
export const kanalNachName = (name) => state.kanaele.find((k) => k.name === name) ?? null;
export const kanalNachId = (id) => state.kanaele.find((k) => k.id === id) ?? null;

// ---- „Ansehen als“: Admins/Moderation sehen die App wie eine niedrigere Rolle (nur Anzeige, die Datenbank prüft weiter mit der echten Rolle)
export const ansichtAls = { rolle: null };
/** Die Rolle, mit der die App gerade gezeichnet wird: die echte, oder die niedrigere gewählte Ansicht. */
export function eigeneRolle() {
  const echt = ich()?.role;
  const a = ansichtAls.rolle;
  return a && (RANG[a] ?? 0) < (RANG[echt] ?? 0) ? a : echt;
}
/** Ansicht wechseln: 'member', 'moderator' oder null (= echte Rolle). Nur für Rollen, die tiefer liegen. */
export function setzeAnsichtAls(rolle) {
  const echt = ich()?.role;
  ansichtAls.rolle = rolle && (RANG[rolle] ?? 0) < (RANG[echt] ?? 0) ? rolle : null;
  filtereKanaele();
  melden('ansicht');
  melden('kanaele');
  melden('shop');
}
/** Kanäle, die die gewählte Ansicht lesen darf (die Datenbank liefert Admins alle). */
function filtereKanaele() {
  const r = RANG[eigeneRolle()] ?? 0;
  state.kanaele = ansichtAls.rolle ? state.kanaeleAlle.filter((k) => r >= (RANG[k.min_read_role] ?? 0)) : state.kanaeleAlle;
}

export function stummBis() {
  const t = ich()?.muted_until;
  return t && new Date(t) > new Date() ? new Date(t) : null;
}
export function darfSchreiben(kanal) {
  const m = ich();
  return !!m && !!kanal && RANG[eigeneRolle()] >= RANG[kanal.min_write_role] && !stummBis();
}
/** Antworten unter Ankündigungen (Faden): alle, die den Kanal lesen, solange sie nicht stummgeschaltet sind. */
export function darfFadenAntworten(kanal) {
  const m = ich();
  return !!m && !!kanal?.is_announcement && RANG[eigeneRolle()] >= RANG[kanal.min_read_role] && !stummBis();
}
export function darfLoeschen(msg) {
  const m = ich();
  if (!m || msg.deleted_at) return false;
  if (msg.author_id === m.id) return true;
  const rolle = eigeneRolle();
  if (RANG[rolle] < RANG.moderator) return false;
  if (rolle === 'admin' || !msg.author_id) return true;
  const a = person(msg.author_id);
  return !!a && RANG[a.role] < RANG[rolle];
}
/** Gehört diese Person zum Leserkreis des Kanals? (für Lesebestätigungen und Zähler) */
export const kannLesen = (p, kanal) => !!p && !!kanal && RANG[p.role] >= RANG[kanal.min_read_role];
export const darfBearbeiten = (msg) => msg.author_id === state.meId && !msg.deleted_at && msg.kind === 'text';

// ---------------------------------------------------------------- Verwaltung (Rechte prüft die Datenbank)
export const ROLLEN = ['member', 'moderator', 'admin'];
export const istModeration = () => RANG[eigeneRolle()] >= RANG.moderator;
export const istAdmin = () => eigeneRolle() === 'admin';
/** Echte Rolle (unabhängig von „Ansehen als“): nur dafür darf der Auge-Knopf erscheinen. */
export const echtModeration = () => RANG[ich()?.role] >= RANG.moderator;
export const echtAdmin = () => ich()?.role === 'admin';
/** Darf ich diese Person stummschalten? (Moderation: nur niedrigere Rollen; nie mich selbst.) */
export function darfStummschalten(p) {
  const m = ich();
  return !!m && !!p && p.id !== m.id && RANG[eigeneRolle()] >= RANG.moderator && RANG[p.role] < RANG[eigeneRolle()];
}
export const darfRolleAendern = (p) => istAdmin() && !!p && p.id !== state.meId;

/** Kanalname so umformen, wie ihn die Datenbank erlaubt (Groß- und Kleinschreibung bleibt, A–Z 0–9 ÄÖÜäöüß _ -, höchstens 30). */
export function kanalNameBereinigen(text) {
  return String(text ?? '').trim().replace(/\s+/g, '-').replace(/[^A-Za-z0-9äöüÄÖÜß_-]/g, '').slice(0, 30);
}

function kanalFelder(f) {
  const name = kanalNameBereinigen(f.name);
  if (!name) throw new Error('Bitte gib einen Namen an (Buchstaben, Ziffern, - und _).');
  const topic = (f.topic ?? '').trim();
  if (topic.length > 200) throw new Error('Das Thema darf höchstens 200 Zeichen haben.');
  if (RANG[f.min_write_role] < RANG[f.min_read_role]) throw new Error('Schreiben darf nicht für mehr Leute offen sein als Lesen.');
  const felder = { name, topic: topic || null, is_announcement: !!f.is_announcement && !f.sprache, min_read_role: f.min_read_role, min_write_role: f.min_write_role };
  if (state.kategorienDa && 'kategorie_id' in f) felder.kategorie_id = f.kategorie_id || null;
  return felder;
}
const kanalFehler = (e, fallback) => (e?.code === '23505' ? 'Diesen Kanalnamen gibt es schon.'
  : e?.code === '23514' ? 'Die Angaben sind nicht erlaubt.' : fehlerText(e, fallback));

export async function kanalAnlegen(felder) {
  const f = kanalFelder(felder);
  const position = Math.max(0, ...state.kanaele.map((k) => k.position)) + 1;
  // Bewusst ohne .select(): "insert … returning" prüft die Leseregel schon mitten im Einfügen, wo die neue Zeile
  // für die Regel noch unsichtbar ist – das scheiterte sonst auch bei Admins mit "Das darfst du hier nicht".
  const { error } = await sb.from('channels').insert({ ...f, position, ...(felder.sprache ? { kind: 'voice' } : {}) });
  if (error) throw new Error(kanalFehler(error, 'Kanal anlegen hat nicht geklappt.'));
  await ladeKanaele();
  return state.kanaele.find((k) => k.name === f.name) ?? null;
}

export async function kanalAendern(id, felder) {
  const f = kanalFelder(felder);
  const { error } = await sb.from('channels').update(f).eq('id', id);
  if (error) throw new Error(kanalFehler(error, 'Speichern hat nicht geklappt.'));
  await ladeKanaele();
}

export async function kanalLoeschen(id) {
  const { error } = await sb.from('channels').delete().eq('id', id);
  if (error) throw new Error(kanalFehler(error, 'Löschen hat nicht geklappt.'));
  state.verlauf.delete(id);
  await ladeKanaele();
}

/** Gruppe eines Kanals in der Liste: seine Kategorie, ohne Kategorie getrennt nach Text und Sprache. */
export const kanalGruppe = (k) => (k.kategorie_id && kategorieNachId(k.kategorie_id) ? k.kategorie_id : k.kind === 'voice' ? '-sprache' : '-text');

/** Kanal innerhalb seiner Gruppe um eine Stelle nach oben (-1) oder unten (+1). Nummeriert dabei sauber durch. */
export async function kanalVerschieben(id, richtung) {
  const liste = [...state.kanaele];
  const k = liste.find((x) => x.id === id);
  if (!k) return;
  const gruppe = liste.filter((x) => kanalGruppe(x) === kanalGruppe(k));
  const nachbar = gruppe[gruppe.indexOf(k) + richtung];
  if (!nachbar) return;
  const i = liste.indexOf(k);
  const j = liste.indexOf(nachbar);
  [liste[i], liste[j]] = [liste[j], liste[i]];
  const aenderungen = liste.map((k, n) => ({ k, position: n + 1 })).filter(({ k, position }) => k.position !== position);
  const antworten = await Promise.all(aenderungen.map(({ k, position }) => sb.from('channels').update({ position }).eq('id', k.id)));
  if (antworten.some((a) => a.error)) throw new Error('Verschieben hat nicht geklappt.');
  await ladeKanaele();
}

// ---------------------------------------------------------------- Kategorien (Migration 0023, nur Admins verwalten)
export const kategorieNachId = (id) => state.kategorien.find((k) => k.id === id) ?? null;
export const KATEGORIE_MAX = 30;
function kategorieName(text) {
  const name = String(text ?? '').trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Bitte gib einen Namen für die Kategorie an.');
  if (name.length > KATEGORIE_MAX) throw new Error(`Der Name darf höchstens ${KATEGORIE_MAX} Zeichen haben.`);
  return name;
}
const kategorieFehler = (e, fallback) => (e?.code === '23505' ? 'Diese Kategorie gibt es schon.'
  : e?.code === '42P01' || e?.code === 'PGRST205' ? 'Kategorien sind noch nicht freigeschaltet (Migration 0023 fehlt).' : fehlerText(e, fallback));

export async function ladeKategorien() {
  const { data, error } = await sb.from('kategorien').select('id, name, position').order('position').order('name');
  state.kategorienDa = !error;
  state.kategorien = error ? [] : (data ?? []);
  melden('kanaele');
}
export async function kategorieAnlegen(text) {
  const name = kategorieName(text);
  const position = Math.max(0, ...state.kategorien.map((k) => k.position)) + 1;
  const { error } = await sb.from('kategorien').insert({ name, position, created_by: state.meId });
  if (error) throw new Error(kategorieFehler(error, 'Kategorie anlegen hat nicht geklappt.'));
  await ladeKategorien();
  return state.kategorien.find((k) => k.name === name) ?? null;
}
export async function kategorieUmbenennen(id, text) {
  const name = kategorieName(text);
  const { error } = await sb.from('kategorien').update({ name }).eq('id', id);
  if (error) throw new Error(kategorieFehler(error, 'Umbenennen hat nicht geklappt.'));
  await ladeKategorien();
}
/** Löscht die Kategorie; ihre Kanäle bleiben erhalten und stehen danach ohne Kategorie da. */
export async function kategorieLoeschen(id) {
  const { error } = await sb.from('kategorien').delete().eq('id', id);
  if (error) throw new Error(kategorieFehler(error, 'Löschen hat nicht geklappt.'));
  await Promise.all([ladeKategorien(), ladeKanaele()]);
}
export async function kategorieVerschieben(id, richtung) {
  const liste = [...state.kategorien];
  const i = liste.findIndex((k) => k.id === id);
  const j = i + richtung;
  if (i < 0 || j < 0 || j >= liste.length) return;
  [liste[i], liste[j]] = [liste[j], liste[i]];
  const aenderungen = liste.map((k, n) => ({ k, position: n + 1 })).filter(({ k, position }) => k.position !== position);
  const antworten = await Promise.all(aenderungen.map(({ k, position }) => sb.from('kategorien').update({ position }).eq('id', k.id)));
  if (antworten.some((a) => a.error)) throw new Error('Verschieben hat nicht geklappt.');
  await ladeKategorien();
}

export async function rolleSetzen(id, rolle) {
  const { error } = await sb.rpc('set_role', { target: id, new_role: rolle });
  if (error) throw new Error(/Nur Admins|eigene Rolle/i.test(error.message) ? error.message : 'Rolle ändern hat nicht geklappt.');
  const p = person(id);
  if (p) { state.leute.set(id, { ...p, role: rolle }); melden('leute'); }
}

/** bis = Date oder null (aufheben). */
export async function stummSchalten(id, bis) {
  const { error } = await sb.rpc('set_mute', { target: id, until: bis ? bis.toISOString() : null });
  if (error) throw new Error(/Moderation|lässt sich nicht|Dauer/i.test(error.message) ? error.message : 'Stummschalten hat nicht geklappt.');
  const p = person(id);
  if (p) { state.leute.set(id, { ...p, muted_until: bis ? bis.toISOString() : null }); melden('leute'); }
}

// ---------------------------------------------------------------- Laden
export async function start(meId) {
  state.meId = meId;
  await Promise.all([ladePersonen(), ladeKanaele(), ladeKategorien(), ladeUngelesen(), ladeSticker(), ladeEinstellungen(), ladeBots(), ladeBadges(), ladePins(), ladeAura(), ladeShop(), ladeMeine()]);
  ladeErwaehnungen();
  belohnungenAbholen().catch(() => {});
  echtzeitStarten();
}

// ---- @shop und Einführung (Migration 0035). Nur meine eigenen Werte; fehlt die Migration, gibt es weder Einführung noch @shop.
/** Version der Einführung. Erhöhen, wenn alle sie noch einmal sehen sollen. */
export const EINFUEHRUNG_VERSION = 1;
async function ladeMeine() {
  const { data, error } = await sb.from('profiles').select('shop_ping, einfuehrung').eq('id', state.meId);
  const z = data?.[0];
  state.meine = error || !z ? { da: false, shop_ping: false, einfuehrung: EINFUEHRUNG_VERSION }
    : { da: true, shop_ping: z.shop_ping === true, einfuehrung: z.einfuehrung ?? 0 };
}
/** shop_ping und/oder einfuehrung bei mir speichern. */
export async function meineSetzen(felder) {
  const { error } = await sb.from('profiles').update(felder).eq('id', state.meId);
  if (error) throw new Error(error.code === '42703' || error.code === 'PGRST204' ? 'Das geht erst mit Migration 0035.' : 'Speichern hat nicht geklappt.');
  Object.assign(state.meine, felder);
  melden('leute'); // Erwähnungen neu bewerten
}

async function ladePersonen() {
  let { data, error } = await sb.from('profiles').select(PERSON);
  while (error?.code === '42703' && PERSON !== PERSON_ALT) {
    PERSON = PERSON_STUFEN[PERSON_STUFEN.indexOf(PERSON) + 1];
    ({ data, error } = await sb.from('profiles').select(PERSON));
  }
  if (error) throw new Error('Personen konnten nicht geladen werden.');
  state.leute = new Map(data.map((p) => [p.id, p]));
}

/** Abzeichen laden; fehlt Migration 0012 noch, gibt es einfach keine. */
export async function ladeBadges() {
  const [k, t] = await Promise.all([
    sb.from('badges').select('key, name, description, icon, color, position').order('position'),
    sb.from('profile_badges').select('profile_id, badge_key'),
  ]);
  if (k.error || t.error) { state.badges = []; state.traeger = new Map(); return; }
  state.badges = k.data;
  const m = new Map();
  for (const z of t.data) m.set(z.profile_id, [...(m.get(z.profile_id) ?? []), z.badge_key]);
  state.traeger = m;
  melden('badges');
}

// ---------------------------------------------------------------- Link-Vorschau
const vorschauen = new Map(); // Adresse → { fertig: bool, daten: { titel, beschreibung, seite } | null, versprechen }
/** Vorschau zu einer Adresse (nur 1× je Adresse abgefragt, auch beim Neuzeichnen). Liefert { fertig, daten } sofort und `warten` zum Abwarten. */
export function linkVorschau(url) {
  let z = vorschauen.get(url);
  if (!z) {
    if (vorschauen.size > 300) vorschauen.clear();
    z = { fertig: false, daten: null };
    z.warten = vorschauAufrufen(url).then((r) => { z.daten = r.vorschau ?? null; }, () => { z.daten = null; }).then(() => { z.fertig = true; });
    vorschauen.set(url, z);
  }
  return z;
}

// ---------------------------------------------------------------- Aura („Danke“ für Hilfe)
/** Aura-Summen laden; fehlt Migration 0016 noch, gibt es keine. */
export async function ladeAura() {
  const [t, g] = await Promise.all([
    sb.rpc('aura_totals'),
    sb.from('aura_gifts').select('message_id, thanks_id, giver_id, receiver_id'), // die Datenbank liefert nur meine (gegeben oder bekommen)
  ]);
  state.aura = t.error ? new Map() : new Map(t.data.map((z) => [z.profile_id, Number(z.n)]));
  const rows = g.error ? [] : g.data;
  state.auraGegeben = new Set(rows.filter((z) => z.giver_id === state.meId).map((z) => z.message_id));
  // Hinweis „+1 Aura“: bei automatischer Erkennung unter der Dankes-Nachricht, beim Knopf „Danke sagen“ unter der gelobten Nachricht
  state.auraDanke = new Map(rows.map((z) => [z.thanks_id ?? z.message_id, { giver: z.giver_id, receiver: z.receiver_id }]));
  melden('aura');
}
export const auraVon = (id) => state.aura.get(id) ?? 0;
export const AURA_MAX = 100000;
/** Admins: Aura einer Person direkt einstellen (Migration 0024). */
export async function auraSetzen(personId, wert) {
  const n = Number(wert);
  if (!Number.isInteger(n) || n < 0 || n > AURA_MAX) throw new Error(`Bitte eine ganze Zahl von 0 bis ${AURA_MAX} eingeben.`);
  const { error } = await sb.rpc('aura_setzen', { ziel: personId, wert: n });
  if (error) {
    throw new Error(error.code === 'PGRST202' || error.code === '42883' ? 'Aura einstellen ist noch nicht freigeschaltet (Migration 0024 fehlt).'
      : /Nur Admins/i.test(error.message ?? '') ? error.message : 'Aura einstellen hat nicht geklappt.');
  }
  state.aura.set(personId, n);
  melden('aura');
  ladeBadges().catch(() => {});
}

// ---- Aura-Belohnungen (Migration 0033): täglicher Bonus, Umfragen, Wer macht was, Geschenke von Admins.
// Die Oberfläche zeigt sie als Hinweis (Ereignis 'belohnung' mit { n, text }).
function belohnung(n, text) { if (n > 0) melden('belohnung', { n, text }); }
async function auraNeu() { const vorher = auraVon(state.meId); await ladeAura(); ladeBadges().catch(() => {}); return auraVon(state.meId) - vorher; }

/** Beim Start: täglichen Bonus abholen und neue Geschenke von Admins melden. Fehlt 0033, passiert nichts. */
export async function belohnungenAbholen() {
  const { data, error } = await sb.rpc('aura_taeglich');
  if (!error && data && (data.menge > 0 || data.serie > 0)) {
    await auraNeu();
    belohnung(data.menge, 'Täglicher Bonus');
    belohnung(data.serie, 'Serien-Bonus: wieder eine Woche am Stück');
  }
  const SCHLUESSEL = `kf_geschenke_${state.meId}`;
  let seit = null;
  try { seit = localStorage.getItem(SCHLUESSEL); } catch { /* egal */ }
  const { data: neu, error: e2 } = await sb.from('aura_belohnungen').select('menge, grund, created_at').eq('profile_id', state.meId).eq('art', 'admin')
    .gt('created_at', seit ?? new Date(Date.now() - 7 * 864e5).toISOString()).order('created_at');
  if (e2) return;
  try { localStorage.setItem(SCHLUESSEL, new Date().toISOString()); } catch { /* egal */ }
  if (neu?.length) { await auraNeu(); for (const g of neu) belohnung(g.menge, `Geschenk: ${g.grund}`); }
}

/** Admins: Aura mit Begründung schenken (zählt zusätzlich, anders als „einstellen“). */
export async function auraSchenken(personId, menge, grund) {
  const n = Number(menge);
  if (!Number.isInteger(n) || n < 1 || n > 1000) throw new Error('Zwischen 1 und 1000 Aura.');
  if (!grund || grund.trim().length < 3) throw new Error('Bitte eine Begründung (mindestens 3 Zeichen).');
  const { data, error } = await sb.rpc('aura_schenken', { ziel: personId, menge: n, grund: grund.trim().slice(0, 120) });
  if (error) throw new Error(error.code === 'PGRST202' ? 'Aura schenken geht erst mit Migration 0033.' : /Admins|Begründung|Aura|Person/.test(error.message ?? '') ? error.message : 'Schenken hat nicht geklappt.');
  if (typeof data === 'number') { state.aura.set(personId, data); melden('aura'); }
  ladeBadges().catch(() => {});
}
/** Trägt diese Nachricht einen Aura-Hinweis (Dankes-Nachricht oder per „Danke sagen“ gelobte Nachricht)? → { giver, receiver } oder null (nur für Beteiligte sichtbar). */
export const auraAn = (msgId) => state.auraDanke.get(msgId) ?? null;
/** Darf ich mich für diese Nachricht bedanken? (nicht eigene, nicht vom Bot, nicht doppelt) */
export const kannAuraGeben = (msg) => !!msg && !!msg.author_id && msg.author_id !== state.meId && !msg.deleted_at && !msg.lokal && !state.auraGegeben.has(msg.id);
/** „Danke“: der Autorin/dem Autor der Nachricht +1 Aura (Regeln prüft die Datenbank). */
export async function auraGeben(msg) {
  const { error } = await sb.rpc('give_aura', { msg: msg.id });
  if (error) throw new Error(/schon bedankt|selbst|Morgen|zweimal|nicht gefunden/.test(error.message) ? error.message : 'Das hat nicht geklappt.');
  state.auraGegeben.add(msg.id);
  state.aura.set(msg.author_id, auraVon(msg.author_id) + 1);
  melden('aura');
}

// ---------------------------------------------------------------- Anpinnen, Suchen, Weiterleiten
/** Angepinnte Nachrichten laden; fehlt Migration 0015 noch, gibt es keine. */
export async function ladePins() {
  const { data, error } = await sb.from('pins').select('message_id, channel_id, pinned_at').order('pinned_at', { ascending: false });
  const m = new Map();
  if (!error) for (const p of data) m.set(p.channel_id, [...(m.get(p.channel_id) ?? []), { message_id: p.message_id, pinned_at: p.pinned_at }]);
  state.pins = m;
  melden('pins');
}
export const pinsVon = (kanalId) => state.pins.get(kanalId) ?? [];
export const istAngepinnt = (msgId) => [...state.pins.values()].some((l) => l.some((p) => p.message_id === msgId));
export const darfAnpinnen = () => RANG[eigeneRolle()] >= RANG.moderator;

/** Moderation/Admin: Nachricht anpinnen (an = true) oder lösen. */
export async function pinSetzen(msgId, an) {
  const { error } = await sb.rpc('set_pin', { msg: msgId, pin: an });
  if (error) throw new Error(/Nur Moderation|Höchstens 10/.test(error.message) ? error.message : 'Anpinnen hat nicht geklappt.');
  await ladePins();
}

/** Die angepinnten Nachrichten eines Kanals (neueste Pins zuerst); nicht geladene werden einzeln geholt. */
export async function ladeAngepinnte(kanalId) {
  const ids = pinsVon(kanalId).map((p) => p.message_id);
  const fehlend = ids.filter((id) => !state.index.has(id));
  if (fehlend.length) {
    const { data } = await sb.from('messages').select(NACHRICHT).in('id', fehlend);
    for (const m of data ?? []) state.index.set(m.id, m);
  }
  return ids.map((id) => state.index.get(id)).filter((m) => m && !m.deleted_at);
}

/** Nachrichten eines Kanals durchsuchen (Text enthält …), neueste zuerst. */
export async function suchen(kanalId, text) {
  const t = text.trim();
  if (t.length < 2) return [];
  const muster = `%${t.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const { data, error } = await sb.from('messages').select(NACHRICHT).eq('channel_id', kanalId).is('deleted_at', null)
    .ilike('body', muster).order('created_at', { ascending: false }).limit(30);
  if (error) throw new Error('Die Suche hat nicht geklappt.');
  return data;
}

/** Textnachricht in einen anderen Kanal weiterleiten (mit Hinweis, von wem sie stammt). */
export async function weiterleiten(msg, kanalId) {
  const von = msg.bot_slug ? 'Klasse8TBot' : (person(msg.author_id)?.display_name ?? 'jemandem');
  return senden(kanalId, `↪ Weitergeleitet von ${von}\n${msg.body}`);
}

/** Abzeichen einer Person (nur bekannte), in der Reihenfolge des Katalogs. */
export function badgesVon(id) {
  const keys = new Set(state.traeger.get(id) ?? []);
  return state.badges.filter((b) => keys.has(b.key));
}

/** Admin: Abzeichen vergeben (an = true) oder entziehen. */
export async function badgeSetzen(personId, key, an) {
  const { error } = await sb.rpc(an ? 'give_badge' : 'take_badge', { target: personId, badge: key });
  if (error) throw new Error(/Nur Admins/i.test(error.message) ? error.message : 'Badge ändern hat nicht geklappt.');
  const alt = state.traeger.get(personId) ?? [];
  state.traeger.set(personId, an ? [...new Set([...alt, key])] : alt.filter((x) => x !== key));
  melden('badges');
}

/** Rolle → Namensfarbe: Admin rot, Moderation grün, alle anderen eine feste bunte Farbe (siehe util.farbeFuer). */
export function rollenKlasse(id) {
  const r = person(id)?.role;
  return r === 'admin' ? 'name--admin' : r === 'moderator' ? 'name--mod' : '';
}

/** Eigene Bio ändern (leer = löschen). */
export async function bioSetzen(text) {
  const t = String(text ?? '').trim();
  if (t.length > BIO_MAX) throw new Error(`Die Bio darf höchstens ${BIO_MAX} Zeichen lang sein.`);
  const wert = t || null;
  const { error } = await sb.from('profiles').update({ bio: wert }).eq('id', state.meId);
  if (error) throw new Error(error.code === '42703' || error.code === '42501' ? 'Die Bio ist noch nicht freigeschaltet (Migration 0012 fehlt).' : 'Speichern hat nicht geklappt.');
  const m = ich();
  if (m) { state.leute.set(m.id, { ...m, bio: wert }); melden('leute'); }
}

export async function ladeKanaele() {
  const { data, error } = await sb.from('channels').select(KANAL).order('position').order('name');
  if (error) throw new Error('Kanäle konnten nicht geladen werden.');
  state.kanaeleAlle = data;
  filtereKanaele();
  melden('kanaele');
}

async function ladeUngelesen() {
  const { data } = await sb.rpc('unread_counts');
  state.ungelesen = new Map((data ?? []).map((z) => [z.channel_id, Number(z.unread)]));
  melden('ungelesen');
  if (state.leute.size) ladeErwaehnungen(); // beim Start erst nach den Personen (siehe start)
}

/**
 * Erwähnungen unter den ungelesenen Nachrichten zählen (nur Anzeige): je Kanal mit Ungelesenem die Nachrichten
 * nach meinem Lesezeiger holen, die ein „@“ enthalten, und mit erwaehntMich prüfen. Keine neue Tabelle nötig.
 */
export async function ladeErwaehnungen() {
  const kanaele = [...state.ungelesen].filter(([, n]) => n > 0).map(([id]) => id);
  const neu = new Map();
  if (kanaele.length && state.meId) {
    const { data: zeiger } = await sb.from('channel_reads').select('channel_id, last_read_at').eq('user_id', state.meId);
    const seit = new Map((zeiger ?? []).map((z) => [z.channel_id, z.last_read_at]));
    await Promise.all(kanaele.map(async (id) => {
      let q = sb.from('messages').select('id, channel_id, author_id, kind, body, deleted_at').eq('channel_id', id)
        .is('deleted_at', null).ilike('body', '%@%').order('created_at', { ascending: false }).limit(100);
      if (seit.get(id)) q = q.gt('created_at', seit.get(id));
      const { data } = await q;
      const n = (data ?? []).filter(erwaehntMich).length;
      if (n) neu.set(id, Math.min(n, state.ungelesen.get(id) ?? n));
    }));
  }
  state.erwaehnungen = neu;
  melden('ungelesen');
}

function verlaufVon(kanalId) {
  let v = state.verlauf.get(kanalId);
  if (!v) { v = { liste: [], mehrAlt: true, geladen: false }; state.verlauf.set(kanalId, v); }
  return v;
}
export const verlauf = verlaufVon;

function einsortieren(msg) {
  const v = verlaufVon(msg.channel_id);
  const i = v.liste.findIndex((m) => m.id === msg.id);
  if (i >= 0) v.liste[i] = { ...v.liste[i], ...msg };
  else { v.liste.push(msg); v.liste.sort(sortiere); }
  state.index.set(msg.id, v.liste.find((m) => m.id === msg.id));
  if (i < 0 && !msg.lokal && !state.reaktionen.has(msg.id)) state.reaktionen.set(msg.id, []); // damit Live-Reaktionen ankommen
  if (msg.kind === 'sticker' && msg.sticker_id && !stickerNachId(msg.sticker_id)) stickerNachladen(msg.sticker_id);
  if (i < 0 && tippende.get(msg.channel_id)?.delete(msg.author_id)) melden('tippen', { kanalId: msg.channel_id }); // Nachricht da → „schreibt“ weg
  return i < 0;
}

/** Erste Seite eines Kanals (die neuesten Nachrichten). */
export async function ladeNachrichten(kanalId) {
  const v = verlaufVon(kanalId);
  if (v.geladen) return v;
  const { data, error } = await sb.from('messages').select(NACHRICHT)
    .eq('channel_id', kanalId).order('created_at', { ascending: false }).limit(SEITE);
  if (error) throw new Error('Nachrichten konnten nicht geladen werden.');
  data.forEach(einsortieren);
  ladeStimmen(data).catch(() => {});
  ladeReaktionen(data).catch(() => {});
  v.geladen = true;
  v.mehrAlt = data.length === SEITE;
  await ladeZitate(data);
  return v;
}

/** Ältere Nachrichten nachladen. Gibt zurück, wie viele neu dazukamen. */
export async function ladeAeltere(kanalId) {
  const v = verlaufVon(kanalId);
  if (!v.mehrAlt || !v.liste.length) return 0;
  const { data, error } = await sb.from('messages').select(NACHRICHT)
    .eq('channel_id', kanalId).lt('created_at', v.liste[0].created_at)
    .order('created_at', { ascending: false }).limit(SEITE);
  if (error) throw new Error('Ältere Nachrichten konnten nicht geladen werden.');
  data.forEach(einsortieren);
  ladeReaktionen(data).catch(() => {});
  v.mehrAlt = data.length === SEITE;
  await ladeZitate(data);
  return data.length;
}

/** Nachrichten, auf die geantwortet wird, aber die nicht geladen sind, einzeln holen. */
async function ladeZitate(msgs) {
  const fehlend = [...new Set(msgs.map((m) => m.reply_to).filter((id) => id && !state.index.has(id)))];
  if (!fehlend.length) return;
  const { data } = await sb.from('messages').select(NACHRICHT).in('id', fehlend);
  for (const m of data ?? []) state.index.set(m.id, m); // nur für Zitate, nicht im Verlauf
}

// ---------------------------------------------------------------- Aktionen
export async function senden(kanalId, text, antwortAuf = null) {
  const body = text.trim();
  if (!body) throw new Error('Leere Nachricht.');
  if (body.length > MAX_LAENGE) throw new Error(`Höchstens ${MAX_LAENGE} Zeichen.`);
  const { data, error } = await sb.from('messages')
    .insert({ channel_id: kanalId, kind: 'text', body, reply_to: antwortAuf })
    .select(NACHRICHT).single();
  if (error) throw new Error(fehlerText(error, 'Senden hat nicht geklappt.'));
  einsortieren(data);
  melden('nachricht', { msg: data, neu: true, eigen: true });
  return data;
}

/** Sprachnachricht einfügen, nachdem die Datei im Storage liegt (siehe sprache.js). */
export async function sendeSprache(kanalId, { pfad, mime, groesse, dauerMs, wellenform }, antwortAuf = null) {
  const { data, error } = await sb.from('messages')
    .insert({
      channel_id: kanalId, kind: 'voice', attachment_path: pfad, attachment_mime: mime, attachment_size: groesse,
      duration_ms: dauerMs, waveform: wellenform, reply_to: antwortAuf,
    })
    .select(NACHRICHT).single();
  if (error) throw Object.assign(new Error(fehlerText(error, 'Senden hat nicht geklappt.')), { ursache: error });
  einsortieren(data);
  melden('nachricht', { msg: data, neu: true, eigen: true });
  return data;
}

/** Bild, Video oder Datei einfügen, nachdem sie im Storage liegt (siehe dateien.js). Videos und Dateien sind Art „file“. */
export async function sendeAnhang(kanalId, { art, pfad, mime, name, groesse, text }, antwortAuf = null) {
  const { data, error } = await sb.from('messages')
    .insert({
      channel_id: kanalId, kind: art === 'bild' ? 'image' : 'file', body: text?.trim() ? text.trim() : null,
      attachment_path: pfad, attachment_name: name, attachment_mime: mime, attachment_size: groesse, reply_to: antwortAuf,
    })
    .select(NACHRICHT).single();
  if (error) throw Object.assign(new Error(fehlerText(error, 'Senden hat nicht geklappt.')), { ursache: error });
  einsortieren(data);
  melden('nachricht', { msg: data, neu: true, eigen: true });
  return data;
}

// ---------------------------------------------------------------- Einstellungen (Admins ändern sie mit /sticker)
export async function ladeEinstellungen() {
  try {
    const { data, error } = await sb.from('app_settings').select('key, value');
    if (error) throw error;
    const e = { sticker_pause_s: 0, sticker_upload_members: false };
    for (const z of data) if (z.key in e) e[z.key] = z.value;
    state.einstellungen = e;
    melden('einstellungen');
  } catch (err) {
    console.error('Einstellungen laden:', err.message ?? err); // Migration 0008 fehlt noch → Standardwerte
  }
}

// ---------------------------------------------------------------- Bots: Befehle und Umfragen
/** Sieht der Text wie ein Befehl aus („/würfel 20“)? Ob es ihn gibt, entscheidet der Server. */
export const istBefehl = (text) => /^\s*\/[a-zäöüß0-9_-]{1,30}(\s|$)/i.test(text);
/** Befehl ausführen lassen; liefert die private Antwort (oder null). Die Bot-Nachricht kommt per Echtzeit. */
export async function befehl(kanalId, text) {
  const r = await botAufrufen(kanalId, text.trim());
  return r.antwort ?? null;
}

// ---- /clear (Alias /leeren, Migration 0046): Moderation und Admins löschen im Kanal die letzten N Nachrichten oder, ohne Zahl, alle.
/** Ist der Text ein /clear? → { anzahl } (null = alle) oder { fehler }; sonst null. Läuft in der App, nicht über die Edge Function. */
export function clearBefehl(text) {
  const m = /^\s*\/(clear|leeren)(?:\s+([^\n]*?))?\s*$/i.exec(text ?? '');
  if (!m) return null;
  const arg = (m[2] ?? '').trim().toLowerCase();
  if (!arg || arg === 'alle' || arg === 'all') return { anzahl: null };
  if (!/^\d{1,5}$/.test(arg) || Number(arg) < 1) return { fehler: 'Hinter /clear steht entweder nichts (alle Nachrichten) oder eine Zahl, zum Beispiel /clear 20.' };
  return { anzahl: Number(arg) };
}

/** Kanal leeren (nur Anzeige wird hier angepasst, die Datenbank prüft die Rechte). Gibt { geloescht, uebersprungen } zurück. */
export async function kanalLeeren(kanalId, anzahl = null) {
  const { data, error } = await sb.rpc('kanal_leeren', { kanal: kanalId, anzahl });
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883') throw new Error('/clear ist noch nicht freigeschaltet (Migration 0046 fehlt).');
    throw new Error(fehlerText(error, 'Das Löschen hat nicht geklappt.'));
  }
  const jetzt = new Date().toISOString();
  for (const id of data?.ids ?? []) {
    const m = state.index.get(id);
    if (!m) continue;
    Object.assign(m, { body: null, deleted_at: jetzt, deleted_by: state.meId, attachment_path: null, attachment_name: null, attachment_mime: null, attachment_size: null, duration_ms: null, waveform: null, sticker_id: null, payload: null, tally: {} });
  }
  for (const [id, liste] of state.pins) state.pins.set(id, liste.filter((p) => !(data?.ids ?? []).includes(p.message_id)));
  melden('pins');
  melden('nachricht', { nachgeholt: kanalId });
  // Die Datenbank gibt die Dateipfade zurück, löschen kann nur die Storage-API: sonst bleiben Waisen im Speicher.
  if (data?.dateien?.length) {
    const { error: e } = await sb.storage.from('chat-files').remove(data.dateien);
    if (e) console.error('Dateien entfernen:', e.message);
  }
  return { geloescht: data?.geloescht ?? 0, uebersprungen: data?.uebersprungen ?? 0 };
}

export async function ladeBots() {
  try {
    const { data, error } = await sb.from('bots').select('slug, command, aliases, description, usage, min_role, enabled').order('command');
    if (error) throw error;
    state.bots = data;
  } catch (e) { console.error('Befehle laden:', e.message ?? e); }
}
const ROLLEN_TEXT = { member: 'Mitglied', moderator: 'Moderation', admin: 'Admin' };
const DAUERN = [
  { wert: '10m', titel: '10 Minuten' }, { wert: '1h', titel: '1 Stunde' }, { wert: '1d', titel: '1 Tag' },
  { wert: '7d', titel: '7 Tage' }, { wert: 'aus', titel: 'Stummschaltung aufheben' },
];
const EVENT_TITEL = ['Klassenfrühstück', 'Ausflug', 'Klassenfahrt', 'Spieleabend', 'Grillen', 'Weihnachtsfeier', 'Elternabend', 'Wandertag'];
const EVENT_AUFGABEN = ['Kuchen (3)', 'Getränke (2)', 'Brötchen (2)', 'Obst', 'Salate (2)', 'Grillgut', 'Teller & Becher (1)', 'Musik (1)', 'Deko (2)', 'Aufräumen (3)'];
const WOCHENTAG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
/** Datum-Vorschläge ab heute: Morgen, Übermorgen, die nächsten Wochenendtage, in einer Woche. */
function eventDaten() {
  const tag = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
  const text = (d) => `${d.getDate()}.${d.getMonth() + 1}.`;
  const naechster = (wt) => { for (let n = 1; n <= 7; n++) if (tag(n).getDay() === wt) return n; return 7; };
  return [['Morgen', 1], ['Übermorgen', 2], ['Freitag', naechster(5)], ['Samstag', naechster(6)], ['In einer Woche', 7]]
    .filter(([, n], i, a) => a.findIndex(([, m]) => m === n) === i)
    .map(([titel, n]) => ({ titel: titel === 'Freitag' || titel === 'Samstag' ? `${titel} (${WOCHENTAG[tag(n).getDay()]})` : titel, wert: text(tag(n)) }));
}
const STICKER_ARGS = [
  { wert: 'status', titel: 'Einstellungen anzeigen' }, { wert: 'an', titel: 'Pause von 60 Sekunden' }, { wert: 'aus', titel: 'Keine Pause' },
  { wert: '30', titel: 'Pause von 30 Sekunden' }, { wert: 'upload an', titel: 'Mitglieder dürfen Sticker hochladen' }, { wert: 'upload aus', titel: 'Nur Admins laden Sticker hoch' },
];
/**
 * Vorschläge für das, was gerade im Feld steht: erst die Befehle („/“, „/wü“ …), nach dem Leerzeichen die Möglichkeiten
 * für den Befehl (/mute: Personen, danach die Dauer; /sticker: Einstellungen). Eintrag: { titel, text, einfuegen, sende }.
 * `einfuegen` ist der neue Feldinhalt; `sende` heißt: steht schon genau so da → Enter sendet statt zu übernehmen.
 */
export function botVorschlaege(text) {
  const m = /^\s*\/([a-zäöüß0-9_-]*)(\s[^\n]*)?$/i.exec(text);
  if (!m) return [];
  const rang = RANG[eigeneRolle()] ?? 0;
  const erlaubt = state.bots.filter((b) => b.enabled && rang >= RANG[b.min_role]);
  const wort = m[1].toLowerCase();
  if (m[2] === undefined) {
    return erlaubt
      .filter((b) => [b.command, ...(b.aliases ?? [])].some((c) => c.startsWith(wort)))
      .map((b) => {
        // Getippt wird z. B. „/po“: dann den passenden Namen (/poll) zeigen und einsetzen, nicht den deutschen
        const name = !wort || b.command.startsWith(wort) ? b.command : (b.aliases ?? []).find((c) => c.startsWith(wort)) ?? b.command;
        return {
          titel: `/${name}`, text: b.usage && b.usage !== `/${b.command}` ? b.usage.replace(/^\/\S+\s*/, '') || b.description : b.description,
          einfuegen: `/${name} `, sende: name === wort,
        };
      });
  }
  const bot = erlaubt.find((b) => b.command === wort || (b.aliases ?? []).includes(wort));
  if (!bot) return [];
  const rest = m[2].replace(/^\s+/, '');
  const vorn = `/${m[1]} `;
  const passend = (liste, tipp) => liste.filter((d) => d.wert.startsWith(tipp) || d.titel.toLowerCase().startsWith(tipp))
    .map((d) => ({ titel: d.titel, text: d.wert, einfuegen: `${vorn}${d.vorspann ?? ''}${d.wert}`, sende: d.wert === tipp }));
  if (bot.slug === 'sticker') return passend(STICKER_ARGS, rest.toLowerCase());
  if (bot.slug === 'clear') {
    return passend([
      { wert: 'alle', titel: 'Alle Nachrichten im Kanal' }, { wert: '10', titel: 'Die letzten 10' },
      { wert: '20', titel: 'Die letzten 20' }, { wert: '50', titel: 'Die letzten 50' }, { wert: '100', titel: 'Die letzten 100' },
    ], rest.toLowerCase());
  }
  if (bot.slug === 'event') {
    // Felder durch „|“ getrennt: Titel | Datum (optional) | Aufgabe (Anzahl) | Aufgabe …  → Vorschläge fürs Feld, in dem ich gerade tippe
    // (ohne Aufgaben entsteht eine Eintragliste: alle schreiben auf, was sie mitbringen)
    const teile = rest.split('|');
    const idx = teile.length - 1;
    const klein = teile[idx].trim().toLowerCase();
    const bisher = `${vorn}${teile.slice(0, idx).map((t) => t.trim()).join(' | ')}${idx ? ' | ' : ''}`;
    if (idx === 0) {
      return EVENT_TITEL.filter((t) => t.toLowerCase().startsWith(klein))
        .map((t) => ({ titel: t, text: 'Titel', einfuegen: `${bisher}${t} | `, sende: false }));
    }
    if (klein.includes('(')) return [];
    const eintraege = [];
    if (idx === 1) {
      for (const d of eventDaten()) {
        if (!klein || d.wert.startsWith(klein) || d.titel.toLowerCase().startsWith(klein)) eintraege.push({ titel: d.titel, text: d.wert, einfuegen: `${bisher}${d.wert} | `, sende: false });
      }
    }
    const benutzt = new Set(teile.slice(1, idx).map((t) => t.replace(/\(\d+\)\s*$/, '').trim().toLowerCase()));
    for (const a of EVENT_AUFGABEN) {
      const name = a.replace(/\s*\(\d+\)$/, '');
      if (benutzt.has(name.toLowerCase()) || !name.toLowerCase().startsWith(klein)) continue;
      eintraege.push({ titel: a, text: 'Aufgabe (Zahl = wie viele)', einfuegen: `${bisher}${a}`, sende: klein === a.toLowerCase() });
    }
    return eintraege.slice(0, 8);
  }
  if (bot.slug === 'mute') {
    const klein = rest.replace(/^@/, '').toLowerCase();
    // Rang wie auf dem Server: nur Personen unterhalb von mir, nicht ich selbst
    const leute = [...state.leute.values()].filter((p) => p.id !== state.meId && (RANG[p.role] ?? 0) < rang);
    const fertig = leute.filter((p) => klein.startsWith(`${p.display_name.toLowerCase()} `)).sort((x, y) => y.display_name.length - x.display_name.length)[0];
    if (fertig) {
      const tipp = klein.slice(fertig.display_name.length).trim();
      return passend(DAUERN.map((d) => ({ ...d, vorspann: `${fertig.display_name} ` })), tipp);
    }
    return leute.filter((p) => p.display_name.toLowerCase().startsWith(klein)).sort((x, y) => x.display_name.localeCompare(y.display_name, 'de')).slice(0, 8)
      .map((p) => ({ titel: p.display_name, text: ROLLEN_TEXT[p.role] ?? '', einfuegen: `${vorn}${p.display_name} `, sende: false }));
  }
  return [];
}

// ---------------------------------------------------------------- @-Erwähnungen
const regexEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Sammel-Erwähnungen: @alle (nur Moderation und Admins dürfen damit alle meinen), @Moderation (Moderation und Admins), @Admins
export const GRUPPEN = [
  { wort: 'alle', titel: 'alle', text: 'Alle in der Klasse (nur Moderation und Admins)', nur: 'moderator' },
  { wort: 'moderation', titel: 'Moderation', text: 'Moderation und Admins', nur: null },
  { wort: 'admins', titel: 'Admins', text: 'Alle Admins', nur: null },
  { wort: 'shop', titel: 'shop', text: 'Alle mit Shop-News (nur Admins)', nur: 'admin' }, // Migration 0035: wer @shop eingeschaltet hat
];
/** Gehöre ich (mit dieser Rolle) zur Gruppe? alle = jede Person, moderation = Moderation + Admins, admins = Admins, shop = wer @shop eingeschaltet hat. */
const inGruppe = (wort, rolle) => (wort === 'shop' ? state.meine.shop_ping === true : wort === 'alle' ? !!rolle : wort === 'moderation' ? (RANG[rolle] ?? 0) >= RANG.moderator : wort === 'admins' ? rolle === 'admin' : false);

/** @Name im Text (Namen mit Leerzeichen gehen auch): [{ start, ende, person, gruppe }]. Nur bekannte Namen, längste zuerst; Gruppenwörter, wenn niemand so heißt. */
export function erwaehnungenIn(text) {
  if (!text || !text.includes('@')) return [];
  const leute = [...state.leute.values()].filter((p) => p.display_name);
  const namen = [...leute.map((p) => p.display_name), ...GRUPPEN.map((g) => g.wort)].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(^|[\\s(])@(${namen.map(regexEsc).join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  return [...text.matchAll(re)].map((m) => {
    const start = m.index + m[1].length;
    const name = m[2].toLowerCase();
    const person = leute.find((p) => p.display_name.toLowerCase() === name);
    const gruppe = person ? null : GRUPPEN.find((g) => g.wort === name)?.wort ?? null;
    return { start, ende: start + 1 + m[2].length, person, gruppe };
  });
}
/** Erwähnt die Nachricht mich (und stammt nicht von mir)? Gruppen zählen nur, wenn ich dazugehöre und die schreibende Person die Gruppe nutzen darf (@alle: Moderation, @shop: Admins). */
export const erwaehntMich = (msg) => {
  if (!msg || msg.kind !== 'text' || msg.author_id === state.meId || msg.deleted_at) return false;
  const rolle = eigeneRolle();
  const autor = RANG[person(msg.author_id)?.role] ?? 0;
  return erwaehnungenIn(msg.body).some((e) => e.person?.id === state.meId
    || (e.gruppe && inGruppe(e.gruppe, rolle) && autor >= (RANG[GRUPPEN.find((g) => g.wort === e.gruppe)?.nur] ?? 0)));
};
/** Gehört die Gruppe (aus einer Erwähnung) zu mir – und darf die schreibende Person sie nutzen? Für die Hervorhebung im Text. */
export const gruppeMeintMich = (wort, autorId) => inGruppe(wort, eigeneRolle())
  && (RANG[person(autorId)?.role] ?? 0) >= (RANG[GRUPPEN.find((g) => g.wort === wort)?.nur] ?? 0);
/**
 * Vorschläge beim Tippen von „@“ (vor der Schreibmarke): Personen, deren Name so anfängt. Eintrag wie bei botVorschlaege,
 * zusätzlich `cursor` = wohin die Schreibmarke nach dem Einfügen kommt.
 */
export function erwaehnungVorschlaege(text, caret = text.length) {
  const vor = text.slice(0, caret);
  const at = vor.lastIndexOf('@');
  if (at < 0 || (at > 0 && !/[\s(]/.test(vor[at - 1]))) return [];
  const teil = vor.slice(at + 1);
  if (teil.length > 30 || /[\n@]/.test(teil)) return [];
  const klein = teil.toLowerCase();
  const meinRang = RANG[eigeneRolle()] ?? 0;
  const gruppen = GRUPPEN.filter((g) => g.wort.startsWith(klein) && meinRang >= (g.nur ? RANG[g.nur] : 0))
    .map((g) => ({ titel: g.titel, text: g.text, sende: false, einfuegen: `${vor.slice(0, at)}@${g.titel} ${text.slice(caret)}`, cursor: at + g.titel.length + 2 }));
  const leute = [...state.leute.values()]
    .filter((p) => p.id !== state.meId && p.display_name && p.display_name.toLowerCase().startsWith(klein))
    .sort((a, b) => a.display_name.localeCompare(b.display_name, 'de'))
    .map((p) => ({
      titel: p.display_name, text: ROLLEN_TEXT[p.role] ?? '', sende: false,
      einfuegen: `${vor.slice(0, at)}@${p.display_name} ${text.slice(caret)}`, cursor: at + p.display_name.length + 2,
    }));
  return [...gruppen, ...leute].slice(0, 6);
}

/**
 * Kanal-Verweise im Text („#hausaufgaben“, wie bei Discord): Fundstellen mit dem Kanal. Nur Kanäle, die ich sehen darf –
 * sonst bleibt es einfacher Text (so verrät ein Verweis nichts über Kanäle, die jemand nicht sehen darf).
 */
export function kanalVerweiseIn(text) {
  if (!text || !text.includes('#')) return [];
  const kanaele = state.kanaele.filter((k) => k.name);
  if (!kanaele.length) return [];
  const namen = [...new Set(kanaele.map((k) => k.name))].sort((a, b) => b.length - a.length);
  const re = new RegExp(`(^|[\\s(])#(${namen.map(regexEsc).join('|')})(?![\\p{L}\\p{N}_-])`, 'giu');
  return [...text.matchAll(re)].map((m) => {
    const start = m.index + m[1].length;
    return { start, ende: start + 1 + m[2].length, kanal: kanaele.find((k) => k.name.toLowerCase() === m[2].toLowerCase()) };
  });
}
/** Vorschläge beim Tippen von „#“ (vor der Schreibmarke): Kanäle, die ich sehen darf; Anfang des Namens zuerst, dann „enthält“. Gleiche Form wie erwaehnungVorschlaege. */
export function kanalVorschlaege(text, caret = text.length) {
  const vor = text.slice(0, caret);
  const raute = vor.lastIndexOf('#');
  if (raute < 0 || (raute > 0 && !/[\s(]/.test(vor[raute - 1]))) return [];
  const teil = vor.slice(raute + 1);
  if (teil.length > 40 || /^\s|[\n#]/.test(teil)) return []; // „# Titel“ ist eine Markdown-Überschrift, kein Kanal
  const klein = teil.toLowerCase();
  const passt = (k) => k.name && (klein === '' || k.name.toLowerCase().includes(klein));
  const gut = state.kanaele.filter(passt);
  const liste = [...gut.filter((k) => k.name.toLowerCase().startsWith(klein)), ...gut.filter((k) => !k.name.toLowerCase().startsWith(klein))];
  return liste.slice(0, 8).map((k) => ({
    titel: `#${k.name}`, text: k.kind === 'voice' ? 'Sprachkanal' : (k.topic ?? (k.is_announcement ? 'Ankündigungen' : '')), sende: false,
    einfuegen: `${vor.slice(0, raute)}#${k.name} ${text.slice(caret)}`, cursor: raute + k.name.length + 2,
  }));
}

/** Antwort von Klasse8TBot, die nur ich sehe (wie bei Discord): lebt nur im Browser, nichts wird gespeichert. */
export function lokalerBot(kanalId, text) {
  const msg = {
    id: `lokal-${crypto.randomUUID()}`, channel_id: kanalId, author_id: null, bot_slug: 'klasse8tbot', kind: 'bot', body: text, reply_to: null,
    created_at: new Date().toISOString(), edited_at: null, deleted_at: null, deleted_by: null, payload: null, tally: {}, lokal: true,
  };
  einsortieren(msg);
  melden('nachricht', { msg, neu: true, eigen: true });
}
export function lokalEntfernen(msg) {
  const v = verlaufVon(msg.channel_id);
  v.liste = v.liste.filter((m) => m.id !== msg.id);
  state.index.delete(msg.id);
  melden('nachricht', { nachgeholt: msg.channel_id });
}

const stimmen = new Map(); // Umfrage-Nachricht-ID → meine gewählte Antwort
export const meineStimme = (id) => stimmen.get(id) ?? null;
// Termine (/event): Die Liste lebt in WerMachtWas; die Funktion „event“ liefert den Stand (Namen, ✓ = verifiziert).
// Nachricht-ID → { geloescht, items: { Aufgaben-ID: [{ name, verified, ich }] } }  bzw. bei Eintraglisten { geloescht, liste: true, eintraege: [{ id, what, name, verified, ich }] }
const termine = new Map();
export const terminStand = (id) => termine.get(id) ?? null;
let terminTimer = 0;
async function terminAbfragen(ids) {
  if (!ids.length) return;
  try {
    const r = await eventAufrufen({ aktion: 'stand', ids: ids.slice(0, 20) });
    for (const [id, st] of Object.entries(r.stand ?? {})) termine.set(id, st);
    melden('stimmen');
  } catch (e) { console.error('Termine laden:', e.message ?? e); }
}
const offeneTermine = () => [...state.index.values()].filter((m) => m.kind === 'poll' && m.payload?.event && !m.deleted_at)
  .sort((a, b) => b.created_at.localeCompare(a.created_at)).map((m) => m.id);
/** Stand der sichtbaren Termine regelmäßig nachladen, damit Eintragungen von der WerMachtWas-Seite erscheinen. */
function terminSchleife() {
  clearInterval(terminTimer);
  terminTimer = setInterval(() => { if (document.visibilityState === 'visible' && state.meId) terminAbfragen(offeneTermine().slice(0, 10)); }, 20000);
}
/** Aufgabe eines Termins übernehmen bzw. nochmal tippen = abgeben (trägt in WerMachtWas ein bzw. aus). */
export async function aufgabeUmschalten(msg, option) {
  const itemId = msg.payload?.wmw?.items?.[option];
  const jetzt = (termine.get(msg.id)?.items?.[itemId] ?? []).some((s) => s.ich);
  const r = await eventAufrufen({ aktion: 'set', id: msg.id, option, join: !jetzt });
  for (const [id, st] of Object.entries(r.stand ?? {})) termine.set(id, st);
  melden('stimmen');
  if (r.aura > 0) { await auraNeu(); belohnung(r.aura, 'Fürs Eintragen bei „Wer macht was“'); }
}
/** Eintragliste (/event ohne Aufgaben): etwas eintragen bzw. den eigenen Eintrag wieder löschen. */
export async function eintragHinzufuegen(msg, text) {
  const r = await eventAufrufen({ aktion: 'add', id: msg.id, text });
  for (const [id, st] of Object.entries(r.stand ?? {})) termine.set(id, st);
  melden('stimmen');
  if (r.aura > 0) { await auraNeu(); belohnung(r.aura, 'Fürs Eintragen bei „Wer macht was“'); }
}
export async function eintragEntfernen(msg, eintragId) {
  const r = await eventAufrufen({ aktion: 'remove', id: msg.id, eintrag: eintragId });
  for (const [id, st] of Object.entries(r.stand ?? {})) termine.set(id, st);
  melden('stimmen');
}
// ---------------------------------------------------------------- Reaktionen (wie bei WhatsApp: eine je Person und Nachricht)
// Tabelle message_reactions gibt es seit Migration 0001 (RLS: lesen wer die Nachricht lesen darf, eigene setzen/entfernen).
export const REAKTIONEN = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

async function ladeReaktionen(msgs) {
  const ids = msgs.filter((m) => m && !m.lokal && !m.deleted_at).map((m) => m.id);
  if (!ids.length) return;
  const neu = new Map(ids.map((id) => [id, []]));
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from('message_reactions').select('message_id, user_id, emoji, created_at').in('message_id', ids.slice(i, i + 100)).order('created_at');
    if (error) return;
    for (const r of data ?? []) neu.get(r.message_id)?.push({ user_id: r.user_id, emoji: r.emoji });
  }
  for (const [id, liste] of neu) state.reaktionen.set(id, liste);
  melden('reaktionen');
}
export const reaktionenVon = (msgId) => state.reaktionen.get(msgId) ?? [];
/** Gruppiert für die Anzeige: [{ emoji, n, ich, leute: [ids] }] in der Reihenfolge des ersten Auftretens. */
export function reaktionGruppen(msgId) {
  const gruppen = new Map();
  for (const r of reaktionenVon(msgId)) {
    const g = gruppen.get(r.emoji) ?? { emoji: r.emoji, n: 0, ich: false, leute: [] };
    g.n++; g.leute.push(r.user_id); if (r.user_id === state.meId) g.ich = true;
    gruppen.set(r.emoji, g);
  }
  return [...gruppen.values()];
}
export const meineReaktion = (msgId) => reaktionenVon(msgId).find((r) => r.user_id === state.meId)?.emoji ?? null;

/** Reagieren: dasselbe Emoji nochmal = zurücknehmen; ein anderes ersetzt meine bisherige Reaktion. */
export async function reagieren(msgId, emoji) {
  const vorher = reaktionenVon(msgId);
  const meine = vorher.filter((r) => r.user_id === state.meId);
  const weg = meine.some((r) => r.emoji === emoji);
  state.reaktionen.set(msgId, [...vorher.filter((r) => r.user_id !== state.meId), ...(weg ? [] : [{ user_id: state.meId, emoji }])]);
  melden('reaktionen', { msgId });
  try {
    for (const r of meine) {
      const { error } = await sb.from('message_reactions').delete().eq('message_id', msgId).eq('user_id', state.meId).eq('emoji', r.emoji);
      if (error) throw error;
    }
    if (!weg) {
      const { error } = await sb.from('message_reactions').insert({ message_id: msgId, emoji });
      if (error) throw error;
    }
  } catch {
    state.reaktionen.set(msgId, vorher);
    melden('reaktionen', { msgId });
    throw new Error('Reagieren hat nicht geklappt.');
  }
}

function reaktionEreignis(p) {
  const r = p.eventType === 'DELETE' ? p.old : p.new;
  if (!r?.message_id || !state.reaktionen.has(r.message_id)) return; // Nachricht nicht geladen: egal
  const liste = state.reaktionen.get(r.message_id);
  const gleich = (x) => x.user_id === r.user_id && x.emoji === r.emoji;
  if (p.eventType === 'DELETE') {
    if (!liste.some(gleich)) return;
    state.reaktionen.set(r.message_id, liste.filter((x) => !gleich(x)));
  } else if (p.eventType === 'INSERT') {
    if (liste.some(gleich)) return;
    state.reaktionen.set(r.message_id, [...liste, { user_id: r.user_id, emoji: r.emoji }]);
  } else return;
  melden('reaktionen', { msgId: r.message_id });
}

async function ladeStimmen(msgs) {
  const poll = msgs.filter((m) => m.kind === 'poll' && !m.deleted_at);
  terminAbfragen(poll.filter((m) => m.payload?.event).map((m) => m.id));
  terminSchleife();
  const ids = poll.filter((m) => !m.payload?.event).map((m) => m.id);
  if (!ids.length) return;
  const { data } = await sb.from('poll_votes').select('message_id, option_index').eq('user_id', state.meId).in('message_id', ids);
  for (const v of data ?? []) stimmen.set(v.message_id, v.option_index);
  melden('stimmen');
}
/** Abstimmen; dieselbe Antwort nochmal = Stimme zurücknehmen. */
export async function abstimmen(msg, option) {
  const neu = meineStimme(msg.id) === option ? null : option;
  const { error } = await sb.rpc('vote', { mid: msg.id, opt: neu });
  if (error) throw new Error('Abstimmen hat nicht geklappt.');
  if (neu === null) stimmen.delete(msg.id); else stimmen.set(msg.id, neu);
  melden('stimmen');
  // Erste Stimme in einer Umfrage: +1 Aura (die Datenbank vergibt sie nur einmal je Umfrage)
  if (neu !== null) auraNeu().then((n) => belohnung(n, 'Fürs Abstimmen')).catch(() => {});
}

// ---------------------------------------------------------------- Sticker
const STICKER = 'id, name, path, uploaded_by, created_at';
export const STICKER_MAX_BYTES = 524288;
export const STICKER_MAX_PRO_PERSON = 40;
/** Sticker aus allen sichtbaren: meine eigenen und die, die in einer Nachricht stecken, die ich lesen darf. */
export const stickerNachId = (id) => state.sticker.find((s) => s.id === id) ?? null;
/** Öffentliche Adresse der Sticker-Datei (Bucket "stickers"). */
export const stickerUrl = (pfad) => sb.storage.from('stickers').getPublicUrl(pfad).data.publicUrl;
/** Meine Sammlung (nur diese erscheint in meiner Auswahl – es gibt keine gemeinsame Sammlung). */
export const meineSticker = () => state.sticker.filter((s) => s.uploaded_by === state.meId);
/** Darf ich Sticker hinzufügen? Admins immer, sonst nur solange die Admins es erlauben. */
export const darfStickerHinzufuegen = () => istAdmin() || !!state.einstellungen.sticker_upload_members;
/** Wie viele eigene Sticker passen noch? (Admins: unbegrenzt) */
export const stickerPlatz = () => (istAdmin() ? Infinity : Math.max(0, STICKER_MAX_PRO_PERSON - meineSticker().length));
export const darfStickerLoeschen = (s) => s.uploaded_by === state.meId;
/** Dateiname ohne Ordner: Kopien behalten ihn, daran erkennt man, ob ich einen Sticker schon habe. */
const dateiName = (pfad) => pfad.split('/').pop();
export const stickerHatKopie = (s) => s.uploaded_by === state.meId || state.sticker.some((x) => x.uploaded_by === state.meId && dateiName(x.path) === dateiName(s.path));

/** Sekunden bis zum nächsten erlaubten Sticker (0 = jetzt). Die Datenbank entscheidet; das hier ist nur die Anzeige. */
export function stickerPauseRest() {
  const pause = state.einstellungen.sticker_pause_s;
  if (!pause) return 0;
  let letzte = 0;
  for (const m of state.index.values()) {
    if (m.author_id === state.meId && m.kind === 'sticker') letzte = Math.max(letzte, new Date(m.created_at).getTime());
  }
  return Math.max(0, Math.ceil((letzte + pause * 1000 - Date.now()) / 1000));
}

// Ein Sticker, den jemand anderes schickt, ist für mich erst lesbar, wenn die Nachricht da ist: dann einmal neu laden.
const nachgeladen = new Set();
let nachladeTimer = null;
function stickerNachladen(id) {
  if (nachgeladen.has(id)) return;
  nachgeladen.add(id);
  clearTimeout(nachladeTimer);
  nachladeTimer = setTimeout(ladeSticker, 60);
}

export async function ladeSticker() {
  try {
    let { data, error } = await sb.from('stickers').select(STICKER).order('created_at').order('id');
    if (error?.code === '42703') ({ data, error } = await sb.from('stickers').select('id, name, path, created_at').order('created_at').order('id'));
    if (error) throw error;
    state.sticker = data.map((s) => ({ uploaded_by: null, ...s }));
    melden('sticker');
  } catch (e) {
    nachgeladen.clear(); // beim nächsten Mal erneut versuchen
    console.error('Sticker laden:', e.message ?? e);
  }
}

/** Sticker senden (nur die Kennung; das Bild kommt aus dem öffentlichen Bucket). */
export async function sendeSticker(kanalId, stickerId, antwortAuf = null) {
  const { data, error } = await sb.from('messages')
    .insert({ channel_id: kanalId, kind: 'sticker', sticker_id: stickerId, reply_to: antwortAuf })
    .select(NACHRICHT).single();
  if (error) throw new Error(fehlerText(error, 'Senden hat nicht geklappt.'));
  einsortieren(data);
  melden('nachricht', { msg: data, neu: true, eigen: true });
  return data;
}

/** Neuen Sticker anlegen: erst die Datei (<meine-id>/<uuid>.<endung>), dann die Zeile – scheitert Letzteres, wird die Datei entfernt. */
export async function stickerHinzufuegen({ name, blob, endung, dateiname = null }) {
  const pfad = `${state.meId}/${dateiname ?? `${crypto.randomUUID()}.${endung}`}`;
  const { error } = await sb.storage.from('stickers').upload(pfad, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
  if (error) throw new Error(/row-level|Unauthorized/i.test(error.message) ? 'Sticker hinzufügen ist gerade nur für Admins erlaubt.' : 'Das Bild konnte nicht hochgeladen werden.');
  const { error: e2 } = await sb.from('stickers').insert({ name, path: pfad, uploaded_by: state.meId });
  if (e2) {
    await sb.storage.from('stickers').remove([pfad]).catch(() => {});
    throw new Error(e2.code === '42501' ? 'Sticker hinzufügen ist gerade nur für Admins erlaubt.'
      : /40 Sticker/.test(e2.message) ? e2.message : 'Der Sticker konnte nicht gespeichert werden.');
  }
}

/** Einen Sticker aus dem Chat als eigene Kopie übernehmen (Datei wird in meinen Ordner kopiert; der Name bleibt). */
export async function stickerKopieren(sticker) {
  if (stickerHatKopie(sticker)) throw new Error('Diesen Sticker hast du schon.');
  if (!darfStickerHinzufuegen()) throw new Error('Sticker hinzufügen ist gerade nur für Admins erlaubt.');
  if (stickerPlatz() < 1) throw new Error(`Du hast schon ${STICKER_MAX_PRO_PERSON} Sticker. Lösche erst einen.`);
  let blob;
  try {
    const r = await fetch(stickerUrl(sticker.path), { cache: 'force-cache' });
    if (!r.ok) throw new Error('http');
    blob = await r.blob();
  } catch {
    throw new Error('Der Sticker konnte nicht geladen werden.');
  }
  const typ = ({ webp: 'image/webp', png: 'image/png', gif: 'image/gif' })[dateiName(sticker.path).split('.').pop().toLowerCase()];
  if (!typ) throw new Error('Dieser Sticker lässt sich nicht übernehmen.');
  await stickerHinzufuegen({ name: sticker.name, blob: blob.type === typ ? blob : blob.slice(0, blob.size, typ), endung: typ.split('/')[1], dateiname: dateiName(sticker.path) });
  await ladeSticker();
}

export async function stickerLoeschen(sticker) {
  const { error } = await sb.from('stickers').delete().eq('id', sticker.id);
  if (error) throw new Error('Löschen hat nicht geklappt.');
  const e = (await sb.storage.from('stickers').remove([sticker.path])).error;
  if (e) console.error('Sticker-Datei entfernen:', e.message);
  for (const m of state.index.values()) if (m.sticker_id === sticker.id) m.sticker_id = null;
  await ladeSticker();
}

export async function bearbeiten(id, text) {
  const body = text.trim();
  if (!body) throw new Error('Leere Nachricht.');
  if (body.length > MAX_LAENGE) throw new Error(`Höchstens ${MAX_LAENGE} Zeichen.`);
  const { data, error } = await sb.from('messages').update({ body }).eq('id', id).select(NACHRICHT).single();
  if (error) throw new Error(fehlerText(error, 'Bearbeiten hat nicht geklappt.'));
  einsortieren(data);
  melden('nachricht', { msg: data, neu: false, eigen: true });
}

export async function loeschen(id) {
  const { data: pfad, error } = await sb.rpc('delete_message', { mid: id });
  if (error) throw new Error(fehlerText(error, 'Löschen hat nicht geklappt.'));
  const m = state.index.get(id);
  if (m) {
    Object.assign(m, { body: null, deleted_at: new Date().toISOString(), deleted_by: state.meId, attachment_path: null, attachment_name: null, attachment_mime: null, attachment_size: null, duration_ms: null, waveform: null, sticker_id: null, payload: null, tally: {} });
    melden('nachricht', { msg: m, neu: false, eigen: true });
  }
  // Die Datenbank gibt den Dateipfad zurück, löschen kann nur die Storage-API: sonst bleiben Waisen im Speicher.
  if (pfad) {
    const { error: e } = await sb.storage.from('chat-files').remove([pfad]);
    if (e) console.error('Datei entfernen:', e.message);
  }
}

/** Darf ich den Platzhalter „Diese Nachricht wurde gelöscht.“ für alle entfernen? Autorin/Autor selbst oder Moderation (Migration 0036). */
export const darfEntfernen = (msg) => !!msg?.deleted_at && !msg.lokal && (msg.author_id === state.meId || istModeration());
/** Gelöschte Nachricht ganz aus dem Kanal nehmen – für alle. */
export async function entfernen(id) {
  const { error } = await sb.rpc('nachricht_entfernen', { mid: id });
  if (error) throw new Error(error.code === 'PGRST202' ? 'Das geht erst mit Migration 0036.' : fehlerText(error, 'Entfernen hat nicht geklappt.'));
  const m = state.index.get(id);
  if (m) lokalEntfernen(m);
}

let markierTimer = null;
let ausstehend = null; // { kanalId, ende } – noch nicht gemeldet
const markierenSenden = () => {
  clearTimeout(markierTimer);
  const a = ausstehend;
  ausstehend = null;
  if (!a) return;
  sb.rpc('mark_read', { cid: a.kanalId, up_to: a.ende }).then(({ error }) => {
    if (error) console.error('mark_read:', error.code);
  });
};
/**
 * Als gelesen melden (gebündelt, damit schnelles Scrollen keine Anfragen-Flut auslöst).
 * `bis` (ISO-Zeit) = nur bis zu dieser Nachricht, z. B. die letzte sichtbare in Ankündigungskanälen.
 * Ohne `bis` gilt die neueste geladene Nachricht.
 */
export function gelesen(kanalId, bis = null) {
  const v = verlaufVon(kanalId);
  let ende = bis ?? v.liste.at(-1)?.created_at ?? null;
  const alt = state.ungelesen.get(kanalId) ?? 0;
  // mit `bis`: nur das darunter Liegende bleibt ungelesen (aber nie mehr als vorher)
  const neu = bis ? Math.min(alt, v.liste.filter((m) => m.created_at > bis && m.author_id !== state.meId && !m.deleted_at).length) : 0;
  if (neu !== alt) { state.ungelesen.set(kanalId, neu); melden('ungelesen'); }
  const erw = state.erwaehnungen.get(kanalId) ?? 0;
  const erwNeu = bis ? Math.min(erw, v.liste.filter((m) => m.created_at > bis && erwaehntMich(m)).length) : 0;
  if (erwNeu !== erw) { if (erwNeu) state.erwaehnungen.set(kanalId, erwNeu); else state.erwaehnungen.delete(kanalId); melden('ungelesen'); }
  if (ausstehend && ausstehend.kanalId !== kanalId) markierenSenden(); // Kanalwechsel: Altes nicht verlieren
  if (!ende) return;
  if (ausstehend && ausstehend.ende > ende) ende = ausstehend.ende;   // Zurückscrollen verkleinert nichts
  ausstehend = { kanalId, ende };
  clearTimeout(markierTimer);
  markierTimer = setTimeout(markierenSenden, 500);
}

/** Eigene Einstellungen im Profil ändern (erlaubt die Datenbank nur für status_manual, share_read_receipts, avatar_path, share_activity). */
export async function einstellungSetzen(felder) {
  const { error } = await sb.from('profiles').update(felder).eq('id', state.meId);
  if (error) throw new Error('Speichern hat nicht geklappt.');
  const m = ich();
  if (m) { state.leute.set(m.id, { ...m, ...felder }); melden('leute'); }
}

/** Namensschild wählen (Migration 0026). Die Datenbank prüft die Aura-Schwelle; null legt das Schild ab. */
export async function namensschildSetzen(schild) {
  const { error } = await sb.from('profiles').update({ namensschild: schild }).eq('id', state.meId);
  if (error) {
    throw new Error(error.code === '42703' || error.code === 'PGRST204' ? 'Namensschilder sind noch nicht freigeschaltet (Migration 0026 fehlt).'
      : /Aura/.test(error.message ?? '') ? error.message : 'Namensschild speichern hat nicht geklappt.');
  }
  const m = ich();
  if (m) { state.leute.set(m.id, { ...m, namensschild: schild }); melden('leute'); }
}

export const SCHILD_BILD_MAX = 3 * 1024 * 1024;
const SCHILD_TYPEN = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'video/webm': 'webm' };
/** Eigenes Namensschild hochladen (Migration 0028/0047, ab 30 Aura): Bild oder WebM-Video unverändert (GIFs bleiben animiert), höchstens 3 MB. */
export async function eigenesSchildHochladen(datei) {
  const endung = SCHILD_TYPEN[datei?.type];
  if (!endung) throw new Error('Bitte ein PNG, JPEG, WebP, GIF oder WebM wählen.');
  if (datei.size > SCHILD_BILD_MAX) throw new Error('Die Datei ist zu groß (höchstens 3 MB).');
  const speicher = sb.storage.from('namensschilder');
  const pfad = `${state.meId}/${crypto.randomUUID()}.${endung}`;
  const { error } = await speicher.upload(pfad, datei, { contentType: datei.type, cacheControl: '31536000', upsert: false });
  if (error) throw new Error(/row-level|403|Unauthorized/i.test(error.message ?? '') ? 'Eigene Namensschilder gibt es ab 30 Aura.' : 'Das Bild konnte nicht hochgeladen werden.');
  const alt = ich()?.namensschild_bild;
  const { error: e2 } = await sb.from('profiles').update({ namensschild: 'eigen', namensschild_bild: pfad }).eq('id', state.meId);
  if (e2) {
    await speicher.remove([pfad]).catch(() => {});
    throw new Error(e2.code === '42703' || e2.code === 'PGRST204' || e2.code === '23514' ? 'Eigene Namensschilder sind noch nicht freigeschaltet (Migration 0028 fehlt).' : /Aura/.test(e2.message ?? '') ? e2.message : 'Namensschild speichern hat nicht geklappt.');
  }
  if (alt) speicher.remove([alt]).catch(() => {});
  const m = ich();
  if (m) { state.leute.set(m.id, { ...m, namensschild: 'eigen', namensschild_bild: pfad }); melden('leute'); }
}

// ---- Shop (Migration 0030): Admins stellen Namensschilder ein, Mitglieder kaufen mit Aura
export const shop = { da: false, artikel: [], gekauft: new Set(), kategorien: new Map(), buendel: [], };
/** Admin-Ansicht im Shop? Admins können auf „wie ein Mitglied“ umschalten (nur Anzeige, nur auf diesem Gerät, bis die Seite neu lädt). */
export const shopAdmin = () => istAdmin(); // folgt „Ansehen als“ (ganze App)
export async function ladeShop() {
  const [a, k, kat, bu, bua] = await Promise.all([
    sb.from('shop_artikel').select('*').order('created_at', { ascending: false }),
    sb.from('shop_kaeufe').select('artikel_id').eq('user_id', state.meId),
    sb.from('shop_kategorien').select('*'), // Migration 0032; fehlt sie, gibt es einfach keine Einstellungen
    sb.from('shop_buendel').select('*'), // Migration 0042; fehlt sie, gibt es keine Bundles
    sb.from('shop_buendel_artikel').select('buendel_id, artikel_id'),
  ]);
  shop.da = !a.error;
  // Reihenfolge von Hand (0032: position), sonst neueste zuerst
  shop.artikel = (a.data ?? []).map((x, i) => ({ ...x, position: x.position ?? 0, _neu: i })).sort((x, y) => x.position - y.position || x._neu - y._neu);
  shop.kategorien = new Map((kat.error ? [] : kat.data ?? []).map((z) => [z.name, z]));
  shop.gekauft = new Set((k.data ?? []).map((x) => x.artikel_id));
  const ids = new Map();
  for (const z of bua.error ? [] : bua.data ?? []) ids.set(z.buendel_id, [...(ids.get(z.buendel_id) ?? []), z.artikel_id]);
  shop.buendel = (bu.error ? [] : bu.data ?? []).map((x, i) => ({ ...x, position: x.position ?? 0, artikel_ids: ids.get(x.id) ?? [], _neu: i }))
    .sort((x, y) => x.position - y.position || String(y.created_at).localeCompare(String(x.created_at)) || x._neu - y._neu);
  melden('shop');
}
export const shopArtikel = (id) => shop.artikel.find((a) => a.id === id) ?? null;

// ---- Bundles (Migration 0042): mehrere Artikel zu einem günstigeren Gesamtpreis
export const shopBuendelSichtbar = (b) => b.aktiv !== false && (!b.sichtbar_bis || new Date(b.sichtbar_bis) > new Date());
/** Bundles, die ich im Shop sehe: Admins alle, alle anderen nur die sichtbaren (mit mindestens einem noch vorhandenen Artikel). */
export const shopBuendelImShop = () => (shopAdmin() ? shop.buendel : shop.buendel.filter((b) => shopBuendelSichtbar(b) && b.artikel_ids.some((id) => shopArtikel(id))));
/** Bekommt man bei Varianten im Bundle ALLE? Ohne Migration 0044 (Spalte fehlt) kauft die Datenbank immer alles; mit ihr ist „Auswahl“ der Standard. */
export const shopBuendelAlle = (b) => b.varianten_alle !== false;
/**
 * Rechnung zu einem Bundle wie in der Datenbank (0042/0044). Gibt es im Bundle mehrere Varianten einer Gruppe und die Auswahl ist an,
 * entsteht je Gruppe ein „slot“ ({ gruppe, artikel, gewaehlt }); der Käufer bekommt nur den gewählten. wahl: Map slotSchlüssel → Artikel-ID
 * (ohne Eintrag: eine schon gekaufte Variante, sonst die erste). Preis und Nachlass bei Teilbesitz gelten für das, was man tatsächlich bekommt.
 */
export function shopBuendelRechnung(b, wahl = new Map()) {
  const alle = b.artikel_ids.map(shopArtikel).filter(Boolean);
  const gruppen = new Map();
  if (!shopBuendelAlle(b)) for (const a of alle) if (a.gruppe) gruppen.set(`${a.art ?? 'schild'}|${a.gruppe}`, [...(gruppen.get(`${a.art ?? 'schild'}|${a.gruppe}`) ?? []), a]);
  const slots = [...gruppen].filter(([, l]) => l.length >= 2).map(([schluessel, artikel]) => {
    const w = artikel.find((a) => a.id === wahl.get(schluessel)) ?? artikel.find((a) => shop.gekauft.has(a.id)) ?? artikel[0];
    return { schluessel, gruppe: artikel[0].gruppe, artikel, gewaehlt: w.id };
  });
  const inSlot = new Set(slots.flatMap((sl) => sl.artikel.map((a) => a.id)));
  const artikel = alle.filter((a) => !inSlot.has(a.id) || slots.some((sl) => sl.gewaehlt === a.id));
  const summe = artikel.reduce((n, a) => n + a.preis, 0);
  const fehlend = artikel.filter((a) => !shop.gekauft.has(a.id));
  const fehlt = fehlend.reduce((n, a) => n + a.preis, 0);
  const zahlen = fehlend.length ? (summe === 0 ? b.preis : Math.round((b.preis * fehlt) / summe)) : 0;
  return { artikel, alle, slots, summe, fehlend, fehlt, zahlen, besitzt: artikel.length - fehlend.length, komplett: artikel.length > 0 && !fehlend.length, spart: Math.max(0, fehlt - zahlen) };
}
const fehlt0042 = (e) => e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST202' || e.code === '42883');
const MELDUNG_0042 = 'Bundles gibt es erst mit Migration 0042.';

/** wahl = Artikel-IDs der gewählten Varianten (nur nötig, wenn das Bundle eine Auswahl verlangt). */
export async function shopBuendelKaufen(id, wahl = []) {
  const { data, error } = await sb.rpc('shop_buendel_kaufen', wahl.length ? { buendel: id, wahl } : { buendel: id });
  if (error) throw new Error(fehlt0042(error) ? MELDUNG_0042 : /Aura|gekauft|gibt es nicht|wähle|Auswahl/.test(error.message ?? '') ? error.message : 'Kaufen hat nicht geklappt.');
  if (typeof data === 'number') { state.aura.set(state.meId, data); melden('aura'); }
  await ladeShop(); // gekaufte Artikel neu laden
}

/** Admin: Bundle anlegen (id leer) oder ändern. artikelIds = die enthaltenen Artikel (mindestens zwei). */
export async function shopBuendelSpeichern(id, { name, beschreibung, preis, artikelIds, kategorie, variantenAlle = false }) {
  const n = String(name ?? '').trim();
  if (!n) throw new Error('Bitte einen Namen eingeben.');
  if (n.length > 40) throw new Error('Der Name darf höchstens 40 Zeichen haben.');
  if (!Number.isInteger(preis) || preis < 0 || preis > 100000) throw new Error('Der Preis muss zwischen 0 und 100000 Aura liegen.');
  const ids = [...new Set(artikelIds ?? [])];
  if (ids.length < 2) throw new Error('Ein Bundle braucht mindestens zwei Artikel.');
  const satz = { name: n, beschreibung: beschreibung?.trim() || null, preis };
  if (kategorie?.trim()) satz.kategorie = kategorie.trim().slice(0, 30);
  if (variantenAlle !== undefined) satz.varianten_alle = !!variantenAlle;
  // Spalte fehlt (0043: kategorie, 0044: varianten_alle): ohne sie weiter; „alle Varianten“ geht ohne 0044 von selbst, „Auswahl“ nicht
  const fehltSpalte = (e, spalte) => e && (e.code === 'PGRST204' || e.code === '42703') && new RegExp(spalte).test(e.message ?? '');
  const ohneKategorie = (e) => fehltSpalte(e, 'kategorie') && satz.kategorie;
  const ohneAlle = (e) => { if (!fehltSpalte(e, 'varianten_alle')) return false; if (!satz.varianten_alle) { delete satz.varianten_alle; return true; } return false; };
  let bid = id;
  if (id) {
    let { error } = await sb.from('shop_buendel').update(satz).eq('id', id);
    if (ohneKategorie(error)) { delete satz.kategorie; ({ error } = await sb.from('shop_buendel').update(satz).eq('id', id)); }
    if (ohneAlle(error)) ({ error } = await sb.from('shop_buendel').update(satz).eq('id', id));
    if (fehltSpalte(error, 'varianten_alle')) throw new Error('„Auswahl bei Varianten“ gibt es erst mit Migration 0044.');
    if (error) throw new Error(fehlt0042(error) ? MELDUNG_0042 : 'Speichern hat nicht geklappt.');
  } else {
    let { data, error } = await sb.from('shop_buendel').insert(satz).select('id').single();
    if (ohneKategorie(error)) { delete satz.kategorie; ({ data, error } = await sb.from('shop_buendel').insert(satz).select('id').single()); }
    if (ohneAlle(error)) ({ data, error } = await sb.from('shop_buendel').insert(satz).select('id').single());
    if (fehltSpalte(error, 'varianten_alle')) throw new Error('„Auswahl bei Varianten“ gibt es erst mit Migration 0044.');
    if (error || !data) throw new Error(fehlt0042(error) ? MELDUNG_0042 : 'Speichern hat nicht geklappt.');
    bid = data.id;
  }
  const alt = new Set(shopBuendelVon(bid)?.artikel_ids ?? []);
  const weg = [...alt].filter((x) => !ids.includes(x));
  const neu = ids.filter((x) => !alt.has(x));
  if (weg.length) {
    const { error } = await sb.from('shop_buendel_artikel').delete().eq('buendel_id', bid).in('artikel_id', weg);
    if (error) throw new Error('Speichern hat nicht geklappt.');
  }
  if (neu.length) {
    const { error } = await sb.from('shop_buendel_artikel').insert(neu.map((artikel_id) => ({ buendel_id: bid, artikel_id })));
    if (error) throw new Error('Speichern hat nicht geklappt.');
  }
  await ladeShop();
}
export const shopBuendelVon = (id) => shop.buendel.find((b) => b.id === id) ?? null;

/** Admin: Bundle von Hand aus- (aus = true) oder wieder einblenden (hebt auch ein abgelaufenes Datum auf). */
export async function shopBuendelAusblenden(id, aus) {
  const { error } = await sb.from('shop_buendel').update(aus ? { aktiv: false } : { aktiv: true, sichtbar_bis: null }).eq('id', id);
  if (error) throw new Error('Speichern hat nicht geklappt.');
  await ladeShop();
}
/** Admin: Bundle löschen. Die Artikel bleiben im Shop, auch schon gekaufte Bundles bleiben im Besitz. */
export async function shopBuendelLoeschen(id) {
  const { error } = await sb.from('shop_buendel').delete().eq('id', id);
  if (error) throw new Error('Löschen hat nicht geklappt.');
  await ladeShop();
}

export async function shopKaufen(id) {
  const { data, error } = await sb.rpc('shop_kaufen', { artikel: id });
  if (error) throw new Error(/Aura|gekauft|gibt es nicht/.test(error.message ?? '') ? error.message : 'Kaufen hat nicht geklappt.');
  shop.gekauft.add(id);
  if (typeof data === 'number') { state.aura.set(state.meId, data); melden('aura'); }
  melden('shop');
}

/** Gekauftes Schild tragen (null = ablegen). Ein Shop-Schild ersetzt das bisherige Schild. */
export async function shopSchildTragen(id) {
  const felder = id ? { namensschild_artikel: id, namensschild: null } : { namensschild_artikel: null };
  const { error } = await sb.from('profiles').update(felder).eq('id', state.meId);
  if (error) throw new Error(/gekauft/.test(error.message ?? '') ? error.message : 'Speichern hat nicht geklappt.');
  const m = ich();
  if (m) { state.leute.set(m.id, { ...m, ...felder }); melden('leute'); }
}

/** Gekaufte Avatar-Deko tragen (null = ablegen), Migration 0039. */
export async function shopDekoTragen(id) {
  const felder = { avatar_deko_artikel: id };
  const { error } = await sb.from('profiles').update(felder).eq('id', state.meId);
  if (error) throw new Error(/gekauft/.test(error.message ?? '') ? error.message : error.code === '42703' || error.code === 'PGRST204' ? 'Avatar-Dekos gibt es erst mit Migration 0039.' : 'Speichern hat nicht geklappt.');
  const m = ich();
  if (m) { state.leute.set(m.id, { ...m, ...felder }); melden('leute'); }
}

/** Gekauften Profilrahmen (art = rahmen) oder Profildeko (art = effekt) tragen (null = ablegen), Migration 0048. */
export async function shopProfilTragen(art, id) {
  const felder = { [SHOP_ARTEN[art].feld]: id };
  const { error } = await sb.from('profiles').update(felder).eq('id', state.meId);
  if (error) throw new Error(/gekauft/.test(error.message ?? '') ? error.message : error.code === '42703' || error.code === 'PGRST204' ? MELDUNG_0048 : 'Speichern hat nicht geklappt.');
  const m = ich();
  if (m) { state.leute.set(m.id, { ...m, ...felder }); melden('leute'); }
}
/** Einen gekauften Artikel tragen oder (id = null) ablegen, egal welcher Art. */
export const shopTragen = (art, id) => (art === 'schild' ? shopSchildTragen(id) : art === 'deko' ? shopDekoTragen(id) : shopProfilTragen(art, id));

/** Admin: Profilrahmen oder Profildeko einstellen. teile = [{ werte, blob, endung }] aus paketLesen() (profildeko-paket.js). */
export async function shopProfilAnlegen({ name, beschreibung, preis, kategorie, art, variante: v, teile }) {
  if (!name?.trim()) throw new Error('Bitte einen Namen eingeben.');
  if (!Number.isInteger(preis) || preis < 0 || preis > 100000) throw new Error('Der Preis muss zwischen 0 und 100000 Aura liegen.');
  const vf = varianteFelder(v);
  const speicher = sb.storage.from('namensschilder');
  const fertig = [];
  const wegDamit = () => (fertig.length ? speicher.remove(fertig.map((t) => t.pfad)).catch(() => {}) : null);
  for (const t of teile) {
    const pfad = `shop/${crypto.randomUUID()}.${t.endung}`;
    const { error } = await speicher.upload(pfad, t.blob, { contentType: t.blob.type, cacheControl: '31536000', upsert: false });
    if (error) {
      await wegDamit();
      throw new Error(/maximum allowed size|too large|413/i.test(`${error.message} ${error.statusCode}`) && t.blob.size > SCHILD_BILD_MAX
        ? 'Bilder über 3 MB gehen erst mit Migration 0049.' : 'Die Bilder konnten nicht hochgeladen werden.');
    }
    fertig.push({ ...t.werte, pfad });
  }
  const { error } = await sb.from('shop_artikel').insert({
    name: name.trim(), beschreibung: beschreibung?.trim() || null, preis, art, pfad: fertig[0].pfad, teile: fertig,
    kategorie: kategorie?.trim().slice(0, 30) || SHOP_ARTEN[art].name, ...vf.satz,
  });
  if (error) {
    await wegDamit();
    throw new Error(error.code === 'PGRST204' || error.code === '42703' || /art_check/.test(error.message ?? '') ? MELDUNG_0048 : 'Speichern hat nicht geklappt.');
  }
  await ladeShop();
}

/** Admin: neues Schild in den Shop stellen (Datei landet in namensschilder/shop/). */
export async function shopArtikelAnlegen({ name, beschreibung, preis, datei, kategorie, art = 'schild', variante: v }) {
  const endung = SCHILD_TYPEN[datei?.type];
  if (!endung) throw new Error('Bitte ein PNG, JPEG, WebP, GIF oder WebM wählen.');
  if (art === 'deko' && endung === 'jpg') throw new Error('Eine Deko braucht eine transparente Mitte: bitte PNG, WebP, GIF oder WebM.');
  if (datei.size > SCHILD_BILD_MAX) throw new Error('Die Datei ist zu groß (höchstens 3 MB).');
  if (!name?.trim()) throw new Error('Bitte einen Namen eingeben.');
  if (!Number.isInteger(preis) || preis < 0 || preis > 100000) throw new Error('Der Preis muss zwischen 0 und 100000 Aura liegen.');
  const speicher = sb.storage.from('namensschilder');
  const pfad = `shop/${crypto.randomUUID()}.${endung}`;
  const { error } = await speicher.upload(pfad, datei, { contentType: datei.type, cacheControl: '31536000', upsert: false });
  if (error) throw new Error('Die Datei konnte nicht hochgeladen werden.');
  const satz = { name: name.trim(), beschreibung: beschreibung?.trim() || null, preis, pfad };
  if (kategorie?.trim()) satz.kategorie = kategorie.trim().slice(0, 30);
  if (art === 'deko') satz.art = 'deko';
  const vf = varianteFelder(v);
  Object.assign(satz, vf.satz);
  let { error: e2 } = await sb.from('shop_artikel').insert(satz);
  if (e2 && fehlt0041(e2)) { // 0041 fehlt: ohne Varianten weiter, wenn keine verlangt waren
    if (vf.benutzt) { await speicher.remove([pfad]).catch(() => {}); throw new Error(MELDUNG_0041); }
    for (const k of VARIANTEN_SPALTEN) delete satz[k];
    ({ error: e2 } = await sb.from('shop_artikel').insert(satz));
  }
  if (e2 && art === 'deko' && (e2.code === 'PGRST204' || e2.code === '42703')) { await speicher.remove([pfad]).catch(() => {}); throw new Error('Avatar-Dekos gibt es erst mit Migration 0039.'); }
  if (e2 && satz.kategorie && (e2.code === 'PGRST204' || e2.code === '42703')) { delete satz.kategorie; ({ error: e2 } = await sb.from('shop_artikel').insert(satz)); } // 0031 fehlt
  if (e2) { await speicher.remove([pfad]).catch(() => {}); throw new Error('Speichern hat nicht geklappt.'); }
  await ladeShop();
}

/** Admin: Name, Beschreibung, Kategorie und Preis eines Schilds ändern. Wer es schon gekauft hat, behält es; der Preis gilt nur für neue Käufe. */
export async function shopArtikelAendern(id, { name, beschreibung, preis, kategorie, variante: v }) {
  const n = String(name ?? '').trim();
  if (!n) throw new Error('Bitte einen Namen eingeben.');
  if (n.length > 40) throw new Error('Der Name darf höchstens 40 Zeichen haben.');
  if (!Number.isInteger(preis) || preis < 0 || preis > 100000) throw new Error('Der Preis muss zwischen 0 und 100000 Aura liegen.');
  const satz = { name: n, beschreibung: beschreibung?.trim() || null, preis };
  if (kategorie?.trim()) satz.kategorie = kategorie.trim().slice(0, 30);
  let vf = { satz: {}, benutzt: false };
  if (v) { vf = varianteFelder(v); Object.assign(satz, vf.satz); }
  let { error } = await sb.from('shop_artikel').update(satz).eq('id', id);
  if (error && fehlt0041(error) && v) { // 0041 fehlt
    if (vf.benutzt) throw new Error(MELDUNG_0041);
    for (const k of VARIANTEN_SPALTEN) delete satz[k];
    ({ error } = await sb.from('shop_artikel').update(satz).eq('id', id));
  }
  if (error && satz.kategorie && (error.code === 'PGRST204' || error.code === '42703')) { delete satz.kategorie; ({ error } = await sb.from('shop_artikel').update(satz).eq('id', id)); } // 0031 fehlt
  if (error) throw new Error('Speichern hat nicht geklappt.');
  await ladeShop();
}

// ---- Varianten (Migration 0041): Artikel mit gleicher Gruppe zeigt der Shop als eine Karte mit Farbpunkten
const VARIANTEN_SPALTEN = ['gruppe', 'variante', 'variante_farbe'];
const MELDUNG_0041 = 'Varianten gibt es erst mit Migration 0041.';
const fehlt0041 = (e) => e && (e.code === 'PGRST204' || e.code === '42703') && /gruppe|variante/.test(e.message ?? '');
/** { gruppe, variante, farbe } aus den Formularfeldern → Spalten (leer = null) und ob etwas gesetzt ist. */
function varianteFelder(v = {}) {
  const gruppe = String(v.gruppe ?? '').trim();
  const variante = String(v.variante ?? '').trim();
  const farbe = String(v.farbe ?? '').trim();
  if (gruppe.length > 40) throw new Error('Die Gruppe darf höchstens 40 Zeichen haben.');
  if (variante.length > 20) throw new Error('Der Name der Variante darf höchstens 20 Zeichen haben.');
  if (farbe && !/^#[0-9a-fA-F]{6}$/.test(farbe)) throw new Error('Die Farbe muss wie #ff0000 aussehen.');
  if (gruppe && !variante) throw new Error('Bitte einen Namen für die Variante eingeben (z. B. „Rot“).');
  const satz = { gruppe: gruppe || null, variante: gruppe ? variante : null, variante_farbe: gruppe && farbe ? farbe : null };
  return { satz, benutzt: !!(gruppe || variante || farbe) };
}
/**
 * Teilt eine Artikelliste in Karten: Artikel mit gleicher Gruppe und Art werden eine Karte (Reihenfolge = erster Treffer).
 * Gibt [{ gruppe: 'Welle' | null, artikel: [...] }] zurück; eine Gruppe mit nur einem Artikel bleibt eine einzelne Karte.
 */
export function shopKarten(liste) {
  const karten = [];
  const nachSchluessel = new Map();
  for (const a of liste) {
    const k = a.gruppe ? `${a.art ?? 'schild'}|${a.gruppe}` : null;
    const da = k && nachSchluessel.get(k);
    if (da) { da.artikel.push(a); continue; }
    const karte = { gruppe: null, artikel: [a] };
    karten.push(karte);
    if (k) { karte.gruppe = a.gruppe; nachSchluessel.set(k, karte); }
  }
  for (const k of karten) if (k.artikel.length < 2) k.gruppe = null;
  return karten;
}
/** Bestandene Varianten einer Karte: die getragene, sonst eine gekaufte, sonst die erste. */
export function shopHauptArtikel(karte) {
  const m = ich();
  const traegt = (a) => m?.[SHOP_ARTEN[shopArt(a)].feld] === a.id;
  return karte.artikel.find(traegt) ?? karte.artikel.find((a) => shop.gekauft.has(a.id)) ?? karte.artikel[0];
}

export const shopKategorieVon = (a) => a.kategorie || 'Allgemein';
// Artikelarten: Spalte im Profil, kurzes Wort für Knöpfe, voller Name
export const SHOP_ARTEN = {
  schild: { feld: 'namensschild_artikel', wort: 'Schild', name: 'Namensschild' },
  deko: { feld: 'avatar_deko_artikel', wort: 'Deko', name: 'Avatar-Deko' },
  rahmen: { feld: 'profil_rahmen_artikel', wort: 'Rahmen', name: 'Profilrahmen' }, // Migration 0048
  effekt: { feld: 'profil_effekt_artikel', wort: 'Profildeko', name: 'Profildeko' }, // Migration 0048
};
const MELDUNG_0048 = 'Profilrahmen und Profildekos gibt es erst mit Migration 0048.';
export const shopArt = (a) => (Object.hasOwn(SHOP_ARTEN, a?.art ?? '') ? a.art : 'schild');
export const shopIstDeko = (a) => a?.art === 'deko';

// ---- Ausblenden (Migration 0034): von Hand (aktiv = false) oder nach Zeit (sichtbar_bis). Admins sehen alles.
/** Ist das Schild gerade im Shop sichtbar (nicht von Hand ausgeblendet, nicht abgelaufen)? */
export const shopSichtbar = (a) => a.aktiv !== false && (!a.sichtbar_bis || new Date(a.sichtbar_bis) > new Date());
/** Schilder, die ich im Shop sehe: Admins alle (auch ausgeblendete), alle anderen nur die sichtbaren. */
export const shopImShop = () => (shopAdmin() ? shop.artikel : shop.artikel.filter(shopSichtbar));
/** Schilder, die ich besitze (auch ausgeblendete: tragen geht weiter, nur neu kaufen nicht). */
export const shopMeine = () => shop.artikel.filter((a) => shop.gekauft.has(a.id));
const fehlt0034 = (e) => e && (e.code === '42703' || e.code === 'PGRST204');

/** Admin: Schild von Hand aus- (aus = true) oder wieder einblenden. Einblenden hebt auch ein abgelaufenes Datum auf. */
export async function shopArtikelAusblenden(id, aus) {
  const satz = aus ? { aktiv: false } : { aktiv: true, sichtbar_bis: null };
  let { error } = await sb.from('shop_artikel').update(satz).eq('id', id);
  if (error && !aus && fehlt0034(error)) ({ error } = await sb.from('shop_artikel').update({ aktiv: true }).eq('id', id)); // 0034 fehlt
  if (error) throw new Error('Speichern hat nicht geklappt.');
  await ladeShop();
}

/** Admin: Schild nach diesem Zeitpunkt (ISO-Text) ausblenden; null = unbegrenzt. */
export async function shopArtikelSichtbarBis(id, bis) {
  const { error } = await sb.from('shop_artikel').update({ sichtbar_bis: bis }).eq('id', id);
  if (error) throw new Error(fehlt0034(error) ? 'Ausblenden nach Zeit geht erst mit Migration 0034.' : 'Speichern hat nicht geklappt.');
  await ladeShop();
}
/** Kategorien in der festgelegten Reihenfolge (ohne Einstellung: alphabetisch dahinter). */
export function shopKategorien() {
  const namen = [...new Set([...shopImShop(), ...shopBuendelImShop()].map(shopKategorieVon))]; // auch Kategorien, in denen nur Bundles liegen
  const pos = (n) => shop.kategorien.get(n)?.position ?? 100000;
  return namen.sort((x, y) => pos(x) - pos(y) || x.localeCompare(y, 'de'));
}
const fehlt0032 = (e) => e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === '42703' || e.code === 'PGRST204');

/** Admin: Banner und Untertitel einer Kategorie (datei = neues Banner, entfernen = Banner weg). */
export async function shopKategorieSpeichern(name, { untertitel, datei, entfernen }) {
  const alt = shop.kategorien.get(name);
  const satz = { name, untertitel: untertitel?.trim() || null, position: alt?.position ?? shopKategorien().indexOf(name) };
  let neuPfad = null;
  if (datei) {
    const endung = SCHILD_TYPEN[datei.type];
    if (!endung) throw new Error('Bitte ein PNG, JPEG, WebP, GIF oder WebM wählen.');
    if (datei.size > SCHILD_BILD_MAX) throw new Error('Die Datei ist zu groß (höchstens 3 MB).');
    neuPfad = `shop/${crypto.randomUUID()}.${endung}`;
    const { error } = await sb.storage.from('namensschilder').upload(neuPfad, datei, { contentType: datei.type, cacheControl: '31536000', upsert: false });
    if (error) throw new Error('Das Banner konnte nicht hochgeladen werden.');
    satz.banner_pfad = neuPfad;
  } else satz.banner_pfad = entfernen ? null : alt?.banner_pfad ?? null;
  const { error } = await sb.from('shop_kategorien').upsert(satz);
  if (error) {
    if (neuPfad) sb.storage.from('namensschilder').remove([neuPfad]).catch(() => {});
    throw new Error(fehlt0032(error) ? 'Banner einstellen geht erst mit Migration 0032.' : 'Speichern hat nicht geklappt.');
  }
  if (alt?.banner_pfad && alt.banner_pfad !== satz.banner_pfad) sb.storage.from('namensschilder').remove([alt.banner_pfad]).catch(() => {});
  await ladeShop();
}

/** Admin: Kategorie eine Stelle nach vorne (-1) oder hinten (+1). Schreibt die Positionen aller Kategorien neu. */
export async function shopKategorieVerschieben(name, richtung) {
  const liste = shopKategorien();
  const i = liste.indexOf(name), j = i + richtung;
  if (i < 0 || j < 0 || j >= liste.length) return;
  [liste[i], liste[j]] = [liste[j], liste[i]];
  const saetze = liste.map((n, position) => ({ name: n, position, untertitel: shop.kategorien.get(n)?.untertitel ?? null, banner_pfad: shop.kategorien.get(n)?.banner_pfad ?? null }));
  const { error } = await sb.from('shop_kategorien').upsert(saetze);
  if (error) throw new Error(fehlt0032(error) ? 'Reihenfolge geht erst mit Migration 0032.' : 'Speichern hat nicht geklappt.');
  await ladeShop();
}

/** Admin: Schild innerhalb seiner Kategorie eine Stelle nach vorne (-1) oder hinten (+1). */
export async function shopArtikelVerschieben(id, richtung) {
  const a = shopArtikel(id);
  if (!a) return;
  const liste = shop.artikel.filter((x) => shopKategorieVon(x) === shopKategorieVon(a));
  const i = liste.indexOf(a), j = i + richtung;
  if (j < 0 || j >= liste.length) return;
  [liste[i], liste[j]] = [liste[j], liste[i]];
  const geaendert = liste.map((x, position) => ({ x, position })).filter(({ x, position }) => x.position !== position);
  for (const { x, position } of geaendert) {
    const { error } = await sb.from('shop_artikel').update({ position }).eq('id', x.id);
    if (error) throw new Error(fehlt0032(error) ? 'Reihenfolge geht erst mit Migration 0032.' : 'Speichern hat nicht geklappt.');
  }
  await ladeShop();
}

/** Admin: Bundle innerhalb seiner Kategorie eine Stelle nach vorne (-1) oder hinten (+1); Bundles stehen vor den Artikeln. */
export async function shopBuendelVerschieben(id, richtung) {
  const b = shopBuendelVon(id);
  if (!b) return;
  const liste = shop.buendel.filter((x) => shopKategorieVon(x) === shopKategorieVon(b));
  const i = liste.indexOf(b), j = i + richtung;
  if (j < 0 || j >= liste.length) return;
  [liste[i], liste[j]] = [liste[j], liste[i]];
  const geaendert = liste.map((x, position) => ({ x, position })).filter(({ x, position }) => x.position !== position);
  for (const { x, position } of geaendert) {
    const { error } = await sb.from('shop_buendel').update({ position }).eq('id', x.id);
    if (error) throw new Error('Speichern hat nicht geklappt.');
  }
  await ladeShop();
}

/** Admin: Schild aus dem Shop nehmen (wer es trägt, verliert es; Aura gibt es nicht zurück). */
export async function shopArtikelLoeschen(id) {
  const a = shopArtikel(id);
  const { error } = await sb.from('shop_artikel').delete().eq('id', id);
  if (error) throw new Error('Löschen hat nicht geklappt.');
  const dateien = a ? (a.teile?.map((t) => t.pfad) ?? [a.pfad]).filter((x) => x?.startsWith('shop/')) : []; // eingebaute Artikel haben keine Datei
  if (dateien.length) sb.storage.from('namensschilder').remove(dateien).catch(() => {});
  for (const p of state.leute.values()) {
    for (const { feld } of Object.values(SHOP_ARTEN)) if (p[feld] === id) state.leute.set(p.id, { ...state.leute.get(p.id), [feld]: null });
  }
  await ladeShop();
  melden('leute');
}

// ---- Admin-Reset zum Testen (Migration 0040): nur bei mir selbst
const fehltFunktion = (e) => e && (e.code === 'PGRST202' || e.code === '42883');
/** Admin: alle meine Shop-Käufe zurückgeben (gezahlte Aura kommt zurück, Schild und Deko werden abgelegt). */
export async function adminShopZuruecksetzen() {
  const { data, error } = await sb.rpc('admin_shop_zuruecksetzen');
  if (error) throw new Error(fehltFunktion(error) ? 'Zurücksetzen geht erst mit Migration 0040.' : /Admins/.test(error.message ?? '') ? error.message : 'Zurücksetzen hat nicht geklappt.');
  shop.gekauft = new Set();
  if (typeof data === 'number') state.aura.set(state.meId, data);
  const m = ich();
  if (m) state.leute.set(m.id, { ...m, ...Object.fromEntries(Object.values(SHOP_ARTEN).map(({ feld }) => [feld, null])) });
  melden('aura'); melden('shop'); melden('leute');
}
/** Admin: meinen Tag zurückgeben (Tag weg, Tags wieder gesperrt; war freigeschaltet, kommt die Aura zurück). */
export async function adminTagZuruecksetzen() {
  const { data, error } = await sb.rpc('admin_tag_zuruecksetzen');
  if (error) throw new Error(fehltFunktion(error) ? 'Zurücksetzen geht erst mit Migration 0040.' : /Admins/.test(error.message ?? '') ? error.message : 'Zurücksetzen hat nicht geklappt.');
  if (typeof data === 'number') state.aura.set(state.meId, data);
  const m = ich();
  if (m) state.leute.set(m.id, { ...m, tag: null, tag_symbol: null, tag_farbe: null, ...('tag_frei' in m ? { tag_frei: false } : {}) });
  melden('aura'); melden('leute');
}

/** Muss ich Tags erst freischalten (Migration 0038)? Gilt für alle, auch Admins (nur der Admin-Tag ADMN ist gratis). Ohne die Migration (Spalte fehlt) ist alles frei. */
export const tagGesperrt = () => { const m = ich(); return !!m && m.tag_frei === false; };
/** Der feste Admin-Tag: nur Admins, gratis, immer rot mit Schild. */
export const ADMIN_TAG = { tag: 'ADMN', symbol: 'schild', farbe: 'rot' };
export const TAG_PREIS = 20; // wie private.tag_preis() in Migration 0038
/** Tags einmalig freischalten: zieht TAG_PREIS Aura ab (für alle gleich). */
export async function tagFreischalten() {
  const { data, error } = await sb.rpc('tag_freischalten');
  if (error) throw new Error(/Aura|freigeschaltet/.test(error.message ?? '') ? error.message : 'Freischalten hat nicht geklappt.');
  if (typeof data === 'number') { state.aura.set(state.meId, data); melden('aura'); }
  const m = ich();
  if (m) { state.leute.set(m.id, { ...m, tag_frei: true }); melden('leute'); }
}

/** Eigenen Tag setzen (Migration 0027): { tag, symbol, farbe }; tag = null legt ihn ab. Die Datenbank prüft die Form. */
export async function tagSetzen({ tag, symbol, farbe }) {
  const admin = tag?.toUpperCase() === ADMIN_TAG.tag; // fester Look, die Datenbank setzt ihn ohnehin
  const felder = { tag: tag ? tag.toUpperCase() : null, tag_symbol: admin ? ADMIN_TAG.symbol : symbol, tag_farbe: admin ? ADMIN_TAG.farbe : farbe };
  if (felder.tag && !TAG_FORM.test(felder.tag)) throw new Error('Ein Tag hat 2 bis 4 Buchstaben oder Ziffern.');
  const { error } = await sb.from('profiles').update(felder).eq('id', state.meId);
  if (error) {
    throw new Error(error.code === '42703' || error.code === 'PGRST204' ? 'Tags sind noch nicht freigeschaltet (Migration 0027 fehlt).'
      : error.code === '23514' ? 'Ein Tag hat 2 bis 4 Buchstaben oder Ziffern.'
        : /freischalten|reserviert/.test(error.message ?? '') ? error.message : 'Tag speichern hat nicht geklappt.');
  }
  const m = ich();
  if (m) { state.leute.set(m.id, { ...m, ...felder }); melden('leute'); }
}
export const TAG_FORM = /^[A-Z0-9ÄÖÜ]{2,4}$/;
/** Moderation/Admins: unpassenden Tag einer Person entfernen. */
export async function tagEntfernen(id) {
  const { error } = await sb.rpc('tag_entfernen', { ziel: id });
  if (error) throw new Error(/Nur Moderation/.test(error.message ?? '') ? error.message : 'Tag entfernen hat nicht geklappt.');
  const p = person(id);
  if (p) { state.leute.set(id, { ...p, tag: null }); melden('leute'); }
}

// ---------------------------------------------------------------- Echtzeit
let live = null;
let warGetrennt = false;

// ---------------------------------------------------------------- „schreibt gerade …“ (flüchtig über Echtzeit-Broadcast, nichts wird gespeichert)
const TIPP_MS = 5000;      // so lange gilt „schreibt“ nach dem letzten Signal
const TIPP_ALLE_MS = 2500; // höchstens alle so viele ms ein Signal senden
let tippKanal = null;
let tippBereit = false;
let tippLetztes = 0;
const tippende = new Map(); // Kanal-ID → Map(Personen-ID → Ablaufzeit)
/** Namen der Personen, die in diesem Kanal gerade schreiben (ohne mich). */
export function tipptGerade(kanalId) {
  const jetzt = Date.now();
  const m = tippende.get(kanalId);
  if (!m) return [];
  for (const [id, bis] of m) if (bis <= jetzt) m.delete(id);
  return [...m.keys()].map((id) => person(id)?.display_name).filter(Boolean).sort((a, b) => a.localeCompare(b, 'de'));
}
/** Ich tippe gerade in diesem Kanal: andere sehen „… schreibt“ (höchstens alle 2,5 s ein Signal). */
export function tippenMelden(kanalId) {
  const jetzt = Date.now();
  if (!tippBereit || !tippKanal || !state.meId || jetzt - tippLetztes < TIPP_ALLE_MS) return;
  tippLetztes = jetzt;
  tippKanal.send({ type: 'broadcast', event: 'tippt', payload: { k: kanalId, u: state.meId } }).catch(() => {});
}
function tippenEmpfangen(p) {
  const k = p?.k; const u = p?.u;
  if (typeof k !== 'string' || typeof u !== 'string' || u === state.meId || !person(u) || !kanalNachId(k)) return; // nur Bekannte
  const m = tippende.get(k) ?? tippende.set(k, new Map()).get(k);
  m.set(u, Date.now() + TIPP_MS);
  melden('tippen', { kanalId: k });
  setTimeout(() => melden('tippen', { kanalId: k }), TIPP_MS + 100);
}
function tippenStarten() {
  if (tippKanal) return;
  tippKanal = sb.channel('klassentalk-tippen', { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'tippt' }, ({ payload }) => tippenEmpfangen(payload))
    .subscribe((status) => { tippBereit = status === 'SUBSCRIBED'; });
}

function echtzeitStarten() {
  if (live) return;
  tippenStarten();
  const ch = sb.channel('klassentalk-live');
  live = ch
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, (p) => nachrichtEreignis(p))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'channels' }, () => { ladeKanaele(); ladeUngelesen(); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'kategorien' }, () => ladeKategorien())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, (p) => personEreignis(p))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'stickers' }, () => ladeSticker())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'profile_badges' }, () => ladeBadges())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'pins' }, () => ladePins())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'aura_gifts' }, (p) => {
      if (p.eventType === 'INSERT' && p.new?.receiver_id === state.meId) melden('aura-erhalten', { von: p.new.giver_id });
      ladeAura();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'aura_korrektur' }, () => ladeAura())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'app_settings' }, () => ladeEinstellungen())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, (p) => reaktionEreignis(p))
    .subscribe((status) => {
      if (ch !== live) return; // alte, schon ersetzte Verbindung
      if (status === 'SUBSCRIBED') {
        state.verbunden = true;
        melden('verbindung');
        if (warGetrennt) { warGetrennt = false; nachholen(); }
      } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
        warGetrennt = true;
        state.verbunden = false;
        melden('verbindung');
      }
    });
  if (!hoertZu) {
    hoertZu = true;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { verstecktSeit = Date.now(); return; }
      if (!live) return;
      // Länger im Hintergrund (Handy gesperrt, App gewechselt): die Live-Verbindung ist oft still gestorben → neu aufbauen
      if (Date.now() - verstecktSeit > NEU_VERBINDEN_MS || live.state !== 'joined') echtzeitNeu();
      nachholen();
    });
    addEventListener('online', () => { if (live) { echtzeitNeu(); nachholen(); } });
  }
}
let hoertZu = false;
let verstecktSeit = Date.now();
const NEU_VERBINDEN_MS = 20_000;

/** Live-Verbindung (Datenbank-Änderungen und „schreibt …“) frisch aufbauen. */
function echtzeitNeu() {
  if (live) sb.removeChannel(live);
  live = null;
  if (tippKanal) sb.removeChannel(tippKanal);
  tippKanal = null; tippBereit = false;
  echtzeitStarten();
}

/** Abmelden: Echtzeit beenden, alle geladenen Daten vergessen. */
export function stoppen() {
  if (live) sb.removeChannel(live);
  live = null;
  if (tippKanal) sb.removeChannel(tippKanal);
  tippKanal = null; tippBereit = false; tippende.clear();
  warGetrennt = false;
  clearTimeout(markierTimer);
  ausstehend = null;
  aktiv = null;
  vorschauen.clear();
  ansichtAls.rolle = null;
  Object.assign(state, { meId: null, leute: new Map(), kanaele: [], kanaeleAlle: [], kategorien: [], kategorienDa: false, ungelesen: new Map(), erwaehnungen: new Map(), reaktionen: new Map(), verlauf: new Map(), index: new Map(), verbunden: true, sticker: [], badges: [], traeger: new Map(), pins: new Map(), aura: new Map(), auraGegeben: new Set(), auraDanke: new Map(), einstellungen: { sticker_pause_s: 0, sticker_upload_members: false } });
  nachgeladen.clear();
  stimmen.clear();
  termine.clear();
  clearInterval(terminTimer);
}

function nachrichtEreignis(p) {
  if (p.eventType === 'DELETE') { // jemand hat einen gelöschten Platzhalter entfernt (Migration 0036)
    const m = state.index.get(p.old?.id);
    if (m) lokalEntfernen(m);
    return;
  }
  const r = p.new;
  if (!r || !r.id || !kanalNachId(r.channel_id)) return;
  const msg = Object.fromEntries(NACHRICHT.split(', ').map((k) => [k, r[k] ?? null]));
  const war = verlaufVon(msg.channel_id).liste.some((m) => m.id === msg.id);
  einsortieren(msg);
  const neu = p.eventType === 'INSERT' && !war;
  const eigen = msg.author_id === state.meId;
  if (neu && !eigen && !(aktiv === msg.channel_id && document.visibilityState === 'visible')) {
    state.ungelesen.set(msg.channel_id, (state.ungelesen.get(msg.channel_id) ?? 0) + 1);
    if (erwaehntMich(msg)) state.erwaehnungen.set(msg.channel_id, (state.erwaehnungen.get(msg.channel_id) ?? 0) + 1);
    melden('ungelesen');
  }
  melden('nachricht', { msg, neu, eigen });
}

function personEreignis(p) {
  if (p.eventType === 'DELETE') { state.leute.delete(p.old?.id); }
  else if (p.new?.id) {
    const alt = state.leute.get(p.new.id);
    state.leute.set(p.new.id, { ...alt, ...Object.fromEntries(PERSON.split(', ').map((k) => [k, p.new[k] ?? null])) });
    // Meine Rolle hat sich geändert → Sichtbarkeit der Kanäle neu laden
    if (p.new.id === state.meId && alt && alt.role !== p.new.role) { ladeKanaele(); ladeUngelesen(); }
  }
  melden('leute');
}

/** Nach Verbindungsabbruch oder Rückkehr in die App: Verpasstes holen. */
export async function nachholen() {
  try {
    // Alles, was sich in der Zwischenzeit geändert haben kann: Kanäle, Kategorien, Personen (neue Mitglieder, Namen, Rollen), Sticker, Badges …
    await Promise.all([ladeKanaele(), ladeKategorien(), ladeUngelesen(),
      ladePersonen().then(() => melden('leute')).catch(() => {}),
      ladeSticker().catch(() => {}), ladeBadges().catch(() => {}), ladePins().catch(() => {}), ladeAura().catch(() => {}), ladeEinstellungen().catch(() => {})]);
    for (const [kanalId, v] of state.verlauf) {
      if (!v.geladen) continue;
      const { data } = await sb.from('messages').select(NACHRICHT)
        .eq('channel_id', kanalId).order('created_at', { ascending: false }).limit(SEITE);
      for (const m of data ?? []) einsortieren(m);
      ladeReaktionen(data ?? []).catch(() => {});
      melden('nachricht', { msg: v.liste.at(-1), neu: true, eigen: false, nachgeholt: kanalId });
    }
  } catch (e) {
    console.error('nachholen:', e.message);
  }
}
