// Nachgebautes Supabase für die Browser-Tests: Anmeldung, ein Stück PostgREST (profiles, channels,
// messages, ein paar RPCs) und Realtime (Phoenix-WebSocket). Alles im Speicher, nichts verlässt den Rechner.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { randomUUID } from 'node:crypto';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const jwt = (sub) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;

export function neuesBackend({ ich, leute, kanaele, nachrichten = [], loginFehler = null }) {
  const b = {
    ich, leute, kanaele, nachrichten, aufrufe: { login: null, verify: null, markRead: [], geloescht: [], eingefuegt: [] },
    loginFehler, sockets: new Set(), ungelesen: {},
    /** Echtzeit-Ereignis an alle verbundenen Browser schicken */
    push(tabelle, art, satz, alt = null) {
      for (const s of b.sockets) s.senden(tabelle, art, satz, alt);
    },
    /** Eine Nachricht "von jemand anderem" einfügen und live melden */
    fremdeNachricht(m) {
      const satz = { id: randomUUID(), kind: 'text', bot_slug: null, reply_to: null, edited_at: null, deleted_at: null, deleted_by: null, created_at: new Date().toISOString(), ...m };
      b.nachrichten.push(satz);
      b.push('messages', 'INSERT', satz);
      return satz;
    },
  };
  return b;
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

function filtern(zeilen, params) {
  let r = zeilen;
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    const [op, ...rest] = v.split('.');
    const wert = rest.join('.');
    if (op === 'eq') r = r.filter((z) => String(z[k]) === wert);
    else if (op === 'lt') r = r.filter((z) => z[k] < wert);
    else if (op === 'gt') r = r.filter((z) => z[k] > wert);
    else if (op === 'in') { const ids = wert.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')); r = r.filter((z) => ids.includes(String(z[k]))); }
  }
  const order = params.get('order');
  if (order) {
    const [feld, richtung] = order.split('.');
    r = [...r].sort((a, c) => (a[feld] < c[feld] ? -1 : a[feld] > c[feld] ? 1 : 0) * (richtung === 'desc' ? -1 : 1));
  }
  if (params.get('limit')) r = r.slice(0, Number(params.get('limit')));
  return r;
}

const spalten = (zeile, auswahl) => {
  if (!auswahl || auswahl === '*') return zeile;
  return Object.fromEntries(auswahl.split(',').map((s) => s.trim()).map((k) => [k, zeile[k] ?? null]));
};

export async function installieren(ctx, sbHost, b) {
  // ---------------- HTTP
  await ctx.route(`https://${sbHost}/**`, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const json = (status, body, extra = {}) => route.fulfill({ status, contentType: 'application/json', headers: { ...cors, ...extra }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });

    if (u.pathname === '/functions/v1/login') {
      b.aufrufe.login = req.postDataJSON();
      return b.loginFehler ? json(401, { fehler: b.loginFehler }) : json(200, { token_hash: 'HASH', type: 'magiclink', name: b.ich.display_name });
    }
    if (u.pathname === '/auth/v1/verify') {
      b.aufrufe.verify = req.postDataJSON();
      const user = { id: b.ich.id, aud: 'authenticated', role: 'authenticated', email: 'x@klassentalk.invalid', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
      return json(200, { access_token: jwt(b.ich.id), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
    }
    if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });

    const einzeln = (req.headers().accept ?? '').includes('vnd.pgrst.object');
    const antwort = (zeilen) => (einzeln ? (zeilen.length === 1 ? json(200, zeilen[0]) : json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' })) : json(200, zeilen));
    const auswahl = u.searchParams.get('select');

    if (u.pathname === '/rest/v1/profiles' && req.method() === 'GET') return antwort(filtern(b.leute, u.searchParams).map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/channels' && req.method() === 'GET') return antwort(filtern(b.kanaele, u.searchParams).map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/messages') {
      if (req.method() === 'GET') return antwort(filtern(b.nachrichten, u.searchParams).map((z) => spalten(z, auswahl)));
      if (req.method() === 'POST') {
        const neu = req.postDataJSON();
        const kanal = b.kanaele.find((k) => k.id === neu.channel_id);
        const rang = { member: 1, moderator: 2, admin: 3 };
        if (!kanal || rang[b.ich.role] < rang[kanal.min_write_role]) return json(403, { code: '42501', message: 'new row violates row-level security policy for table "messages"' });
        const satz = { id: randomUUID(), author_id: b.ich.id, bot_slug: null, reply_to: null, edited_at: null, deleted_at: null, deleted_by: null, created_at: new Date().toISOString(), ...neu };
        b.nachrichten.push(satz);
        b.aufrufe.eingefuegt.push(satz);
        b.push('messages', 'INSERT', satz);
        return json(201, spalten(satz, auswahl));
      }
      if (req.method() === 'PATCH') {
        const ziele = filtern(b.nachrichten, u.searchParams);
        Object.assign(ziele[0], req.postDataJSON(), { edited_at: new Date().toISOString() });
        b.push('messages', 'UPDATE', ziele[0]);
        return antwort(ziele.map((z) => spalten(z, auswahl)));
      }
    }
    if (u.pathname === '/rest/v1/rpc/unread_counts') return json(200, Object.entries(b.ungelesen).map(([channel_id, unread]) => ({ channel_id, unread })));
    if (u.pathname === '/rest/v1/rpc/mark_read') { b.aufrufe.markRead.push(req.postDataJSON()); return json(200, null); }
    if (u.pathname === '/rest/v1/rpc/delete_message') {
      const { mid } = req.postDataJSON();
      const m = b.nachrichten.find((x) => x.id === mid);
      b.aufrufe.geloescht.push(mid);
      if (m) { Object.assign(m, { body: null, deleted_at: new Date().toISOString(), deleted_by: b.ich.id }); b.push('messages', 'UPDATE', m); }
      return json(200, null);
    }
    return json(404, { message: `nicht nachgebaut: ${req.method()} ${u.pathname}` });
  });

  // ---------------- Realtime (Phoenix-Protokoll, Version 2: [join_ref, ref, topic, event, payload])
  await ctx.routeWebSocket(new RegExp(`^wss://${sbHost.replace(/\./g, '\\.')}/realtime/`), (ws) => {
    const verbindung = { ids: new Map(), joinRef: null, topic: null };
    verbindung.senden = (tabelle, art, satz, alt) => {
      for (const [tab, id] of verbindung.ids) {
        if (tab !== tabelle) continue;
        ws.send(JSON.stringify([null, null, verbindung.topic, 'postgres_changes', {
          ids: [id],
          data: { schema: 'public', table: tabelle, commit_timestamp: new Date().toISOString(), type: art, record: satz, old_record: alt ?? {}, columns: [], errors: null },
        }]));
      }
    };
    b.sockets.add(verbindung);
    ws.onClose(() => b.sockets.delete(verbindung));
    ws.onMessage((roh) => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(String(roh));
      const antworte = (response = {}) => ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
      if (event === 'phx_join') {
        verbindung.topic = topic;
        verbindung.joinRef = joinRef;
        const aenderungen = payload?.config?.postgres_changes ?? [];
        const liste = aenderungen.map((c, i) => { verbindung.ids.set(`${c.table}#${i}`, 1000 + i); return { id: 1000 + i, event: c.event, schema: c.schema, table: c.table }; });
        // Tabelle → Kennung (mehrere Abos je Tabelle sind hier nicht nötig)
        verbindung.ids = new Map(liste.map((c) => [c.table, c.id]));
        antworte({ postgres_changes: liste });
      } else if (event === 'heartbeat' || event === 'access_token' || event === 'phx_leave') antworte();
    });
  });
}
