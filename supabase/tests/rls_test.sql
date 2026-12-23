-- RLS-Tests für KlassenTalk+ (laufen auf Postgres mit stub_supabase.sql, siehe run.sh).
-- Jeder Test meldet sich als bestimmte Person an (Rolle "authenticated" + JWT-Kennung).
-- SPDX-License-Identifier: AGPL-3.0-or-later
\set ON_ERROR_STOP on
\set QUIET on

create schema t;
grant usage on schema t to public;

create function t.login(u uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false);
  execute 'set role authenticated';
end $$;
create function t.anon() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  execute 'set role anon';
end $$;
create function t.service() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claim.sub', '', false);
  execute 'set role service_role';
end $$;
create function t.root() returns void language plpgsql as $$ begin reset role; end $$;

-- erwartet einen Fehler (optional mit Textteil)
create function t.fails(label text, stmt text, expect text default null) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if expect is not null and sqlerrm not ilike '%' || expect || '%' then
      raise exception 'FEHLER [%]: falscher Fehler: %', label, sqlerrm;
    end if;
    raise notice 'ok   %', label;
    return;
  end;
  raise exception 'FEHLER [%]: hätte scheitern müssen', label;
end $$;

create function t.eq(label text, got anyelement, want anyelement) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'FEHLER [%]: bekommen %, erwartet %', label, got, want;
  end if;
  raise notice 'ok   %', label;
end $$;

grant execute on all functions in schema t to public;

-- Personen: A = Admin, M = Moderator, B und C = Mitglieder, X = Konto ohne Profil
insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-000000000001', 'a@x'), ('a0000000-0000-0000-0000-000000000002', 'm@x'),
  ('a0000000-0000-0000-0000-000000000003', 'b@x'), ('a0000000-0000-0000-0000-000000000004', 'c@x'),
  ('a0000000-0000-0000-0000-000000000009', 'x@x');
insert into public.profiles (id, sp_id, display_name, role) values
  ('a0000000-0000-0000-0000-000000000001', 'sp1', 'Admin',  'admin'),
  ('a0000000-0000-0000-0000-000000000002', 'sp2', 'Mod',    'moderator'),
  ('a0000000-0000-0000-0000-000000000003', 'sp3', 'Berta',  'member'),
  ('a0000000-0000-0000-0000-000000000004', 'sp4', 'Carlo',  'member');


-- Hilfsvariablen: Kanal-IDs
select id as ch_all from public.channels where name = 'allgemein' \gset
select id as ch_ank from public.channels where name = 'ankündigungen' \gset
select id as ch_hw  from public.channels where name = 'hausaufgaben' \gset
insert into public.channels (name, min_read_role, min_write_role) values ('mods', 'moderator', 'moderator');
select id as ch_mods from public.channels where name = 'mods' \gset
select format('create function t.ch_%s() returns uuid language sql as $f$ select %L::uuid $f$', k, v)
  from (values ('all', :'ch_all'), ('ank', :'ch_ank'), ('hw', :'ch_hw'), ('mods', :'ch_mods')) as x(k, v) \gexec
grant execute on all functions in schema t to public;

\echo === Zugriff ohne Profil / anonym ===
do $$ begin
  perform t.anon();
  perform t.fails('anon darf Kanäle nicht lesen', 'select * from public.channels', 'permission denied');
  perform t.login('a0000000-0000-0000-0000-000000000009');
  perform t.eq('Konto ohne Profil sieht keine Kanäle', (select count(*) from public.channels), 0::bigint);
  perform t.eq('Konto ohne Profil sieht keine Profile', (select count(*) from public.profiles), 0::bigint);
  perform t.fails('Konto ohne Profil darf nicht schreiben',
    format('insert into public.messages (channel_id, body) values (%L, ''hi'')', t.ch_all()), 'row-level security');
  perform t.root();
end $$;

\echo === Kanäle und Rollen ===
do $$ begin
  perform t.login('a0000000-0000-0000-0000-000000000003');
  perform t.eq('Mitglied sieht 4 Kanäle (nicht #mods)', (select count(*) from public.channels), 4::bigint);
  perform t.fails('Mitglied darf keinen Kanal anlegen',
    'insert into public.channels (name) values (''neu'')', 'row-level security');
  perform t.login('a0000000-0000-0000-0000-000000000002');
  perform t.eq('Moderator sieht 5 Kanäle', (select count(*) from public.channels), 5::bigint);
  perform t.fails('Moderator darf keinen Kanal anlegen',
    'insert into public.channels (name) values (''neu'')', 'row-level security');
  perform t.login('a0000000-0000-0000-0000-000000000001');
  insert into public.channels (name, position) values ('neu', 9);
  update public.channels set name = 'neu2' where name = 'neu';
  perform t.eq('Admin legt an und benennt um', (select count(*) from public.channels where name = 'neu2'), 1::bigint);
  delete from public.channels where name = 'neu2';
  insert into public.channels (name, position) values ('Mathe-Übung', 9);
  perform t.eq('Großbuchstaben im Kanalnamen erlaubt', (select count(*) from public.channels where name = 'Mathe-Übung'), 1::bigint);
  perform t.fails('Name ohne Rücksicht auf Groß/Klein eindeutig', 'insert into public.channels (name) values (''MATHE-ÜBUNG'')', 'unique');
  perform t.fails('Leerzeichen im Kanalnamen verboten', 'insert into public.channels (name) values (''Mathe Übung'')', 'check');
  delete from public.channels where name = 'Mathe-Übung';
  perform t.eq('Admin löscht Kanal', (select count(*) from public.channels where name = 'neu2'), 0::bigint);
  perform t.fails('Schreibrolle unter Leserolle verboten',
    'insert into public.channels (name, min_read_role, min_write_role) values (''bad'', ''admin'', ''member'')', 'check');
  perform t.root();
end $$;

\echo === Nachrichten schreiben ===
do $$
declare n int; mid uuid;
begin
  perform t.login('a0000000-0000-0000-0000-000000000003');
  insert into public.messages (channel_id, body) values (t.ch_all(), 'Hallo von Berta');
  perform t.eq('Autor wird automatisch gesetzt',
    (select author_id from public.messages where body = 'Hallo von Berta'), 'a0000000-0000-0000-0000-000000000003'::uuid);
  perform t.fails('Fremde author_id nicht setzbar',
    format('insert into public.messages (channel_id, body, author_id) values (%L, ''x'', %L)', t.ch_all(), 'a0000000-0000-0000-0000-000000000004'),
    'permission denied');
  perform t.fails('Mitglied darf nicht in #ankündigungen schreiben',
    format('insert into public.messages (channel_id, body) values (%L, ''x'')', t.ch_ank()), 'row-level security');
  perform t.fails('Mitglied darf nicht in #mods schreiben',
    format('insert into public.messages (channel_id, body) values (%L, ''x'')', t.ch_mods()), 'row-level security');
  perform t.fails('Payload (Umfragen) nicht vom Browser setzbar',
    format('insert into public.messages (channel_id, kind, payload) values (%L, ''poll'', ''{}'')', t.ch_all()), 'permission denied');
  perform t.fails('Mitglied darf keine Bot-/Umfrage-Nachricht fälschen',
    format('insert into public.messages (channel_id, kind, body) values (%L, ''poll'', ''Fake'')', t.ch_all()), 'row-level security');
  perform t.fails('bot_slug nicht vom Browser setzbar',
    format('insert into public.messages (channel_id, body, bot_slug) values (%L, ''x'', ''hilfe'')', t.ch_all()), 'permission denied');
  perform t.fails('Leerer Text verboten',
    format('insert into public.messages (channel_id, body) values (%L, ''   '')', t.ch_all()), 'check');
  perform t.fails('Fremder Dateipfad verboten',
    format('insert into public.messages (channel_id, kind, attachment_path, duration_ms) values (%L, ''voice'', %L, 1000)',
      t.ch_all(), 'a0000000-0000-0000-0000-000000000004/' || t.ch_all() || '/x.webm'), 'Dateipfad');
  insert into public.messages (channel_id, kind, attachment_path, duration_ms, waveform)
    values (t.ch_all(), 'voice', 'a0000000-0000-0000-0000-000000000003/' || t.ch_all() || '/v.webm', 2500, '{10,50,90}');
  perform t.eq('Eigene Sprachnachricht ok', (select count(*) from public.messages where kind = 'voice'), 1::bigint);

  -- Antworten nur im selben Kanal
  select id into mid from public.messages where body = 'Hallo von Berta';
  insert into public.messages (channel_id, body, reply_to) values (t.ch_all(), 'Antwort', mid);
  perform t.fails('Antwort über Kanalgrenze verboten',
    format('insert into public.messages (channel_id, body, reply_to) values (%L, ''x'', %L)', t.ch_hw(), mid), 'selben Kanal');

  perform t.login('a0000000-0000-0000-0000-000000000001');
  insert into public.messages (channel_id, body) values (t.ch_ank(), 'Wichtig: Klassenfahrt!');
  perform t.eq('Admin schreibt in #ankündigungen', (select count(*) from public.messages where channel_id = t.ch_ank()), 1::bigint);

  -- Lesen: Mitglied sieht #mods-Nachrichten nicht
  insert into public.messages (channel_id, body) values (t.ch_mods(), 'geheim');
  perform t.login('a0000000-0000-0000-0000-000000000003');
  perform t.eq('Mitglied sieht #mods nicht', (select count(*) from public.messages where channel_id = t.ch_mods()), 0::bigint);
  perform t.root();
end $$;

\echo === Bearbeiten und Löschen ===
do $$
declare mid uuid; mid_c uuid; mid_a uuid; rc int; pth text;
begin
  perform t.login('a0000000-0000-0000-0000-000000000004');
  insert into public.messages (channel_id, body) values (t.ch_all(), 'Carlos Nachricht');
  select id into mid_c from public.messages where body = 'Carlos Nachricht';
  perform t.login('a0000000-0000-0000-0000-000000000003');
  select id into mid from public.messages where body = 'Hallo von Berta';
  update public.messages set body = 'Hallo (bearbeitet)' where id = mid;
  perform t.eq('Eigene Nachricht bearbeiten setzt edited_at',
    (select edited_at is not null from public.messages where id = mid), true);
  update public.messages set body = 'gehackt' where id = mid_c;
  get diagnostics rc = row_count;
  perform t.eq('Fremde Nachricht bearbeiten: 0 Zeilen', rc, 0);
  perform t.fails('Autor nicht änderbar',
    format('update public.messages set author_id = %L where id = %L', 'a0000000-0000-0000-0000-000000000004', mid), 'permission denied');
  perform t.fails('Direktes DELETE verboten',
    format('delete from public.messages where id = %L', mid), 'permission denied');
  perform t.fails('Fremde Nachricht löschen verboten', format('select public.delete_message(%L)', mid_c), 'Nur eigene');

  -- Moderator: darf Mitglieder löschen, nicht Admins
  perform t.login('a0000000-0000-0000-0000-000000000002');
  perform public.delete_message(mid_c);
  perform t.eq('Moderator löscht fremde Nachricht',
    (select deleted_at is not null and body is null from public.messages where id = mid_c), true);
  select id into mid_a from public.messages where channel_id = t.ch_ank() limit 1;
  perform t.fails('Moderator darf Admin-Nachricht nicht löschen', format('select public.delete_message(%L)', mid_a), 'Nicht erlaubt');

  -- eigene Sprachnachricht löschen gibt den Pfad zurück
  perform t.login('a0000000-0000-0000-0000-000000000003');
  select public.delete_message(id) into pth from public.messages where kind = 'voice';
  perform t.eq('delete_message liefert Dateipfad', pth is not null, true);
  perform t.root();
end $$;

\echo === Rollen und Stummschaltung ===
do $$ begin
  perform t.login('a0000000-0000-0000-0000-000000000003');
  perform t.fails('Mitglied kann Rolle nicht direkt setzen',
    'update public.profiles set role = ''admin'' where id = auth.uid()', 'permission denied');
  perform t.fails('Mitglied kann sich nicht selbst stummschalten aufheben',
    'update public.profiles set muted_until = null where id = auth.uid()', 'permission denied');
  perform t.fails('Mitglied ruft set_role nicht', 'select public.set_role(auth.uid(), ''admin'')', 'Nur Admins');
  perform t.fails('Mitglied kann nicht stummschalten',
    'select public.set_mute(''a0000000-0000-0000-0000-000000000004'', now() + interval ''1 hour'')', 'Nur Moderation');
  update public.profiles set status_manual = 'studying' where id = auth.uid();
  perform t.eq('Eigenen Status setzen', (select status_manual::text from public.profiles where id = auth.uid()), 'studying');

  perform t.login('a0000000-0000-0000-0000-000000000002');
  perform t.fails('Moderator ändert keine Rollen', 'select public.set_role(''a0000000-0000-0000-0000-000000000004'', ''moderator'')', 'Nur Admins');
  perform t.fails('Moderator schaltet Admin nicht stumm',
    'select public.set_mute(''a0000000-0000-0000-0000-000000000001'', now() + interval ''1 hour'')', 'nicht stummschalten');
  perform t.fails('Mehr als 30 Tage verboten',
    'select public.set_mute(''a0000000-0000-0000-0000-000000000003'', now() + interval ''31 days'')', '30 Tagen');
  perform public.set_mute('a0000000-0000-0000-0000-000000000003', now() + interval '1 hour');

  perform t.login('a0000000-0000-0000-0000-000000000003');
  perform t.fails('Stummgeschaltet: Schreiben verboten',
    format('insert into public.messages (channel_id, body) values (%L, ''x'')', t.ch_all()), 'row-level security');
  perform t.fails('Stummgeschaltet: Datei-Upload verboten',
    format('insert into storage.objects (bucket_id, name) values (''chat-files'', %L)',
      'a0000000-0000-0000-0000-000000000003/' || t.ch_all() || '/z.png'), 'row-level security');

  perform t.login('a0000000-0000-0000-0000-000000000002');
  perform public.set_mute('a0000000-0000-0000-0000-000000000003', null);
  perform t.login('a0000000-0000-0000-0000-000000000003');
  insert into public.messages (channel_id, body) values (t.ch_all(), 'wieder da');
  perform t.eq('Nach Aufheben wieder schreibbar', (select count(*) from public.messages where body = 'wieder da'), 1::bigint);

  perform t.login('a0000000-0000-0000-0000-000000000001');
  perform public.set_role('a0000000-0000-0000-0000-000000000004', 'moderator');
  perform t.eq('Admin vergibt Rolle', (select role::text from public.profiles where id = 'a0000000-0000-0000-0000-000000000004'), 'moderator');
  perform public.set_role('a0000000-0000-0000-0000-000000000004', 'member');
  perform t.fails('Admin ändert eigene Rolle nicht', 'select public.set_role(auth.uid(), ''member'')', 'eigene Rolle');
  perform t.root();
end $$;

\echo === Lesebestätigung ===
do $$
declare mid_ank uuid; rc int;
begin
  select id into mid_ank from public.messages where channel_id = t.ch_ank() limit 1;
  perform t.login('a0000000-0000-0000-0000-000000000003');
  perform public.mark_read(t.ch_ank());
  perform public.mark_read(t.ch_all());
  perform t.eq('Ankündigung: eigene Lesezeile', (select count(*) from public.message_reads), 1::bigint);
  perform t.eq('Normaler Chat: keine Zeile pro Nachricht', (select count(*) from public.channel_reads where channel_id = t.ch_all()), 1::bigint);
  perform t.fails('Direkt in message_reads schreiben verboten',
    format('insert into public.message_reads (message_id, user_id) values (%L, auth.uid())', mid_ank), 'permission denied');
  perform t.fails('Mitglied sieht keine Namen', format('select * from public.announcement_readers(%L)', mid_ank), 'Nur Autor');
  perform t.eq('Statistik für alle', (select read_count from public.announcement_stats(mid_ank)), 1);
  perform t.fails('Kein mark_read für unsichtbaren Kanal', format('select public.mark_read(%L)', t.ch_mods()), 'Kein Zugriff');

  perform t.login('a0000000-0000-0000-0000-000000000004');
  perform t.eq('C sieht Bertas Lesezeile nicht', (select count(*) from public.message_reads), 0::bigint);
  perform public.mark_read(t.ch_ank());

  perform t.login('a0000000-0000-0000-0000-000000000001');
  perform t.eq('Autor sieht alle Namen', (select count(*) from public.announcement_readers(mid_ank)), 2::bigint);
  perform t.eq('Autor sieht alle Zeilen', (select count(*) from public.message_reads), 2::bigint);

  -- normale Chats: Lesebestätigung abschaltbar
  perform t.login('a0000000-0000-0000-0000-000000000004');
  perform t.eq('C sieht den eigenen Zeiger', (select count(*) from public.channel_reads where user_id = auth.uid()), 1::bigint);
  perform t.login('a0000000-0000-0000-0000-000000000003');
  perform t.eq('B sieht Carlos Zeiger (C teilt)', (select count(*) from public.channel_reads where user_id <> auth.uid() and channel_id = t.ch_ank()), 1::bigint);
  update public.profiles set share_read_receipts = false where id = auth.uid();
  perform t.login('a0000000-0000-0000-0000-000000000004');
  perform t.eq('Nach Abschalten sieht C Bertas Zeiger nicht mehr',
    (select count(*) from public.channel_reads where user_id = 'a0000000-0000-0000-0000-000000000003'), 0::bigint);
  perform t.root();
end $$;

\echo === Umfragen, Reaktionen, Unread ===
do $$
declare pid uuid; aid uuid; mid uuid;
begin
  perform t.service();
  insert into public.messages (channel_id, author_id, bot_slug, kind, body, payload)
    values (t.ch_all(), null, 'umfrage', 'poll', 'Pizza?', '{"question":"Pizza?","options":["Ja","Nein"]}') returning id into pid;
  perform t.login('a0000000-0000-0000-0000-000000000003');
  perform public.vote(pid, 1::smallint);
  perform public.vote(pid, 0::smallint);
  perform t.eq('Eine Stimme pro Person, änderbar', (select option_index from public.poll_votes where user_id = auth.uid()), 0::smallint);
  perform t.fails('Ungültige Option', format('select public.vote(%L, 5::smallint)', pid), 'Ungültige');
  perform t.fails('Direkt abstimmen verboten',
    format('insert into public.poll_votes (message_id, user_id, option_index) values (%L, auth.uid(), 0)', pid), 'permission denied');
  perform t.login('a0000000-0000-0000-0000-000000000004');
  perform public.vote(pid, 0::smallint);
  perform t.eq('Offene Umfrage: C sieht Stimmen von B und C', (select count(*) from public.poll_votes), 2::bigint);
  perform t.eq('Zwischenstand zählt mit', (select tally ->> '0' from public.messages where id = pid), '2');
  perform t.login('a0000000-0000-0000-0000-000000000003');
  perform public.vote(pid, null);
  perform t.eq('Stimme zurücknehmen', (select count(*) from public.poll_votes where user_id = auth.uid()), 0::bigint);
  perform t.eq('Zwischenstand sinkt', (select tally ->> '0' from public.messages where id = pid), '1');
  perform t.service();
  insert into public.messages (channel_id, author_id, bot_slug, kind, body, payload)
    values (t.ch_all(), null, 'umfrage', 'poll', 'Geheim?', '{"question":"Geheim?","options":["Ja","Nein"],"anonymous":true}') returning id into aid;
  perform t.login('a0000000-0000-0000-0000-000000000003');
  perform public.vote(aid, 1::smallint);
  perform t.login('a0000000-0000-0000-0000-000000000004');
  perform public.vote(aid, 1::smallint);
  perform t.eq('Anonyme Umfrage: nur eigene Stimme sichtbar', (select count(*) from public.poll_votes where message_id = aid), 1::bigint);
  perform t.eq('Anonyme Umfrage: Summe für alle', (select tally ->> '1' from public.messages where id = aid), '2');
  perform t.login('a0000000-0000-0000-0000-000000000001');
  perform t.eq('Auch Admin sieht keine fremden anonymen Stimmen', (select count(*) from public.poll_votes where message_id = aid), 0::bigint);
  perform t.login('a0000000-0000-0000-0000-000000000003');

  select id into mid from public.messages where body = 'Hallo (bearbeitet)';
  insert into public.message_reactions (message_id, emoji) values (mid, '👍');
  perform t.fails('Doppelte Reaktion verboten',
    format('insert into public.message_reactions (message_id, emoji) values (%L, ''👍'')', mid), 'duplicate');
  perform t.fails('Reaktion als andere Person unmöglich',
    format('insert into public.message_reactions (message_id, emoji, user_id) values (%L, ''❤'', %L)', mid, 'a0000000-0000-0000-0000-000000000004'), 'permission denied');
  perform t.login('a0000000-0000-0000-0000-000000000004');
  perform t.eq('Andere sehen die Reaktion', (select count(*) from public.message_reactions), 1::bigint);
  perform t.eq('Ungelesene #allgemein für C > 0', (select unread from public.unread_counts() where channel_id = t.ch_all()) > 0, true);
  perform t.login('a0000000-0000-0000-0000-000000000003');
  delete from public.message_reactions where emoji = '👍';
  perform t.eq('Eigene Reaktion entfernen', (select count(*) from public.message_reactions), 0::bigint);
  perform t.root();
end $$;

\echo === Bots, Push, interne Tabellen ===
do $$
declare rc int;
begin
  perform t.login('a0000000-0000-0000-0000-000000000003');
  perform t.eq('Befehle sichtbar', (select count(*) from public.bots), 7::bigint);
  update public.bots set enabled = false;
  get diagnostics rc = row_count;
  perform t.eq('Mitglied darf Bots nicht ändern (0 Zeilen)', rc, 0);
  perform t.fails('Mitglied darf keinen Bot anlegen',
    'insert into public.bots (slug, display_name, command, description) values (''xx'', ''X'', ''x'', ''x'')', 'row-level security');
  perform t.fails('Login-Tabelle gesperrt', 'select * from public.used_login_tokens', 'permission denied');
  insert into public.push_subscriptions (endpoint, p256dh, auth_key) values ('https://push.example/abc', 'k', 'a');
  perform t.fails('Nur https-Endpunkte', 'insert into public.push_subscriptions (endpoint, p256dh, auth_key) values (''http://x'', ''k'', ''a'')', 'check');
  perform t.login('a0000000-0000-0000-0000-000000000004');
  perform t.eq('Fremde Push-Abos unsichtbar', (select count(*) from public.push_subscriptions), 0::bigint);
  perform t.login('a0000000-0000-0000-0000-000000000003');
  insert into public.channel_prefs (channel_id, push_enabled) values (t.ch_all(), false);
  perform t.fails('Kanal-Einstellung für unsichtbaren Kanal verboten',
    format('insert into public.channel_prefs (channel_id, push_enabled) values (%L, false)', t.ch_mods()), 'row-level security');
  perform t.login('a0000000-0000-0000-0000-000000000001');
  update public.bots set enabled = false where slug = 'hilfe';
  update public.bots set enabled = true where slug = 'hilfe';
  perform t.root();
end $$;

\echo === Storage ===
do $$ begin
  perform t.eq('Bucket chat-files: Bilder, Videos, PDF erlaubt, bis 25 MB',
    (select file_size_limit = 26214400 and allowed_mime_types @> array['image/webp', 'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf', 'audio/webm']
       from storage.buckets where id = 'chat-files'), true);
  perform t.eq('Bucket chat-files: keine ausführbaren Dateien, kein HTML',
    (select not (allowed_mime_types && array['text/html', 'application/x-msdownload', 'application/javascript', 'image/svg+xml']) from storage.buckets where id = 'chat-files'), true);
  perform t.login('a0000000-0000-0000-0000-000000000003');
  insert into storage.objects (bucket_id, name) values ('chat-files', 'a0000000-0000-0000-0000-000000000003/' || t.ch_all() || '/ok.png');
  perform t.eq('Upload in eigenen Ordner', (select count(*) from storage.objects), 1::bigint);
  perform t.fails('Upload in fremden Ordner verboten',
    format('insert into storage.objects (bucket_id, name) values (''chat-files'', %L)',
      'a0000000-0000-0000-0000-000000000004/' || t.ch_all() || '/x.png'), 'row-level security');
  perform t.fails('Upload in Ankündigungen verboten',
    format('insert into storage.objects (bucket_id, name) values (''chat-files'', %L)',
      'a0000000-0000-0000-0000-000000000003/' || t.ch_ank() || '/x.png'), 'row-level security');
  perform t.fails('Müll-Pfad verboten',
    'insert into storage.objects (bucket_id, name) values (''chat-files'', ''x/y/z.png'')', 'row-level security');
  perform t.fails('Sticker-Upload nicht in fremden Ordner / auf Wurzelebene',
    'insert into storage.objects (bucket_id, name) values (''stickers'', ''s.png'')', 'row-level security');
  perform t.login('a0000000-0000-0000-0000-000000000004');
  perform t.eq('Mitglied liest Datei im sichtbaren Kanal', (select count(*) from storage.objects), 1::bigint);
  delete from storage.objects;
  perform t.root();
  perform t.eq('Fremdes Löschen wirkungslos', (select count(*) from storage.objects), 1::bigint);
  perform t.login('a0000000-0000-0000-0000-000000000002');
  delete from storage.objects;
  perform t.root();
  perform t.eq('Moderation darf Dateien löschen', (select count(*) from storage.objects), 0::bigint);
  perform t.login('a0000000-0000-0000-0000-000000000001');
  insert into storage.objects (bucket_id, name) values ('stickers', 'a0000000-0000-0000-0000-000000000001/s.png');
  perform t.eq('Admin lädt Sticker hoch', (select count(*) from storage.objects), 1::bigint);
  perform t.root();
end $$;

\echo === Profilbild und Spiel-Freigabe ===
do $$
declare
  berta constant text := 'a0000000-0000-0000-0000-000000000003';
  carla constant text := 'a0000000-0000-0000-0000-000000000004';
  gut   constant text := 'a0000000-0000-0000-0000-000000000003/11111111-2222-3333-4444-555555555555.webp';
begin
  perform t.eq('Bucket "avatars" ist öffentlich und klein',
    (select public and file_size_limit <= 262144 and allowed_mime_types @> array['image/webp'] from storage.buckets where id = 'avatars'), true);
  perform t.login(berta::uuid);
  perform t.eq('Freigabe ist standardmäßig an', (select share_activity from public.profiles where id = auth.uid()), true);
  insert into storage.objects (bucket_id, name) values ('avatars', 'a0000000-0000-0000-0000-000000000003/11111111-2222-3333-4444-555555555555.webp');
  perform t.eq('Bild in eigenen Ordner hochladen', (select count(*) from storage.objects where bucket_id = 'avatars'), 1::bigint);
  perform t.fails('Bild in fremden Ordner verboten',
    format('insert into storage.objects (bucket_id, name) values (''avatars'', %L)', carla || '/11111111-2222-3333-4444-555555555555.webp'), 'row-level security');
  perform t.fails('Bild ohne Ordner verboten',
    'insert into storage.objects (bucket_id, name) values (''avatars'', ''x.webp'')', 'row-level security');

  update public.profiles set avatar_path = gut where id = auth.uid();
  perform t.eq('Eigenes Profilbild setzen', (select avatar_path from public.profiles where id = auth.uid()), gut);
  update public.profiles set share_activity = false where id = auth.uid();
  perform t.eq('Spiel-Anzeige ausschalten', (select share_activity from public.profiles where id = auth.uid()), false);
  update public.profiles set avatar_path = null where id = auth.uid();
  perform t.eq('Profilbild entfernen', (select avatar_path from public.profiles where id = auth.uid()), null::text);

  perform t.fails('Pfad in fremdem Ordner abgelehnt',
    format('update public.profiles set avatar_path = %L where id = auth.uid()', carla || '/11111111-2222-3333-4444-555555555555.webp'), 'avatar_path_form');
  perform t.fails('Pfad mit ../ abgelehnt',
    format('update public.profiles set avatar_path = %L where id = auth.uid()', berta || '/../' || carla || '/x.webp'), 'avatar_path_form');
  perform t.fails('Fremde Adresse abgelehnt',
    'update public.profiles set avatar_path = ''https://example.org/x.png'' where id = auth.uid()', 'avatar_path_form');
  perform t.fails('Falsche Endung abgelehnt',
    format('update public.profiles set avatar_path = %L where id = auth.uid()', berta || '/11111111-2222-3333-4444-555555555555.svg'), 'avatar_path_form');

  update public.profiles set avatar_path = 'x' where id = carla::uuid; -- fremde Zeile: wirkungslos (RLS) …
  perform t.root();
  perform t.eq('Fremdes Profilbild nicht änderbar', (select avatar_path from public.profiles where id = carla::uuid), null::text);

  perform t.login(carla::uuid);
  perform t.eq('Andere sehen Profilbild-Pfade', (select count(*) from storage.objects where bucket_id = 'avatars'), 1::bigint);
  delete from storage.objects where bucket_id = 'avatars';
  perform t.root();
  perform t.eq('Fremdes Bild nicht löschbar', (select count(*) from storage.objects where bucket_id = 'avatars'), 1::bigint);
  perform t.login(berta::uuid);
  delete from storage.objects where bucket_id = 'avatars';
  perform t.root();
  perform t.eq('Eigenes Bild löschbar', (select count(*) from storage.objects where bucket_id = 'avatars'), 0::bigint);
  perform t.anon();
  perform t.fails('Anonym kein Bild-Upload',
    'insert into storage.objects (bucket_id, name) values (''avatars'', ''a0000000-0000-0000-0000-000000000003/11111111-2222-3333-4444-555555555555.webp'')', 'permission denied');
  perform t.root();
end $$;

\echo === Antworten in Ankündigungen ===
do $$
declare
  berta constant uuid := 'a0000000-0000-0000-0000-000000000003';
  carla constant uuid := 'a0000000-0000-0000-0000-000000000004';
  ank uuid; antwort uuid;
begin
  select id into ank from public.messages where channel_id = t.ch_ank() and reply_to is null order by created_at limit 1;
  perform t.login(carla);
  insert into public.messages (channel_id, body, reply_to) values (t.ch_ank(), 'Danke, wir sind dabei!', ank);
  perform t.eq('Mitglied antwortet unter einer Ankündigung', (select count(*) from public.messages where reply_to = ank), 1::bigint);
  perform t.fails('Mitglied schreibt keine neue Ankündigung',
    format('insert into public.messages (channel_id, body) values (%L, ''Hallo'')', t.ch_ank()), 'row-level security');
  select id into antwort from public.messages where reply_to = ank;
  perform t.fails('Keine Antwort auf eine Antwort',
    format('insert into public.messages (channel_id, body, reply_to) values (%L, ''x'', %L)', t.ch_ank(), antwort), 'row-level security');
  perform t.fails('Keine Sprachnachricht als Antwort',
    format('insert into public.messages (channel_id, kind, body, reply_to) values (%L, ''voice'', null, %L)', t.ch_ank(), ank), 'row-level security');
  perform t.fails('Antwort auf Nachricht aus anderem Kanal verboten',
    format('insert into public.messages (channel_id, body, reply_to) values (%L, ''x'', %L)', t.ch_ank(), (select id from public.messages where channel_id = t.ch_all() limit 1)), 'selben Kanal');
  perform t.fails('Antwort nur im eigenen Namen',
    format('insert into public.messages (channel_id, body, reply_to, author_id) values (%L, ''x'', %L, %L)', t.ch_ank(), ank, berta), 'permission denied');
  perform t.fails('Antwort mit Anhang verboten',
    format('insert into public.messages (channel_id, body, reply_to, attachment_path) values (%L, ''x'', %L, %L)', t.ch_ank(), ank, carla || '/' || t.ch_ank() || '/a.png'), 'row-level security');
  perform t.eq('Eigene Antwort löschbar', (select count(*) from public.delete_message(antwort) as x), 1::bigint);

  perform t.login('a0000000-0000-0000-0000-000000000002');
  perform public.set_mute(carla, now() + interval '1 hour');
  perform t.login(carla);
  perform t.fails('Stummgeschaltet: keine Antwort',
    format('insert into public.messages (channel_id, body, reply_to) values (%L, ''x'', %L)', t.ch_ank(), ank), 'row-level security');
  perform t.login('a0000000-0000-0000-0000-000000000002');
  perform public.set_mute(carla, null);

  perform t.login(carla);
  perform t.fails('Antwort auf gelöschte Nachricht verboten',
    format('insert into public.messages (channel_id, body, reply_to) values (%L, ''x'', %L)', t.ch_ank(), antwort), 'row-level security');
  perform t.root();
end $$;

\echo === Rate-Limit ===
do $$
declare i int;
begin
  perform t.login('a0000000-0000-0000-0000-000000000002');
  for i in 1..15 loop
    insert into public.messages (channel_id, body) values (t.ch_mods(), 'spam ' || i);
  end loop;
  perform t.fails('16. Nachricht in 10 s wird gebremst',
    format('insert into public.messages (channel_id, body) values (%L, ''spam'')', t.ch_mods()), 'Zu schnell');
  perform t.root();
end $$;


\echo === Sticker: Einstellungen, Pause, Sticker von Mitgliedern ===
do $$
declare
  admin constant text := 'a0000000-0000-0000-0000-000000000001';
  mod   constant text := 'a0000000-0000-0000-0000-000000000002';
  berta constant text := 'a0000000-0000-0000-0000-000000000003';
  carlo constant text := 'a0000000-0000-0000-0000-000000000004';
  sid uuid;
begin
  perform t.login(berta::uuid);
  perform t.eq('Standard: Pause 60 s', private.setting_int('sticker_pause_s', 0), 60);
  perform t.eq('Mitglied liest Einstellungen', (select count(*) from public.app_settings), 2::bigint);
  perform t.fails('Mitglied darf Einstellungen nicht ändern', 'select public.set_app_setting(''sticker_pause_s'', ''0'')', 'Nur Admins');
  perform t.fails('Direkt schreiben verboten', 'update public.app_settings set value = ''0''', 'permission denied');
  perform t.login(mod::uuid);
  perform t.fails('Moderation darf Einstellungen nicht ändern', 'select public.set_app_setting(''sticker_pause_s'', ''0'')', 'Nur Admins');
  perform t.login(admin::uuid);
  perform t.fails('Unbekannter Schlüssel', 'select public.set_app_setting(''foo'', ''1'')', 'Unbekannte Einstellung');
  perform t.fails('Pause negativ', 'select public.set_app_setting(''sticker_pause_s'', ''-5'')', 'Pause');
  perform t.fails('Pause zu lang', 'select public.set_app_setting(''sticker_pause_s'', ''99999'')', 'Pause');
  perform t.fails('Pause keine Zahl', 'select public.set_app_setting(''sticker_pause_s'', ''"x"'')', 'Pause');
  perform t.fails('Pause nicht ganzzahlig', 'select public.set_app_setting(''sticker_pause_s'', ''1.5'')', 'Pause');
  perform t.fails('Upload-Schalter nur ja/nein', 'select public.set_app_setting(''sticker_upload_members'', ''1'')', 'Ungültiger Wert');

  -- Sticker von Mitgliedern
  perform t.login(berta::uuid);
  insert into public.stickers (name, path, uploaded_by) values ('Bertas', berta || '/b1.webp', berta::uuid) returning id into sid;
  perform t.eq('Mitglied legt eigenen Sticker an', (select count(*) from public.stickers where uploaded_by = berta::uuid), 1::bigint);
  perform t.fails('Nicht im Namen anderer', format('insert into public.stickers (name, path, uploaded_by) values (''x'', %L, %L)', carlo || '/x.webp', carlo), 'row-level security');
  perform t.fails('Pfad muss im eigenen Ordner liegen', format('insert into public.stickers (name, path, uploaded_by) values (''x'', %L, %L)', 'x.webp', berta), 'row-level security');
  perform t.fails('Name nicht leer', format('insert into public.stickers (name, path, uploaded_by) values ('''', %L, %L)', berta || '/leer.webp', berta), 'check');
  perform t.login(carlo::uuid);
  perform t.eq('Fremder Sticker ist privat (nicht in der Sammlung anderer)', (select count(*) from public.stickers), 0::bigint);
  perform t.login(berta::uuid);
  insert into public.messages (channel_id, kind, sticker_id) values (t.ch_all(), 'sticker', sid);
  perform t.login(carlo::uuid);
  perform t.eq('Gesendeter Sticker ist für alle im Kanal sichtbar', (select count(*) from public.stickers where id = sid), 1::bigint);
  perform t.eq('… aber gehört weiter Berta (keine gemeinsame Sammlung)', (select uploaded_by from public.stickers where id = sid), berta::uuid);
  delete from public.stickers where id = sid;
  perform t.root();
  perform t.eq('Fremder Sticker lässt sich nicht löschen', (select count(*) from public.stickers), 1::bigint);
  perform t.login(mod::uuid);
  delete from public.stickers where id = sid;
  perform t.root();
  perform t.eq('Moderation darf einen gesendeten Sticker löschen', (select count(*) from public.stickers), 0::bigint);
  perform t.eq('Nachricht bleibt, Sticker-Verweis ist leer', (select count(*) from public.messages where kind = 'sticker' and sticker_id is null), 1::bigint);
  delete from public.messages where kind = 'sticker';
  perform t.login(berta::uuid);
  insert into public.stickers (name, path, uploaded_by) values ('Wieder', berta || '/b2.webp', berta::uuid) returning id into sid;
  update public.stickers set name = 'x' where id = sid;
  perform t.eq('Mitglied darf Sticker nicht umbenennen', (select name from public.stickers where id = sid), 'Wieder');
  delete from public.stickers where id = sid;
  perform t.eq('Eigenen Sticker darf man löschen', (select count(*) from public.stickers), 0::bigint);

  -- Grenze: 40 pro Mitglied, Admins ohne Grenze
  for i in 1..40 loop insert into public.stickers (name, path, uploaded_by) values ('s' || i, berta || '/m' || i || '.webp', berta::uuid); end loop;
  perform t.fails('41. Sticker eines Mitglieds', format('insert into public.stickers (name, path, uploaded_by) values (''zu viel'', %L, %L)', berta || '/m41.webp', berta), '40 Sticker');
  perform t.login(admin::uuid);
  for i in 1..41 loop insert into public.stickers (name, path, uploaded_by) values ('a' || i, admin || '/a' || i || '.webp', admin::uuid); end loop;
  perform t.eq('Admin ohne Grenze', (select count(*) from public.stickers where uploaded_by = admin::uuid), 41::bigint);
  perform t.root();
  delete from public.stickers where uploaded_by in (berta::uuid, admin::uuid);

  -- Storage: nur der eigene Ordner
  perform t.login(berta::uuid);
  insert into storage.objects (bucket_id, name) values ('stickers', berta || '/f.webp');
  perform t.fails('Sticker-Datei nicht in fremden Ordner', format('insert into storage.objects (bucket_id, name) values (''stickers'', %L)', carlo || '/f.webp'), 'row-level security');
  perform t.login(carlo::uuid);
  perform t.eq('Fremde Sticker-Dateien lassen sich nicht auflisten', (select count(*) from storage.objects where bucket_id = 'stickers' and name like berta || '/%'), 0::bigint);
  delete from storage.objects where bucket_id = 'stickers' and name like berta || '/%';
  perform t.root();
  perform t.eq('Fremde Sticker-Datei lässt sich nicht löschen', (select count(*) from storage.objects where bucket_id = 'stickers' and name like berta || '/%'), 1::bigint);
  perform t.login(berta::uuid);
  delete from storage.objects where bucket_id = 'stickers' and name like berta || '/%';
  perform t.root();
  perform t.eq('Eigene Sticker-Datei löschen', (select count(*) from storage.objects where bucket_id = 'stickers' and name like berta || '/%'), 0::bigint);

  -- Upload für Mitglieder ausschalten
  perform t.login(admin::uuid);
  perform public.set_app_setting('sticker_upload_members', 'false');
  perform t.login(berta::uuid);
  perform t.fails('Upload aus: Mitglied kann keinen Sticker anlegen', format('insert into public.stickers (name, path, uploaded_by) values (''x'', %L, %L)', berta || '/z.webp', berta), 'row-level security');
  perform t.fails('Upload aus: Mitglied kann keine Datei hochladen', format('insert into storage.objects (bucket_id, name) values (''stickers'', %L)', berta || '/z.webp'), 'row-level security');
  perform t.login(admin::uuid);
  insert into public.stickers (name, path, uploaded_by) values ('Admin darf', admin || '/ok.webp', admin::uuid);
  perform t.eq('Upload aus: Admin darf weiterhin', (select count(*) from public.stickers), 1::bigint);
  perform public.set_app_setting('sticker_upload_members', 'true');
  perform t.root();
  delete from public.stickers;

  -- Sticker-Pause (Nachrichten)
  perform t.login(berta::uuid);
  perform t.eq('Setting-Update vermerkt', (select count(*) from public.app_settings where updated_by is not null), 1::bigint);
  insert into public.stickers (name, path, uploaded_by) values ('P', berta || '/p.webp', berta::uuid) returning id into sid;
  insert into public.messages (channel_id, kind, sticker_id) values (t.ch_all(), 'sticker', sid);
  perform t.fails('2. Sticker sofort: Pause',
    format('insert into public.messages (channel_id, kind, sticker_id) values (%L, ''sticker'', %L)', t.ch_all(), sid), 'Sticker-Pause');
  perform t.fails('Pause meldet die Restzeit',
    format('insert into public.messages (channel_id, kind, sticker_id) values (%L, ''sticker'', %L)', t.ch_all(), sid), 'Sekunden');
  insert into public.messages (channel_id, body) values (t.ch_all(), 'Text geht trotzdem');
  perform t.eq('Text ist von der Pause nicht betroffen', (select count(*) from public.messages where body = 'Text geht trotzdem'), 1::bigint);
  perform t.login(carlo::uuid);
  insert into public.messages (channel_id, kind, sticker_id) values (t.ch_all(), 'sticker', sid);
  perform t.eq('Pause gilt pro Person', (select count(*) from public.messages where kind = 'sticker'), 2::bigint);
  perform t.login(berta::uuid);
  -- Löschen umgeht die Pause nicht
  perform public.delete_message((select id from public.messages where kind = 'sticker' and author_id = berta::uuid));
  perform t.fails('Gelöschter Sticker zählt für die Pause weiter',
    format('insert into public.messages (channel_id, kind, sticker_id) values (%L, ''sticker'', %L)', t.ch_all(), sid), 'Sticker-Pause');
  -- Pause aus
  perform t.login(admin::uuid);
  perform public.set_app_setting('sticker_pause_s', '0');
  perform t.login(berta::uuid);
  insert into public.messages (channel_id, kind, sticker_id) values (t.ch_all(), 'sticker', sid);
  insert into public.messages (channel_id, kind, sticker_id) values (t.ch_all(), 'sticker', sid);
  perform t.eq('Pause aus: Sticker hintereinander', (select count(*) from public.messages where kind = 'sticker' and author_id = berta::uuid), 3::bigint);
  perform t.root();
  -- Pause für Bots/Service-Rolle gilt nicht
  perform t.login(admin::uuid);
  perform public.set_app_setting('sticker_pause_s', '3600');
  perform t.service();
  insert into public.messages (channel_id, kind, bot_slug, author_id, sticker_id) values (t.ch_all(), 'sticker', 'wuerfel', null, sid);
  insert into public.messages (channel_id, kind, bot_slug, author_id, sticker_id) values (t.ch_all(), 'sticker', 'wuerfel', null, sid);
  perform t.eq('Bots (Service-Rolle) sind von der Pause ausgenommen', (select count(*) from public.messages where bot_slug = 'wuerfel'), 2::bigint);
  perform t.login(admin::uuid);
  perform public.set_app_setting('sticker_pause_s', '60');
  perform t.root();
  delete from public.stickers;
end $$;

\echo === Bio und Badges ===
do $$
declare
  admin constant text := 'a0000000-0000-0000-0000-000000000001';
  mod   constant text := 'a0000000-0000-0000-0000-000000000002';
  berta constant text := 'a0000000-0000-0000-0000-000000000003';
  carla constant text := 'a0000000-0000-0000-0000-000000000004';
begin
  perform t.login(berta::uuid);
  update public.profiles set bio = 'Ich mag **Mathe**.' where id = auth.uid();
  perform t.eq('Eigene Bio setzen', (select bio from public.profiles where id = auth.uid()), 'Ich mag **Mathe**.');
  perform t.eq('Bio ist für andere sichtbar', (select bio from public.profiles where id = berta::uuid), 'Ich mag **Mathe**.');
  perform t.fails('Bio über 600 Zeichen abgelehnt',
    'update public.profiles set bio = repeat(''x'', 601) where id = auth.uid()', 'bio_check');
  update public.profiles set bio = repeat('x', 600) where id = auth.uid();
  perform t.eq('Bio mit genau 600 Zeichen erlaubt', (select char_length(bio) from public.profiles where id = auth.uid()), 600);
  update public.profiles set bio = null where id = auth.uid();
  perform t.eq('Bio leeren', (select bio from public.profiles where id = auth.uid()), null::text);
  update public.profiles set bio = 'Hallo' where id = carla::uuid;
  perform t.root();
  perform t.eq('Fremde Bio lässt sich nicht ändern', (select bio from public.profiles where id = carla::uuid), null::text);

  perform t.login(berta::uuid);
  perform t.eq('Mitglied sieht die Badge-Liste', (select count(*) >= 4 from public.badges), true);
  perform t.fails('Mitglied darf kein Badge vergeben', format('select public.give_badge(%L, ''helfer'')', berta), 'Nur Admins');
  perform t.fails('Direktes Einfügen verboten',
    format('insert into public.profile_badges (profile_id, badge_key) values (%L, ''helfer'')', berta), 'permission denied');
  perform t.login(mod::uuid);
  perform t.fails('Moderation darf kein Badge vergeben', format('select public.give_badge(%L, ''helfer'')', berta), 'Nur Admins');

  perform t.login(admin::uuid);
  perform public.give_badge(berta::uuid, 'helfer');
  perform public.give_badge(berta::uuid, 'helfer'); -- doppelt ist harmlos
  perform public.give_badge(berta::uuid, 'klassensprecher');
  perform t.eq('Admin vergibt Badges', (select count(*) from public.profile_badges where profile_id = berta::uuid), 2::bigint);
  perform t.fails('Unbekanntes Badge abgelehnt', format('select public.give_badge(%L, ''gibtsnicht'')', berta), 'nicht gefunden');
  perform t.fails('Unbekannte Person abgelehnt', 'select public.give_badge(gen_random_uuid(), ''helfer'')', 'nicht gefunden');
  perform t.login(carla::uuid);
  perform t.eq('Alle sehen die Badges', (select count(*) from public.profile_badges where profile_id = berta::uuid), 2::bigint);
  perform t.fails('Mitglied darf kein Badge entziehen', format('select public.take_badge(%L, ''helfer'')', berta), 'Nur Admins');
  perform t.fails('Direktes Löschen verboten', 'delete from public.profile_badges', 'permission denied');
  perform t.login(admin::uuid);
  perform public.take_badge(berta::uuid, 'helfer');
  perform t.eq('Admin entzieht Badge', (select count(*) from public.profile_badges where profile_id = berta::uuid), 1::bigint);
  perform t.root();
  delete from public.profile_badges;
  perform t.anon();
  perform t.fails('Ohne Anmeldung keine Badges', 'select * from public.badges', 'permission denied');
  perform t.root();
end $$;

\echo === Anpinnen ===
do $$
declare
  mod   constant text := 'a0000000-0000-0000-0000-000000000002';
  berta constant text := 'a0000000-0000-0000-0000-000000000003';
  m uuid;
begin
  perform t.root();
  select id into m from public.messages where deleted_at is null and channel_id in (select id from public.channels where min_read_role = 'member') limit 1;
  perform t.login(berta::uuid);
  perform t.fails('Mitglied darf nicht anpinnen', format('select public.set_pin(%L, true)', m), 'Nur Moderation');
  perform t.fails('Direktes Einfügen in pins verboten', format('insert into public.pins (message_id, channel_id) select id, channel_id from public.messages where id = %L', m), 'permission denied');
  perform t.login(mod::uuid);
  perform public.set_pin(m, true);
  perform public.set_pin(m, true); -- doppelt ist harmlos
  perform t.eq('Moderation pinnt an', (select count(*) from public.pins where message_id = m), 1::bigint);
  perform t.login(berta::uuid);
  perform t.eq('Alle im Kanal sehen den Pin', (select count(*) from public.pins where message_id = m), 1::bigint);
  perform t.login(mod::uuid);
  perform public.set_pin(m, false);
  perform t.eq('Moderation löst den Pin', (select count(*) from public.pins where message_id = m), 0::bigint);
  perform t.fails('Unbekannte Nachricht abgelehnt', 'select public.set_pin(gen_random_uuid(), true)', 'nicht gefunden');
  perform t.root();
end $$;

\echo === Aura ===
do $$
declare
  admin constant text := 'a0000000-0000-0000-0000-000000000001';
  mod   constant text := 'a0000000-0000-0000-0000-000000000002';
  berta constant text := 'a0000000-0000-0000-0000-000000000003';
  carla constant text := 'a0000000-0000-0000-0000-000000000004';
  m_b uuid; m_b2 uuid; m_b3 uuid; m_c uuid; m_bot uuid;
begin
  perform t.root();
  delete from public.aura_gifts; -- Danke-Nachrichten aus früheren Testabschnitten haben schon automatisch Aura vergeben
  select id into m_b from public.messages where author_id = berta::uuid and deleted_at is null and channel_id in (select id from public.channels where min_read_role = 'member') order by id limit 1;
  select id into m_c from public.messages where author_id = carla::uuid and deleted_at is null and channel_id in (select id from public.channels where min_read_role = 'member') limit 1;
  select id into m_bot from public.messages where author_id is null and deleted_at is null limit 1;
  -- zusätzliche Nachrichten von Berta für die Limits
  insert into public.messages (channel_id, author_id, kind, body) select channel_id, berta::uuid, 'text', 'Aura-Test 2' from public.messages where id = m_b returning id into m_b2;
  insert into public.messages (channel_id, author_id, kind, body) select channel_id, berta::uuid, 'text', 'Aura-Test 3' from public.messages where id = m_b returning id into m_b3;

  perform t.login(carla::uuid);
  perform public.give_aura(m_b);
  perform t.eq('Aura vergeben', (select count(*) from public.aura_gifts where receiver_id = berta::uuid), 1::bigint);
  perform t.fails('Nicht zweimal für dieselbe Nachricht', format('select public.give_aura(%L)', m_b), 'schon bedankt');
  perform t.fails('Nicht an sich selbst', format('select public.give_aura(%L)', m_c), 'selbst');
  perform public.give_aura(m_b2);
  perform t.fails('Höchstens 2 je Person und Tag', format('select public.give_aura(%L)', m_b3), 'zweimal');
  perform t.fails('Unbekannte Nachricht abgelehnt', 'select public.give_aura(gen_random_uuid())', 'nicht gefunden');
  if m_bot is not null then perform t.fails('Nicht an Bots/ohne Autor', format('select public.give_aura(%L)', m_bot), 'nicht gefunden'); end if;
  perform t.fails('Direktes Einfügen verboten', format('insert into public.aura_gifts (giver_id, receiver_id, message_id) values (%L, %L, %L)', carla, berta, m_b3), 'permission denied');
  perform t.eq('Geberin sieht ihre Geschenke', (select count(*) from public.aura_gifts), 2::bigint);

  perform t.login(berta::uuid);
  perform t.eq('Empfängerin sieht ihre Geschenke', (select count(*) from public.aura_gifts), 2::bigint);
  perform t.eq('Summen für alle abfragbar', (select n from public.aura_totals() where profile_id = berta::uuid)
    - coalesce((select sum(menge) from public.aura_belohnungen where profile_id = berta::uuid), 0), 2::bigint); -- ohne Belohnungen (0033)
  perform t.login(mod::uuid);
  perform t.eq('Unbeteiligte sehen keine Geschenke', (select count(*) from public.aura_gifts), 0::bigint);
  perform t.eq('… aber die Summe', (select n from public.aura_totals() where profile_id = berta::uuid)
    - coalesce((select sum(menge) from public.aura_belohnungen where profile_id = berta::uuid), 0), 2::bigint); -- Moderation sieht die Belohnungen

  -- Tageslimit: höchstens 5 je Geber in 24 h
  perform t.root();
  insert into public.messages (channel_id, author_id, kind, body)
    select (select channel_id from public.messages where id = m_b), carla::uuid, 'text', 'Aura-Limit ' || g from generate_series(1, 6) g;
  insert into public.aura_gifts (giver_id, receiver_id, message_id)
    select admin::uuid, carla::uuid, id from public.messages where body like 'Aura-Limit %' and body <> 'Aura-Limit 6';
  perform t.login(admin::uuid);
  perform t.fails('Höchstens 5 Aura je Tag', format('select public.give_aura(%L)', (select id from public.messages where body = 'Aura-Limit 6')), 'schon 5 Aura');

  -- Badge „Hilfsbereit“ ab 10 Aura (automatisch), 50 → „Aura-Meister“ später
  perform t.root();
  perform set_config('session_replication_role', 'replica', true); -- Tempolimit-Trigger für diese Testdaten überspringen
  insert into public.messages (channel_id, author_id, kind, body)
    select (select channel_id from public.messages where id = m_b), berta::uuid, 'text', 'Aura-Badge ' || g from generate_series(1, 8) g;
  perform set_config('session_replication_role', 'origin', true);
  insert into public.aura_gifts (giver_id, receiver_id, message_id, created_at)
    select carla::uuid, berta::uuid, id, now() - interval '3 days' from public.messages where body like 'Aura-Badge %';
  perform t.eq('Noch kein Badge unter 10 Aura', (select count(*) from public.profile_badges where profile_id = berta::uuid and badge_key = 'aura_10'), 0::bigint);
  perform t.login(mod::uuid);
  perform public.give_aura(m_b);
  perform t.root();
  perform t.eq('Badge „Hilfsbereit“ ab 10 Aura', (select count(*) from public.profile_badges where profile_id = berta::uuid and badge_key = 'aura_10'), 1::bigint);
  perform t.eq('Kein „Aura-Meister“ unter 50', (select count(*) from public.profile_badges where profile_id = berta::uuid and badge_key = 'aura_50'), 0::bigint);
  perform t.anon();
  perform t.fails('Ohne Anmeldung keine Aura', 'select * from public.aura_totals()', 'permission denied');
  perform t.root();
  delete from public.aura_gifts;
  delete from public.profile_badges;
end $$;

\echo === Aura automatisch (Danke-Erkennung) ===
do $$
declare
  admin constant text := 'a0000000-0000-0000-0000-000000000001';
  mod   constant text := 'a0000000-0000-0000-0000-000000000002';
  berta constant text := 'a0000000-0000-0000-0000-000000000003';
  carla constant text := 'a0000000-0000-0000-0000-000000000004';
  k uuid; frage uuid; antw uuid; n0 bigint;
begin
  perform t.root();
  delete from public.aura_gifts;
  select id into k from public.channels where min_read_role = 'member' and min_write_role = 'member' order by position limit 1;
  insert into public.messages (channel_id, author_id, kind, body) values (k, berta::uuid, 'text', 'Hier die Lösung: 42') returning id into frage;

  perform t.login(carla::uuid);
  insert into public.messages (channel_id, body, reply_to) values (k, 'Danke dir!', frage);
  perform t.eq('Danke als Antwort gibt der beantworteten Person Aura', (select count(*) from public.aura_gifts where receiver_id = berta::uuid and giver_id = carla::uuid and message_id = frage), 1::bigint);
  perform t.eq('Die Dankes-Nachricht ist vermerkt', (select count(*) from public.aura_gifts where thanks_id is not null), 1::bigint);
  insert into public.messages (channel_id, body, reply_to) values (k, 'thx nochmal', frage);
  perform t.eq('Nicht doppelt für dieselbe Nachricht', (select count(*) from public.aura_gifts), 1::bigint);

  insert into public.messages (channel_id, body) values (k, 'Danke, das war gut');
  perform t.eq('Danke ohne Antwort und ohne @ gibt nichts', (select count(*) from public.aura_gifts), 1::bigint);
  insert into public.messages (channel_id, body) values (k, 'Ich bin dankbar, aber ohne Dank-Wort in der Antwort');
  insert into public.messages (channel_id, body, reply_to) values (k, 'Das ist ein Hinweis zu deiner Antwort', frage);
  perform t.eq('Normale Antworten geben nichts', (select count(*) from public.aura_gifts), 1::bigint);

  perform t.root(); perform set_config('session_replication_role', 'replica', true);
  update public.messages set created_at = now() - interval '1 hour' where author_id in ('a0000000-0000-0000-0000-000000000004'::uuid) and created_at >= now() - interval '1 minute';
  perform set_config('session_replication_role', 'origin', true); perform t.login(carla::uuid);
  insert into public.messages (channel_id, body) values (k, 'Danke @Berta, super!');
  perform t.eq('Danke mit @Name gibt der erwähnten Person Aura', (select count(*) from public.aura_gifts where receiver_id = berta::uuid), 2::bigint);
  insert into public.messages (channel_id, body) values (k, 'Danke @Carla');
  perform t.eq('Nie an sich selbst', (select count(*) from public.aura_gifts where receiver_id = carla::uuid), 0::bigint);
  perform t.root(); perform set_config('session_replication_role', 'replica', true);
  update public.messages set created_at = now() - interval '1 hour' where author_id in ('a0000000-0000-0000-0000-000000000004'::uuid) and created_at >= now() - interval '1 minute';
  perform set_config('session_replication_role', 'origin', true); perform t.login(carla::uuid);
  insert into public.messages (channel_id, body) values (k, 'Danke @Berta noch einmal');
  perform t.eq('Höchstens 2 je Person und Tag – die Nachricht geht trotzdem durch', (select count(*) from public.messages where body = 'Danke @Berta noch einmal'), 1::bigint);
  perform t.eq('… ohne weitere Aura', (select count(*) from public.aura_gifts where receiver_id = berta::uuid), 2::bigint);
  insert into public.messages (channel_id, body) values (k, 'Danke ' || repeat('x', 130) || ' @Berta');
  perform t.eq('Lange Nachrichten zählen nicht als Danke', (select count(*) from public.aura_gifts where receiver_id = berta::uuid), 2::bigint);

  perform t.root(); perform set_config('session_replication_role', 'replica', true);
  update public.messages set created_at = now() - interval '1 hour' where author_id = mod::uuid and created_at >= now() - interval '1 minute';
  perform set_config('session_replication_role', 'origin', true);
  perform t.login(mod::uuid);
  insert into public.messages (channel_id, body, reply_to) values (k, 'VIELEN DANK', frage);
  perform t.eq('Groß-/Kleinschreibung egal, andere Person', (select count(*) from public.aura_gifts where giver_id = mod::uuid and receiver_id = berta::uuid), 1::bigint);

  -- nur „Danke“ (Migration 0019): Aura für die Person der Nachricht direkt davor, wenn frisch und von jemand anderem
  perform t.root();
  perform set_config('session_replication_role', 'replica', true);
  insert into public.messages (channel_id, author_id, kind, body, created_at) values (k, berta::uuid, 'text', 'Zweite Hilfe: Seite 7', now() - interval '30 seconds') returning id into antw;
  update public.messages set created_at = now() - interval '1 hour' where channel_id = k and id <> antw;
  perform set_config('session_replication_role', 'origin', true);
  perform t.login(mod::uuid);
  insert into public.messages (channel_id, body) values (k, 'Danke');
  perform t.eq('Nur „Danke“ → Aura für die Person der vorherigen Nachricht', (select count(*) from public.aura_gifts where giver_id = mod::uuid and receiver_id = berta::uuid and message_id = antw), 1::bigint);
  perform t.root();
  perform set_config('session_replication_role', 'replica', true);
  update public.messages set created_at = now() - interval '1 hour' where channel_id = k;
  perform set_config('session_replication_role', 'origin', true);
  perform t.login(carla::uuid);
  n0 := (select count(*) from public.aura_gifts);
  insert into public.messages (channel_id, body) values (k, 'thx');
  perform t.eq('Nur „Danke“, aber die vorherige Nachricht ist zu alt → nichts', (select count(*) from public.aura_gifts), n0);
  perform t.root();
  delete from public.aura_gifts;
end $$;

\echo === Datenschutz: Export und Löschen ===
do $$
declare j jsonb; mid uuid;
begin
  perform t.login('a0000000-0000-0000-0000-000000000003');
  j := public.export_my_data();
  perform t.eq('Export enthält eigene Nachrichten', jsonb_array_length(j -> 'nachrichten') > 0, true);
  perform t.eq('Export enthält nur eigenes Profil', j -> 'profil' ->> 'display_name', 'Berta');
  perform t.root();
  select id into mid from public.messages where body = 'Antwort';
  -- Konto löschen (macht später die Edge Function mit Service-Rolle)
  delete from auth.users where id = 'a0000000-0000-0000-0000-000000000003';
  perform t.eq('Profil weg', (select count(*) from public.profiles where id = 'a0000000-0000-0000-0000-000000000003'), 0::bigint);
  perform t.eq('Nachrichten weg', (select count(*) from public.messages where author_id = 'a0000000-0000-0000-0000-000000000003'), 0::bigint);
  perform t.eq('Reads/Stimmen/Abos weg',
    (select count(*) from public.message_reads where user_id = 'a0000000-0000-0000-0000-000000000003')
    + (select count(*) from public.push_subscriptions where user_id = 'a0000000-0000-0000-0000-000000000003')
    + (select count(*) from public.channel_reads where user_id = 'a0000000-0000-0000-0000-000000000003'), 0::bigint);
end $$;

\echo == Badge-Farben (Migration 0018)
do $$ begin
  perform t.eq('Aura-Badges türkis/magenta, die anderen vier unverändert',
    (select string_agg(key || ':' || color, ',' order by key) from public.badges),
    'aura_10:tuerkis,aura_50:magenta,event_held:gelb,helfer:rot,klassensprecher:primaer,neu_dabei:gruen');
  begin
    insert into public.badges (key, name, icon, color) values ('farbe_test', 'x', 'stern', 'neon');
    raise exception 'ungültige Farbe wurde akzeptiert';
  exception when check_violation then null; end;
  insert into public.badges (key, name, icon, color) values ('farbe_test', 'x', 'stern', 'magenta');
  delete from public.badges where key = 'farbe_test';
end $$;

\echo == Sprachkanäle (Migration 0020)
do $$
declare v uuid; vm uuid; t text;
  A uuid := 'a0000000-0000-0000-0000-000000000001'; M uuid := 'a0000000-0000-0000-0000-000000000002';
  B uuid := 'a0000000-0000-0000-0000-000000000005'; C uuid := 'a0000000-0000-0000-0000-000000000004';
begin
  -- Berta (…03) ist weiter oben gelöscht worden: Dora (…05) ist ein neues Mitglied
  insert into auth.users (id, email) values (B, 'd@x');
  insert into public.profiles (id, sp_id, display_name, role) values (B, 'sp5', 'Dora', 'member');
  perform t.login(B);
  perform t.fails('Mitglied darf keinen Sprachkanal anlegen', 'insert into public.channels (name, kind) values (''sprech'', ''voice'')', 'row-level security');
  perform t.login(A);
  insert into public.channels (name, kind, position) values ('sprechzimmer', 'voice', 20);
  insert into public.channels (name, kind, min_read_role, min_write_role, position) values ('mod-runde', 'voice', 'moderator', 'moderator', 21);
  perform t.fails('Sprachkanal kann keine Ankündigung sein', 'insert into public.channels (name, kind, is_announcement) values (''x'', ''voice'', true)', 'check');
  perform t.fails('Art ist nach dem Anlegen fest', 'update public.channels set kind = ''text'' where name = ''sprechzimmer''', 'nicht ändern');
  select id into v from public.channels where name = 'sprechzimmer';
  select id into vm from public.channels where name = 'mod-runde';
  perform t.fails('Admin schreibt keinen Text in Sprachkanal', format('insert into public.messages (channel_id, body) values (%L, ''x'')', v), 'keine Nachrichten');
  perform t.service();
  perform t.fails('Auch Bots nicht', format('insert into public.messages (channel_id, kind, body, bot_slug) values (%L, ''bot'', ''x'', ''hilfe'')', v), 'keine Nachrichten');
  perform t.root();

  -- Echtzeit-Zugriff: Presence/Broadcast auf voice:<id> (geprüft wird die Regel, nicht der Realtime-Server)
  t := 'voice:' || v;
  perform set_config('realtime.topic', t, false);
  perform t.login(B);
  insert into realtime.messages (topic, extension) values (t, 'presence');
  perform t.eq('Mitglied darf im Sprachkanal beitreten (presence)', (select count(*) from realtime.messages where topic = t), 1::bigint);
  insert into realtime.messages (topic, extension) values (t, 'broadcast');
  perform t.fails('Fremde Erweiterung nicht erlaubt', format('insert into realtime.messages (topic, extension) values (%L, ''x'')', t), 'row-level security');
  perform set_config('realtime.topic', 'voice:' || vm, false);
  perform t.fails('Mitglied darf nicht in den Mod-Raum', format('insert into realtime.messages (topic, extension) values (%L, ''presence'')', 'voice:' || vm), 'row-level security');
  perform t.eq('Mitglied sieht im Mod-Raum nichts', (select count(*) from realtime.messages where topic = 'voice:' || vm), 0::bigint);
  perform set_config('realtime.topic', 'voice:' || (select id from public.channels where name = 'allgemein'), false);
  perform t.fails('Text-Kanal ist kein Sprachraum', format('insert into realtime.messages (topic, extension) values (%L, ''presence'')', 'voice:' || (select id from public.channels where name = 'allgemein')), 'row-level security');
  perform set_config('realtime.topic', 'voice:nonsense', false);
  perform t.fails('Ungültiges Thema', 'insert into realtime.messages (topic, extension) values (''voice:nonsense'', ''presence'')', 'row-level security');
  perform set_config('realtime.topic', 'voice:' || vm, false);
  perform t.login(M);
  insert into realtime.messages (topic, extension) values ('voice:' || vm, 'presence');
  perform t.eq('Moderation darf in den Mod-Raum', (select count(*) from realtime.messages where topic = 'voice:' || vm), 1::bigint);

  -- Stummgeschaltete Personen (Schritt 4) dürfen nicht beitreten (= sprechen)
  perform t.login(A);
  perform public.set_mute(C, now() + interval '1 hour');
  perform set_config('realtime.topic', t, false);
  perform t.login(C);
  perform t.fails('Stummgeschaltete Person darf nicht beitreten', format('insert into realtime.messages (topic, extension) values (%L, ''presence'')', t), 'row-level security');
  perform t.eq('… sieht aber, wer im Raum ist', (select count(*) from realtime.messages where topic = t), 2::bigint);
  perform t.login(A);
  perform public.set_mute(C, null);

  -- Moderation: stumm / raus
  perform t.login(B);
  perform t.fails('Mitglied darf nicht moderieren', format('select public.voice_moderieren(%L, %L, ''raus'', 5)', v, C), 'Nur Moderation');
  perform t.login(M);
  perform t.fails('Moderation nicht gegen Admin', format('select public.voice_moderieren(%L, %L, ''raus'', 5)', v, A), 'lässt sich nicht');
  perform t.fails('Nicht gegen sich selbst', format('select public.voice_moderieren(%L, %L, ''stumm'', 5)', v, M), 'lässt sich nicht');
  perform t.fails('Nur Sprachkanäle', format('select public.voice_moderieren(%L, %L, ''raus'', 5)', (select id from public.channels where name = 'allgemein'), C), 'nicht gefunden');
  perform t.fails('Dauer begrenzt', format('select public.voice_moderieren(%L, %L, ''raus'', 61)', v, C), 'Dauer');
  perform public.voice_moderieren(v, C, 'raus', 5);
  perform public.voice_moderieren(v, B, 'stumm', 10);
  perform t.eq('Sperren sind gespeichert (stumm + raus)', (select count(*) from public.voice_sperren where channel_id = v), 2::bigint);
  perform t.login(C);
  perform t.eq('Auch Mitglieder sehen die Sperren (damit alle sie durchsetzen)', (select count(*) from public.voice_sperren where channel_id = v), 2::bigint);
  perform t.fails('Mitglied schreibt keine Sperre', format('insert into public.voice_sperren (channel_id, user_id, art, bis) values (%L, %L, ''raus'', now())', v, B), 'permission denied');
  perform t.fails('Entfernte Person kann nicht mehr beitreten', format('insert into realtime.messages (topic, extension) values (%L, ''presence'')', t), 'row-level security');
  perform t.login(M);
  perform public.voice_moderieren(v, C, 'raus', 0);
  perform t.login(C);
  insert into realtime.messages (topic, extension) values (t, 'presence');
  perform t.eq('Nach dem Aufheben darf sie wieder rein', (select count(*) from realtime.messages where topic = t and extension = 'presence'), 2::bigint);
  perform t.root();
  delete from public.voice_sperren;
  delete from public.channels where kind = 'voice';
  delete from realtime.messages;
  delete from auth.users where id = B;
  perform t.eq('Aufgeräumt: keine Sprachkanäle mehr', (select count(*) from public.channels where kind = 'voice'), 0::bigint);
end $$;

\echo == Kategorien (Migration 0023)
do $$
declare k uuid; ch uuid;
  A uuid := 'a0000000-0000-0000-0000-000000000001'; M uuid := 'a0000000-0000-0000-0000-000000000002';
  C uuid := 'a0000000-0000-0000-0000-000000000004';
begin
  perform t.login(C);
  perform t.fails('Mitglied legt keine Kategorie an', 'insert into public.kategorien (name) values (''Lernen'')', 'row-level security');
  perform t.login(M);
  perform t.fails('Moderation legt keine Kategorie an', 'insert into public.kategorien (name) values (''Lernen'')', 'row-level security');
  perform t.login(A);
  insert into public.kategorien (name, position) values ('Lernen', 1);
  perform t.fails('Name nicht leer', 'insert into public.kategorien (name) values ('' '')', 'check');
  perform t.fails('Name höchstens 30 Zeichen', format('insert into public.kategorien (name) values (%L)', repeat('x', 31)), 'check');
  perform t.fails('Name eindeutig (ohne Groß/klein)', 'insert into public.kategorien (name) values (''lernen'')', 'duplicate');
  select id into k from public.kategorien where name = 'Lernen';
  select id into ch from public.channels where name = 'hausaufgaben';
  update public.channels set kategorie_id = k where id = ch;
  perform t.login(C);
  perform t.eq('Mitglied sieht die Kategorie', (select count(*) from public.kategorien), 1::bigint);
  perform t.eq('… und die Zuordnung des Kanals', (select kategorie_id from public.channels where id = ch), k);
  update public.kategorien set name = 'Hack' where id = k;
  perform t.eq('Mitglied benennt nicht um (keine Zeile)', (select name from public.kategorien where id = k), 'Lernen');
  delete from public.kategorien where id = k;
  perform t.eq('Mitglied löscht nicht (keine Zeile)', (select count(*) from public.kategorien), 1::bigint);
  perform t.login(A);
  update public.kategorien set name = 'Schule' where id = k;
  perform t.eq('Admin benennt um', (select name from public.kategorien where id = k), 'Schule');
  delete from public.kategorien where id = k;
  perform t.eq('Admin löscht die Kategorie', (select count(*) from public.kategorien), 0::bigint);
  perform t.eq('Der Kanal bleibt, nur ohne Kategorie', (select kategorie_id is null from public.channels where id = ch), true);
  perform t.root();
end $$;

\echo == Aura einstellen (Migration 0024)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; M uuid := 'a0000000-0000-0000-0000-000000000002';
  C uuid := 'a0000000-0000-0000-0000-000000000004';
  vorher bigint;
begin
  perform t.login(C);
  select coalesce((select n from public.aura_totals() where profile_id = C), 0) into vorher;
  perform t.fails('Mitglied stellt keine Aura ein', format('select public.aura_setzen(%L, 99)', C), 'Nur Admins');
  perform t.fails('Direkt in die Tabelle schreiben verboten', format('insert into public.aura_korrektur (profile_id, delta) values (%L, 5)', C), 'permission denied');
  perform t.login(M);
  perform t.fails('Moderation stellt keine Aura ein', format('select public.aura_setzen(%L, 99)', C), 'Nur Admins');
  perform t.login(A);
  perform t.fails('Keine negative Aura', format('select public.aura_setzen(%L, -1)', C), 'zwischen');
  perform public.aura_setzen(C, 55);
  perform t.eq('Admin setzt Aura auf 55', (select n from public.aura_totals() where profile_id = C), 55::bigint);
  perform t.eq('Badges ab 10 und 50 vergeben', (select count(*) from public.profile_badges where profile_id = C and badge_key in ('aura_10', 'aura_50')), 2::bigint);
  perform t.login(C);
  perform t.eq('Alle sehen die neue Summe', (select n from public.aura_totals() where profile_id = C), 55::bigint);
  perform t.login(A);
  perform public.aura_setzen(C, 12);
  perform t.eq('Runtersetzen auf 12', (select n from public.aura_totals() where profile_id = C), 12::bigint);
  perform t.eq('Aura-Meister weg, Hilfsbereit bleibt', (select array_agg(badge_key order by badge_key) from public.profile_badges where profile_id = C and badge_key like 'aura%'), array['aura_10']);
  perform public.aura_setzen(C, 0);
  perform t.eq('Auf 0', (select n from public.aura_totals() where profile_id = C), 0::bigint);
  perform t.eq('Keine Aura-Badges mehr', (select count(*) from public.profile_badges where profile_id = C and badge_key like 'aura%'), 0::bigint);
  perform t.root();
end $$;


\echo == Namensschilder (Migration 0026)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001';
  C uuid := 'a0000000-0000-0000-0000-000000000004';
begin
  perform t.login(A);
  perform public.aura_setzen(C, 12);
  perform t.login(C);
  update public.profiles set namensschild = 'usa' where id = auth.uid();
  perform t.eq('Mit 12 Aura: USA-Schild (ab 10) wählbar', (select namensschild from public.profiles where id = C), 'usa');
  perform t.fails('Stadtansicht (ab 25) noch gesperrt', 'update public.profiles set namensschild = ''stadt'' where id = auth.uid()', 'brauchst du 25 Aura');
  perform t.fails('Unbekanntes Schild', 'update public.profiles set namensschild = ''discord'' where id = auth.uid()', 'namensschild_check');
  perform t.login(A);
  update public.profiles set namensschild = null where id = C; -- RLS: fremde Zeile wird still übergangen
  perform t.login(C);
  perform t.eq('Fremdes Namensschild ändern geht nicht', (select namensschild from public.profiles where id = C), 'usa');
  perform t.login(A);
  perform public.aura_setzen(C, 50);
  perform t.login(C);
  update public.profiles set namensschild = 'schild' where id = auth.uid();
  perform t.eq('Mit 50 Aura: dunkles Schild', (select namensschild from public.profiles where id = C), 'schild');
  update public.profiles set namensschild = null where id = auth.uid();
  perform t.eq('Schild ablegen geht immer', (select namensschild from public.profiles where id = C), null::text);
  -- Eigenes Namensschild (Bild hochladen) ab 30 Aura (Migration 0047)
  perform t.eq('Schwelle für das eigene Schild: 30', private.namensschild_schwelle('eigen'), 30);
  perform t.login(A);
  perform public.aura_setzen(C, 29);
  perform t.login(C);
  perform t.eq('Mit 29 Aura kein eigenes Schild', private.darf_eigenes_schild(), false);
  perform t.login(A);
  perform public.aura_setzen(C, 30);
  perform t.login(C);
  perform t.eq('Mit 30 Aura darf ich ein eigenes Schild hochladen', private.darf_eigenes_schild(), true);
  perform t.login(A);
  perform public.aura_setzen(C, 0);
  perform t.root();
end $$;


\echo == Tags (Migration 0027)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; M uuid := 'a0000000-0000-0000-0000-000000000002';
  C uuid := 'a0000000-0000-0000-0000-000000000004';
begin
  perform t.login(A);
  perform public.aura_setzen(C, 25);
  perform t.login(C);
  perform t.eq('Freischalten kostet 20 Aura', public.tag_freischalten(), 5);
  update public.profiles set tag = 'PRME', tag_symbol = 'stern', tag_farbe = 'violett' where id = auth.uid();
  perform t.eq('Eigenen Tag setzen', (select tag || '/' || tag_symbol || '/' || tag_farbe from public.profiles where id = C), 'PRME/stern/violett');
  perform t.fails('Tag zu lang', 'update public.profiles set tag = ''ABCDE'' where id = auth.uid()', 'profiles_tag_form');
  perform t.fails('Tag mit Kleinbuchstaben', 'update public.profiles set tag = ''abc'' where id = auth.uid()', 'profiles_tag_form');
  perform t.fails('Tag mit einem Zeichen', 'update public.profiles set tag = ''A'' where id = auth.uid()', 'profiles_tag_form');
  perform t.fails('Unbekanntes Symbol', 'update public.profiles set tag_symbol = ''totenkopf'' where id = auth.uid()', 'profiles_tag_symbol_check');
  perform t.fails('Unbekannte Farbe', 'update public.profiles set tag_farbe = ''gold'' where id = auth.uid()', 'profiles_tag_farbe_check');
  perform t.fails('Mitglied entfernt keine Tags', format('select public.tag_entfernen(%L)', A), 'Nur Moderation');
  perform t.login(M);
  update public.profiles set tag = 'HACK' where id = C; -- RLS: fremde Zeile still übergangen
  perform public.tag_entfernen(C);
  perform t.eq('Moderation entfernt den Tag', (select tag from public.profiles where id = C), null::text);
  perform t.eq('Symbol bleibt', (select tag_symbol from public.profiles where id = C), 'stern');
  perform t.root();
end $$;

\echo == Tags kosten Aura, nur ADMN ist gratis (Migration 0038)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; M uuid := 'a0000000-0000-0000-0000-000000000002';
  B uuid := 'a0000000-0000-0000-0000-000000000007'; C uuid := 'a0000000-0000-0000-0000-000000000004';
  s uuid := '52000000-0000-4000-8000-000000000001';
begin
  -- Fritz (neu): weder Aura noch freigeschaltet
  insert into auth.users (id, email) values (B, 'f@x');
  insert into public.profiles (id, sp_id, display_name, role) values (B, 'sp7', 'Fritz', 'member');
  perform t.login(B);
  perform t.eq('Ohne Freischalten: tag_frei ist false', (select tag_frei from public.profiles where id = B), false);
  perform t.fails('Ohne Freischalten kein Tag', format('update public.profiles set tag = ''B8'' where id = %L', B), 'freischalten');
  perform t.fails('Ohne Freischalten keine Farbe', format('update public.profiles set tag_farbe = ''rot'' where id = %L', B), 'freischalten');
  perform t.fails('Freischalten ohne Aura', 'select public.tag_freischalten()', '20 Aura');
  perform t.fails('tag_frei selbst setzen verboten', format('update public.profiles set tag_frei = true where id = %L', B), 'permission denied');
  update public.profiles set tag = null where id = B; -- Ablegen geht immer
  -- Carlo hat schon freigeschaltet
  perform t.login(C);
  perform t.fails('Zweites Freischalten', 'select public.tag_freischalten()', 'schon freigeschaltet');
  perform t.eq('Aura nach dem Freischalten', private.aura_summe(C), 5);
  perform t.fails('ADMN gehört den Admins', format('update public.profiles set tag = ''ADMN'' where id = %L', C), 'reserviert');
  perform t.fails('MOD gehört der Moderation', format('update public.profiles set tag = ''MOD'' where id = %L', C), 'reserviert');
  -- Moderation: zahlt wie alle, darf dann „MOD“
  perform t.login(A);
  perform public.aura_setzen(M, 20);
  perform t.login(M);
  perform t.fails('Moderation: ohne Freischalten kein Tag', format('update public.profiles set tag = ''MOD'' where id = %L', M), 'freischalten');
  perform t.eq('Moderation schaltet frei', public.tag_freischalten(), 0);
  update public.profiles set tag = 'MOD', tag_symbol = 'schild', tag_farbe = 'blau' where id = M;
  perform t.eq('Moderation darf MOD', (select tag from public.profiles where id = M), 'MOD');
  perform t.fails('Moderation nicht ADMN', format('update public.profiles set tag = ''ADMN'' where id = %L', M), 'Admins');
  -- Admin: ADMN gratis ohne Freischalten, sonst wie alle
  perform t.login(A);
  perform public.aura_setzen(A, 0);
  update public.profiles set tag = 'ADMN', tag_symbol = 'stern', tag_farbe = 'gelb' where id = A;
  perform t.eq('Admin nimmt ADMN gratis ohne Freischalten', (select tag from public.profiles where id = A), 'ADMN');
  perform t.eq('ADMN ist fest rot mit Schild', (select tag_symbol || '/' || tag_farbe from public.profiles where id = A), 'schild/rot');
  update public.profiles set tag_farbe = 'blau' where id = A;
  perform t.eq('Farbe von ADMN lässt sich nicht ändern', (select tag_farbe from public.profiles where id = A), 'rot');
  perform t.eq('Aura bleibt 0', private.aura_summe(A), 0);
  perform t.fails('Admin: eigener Tag ohne Freischalten nicht', format('update public.profiles set tag = ''ICH'' where id = %L', A), 'freischalten');
  perform t.fails('Admin: Freischalten braucht Aura', 'select public.tag_freischalten()', '20 Aura');
  update public.profiles set tag = null where id = A;
  perform t.eq('Admin legt ADMN ab', (select tag from public.profiles where id = A), null::text);
  perform public.aura_setzen(A, 30);
  perform t.eq('Admin schaltet für 20 Aura frei', public.tag_freischalten(), 10);
  update public.profiles set tag = 'ICH', tag_symbol = 'stern', tag_farbe = 'gelb' where id = A;
  perform t.eq('Danach eigener Tag', (select tag from public.profiles where id = A), 'ICH');
  -- Namensschild-Schwelle und Shop gelten auch für Admins
  perform public.aura_setzen(A, 0);
  perform t.fails('Admin: 50-Aura-Schild braucht 50 Aura', format('update public.profiles set namensschild = ''schild'' where id = %L', A), '50 Aura');
  insert into public.shop_artikel (id, name, preis, pfad) values (s, 'Teuer', 500, 'shop/52000000-0000-4000-8000-000000000001.png');
  perform t.fails('Admin zahlt den vollen Preis', format('select public.shop_kaufen(%L)', s), '500 Aura');
  perform public.aura_setzen(C, 0);
  perform public.aura_setzen(M, 0);
  perform t.root();
end $$;

\echo == Avatar-Deko (Migration 0039)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; C uuid := 'a0000000-0000-0000-0000-000000000004';
  gold uuid; neon uuid; s uuid := '53000000-0000-4000-8000-000000000001'; d uuid := '53000000-0000-4000-8000-000000000002';
begin
  select id into gold from public.shop_artikel where pfad = 'deko:gold';
  select id into neon from public.shop_artikel where pfad = 'deko:neon';
  perform t.eq('Fünf eingebaute Dekos im Shop', (select count(*) from public.shop_artikel where art = 'deko' and kategorie = 'Avatar-Deko'), 5::bigint);
  perform t.eq('Bestehende Artikel sind Schilder', (select count(*) from public.shop_artikel where art = 'schild' and id = s), 0::bigint);
  perform t.login(C);
  perform t.fails('Deko tragen ohne Kauf', format('update public.profiles set avatar_deko_artikel = %L where id = %L', gold, C), 'nicht gekauft');
  perform t.fails('Ohne Aura keine Deko kaufen', format('select public.shop_kaufen(%L)', gold), '15 Aura');
  perform t.login(A);
  perform public.aura_setzen(C, 15);
  perform t.login(C);
  perform t.eq('Deko kaufen: Aura 0', public.shop_kaufen(gold), 0);
  update public.profiles set avatar_deko_artikel = gold where id = C;
  perform t.eq('Gekaufte Deko tragen', (select avatar_deko_artikel from public.profiles where id = C), gold);
  perform t.fails('Eine Deko ist kein Namensschild', format('update public.profiles set namensschild_artikel = %L where id = %L', gold, C), 'Schild');
  perform t.fails('Andere Deko nicht ohne Kauf', format('update public.profiles set avatar_deko_artikel = %L where id = %L', neon, C), 'nicht gekauft');
  update public.profiles set avatar_deko_artikel = null where id = C;
  perform t.eq('Deko ablegen geht immer', (select avatar_deko_artikel from public.profiles where id = C), null::uuid);
  perform t.fails('Mitglied stellt nichts in den Shop', format('insert into public.shop_artikel (name, preis, pfad, art) values (''X'', 1, ''deko:xx'', ''deko'')'), 'row-level security');
  -- Admin: Deko gratis, Pfad-Regeln
  perform t.login(A);
  perform public.aura_setzen(A, 20);
  perform t.eq('Admin zahlt für die Deko wie alle (20 Aura)', public.shop_kaufen(neon), 0);
  update public.profiles set avatar_deko_artikel = neon where id = A;
  perform t.eq('Admin trägt sie', (select avatar_deko_artikel from public.profiles where id = A), neon);
  perform t.fails('Deko als JPEG (keine Transparenz)', format('insert into public.shop_artikel (id, name, preis, pfad, art) values (%L, ''J'', 1, ''shop/53000000-0000-4000-8000-000000000001.jpg'', ''deko'')', s), 'shop_artikel_pfad_check');
  perform t.fails('Schild mit eingebautem Schlüssel', 'insert into public.shop_artikel (name, preis, pfad) values (''S'', 1, ''deko:gold'')', 'shop_artikel_pfad_check');
  insert into public.shop_artikel (id, name, preis, pfad, art, kategorie) values (d, 'Eigener Rahmen', 40, 'shop/53000000-0000-4000-8000-000000000002.webp', 'deko', 'Avatar-Deko');
  perform t.eq('Admin legt eigene Deko (WebP) an', (select art from public.shop_artikel where id = d), 'deko');
  perform t.fails('Unbekannte Art', 'insert into public.shop_artikel (name, preis, pfad, art) values (''U'', 1, ''deko:uu'', ''quatsch'')', 'shop_artikel_art_check');
  delete from public.shop_artikel where id = neon; -- getragene Deko verschwindet aus dem Shop → Profil bleibt heil
  perform t.eq('Deko gelöscht: Profil trägt nichts mehr', (select avatar_deko_artikel from public.profiles where id = A), null::uuid);
  perform public.aura_setzen(C, 0);
  perform t.root();
end $$;

\echo == Admin-Reset (Migration 0040)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; C uuid := 'a0000000-0000-0000-0000-000000000004';
  s uuid := '54000000-0000-4000-8000-000000000001'; d uuid := '54000000-0000-4000-8000-000000000002';
begin
  perform t.login(A);
  insert into public.shop_artikel (id, name, preis, pfad) values (s, 'Reset-Schild', 30, 'shop/54000000-0000-4000-8000-000000000001.png');
  insert into public.shop_artikel (id, name, preis, pfad, art) values (d, 'Reset-Deko', 20, 'shop/54000000-0000-4000-8000-000000000002.png', 'deko');
  perform public.aura_setzen(A, 100);
  perform public.shop_kaufen(s);
  perform public.shop_kaufen(d);
  update public.profiles set namensschild_artikel = s, avatar_deko_artikel = d where id = A;
  perform t.eq('Vor dem Reset: Aura 50', private.aura_summe(A), 50);
  perform t.eq('Reset gibt 50 Aura zurück', public.admin_shop_zuruecksetzen(), 100);
  perform t.eq('Keine Käufe mehr', (select count(*) from public.shop_kaeufe where user_id = A), 0::bigint);
  perform t.eq('Schild und Deko abgelegt', (select namensschild_artikel is null and avatar_deko_artikel is null from public.profiles where id = A), true);
  perform t.eq('Nochmal kaufen geht wieder', public.shop_kaufen(s), 70);
  perform t.eq('Zweiter Reset ohne Käufe unverändert', public.admin_shop_zuruecksetzen(), 100);
  -- Tag: A hat ihn aus dem Test davor schon freigeschaltet (Aura 100) → zurückgeben, neu freischalten, setzen, zurückgeben
  perform t.eq('Tag-Reset gibt die 20 Aura der Freischaltung zurück', public.admin_tag_zuruecksetzen(), 120);
  perform t.eq('Tag weg und wieder gesperrt', (select tag is null and not tag_frei from public.profiles where id = A), true);
  perform t.fails('Danach wieder gesperrt', format('update public.profiles set tag = ''NEU'' where id = %L', A), 'freischalten');
  perform t.eq('Neu freischalten kostet wieder 20', public.tag_freischalten(), 100);
  update public.profiles set tag = 'TEST', tag_symbol = 'stern', tag_farbe = 'gelb' where id = A;
  perform t.eq('Eigener Tag gesetzt', (select tag from public.profiles where id = A), 'TEST');
  perform t.eq('Nochmal zurückgeben: +20', public.admin_tag_zuruecksetzen(), 120);
  update public.profiles set tag = 'ADMN' where id = A; -- gratis, ohne Freischalten
  perform t.eq('ADMN gesetzt', (select tag from public.profiles where id = A), 'ADMN');
  perform t.eq('ADMN zurückgeben: keine Aura (nie bezahlt)', public.admin_tag_zuruecksetzen(), 120);
  perform t.eq('ADMN weg', (select tag from public.profiles where id = A), null::text);
  -- Mitglieder dürfen das nicht
  perform t.login(C);
  perform t.fails('Mitglied: Shop-Reset verboten', 'select public.admin_shop_zuruecksetzen()', 'Nur Admins');
  perform t.fails('Mitglied: Tag-Reset verboten', 'select public.admin_tag_zuruecksetzen()', 'Nur Admins');
  perform t.login(A);
  perform public.aura_setzen(A, 0);
  perform t.root();
end $$;

\echo == Shop-Varianten (Migration 0041)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; C uuid := 'a0000000-0000-0000-0000-000000000004';
  v1 uuid := '55000000-0000-4000-8000-000000000001';
begin
  perform t.login(A);
  insert into public.shop_artikel (id, name, preis, pfad, gruppe, variante, variante_farbe)
    values (v1, 'Welle Rot', 10, 'shop/55000000-0000-4000-8000-000000000001.png', 'Welle', 'Rot', '#ff0000');
  perform t.eq('Variante gespeichert', (select variante_farbe from public.shop_artikel where id = v1), '#ff0000');
  perform t.fails('Farbe muss #rrggbb sein', format('update public.shop_artikel set variante_farbe = ''rot'' where id = %L', v1), 'check');
  perform t.fails('Gruppe nicht leer', format('update public.shop_artikel set gruppe = ''   '' where id = %L', v1), 'check');
  perform t.fails('Variantenname höchstens 20 Zeichen', format('update public.shop_artikel set variante = %L where id = %L', repeat('x', 21), v1), 'check');
  perform t.login(C);
  perform t.eq('Mitglieder sehen die Variante', (select variante from public.shop_artikel where id = v1), 'Rot');
  update public.shop_artikel set variante = 'Blau' where id = v1; -- RLS: 0 Zeilen
  perform t.eq('Mitglied ändert nichts (0 Zeilen)', (select variante from public.shop_artikel where id = v1), 'Rot');
  perform t.root();
end $$;

\echo == Shop-Bundles (Migration 0042)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; C uuid := 'a0000000-0000-0000-0000-000000000004';
  x1 uuid := '56000000-0000-4000-8000-000000000001'; x2 uuid := '56000000-0000-4000-8000-000000000002'; x3 uuid := '56000000-0000-4000-8000-000000000003';
  b uuid := '56000000-0000-4000-8000-0000000000b1'; b2 uuid := '56000000-0000-4000-8000-0000000000b2';
  r integer;
begin
  perform t.login(A);
  insert into public.shop_artikel (id, name, preis, pfad, created_at) values
    (x1, 'B-Eins', 30, 'shop/56000000-0000-4000-8000-000000000001.png', now() - interval '3 days'),
    (x2, 'B-Zwei', 20, 'shop/56000000-0000-4000-8000-000000000002.png', now() - interval '2 days'),
    (x3, 'B-Drei', 50, 'shop/56000000-0000-4000-8000-000000000003.png', now() - interval '1 day');
  insert into public.shop_buendel (id, name, preis) values (b, 'Paket', 70);
  insert into public.shop_buendel_artikel (buendel_id, artikel_id) values (b, x1), (b, x2), (b, x3);
  perform t.login(C);
  perform t.eq('Mitglied sieht das Bundle', (select count(*) from public.shop_buendel where id = b), 1::bigint);
  perform t.eq('Mitglied sieht die Artikel im Bundle', (select count(*) from public.shop_buendel_artikel where buendel_id = b), 3::bigint);
  perform t.fails('Mitglied legt kein Bundle an', 'insert into public.shop_buendel (name, preis) values (''Mein'', 1)', 'row-level');
  update public.shop_buendel set preis = 1 where id = b; -- RLS: 0 Zeilen
  perform t.eq('Preis blieb 70', (select preis from public.shop_buendel where id = b), 70);
  perform t.fails('Mitglied fügt keinen Artikel hinzu', format('insert into public.shop_buendel_artikel values (%L, %L)', b, x1), 'row-level');
  perform t.fails('Direktes Eintragen in shop_kaeufe verboten', format('insert into public.shop_kaeufe (user_id, artikel_id, preis) values (%L, %L, 0)', C, x1), 'permission denied');
  perform t.login(A); perform public.aura_setzen(C, 60);
  perform t.login(C);
  perform t.fails('Zu wenig Aura (60 < 70)', format('select public.shop_buendel_kaufen(%L)', b), 'brauchst du 70');
  perform t.login(A); perform public.aura_setzen(C, 100);
  perform t.login(C);
  r := public.shop_buendel_kaufen(b);
  perform t.eq('Bundle kostet 70, Rest 30', r, 30);
  perform t.eq('Alle drei Artikel gehören C', (select count(*) from public.shop_kaeufe where user_id = C and artikel_id in (x1, x2, x3)), 3::bigint);
  perform t.eq('Verteilter Preis ergibt genau 70', (select sum(preis) from public.shop_kaeufe where user_id = C and artikel_id in (x1, x2, x3)), 70::bigint);
  perform t.fails('Nochmal kaufen geht nicht', format('select public.shop_buendel_kaufen(%L)', b), 'schon alles');
  perform t.fails('Einzelkauf eines enthaltenen Artikels geht nicht', format('select public.shop_kaufen(%L)', x1), 'schon gekauft');
  -- teilweise Besitz: anteilig günstiger
  perform t.root();
  delete from public.shop_kaeufe where user_id = C and artikel_id in (x2, x3); -- als Superuser
  perform t.login(A); perform public.aura_setzen(C, 100); perform t.login(C);
  r := public.shop_buendel_kaufen(b);
  -- fehlend: 20 + 50 = 70 von 100 → 70 * 0.7 = 49
  perform t.eq('Teilbesitz: nur 49 statt 70', r, 51);
  perform t.eq('Teilbesitz: neu gezahlte Preise 49', (select sum(preis) from public.shop_kaeufe where user_id = C and artikel_id in (x2, x3)), 49::bigint);
  -- Admin-Reset gibt exakt zurück (hier als A mit eigenem Kauf)
  perform t.login(A); perform public.aura_setzen(A, 100);
  r := public.shop_buendel_kaufen(b);
  perform t.eq('Admin zahlt auch: 100 - 70', r, 30);
  perform t.eq('Admin-Reset gibt 70 zurück', public.admin_shop_zuruecksetzen(), 100);
  -- ausgeblendet / abgelaufen
  update public.shop_buendel set aktiv = false where id = b;
  perform t.login(C);
  perform t.fails('Ausgeblendetes Bundle nicht kaufbar', format('select public.shop_buendel_kaufen(%L)', b), 'gibt es nicht');
  perform t.login(A);
  update public.shop_buendel set aktiv = true, sichtbar_bis = now() - interval '1 hour' where id = b;
  perform t.login(C);
  perform t.fails('Abgelaufenes Bundle nicht kaufbar', format('select public.shop_buendel_kaufen(%L)', b), 'gibt es nicht');
  -- Preis 0 bei ungleichen Rundungen: 3 Artikel zu 1 Aura, Bundle 1
  perform t.login(A);
  insert into public.shop_artikel (id, name, preis, pfad) values
    ('56000000-0000-4000-8000-000000000011', 'R1', 1, 'shop/56000000-0000-4000-8000-000000000011.png'),
    ('56000000-0000-4000-8000-000000000012', 'R2', 1, 'shop/56000000-0000-4000-8000-000000000012.png'),
    ('56000000-0000-4000-8000-000000000013', 'R3', 1, 'shop/56000000-0000-4000-8000-000000000013.png');
  insert into public.shop_buendel (id, name, preis) values (b2, 'Rundung', 1);
  insert into public.shop_buendel_artikel select b2, id from public.shop_artikel where name in ('R1', 'R2', 'R3');
  perform public.aura_setzen(A, 10);
  perform t.eq('Rundung: Bundle für 1 Aura', public.shop_buendel_kaufen(b2), 9);
  perform t.eq('Rundung: Summe der Einzelpreise genau 1', (select sum(preis) from public.shop_kaeufe where user_id = A and artikel_id in (select id from public.shop_artikel where name in ('R1', 'R2', 'R3'))), 1::bigint);
  perform t.eq('Reset gibt genau 1 zurück', public.admin_shop_zuruecksetzen(), 10);
  -- Löschen: Bundle weg, Artikel bleiben
  delete from public.shop_buendel where id = b2;
  perform t.eq('Artikel bleiben nach Bundle-Löschen', (select count(*) from public.shop_artikel where name = 'R1'), 1::bigint);
  perform t.eq('Verknüpfungen weg', (select count(*) from public.shop_buendel_artikel where buendel_id = b2), 0::bigint);
  delete from public.shop_artikel where id = x1;
  perform t.eq('Artikel löschen nimmt ihn aus dem Bundle', (select count(*) from public.shop_buendel_artikel where buendel_id = b), 2::bigint);
  perform public.aura_setzen(A, 0); perform public.aura_setzen(C, 0);
  perform t.root();
end $$;

\echo == Bundle-Kategorie (Migration 0043)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; C uuid := 'a0000000-0000-0000-0000-000000000004';
  b uuid := '57000000-0000-4000-8000-0000000000b1';
begin
  perform t.login(A);
  insert into public.shop_buendel (id, name, preis) values (b, 'Kat-Paket', 5);
  perform t.eq('Standard-Kategorie Allgemein', (select kategorie from public.shop_buendel where id = b), 'Allgemein');
  update public.shop_buendel set kategorie = 'Filme' where id = b;
  perform t.eq('Admin ändert die Kategorie', (select kategorie from public.shop_buendel where id = b), 'Filme');
  perform t.fails('Kategorie nicht leer', format('update public.shop_buendel set kategorie = ''  '' where id = %L', b), 'check');
  perform t.fails('Kategorie höchstens 30 Zeichen', format('update public.shop_buendel set kategorie = %L where id = %L', repeat('x', 31), b), 'check');
  perform t.login(C);
  update public.shop_buendel set kategorie = 'Fremd' where id = b; -- RLS: 0 Zeilen
  perform t.eq('Mitglied ändert nichts', (select kategorie from public.shop_buendel where id = b), 'Filme');
  perform t.login(A);
  delete from public.shop_buendel where id = b;
  perform t.root();
end $$;

\echo == Bundles mit Varianten (Migration 0044)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; C uuid := 'a0000000-0000-0000-0000-000000000004';
  s1 uuid := '58000000-0000-4000-8000-000000000001'; s2 uuid := '58000000-0000-4000-8000-000000000002'; x uuid := '58000000-0000-4000-8000-000000000003';
  b uuid := '58000000-0000-4000-8000-0000000000b1';
begin
  perform t.login(A);
  insert into public.shop_artikel (id, name, preis, pfad, gruppe, variante, variante_farbe, created_at) values
    (s1, 'LS Blau', 20, 'shop/58000000-0000-4000-8000-000000000001.png', 'Lichtschwert', 'Blau', '#1c7ed6', now() - interval '3 days'),
    (s2, 'LS Grün', 20, 'shop/58000000-0000-4000-8000-000000000002.png', 'Lichtschwert', 'Grün', '#2f9e44', now() - interval '2 days');
  insert into public.shop_artikel (id, name, preis, pfad, created_at) values (x, 'Umhang', 40, 'shop/58000000-0000-4000-8000-000000000003.png', now() - interval '1 day');
  insert into public.shop_buendel (id, name, preis) values (b, 'Jedi', 40);
  insert into public.shop_buendel_artikel values (b, s1), (b, s2), (b, x);
  perform t.eq('Standard: Käufer wählt (varianten_alle = false)', (select varianten_alle from public.shop_buendel where id = b), false);
  perform public.aura_setzen(C, 200);
  perform t.login(C);
  perform t.fails('Ohne Auswahl geht es nicht', format('select public.shop_buendel_kaufen(%L)', b), 'genau eine');
  perform t.fails('Zwei aus derselben Gruppe geht nicht', format('select public.shop_buendel_kaufen(%L, array[%L, %L]::uuid[])', b, s1, s2), 'genau eine');
  perform t.fails('Der feste Artikel gehört nicht zur Auswahl', format('select public.shop_buendel_kaufen(%L, array[%L, %L]::uuid[])', b, s1, x), 'gehört nicht');
  perform t.fails('Fremder Artikel gehört nicht zum Bundle', format('select public.shop_buendel_kaufen(%L, array[%L::uuid, gen_random_uuid()])', b, s1), 'gehört nicht');
  perform t.eq('Nichts wurde gekauft', (select count(*) from public.shop_kaeufe where user_id = C and artikel_id in (s1, s2, x)), 0::bigint);
  -- Auswahl Blau: Umhang + Blau = 60 einzeln, Bundle 40
  perform t.eq('Auswahl Blau: 40 Aura', public.shop_buendel_kaufen(b, array[s1]), 160);
  perform t.eq('Blau und Umhang gehören C', (select count(*) from public.shop_kaeufe where user_id = C and artikel_id in (s1, x)), 2::bigint);
  perform t.eq('Grün gehört C nicht', (select count(*) from public.shop_kaeufe where user_id = C and artikel_id = s2), 0::bigint);
  perform t.eq('Verteilter Preis = 40', (select sum(preis) from public.shop_kaeufe where user_id = C and artikel_id in (s1, s2, x)), 40::bigint);
  perform t.fails('Nochmal mit Blau: schon alles', format('select public.shop_buendel_kaufen(%L, array[%L]::uuid[])', b, s1), 'schon alles');
  -- anderes Grün dazu: Umhang schon da, Grün fehlt: 40 * 20/60 = 13
  perform t.eq('Grün nachträglich: nur 13 Aura (anteilig)', public.shop_buendel_kaufen(b, array[s2]), 147);
  -- Teilbesitz mit Auswahl des schon gekauften: nur Umhang fehlt nicht -> alles da
  perform t.login(A);
  perform t.root();
  delete from public.shop_kaeufe where user_id = C and artikel_id in (s1, s2, x);
  -- alle Varianten: 80 einzeln, Bundle 40
  perform t.login(A);
  update public.shop_buendel set varianten_alle = true where id = b;
  perform t.login(C);
  perform t.eq('Alle Varianten: ohne Auswahl, 40 Aura', public.shop_buendel_kaufen(b), 107);
  perform t.eq('Alle drei gehören C', (select count(*) from public.shop_kaeufe where user_id = C and artikel_id in (s1, s2, x)), 3::bigint);
  perform t.eq('Summe der Einzelpreise = 40', (select sum(preis) from public.shop_kaeufe where user_id = C and artikel_id in (s1, s2, x)), 40::bigint);
  perform t.login(A);
  perform t.root();
  delete from public.shop_kaeufe where user_id = C and artikel_id in (s1, s2, x);
  perform t.login(A);
  perform public.aura_setzen(C, 0);
  delete from public.shop_buendel where id = b;
  perform t.root();
end $$;

\echo == Aura-Belohnungen (Migration 0033)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; C uuid := 'a0000000-0000-0000-0000-000000000004';
  vorher integer; r jsonb;
begin
  perform t.login(C);
  vorher := private.aura_summe(C);
  r := public.aura_taeglich();
  perform t.eq('Täglicher Bonus +1', (r ->> 'menge')::integer, 1);
  r := public.aura_taeglich();
  perform t.eq('Am selben Tag nicht nochmal', (r ->> 'menge')::integer, 0);
  perform t.eq('Summe +1', private.aura_summe(C), vorher + 1);
  perform t.fails('Direkt eintragen verboten', format('insert into public.aura_belohnungen (profile_id, art, bezug, menge) values (%L, ''admin'', ''x'', 500)', C), 'permission denied');
  perform t.fails('Mitglied schenkt keine Aura', format('select public.aura_schenken(%L, 5, ''Danke'')', C), 'Nur Admins');
  perform t.login(A);
  perform t.fails('Begründung nötig', format('select public.aura_schenken(%L, 5, '''')', C), 'Begründung');
  perform t.eq('Admin schenkt 5', public.aura_schenken(C, 5, 'Klassensprecher'), vorher + 6);
  perform public.aura_setzen(C, 3);
  perform t.eq('Einstellen gilt trotz Belohnungen genau', private.aura_summe(C), 3);
  perform t.root();
end $$;

\echo == Aura-Serie gestaffelt (Migration 0045)
do $$
declare
  F uuid := 'a0000000-0000-0000-0000-000000000007';
  heute date := (now() at time zone 'Europe/Berlin')::date;
  r jsonb;
begin
  -- je Zeile: so viele Tage am Stück bis gestern vorher → erwartete Tagesmenge und Serien-Bonus heute
  for r in select jsonb_build_object('vorher', v, 'menge', m, 'serie', se) from (values
    (0, 1, 0), (5, 1, 0), (6, 1, 6), (7, 2, 0), (12, 2, 0), (13, 1, 6), (14, 3, 0), (19, 3, 0), (20, 1, 6),
    (21, 4, 0), (26, 4, 0), (27, 1, 6), (28, 4, 0), (60, 4, 0), (69, 1, 6)) as x(v, m, se)
  loop
    perform t.root();
    delete from public.aura_belohnungen where profile_id = F and art in ('taeglich', 'serie');
    insert into public.aura_belohnungen (profile_id, art, bezug, menge)
      select F, 'taeglich', (heute - k)::text, 1 from generate_series(1, (r ->> 'vorher')::int) k;
    perform t.login(F);
    perform t.eq(format('Serie: %s Tage vorher → Tagesmenge', r ->> 'vorher'), (public.aura_taeglich() ->> 'menge')::int, (r ->> 'menge')::int);
    perform t.root();
    perform t.eq(format('Serie: %s Tage vorher → Serien-Bonus', r ->> 'vorher'),
      coalesce((select menge from public.aura_belohnungen where profile_id = F and art = 'serie' and bezug = heute::text), 0), (r ->> 'serie')::int);
  end loop;
  -- Gesamtmenge am 7. und 14. Tag: 7 Aura
  perform t.root();
  delete from public.aura_belohnungen where profile_id = F and art in ('taeglich', 'serie');
  insert into public.aura_belohnungen (profile_id, art, bezug, menge) select F, 'taeglich', (heute - k)::text, 1 from generate_series(1, 6) k;
  perform t.login(F);
  perform public.aura_taeglich();
  perform t.root();
  perform t.eq('Am 7. Tag insgesamt 7 Aura', (select sum(menge) from public.aura_belohnungen where profile_id = F and bezug = heute::text), 7::bigint);
  perform t.login(F);
  perform t.eq('Zweimal am Tag: nichts mehr', (public.aura_taeglich() ->> 'menge')::int, 0);
  -- Lücke setzt die Serie zurück: gestern und vorgestern fehlen nicht, aber vor 4 Tagen schon → Serie 4 → 1 Aura
  perform t.root();
  delete from public.aura_belohnungen where profile_id = F and art in ('taeglich', 'serie');
  insert into public.aura_belohnungen (profile_id, art, bezug, menge) select F, 'taeglich', (heute - k)::text, 1 from generate_series(1, 3) k;
  insert into public.aura_belohnungen (profile_id, art, bezug, menge) select F, 'taeglich', (heute - k)::text, 1 from generate_series(5, 20) k;
  perform t.login(F);
  perform t.eq('Lücke: Serie beginnt neu (Tag 4 = 1 Aura)', (public.aura_taeglich() ->> 'menge')::int, 1);
  perform t.root();
  delete from public.aura_belohnungen where profile_id = F and art in ('taeglich', 'serie');
end $$;

\echo == Shop ausblenden (Migration 0034)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; C uuid := 'a0000000-0000-0000-0000-000000000004';
  s1 uuid := '51000000-0000-4000-8000-000000000001'; s2 uuid := '51000000-0000-4000-8000-000000000002';
  s3 uuid := '51000000-0000-4000-8000-000000000003';
begin
  perform t.login(A);
  insert into public.shop_artikel (id, name, preis, pfad) values
    (s1, 'Sichtbar', 0, 'shop/51000000-0000-4000-8000-000000000001.png'),
    (s2, 'Von Hand aus', 0, 'shop/51000000-0000-4000-8000-000000000002.png'),
    (s3, 'Abgelaufen', 0, 'shop/51000000-0000-4000-8000-000000000003.png');
  update public.shop_artikel set aktiv = false where id = s2;
  update public.shop_artikel set sichtbar_bis = now() - interval '1 minute' where id = s3;
  perform t.login(C);
  update public.shop_artikel set aktiv = false where id = s1; -- RLS: ändert 0 Zeilen, kein Fehler
  perform t.eq('Mitglied blendet nicht aus', (select aktiv from public.shop_artikel where id = s1), true);
  perform t.eq('Sichtbares Schild lässt sich kaufen', public.shop_kaufen(s1) >= 0, true);
  perform t.fails('Von Hand ausgeblendet: nicht kaufbar', format('select public.shop_kaufen(%L)', s2), 'gibt es nicht');
  perform t.fails('Abgelaufen: nicht kaufbar', format('select public.shop_kaufen(%L)', s3), 'gibt es nicht');
  perform t.login(A);
  update public.shop_artikel set aktiv = true, sichtbar_bis = null where id = s3;
  perform t.login(C);
  perform t.eq('Wieder eingeblendet: kaufbar', public.shop_kaufen(s3) >= 0, true);
  perform t.root();
end $$;

\echo == @shop und Einführung (Migration 0035)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; C uuid := 'a0000000-0000-0000-0000-000000000004';
begin
  perform t.login(C);
  perform t.eq('Standard: kein @shop, Einführung offen', (select shop_ping::text || einfuehrung::text from public.profiles where id = C), 'false0');
  update public.profiles set shop_ping = true, einfuehrung = 1 where id = C;
  perform t.eq('Ich schalte @shop ein und sehe die Einführung als gesehen', (select shop_ping::text || einfuehrung::text from public.profiles where id = C), 'true1');
  update public.profiles set shop_ping = true where id = A; -- RLS: fremde Zeile, ändert nichts
  perform t.eq('Bei anderen kann ich nichts umschalten', (select shop_ping from public.profiles where id = A), false);
  perform t.fails('Einführung: Wert begrenzt', format('update public.profiles set einfuehrung = 500 where id = %L', C), 'check');
  perform t.root();
end $$;

\echo == Gelöschte Nachrichten entfernen (Migration 0036)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; M uuid := 'a0000000-0000-0000-0000-000000000002';
  C uuid := 'a0000000-0000-0000-0000-000000000004';
  k uuid; m1 uuid; m2 uuid; m3 uuid; antwort uuid;
begin
  select id into k from public.channels where name = 'allgemein' limit 1;
  perform t.login(C);
  insert into public.messages (channel_id, body) values (k, 'weg 1') returning id into m1;
  insert into public.messages (channel_id, body) values (k, 'bleibt') returning id into m2;
  insert into public.messages (channel_id, body, reply_to) values (k, 'antwort', m1) returning id into antwort;
  perform public.delete_message(m1);
  perform t.fails('Nicht gelöschte Nachricht bleibt unangetastet', format('select public.nachricht_entfernen(%L)', m2), 'nicht gelöscht');
  perform t.login(M);
  insert into public.messages (channel_id, body) values (k, 'von der Moderation') returning id into m3;
  perform public.delete_message(m3);
  perform t.login(C);
  perform t.fails('Mitglied entfernt keinen fremden Platzhalter', format('select public.nachricht_entfernen(%L)', m3), 'Nur eigene');
  perform public.nachricht_entfernen(m1);
  perform t.root();
  perform t.eq('Eigener Platzhalter ist weg', (select count(*) from public.messages where id = m1)::int, 0);
  perform t.eq('Antwort bleibt, nur ohne Zitat', (select reply_to is null from public.messages where id = antwort), true);
  perform t.eq('Ungelöschte Nachricht ist noch da', (select count(*) from public.messages where id = m2)::int, 1);
  perform t.login(A);
  perform public.nachricht_entfernen(m3);
  perform public.nachricht_entfernen(m3); -- schon weg: kein Fehler
  perform t.root();
  perform t.eq('Admin entfernt fremden Platzhalter', (select count(*) from public.messages where id = m3)::int, 0);
end $$;

\echo === Push (0037): Geräte-Abos, Einstellungen, Konfiguration, Trigger ===
-- eigene Testpersonen (Berta ist durch frühere Tests schon gelöscht): D = ...05, E = ...06, beide Mitglieder
insert into auth.users (id, email) values ('a0000000-0000-0000-0000-000000000005', 'd@x'), ('a0000000-0000-0000-0000-000000000006', 'e@x');
insert into public.profiles (id, sp_id, display_name, role) values
  ('a0000000-0000-0000-0000-000000000005', 'sp5', 'Dora', 'member'), ('a0000000-0000-0000-0000-000000000006', 'sp6', 'Emil', 'member');
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; B uuid := 'a0000000-0000-0000-0000-000000000005'; C uuid := 'a0000000-0000-0000-0000-000000000006';
  X uuid := 'a0000000-0000-0000-0000-000000000009';
  rc int;
begin
  -- Geräte-Abos: Anlegen nur über push_abonnieren, Lesen/Löschen nur eigene
  perform t.login(B);
  perform public.push_abonnieren('https://push.example/b1', 'p256', 'authgeheim', '  iPhone · Safari  ');
  perform t.eq('Gerät angemeldet, Bezeichnung getrimmt', (select geraet from public.push_abos where endpoint = 'https://push.example/b1'), 'iPhone · Safari');
  perform t.fails('Direktes Einfügen verboten', 'insert into public.push_abos (user_id, endpoint, p256dh, auth) values (auth.uid(), ''https://x/1'', ''k'', ''a'')', 'permission denied');
  perform t.fails('Direktes Ändern verboten', 'update public.push_abos set user_id = auth.uid()', 'permission denied');
  perform t.fails('Nur https-Endpunkte', 'select public.push_abonnieren(''http://x'', ''k'', ''a'')', 'check');
  perform t.login(C);
  perform t.eq('Fremde Geräte unsichtbar', (select count(*) from public.push_abos), 0::bigint);
  delete from public.push_abos;
  get diagnostics rc = row_count;
  perform t.eq('Fremdes Gerät nicht löschbar', rc, 0);
  perform public.push_abonnieren('https://push.example/b1', 'p256neu', 'authneu', null); -- dasselbe Gerät, jetzt bei C angemeldet
  perform t.eq('Gerät wechselt zum neuen Konto', (select count(*) from public.push_abos where endpoint = 'https://push.example/b1'), 1::bigint);
  perform t.eq('Schlüssel aktualisiert', (select p256dh from public.push_abos where endpoint = 'https://push.example/b1'), 'p256neu');
  perform t.login(B);
  perform t.eq('Vorheriges Konto sieht das Gerät nicht mehr', (select count(*) from public.push_abos), 0::bigint);
  perform t.login(X);
  perform t.fails('Konto ohne Profil darf kein Gerät anmelden', 'select public.push_abonnieren(''https://push.example/x'', ''k'', ''a'')', 'Nicht angemeldet');
  perform t.anon();
  perform t.fails('anon darf kein Gerät anmelden', 'select public.push_abonnieren(''https://push.example/x'', ''k'', ''a'')', 'permission denied');
  perform t.login(C);
  for i in 1..12 loop perform public.push_abonnieren('https://push.example/c' || i, 'k', 'a', null); end loop;
  perform t.eq('Höchstens 10 Geräte je Person', (select count(*) from public.push_abos), 10::bigint);
  perform t.eq('Das neueste Gerät bleibt', (select count(*) from public.push_abos where endpoint = 'https://push.example/c12'), 1::bigint);
  delete from public.push_abos where endpoint = 'https://push.example/c12';
  get diagnostics rc = row_count;
  perform t.eq('Eigenes Gerät abmelden', rc, 1);

  -- Einstellungen am Profil
  perform t.login(B);
  perform t.eq('Erwähnungen und Ankündigungen sind standardmäßig an', (select push_erwaehnungen and push_ankuendigungen from public.profiles where id = B), true);
  update public.profiles set push_erwaehnungen = false, push_ankuendigungen = false where id = B;
  perform t.eq('Eigene Einstellung änderbar', (select push_erwaehnungen or push_ankuendigungen from public.profiles where id = B), false);
  update public.profiles set push_erwaehnungen = false where id = C;
  get diagnostics rc = row_count;
  perform t.eq('Fremdes Profil nicht änderbar', rc, 0);

  -- Kanal-Abos („alle Nachrichten“)
  insert into public.push_kanaele (channel_id) values (t.ch_all());
  perform t.fails('Kanal-Abo doppelt', format('insert into public.push_kanaele (channel_id) values (%L)', t.ch_all()), 'duplicate');
  perform t.fails('Kanal-Abo für unsichtbaren Kanal verboten', format('insert into public.push_kanaele (channel_id) values (%L)', t.ch_mods()), 'row-level security');
  perform t.fails('Kanal-Abo für fremde Person verboten', format('insert into public.push_kanaele (user_id, channel_id) values (%L, %L)', C, t.ch_hw()), 'permission denied');
  perform t.login(C);
  perform t.eq('Fremde Kanal-Abos unsichtbar', (select count(*) from public.push_kanaele), 0::bigint);
  perform t.login(B);
  delete from public.push_kanaele where channel_id = t.ch_all();
  get diagnostics rc = row_count;
  perform t.eq('Kanal-Abo abbestellen', rc, 1);

  -- Konfiguration: nur service_role
  perform t.login(A);
  perform t.fails('Admin liest push_konfig nicht', 'select * from public.push_konfig', 'permission denied');
  perform t.anon();
  perform t.fails('anon liest push_konfig nicht', 'select * from public.push_konfig', 'permission denied');
  perform t.service();
  perform t.eq('Genau eine Konfigurationszeile', (select count(*) from public.push_konfig), 1::bigint);
  perform t.eq('Geheimnis ist 64 Zeichen lang', (select char_length(geheimnis) from public.push_konfig), 64);
  perform t.eq('VAPID-Schlüssel noch leer', (select vapid_public is null from public.push_konfig), true);
  perform t.fails('Keine zweite Konfigurationszeile', 'insert into public.push_konfig (geheimnis) values (''x'')', 'duplicate');
  perform t.root();
end $$;

\echo === Push (0037): Trigger blockiert nie das Senden ===
-- pg_net gibt es in der Test-Datenbank nicht: eine Attrappe merkt sich die Aufrufe.
create schema net;
create table net.aufrufe (url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language plpgsql as $$
begin
  if current_setting('t.net_kaputt', true) = '1' then raise exception 'Netz kaputt'; end if;
  insert into net.aufrufe values (url, body, headers);
  return 1;
end $$;
do $$
declare
  B uuid := 'a0000000-0000-0000-0000-000000000005'; C uuid := 'a0000000-0000-0000-0000-000000000006';
  mid uuid; geh text;
begin
  perform t.login(B);
  insert into public.messages (channel_id, body) values (t.ch_all(), 'ohne Schlüssel');
  perform t.root();
  perform t.eq('Ohne VAPID-Schlüssel wird nichts angestoßen', (select count(*) from net.aufrufe), 0::bigint);

  update public.push_konfig set vapid_public = 'pub', vapid_private = '{}';
  select geheimnis into geh from public.push_konfig;
  perform t.login(B);
  insert into public.messages (channel_id, body) values (t.ch_all(), 'mit Schlüssel') returning id into mid;
  perform t.root();
  perform t.eq('Mit Schlüsseln und Geräten wird die Funktion einmal aufgerufen', (select count(*) from net.aufrufe), 1::bigint);
  perform t.eq('Aufruf: Aktion und Nachrichten-ID', (select body from net.aufrufe), jsonb_build_object('aktion', 'nachricht', 'id', mid));
  perform t.eq('Aufruf: Geheimnis im Kopf', (select headers->>'x-push-geheimnis' from net.aufrufe), geh);
  perform t.eq('Aufruf: Adresse der Edge Function', (select url from net.aufrufe), 'https://cxqdcbdijcksawqydyrh.supabase.co/functions/v1/push');

  perform set_config('t.net_kaputt', '1', false);
  perform t.login(C);
  insert into public.messages (channel_id, body) values (t.ch_all(), 'trotz kaputtem Netz') returning id into mid;
  perform t.root();
  perform t.eq('Fehler im Trigger blockiert die Nachricht nicht', (select count(*) from public.messages where id = mid), 1::bigint);
  perform set_config('t.net_kaputt', '', false);

  delete from public.push_abos;
  delete from net.aufrufe;
  perform t.login(B);
  insert into public.messages (channel_id, body) values (t.ch_all(), 'ohne Geräte');
  perform t.root();
  perform t.eq('Ohne angemeldetes Gerät wird nichts angestoßen', (select count(*) from net.aufrufe), 0::bigint);
end $$;
drop schema net cascade; -- danach fehlt pg_net wieder wie in der Test-Datenbank
do $$
declare B uuid := 'a0000000-0000-0000-0000-000000000005'; mid uuid;
begin
  insert into public.push_abos (user_id, endpoint, p256dh, auth) values (B, 'https://push.example/z', 'k', 'a');
  perform t.login(B);
  insert into public.messages (channel_id, body) values (t.ch_all(), 'ohne pg_net') returning id into mid;
  perform t.root();
  perform t.eq('Auch ohne pg_net wird die Nachricht gespeichert', (select count(*) from public.messages where id = mid), 1::bigint);
end $$;

\echo === /clear: kanal_leeren ===
insert into public.channels (name) values ('leeren-test');
select id as ch_leer from public.channels where name = 'leeren-test' \gset
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-0000000000a1'; M uuid := 'a0000000-0000-0000-0000-0000000000a2';
  B uuid := 'a0000000-0000-0000-0000-0000000000a3'; C uuid := 'a0000000-0000-0000-0000-0000000000a4';
  k uuid := (select id from public.channels where name = 'leeren-test');
  anderer uuid := t.ch_hw();
  r jsonb; gifts integer;
begin
  insert into auth.users (id, email) values (A, 'la@x'), (M, 'lm@x'), (B, 'lb@x'), (C, 'lc@x');
  insert into public.profiles (id, sp_id, display_name, role) values
    (A, 'spla', 'LAdmin', 'admin'), (M, 'splm', 'LMod', 'moderator'), (B, 'splb', 'LBerta', 'member'), (C, 'splc', 'LCarlo', 'member');
  -- 8 Nachrichten, älteste zuerst: B, C, A(Admin), B, M(Mod), C, B, B mit Datei
  insert into public.messages (channel_id, author_id, body, created_at) values
    (k, B, 'm1', now() - interval '8 minutes'), (k, C, 'm2', now() - interval '7 minutes'), (k, A, 'm3 admin', now() - interval '6 minutes'),
    (k, B, 'm4', now() - interval '5 minutes'), (k, M, 'm5 mod', now() - interval '4 minutes'), (k, C, 'm6', now() - interval '3 minutes'),
    (k, B, 'm7', now() - interval '2 minutes');
  insert into public.messages (channel_id, author_id, kind, attachment_path, attachment_name, attachment_mime, attachment_size, created_at)
    values (k, B, 'file', B::text || '/' || k::text || '/datei.pdf', 'datei.pdf', 'application/pdf', 10, now() - interval '1 minute');
  insert into public.messages (channel_id, author_id, body) values (anderer, B, 'bleibt im anderen Kanal');
  -- Aura an einer dieser Nachrichten: bleibt erhalten, weil nur weich gelöscht wird
  insert into public.aura_gifts (giver_id, receiver_id, message_id) select C, B, id from public.messages where channel_id = k and body = 'm1';
  select count(*) into gifts from public.aura_gifts;

  perform t.login(B);
  perform t.fails('Mitglied darf nicht leeren', format('select public.kanal_leeren(%L)', k), 'Nur Moderation');
  perform t.anon();
  perform t.fails('anon darf nicht leeren', format('select public.kanal_leeren(%L)', k), 'permission denied');
  perform t.login(M);
  perform t.fails('Anzahl 0 ist ungültig', format('select public.kanal_leeren(%L, 0)', k), 'mindestens 1');
  perform t.fails('Moderation ohne Leserecht (mods-Kanal ok, aber fremder Kanal-UUID)', format('select public.kanal_leeren(%L)', gen_random_uuid()), 'Kein Zugriff');

  -- Moderation, letzte 3: m7, Datei, m6 sind alle von Mitgliedern → 3 gelöscht, Pfad zurück
  select public.kanal_leeren(k, 3) into r;
  perform t.eq('Moderation: letzte 3 gelöscht', (r->>'geloescht')::int, 3);
  perform t.eq('Moderation: nichts übersprungen', (r->>'uebersprungen')::int, 0);
  perform t.eq('IDs der gelöschten Nachrichten kommen zurück', jsonb_array_length(r->'ids'), 3);
  perform t.eq('Dateipfad kommt zurück', r->'dateien', to_jsonb(array[B::text || '/' || k::text || '/datei.pdf']));
  perform t.root();
  perform t.eq('Genau 3 weich gelöscht', (select count(*) from public.messages where channel_id = k and deleted_at is not null), 3::bigint);
  perform t.eq('Inhalt und Datei sind weg', (select count(*) from public.messages where channel_id = k and deleted_at is not null and (body is not null or attachment_path is not null)), 0::bigint);
  perform t.eq('Andere Nachrichten unberührt', (select count(*) from public.messages where channel_id = k and deleted_at is null), 5::bigint);

  -- Moderation, letzte 4 der übrigen (m5 Mod = eigene, m4, m3 Admin, m2): Admin-Nachricht wird übersprungen
  perform t.login(M);
  select public.kanal_leeren(k, 4) into r;
  perform t.eq('Moderation: Admin-Nachricht übersprungen', (r->>'uebersprungen')::int, 1);
  perform t.eq('Moderation: 3 gelöscht (eigene, Mitglied, Mitglied)', (r->>'geloescht')::int, 3);
  perform t.root();
  perform t.eq('Admin-Nachricht steht noch', (select count(*) from public.messages where channel_id = k and body = 'm3 admin' and deleted_at is null), 1::bigint);

  -- Admin ohne Zahl: alles Übrige
  perform t.login(A);
  select public.kanal_leeren(k) into r;
  perform t.eq('Admin: alles Übrige gelöscht (m3, m1)', (r->>'geloescht')::int, 2);
  perform t.eq('Admin: nichts übersprungen', (r->>'uebersprungen')::int, 0);
  select public.kanal_leeren(k) into r;
  perform t.eq('Leerer Kanal: nichts zu tun', (r->>'geloescht')::int, 0);
  perform t.root();
  perform t.eq('Kanal hat nur noch gelöschte Nachrichten', (select count(*) from public.messages where channel_id = k and deleted_at is null), 0::bigint);
  perform t.eq('Anderer Kanal unberührt', (select count(*) from public.messages where channel_id = anderer and body = 'bleibt im anderen Kanal' and deleted_at is null), 1::bigint);
  perform t.eq('Aura bleibt erhalten', (select count(*) from public.aura_gifts), gifts::bigint);
  perform t.eq('Befehl /clear ist für Moderation eingetragen', (select min_role::text from public.bots where slug = 'clear'), 'moderator');
end $$;

\echo == Größere Profildekos (Migration 0049)
do $$ begin
  perform t.eq('Bucket namensschilder nimmt 10 MB', (select file_size_limit = 10485760 from storage.buckets where id = 'namensschilder'), true);
end $$;

\echo == Profilrahmen und Profildeko (Migration 0048)
do $$
declare
  A uuid := 'a0000000-0000-0000-0000-000000000001'; C uuid := 'a0000000-0000-0000-0000-000000000004';
  katze uuid; schnee uuid; r uuid := '59000000-0000-4000-8000-000000000001';
  p text := 'shop/59000000-0000-4000-8000-000000000001.png';
  neu text := 'insert into public.shop_artikel (name, preis, pfad, art, teile) values (''T'', 1, %L, %L, %L)';
begin
  select id into katze from public.shop_artikel where pfad = 'rahmen:katze';
  select id into schnee from public.shop_artikel where pfad = 'effekt:schnee';
  perform t.login(C);
  perform t.fails('Rahmen tragen ohne Kauf', format('update public.profiles set profil_rahmen_artikel = %L where id = %L', katze, C), 'nicht gekauft');
  perform t.fails('Profildeko tragen ohne Kauf', format('update public.profiles set profil_effekt_artikel = %L where id = %L', schnee, C), 'nicht gekauft');
  perform t.login(A);
  perform public.aura_setzen(C, 55);
  perform t.login(C);
  perform public.shop_kaufen(katze);
  perform t.eq('Rahmen und Profildeko kaufen: Aura 0', public.shop_kaufen(schnee), 0);
  update public.profiles set profil_rahmen_artikel = katze, profil_effekt_artikel = schnee where id = C;
  perform t.eq('Beides tragen', (select profil_rahmen_artikel = katze and profil_effekt_artikel = schnee from public.profiles where id = C), true);
  perform t.fails('Rahmen ist keine Profildeko', format('update public.profiles set profil_effekt_artikel = %L where id = %L', katze, C), 'nicht gekauft');
  perform t.fails('Rahmen ist keine Avatar-Deko', format('update public.profiles set avatar_deko_artikel = %L where id = %L', katze, C), 'nicht gekauft');
  update public.profiles set profil_rahmen_artikel = null where id = C;
  perform t.eq('Rahmen ablegen', (select profil_rahmen_artikel from public.profiles where id = C), null::uuid);
  perform t.fails('Mitglied stellt keinen Rahmen ein', format(neu, 'rahmen:xx', 'rahmen', null), 'row-level security');
  perform t.login(A);
  perform t.fails('Rahmen-Datei ohne Ebenen', format(neu, p, 'rahmen', null), 'shop_artikel_teile_check');
  perform t.fails('Ebenen: leere Liste', format(neu, p, 'rahmen', '[]'), 'shop_artikel_teile_check');
  perform t.fails('Ebenen: fremde Adresse', format(neu, p, 'rahmen', '[{"pfad":"https://example.org/x.png"}]'), 'shop_artikel_teile_check');
  perform t.fails('Ebenen: kein Pfad', format(neu, p, 'effekt', '[{"start":0}]'), 'shop_artikel_teile_check');
  perform t.fails('Schild hat keine Ebenen', format(neu, p, 'schild', '[{"pfad":"' || p || '"}]'), 'shop_artikel_teile_check');
  perform t.fails('Falscher Schlüssel für die Art', format(neu, 'effekt:schnee', 'rahmen', null), 'shop_artikel_pfad_check');
  insert into public.shop_artikel (id, name, preis, pfad, art, teile) values (r, 'Eigener', 5, p, 'rahmen', jsonb_build_array(jsonb_build_object('pfad', p, 'ebene', 'vorn')));
  perform public.aura_setzen(A, 5);
  perform public.shop_kaufen(r);
  update public.profiles set profil_rahmen_artikel = r where id = A;
  perform t.eq('Reset gibt den Preis zurück', public.admin_shop_zuruecksetzen() >= 5, true);
  perform t.eq('Reset legt den Rahmen ab', (select profil_rahmen_artikel from public.profiles where id = A), null::uuid);
  delete from public.shop_artikel where id = r;
  delete from public.shop_artikel where id = schnee;
  perform t.eq('Profildeko gelöscht: Profil bleibt heil', (select profil_effekt_artikel from public.profiles where id = C), null::uuid);
  perform public.aura_setzen(C, 0);
  perform public.aura_setzen(A, 0);
  perform t.root();
end $$;

\echo
\echo ALLE TESTS BESTANDEN
