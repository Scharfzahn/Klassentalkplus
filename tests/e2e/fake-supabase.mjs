// Nachgebautes Supabase für die Browser-Tests: Anmeldung, ein Stück PostgREST (profiles, channels,
// messages, ein paar RPCs) und Realtime (Phoenix-WebSocket). Alles im Speicher, nichts verlässt den Rechner.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createECDH, randomUUID } from 'node:crypto';

// 1×1-Bild für öffentliche Dateien, die kein Test hochgeladen hat (Schild- und Deko-Bilder im Shop)
const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const ECDH_PUB = createECDH('prime256v1').generateKeys().toString('base64url'); // Attrappe für den öffentlichen VAPID-Schlüssel
export const jwt = (sub) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;

// Gemeinsame Welt für mehrere Browser (Sprachkanäle, Schritt 10): Presence und Broadcast der privaten Kanäle `realtime:voice:<id>`
// laufen über alle Backends (= alle angemeldeten Personen im Test), ebenso die Sperren der Moderation (Tabelle voice_sperren).
export const hub = { verbindungen: new Set(), praesenz: new Map(), sperren: [] };
const VOICE = 'realtime:voice:';
const RANG = { member: 1, moderator: 2, admin: 3 };

export function neuesBackend({ ich, leute, kanaele, nachrichten = [], loginFehler = null }) {
  const b = {
    ich, leute, kanaele, nachrichten, aufrufe: { login: null, verify: null, markRead: [], geloescht: [], eingefuegt: [], kanal: [], rollen: [], stumm: [], profil: [], track: [], leser: [], upload: [], entfernt: [], signiert: [], avatarUpload: [], avatarEntfernt: [], stickerUpload: [], stickerEntfernt: [], badge: [] },
    badges: [],            // Tabelle badges (Migration 0012); leer = Migration noch nicht eingespielt → die App läuft ohne Badges
    shop: [],              // Tabelle shop_artikel: { id, name, beschreibung, preis, pfad, aktiv, created_at }
    kaeufe: [],            // Tabelle shop_kaeufe: { user_id, artikel_id, preis }
    buendel: [],           // Tabelle shop_buendel (Migration 0042): { id, name, beschreibung, preis, aktiv, sichtbar_bis, position, created_at }
    buendelArtikel: [],    // Tabelle shop_buendel_artikel: { buendel_id, artikel_id }
    reaktionen: [],        // Tabelle message_reactions: { message_id, user_id, emoji, created_at }
    auraKorrektur: {},     // Tabelle aura_korrektur (Migration 0024): Personen-ID → delta
    aura: [],              // Tabelle aura_gifts (Migrationen 0016/0017): { giver_id, receiver_id, message_id, thanks_id? }
    kategorien: [],        // Tabelle kategorien (Migration 0023): { id, name, position }
    pins: [],              // Tabelle pins (Migration 0015): { message_id, channel_id, pinned_at }
    profilBadges: [],      // Tabelle profile_badges: { profile_id, badge_key }
    bots: [                // Tabelle bots (Migrationen 0001 und 0009)
      { slug: 'wuerfel', command: 'würfel', aliases: ['wuerfel'], description: 'Würfelt eine Zahl (Standard: 1–6).', usage: '/würfel [Seiten]', min_role: 'member', enabled: false }, // seit Migration 0010 abgeschaltet,
      { slug: 'umfrage', command: 'umfrage', aliases: ['poll'], description: 'Startet eine Umfrage mit bis zu 6 Antworten.', usage: '/umfrage [anonym] Frage? | Antwort 1 | Antwort 2', min_role: 'member', enabled: true },
      { slug: 'hilfe', command: 'hilfe', aliases: ['help'], description: 'Zeigt alle Befehle.', usage: '/hilfe', min_role: 'member', enabled: true },
      { slug: 'event', command: 'event', aliases: ['termin'], description: 'Legt einen Termin mit Aufgaben an.', usage: '/event Titel | Datum | Aufgabe (Anzahl) | Aufgabe …', min_role: 'moderator', enabled: true },
      { slug: 'mute', command: 'mute', aliases: ['stumm'], description: 'Schaltet jemanden stumm.', usage: '/mute Name [Dauer]', min_role: 'moderator', enabled: true },
      { slug: 'sticker', command: 'sticker', aliases: [], description: 'Stellt die Sticker-Pause ein.', usage: '/sticker [an | aus | 30]', min_role: 'admin', enabled: true },
      { slug: 'clear', command: 'clear', aliases: ['leeren'], description: 'Löscht in diesem Kanal die letzten Nachrichten (mit Zahl) oder alle (ohne Zahl).', usage: '/clear [Anzahl], z. B. /clear 20', min_role: 'moderator', enabled: true }, // Migration 0046
    ],
    sticker: [],           // Tabelle stickers: { id, name, path, uploaded_by, created_at }
    einstellungen: { sticker_pause_s: 60, sticker_upload_members: true }, // Tabelle app_settings (Migration 0008)
    /** Einstellung ändern (wie set_app_setting) und live melden */
    einstellungSetzen(key, value) {
      b.einstellungen[key] = value;
      b.push('app_settings', 'UPDATE', { key, value });
    },
    loginFehler, sockets: new Set(), ungelesen: {},
    lesezeiger: [],        // channel_reads: { channel_id, user_id, last_read_at }
    pushDa: true,          // Migration 0037 eingespielt? false = Tabellen, RPC und Funktion `push` gibt es nicht (404 / 42703)
    pushAbos: [],          // Tabelle push_abos (Migration 0037): { user_id, endpoint, p256dh, auth, geraet }
    pushKanaele: [],       // Tabelle push_kanaele: { user_id, channel_id }
    nachrichtGelesen: [],  // message_reads: { message_id, user_id, read_at }
    praesenz: new Map(),   // Realtime-Presence: Topic → Map(Schlüssel → metas)
    praesenzRef: 0,
    speicher: new Map(),   // Storage: Pfad → { daten: Buffer, mime }
    /** Echtzeit-Ereignis an alle verbundenen Browser schicken */
    push(tabelle, art, satz, alt = null) {
      for (const s of b.sockets) s.senden(tabelle, art, satz, alt);
    },
    // ---- Presence: wer ist gerade verbunden? (flüchtig wie in Supabase Realtime, nichts davon landet in Tabellen)
    praesenzSetzen(topic, key, meta = { da: true }) {
      const st = b.praesenz.get(topic) ?? new Map();
      b.praesenz.set(topic, st);
      const metas = [{ phx_ref: String(++b.praesenzRef), ...meta }];
      const alt = st.get(key);
      st.set(key, metas);
      // Wie der echte Server: erneutes track() ersetzt die alte Meta (Leave + Join)
      b.praesenzDiff(topic, { joins: { [key]: { metas } }, leaves: alt ? { [key]: { metas: alt } } : {} });
    },
    praesenzEntfernen(topic, key) {
      const st = b.praesenz.get(topic);
      if (!st?.has(key)) return;
      const metas = st.get(key);
      st.delete(key);
      b.praesenzDiff(topic, { joins: {}, leaves: { [key]: { metas } } });
    },
    /** Fremde Person tippt (Broadcast „tippt“ im Kanal klassentalk-tippen) */
    fremdTippt: (kanalId, userId) => { for (const s of b.sockets) s.broadcastSenden('realtime:klassentalk-tippen', 'tippt', { k: kanalId, u: userId }); },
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
    /** Sprachnachricht samt (echter, abspielbarer) Datei im Speicher anlegen; live melden, wenn `live` */
    sprachnachricht({ kanal = 'allgemein', von, dauerMs = 4000, minuten = 3, live = false, extra = {} }) {
      const pfad = `${von.id}/c-${kanal}/${randomUUID()}.wav`;
      const daten = wavTon(dauerMs / 1000);
      b.speicher.set(pfad, { daten, mime: 'audio/wav' });
      const satz = {
        id: randomUUID(), channel_id: `c-${kanal}`, author_id: von.id, bot_slug: null, kind: 'voice', body: null, reply_to: null,
        created_at: new Date(Date.now() - minuten * 60_000).toISOString(), edited_at: null, deleted_at: null, deleted_by: null,
        attachment_path: pfad, attachment_mime: 'audio/wav', attachment_size: daten.length, duration_ms: dauerMs,
        waveform: Array.from({ length: 48 }, (_, i) => Math.round(20 + 70 * Math.abs(Math.sin(i / 4)))), ...extra,
      };
      b.nachrichten.push(satz);
      if (live) b.push('messages', 'INSERT', satz);
      return satz;
    },
    /** Jemand anderes reagiert (emoji = null nimmt die Reaktion zurück) und es wird live gemeldet */
    fremdReagiert(messageId, userId, emoji) {
      for (const r of b.reaktionen.filter((x) => x.message_id === messageId && x.user_id === userId)) {
        b.reaktionen = b.reaktionen.filter((x) => x !== r);
        b.push('message_reactions', 'DELETE', null, { message_id: r.message_id, user_id: r.user_id, emoji: r.emoji });
      }
      if (emoji) { const satz = { message_id: messageId, user_id: userId, emoji, created_at: new Date().toISOString() }; b.reaktionen.push(satz); b.push('message_reactions', 'INSERT', satz); }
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

/** Kleine WAV-Datei (Sinuston), damit der Browser wirklich etwas abspielen kann. */
function wavTon(sekunden, rate = 8000) {
  const n = Math.round(sekunden * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 6000), 44 + i * 2);
  return buf;
}

/** Datei-Teil aus einem multipart/form-data-Körper holen (so lädt supabase-js Blobs hoch). */
function multipartDatei(body, contentType) {
  const grenze = /boundary=(.+)$/.exec(contentType ?? '')?.[1];
  if (!grenze) return { daten: body, mime: contentType };
  const trenner = Buffer.from(`--${grenze}`);
  let pos = body.indexOf(trenner);
  while (pos >= 0) {
    const ende = body.indexOf(trenner, pos + trenner.length);
    if (ende < 0) break;
    const teil = body.subarray(pos + trenner.length, ende);
    const kopfEnde = teil.indexOf('\r\n\r\n');
    const kopf = teil.subarray(0, kopfEnde).toString();
    if (/filename=|name=""/.test(kopf)) {
      return { daten: teil.subarray(kopfEnde + 4, teil.length - 2), mime: /content-type:\s*([^\r\n]+)/i.exec(kopf)?.[1]?.trim() };
    }
    pos = ende;
  }
  return { daten: Buffer.alloc(0), mime: null };
}

// Bucket chat-files (Migrationen 0001 und 0014): Bilder, Audio, Videos, PDF, Text, Office; 25 MB
const ERLAUBTE_AUDIO = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac', 'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf', 'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'];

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
    else if (op === 'is') r = r.filter((z) => (wert === 'null' ? z[k] == null : String(z[k]) === wert));
    else if (op === 'ilike') { const t = wert.replace(/^%|%$/g, '').replace(/\\([\\%_])/g, '$1').toLowerCase(); r = r.filter((z) => String(z[k] ?? '').toLowerCase().includes(t)); }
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
    // ---- Link-Vorschau (Edge Function "linkvorschau"): b.vorschauen = { Adresse: { titel, beschreibung, seite } }
    if (u.pathname === '/functions/v1/linkvorschau') {
      const { url } = req.postDataJSON();
      b.aufrufe.vorschau = [...(b.aufrufe.vorschau ?? []), url];
      return json(200, { vorschau: (b.vorschauen ?? {})[url] ?? null });
    }
    // ---- Bots (Edge Function "bot"): nur das Nötigste nachgebaut – die echte Logik prüfen die Node-Tests (bot.test.ts)
    if (u.pathname === '/functions/v1/bot') {
      const { kanal_id, text } = req.postDataJSON();
      b.aufrufe.bot = [...(b.aufrufe.bot ?? []), { kanal_id, text }];
      const m = /^\/([^\s]+)\s*([\s\S]*)$/.exec(text.trim());
      if (m) m[1] = ({ poll: 'umfrage', help: 'hilfe' })[m[1]] ?? m[1]; // Aliase wie in der Tabelle bots (Migration 0025)
      const bot = (slug, kind, body, payload) => {
        const satz = { id: randomUUID(), channel_id: kanal_id, author_id: null, bot_slug: slug, kind, body, reply_to: null, payload: { by: b.ich.id, ...payload }, tally: {}, created_at: new Date().toISOString(), edited_at: null, deleted_at: null, deleted_by: null };
        b.nachrichten.push(satz);
        b.push('messages', 'INSERT', satz);
      };
      if (b.botFehler) return json(500, { fehler: b.botFehler });
      if (m?.[1] === 'umfrage') {
        const [frage, ...opts] = m[2].split('|').map((t) => t.trim());
        if (opts.length < 2) return json(400, { fehler: 'Eine Umfrage braucht eine Frage und mindestens 2 Antworten, getrennt mit |.' });
        bot('umfrage', 'poll', frage, { question: frage, options: opts, anonymous: false });
        return json(200, { ok: true });
      }
      if (m?.[1] === 'hilfe') return json(200, { ok: true, antwort: '/umfrage Frage? | A | B – Startet eine Umfrage.' });
      return json(404, { fehler: `Den Befehl /${m?.[1] ?? ''} gibt es nicht. /hilfe zeigt alle Befehle.` });
    }
    if (u.pathname === '/rest/v1/bots' && req.method() === 'GET') return json(200, b.bots.map((z) => ({ ...z })).sort((x, y) => x.command.localeCompare(y.command, 'de')));
    if (u.pathname === '/rest/v1/rpc/vote') {
      const { mid, opt } = req.postDataJSON();
      const msg = b.nachrichten.find((x) => x.id === mid && x.kind === 'poll');
      if (!msg) return json(404, { code: 'P0002', message: 'Umfrage nicht gefunden.' });
      b.stimmen = b.stimmen ?? [];
      b.stimmen = b.stimmen.filter((v) => !(v.message_id === mid && v.user_id === b.ich.id));
      if (opt !== null) b.stimmen.push({ message_id: mid, user_id: b.ich.id, option_index: opt });
      msg.tally = {};
      for (const v of b.stimmen.filter((x) => x.message_id === mid)) msg.tally[v.option_index] = (msg.tally[v.option_index] ?? 0) + 1;
      b.push('messages', 'UPDATE', msg);
      return json(200, null);
    }
    if (u.pathname === '/rest/v1/poll_votes' && req.method() === 'GET') return json(200, (b.stimmen ?? []).filter((z) => z.user_id === b.ich.id));
    if (u.pathname === '/auth/v1/verify') {
      b.aufrufe.verify = req.postDataJSON();
      const user = { id: b.ich.id, aud: 'authenticated', role: 'authenticated', email: 'x@klassentalk.invalid', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
      return json(200, { access_token: jwt(b.ich.id), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r', user });
    }
    if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors });

    // ---- Storage (Bucket chat-files): Pfad <meine-id>/<kanal-id>/<datei>, Mime-Liste, 10 MB – wie die echten Regeln
    if (u.pathname.startsWith('/storage/v1/object/')) {
      const rest = decodeURIComponent(u.pathname.slice('/storage/v1/object/'.length));
      const storageFehler = (status, message) => json(status, { statusCode: String(status), error: status === 403 ? 'Unauthorized' : 'Error', message });
      if (req.method() === 'POST' && rest.startsWith('sign/chat-files/')) {
        const pfad = rest.slice('sign/chat-files/'.length);
        b.aufrufe.signiert.push(pfad);
        if (!b.speicher.has(pfad)) return storageFehler(404, 'Object not found');
        return json(200, { signedURL: `/object/sign/chat-files/${encodeURI(pfad)}?token=t${b.aufrufe.signiert.length}` });
      }
      if (req.method() === 'GET' && rest.startsWith('sign/chat-files/')) {
        const datei = b.speicher.get(rest.slice('sign/chat-files/'.length));
        if (!datei) return storageFehler(404, 'Object not found');
        const spanne = /bytes=(\d*)-(\d*)/.exec(req.headers().range ?? '');
        const gesamt = datei.daten.length;
        const kopf = { ...cors, 'content-type': datei.mime ?? 'application/octet-stream', 'accept-ranges': 'bytes' };
        if (u.searchParams.has('download')) kopf['content-disposition'] = `attachment; filename="${u.searchParams.get('download')}"`;
        if (spanne) {
          const von = spanne[1] === '' ? gesamt - Number(spanne[2]) : Number(spanne[1]);
          const bis = spanne[1] !== '' && spanne[2] !== '' ? Math.min(Number(spanne[2]), gesamt - 1) : gesamt - 1;
          return route.fulfill({ status: 206, headers: { ...kopf, 'content-range': `bytes ${von}-${bis}/${gesamt}` }, body: datei.daten.subarray(von, bis + 1) });
        }
        return route.fulfill({ status: 200, headers: kopf, body: datei.daten });
      }
      if (req.method() === 'POST' && rest.startsWith('chat-files/')) {
        const pfad = rest.slice('chat-files/'.length);
        const { daten, mime } = multipartDatei(req.postDataBuffer() ?? Buffer.alloc(0), req.headers()['content-type']);
        b.aufrufe.upload.push({ pfad, mime, size: daten.length });
        if (b.uploadFehler) return storageFehler(b.uploadFehler, 'Test: Upload abgelehnt');
        const [uid, kanalId] = pfad.split('/');
        const kanal = b.kanaele.find((k) => k.id === kanalId);
        const rang = { member: 1, moderator: 2, admin: 3 };
        if (uid !== b.ich.id || !kanal || rang[b.ich.role] < rang[kanal.min_write_role] || (b.ich.muted_until && b.ich.muted_until > new Date().toISOString())) return storageFehler(403, 'new row violates row-level security policy');
        if (!ERLAUBTE_AUDIO.includes(String(mime).split(';')[0])) return json(400, { statusCode: '415', error: 'invalid_mime_type', message: 'mime type not supported' });
        if (daten.length > 25 * 1024 * 1024) return storageFehler(413, 'The object exceeded the maximum allowed size');
        if (b.speicher.has(pfad)) return storageFehler(409, 'The resource already exists');
        b.speicher.set(pfad, { daten, mime });
        return json(200, { Key: `chat-files/${pfad}`, Id: randomUUID() });
      }
      // ---- Bucket avatars: öffentlich lesbar, Upload nur in den eigenen Ordner, webp/jpeg/png, 256 KB
      if (req.method() === 'GET' && rest.startsWith('public/avatars/')) {
        const datei = b.speicher.get(`avatars:${rest.slice('public/avatars/'.length)}`);
        if (!datei) return storageFehler(404, 'Object not found');
        return route.fulfill({ status: 200, headers: { ...cors, 'content-type': datei.mime, 'cache-control': 'public, max-age=31536000' }, body: datei.daten });
      }
      if (req.method() === 'POST' && rest.startsWith('avatars/')) {
        const pfad = rest.slice('avatars/'.length);
        const { daten, mime } = multipartDatei(req.postDataBuffer() ?? Buffer.alloc(0), req.headers()['content-type']);
        b.aufrufe.avatarUpload.push({ pfad, mime, size: daten.length });
        if (b.uploadFehler) return storageFehler(b.uploadFehler, 'Test: Upload abgelehnt');
        if (pfad.split('/')[0] !== b.ich.id || pfad.split('/').length !== 2) return storageFehler(403, 'new row violates row-level security policy');
        if (!['image/webp', 'image/jpeg', 'image/png'].includes(String(mime).split(';')[0])) return json(400, { statusCode: '415', error: 'invalid_mime_type', message: 'mime type not supported' });
        if (daten.length > 262144) return storageFehler(413, 'The object exceeded the maximum allowed size');
        if (b.speicher.has(`avatars:${pfad}`)) return storageFehler(409, 'The resource already exists');
        b.speicher.set(`avatars:${pfad}`, { daten, mime });
        return json(200, { Key: `avatars/${pfad}`, Id: randomUUID() });
      }
      // ---- Bucket namensschilder: Ordner shop/ nur Admins (Migration 0030)
      if (req.method() === 'POST' && rest.startsWith('namensschilder/')) {
        const pfad = rest.slice('namensschilder/'.length);
        const { daten, mime } = multipartDatei(req.postDataBuffer() ?? Buffer.alloc(0), req.headers()['content-type']);
        b.aufrufe.schildUpload = [...(b.aufrufe.schildUpload ?? []), { pfad, mime, size: daten.length }];
        if (pfad.split('/')[0] === 'shop' && b.ich.role !== 'admin') return storageFehler(403, 'new row violates row-level security policy');
        b.speicher.set(`namensschilder:${pfad}`, { daten, mime });
        return json(200, { Key: `namensschilder/${pfad}`, Id: randomUUID() });
      }
      if (req.method() === 'GET' && rest.startsWith('public/namensschilder/')) {
        const datei = b.speicher.get(`namensschilder:${rest.slice('public/namensschilder/'.length)}`);
        if (!datei) return route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'image/png' }, body: PNG_1x1 });
        return route.fulfill({ status: 200, headers: { ...cors, 'content-type': datei.mime }, body: datei.daten });
      }
      // ---- Bucket stickers: öffentlich lesbar, Upload/Löschen nur Admins, png/webp/gif, 512 KB
      if (req.method() === 'GET' && rest.startsWith('public/stickers/')) {
        const datei = b.speicher.get(`stickers:${rest.slice('public/stickers/'.length)}`);
        if (!datei) return storageFehler(404, 'Object not found');
        return route.fulfill({ status: 200, headers: { ...cors, 'content-type': datei.mime, 'cache-control': 'public, max-age=31536000' }, body: datei.daten });
      }
      if (req.method() === 'POST' && rest.startsWith('stickers/')) {
        const pfad = rest.slice('stickers/'.length);
        const { daten, mime } = multipartDatei(req.postDataBuffer() ?? Buffer.alloc(0), req.headers()['content-type']);
        b.aufrufe.stickerUpload.push({ pfad, mime, size: daten.length });
        if (b.uploadFehler) return storageFehler(b.uploadFehler, 'Test: Upload abgelehnt');
        if (pfad.split('/')[0] !== b.ich.id || pfad.split('/').length !== 2 || (b.ich.role !== 'admin' && !b.einstellungen.sticker_upload_members)) return storageFehler(403, 'new row violates row-level security policy');
        if (!['image/png', 'image/webp', 'image/gif'].includes(String(mime).split(';')[0])) return json(400, { statusCode: '415', error: 'invalid_mime_type', message: 'mime type not supported' });
        if (daten.length > 524288) return storageFehler(413, 'The object exceeded the maximum allowed size');
        b.speicher.set(`stickers:${pfad}`, { daten, mime });
        return json(200, { Key: `stickers/${pfad}`, Id: randomUUID() });
      }
      if (req.method() === 'DELETE' && rest === 'stickers') {
        const { prefixes } = req.postDataJSON();
        b.aufrufe.stickerEntfernt.push(...prefixes);
        const erlaubt = prefixes.filter((pfad) => pfad.split('/')[0] === b.ich.id || b.ich.role !== 'member');
        for (const pfad of erlaubt) b.speicher.delete(`stickers:${pfad}`);
        return json(200, erlaubt.map((name) => ({ name })));
      }
      if (req.method() === 'POST' && rest === 'list/avatars') {
        const { prefix } = req.postDataJSON();
        const namen = [...b.speicher.keys()].filter((k) => k.startsWith(`avatars:${prefix}/`)).map((k) => k.slice(`avatars:${prefix}/`.length));
        return json(200, namen.map((name) => ({ name, id: randomUUID() })));
      }
      if (req.method() === 'DELETE' && rest === 'avatars') {
        const { prefixes } = req.postDataJSON();
        b.aufrufe.avatarEntfernt.push(...prefixes);
        for (const pfad of prefixes) if (pfad.split('/')[0] === b.ich.id) b.speicher.delete(`avatars:${pfad}`);
        return json(200, prefixes.map((name) => ({ name })));
      }
      if (req.method() === 'DELETE' && rest === 'chat-files') {
        const { prefixes } = req.postDataJSON();
        b.aufrufe.entfernt.push(...prefixes);
        for (const pfad of prefixes) b.speicher.delete(pfad);
        return json(200, prefixes.map((name) => ({ name })));
      }
      return storageFehler(404, `nicht nachgebaut: ${req.method()} ${u.pathname}`);
    }

    const einzeln = (req.headers().accept ?? '').includes('vnd.pgrst.object');
    const antwort = (zeilen) => (einzeln ? (zeilen.length === 1 ? json(200, zeilen[0]) : json(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' })) : json(200, zeilen));
    const auswahl = u.searchParams.get('select');

    if (u.pathname === '/rest/v1/profiles' && req.method() === 'GET' && !b.pushDa && /push_erwaehnungen/.test(auswahl ?? '')) return json(400, { code: '42703', message: 'column profiles.push_erwaehnungen does not exist' });
    if (u.pathname === '/rest/v1/profiles' && req.method() === 'GET') return antwort(filtern(b.leute, u.searchParams).map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/profiles' && req.method() === 'PATCH') {
      const aenderung = req.postDataJSON();
      b.aufrufe.profil.push({ filter: Object.fromEntries(u.searchParams), daten: aenderung });
      if (b.profilFehler) return json(500, { message: 'Test: Datenbank nicht erreichbar' });
      // Spaltenrechte: nur status_manual und share_read_receipts; Zeilenrecht: nur die eigene
      if (Object.keys(aenderung).some((k) => !['status_manual', 'share_read_receipts', 'avatar_path', 'share_activity', 'bio', 'namensschild', 'namensschild_bild', 'namensschild_artikel', 'avatar_deko_artikel', 'profil_rahmen_artikel', 'profil_effekt_artikel', 'tag', 'tag_symbol', 'tag_farbe', 'shop_ping', 'einfuehrung', ...(b.pushDa ? ['push_erwaehnungen', 'push_ankuendigungen'] : [])].includes(k))) return json(403, { code: '42501', message: 'permission denied for table profiles' });
      // wie die CHECK-Regel in Migration 0006: nur eigener Ordner, feste Form
      if (aenderung.avatar_path != null && !new RegExp(`^${b.ich.id}/[0-9a-f-]{36}\\.(webp|jpg|png)$`).test(aenderung.avatar_path)) return json(400, { code: '23514', message: 'new row for relation "profiles" violates check constraint "profiles_avatar_path_form"' });
      if (typeof aenderung.bio === 'string' && aenderung.bio.length > 600) return json(400, { code: '23514', message: 'new row for relation "profiles" violates check constraint "profiles_bio_check"' });
      // wie Migration 0027: Form des Tags, feste Listen für Symbol und Farbe
      if (aenderung.tag != null && !/^[A-Z0-9ÄÖÜ]{2,4}$/.test(aenderung.tag)) return json(400, { code: '23514', message: 'new row for relation "profiles" violates check constraint "profiles_tag_form"' });
      if (aenderung.tag_symbol != null && !['stern', 'herz', 'funke', 'schild', 'spiel', 'kopfhoerer', 'wuerfel', 'glocke'].includes(aenderung.tag_symbol)) return json(400, { code: '23514', message: 'profiles_tag_symbol_check' });
      if (aenderung.tag_farbe != null && !['rot', 'orange', 'gelb', 'gruen', 'tuerkis', 'blau', 'violett', 'pink'].includes(aenderung.tag_farbe)) return json(400, { code: '23514', message: 'profiles_tag_farbe_check' });
      // wie Migration 0038: Tags erst nach dem Freischalten (tag_frei === false), für alle; nur ADMN (Admins) ist gratis und fest rot/Schild; MOD reserviert
      if (aenderung.tag === 'ADMN' && b.ich.role !== 'admin') return json(403, { code: '42501', message: 'Der Tag ADMN ist für Admins reserviert.' });
      if (aenderung.tag === 'ADMN' && b.ich.role === 'admin') { aenderung.tag_symbol = 'schild'; aenderung.tag_farbe = 'rot'; }
      else if (b.ich.tag_frei === false && (aenderung.tag != null || 'tag_symbol' in aenderung || 'tag_farbe' in aenderung) && !(aenderung.tag === null && aenderung.tag_symbol === b.ich.tag_symbol && aenderung.tag_farbe === b.ich.tag_farbe)) {
        return json(403, { code: '42501', message: 'Für Tags musst du sie erst für 20 Aura freischalten.' });
      }
      if (aenderung.tag === 'MOD' && b.ich.role === 'member') return json(403, { code: '42501', message: 'Der Tag MOD ist für die Moderation reserviert.' });
      // wie Migration 0039: nur gekaufte Dekos tragen (Art deko); ein Schild nur, wenn es art schild ist
      if (aenderung.avatar_deko_artikel != null && !b.kaeufe.some((k) => k.user_id === b.ich.id && k.artikel_id === aenderung.avatar_deko_artikel && b.shop.find((x) => x.id === k.artikel_id)?.art === 'deko')) {
        return json(403, { code: '42501', message: 'Diese Deko hast du nicht gekauft.' });
      }
      // wie Migration 0048: nur gekaufte Rahmen/Profildekos der passenden Art
      for (const [feld, art, text] of [['profil_rahmen_artikel', 'rahmen', 'Diesen Rahmen'], ['profil_effekt_artikel', 'effekt', 'Diese Profildeko']]) {
        if (aenderung[feld] != null && !b.kaeufe.some((k) => k.user_id === b.ich.id && k.artikel_id === aenderung[feld] && b.shop.find((x) => x.id === k.artikel_id)?.art === art)) return json(403, { code: '42501', message: `${text} hast du nicht gekauft.` });
      }
      // wie Migration 0026: Check-Liste und Aura-Schwelle je Namensschild (Trigger)
      if (aenderung.namensschild != null) {
        const schwelle = { usa: 10, stadt: 25, schild: 50, eigen: 30 }[aenderung.namensschild];
        if (!schwelle) return json(400, { code: '23514', message: 'new row for relation "profiles" violates check constraint "profiles_namensschild_check"' });
        const summe = Math.max(0, b.aura.filter((z) => z.receiver_id === b.ich.id).length + (b.auraKorrektur[b.ich.id] ?? 0));
        if (summe < schwelle) return json(403, { code: '42501', message: `Für dieses Namensschild brauchst du ${schwelle} Aura.` });
      }
      const ziele = filtern(b.leute, u.searchParams).filter((p) => p.id === b.ich.id);
      for (const z of ziele) { Object.assign(z, aenderung); b.push('profiles', 'UPDATE', z); }
      return route.fulfill({ status: 204, headers: cors });
    }
    if (u.pathname === '/rest/v1/app_settings') {
      return req.method() === 'GET' ? json(200, Object.entries(b.einstellungen).map(([key, value]) => ({ key, value }))) : json(403, { code: '42501', message: 'permission denied for table app_settings' });
    }
    if (u.pathname === '/rest/v1/stickers') {
      // RLS (Migration 0008): eigene Sticker + Sticker, die in einer Nachricht stecken, die ich lesen darf – keine gemeinsame Sammlung
      const rang = { member: 1, moderator: 2, admin: 3 };
      const sichtbar = () => b.sticker.filter((z) => z.uploaded_by === b.ich.id
        || b.nachrichten.some((m) => m.sticker_id === z.id && rang[b.ich.role] >= rang[b.kanaele.find((k) => k.id === m.channel_id)?.min_read_role ?? 'member']));
      if (req.method() === 'GET') return antwort(filtern(sichtbar(), u.searchParams).map((z) => spalten(z, auswahl)));
      if (req.method() === 'POST') {
        const neu = req.postDataJSON();
        const darf = neu.uploaded_by === b.ich.id && String(neu.path).startsWith(`${b.ich.id}/`) && (b.ich.role === 'admin' || b.einstellungen.sticker_upload_members);
        if (!darf) return json(403, { code: '42501', message: 'new row violates row-level security policy for table "stickers"' });
        if (typeof neu.name !== 'string' || neu.name.length < 1 || neu.name.length > 30) return json(400, { code: '23514', message: 'new row for relation "stickers" violates check constraint' });
        if (b.sticker.some((x) => x.path === neu.path)) return json(409, { code: '23505', message: 'duplicate key value violates unique constraint "stickers_path_key"' });
        if (b.ich.role !== 'admin' && b.sticker.filter((x) => x.uploaded_by === b.ich.id).length >= 40) return json(400, { code: 'P0001', message: 'Du hast schon 40 Sticker. Lösche erst einen.' });
        const satz = { id: randomUUID(), created_at: new Date().toISOString(), ...neu };
        b.sticker.push(satz);
        b.aufrufe.stickerNeu = [...(b.aufrufe.stickerNeu ?? []), satz];
        b.push('stickers', 'INSERT', satz);
        return route.fulfill({ status: 201, headers: cors });
      }
      if (req.method() === 'DELETE') {
        for (const z of filtern(sichtbar(), u.searchParams)) {
          if (rang[b.ich.role] < rang.moderator && z.uploaded_by !== b.ich.id) continue; // RLS: wirkungslos
          b.sticker.splice(b.sticker.indexOf(z), 1);
          b.push('stickers', 'DELETE', { id: z.id }, { id: z.id });
          for (const m of b.nachrichten.filter((x) => x.sticker_id === z.id)) { m.sticker_id = null; b.push('messages', 'UPDATE', m); }
        }
        return route.fulfill({ status: 204, headers: cors });
      }
      return json(403, { code: '42501', message: 'permission denied for table stickers' });
    }
    if (u.pathname === '/rest/v1/channel_reads' && req.method() === 'GET') return antwort(filtern(b.sichtbarLesezeiger(), u.searchParams).map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/kategorien') {
      if (b.ohneKategorien) return json(404, { code: 'PGRST205', message: 'Could not find the table public.kategorien in the schema cache' });
      if (req.method() === 'GET') return antwort([...b.kategorien].sort((x, y) => x.position - y.position || x.name.localeCompare(y.name)).map((z) => spalten(z, auswahl)));
      if (b.ich.role !== 'admin') return json(403, { code: '42501', message: 'new row violates row-level security policy for table "kategorien"' });
      const doppelt = (k) => b.kategorien.some((x) => x.name.toLowerCase() === k.name.toLowerCase() && x.id !== k.id);
      if (req.method() === 'POST') {
        const satz = { id: randomUUID(), position: 0, ...req.postDataJSON() };
        if (doppelt(satz)) return json(409, { code: '23505', message: 'duplicate key value violates unique constraint "kategorien_name_key"' });
        b.kategorien.push(satz);
        b.push('kategorien', 'INSERT', satz);
        return route.fulfill({ status: 201, headers: cors });
      }
      const ziele = filtern(b.kategorien, u.searchParams);
      if (req.method() === 'PATCH') {
        const aenderung = req.postDataJSON();
        for (const z of ziele) {
          if (doppelt({ ...z, ...aenderung })) return json(409, { code: '23505', message: 'duplicate key value violates unique constraint "kategorien_name_key"' });
          Object.assign(z, aenderung);
          b.push('kategorien', 'UPDATE', z);
        }
        return antwort(ziele.map((z) => spalten(z, auswahl)));
      }
      if (req.method() === 'DELETE') {
        for (const z of ziele) {
          b.kategorien.splice(b.kategorien.indexOf(z), 1);
          for (const k of b.kanaele.filter((c) => c.kategorie_id === z.id)) { k.kategorie_id = null; b.push('channels', 'UPDATE', k); } // on delete set null
          b.push('kategorien', 'DELETE', { id: z.id }, { id: z.id });
        }
        return route.fulfill({ status: 204, headers: cors });
      }
    }
    if (u.pathname === '/rest/v1/channels' && req.method() === 'GET') return antwort(filtern(b.kanaele, u.searchParams).filter((k) => RANG[b.ich.role] >= RANG[k.min_read_role ?? 'member']).map((z) => spalten(z, auswahl))); // RLS: nur lesbare Kanäle
    if (u.pathname === '/rest/v1/channels' && req.method() !== 'GET') {
      const rang = { member: 1, moderator: 2, admin: 3 };
      if (b.ich.role !== 'admin') return json(403, { code: '42501', message: 'new row violates row-level security policy for table "channels"' });
      const pruefen = (k) => (!/^[A-Za-z0-9äöüÄÖÜß_-]{1,30}$/.test(k.name) || rang[k.min_write_role] < rang[k.min_read_role]
        ? json(400, { code: '23514', message: 'new row for relation "channels" violates check constraint' })
        : b.kanaele.some((x) => x.name.toLowerCase() === k.name.toLowerCase() && x.id !== k.id) ? json(409, { code: '23505', message: 'duplicate key value violates unique constraint "channels_name_key"' }) : null);
      if (req.method() === 'POST') {
        // Wie die echte Datenbank: "insert … returning" prüft die Leseregel, solange die Zeile noch unsichtbar ist → abgelehnt.
        if (u.searchParams.get('select')) return json(403, { code: '42501', message: 'new row violates row-level security policy for table "channels"' });
        const satz = { id: randomUUID(), topic: null, is_announcement: false, min_read_role: 'member', min_write_role: 'member', position: 0, ...req.postDataJSON() };
        const fehler = pruefen(satz);
        if (fehler) return fehler;
        b.kanaele.push(satz);
        b.aufrufe.kanal.push(['POST', satz]);
        b.push('channels', 'INSERT', satz);
        return route.fulfill({ status: 201, headers: cors });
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
    if (u.pathname === '/rest/v1/badges' && req.method() === 'GET') {
      if (!b.badges.length) return json(404, { code: '42P01', message: 'relation "public.badges" does not exist' });
      return json(200, b.badges.map((z) => spalten(z, auswahl)));
    }
    if (u.pathname === '/rest/v1/profile_badges' && req.method() === 'GET') {
      if (!b.badges.length) return json(404, { code: '42P01', message: 'relation "public.profile_badges" does not exist' });
      return json(200, b.profilBadges.map((z) => spalten(z, auswahl)));
    }
    if (u.pathname === '/rest/v1/rpc/give_badge' || u.pathname === '/rest/v1/rpc/take_badge') {
      const { target, badge } = req.postDataJSON();
      const geben = u.pathname.endsWith('give_badge');
      b.aufrufe.badge.push({ art: geben ? 'give' : 'take', target, badge });
      if (b.ich.role !== 'admin') return json(403, { code: '42501', message: `Nur Admins dürfen Badges ${geben ? 'vergeben' : 'entziehen'}.` });
      if (geben) {
        if (!b.leute.some((x) => x.id === target)) return json(404, { code: 'P0002', message: 'Person nicht gefunden.' });
        if (!b.badges.some((x) => x.key === badge)) return json(404, { code: 'P0002', message: 'Badge nicht gefunden.' });
        if (!b.profilBadges.some((x) => x.profile_id === target && x.badge_key === badge)) b.profilBadges.push({ profile_id: target, badge_key: badge });
      } else b.profilBadges = b.profilBadges.filter((x) => !(x.profile_id === target && x.badge_key === badge));
      b.push('profile_badges', 'INSERT', { profile_id: target, badge_key: badge });
      return json(200, null);
    }
    if (u.pathname === '/rest/v1/aura_gifts' && req.method() === 'GET') return json(200, b.aura.filter((z) => z.giver_id === b.ich.id || z.receiver_id === b.ich.id).map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/rpc/aura_totals') {
      const m = new Map();
      for (const z of b.aura) m.set(z.receiver_id, (m.get(z.receiver_id) ?? 0) + 1);
      for (const [id, d] of Object.entries(b.auraKorrektur)) m.set(id, Math.max(0, (m.get(id) ?? 0) + d));
      return json(200, [...m].map(([profile_id, n]) => ({ profile_id, n })));
    }
    if (u.pathname === '/rest/v1/rpc/aura_setzen') {
      if (b.ich.role !== 'admin') return json(403, { code: '42501', message: 'Nur Admins dürfen Aura einstellen.' });
      const { ziel, wert } = req.postDataJSON();
      if (!Number.isInteger(wert) || wert < 0 || wert > 100000) return json(400, { code: '22023', message: 'Aura muss zwischen 0 und 100000 liegen.' });
      b.auraKorrektur[ziel] = wert - b.aura.filter((z) => z.receiver_id === ziel).length;
      b.aufrufe.auraSetzen = [...(b.aufrufe.auraSetzen ?? []), { ziel, wert }];
      b.push('aura_korrektur', 'INSERT', { profile_id: ziel, delta: b.auraKorrektur[ziel] });
      return route.fulfill({ status: 204, headers: cors });
    }
    if (u.pathname === '/rest/v1/rpc/give_aura') {
      const { msg } = req.postDataJSON();
      b.aufrufe.aura = [...(b.aufrufe.aura ?? []), msg];
      const m = b.nachrichten.find((x) => x.id === msg && !x.deleted_at);
      if (!m || !m.author_id) return json(404, { code: 'P0002', message: 'Nachricht nicht gefunden.' });
      if (m.author_id === b.ich.id) return json(400, { code: 'P0001', message: 'Du kannst dir selbst keine Aura geben.' });
      if (b.aura.some((z) => z.giver_id === b.ich.id && z.message_id === msg)) return json(400, { code: 'P0001', message: 'Du hast dich für diese Nachricht schon bedankt.' });
      if (b.aura.filter((z) => z.giver_id === b.ich.id).length >= 5) return json(400, { code: 'P0001', message: 'Heute hast du schon 5 Aura vergeben. Morgen wieder!' });
      b.aura.push({ giver_id: b.ich.id, receiver_id: m.author_id, message_id: msg });
      b.push('aura_gifts', 'INSERT', { giver_id: b.ich.id, receiver_id: m.author_id, message_id: msg });
      return json(200, null);
    }
    // Reaktionen (Migration 0001): lesen wer die Nachricht sieht, eigene setzen/entfernen; PK (message_id, user_id, emoji)
    if (u.pathname === '/rest/v1/message_reactions') {
      if (req.method() === 'GET') return antwort(filtern(b.reaktionen, u.searchParams).map((z) => spalten(z, auswahl)));
      if (req.method() === 'POST') {
        const d = req.postDataJSON();
        if (Object.keys(d).some((k) => !['message_id', 'emoji'].includes(k))) return json(403, { code: '42501', message: 'permission denied for table message_reactions' });
        if (!b.nachrichten.some((m) => m.id === d.message_id)) return json(400, { code: '23503', message: 'insert or update on table "message_reactions" violates foreign key constraint' });
        if (b.reaktionen.some((r) => r.message_id === d.message_id && r.user_id === b.ich.id && r.emoji === d.emoji)) return json(409, { code: '23505', message: 'duplicate key value violates unique constraint "message_reactions_pkey"' });
        const satz = { message_id: d.message_id, user_id: b.ich.id, emoji: d.emoji, created_at: new Date().toISOString() };
        b.reaktionen.push(satz);
        b.push('message_reactions', 'INSERT', satz);
        return route.fulfill({ status: 201, headers: cors });
      }
      if (req.method() === 'DELETE') {
        const weg = filtern(b.reaktionen, u.searchParams).filter((r) => r.user_id === b.ich.id); // RLS: nur eigene
        b.reaktionen = b.reaktionen.filter((r) => !weg.includes(r));
        for (const r of weg) b.push('message_reactions', 'DELETE', null, { message_id: r.message_id, user_id: r.user_id, emoji: r.emoji });
        return route.fulfill({ status: 204, headers: cors });
      }
    }
    if (u.pathname === '/rest/v1/pins' && req.method() === 'GET') return json(200, b.pins.map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/rpc/set_pin') {
      const { msg, pin } = req.postDataJSON();
      b.aufrufe.pins = [...(b.aufrufe.pins ?? []), { msg, pin }];
      if (b.ich.role === 'member') return json(403, { code: '42501', message: 'Nur Moderation und Admins dürfen anpinnen.' });
      const m = b.nachrichten.find((x) => x.id === msg && !x.deleted_at);
      if (!m) return json(404, { code: 'P0002', message: 'Nachricht nicht gefunden.' });
      b.pins = b.pins.filter((x) => x.message_id !== msg);
      if (pin) b.pins.push({ message_id: msg, channel_id: m.channel_id, pinned_at: new Date().toISOString() });
      b.push('pins', 'INSERT', { message_id: msg });
      return json(200, null);
    }
    // Shop (Migration 0030)
    if (u.pathname === '/rest/v1/shop_artikel' && req.method() === 'GET') return antwort(b.shop.map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/shop_artikel' && req.method() === 'PATCH') {
      const aenderung = req.postDataJSON();
      const ziele = filtern(b.shop, u.searchParams);
      for (const z of ziele) Object.assign(z, aenderung);
      b.aufrufe.shopPatch = [...(b.aufrufe.shopPatch ?? []), aenderung];
      return antwort(ziele.map((z) => spalten(z, auswahl)));
    }
    if (u.pathname === '/rest/v1/shop_artikel' && req.method() === 'POST') { // nur Admins (RLS); Migration 0039: art, Pfad-Regel
      const satz = req.postDataJSON();
      b.aufrufe.shopNeu = [...(b.aufrufe.shopNeu ?? []), satz];
      if (b.ich.role !== 'admin') return json(403, { code: '42501', message: 'new row violates row-level security policy for table "shop_artikel"' });
      const art = satz.art ?? 'schild';
      if (art === 'deko' && !/^shop\/[0-9a-f-]{36}\.(png|webp|gif|webm)$/.test(satz.pfad)) return json(400, { code: '23514', message: 'violates check constraint "shop_artikel_pfad_check"' });
      if (['rahmen', 'effekt'].includes(art) && !(satz.teile?.length >= 1 && satz.teile.length <= 12 && satz.teile.every((t) => /^shop\/[0-9a-f-]{36}\.(png|webp|gif)$/.test(t.pfad)))) return json(400, { code: '23514', message: 'violates check constraint "shop_artikel_teile_check"' }); // Migration 0048
      b.shop.push({ aktiv: true, position: 0, kategorie: 'Allgemein', beschreibung: null, ...satz, art, id: randomUUID(), created_at: new Date().toISOString() });
      return route.fulfill({ status: 201, headers: cors });
    }
    // Bundles (Migration 0042): lesen alle, schreiben nur Admins
    if (u.pathname === '/rest/v1/shop_buendel' && req.method() === 'GET') return antwort(b.buendel.map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/shop_buendel_artikel' && req.method() === 'GET') return antwort(b.buendelArtikel.map((z) => spalten(z, auswahl)));
    if (u.pathname.startsWith('/rest/v1/shop_buendel') && req.method() !== 'GET' && b.ich.role !== 'admin') return json(403, { code: '42501', message: 'new row violates row-level security policy for table "shop_buendel"' });
    if (u.pathname === '/rest/v1/shop_buendel' && req.method() === 'POST') {
      const satz = req.postDataJSON();
      b.aufrufe.buendelNeu = [...(b.aufrufe.buendelNeu ?? []), satz];
      const neu = { aktiv: true, sichtbar_bis: null, position: 0, beschreibung: null, ...satz, id: randomUUID(), created_at: new Date().toISOString() };
      b.buendel.push(neu);
      return antwort([spalten(neu, auswahl)]);
    }
    if (u.pathname === '/rest/v1/shop_buendel' && req.method() === 'PATCH') {
      const aenderung = req.postDataJSON();
      for (const z of filtern(b.buendel, u.searchParams)) Object.assign(z, aenderung);
      return route.fulfill({ status: 204, headers: cors });
    }
    if (u.pathname === '/rest/v1/shop_buendel' && req.method() === 'DELETE') {
      const weg = filtern(b.buendel, u.searchParams).map((z) => z.id);
      b.buendel = b.buendel.filter((z) => !weg.includes(z.id));
      b.buendelArtikel = b.buendelArtikel.filter((z) => !weg.includes(z.buendel_id));
      return route.fulfill({ status: 204, headers: cors });
    }
    if (u.pathname === '/rest/v1/shop_buendel_artikel' && req.method() === 'POST') {
      b.buendelArtikel.push(...[].concat(req.postDataJSON()));
      return route.fulfill({ status: 201, headers: cors });
    }
    if (u.pathname === '/rest/v1/shop_buendel_artikel' && req.method() === 'DELETE') {
      const weg = filtern(b.buendelArtikel, u.searchParams);
      b.buendelArtikel = b.buendelArtikel.filter((z) => !weg.includes(z));
      return route.fulfill({ status: 204, headers: cors });
    }
    if (u.pathname === '/rest/v1/rpc/shop_buendel_kaufen') { // wie die Datenbank: anteiliger Preis, Verteilung, Fehlertexte
      const { buendel, wahl } = req.postDataJSON();
      const bu = b.buendel.find((x) => x.id === buendel && x.aktiv && (!x.sichtbar_bis || new Date(x.sichtbar_bis) > new Date()));
      if (!bu) return json(404, { code: 'P0002', message: 'Dieses Bundle gibt es nicht (mehr).' });
      const drin = b.buendelArtikel.filter((z) => z.buendel_id === buendel).map((z) => b.shop.find((a) => a.id === z.artikel_id)).filter(Boolean);
      // Migration 0044: mehrere Varianten derselben Gruppe → Käufer wählt genau eine (außer varianten_alle = true)
      const schluessel = (a) => `${a.art ?? 'schild'}|${a.gruppe}`;
      const slotGruppen = bu.varianten_alle === true ? [] : [...new Set(drin.filter((a) => a.gruppe).map(schluessel))].filter((k) => drin.filter((a) => a.gruppe && schluessel(a) === k).length >= 2);
      const slotIds = drin.filter((a) => a.gruppe && slotGruppen.includes(schluessel(a))).map((a) => a.id);
      const gewaehlt = slotIds.length ? (wahl ?? []) : [];
      if (gewaehlt.some((w) => !slotIds.includes(w))) return json(400, { code: '22023', message: 'Diese Auswahl gehört nicht zum Bundle.' });
      if (slotGruppen.some((k) => gewaehlt.filter((w) => schluessel(drin.find((a) => a.id === w)) === k).length !== 1)) return json(400, { code: '22023', message: 'Bitte wähle bei jeder Variante genau eine aus.' });
      b.aufrufe.buendelWahl = [...(b.aufrufe.buendelWahl ?? []), wahl ?? null];
      const alle = drin.filter((a) => !slotIds.includes(a.id) || gewaehlt.includes(a.id));
      const fehlend = alle.filter((a) => !b.kaeufe.some((k) => k.user_id === b.ich.id && k.artikel_id === a.id));
      if (!fehlend.length) return json(409, { code: '23505', message: 'Du hast schon alles aus diesem Bundle gekauft.' });
      const summeAlle = alle.reduce((n, a) => n + a.preis, 0), fehlt = fehlend.reduce((n, a) => n + a.preis, 0);
      const zahlen = summeAlle === 0 ? bu.preis : Math.round((bu.preis * fehlt) / summeAlle);
      const summe = Math.max(0, b.aura.filter((z) => z.receiver_id === b.ich.id).length + (b.auraKorrektur[b.ich.id] ?? 0));
      if (summe < zahlen) return json(403, { code: '42501', message: `Dafür brauchst du ${zahlen} Aura.` });
      let verteilt = 0;
      fehlend.forEach((a) => { const anteil = fehlt === 0 ? 0 : Math.floor((zahlen * a.preis) / fehlt); verteilt += anteil; b.kaeufe.push({ user_id: b.ich.id, artikel_id: a.id, preis: anteil }); });
      if (zahlen > verteilt) b.kaeufe.find((k) => k.user_id === b.ich.id && k.artikel_id === fehlend[0].id).preis += zahlen - verteilt;
      b.auraKorrektur[b.ich.id] = (b.auraKorrektur[b.ich.id] ?? 0) - zahlen;
      b.aufrufe.buendelKauf = [...(b.aufrufe.buendelKauf ?? []), { buendel, zahlen }];
      return json(200, summe - zahlen);
    }
    if (u.pathname === '/rest/v1/shop_kaeufe' && req.method() === 'GET') return antwort(filtern(b.kaeufe, u.searchParams).map((z) => spalten(z, auswahl)));
    if (u.pathname === '/rest/v1/rpc/shop_kaufen') {
      const { artikel } = req.postDataJSON();
      const a = b.shop.find((x) => x.id === artikel && x.aktiv && (!x.sichtbar_bis || new Date(x.sichtbar_bis) > new Date()));
      if (!a) return json(404, { code: 'P0002', message: 'Dieses Schild gibt es nicht (mehr).' });
      if (b.kaeufe.some((k) => k.user_id === b.ich.id && k.artikel_id === artikel)) return json(409, { code: '23505', message: 'Hast du schon gekauft.' });
      const summe = Math.max(0, b.aura.filter((z) => z.receiver_id === b.ich.id).length + (b.auraKorrektur[b.ich.id] ?? 0));
      if (summe < a.preis) return json(403, { code: '42501', message: `Dafür brauchst du ${a.preis} Aura.` });
      b.kaeufe.push({ user_id: b.ich.id, artikel_id: artikel, preis: a.preis });
      b.auraKorrektur[b.ich.id] = (b.auraKorrektur[b.ich.id] ?? 0) - a.preis;
      return json(200, summe - a.preis);
    }
    if (u.pathname === '/rest/v1/rpc/admin_shop_zuruecksetzen' || u.pathname === '/rest/v1/rpc/admin_tag_zuruecksetzen') { // Migration 0040
      if (b.ich.role !== 'admin') return json(403, { code: '42501', message: 'Nur Admins dürfen das zurücksetzen.' });
      const p = b.leute.find((x) => x.id === b.ich.id);
      let zurueck = 0;
      if (u.pathname.endsWith('shop_zuruecksetzen')) {
        zurueck = b.kaeufe.filter((k) => k.user_id === b.ich.id).reduce((n, k) => n + k.preis, 0);
        b.kaeufe = b.kaeufe.filter((k) => k.user_id !== b.ich.id);
        p.namensschild_artikel = null; p.avatar_deko_artikel = null; p.profil_rahmen_artikel = null; p.profil_effekt_artikel = null;
        b.aufrufe.resetShop = (b.aufrufe.resetShop ?? 0) + 1;
      } else {
        if (p.tag_frei) zurueck = 20;
        p.tag = null; p.tag_symbol = null; p.tag_farbe = null; if ('tag_frei' in p) p.tag_frei = false;
        b.aufrufe.resetTag = (b.aufrufe.resetTag ?? 0) + 1;
      }
      b.auraKorrektur[b.ich.id] = (b.auraKorrektur[b.ich.id] ?? 0) + zurueck;
      b.push('profiles', 'UPDATE', p);
      const summe = Math.max(0, b.aura.filter((z) => z.receiver_id === b.ich.id).length + (b.auraKorrektur[b.ich.id] ?? 0));
      return json(200, summe);
    }
    if (u.pathname === '/rest/v1/rpc/tag_freischalten') { // Migration 0038
      b.aufrufe.tagFrei = (b.aufrufe.tagFrei ?? 0) + 1;
      const summe = Math.max(0, b.aura.filter((z) => z.receiver_id === b.ich.id).length + (b.auraKorrektur[b.ich.id] ?? 0));
      if (b.ich.tag_frei) return json(409, { code: '23505', message: 'Tags sind schon freigeschaltet.' });
      if (summe < 20) return json(403, { code: '42501', message: 'Dafür brauchst du 20 Aura.' });
      b.auraKorrektur[b.ich.id] = (b.auraKorrektur[b.ich.id] ?? 0) - 20;
      b.ich.tag_frei = true;
      b.push('profiles', 'UPDATE', b.leute.find((x) => x.id === b.ich.id));
      return json(200, summe - 20);
    }
    if (u.pathname === '/rest/v1/rpc/tag_entfernen') {
      const { ziel } = req.postDataJSON();
      b.aufrufe.tagWeg = [...(b.aufrufe.tagWeg ?? []), ziel];
      if (b.ich.role === 'member') return json(403, { code: '42501', message: 'Nur Moderation und Admins dürfen Tags entfernen.' });
      const p = b.leute.find((x) => x.id === ziel);
      if (!p) return json(404, { code: 'P0002', message: 'Person nicht gefunden.' });
      p.tag = null;
      b.push('profiles', 'UPDATE', p);
      return json(200, null);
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
        const stumm = b.ich.muted_until && b.ich.muted_until > new Date().toISOString();
        const oberste = kanal && neu.reply_to ? b.nachrichten.find((m) => m.id === neu.reply_to && m.channel_id === kanal.id && !m.reply_to && !m.deleted_at) : null;
        const alsFaden = !!kanal && kanal.is_announcement && neu.kind === 'text' && !neu.attachment_path && !!oberste && !stumm && rang[b.ich.role] >= rang[kanal.min_read_role];
        if (!kanal || (rang[b.ich.role] < rang[kanal.min_write_role] && !alsFaden)) return json(403, { code: '42501', message: 'new row violates row-level security policy for table "messages"' });
        if (b.einfuegeFehler) return json(500, { message: 'Test: Datenbank nicht erreichbar' });
        if (neu.kind === 'sticker' && b.einstellungen.sticker_pause_s > 0) {
          const letzte = Math.max(0, ...b.nachrichten.filter((m) => m.author_id === b.ich.id && m.kind === 'sticker').map((m) => new Date(m.created_at).getTime()));
          const rest = Math.ceil((letzte + b.einstellungen.sticker_pause_s * 1000 - Date.now()) / 1000);
          if (rest > 0) return json(400, { code: 'P0001', message: `Sticker-Pause: bitte noch ${rest} Sekunden warten.` });
        }
        if (neu.kind === 'sticker' && !b.sticker.some((x) => x.id === neu.sticker_id)) return json(409, { code: '23503', message: 'insert or update on table "messages" violates foreign key constraint "messages_sticker_id_fkey"' });
        if (neu.kind === 'image' || neu.kind === 'file') {
          if (!neu.attachment_path || !neu.attachment_path.startsWith(`${b.ich.id}/${neu.channel_id}/`)) return json(400, { code: '23514', message: 'Ungültiger Dateipfad.' });
          if (!b.speicher.has(neu.attachment_path)) return json(400, { code: '23514', message: 'Test: Datei fehlt im Speicher' });
        }
        if (neu.kind === 'voice') {
          if (!neu.attachment_path || !neu.duration_ms || neu.duration_ms < 1 || neu.duration_ms > 600000 || (neu.waveform?.length ?? 0) > 120) return json(400, { code: '23514', message: 'new row for relation "messages" violates check constraint' });
          if (!neu.attachment_path.startsWith(`${b.ich.id}/${neu.channel_id}/`)) return json(400, { code: '23514', message: 'Ungültiger Dateipfad.' });
        }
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
    if (u.pathname === '/rest/v1/voice_sperren' && req.method() === 'GET') {
      const sichtbar = hub.sperren.filter((z) => { const k = b.kanaele.find((c) => c.id === z.channel_id); return k && RANG[b.ich.role] >= RANG[k.min_read_role]; });
      return antwort(filtern(sichtbar, u.searchParams).map((z) => spalten(z, auswahl)));
    }
    if (u.pathname === '/rest/v1/rpc/voice_moderieren') {
      const { kanal, ziel, sperre, minuten } = req.postDataJSON();
      b.aufrufe.voiceModeriert = [...(b.aufrufe.voiceModeriert ?? []), { kanal, ziel, sperre, minuten }];
      const k = b.kanaele.find((c) => c.id === kanal);
      const z = b.leute.find((p) => p.id === ziel);
      if (RANG[b.ich.role] < RANG.moderator) return json(403, { code: '42501', message: 'Nur Moderation darf im Sprachkanal stummschalten oder entfernen.' });
      if (!k || k.kind !== 'voice') return json(404, { code: 'P0002', message: 'Sprachkanal nicht gefunden.' });
      if (!z || z.id === b.ich.id || RANG[z.role] >= RANG[b.ich.role]) return json(403, { code: '42501', message: 'Diese Person lässt sich nicht stummschalten oder entfernen.' });
      const alt = hub.sperren.find((x) => x.channel_id === kanal && x.user_id === ziel && x.art === sperre);
      if (minuten === 0) {
        if (alt) { hub.sperren.splice(hub.sperren.indexOf(alt), 1); for (const s of hub.verbindungen) s.senden('voice_sperren', 'DELETE', null, { channel_id: kanal, user_id: ziel, art: sperre }); }
      } else {
        const neu = { channel_id: kanal, user_id: ziel, art: sperre, bis: new Date(Date.now() + minuten * 60_000).toISOString(), von: b.ich.id };
        if (alt) Object.assign(alt, neu); else hub.sperren.push(neu);
        for (const s of hub.verbindungen) s.senden('voice_sperren', alt ? 'UPDATE' : 'INSERT', neu);
      }
      return route.fulfill({ status: 204, headers: cors });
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
      const pfad = m && !m.deleted_at ? (m.attachment_path ?? null) : null;
      if (m) {
        Object.assign(m, { body: null, deleted_at: new Date().toISOString(), deleted_by: b.ich.id, attachment_path: null, attachment_name: null, attachment_mime: null, attachment_size: null, duration_ms: null, waveform: null });
        b.push('messages', 'UPDATE', m);
      }
      return json(200, pfad); // wie die echte Funktion: der Browser entfernt die Datei
    }
    if (u.pathname === '/rest/v1/rpc/kanal_leeren') { // Migration 0046: wie die echte Funktion (Rangregeln wie delete_message, weich gelöscht)
      const { kanal, anzahl } = req.postDataJSON();
      b.aufrufe.leeren = [...(b.aufrufe.leeren ?? []), { kanal, anzahl }];
      if (b.ich.role === 'member') return json(403, { code: '42501', message: 'Nur Moderation und Admins.' });
      if (anzahl !== null && anzahl !== undefined && anzahl < 1) return json(400, { code: '22023', message: 'Die Anzahl muss mindestens 1 sein.' });
      const rang = { member: 0, moderator: 1, admin: 2 };
      const letzte = b.nachrichten.filter((m) => m.channel_id === kanal && !m.deleted_at)
        .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)) || String(y.id).localeCompare(String(x.id))).slice(0, anzahl ?? Infinity);
      const darf = (m) => b.ich.role === 'admin' || !m.author_id || m.author_id === b.ich.id || rang[b.leute.find((p) => p.id === m.author_id)?.role ?? 'member'] < rang[b.ich.role];
      const ziele = letzte.filter(darf);
      const dateien = ziele.map((m) => m.attachment_path).filter(Boolean);
      for (const m of ziele) {
        Object.assign(m, { body: null, deleted_at: new Date().toISOString(), deleted_by: b.ich.id, attachment_path: null, attachment_name: null, attachment_mime: null, attachment_size: null, duration_ms: null, waveform: null });
        b.push('messages', 'UPDATE', m);
      }
      return json(200, { geloescht: ziele.length, uebersprungen: letzte.length - ziele.length, dateien, ids: ziele.map((m) => m.id) });
    }
    if (u.pathname === '/rest/v1/rpc/nachricht_entfernen') { // Migration 0036
      const { mid } = req.postDataJSON();
      const i = b.nachrichten.findIndex((x) => x.id === mid);
      if (i < 0) return json(200, null);
      const m = b.nachrichten[i];
      if (!m.deleted_at) return json(400, { code: '22023', message: 'Die Nachricht ist nicht gelöscht.' });
      if (m.author_id !== b.ich.id && b.ich.role === 'member') return json(403, { code: '42501', message: 'Nur eigene gelöschte Nachrichten (oder Moderation).' });
      b.nachrichten.splice(i, 1);
      for (const x of b.nachrichten) if (x.reply_to === mid) x.reply_to = null;
      (b.aufrufe.nachrichtEntfernt ??= []).push(mid);
      b.push('messages', 'DELETE', { id: mid }, { id: mid });
      return json(200, null);
    }
    // ---- Push (9d, Migration 0037 und Edge Function `push`): nur das Nötigste; die echte Logik prüfen push-ziele.test.ts und push-funktion.test.ts
    if (u.pathname === '/functions/v1/push') {
      if (!b.pushDa) return json(404, { code: 'NOT_FOUND', message: 'Requested function was not found' }); // wie Supabase, ohne `fehler`
      const { aktion } = req.postDataJSON();
      (b.aufrufe.pushFunktion ??= []).push(aktion);
      if (aktion === 'schluessel') return json(200, { publicKey: ECDH_PUB });
      if (aktion === 'schulplaner') { // der Schulplaner schickt selbst: Geräte laut Schulplaner (b.spGeraete), unabhängig von KlassenTalk+-Abos
        if (b.spFehler) return json(502, { fehler: b.spFehler });
        const n = b.spGeraete ?? 1;
        return json(200, { geraete: n, gesendet: n, abgelaufen: 0 });
      }
      if (aktion === 'test') {
        const meine = b.pushAbos.filter((a) => a.user_id === b.ich.id);
        return json(200, { geraete: meine.length, gesendet: b.pushTestFehlt ? 0 : meine.length, abgelaufen: 0 });
      }
      return json(400, { fehler: 'Ungültige Anfrage.' });
    }
    if (u.pathname === '/rest/v1/rpc/push_abonnieren') {
      if (!b.pushDa) return json(404, { code: 'PGRST202', message: 'Could not find the function public.push_abonnieren' });
      const a = req.postDataJSON();
      (b.aufrufe.pushAbonnieren ??= []).push(a);
      if (!String(a.p_endpoint).startsWith('https://')) return json(400, { code: '23514', message: 'push_abos_endpoint_check' });
      b.pushAbos = b.pushAbos.filter((x) => x.endpoint !== a.p_endpoint);
      b.pushAbos.push({ user_id: b.ich.id, endpoint: a.p_endpoint, p256dh: a.p_p256dh, auth: a.p_auth, geraet: a.p_geraet });
      return route.fulfill({ status: 204, headers: cors });
    }
    if (u.pathname === '/rest/v1/push_abos' || u.pathname === '/rest/v1/push_kanaele') {
      if (!b.pushDa) return json(404, { code: '42P01', message: `relation "public.${u.pathname.split('/').pop()}" does not exist` });
      const abo = u.pathname.endsWith('push_abos');
      const eigene = (abo ? b.pushAbos : b.pushKanaele).filter((x) => x.user_id === b.ich.id);
      if (req.method() === 'GET') return json(200, filtern(eigene, u.searchParams).map((z) => spalten(z, auswahl)));
      if (req.method() === 'POST' && !abo) {
        const z = req.postDataJSON();
        if (b.pushKanaele.some((x) => x.user_id === b.ich.id && x.channel_id === z.channel_id)) return json(409, { code: '23505', message: 'duplicate key value violates unique constraint "push_kanaele_pkey"' });
        b.pushKanaele.push({ user_id: b.ich.id, channel_id: z.channel_id });
        return route.fulfill({ status: 201, headers: cors });
      }
      if (req.method() === 'DELETE') {
        const weg = new Set(filtern(eigene, u.searchParams));
        (b.aufrufe.pushGeloescht ??= []).push({ tabelle: abo ? 'push_abos' : 'push_kanaele', filter: Object.fromEntries(u.searchParams) });
        if (abo) b.pushAbos = b.pushAbos.filter((x) => !weg.has(x)); else b.pushKanaele = b.pushKanaele.filter((x) => !weg.has(x));
        return route.fulfill({ status: 204, headers: cors });
      }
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
    verbindung.broadcastSenden = (topic, event, payload) => {
      const k = verbindung.kanaele.get(topic);
      if (k) sende(k.joinRef, null, topic, 'broadcast', { type: 'broadcast', event, payload });
    };
    verbindung.schliessen = () => ws.close({ code: 1011, reason: 'Test: Verbindung gekappt' });
    b.sockets.add(verbindung);
    hub.verbindungen.add(verbindung);
    verbindung.b = b;
    ws.onClose(() => {
      b.sockets.delete(verbindung);
      hub.verbindungen.delete(verbindung);
      for (const k of verbindung.kanaele.values()) for (const key of k.getrackt) { if (k.topic.startsWith(VOICE)) voiceEntfernen(k.topic, key); else b.praesenzEntfernen(k.topic, key); }
    });
    ws.onMessage((roh) => {
      let teile;
      if (typeof roh !== 'string' && roh[0] === 3) { // Binärer Broadcast (Realtime-Serializer v2: kind 3 = userBroadcastPush)
        const [, jl, rl, tl, el, ml, kodierung] = roh;
        let o = 7;
        const lies = (n) => { const t = roh.subarray(o, o + n).toString('utf8'); o += n; return t; };
        const joinRef = lies(jl); const ref = lies(rl); const topic = lies(tl); const ev = lies(el); lies(ml);
        const nutz = roh.subarray(o).toString('utf8');
        teile = [joinRef, ref, topic, 'broadcast', { type: 'broadcast', event: ev, payload: kodierung === 1 ? JSON.parse(nutz) : nutz }];
      } else teile = JSON.parse(String(roh));
      const [joinRef, ref, topic, event, payload] = teile;
      const antworte = (response = {}) => sende(joinRef, ref, topic, 'phx_reply', { status: 'ok', response });
      if (event === 'phx_join') {
        if (topic.startsWith(VOICE)) { // privater Kanal: Leseregel prüfen (wie realtime.messages-Regel voice_lesen)
          const k = b.kanaele.find((c) => c.id === topic.slice(VOICE.length));
          b.aufrufe.voiceBeitritt = [...(b.aufrufe.voiceBeitritt ?? []), { topic, privat: payload?.config?.private === true }];
          if (payload?.config?.private !== true || !k || k.kind !== 'voice' || RANG[b.ich.role] < RANG[k.min_read_role]) {
            return sende(joinRef, ref, topic, 'phx_reply', { status: 'error', response: { reason: 'Unauthorized: You do not have permissions to read from this Channel topic' } });
          }
        }
        const aenderungen = payload?.config?.postgres_changes ?? [];
        const liste = aenderungen.map((c, i) => ({ id: 1000 + i, event: c.event, schema: c.schema, table: c.table }));
        const presence = payload?.config?.presence ?? {};
        const kanal = { topic, joinRef, ids: new Map(liste.map((c) => [c.table, c.id])), praesenz: !!(presence.enabled || presence.key), schluessel: presence.key || null, getrackt: new Set() };
        verbindung.kanaele.set(topic, kanal);
        antworte({ postgres_changes: liste });
        if (kanal.praesenz) {
          const st = (topic.startsWith(VOICE) ? hub.praesenz : b.praesenz).get(topic) ?? new Map();
          sende(joinRef, null, topic, 'presence_state', Object.fromEntries(st));
        }
      } else if (event === 'presence') {
        const k = verbindung.kanaele.get(topic);
        const art = payload?.event;
        b.aufrufe.track.push({ topic, art, payload: payload?.payload ?? null });
        if (k?.schluessel && topic.startsWith(VOICE)) {
          const kanalId = topic.slice(VOICE.length);
          const kn = b.kanaele.find((c) => c.id === kanalId);
          const gesperrt = hub.sperren.some((z) => z.channel_id === kanalId && z.user_id === b.ich.id && z.art === 'raus' && z.bis > new Date().toISOString());
          const stumm = b.ich.muted_until && b.ich.muted_until > new Date().toISOString();
          if (art === 'track') {
            if (!kn || RANG[b.ich.role] < RANG[kn.min_write_role] || stumm || gesperrt) (b.aufrufe.verweigert ??= []).push({ topic, grund: gesperrt ? 'raus' : stumm ? 'stumm' : 'rolle' });
            else { k.getrackt.add(k.schluessel); voiceSetzen(topic, k.schluessel, payload.payload ?? {}); }
          } else if (art === 'untrack') { k.getrackt.delete(k.schluessel); voiceEntfernen(topic, k.schluessel); }
        } else if (k?.schluessel) {
          if (art === 'track') { k.getrackt.add(k.schluessel); b.praesenzSetzen(topic, k.schluessel, payload.payload ?? {}); }
          else if (art === 'untrack') { k.getrackt.delete(k.schluessel); b.praesenzEntfernen(topic, k.schluessel); }
        }
        antworte();
      } else if (event === 'phx_leave') {
        const k = verbindung.kanaele.get(topic);
        for (const key of k?.getrackt ?? []) { if (topic.startsWith(VOICE)) voiceEntfernen(topic, key); else b.praesenzEntfernen(topic, key); }
        verbindung.kanaele.delete(topic);
        antworte();
      } else if (event === 'broadcast') {
        b.aufrufe.broadcast = [...(b.aufrufe.broadcast ?? []), { topic, event: payload?.event, payload: payload?.payload }];
        if (topic.startsWith(VOICE)) { // an alle anderen im Kanal weiterreichen (wie Realtime, ohne Rückgabe an den Absender)
          const kn = b.kanaele.find((c) => c.id === topic.slice(VOICE.length));
          const stumm = b.ich.muted_until && b.ich.muted_until > new Date().toISOString();
          const gesperrt = hub.sperren.some((z) => z.channel_id === topic.slice(VOICE.length) && z.user_id === b.ich.id && z.art === 'raus' && z.bis > new Date().toISOString());
          if (kn && RANG[b.ich.role] >= RANG[kn.min_write_role] && !stumm && !gesperrt) {
            for (const v of hub.verbindungen) if (v !== verbindung) v.broadcastSenden(topic, payload?.event, payload?.payload);
          }
        }
      } else if (event === 'heartbeat' || event === 'access_token') antworte();
    });
  });
}

// ---- Presence der Sprachkanäle (gemeinsam für alle Backends)
function voiceSetzen(topic, key, meta) {
  const st = hub.praesenz.get(topic) ?? new Map();
  hub.praesenz.set(topic, st);
  const metas = [{ phx_ref: String(Math.random()).slice(2), ...meta }];
  const alt = st.get(key);
  st.set(key, metas);
  for (const v of hub.verbindungen) v.praesenzSenden(topic, 'presence_diff', { joins: { [key]: { metas } }, leaves: alt ? { [key]: { metas: alt } } : {} });
}
function voiceEntfernen(topic, key) {
  const st = hub.praesenz.get(topic);
  if (!st?.has(key)) return;
  const metas = st.get(key);
  st.delete(key);
  for (const v of hub.verbindungen) v.praesenzSenden(topic, 'presence_diff', { joins: {}, leaves: { [key]: { metas } } });
}

// Für Tests: einen „Geist“ in die Presence setzen (Eintrag ohne Lebenszeichen, wie nach einer abgestürzten Seite)
hub.geist = (topic, key, meta = {}) => voiceSetzen(topic, key, meta);
