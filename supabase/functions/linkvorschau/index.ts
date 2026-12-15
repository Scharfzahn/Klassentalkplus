// Edge Function "linkvorschau": holt Titel und Beschreibung einer öffentlichen Webseite für die Vorschau-Karte im Chat.
// Nur angemeldet (verify_jwt = true). Body: { "url": "https://…" } → { vorschau: { titel, beschreibung, seite } | null }
// Schutz: nur http/https auf Standardports, nur öffentliche Adressen (DNS wird geprüft, Weiterleitungen einzeln), höchstens 3 Weiterleitungen,
// 5 Sekunden, höchstens 256 KB, nur HTML; kein Cookie, keine Zugangsdaten. Bilder werden nicht geladen oder weitergereicht.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, herkunftOk, json, kleinesJson } from '../_shared/http.ts';
import { ipGesperrt, metaLesen, urlPruefen } from '../_shared/vorschau.ts';

const MAX_BYTES = 256 * 1024;
const MAX_SPRUENGE = 3;
const TEMPO_MAX = 30;           // Abfragen je Person …
const TEMPO_MS = 60_000;        // … pro Minute (je laufender Instanz)
const tempo = new Map<string, number[]>();

/** Der Name muss auf lauter öffentliche Adressen zeigen (A und AAAA); sonst nicht abrufen. */
async function oeffentlich(host: string): Promise<boolean> {
  const adressen: string[] = [];
  for (const art of ['A', 'AAAA'] as const) {
    try { adressen.push(...await Deno.resolveDns(host, art)); } catch { /* keine Einträge dieser Art */ }
  }
  return adressen.length > 0 && adressen.every((ip) => !ipGesperrt(ip));
}

async function holen(start: URL): Promise<string | null> {
  let u = start;
  for (let i = 0; i <= MAX_SPRUENGE; i++) {
    if (!(await oeffentlich(u.hostname))) return null;
    const r = await fetch(u, {
      redirect: 'manual', signal: AbortSignal.timeout(5000), credentials: 'omit',
      headers: { 'User-Agent': 'KlassenTalkPlus-Linkvorschau', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'de,en;q=0.5' },
    });
    if (r.status >= 300 && r.status < 400) {
      const ziel = r.headers.get('location');
      await r.body?.cancel();
      let n: URL | null = null;
      try { n = ziel ? urlPruefen(new URL(ziel, u).href) : null; } catch { n = null; }
      if (!n) return null;
      u = n;
      continue;
    }
    if (!r.ok || !/^(text\/html|application\/xhtml\+xml)/i.test(r.headers.get('content-type') ?? '')) { await r.body?.cancel(); return null; }
    const charset = /charset=["']?([\w-]+)/i.exec(r.headers.get('content-type') ?? '')?.[1] ?? 'utf-8';
    const leser = r.body!.getReader();
    const teile: Uint8Array[] = [];
    let summe = 0;
    while (summe < MAX_BYTES) {
      const { done, value } = await leser.read();
      if (done) break;
      teile.push(value);
      summe += value.length;
    }
    await leser.cancel().catch(() => {});
    const alle = new Uint8Array(summe);
    let pos = 0;
    for (const t of teile) { alle.set(t, pos); pos += t.length; }
    try { return new TextDecoder(charset).decode(alle); } catch { return new TextDecoder('utf-8').decode(alle); }
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { fehler: 'Nur POST.' });
  if (!herkunftOk(req)) return json(req, 403, { fehler: 'Nicht erlaubt.' });
  const body = await kleinesJson(req);
  const url = typeof body?.url === 'string' ? urlPruefen(body.url) : null;
  if (!url) return json(req, 400, { fehler: 'Ungültige Adresse.' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u, error } = await admin.auth.getUser(token);
  if (error || !u.user) return json(req, 401, { fehler: 'Nicht angemeldet.' });
  const { data: ich } = await admin.from('profiles').select('id').eq('id', u.user.id).maybeSingle();
  if (!ich) return json(req, 403, { fehler: 'Nicht erlaubt.' });

  const jetzt = Date.now();
  const zeiten = (tempo.get(ich.id) ?? []).filter((t) => jetzt - t < TEMPO_MS);
  if (zeiten.length >= TEMPO_MAX) return json(req, 429, { fehler: 'Zu schnell – bitte kurz warten.' });
  zeiten.push(jetzt);
  tempo.set(ich.id, zeiten);

  try {
    const html = await holen(url);
    return json(req, 200, { vorschau: html ? metaLesen(html) : null });
  } catch {
    return json(req, 200, { vorschau: null }); // Seite nicht erreichbar: einfach keine Vorschau
  }
});
