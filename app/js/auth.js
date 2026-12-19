// Anmeldung über den Schulplaner ("Mit Schulplaner anmelden") und Konto-Funktionen.
// Ablauf: docs/login-schulplaner.md
// SPDX-License-Identifier: AGPL-3.0-or-later
import { cfg } from './config.js';
import { zufallsKennung } from './util.js';

const STATE_KEY = 'kf_state';

export const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
  // Der #-Teil gehört dem Schulplaner-Ausweis, nicht Supabase.
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  realtime: { params: { eventsPerSecond: 10 } },
});

/** Adresse dieser App (Ordner), dorthin schickt der Schulplaner zurück. */
function appAdresse() {
  return location.origin + location.pathname.replace(/[^/]*$/, '');
}

/** Weiter zum Schulplaner. Die Anfrage-Kennung (state) merken wir nur für diesen Tab. */
export function anmeldungStarten() {
  const state = zufallsKennung(24);
  sessionStorage.setItem(STATE_KEY, state);
  const url = new URL('/verbinden/klassentalk', cfg.schulplanerUrl);
  url.search = new URLSearchParams({ zurueck: appAdresse(), state, server: 'KlassenTalk+' }).toString();
  location.assign(url.toString());
}

/**
 * Kommt jemand vom Schulplaner zurück? Dann steht im #-Teil der Ausweis.
 * Der #-Teil wird sofort aus der Adresszeile entfernt. Gibt zurück:
 *   null                        – kein Rücksprung
 *   { abgebrochen: true }       – "Abbrechen" im Schulplaner
 *   { ausweis, state }          – zu prüfen
 *   { fehler }                  – Anfrage passt nicht zu dieser Sitzung
 */
export function rueckkehrLesen() {
  if (!location.hash || location.hash.length < 2) return null;
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('sp') && !p.has('sp_abbruch')) return null;
  history.replaceState(null, '', location.pathname + location.search);
  const erwartet = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY); // einmalig
  if (p.has('sp_abbruch')) return { abgebrochen: true };
  if (!erwartet || p.get('state') !== erwartet) {
    return { fehler: 'Die Anmeldung gehört nicht zu diesem Fenster. Bitte nochmal von vorn.' };
  }
  return { ausweis: p.get('sp'), state: erwartet };
}

async function funktion(name, body, token) {
  let r;
  try {
    r = await fetch(`${cfg.supabaseUrl}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: cfg.supabaseKey,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new Error('Keine Verbindung. Bitte Internet prüfen und nochmal versuchen.');
  }
  const daten = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(daten.fehler || 'Das hat nicht geklappt.'), { vomServer: !!daten.fehler });
  return daten;
}

/** Termine (/event): { aktion: 'stand', ids } oder { aktion: 'set', id, option, join } → { stand } */
export async function eventAufrufen(body) {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Nicht angemeldet.');
  return funktion('event', body, data.session.access_token);
}

/** Link-Vorschau: { url } → { vorschau: { titel, beschreibung, seite } | null } (holt die Funktion „linkvorschau“, nicht dein Gerät). */
export async function vorschauAufrufen(url) {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Nicht angemeldet.');
  return funktion('linkvorschau', { url }, data.session.access_token);
}

/** Slash-Befehl an die Bot-Funktion schicken → { ok, antwort? } (Fehler als Error mit lesbarer Meldung). */
export async function botAufrufen(kanalId, text) {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Nicht angemeldet.');
  return funktion('bot', { kanal_id: kanalId, text }, data.session.access_token);
}

/** Push (9d): { aktion: 'schluessel' } → { publicKey }, { aktion: 'test' } → { geraete, gesendet, abgelaufen } (Edge Function „push“). */
export async function pushAufrufen(body) {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Nicht angemeldet.');
  return funktion('push', body, data.session.access_token);
}

/** Ausweis gegen eine Supabase-Sitzung tauschen. */
export async function anmelden({ ausweis, state }) {
  const { token_hash, type } = await funktion('login', { ausweis, state });
  const { error } = await sb.auth.verifyOtp({ token_hash, type });
  if (error) throw new Error('Die Sitzung konnte nicht gestartet werden. Bitte nochmal anmelden.');
}

export async function abmelden() {
  await sb.auth.signOut();
}

/** Datenschutz: alles, was über mich gespeichert ist, als Datei. */
export async function datenExportieren() {
  const { data, error } = await sb.rpc('export_my_data');
  if (error) throw new Error('Der Export hat nicht geklappt.');
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'klassentalk-meine-daten.json' });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Datenschutz: Konto samt Nachrichten und Dateien löschen. */
export async function kontoLoeschen() {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Nicht angemeldet.');
  await funktion('delete-account', { bestaetigt: true }, data.session.access_token);
  await sb.auth.signOut({ scope: 'local' });
}
