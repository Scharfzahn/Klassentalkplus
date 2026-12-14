// Edge Function "delete-account": löscht das eigene Konto samt Dateien (Datenschutz).
// Aufruf nur angemeldet (verify_jwt = true). Body: { "bestaetigt": true }
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, herkunftOk, json, kleinesJson } from '../_shared/http.ts';

const BUCKET = 'chat-files';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { fehler: 'Nur POST.' });
  if (!herkunftOk(req)) return json(req, 403, { fehler: 'Nicht erlaubt.' });

  const body = await kleinesJson(req);
  if (body?.bestaetigt !== true) return json(req, 400, { fehler: 'Bitte das Löschen bestätigen.' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const dienst = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const admin = createClient(url, dienst, opts);

  const { data: u, error } = await admin.auth.getUser(token);
  if (error || !u.user) return json(req, 401, { fehler: 'Nicht angemeldet.' });
  const uid = u.user.id;

  // Der letzte Admin darf nicht gehen, sonst ist niemand mehr für die Rollen da.
  const me = (await admin.from('profiles').select('role').eq('id', uid).maybeSingle()).data;
  if (me?.role === 'admin') {
    const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin');
    if ((count ?? 0) <= 1) {
      return json(req, 409, { fehler: 'Du bist der letzte Admin. Gib die Admin-Rolle zuerst an jemand anderen ab.' });
    }
  }

  // Dateien: <uid>/<kanal>/<datei> – erst die Dateien, dann das Konto
  const speicher = admin.storage.from(BUCKET);
  const ordner = await speicher.list(uid, { limit: 1000 });
  for (const kanal of ordner.data ?? []) {
    for (let runde = 0; runde < 50; runde++) {
      const dateien = await speicher.list(`${uid}/${kanal.name}`, { limit: 1000 });
      const pfade = (dateien.data ?? []).filter((d) => d.id).map((d) => `${uid}/${kanal.name}/${d.name}`);
      if (!pfade.length) break;
      const weg = await speicher.remove(pfade);
      if (weg.error) {
        console.error('delete-account: Dateien entfernen', weg.error.message);
        return json(req, 500, { fehler: 'Dateien konnten nicht gelöscht werden. Bitte später nochmal versuchen.' });
      }
    }
  }

  // Profilbilder: <uid>/<datei> im Bucket "avatars"
  const bilder = admin.storage.from('avatars');
  for (let runde = 0; runde < 50; runde++) {
    const liste = await bilder.list(uid, { limit: 1000 });
    const pfade = (liste.data ?? []).filter((d) => d.id).map((d) => `${uid}/${d.name}`);
    if (!pfade.length) break;
    const weg = await bilder.remove(pfade);
    if (weg.error) {
      console.error('delete-account: Profilbild entfernen', weg.error.message);
      return json(req, 500, { fehler: 'Dateien konnten nicht gelöscht werden. Bitte später nochmal versuchen.' });
    }
  }

  const del = await admin.auth.admin.deleteUser(uid); // Cascade löscht Profil, Nachrichten, Reaktionen, Abos …
  if (del.error) {
    console.error('delete-account: deleteUser', del.error.status);
    return json(req, 500, { fehler: 'Konto konnte nicht gelöscht werden.' });
  }
  return json(req, 200, { ok: true });
});
