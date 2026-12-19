// Edge Function "push": Web-Push an die Geräte. Läuft mit verify_jwt = false und prüft selbst (siehe unten).
//   { aktion: 'schluessel' }  (Nutzer-JWT)         → { publicKey }  – erzeugt beim allerersten Aufruf das VAPID-Schlüsselpaar und speichert es in push_konfig
//   { aktion: 'test' }        (Nutzer-JWT)         → { geraete, gesendet, abgelaufen }  – Test-Mitteilung an die eigenen Geräte
//   { aktion: 'schulplaner' } (Nutzer-JWT)         → { geraete, gesendet, abgelaufen }  – lässt den SCHULPLANER eine Mitteilung an dich schicken (signierte Anfrage an
//        POST <Schulplaner>/api/partner/klassentalk/erinnerung mit SCHULPLANER_KEY). Sie kommt aus dessen eigenem Service Worker, ein Tipp öffnet also die Schulplaner-App.
//   { aktion: 'nachricht', id: <Nachricht-ID> }    → { empfaenger, gesendet, abgelaufen, fehler }
//        Aufrufer ist der Datenbank-Trigger (Migration 0037, pg_net) mit dem Kopf x-push-geheimnis (Wert aus push_konfig.geheimnis).
//        Wer die Mitteilung bekommt, entscheidet _shared/push-ziele.ts; verschickt wird mit _shared/webpush.ts.
// Abos, auf die der Push-Dienst mit 404/410 antwortet, werden gelöscht. Der Nachrichtentext steht nie in der Mitteilung.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createClient } from 'npm:@supabase/supabase-js@2';
import { erinnerungsAusweis } from '../_shared/ausweis.ts';
import { corsHeaders, herkunftOk, json, kleinesJson } from '../_shared/http.ts';
import { pushZiele, type Abo, type Kanal, type Nachricht, type Person } from '../_shared/push-ziele.ts';
import { senden, vapidErzeugen, type VapidSchluessel } from '../_shared/webpush.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUBJECT = Deno.env.get('PUSH_SUBJECT') ?? 'https://scharfzahn.github.io/Klassentalkplus/'; // RFC 8292: mailto: oder https-Adresse, keine persönlichen Daten
const GLEICHZEITIG = 10;      // so viele Geräte gleichzeitig ansprechen
const MAX_ALTER_MS = 15 * 60_000; // ältere Nachrichten lösen keine Mitteilung mehr aus (z. B. nach einem erneuten Aufruf)
const TEMPO_MAX = 5;          // Test-Mitteilungen je Person …
const TEMPO_MS = 60_000;      // … pro Minute (je laufender Instanz)
const SCHULPLANER_URL = (Deno.env.get('SCHULPLANER_URL') ?? 'https://schulplaner.cyou').replace(/\/+$/, ''); // die Adresse kommt nie vom Client
const tempo = new Map<string, number[]>();

/** Vergleich ohne Zeitunterschied (Geheimnis). */
function gleich(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

type Konfig = { vapid_public: string | null; vapid_private: string | null; geheimnis: string };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { fehler: 'Nur POST.' });
  const body = await kleinesJson(req);
  if (!body) return json(req, 400, { fehler: 'Ungültige Anfrage.' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

  async function konfigLaden(): Promise<Konfig | null> {
    const { data, error } = await admin.from('push_konfig').select('vapid_public, vapid_private, geheimnis').maybeSingle();
    return error ? null : (data as Konfig | null);
  }
  /** Schlüssel laden; gibt es noch keine, jetzt erzeugen (nur der erste Aufruf gewinnt). */
  async function schluessel(): Promise<{ publicKey: string; schluessel: VapidSchluessel } | null> {
    let k = await konfigLaden();
    if (!k) return null;
    if (!k.vapid_public || !k.vapid_private) {
      const neu = await vapidErzeugen();
      await admin.from('push_konfig').update({ vapid_public: neu.publicKey, vapid_private: JSON.stringify(neu.privateJwk) }).eq('id', true).is('vapid_public', null);
      k = await konfigLaden(); // bei gleichzeitigem Aufruf gilt, was zuerst gespeichert wurde
      if (!k?.vapid_public || !k.vapid_private) return null;
    }
    return { publicKey: k.vapid_public, schluessel: { publicKey: k.vapid_public, privateJwk: JSON.parse(k.vapid_private) } };
  }
  /** Mitteilungen verschicken; Abos mit 404/410 löschen. */
  async function verschicken(ziele: { abos: Abo[]; nachricht: unknown }[], vapid: VapidSchluessel) {
    const jobs = ziele.flatMap((z) => z.abos.map((abo) => ({ abo, nachricht: z.nachricht })));
    let gesendet = 0, fehler = 0;
    const weg: string[] = [];
    for (let i = 0; i < jobs.length; i += GLEICHZEITIG) {
      await Promise.all(jobs.slice(i, i + GLEICHZEITIG).map(async (j) => {
        try {
          const r = await senden(j.abo, j.nachricht, SUBJECT, vapid);
          if (r.ok) gesendet++; else if (r.abgelaufen) weg.push(j.abo.endpoint); else fehler++;
        } catch { fehler++; }
      }));
    }
    if (weg.length) await admin.from('push_abos').delete().in('endpoint', weg);
    return { gesendet, abgelaufen: weg.length, fehler };
  }

  try {
    // --- Aufruf des Datenbank-Triggers: eigene Prüfung über das gemeinsame Geheimnis (kein Browser, keine Herkunft)
    const geheimnis = req.headers.get('x-push-geheimnis');
    if (geheimnis !== null) {
      const k = await konfigLaden();
      if (!k || !geheimnis || !gleich(geheimnis, k.geheimnis)) return json(req, 401, { fehler: 'Nicht erlaubt.' });
      if (body.aktion !== 'nachricht' || !UUID.test(String(body.id))) return json(req, 400, { fehler: 'Ungültige Anfrage.' });
      const s = await schluessel();
      if (!s) return json(req, 503, { fehler: 'Push ist noch nicht eingerichtet.' });

      const { data: m } = await admin.from('messages').select('id, channel_id, author_id, kind, body, reply_to, deleted_at, created_at').eq('id', String(body.id)).maybeSingle();
      if (!m || m.deleted_at || Date.now() - Date.parse(m.created_at) > MAX_ALTER_MS) return json(req, 200, { empfaenger: 0, gesendet: 0, abgelaufen: 0, fehler: 0 });
      const [{ data: kanal }, { data: personen }, { data: abos }, { data: kanalAbos }] = await Promise.all([
        admin.from('channels').select('id, name, is_announcement, min_read_role').eq('id', m.channel_id).maybeSingle(),
        admin.from('profiles').select('id, display_name, role, muted_until, shop_ping, push_erwaehnungen, push_ankuendigungen'),
        admin.from('push_abos').select('user_id, endpoint, p256dh, auth'),
        admin.from('push_kanaele').select('user_id').eq('channel_id', m.channel_id),
      ]);
      if (!kanal) return json(req, 200, { empfaenger: 0, gesendet: 0, abgelaufen: 0, fehler: 0 });
      const ziele = pushZiele({
        nachricht: m as Nachricht, kanal: kanal as Kanal, personen: (personen ?? []) as Person[], abos: (abos ?? []) as Abo[],
        kanalAbos: (kanalAbos ?? []).map((r: { user_id: string }) => r.user_id),
      });
      const r = await verschicken(ziele, s.schluessel);
      return json(req, 200, { empfaenger: ziele.length, ...r });
    }

    // --- Aufrufe aus der App: nur von der Web-App, nur angemeldet
    if (!herkunftOk(req)) return json(req, 403, { fehler: 'Nicht erlaubt.' });
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u, error } = await admin.auth.getUser(token);
    if (error || !u.user) return json(req, 401, { fehler: 'Nicht angemeldet.' });
    const { data: ich } = await admin.from('profiles').select('id').eq('id', u.user.id).maybeSingle();
    if (!ich) return json(req, 403, { fehler: 'Nicht erlaubt.' });

    if (body.aktion === 'schluessel') {
      const s = await schluessel();
      return s ? json(req, 200, { publicKey: s.publicKey }) : json(req, 503, { fehler: 'Push ist noch nicht eingerichtet.' });
    }
    if (body.aktion === 'test' || body.aktion === 'schulplaner') {
      const jetzt = Date.now();
      const letzte = (tempo.get(ich.id) ?? []).filter((t) => jetzt - t < TEMPO_MS);
      if (letzte.length >= TEMPO_MAX) return json(req, 429, { fehler: 'Zu viele Anfragen. Warte kurz.' });
      tempo.set(ich.id, [...letzte, jetzt]);

      if (body.aktion === 'schulplaner') {
        const schluesselHex = Deno.env.get('SCHULPLANER_KEY');
        if (!schluesselHex) return json(req, 503, { fehler: 'Die Verbindung zum Schulplaner ist noch nicht eingerichtet.' });
        const { data: konto } = await admin.from('profiles').select('sp_id').eq('id', ich.id).maybeSingle();
        if (!konto?.sp_id) return json(req, 403, { fehler: 'Nicht erlaubt.' });
        let antwort: Response;
        try {
          antwort = await fetch(`${SCHULPLANER_URL}/api/partner/klassentalk/erinnerung`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000),
            body: JSON.stringify({ ausweis: await erinnerungsAusweis(String(konto.sp_id), schluesselHex) }),
          });
        } catch { return json(req, 502, { fehler: 'Der Schulplaner ist gerade nicht erreichbar.' }); }
        if (antwort.status === 404) return json(req, 502, { fehler: 'Dein Schulplaner-Konto wurde nicht gefunden.' });
        if (antwort.status === 429) return json(req, 429, { fehler: 'Zu viele Anfragen. Warte kurz.' });
        if (!antwort.ok) return json(req, 502, { fehler: 'Der Schulplaner hat die Anfrage nicht angenommen.' });
        const d = await antwort.json().catch(() => ({})) as { geraete?: unknown; geschickt?: unknown };
        return json(req, 200, { geraete: Number(d.geraete) || 0, gesendet: Number(d.geschickt) || 0, abgelaufen: 0 });
      }

      const s = await schluessel();
      if (!s) return json(req, 503, { fehler: 'Push ist noch nicht eingerichtet.' });
      const { data: abos } = await admin.from('push_abos').select('user_id, endpoint, p256dh, auth').eq('user_id', ich.id);
      const meine = (abos ?? []) as Abo[];
      const r = await verschicken([{ abos: meine, nachricht: { titel: 'KlassenTalk+', text: 'Mitteilungen funktionieren.', url: './', tag: 'test' } }], s.schluessel);
      return json(req, 200, { geraete: meine.length, gesendet: r.gesendet, abgelaufen: r.abgelaufen });
    }
    return json(req, 400, { fehler: 'Ungültige Anfrage.' });
  } catch {
    return json(req, 500, { fehler: 'Das hat nicht geklappt.' });
  }
});
