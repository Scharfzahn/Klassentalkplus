// Edge Function "login": tauscht den Schulplaner-Ausweis gegen eine Supabase-Sitzung.
// Aufruf ohne Anmeldung (verify_jwt = false) – der Ausweis ist der Nachweis.
// Secrets: SCHULPLANER_KEY (hex, aus dem Schulplaner), optional ALLOWED_ORIGINS.
// SPDX-License-Identifier: AGPL-3.0-or-later
import { createClient } from 'npm:@supabase/supabase-js@2';
import { AusweisError, ausweisPruefen, platzhalterMail } from '../_shared/ausweis.ts';
import { corsHeaders, herkunftOk, json, kleinesJson } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { fehler: 'Nur POST.' });
  if (!herkunftOk(req)) return json(req, 403, { fehler: 'Diese Seite darf sich hier nicht anmelden.' });

  const body = await kleinesJson(req);
  if (!body) return json(req, 400, { fehler: 'Ungültige Anfrage.' });

  const schluessel = Deno.env.get('SCHULPLANER_KEY');
  if (!schluessel) {
    console.error('login: SCHULPLANER_KEY fehlt');
    return json(req, 500, { fehler: 'Die Anmeldung ist noch nicht eingerichtet.' });
  }

  // 1) Ausweis prüfen (Unterschrift, Zielseite, Laufzeit, Anfrage-Kennung)
  let ausweis;
  try {
    ausweis = await ausweisPruefen(body.ausweis, body.state, schluessel);
  } catch (e) {
    if (e instanceof AusweisError) {
      if (e.code === 'schluessel') {
        console.error('login: SCHULPLANER_KEY ist kein gültiger Hex-Schlüssel');
        return json(req, 500, { fehler: 'Die Anmeldung ist noch nicht richtig eingerichtet.' });
      }
      return json(req, 401, { fehler: e.message, code: e.code });
    }
    console.error('login: unerwarteter Fehler bei der Prüfung');
    return json(req, 500, { fehler: 'Unerwarteter Fehler.' });
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 2) Einmal-Nutzung: dieselbe Kennung klappt nie ein zweites Mal
  const benutzt = await admin.from('used_login_tokens').insert({ nonce: ausweis.nonce, sp_id: ausweis.sub });
  if (benutzt.error) {
    if (benutzt.error.code === '23505') {
      return json(req, 401, { fehler: 'Dieser Ausweis wurde schon benutzt. Bitte neu anmelden.', code: 'benutzt' });
    }
    console.error('login: used_login_tokens', benutzt.error.code);
    return json(req, 500, { fehler: 'Unerwarteter Fehler.' });
  }
  // alte Einträge aufräumen (Ausweise gelten nur 2 Minuten, ein Tag Vorrat reicht)
  await admin.from('used_login_tokens').delete().lt('used_at', new Date(Date.now() - 86_400_000).toISOString());

  // 3) Konto + Profil finden oder anlegen
  let profil = (await admin.from('profiles').select('id, display_name').eq('sp_id', ausweis.sub).maybeSingle()).data;
  let email: string;
  if (profil) {
    const u = await admin.auth.admin.getUserById(profil.id);
    if (u.error || !u.data.user?.email) {
      console.error('login: Konto zum Profil fehlt');
      return json(req, 500, { fehler: 'Unerwarteter Fehler.' });
    }
    email = u.data.user.email;
    if (profil.display_name !== ausweis.name) {
      await admin.from('profiles').update({ display_name: ausweis.name }).eq('id', profil.id);
    }
  } else {
    email = await platzhalterMail(ausweis.sub);
    const neu = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (neu.error || !neu.data.user) {
      // Zwei erste Anmeldungen gleichzeitig? Dann gibt es das Profil inzwischen.
      profil = (await admin.from('profiles').select('id').eq('sp_id', ausweis.sub).maybeSingle()).data as typeof profil;
      if (!profil) {
        console.error('login: createUser', neu.error?.status);
        return json(req, 409, { fehler: 'Das hat gerade nicht geklappt. Bitte nochmal anmelden.' });
      }
    } else {
      const ins = await admin.from('profiles').insert({
        id: neu.data.user.id, sp_id: ausweis.sub, display_name: ausweis.name,
      });
      if (ins.error) {
        await admin.auth.admin.deleteUser(neu.data.user.id); // nichts halb Angelegtes zurücklassen
        console.error('login: Profil anlegen', ins.error.code);
        return json(req, 500, { fehler: 'Unerwarteter Fehler.' });
      }
    }
  }

  // 4) Einmal-Anmeldelink erzeugen (es wird keine Mail verschickt); der Browser löst ihn mit verifyOtp ein
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  const tokenHash = link.data?.properties?.hashed_token;
  if (link.error || !tokenHash) {
    console.error('login: generateLink', link.error?.status);
    return json(req, 500, { fehler: 'Unerwarteter Fehler.' });
  }
  return json(req, 200, { token_hash: tokenHash, type: 'magiclink', name: ausweis.name });
});
