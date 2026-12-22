// Status: wer ist online (automatisch, Supabase Realtime Presence) und welchen Status hat jemand gewählt.
// Presence ist flüchtig – es landet NIE etwas davon in der Datenbank (kein "zuletzt online").
// In der Datenbank steht nur, was die Person selbst gewählt hat: profiles.status_manual (null = automatisch).
// Zusätzlich reist – nur wenn die Person es erlaubt (profiles.share_activity) – das aktuelle Spiel flüchtig mit
// (siehe aktivitaet.js). Auch das landet nie in der Datenbank.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { sb } from './auth.js';
import * as aktivitaet from './aktivitaet.js';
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
let gesendet = '';          // zuletzt gesendete Nutzlast (nur bei Änderung neu senden)
let online = new Map();     // Profil-ID → Spiel (oder null) für alle, die per Presence da sind
let hoertZu = false;
const lauscher = new Set();

export function beobachten(fn) { lauscher.add(fn); return () => lauscher.delete(fn); }
const melden = () => { for (const fn of lauscher) { try { fn(); } catch (e) { console.error('Status:', e); } } };

/** Status ohne die Spiel-Automatik: manuell gewählt (nur solange die Person verbunden ist), sonst automatisch aus Presence. */
function grundStatus(id) {
  const p = chat.person(id);
  if (!p) return 'offline';
  const manuell = p.status_manual;
  if (manuell === 'offline') return 'offline'; // Unsichtbar
  // Wer gar nicht verbunden ist, ist Offline – auch mit "Bitte nicht stören" o. ä. Die eigene Wahl ersetzt nur das "Online".
  if (id !== chat.state.meId && !online.has(id)) return 'offline';
  return manuell && manuell !== 'online' ? manuell : 'online'; // in_class, studying, gaming, dnd
}

/**
 * Wirksamer Status einer Person. Wer nichts gewählt hat ("automatisch") und gerade ein Spiel spielt (Desktop-App meldet es,
 * die Person zeigt es an), steht automatisch auf "Zocken". Eine eigene Wahl (Schule, Lernen, Nicht stören, Unsichtbar) gilt immer.
 */
export function statusVon(id) {
  const st = grundStatus(id);
  return st === 'online' && aktivitaetVon(id) ? 'gaming' : st;
}
export const istDa = (status) => status !== 'offline';

/** Darf mein Spiel gezeigt werden? (Schalter im Profil; ohne Spalte aus Migration 0006 gilt: ja) */
const teilt = () => chat.ich()?.share_activity !== false;

/** Was spielt die Person gerade? { art: 'spielt', name } oder null. Offline/Unsichtbare spielen "nichts". */
export function aktivitaetVon(id) {
  if (!chat.person(id) || grundStatus(id) === 'offline') return null;
  // Ich selbst: mein Spiel auf diesem Gerät, sonst das von einem anderen meiner Geräte (PC spielt → Handy zeigt es auch)
  if (id === chat.state.meId) return teilt() ? (aktivitaet.meine() ?? online.get(id) ?? null) : null;
  return online.get(id) ?? null;
}
export const statusText = (status) => STATUS_TEXT[status] ?? status;

/** Alle Personen mit wirksamem Status, nach Namen sortiert. */
export function mitglieder() {
  return [...chat.state.leute.values()]
    .map((p) => ({ p, status: statusVon(p.id), akt: aktivitaetVon(p.id) }))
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
    if (soll) {
      const nutzlast = { da: true, ...(teilt() && aktivitaet.meine() ? { akt: aktivitaet.meine() } : {}) };
      const text = JSON.stringify(nutzlast);
      if (!getrackt || text !== gesendet) { getrackt = true; gesendet = text; await live.track(nutzlast); }
    } else if (getrackt) { getrackt = false; gesendet = ''; await live.untrack(); }
  } catch (e) {
    getrackt = false;
    gesendet = '';
    console.error('Presence:', e?.message ?? e);
  }
}

export function starten(meId) {
  if (live) return;
  const kanal = sb.channel('klassentalk-presence', { config: { presence: { key: meId } } });
  live = kanal;
  kanal
    .on('presence', { event: 'sync' }, () => {
      // Pro Person können mehrere Geräte da sein: das erste mit gültigem Spiel zählt. Fremde Daten werden bereinigt.
      online = new Map(Object.entries(kanal.presenceState()).map(([id, metas]) => [id, [...metas].reverse().map((m) => aktivitaet.bereinigen(m?.akt)).find(Boolean) ?? null]));
      melden();
    })
    .subscribe((status) => {
      if (live !== kanal) return;
      if (status === 'SUBSCRIBED') { verbunden = true; getrackt = false; abgleichen(); } // auch nach jedem Wiederverbinden
      else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) { verbunden = false; getrackt = false; gesendet = ''; }
    });
  chatLauscher = chat.beobachten((art) => { if (art === 'leute') { abgleichen(); melden(); } });
  spielLauscher = aktivitaet.beobachten(() => { abgleichen(); melden(); });
  if (!hoertZu) {
    hoertZu = true;
    // Seite wird verlassen oder eingefroren: abmelden. Kommt sie zurück (Seitenspeicher), wieder anmelden.
    addEventListener('pagehide', () => { if (live && getrackt) { getrackt = false; gesendet = ''; live.untrack(); } });
    addEventListener('pageshow', (e) => { if (e.persisted) abgleichen(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') abgleichen(); });
  }
}
let chatLauscher = null;
let spielLauscher = null;

/** Abmelden: Presence beenden, alles vergessen. */
export function stoppen() {
  chatLauscher?.();
  chatLauscher = null;
  spielLauscher?.();
  spielLauscher = null;
  if (live) { const k = live; live = null; k.untrack().catch(() => {}).finally(() => sb.removeChannel(k)); }
  verbunden = false;
  getrackt = false;
  gesendet = '';
  online = new Map();
  melden();
}
