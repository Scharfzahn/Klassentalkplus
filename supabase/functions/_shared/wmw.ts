// Brücke zu WerMachtWas (eigenes Supabase-Projekt): ruft dessen Funktionen bridge_event_* auf.
// Zugang steht in Edge-Function-Secrets: WMW_URL, WMW_KEY (Publishable Key), WMW_SECRET (gemeinsames Geheimnis),
// WMW_SERVER (Link-Name des Servers, Standard klasse8t), WMW_SEITE (Adresse der Seite, für den Link „Zur Liste“).
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface WmwConfig { url: string; key: string; secret: string; server: string; seite: string }

export class WmwFehler extends Error {
  status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}

export function wmwConfig(): WmwConfig {
  const g = (n: string) => Deno.env.get(n) ?? '';
  const c = { url: g('WMW_URL'), key: g('WMW_KEY'), secret: g('WMW_SECRET'), server: g('WMW_SERVER') || 'klasse8t', seite: g('WMW_SEITE') || 'https://scharfzahn.github.io/WerMachtWas' };
  if (!c.url || !c.key || !c.secret) throw new WmwFehler('WerMachtWas ist noch nicht verbunden.', 503);
  return c;
}

/** Link zur Liste des Servers */
export const seitenLink = (c: WmwConfig) => `${c.seite.replace(/\/$/, '')}/${c.server}`;

// Meldungen aus WerMachtWas, die die Person lesen darf; alles andere wird allgemein beantwortet
const ERLAUBT = [/schon voll/, /Anzahl zwischen/, /Aufgabe nicht gefunden/, /gesperrt/, /Titel fehlt/, /bis zehn Aufgaben/];

export async function wmwRpc(c: WmwConfig, name: string, args: Record<string, unknown>): Promise<any> {
  let r: Response;
  try {
    r = await fetch(`${c.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { apikey: c.key, Authorization: `Bearer ${c.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_key: c.secret, ...args }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new WmwFehler('WerMachtWas antwortet gerade nicht. Bitte später nochmal.');
  }
  const text = await r.text();
  let daten: any = null;
  try { daten = JSON.parse(text); } catch { /* leer */ }
  if (!r.ok) {
    const m = String(daten?.message ?? '');
    console.error('wmw', name, r.status, m);
    throw new WmwFehler(ERLAUBT.some((re) => re.test(m)) ? m : 'WerMachtWas hat das nicht angenommen.', r.status === 400 ? 400 : 502);
  }
  return daten;
}
