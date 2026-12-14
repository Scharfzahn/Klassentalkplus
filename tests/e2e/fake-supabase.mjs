// Nachgebautes Supabase für die Browser-Tests: Anmeldung, ein Stück PostgREST (profiles, channels,
// messages, ein paar RPCs) und Realtime (Phoenix-WebSocket). Alles im Speicher, nichts verlässt den Rechner.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { randomUUID } from 'node:crypto';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export const jwt = (sub) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;

export function neuesBackend({ ich, leute, kanaele, nachrichten = [], loginFehler = null }) {
  const b = {
    ich, leute, kanaele, nachrichten, aufrufe: { login: null, verify: null, markRead: [], geloescht: [], eingefuegt: [], kanal: [], rollen: [], stumm: [], profil: [], track: [], leser: [] },
    loginFehler, sockets: new Set(), ungelesen: {},
    lesezeiger: [],        // channel_reads: { channel_id, user_id, last_read_at }
    nachrichtGelesen: [],  // message_reads: { message_id, user_id, read_at }
    praesenz: new Map(),   // Realtime-Presence: Topic → Map(Schlüssel → metas)
    praesenzRef: 0,
    /** Echtzeit-Ereignis an alle verbundenen Browser schicken */
    push(tabelle, art, satz, alt = null) {
      for (const s of b.sockets) s.senden(tabelle, art, satz, alt);
    },
    // ---- Presence: wer ist gerade verbunden? (flüchtig wie in Supabase Realtime, nichts davon landet in Tabellen)
    praesenzSetzen(topic, key, meta = { da: true }) {
      const st = b.praesenz.get(topic) ?? new Map();
      b.praesenz.set(topic, st);
      const metas = [{ phx_ref: String(++b.praesenzRef), ...meta }];
      st.set(key, metas);
      b.praesenzDiff(topic, { joins: { [key]: { metas } }, leaves: {} });
    },
    praesenzEntfernen(topic, key) {
      const st = b.praesenz.get(topic);
      if (!st?.has(key)) return;
      const metas = st.get(key);
      st.delete(key);
      b.praesenzDiff(topic, { joins: {}, leaves: { [key]: { metas } } });
    },
    praesenzDiff(topic, diff) {
      for (const s of b.sockets) s.praesenzSenden(topic, 'presence_diff', diff);
    },
    /** Wer ist per Presence da? (Schlüssel) */
    praesenzSchluessel: (topic = PRESENCE_TOPIC) => [...(b.praesenz.get(topic)?.keys() ?? [])],
    fremdOnline: (id) => b.praesenzSetzen(PRESENCE_TOPIC, id),
    fremdOffline: (id) => b.praesenzEntfernen(PRESENCE_TOPIC, id),
    /** Alle Realtime-Verbindungen kappen (die App verbindet sich selbst wieder) */
    trennen() { for (const s of [...b.sockets]) s.schliessen(); },
    /** Profil einer Person ändern und live melden */
    profilAendern(id, felder) {
      const p = b.leute.find((x) => x.id === id);
      Object.assign(p, felder);
      b.push('profiles', 'UPDATE', p);
    },
    // ---- Lesebestätigungen (RLS nachgebaut: channel_reads nur eigene + die von Personen, die teilen)
    teilt: (id) => b.leute.find((p) => p.id === id)?.share_read_receipts !== false,
    sichtbarLesezeiger: () => b.lesezeiger.filter((z) => z.user_id === b.ich.id || b.teilt(z.user_id)),
    /** Person `userId` liest den Kanal bis `bis` (wie die Funktion mark_read) – und die Welt erfährt es */
    markRead(userId, cid, bis = new Date().toISOString()) {
      const bisT = new Date(Math.min(new Date(bis), Date.now())).toISOString();
      let z = b.lesezeiger.find((x) => x.channel_id === cid && x.user_id === userId);
      const neu = !z;
      if (!z) { z = { channel_id: cid, user_id: userId, last_read_at: bisT }; b.lesezeiger.push(z); }
      else if (bisT > z.last_read_at) z.last_read_at = bisT;
      if (neu || bisT >= z.last_read_at) {
        if (userId === b.ich.id || b.teilt(userId)) b.push('channel_reads', neu ? 'INSERT' : 'UPDATE', z);
      }
      if (b.kanaele.find((k) => k.id === cid)?.is_announcement) {
        for (const m of b.nachrichten) {
          if (m.channel_id !== cid || m.created_at > bisT || m.deleted_at || m.author_id === userId) continue;
          if (b.nachrichtGelesen.some((r) => r.message_id === m.id && r.user_id === userId)) continue;
          const r = { message_id: m.id, user_id: userId, read_at: new Date().toISOString() };
          b.nachrichtGelesen.push(r);
          if (userId === b.ich.id || b.ich.role !== 'member' || m.author_id === b.ich.id) b.push('message_reads', 'INSERT', r);
        }
      }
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

export const PRESENCE_TOPIC = 'realtime:klassentalk-presence';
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
    if (u.pathname === '/rest/v1/profiles' && req.method() === 'PATCH') {
      const aenderung = req.postDataJSON();
      b.aufrufe.profil.push({ filter: Object.fromEntries(u.searchParams), daten: aenderung });
      if (b.profilFehler) return json(500, { message: 'Test: Datenbank nicht erreichbar' });
      // Spaltenrechte: nur status_manual und share_read_receipts; Zeilenrecht: nur die eigene
      if (Object.keys(aenderung).some((k) => !['status_manual', 'share_read_receipts'].includes(k))) return json(403, { code: '42501', message: 'permission denied for table profiles' });
      const ziele = filtern(b.leute, u.searchParams).filter((p) => p.id === b.ich.id);
      for (const z of ziele) { Object.assign(z, aenderung); b.push('profiles', 'UPDATE', z); }
      return route.fulfill({ status: 204, headers: cors });
    }
    if (u.pathname === '/rest/v1/channel_reads' && req.method() === 'GET') return antwort(filtern(b.sichtbarLesezeiger(), u.searchParams).map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/channels' && req.method() === 'GET') return antwort(filtern(b.kanaele, u.searchParams).map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/channels' && req.method() !== 'GET') {
      const rang = { member: 1, moderator: 2, admin: 3 };
      if (b.ich.role !== 'admin') return json(403, { code: '42501', message: 'new row violates row-level security policy for table "channels"' });
      const pruefen = (k) => (!/^[a-z0-9äöüß_-]{1,30}$/.test(k.name) || rang[k.min_write_role] < rang[k.min_read_role]
        ? json(400, { code: '23514', message: 'new row for relation "channels" violates check constraint' })
        : b.kanaele.some((x) => x.name === k.name && x.id !== k.id) ? json(409, { code: '23505', message: 'duplicate key value violates unique constraint "channels_name_key"' }) : null);
      if (req.method() === 'POST') {
        const satz = { id: randomUUID(), topic: null, is_announcement: false, min_read_role: 'member', min_write_role: 'member', position: 0, ...req.postDataJSON() };
        const fehler = pruefen(satz);
        if (fehler) return fehler;
        b.kanaele.push(satz);
        b.aufrufe.kanal.push(['POST', satz]);
        b.push('channels', 'INSERT', satz);
        return json(201, spalten(satz, auswahl));
      }
      const ziele = filtern(b.kanaele, u.searchParams);
      if (req.method() === 'PATCH') {
        const aenderung = req.postDataJSON();
        for (const z of ziele) {
          const fehler = pruefen({ ...z, ...aenderung });
          if (fehler) return fehler;
          Object.assign(z, aenderung);
          b.push('channels', 'UPDATE', z);
        }
        b.aufrufe.kanal.push(['PATCH', aenderung]);
        return antwort(ziele.map((z) => spalten(z, auswahl)));
      }
      if (req.method() === 'DELETE') {
        for (const z of ziele) {
          b.kanaele.splice(b.kanaele.indexOf(z), 1);
          b.nachrichten = b.nachrichten.filter((m) => m.channel_id !== z.id);
          b.push('channels', 'DELETE', { id: z.id }, { id: z.id });
        }
        b.aufrufe.kanal.push(['DELETE', ziele.map((z) => z.id)]);
        return route.fulfill({ status: 204, headers: cors });
      }
    }
    if (u.pathname === '/rest/v1/rpc/set_role') {
      const { target, new_role } = req.postDataJSON();
      b.aufrufe.rollen.push({ target, new_role });
      if (b.ich.role !== 'admin') return json(403, { code: '42501', message: 'Nur Admins dürfen Rollen ändern.' });
      if (target === b.ich.id) return json(403, { code: '42501', message: 'Die eigene Rolle lässt sich nicht ändern.' });
      const p = b.leute.find((x) => x.id === target);
      if (!p) return json(404, { code: 'P0002', message: 'Person nicht gefunden.' });
      p.role = new_role;
      b.push('profiles', 'UPDATE', p);
      return json(200, null);
    }
    if (u.pathname === '/rest/v1/rpc/set_mute') {
      const { target, until } = req.postDataJSON();
      b.aufrufe.stumm.push({ target, until });
      const rang = { member: 1, moderator: 2, admin: 3 };
      const p = b.leute.find((x) => x.id === target);
      if (rang[b.ich.role] < 2) return json(403, { code: '42501', message: 'Nur Moderation darf stummschalten.' });
      if (!p) return json(404, { code: 'P0002', message: 'Person nicht gefunden.' });
      if (rang[p.role] >= rang[b.ich.role]) return json(403, { code: '42501', message: 'Diese Person lässt sich nicht stummschalten.' });
      p.muted_until = until;
      b.push('profiles', 'UPDATE', p);
      return json(200, null);
    }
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
    if (u.pathname === '/rest/v1/rpc/mark_read') {
      const a = req.postDataJSON();
      b.aufrufe.markRead.push(a);
      b.markRead(b.ich.id, a.cid, a.up_to ?? undefined);
      return json(200, null);
    }
    if (u.pathname === '/rest/v1/rpc/announcement_stats') {
      const m = b.nachrichten.find((x) => x.id === req.postDataJSON().mid);
      const k = m && b.kanaele.find((x) => x.id === m.channel_id);
      if (!k) return json(403, { code: '42501', message: 'Kein Zugriff.' });
      const rang = { member: 1, moderator: 2, admin: 3 };
      return json(200, [{
        read_count: b.nachrichtGelesen.filter((r) => r.message_id === m.id).length,
        total: b.leute.filter((p) => rang[p.role] >= rang[k.min_read_role] && p.id !== m.author_id).length,
      }]);
    }
    if (u.pathname === '/rest/v1/rpc/announcement_readers') {
      const m = b.nachrichten.find((x) => x.id === req.postDataJSON().mid);
      b.aufrufe.leser.push(req.postDataJSON().mid);
      if (b.leserFehler) return json(500, { message: 'Test: Datenbank nicht erreichbar' });
      if (!m || (b.ich.role === 'member' && m.author_id !== b.ich.id)) return json(403, { code: '42501', message: 'Nur Autor und Moderation sehen die Namen.' });
      return json(200, b.nachrichtGelesen.filter((r) => r.message_id === m.id).sort((x, y) => (x.read_at < y.read_at ? -1 : 1))
        .map((r) => ({ user_id: r.user_id, display_name: b.leute.find((p) => p.id === r.user_id)?.display_name ?? '?', read_at: r.read_at })));
    }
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
  // Ein Socket trägt mehrere Kanäle (Daten-Änderungen, Presence, Lesezeiger …), jeder mit eigenem Topic.
  await ctx.routeWebSocket(new RegExp(`^wss://${sbHost.replace(/\./g, '\\.')}/realtime/`), (ws) => {
    const verbindung = { kanaele: new Map(), ws };
    const sende = (joinRef, ref, topic, event, payload) => ws.send(JSON.stringify([joinRef, ref, topic, event, payload]));
    verbindung.senden = (tabelle, art, satz, alt) => {
      for (const k of verbindung.kanaele.values()) {
        const id = k.ids.get(tabelle);
        if (id == null) continue;
        sende(null, null, k.topic, 'postgres_changes', {
          ids: [id],
          data: { schema: 'public', table: tabelle, commit_timestamp: new Date().toISOString(), type: art, record: satz, old_record: alt ?? {}, columns: [], errors: null },
        });
      }
    };
    verbindung.praesenzSenden = (topic, event, payload) => {
      const k = verbindung.kanaele.get(topic);
      if (k?.praesenz) sende(k.joinRef, null, topic, event, payload);
    };
    verbindung.schliessen = () => ws.close({ code: 1011, reason: 'Test: Verbindung gekappt' });
    b.sockets.add(verbindung);
    ws.onClose(() => {
      b.sockets.delete(verbindung);
      for (const k of verbindung.kanaele.values()) for (const key of k.getrackt) b.praesenzEntfernen(k.topic, key);
    });
    ws.onMessage((roh) => {
      const [joinRef, ref, topic, event, payload] = JSON.parse(String(roh));
      const antworte = (response = {}) => sende(joinRef, ref, topic, 'phx_reply', { status: 'ok', response });
      if (event === 'phx_join') {
        const aenderungen = payload?.config?.postgres_changes ?? [];
        const liste = aenderungen.map((c, i) => ({ id: 1000 + i, event: c.event, schema: c.schema, table: c.table }));
        const presence = payload?.config?.presence ?? {};
        const kanal = { topic, joinRef, ids: new Map(liste.map((c) => [c.table, c.id])), praesenz: !!(presence.enabled || presence.key), schluessel: presence.key || null, getrackt: new Set() };
        verbindung.kanaele.set(topic, kanal);
        antworte({ postgres_changes: liste });
        if (kanal.praesenz) {
          const st = b.praesenz.get(topic) ?? new Map();
          sende(joinRef, null, topic, 'presence_state', Object.fromEntries(st));
        }
      } else if (event === 'presence') {
        const k = verbindung.kanaele.get(topic);
        const art = payload?.event;
        b.aufrufe.track.push({ topic, art, payload: payload?.payload ?? null });
        if (k?.schluessel) {
          if (art === 'track') { k.getrackt.add(k.schluessel); b.praesenzSetzen(topic, k.schluessel, payload.payload ?? {}); }
          else if (art === 'untrack') { k.getrackt.delete(k.schluessel); b.praesenzEntfernen(topic, k.schluessel); }
        }
        antworte();
      } else if (event === 'phx_leave') {
        const k = verbindung.kanaele.get(topic);
        for (const key of k?.getrackt ?? []) b.praesenzEntfernen(topic, key);
        verbindung.kanaele.delete(topic);
        antworte();
      } else if (event === 'heartbeat' || event === 'access_token') antworte();
    });
  });
}
