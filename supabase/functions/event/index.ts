// Edge Function "event": Termine (/event) mit WerMachtWas. Nur angemeldet (verify_jwt = true).
//   { aktion: 'stand', ids: [<Nachricht-ID>, …] }                  → { stand: { <ID>: { items: { <Aufgabe>: [{ name, verified, ich }] }, geloescht } } }
//   { aktion: 'set', id: <Nachricht-ID>, option: 0, join: true }   → { stand: { <ID>: … } }  (ein-/austragen)
// Eingetragen wird mit der Schulplaner-Kennung der Person, in WerMachtWas erscheint sie dadurch verifiziert (✓).
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, herkunftOk, json, kleinesJson } from '../_shared/http.ts';
import { WmwFehler, wmwConfig, wmwRpc } from '../_shared/wmw.ts';

const RANG = { member: 1, moderator: 2, admin: 3 } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uidVon = (sub: string) => `sp:${sub.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60)}`; // wie _bridge_uid in WerMachtWas

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { fehler: 'Nur POST.' });
  if (!herkunftOk(req)) return json(req, 403, { fehler: 'Nicht erlaubt.' });
  const body = await kleinesJson(req);
  if (!body) return json(req, 400, { fehler: 'Ungültige Anfrage.' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: u, error } = await admin.auth.getUser(token);
  if (error || !u.user) return json(req, 401, { fehler: 'Nicht angemeldet.' });
  const { data: ich } = await admin.from('profiles').select('id, display_name, role, sp_id').eq('id', u.user.id).maybeSingle();
  if (!ich) return json(req, 403, { fehler: 'Nicht erlaubt.' });

  try {
    const ids: string[] = body.aktion === 'set' ? [String(body.id)] : (Array.isArray(body.ids) ? body.ids.map(String).slice(0, 20) : []);
    if (!ids.length || ids.some((i) => !UUID.test(i))) return json(req, 400, { fehler: 'Ungültige Anfrage.' });

    // Nur Termine in Kanälen, die ich lesen darf
    const { data: msgs } = await admin.from('messages').select('id, channel_id, payload, deleted_at').in('id', ids).eq('kind', 'poll');
    const { data: kanaele } = await admin.from('channels').select('id, min_read_role');
    const mindest = new Map((kanaele ?? []).map((k: any) => [k.id, k.min_read_role]));
    const termine = (msgs ?? []).filter((m: any) => m.payload?.event && m.payload?.wmw?.list_id
      && RANG[ich.role as keyof typeof RANG] >= RANG[(mindest.get(m.channel_id) ?? 'admin') as keyof typeof RANG]);
    if (!termine.length) return json(req, 404, { fehler: 'Termin nicht gefunden.' });

    const c = wmwConfig();
    if (body.aktion === 'set') {
      const m: any = termine[0];
      const opt = Number(body.option);
      const item = Number.isInteger(opt) ? m.payload.wmw.items?.[opt] : null;
      if (!item || m.deleted_at) return json(req, 400, { fehler: 'Aufgabe nicht gefunden.' });
      await wmwRpc(c, 'bridge_event_set', { p_item: item, p_sub: ich.sp_id, p_name: ich.display_name, p_join: body.join === true });
    } else if (body.aktion !== 'stand') {
      return json(req, 400, { fehler: 'Ungültige Anfrage.' });
    }

    const listen: any[] = await wmwRpc(c, 'bridge_event_state', { p_lists: termine.map((m: any) => m.payload.wmw.list_id) });
    const meine = uidVon(ich.sp_id);
    const stand: Record<string, unknown> = {};
    for (const m of termine as any[]) {
      const l = listen.find((x) => x.id === m.payload.wmw.list_id);
      if (!l) { stand[m.id] = { geloescht: true, items: {} }; continue; }
      const items: Record<string, unknown> = {};
      for (const i of l.items) items[i.id] = i.signups.map((s: any) => ({ name: s.name, verified: !!s.verified, ich: s.uid === meine }));
      stand[m.id] = { geloescht: !!l.deleted, items };
    }
    return json(req, 200, { stand });
  } catch (e) {
    if (e instanceof WmwFehler) return json(req, e.status, { fehler: e.message });
    console.error('event:', (e as Error)?.message ?? e);
    return json(req, 500, { fehler: 'Das hat nicht geklappt.' });
  }
});
