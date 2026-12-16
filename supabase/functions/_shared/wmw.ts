// Brücke zu WerMachtWas (eigenes Supabase-Projekt): ruft dessen Funktionen bridge_event_* auf.
// Zugang: Edge-Function-Secret WMW_SECRET (gemeinsames Geheimnis); optional WMW_URL, WMW_KEY (Standard: WerMachtWas-Projekt),
// WMW_SERVER (Link-Name des Servers, Standard klasse8t), WMW_SEITE (Adresse der Seite, für den Link „Zur Liste“).
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface WmwConfig { url: string; key: string; secret: string; server: string; seite: string }

export class WmwFehler extends Error {
  status: number;
  constructor(message: string, status = 502) { super(message); this.status = status; }
}

export function wmwConfig(): WmwConfig {
  const g = (n: string) => Deno.env.get(n) ?? '';
  // URL und Publishable Key von WerMachtWas sind öffentlich (stehen auch in dessen index.html); nur WMW_SECRET ist geheim.
  const c = {
    url: g('WMW_URL') || 'https://ndfbdzylcuvedkxkigjo.supabase.co',
    key: g('WMW_KEY') || 'sb_publishable__p8wCd0JTOK4xg79BuE4Gw_P2IV5qV_',
    secret: g('WMW_SECRET'), server: g('WMW_SERVER') || 'klasse8t', seite: g('WMW_SEITE') || 'https://scharfzahn.github.io/WerMachtWas',
  };
  if (!c.url || !c.key || !c.secret) throw new WmwFehler('WerMachtWas ist noch nicht verbunden.', 503);
  return c;
}

/** Link zur Liste des Servers */
export const seitenLink = (c: WmwConfig) => `${c.seite.replace(/\/$/, '')}/${c.server}`;

// Meldungen aus WerMachtWas, die die Person lesen darf; alles andere wird allgemein beantwortet
const ERLAUBT = [/schon voll/, /Anzahl zwischen/, /Aufgabe nicht gefunden/, /gesperrt/, /Titel fehlt/, /bis zehn Aufgaben/, /Liste ist voll/, /Eintrag fehlt/, /Zu viele Einträge/, /Liste nicht gefunden/, /Eintrag nicht gefunden/];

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
