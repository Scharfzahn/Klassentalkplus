// Status: wer ist online (automatisch, Supabase Realtime Presence) und welchen Status hat jemand gewählt.
// Presence ist flüchtig – es landet NIE etwas davon in der Datenbank (kein "zuletzt online").
// In der Datenbank steht nur, was die Person selbst gewählt hat: profiles.status_manual (null = automatisch).
// SPDX-License-Identifier: AGPL-3.0-or-later
import { sb } from './auth.js';
import * as chat from './chat.js';

export const STATUS_TEXT = {
  online: 'Online', offline: 'Offline', in_class: 'In der Schule', studying: 'Lernen', gaming: 'Zocken', dnd: 'Bitte nicht stören',
};
/** Auswahl im Konto: [Wert in der Datenbank, Text]. null = automatisch. */
export const STATUS_WAHL = [
  [null, 'Online (automatisch)'], ['in_class', 'In der Schule'], ['studying', 'Lernen'],
  ['gaming', 'Zocken'], ['dnd', 'Bitte nicht stören'], ['offline', 'Unsichtbar'],
];

let live = null;            // der Presence-Kanal
let verbunden = false;      // Kanal ist beigetreten (erst dann darf track() laufen)
let getrackt = false;       // ich bin gerade als "da" angemeldet
let online = new Set();     // Profil-IDs, die per Presence da sind
let hoertZu = false;
const lauscher = new Set();

export function beobachten(fn) { lauscher.add(fn); return () => lauscher.delete(fn); }
const melden = () => { for (const fn of lauscher) { try { fn(); } catch (e) { console.error('Status:', e); } } };

/** Wirksamer Status einer Person: manuell gewählt, sonst automatisch aus Presence. */
export function statusVon(id) {
  const p = chat.person(id);
  if (!p) return 'offline';
  const manuell = p.status_manual;
  if (manuell && manuell !== 'online') return manuell; // in_class, studying, gaming, dnd, offline (= unsichtbar)
  return id === chat.state.meId || online.has(id) ? 'online' : 'offline';
}
export const istDa = (status) => status !== 'offline';
export const statusText = (status) => STATUS_TEXT[status] ?? status;

/** Alle Personen mit wirksamem Status, nach Namen sortiert. */
export function mitglieder() {
  return [...chat.state.leute.values()]
    .map((p) => ({ p, status: statusVon(p.id) }))
    .sort((a, b) => a.p.display_name.localeCompare(b.p.display_name, 'de'));
}

export const meineWahl = () => chat.ich()?.status_manual ?? null;
export async function statusSetzen(wert) {
  await chat.einstellungSetzen({ status_manual: wert });
}

// ---------------------------------------------------------------- Presence
/** Soll ich für andere sichtbar sein? Wer "Unsichtbar" wählt, meldet sich ganz ab (nicht nur in der Anzeige). */
async function abgleichen() {
  if (!live || !verbunden) return;
  const soll = chat.ich()?.status_manual !== 'offline';
  try {
    if (soll && !getrackt) { getrackt = true; await live.track({ da: true }); }
    else if (!soll && getrackt) { getrackt = false; await live.untrack(); }
  } catch (e) {
    getrackt = false;
    console.error('Presence:', e?.message ?? e);
  }
}

export function starten(meId) {
  if (live) return;
  const kanal = sb.channel('klassentalk-presence', { config: { presence: { key: meId } } });
  live = kanal;
  kanal
    .on('presence', { event: 'sync' }, () => {
      online = new Set(Object.keys(kanal.presenceState()));
      melden();
    })
    .subscribe((status) => {
      if (live !== kanal) return;
      if (status === 'SUBSCRIBED') { verbunden = true; getrackt = false; abgleichen(); } // auch nach jedem Wiederverbinden
      else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) { verbunden = false; getrackt = false; }
    });
  chatLauscher = chat.beobachten((art) => { if (art === 'leute') { abgleichen(); melden(); } });
  if (!hoertZu) {
    hoertZu = true;
    // Seite wird verlassen oder eingefroren: abmelden. Kommt sie zurück (Seitenspeicher), wieder anmelden.
    addEventListener('pagehide', () => { if (live && getrackt) { getrackt = false; live.untrack(); } });
    addEventListener('pageshow', (e) => { if (e.persisted) abgleichen(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') abgleichen(); });
  }
}
let chatLauscher = null;

/** Abmelden: Presence beenden, alles vergessen. */
export function stoppen() {
  chatLauscher?.();
  chatLauscher = null;
  if (live) { const k = live; live = null; k.untrack().catch(() => {}).finally(() => sb.removeChannel(k)); }
  verbunden = false;
  getrackt = false;
  online = new Set();
  melden();
}
