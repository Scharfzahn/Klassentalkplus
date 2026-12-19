// Push-Mitteilungen (9d): Unterstützung prüfen, Gerät an- und abmelden, Einstellungen laden und speichern.
// Der Server schickt nur { titel, text, url, tag } – nie den Nachrichtentext. Der Service Worker (sw.js) zeigt die Mitteilung.
// Alles hier ist tolerant: fehlt Migration 0037 oder die Edge Function `push`, bleibt der Rest der App unberührt.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { pushAufrufen, sb } from './auth.js';

const istIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const alsApp = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

/** { ok: true } oder { ok: false, grund: 'ios-app' | 'nicht-unterstuetzt' }. Auf dem iPhone gibt es Push nur für die App auf dem Home-Bildschirm (iOS ab 16.4). */
export function unterstuetzung() {
  const da = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (da) return { ok: true, grund: null };
  return { ok: false, grund: istIos() && !alsApp() ? 'ios-app' : 'nicht-unterstuetzt' };
}
/** 'granted' | 'denied' | 'default' (oder 'default', wenn es Notification nicht gibt). */
export const berechtigung = () => ('Notification' in window ? Notification.permission : 'default');

/** Der Service Worker; wartet höchstens 4 Sekunden (ohne Service Worker würde `ready` ewig hängen und das Abmelden blockieren). */
function registrierung() {
  return Promise.race([navigator.serviceWorker.ready, new Promise((_, nein) => setTimeout(() => nein(new Error('Kein Service Worker.')), 4000))]);
}
/** Das Abo dieses Browsers (oder null). */
export async function abo() {
  if (!unterstuetzung().ok) return null;
  try { return await (await registrierung()).pushManager.getSubscription(); } catch { return null; }
}

const vonBase64url = (t) => {
  const b = atob(t.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (t.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};
/** Grobe Bezeichnung fürs Gerät („iPhone · Safari“), nur zur Anzeige in der Liste – keine Kennung. */
export function geraetName() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Gerät';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  return `${os} · ${br}`;
}

function rpcFehler(error) {
  if (error.code === 'PGRST202' || error.code === '42883' || error.code === '42P01') return new Error('Das geht erst mit Migration 0037.');
  return new Error('Das Gerät konnte nicht angemeldet werden.');
}
async function beimServerAnmelden(sub) {
  const j = sub.toJSON();
  const { error } = await sb.rpc('push_abonnieren', { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh ?? '', p_auth: j.keys?.auth ?? '', p_geraet: geraetName() });
  if (error) throw rpcFehler(error);
}

/** Mitteilungen auf diesem Gerät einschalten. Muss aus einem Tipp heraus aufgerufen werden (Berechtigungsfrage). */
export async function einschalten() {
  const u = unterstuetzung();
  if (!u.ok) throw new Error('Dieses Gerät kann keine Mitteilungen empfangen.');
  const erlaubnis = berechtigung() === 'granted' ? 'granted' : await Notification.requestPermission();
  if (erlaubnis !== 'granted') throw new Error(erlaubnis === 'denied' ? 'Mitteilungen sind für diese Seite blockiert. Erlaube sie in den Browser-Einstellungen.' : 'Ohne Erlaubnis gibt es keine Mitteilungen.');
  let publicKey;
  try { ({ publicKey } = await pushAufrufen({ aktion: 'schluessel' })); } catch (e) {
    // Gibt es die Edge Function `push` noch nicht, antwortet Supabase ohne eigene Fehlermeldung
    throw e.vomServer || e.message.startsWith('Keine Verbindung') ? e : new Error('Push ist noch nicht eingerichtet.');
  }
  const reg = await registrierung();
  const key = vonBase64url(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !gleicherSchluessel(sub, key)) { await sub.unsubscribe(); sub = null; } // Schlüssel hat sich geändert
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await beimServerAnmelden(sub);
}
function gleicherSchluessel(sub, key) {
  const a = sub.options?.applicationServerKey;
  if (!a) return true; // nicht prüfbar: behalten
  const x = new Uint8Array(a);
  return x.length === key.length && x.every((b, i) => b === key[i]);
}

/** Dieses Gerät abmelden: beim Server löschen, im Browser abbestellen. Wirft nur, wenn der Server nicht erreichbar war. */
export async function ausschalten() {
  const sub = await abo();
  if (!sub) return;
  const { error } = await sb.from('push_abos').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe().catch(() => {});
  if (error) throw new Error('Das Gerät konnte nicht abgemeldet werden.');
}
/** Beim Abmelden und Konto löschen: nichts darf scheitern oder aufhalten (das Abo soll nicht für die nächste Person auf dem Gerät weiterlaufen). */
export async function beimAbmelden() {
  try { await ausschalten(); } catch { /* egal */ }
}
/** Nach dem Anmelden: ist dieses Gerät schon eingeschaltet, dem aktuellen Konto zuordnen (und Schlüssel auffrischen). Still. */
export async function abgleichen() {
  try {
    if (berechtigung() !== 'granted') return;
    const sub = await abo();
    if (sub) await beimServerAnmelden(sub);
  } catch { /* Migration fehlt o. Ä.: nichts tun */ }
}

/** Test-Mitteilung an meine Geräte → { geraete, gesendet, abgelaufen }. */
export const testSenden = () => pushAufrufen({ aktion: 'test' });
/** Lässt den Schulplaner mir eine Mitteilung schicken (aus seiner eigenen App) → { geraete, gesendet, abgelaufen } (Geräte laut Schulplaner). */
export const schulplanerSenden = () => pushAufrufen({ aktion: 'schulplaner' });

/**
 * Meine Push-Einstellungen. Eigene, tolerant ladende Funktion: fehlt Migration 0037, ist da = false und alles andere funktioniert weiter.
 * → { da, erwaehnungen, ankuendigungen, kanaele: Set<Kanal-ID>, geraete: [{ endpoint, geraet }] }
 */
export async function laden(meId) {
  const leer = { da: false, erwaehnungen: true, ankuendigungen: true, kanaele: new Set(), geraete: [] };
  try {
    const [p, k, g] = await Promise.all([
      sb.from('profiles').select('push_erwaehnungen, push_ankuendigungen').eq('id', meId),
      sb.from('push_kanaele').select('channel_id'),
      sb.from('push_abos').select('endpoint, geraet'),
    ]);
    if (p.error || k.error || g.error || !p.data?.[0]) return leer;
    return {
      da: true,
      erwaehnungen: p.data[0].push_erwaehnungen !== false,
      ankuendigungen: p.data[0].push_ankuendigungen !== false,
      kanaele: new Set(k.data.map((r) => r.channel_id)),
      geraete: g.data,
    };
  } catch { return leer; }
}
/** push_erwaehnungen und/oder push_ankuendigungen speichern. */
export async function einstellungSetzen(meId, felder) {
  const { error } = await sb.from('profiles').update(felder).eq('id', meId);
  if (error) throw new Error('Speichern hat nicht geklappt.');
}
/** „Alle Nachrichten“ eines Kanals ein-/ausschalten. */
export async function kanalSetzen(kanalId, an) {
  const { error } = an ? await sb.from('push_kanaele').insert({ channel_id: kanalId }) : await sb.from('push_kanaele').delete().eq('channel_id', kanalId);
  if (error && !(an && error.code === '23505')) throw new Error('Speichern hat nicht geklappt.');
}
