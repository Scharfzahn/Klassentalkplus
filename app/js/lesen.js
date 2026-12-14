// Lesebestätigungen: Datenschicht.
//  * Normale Kanäle: ein Lesezeiger pro Person und Kanal (channel_reads). Fremde Zeiger liefert die Datenbank
//    nur, wenn die Person ihre Bestätigung teilt. "Wer selbst nicht teilt, sieht auch bei anderen nichts" ist
//    keine Datenbankregel – das setzt hier hakenStand() um.
//  * Ankündigungskanäle: Zahlen für alle (announcement_stats), Namen nur für Autor und Moderation
//    (announcement_readers). Dort zählt immer "gelesen", der Schalter gilt nicht.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { sb } from './auth.js';
import * as chat from './chat.js';

const zeiger = new Map();   // Kanal-ID → Map(Person-ID → Zeit in ms)
const zahlen = new Map();   // Nachrichten-ID → { gelesen, gesamt }
const lauscher = new Set();
let live = null;
let warGetrennt = false;
let teilStand = '';
let chatLauscher = null;
let zahlTimer = new Map();

export function beobachten(fn) { lauscher.add(fn); return () => lauscher.delete(fn); }
const melden = (art, daten) => { for (const fn of lauscher) { try { fn(art, daten); } catch (e) { console.error('Lesen:', e); } } };

const teilStandJetzt = () => [...chat.state.leute.values()].map((p) => `${p.id}:${p.share_read_receipts !== false}`).sort().join(',');

// ---------------------------------------------------------------- Normale Kanäle
/** Lesezeiger eines Kanals laden (Fehler sind nicht schlimm: dann bleibt es beim einfachen Haken). */
export async function ladeZeiger(kanalId) {
  const { data, error } = await sb.from('channel_reads').select('user_id, last_read_at').eq('channel_id', kanalId);
  if (error) { console.error('channel_reads:', error.code); return false; }
  zeiger.set(kanalId, new Map(data.map((z) => [z.user_id, Date.parse(z.last_read_at)])));
  melden('zeiger', { kanalId });
  return true;
}
export const zeigerGeladen = (kanalId) => zeiger.has(kanalId);

/**
 * Lese-Stand einer Nachricht (Haken bei eigenen, Liste "Gelesen von" bei allen).
 * stufe 1 = gesendet (✓), 2 = von mindestens einer teilenden Person gelesen (✓✓), alle = von allen teilenden gelesen.
 */
export function hakenStand(msg, kanal) {
  const teile = chat.ich()?.share_read_receipts !== false;
  const z = zeiger.get(kanal.id);
  const t = Date.parse(msg.created_at);
  const andere = [...chat.state.leute.values()].filter((p) => p.id !== chat.state.meId && chat.kannLesen(p, kanal));
  const teilende = andere.filter((p) => p.share_read_receipts !== false);
  // Wer die Nachricht geschrieben hat, hat sie natürlich gelesen
  const gelesen = teile && z ? teilende.filter((p) => p.id === msg.author_id || (z.get(p.id) ?? -1) >= t) : [];
  const offen = teile ? teilende.filter((p) => !gelesen.includes(p)) : [];
  const byName = (a, b) => a.display_name.localeCompare(b.display_name, 'de');
  return {
    teile,
    stufe: gelesen.length ? 2 : 1,
    alle: teile && teilende.length > 0 && offen.length === 0,
    gelesen: gelesen.sort(byName),
    offen: offen.sort(byName),
    ohneBestaetigung: andere.length - teilende.length,
  };
}

export const teilenSetzen = (an) => chat.einstellungSetzen({ share_read_receipts: !!an });

// ---------------------------------------------------------------- Ankündigungen
export const zahl = (mid) => zahlen.get(mid) ?? null;

export async function ladeZahl(mid) {
  const { data, error } = await sb.rpc('announcement_stats', { mid });
  if (error) { console.error('announcement_stats:', error.code); return null; }
  const z = Array.isArray(data) ? data[0] : data;
  if (!z) return null;
  const neu = { gelesen: Number(z.read_count), gesamt: Number(z.total) };
  const alt = zahlen.get(mid);
  zahlen.set(mid, neu);
  if (!alt || alt.gelesen !== neu.gelesen || alt.gesamt !== neu.gesamt) melden('zahlen', { mid });
  return neu;
}

/** Zahlen für mehrere Nachrichten holen (höchstens vier Anfragen gleichzeitig). */
export async function ladeZahlen(ids) {
  const rest = [...ids];
  await Promise.all(Array.from({ length: Math.min(4, rest.length) }, async () => {
    while (rest.length) await ladeZahl(rest.shift());
  }));
}

/** Namen und Zeiten – nur für Autor und Moderation (die Datenbank lehnt alle anderen ab). */
export async function leser(mid) {
  const { data, error } = await sb.rpc('announcement_readers', { mid });
  if (error) throw new Error(error.code === '42501' ? 'Die Namen sehen nur Autor und Moderation.' : 'Die Liste konnte nicht geladen werden.');
  return data ?? [];
}
export const darfNamenSehen = (msg) => !!msg && (msg.author_id === chat.state.meId || chat.istModeration());

// ---------------------------------------------------------------- Echtzeit
export function starten() {
  if (live) return;
  teilStand = teilStandJetzt();
  live = sb.channel('klassentalk-lesen')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'channel_reads' }, (p) => {
      const r = p.new;
      const karte = r && zeiger.get(r.channel_id);
      if (!karte || !r.user_id) return;
      karte.set(r.user_id, Date.parse(r.last_read_at));
      melden('zeiger', { kanalId: r.channel_id });
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reads' }, (p) => {
      const mid = p.new?.message_id;
      if (!mid) return;
      clearTimeout(zahlTimer.get(mid));
      zahlTimer.set(mid, setTimeout(() => { zahlTimer.delete(mid); ladeZahl(mid); }, 250)); // gebündelt
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') { if (warGetrennt) { warGetrennt = false; nachholen(); } }
      else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) warGetrennt = true;
    });
  // Wer seine Bestätigung ein-/ausschaltet, ändert, was die Datenbank mir zeigt → Zeiger neu holen
  chatLauscher = chat.beobachten((art) => {
    if (art !== 'leute') return;
    const jetzt = teilStandJetzt();
    if (jetzt !== teilStand) { teilStand = jetzt; nachholen(); melden('zeiger', {}); }
  });
}

/** Nach Verbindungsabbruch oder geänderten Einstellungen alles Geladene auffrischen. */
export async function nachholen() {
  await Promise.all([...zeiger.keys()].map(ladeZeiger));
  await Promise.all([...zahlen.keys()].map(ladeZahl));
}

export function stoppen() {
  chatLauscher?.();
  chatLauscher = null;
  if (live) sb.removeChannel(live);
  live = null;
  warGetrennt = false;
  zeiger.clear();
  zahlen.clear();
  for (const t of zahlTimer.values()) clearTimeout(t);
  zahlTimer = new Map();
}
