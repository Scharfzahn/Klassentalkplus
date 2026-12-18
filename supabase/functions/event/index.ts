// Edge Function "event": Termine (/event) mit WerMachtWas. Nur angemeldet (verify_jwt = true).
//   { aktion: 'stand', ids: [<Nachricht-ID>, …] }                  → { stand: { <ID>: { items: { <Aufgabe>: [{ name, verified, ich }] }, geloescht } } }
//   { aktion: 'set', id: <Nachricht-ID>, option: 0, join: true }   → { stand: { <ID>: … } }  (ein-/austragen)
// Eintragliste (/event ohne Aufgaben, payload.liste): Stand { geloescht, liste: true, eintraege: [{ id, what, name, verified, ich }] }
//   { aktion: 'add', id: <Nachricht-ID>, text: 'Kuchen' }          → { stand }  (eigenen Eintrag anlegen)
//   { aktion: 'remove', id: <Nachricht-ID>, eintrag: <Eintrag-ID> } → { stand }  (eigenen Eintrag löschen)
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
    const ids: string[] = ['set', 'add', 'remove'].includes(body.aktion) ? [String(body.id)] : (Array.isArray(body.ids) ? body.ids.map(String).slice(0, 20) : []);
    if (!ids.length || ids.some((i) => !UUID.test(i))) return json(req, 400, { fehler: 'Ungültige Anfrage.' });

    // Nur Termine in Kanälen, die ich lesen darf
    const { data: msgs } = await admin.from('messages').select('id, channel_id, payload, deleted_at').in('id', ids).eq('kind', 'poll');
    const { data: kanaele } = await admin.from('channels').select('id, min_read_role');
    const mindest = new Map((kanaele ?? []).map((k: any) => [k.id, k.min_read_role]));
    const termine = (msgs ?? []).filter((m: any) => m.payload?.event && m.payload?.wmw?.list_id
      && RANG[ich.role as keyof typeof RANG] >= RANG[(mindest.get(m.channel_id) ?? 'admin') as keyof typeof RANG]);
    if (!termine.length) return json(req, 404, { fehler: 'Termin nicht gefunden.' });

    const c = wmwConfig();
    // +3 Aura fürs Eintragen (Migration 0033), je Person und Termin nur einmal; fehlt die Tabelle, passiert nichts
    let aura = 0;
    const belohnen = async (mid: string) => {
      const { data, error } = await admin.from('aura_belohnungen')
        .upsert({ profile_id: ich.id, art: 'event', bezug: mid, menge: 3 }, { onConflict: 'profile_id,art,bezug', ignoreDuplicates: true }).select('id');
      if (!error && data?.length) aura = 3;
    };
    if (body.aktion === 'set') {
      const m: any = termine[0];
      const opt = Number(body.option);
      const item = Number.isInteger(opt) ? m.payload.wmw.items?.[opt] : null;
      if (!item || m.deleted_at) return json(req, 400, { fehler: 'Aufgabe nicht gefunden.' });
      await wmwRpc(c, 'bridge_event_set', { p_item: item, p_sub: ich.sp_id, p_name: ich.display_name, p_join: body.join === true });
      if (body.join === true) await belohnen(m.id);
    } else if (body.aktion === 'add' || body.aktion === 'remove') {
      const m: any = termine[0];
      if (!m.payload.liste || m.deleted_at) return json(req, 400, { fehler: 'Das ist keine Eintragliste.' });
      if (body.aktion === 'add') {
        const text = String(body.text ?? '').replace(/\s+/g, ' ').trim();
        if (!text) return json(req, 400, { fehler: 'Bitte schreib etwas auf.' });
        if (text.length > 100) return json(req, 400, { fehler: 'Der Eintrag ist zu lang (höchstens 100 Zeichen).' });
        await wmwRpc(c, 'bridge_list_add', { p_list: m.payload.wmw.list_id, p_sub: ich.sp_id, p_name: ich.display_name, p_what: text });
        await belohnen(m.id);
      } else {
        if (!UUID.test(String(body.eintrag))) return json(req, 400, { fehler: 'Ungültige Anfrage.' });
        await wmwRpc(c, 'bridge_list_remove', { p_item: String(body.eintrag), p_sub: ich.sp_id });
      }
    } else if (body.aktion !== 'stand') {
      return json(req, 400, { fehler: 'Ungültige Anfrage.' });
    }

    const meine = uidVon(ich.sp_id);
    const stand: Record<string, unknown> = {};
    // Mit Aufgaben (Unterlisten) und Eintraglisten kommen aus verschiedenen Funktionen
    const aufgaben = (termine as any[]).filter((m) => !m.payload.liste);
    const eintraglisten = (termine as any[]).filter((m) => m.payload.liste);
    const listen: any[] = aufgaben.length ? await wmwRpc(c, 'bridge_event_state', { p_lists: aufgaben.map((m: any) => m.payload.wmw.list_id) }) : [];
    const eintraege: any[] = eintraglisten.length ? await wmwRpc(c, 'bridge_list_state', { p_lists: eintraglisten.map((m: any) => m.payload.wmw.list_id) }) : [];
    for (const m of eintraglisten) {
      const l = eintraege.find((x) => x.id === m.payload.wmw.list_id);
      stand[m.id] = !l ? { geloescht: true, liste: true, eintraege: [] } : {
        geloescht: !!l.deleted, liste: true,
        eintraege: l.items.map((i: any) => ({ id: i.id, what: i.what, name: i.name, verified: !!i.verified, ich: i.uid === meine })),
      };
    }
    for (const m of aufgaben as any[]) {
      const l = listen.find((x) => x.id === m.payload.wmw.list_id);
      if (!l) { stand[m.id] = { geloescht: true, items: {} }; continue; }
      const items: Record<string, unknown> = {};
      for (const i of l.items) items[i.id] = i.signups.map((s: any) => ({ name: s.name, verified: !!s.verified, ich: s.uid === meine }));
      stand[m.id] = { geloescht: !!l.deleted, items };
    }
    return json(req, 200, { stand, aura });
  } catch (e) {
    if (e instanceof WmwFehler) return json(req, e.status, { fehler: e.message });
    console.error('event:', (e as Error)?.message ?? e);
    return json(req, 500, { fehler: 'Das hat nicht geklappt.' });
  }
});
