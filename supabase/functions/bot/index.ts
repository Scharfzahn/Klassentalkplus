// Edge Function "bot": führt Slash-Befehle aus (/würfel, /umfrage, /mute, /sticker, /hilfe).
// Aufruf nur angemeldet (verify_jwt = true). Body: { "kanal_id": "<uuid>", "text": "/würfel 20" }
// Antwort: { ok: true, antwort?: "Text nur für dich" } oder { fehler: "…" }
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createClient } from 'npm:@supabase/supabase-js@2';
import { BefehlFehler } from '../_shared/befehle.ts';
import { BotFehler, ausfuehren, type BotDb, type PersonMitStumm } from '../_shared/bot.ts';
import { WmwFehler, seitenLink, wmwConfig, wmwRpc } from '../_shared/wmw.ts';
import { corsHeaders, herkunftOk, json, kleinesJson } from '../_shared/http.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { fehler: 'Nur POST.' });
  if (!herkunftOk(req)) return json(req, 403, { fehler: 'Nicht erlaubt.' });

  const body = await kleinesJson(req);
  if (!body || typeof body.text !== 'string' || typeof body.kanal_id !== 'string' || !UUID.test(body.kanal_id)) {
    return json(req, 400, { fehler: 'Ungültige Anfrage.' });
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u, error } = await admin.auth.getUser(token);
  if (error || !u.user) return json(req, 401, { fehler: 'Nicht angemeldet.' });

  const PERSON = 'id, display_name, role, muted_until';
  const db: BotDb = {
    bots: async () => (await admin.from('bots').select('slug, display_name, command, aliases, description, usage, function_name, min_role, enabled')).data ?? [],
    person: async (id) => ((await admin.from('profiles').select(PERSON).eq('id', id).maybeSingle()).data as PersonMitStumm | null),
    alleLeute: async () => ((await admin.from('profiles').select(PERSON).limit(500)).data ?? []) as PersonMitStumm[],
    kanal: async (id) => (await admin.from('channels').select('id, name, min_read_role, min_write_role').eq('id', id).maybeSingle()).data,
    botNachrichtenSeit: async (uid, seit) => (await admin.from('messages').select('id', { count: 'exact', head: true })
      .not('bot_slug', 'is', null).eq('payload->>by', uid).gt('created_at', seit.toISOString())).count ?? 0,
    nachrichtEinfuegen: async (m) => { const r = await admin.from('messages').insert(m); if (r.error) throw r.error; },
    stummSetzen: async (zielId, bis, vonId) => {
      const r = await admin.from('profiles').update({ muted_until: bis?.toISOString() ?? null, muted_by: bis ? vonId : null }).eq('id', zielId);
      if (r.error) throw r.error;
    },
    eintragliste: async (t) => {
      const c = wmwConfig();
      const r = await wmwRpc(c, 'bridge_list_create', { p_server: c.server, p_title: t.titel, p_date: t.datumIso });
      return { list_id: r.list_id, url: seitenLink(c) };
    },
    termin: async (t) => {
      const c = wmwConfig();
      const r = await wmwRpc(c, 'bridge_event_create', { p_server: c.server, p_title: t.titel, p_date: t.datumIso, p_tasks: t.aufgaben.map((a) => ({ what: a.what, capacity: a.capacity })) });
      return { list_id: r.list_id, items: r.items, url: seitenLink(c) };
    },
    einstellung: async (key) => (await admin.from('app_settings').select('value').eq('key', key).maybeSingle()).data?.value ?? null,
    einstellungSetzen: async (key, value, vonId) => {
      const r = await admin.from('app_settings').upsert({ key, value, updated_by: vonId, updated_at: new Date().toISOString() });
      if (r.error) throw r.error;
    },
  };

  try {
    const ergebnis = await ausfuehren(db, { userId: u.user.id, kanalId: body.kanal_id, text: body.text });
    return json(req, 200, { ok: true, ...(ergebnis.antwort ? { antwort: ergebnis.antwort } : {}) });
  } catch (e) {
    if (e instanceof BotFehler) return json(req, e.status, { fehler: e.message });
    if (e instanceof WmwFehler) return json(req, e.status, { fehler: e.message });
    if (e instanceof BefehlFehler) return json(req, 400, { fehler: e.message });
    console.error('bot:', (e as Error)?.message ?? e);
    return json(req, 500, { fehler: 'Das hat nicht geklappt.' });
  }
});
