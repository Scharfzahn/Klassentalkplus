-- KlassenTalk+ – Korrekturen nach dem ersten Einspielen in ein echtes Supabase-Projekt
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- 1) Neue Supabase-Projekte vergeben keine Rechte automatisch mehr. Die Edge Functions
--    (Login, Bots, Konto löschen) laufen als service_role und brauchen sie ausdrücklich.
-- 2) Die Hilfsfunktionen für die RLS-Regeln gehören nicht in die öffentliche Schnittstelle
--    (/rest/v1/rpc/…). Sie ziehen in das Schema "private", das Supabase nicht ausliefert.
--    Die Regeln (Policies) folgen automatisch, nur Funktionen, die Hilfsfunktionen
--    beim Namen nennen, werden neu geschrieben.

-- ---------------------------------------------------------------------------
-- 1) Rechte für service_role (Edge Functions)
-- ---------------------------------------------------------------------------
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- ---------------------------------------------------------------------------
-- 2) Hilfsfunktionen in ein nicht ausgeliefertes Schema verschieben
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

alter function public.my_role()               set schema private;
alter function public.is_member()             set schema private;
alter function public.is_staff()              set schema private;
alter function public.can_read_channel(uuid)  set schema private;
alter function public.can_write_channel(uuid) set schema private;
alter function public.message_channel(uuid)   set schema private;
alter function public.shares_receipts(uuid)   set schema private;
alter function public.poll_is_anonymous(uuid) set schema private;
alter function public.storage_channel(text)   set schema private;

-- Funktionen, die Hilfsfunktionen beim Namen nennen: neu schreiben (Inhalt sonst unverändert).
create or replace function private.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.my_role() >= 'moderator', false)
$$;

create or replace function public.set_role(target uuid, new_role public.app_role) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.my_role() is distinct from 'admin' then
    raise exception 'Nur Admins dürfen Rollen ändern.' using errcode = '42501';
  end if;
  if target = (select auth.uid()) then
    raise exception 'Die eigene Rolle lässt sich nicht ändern.' using errcode = '42501';
  end if;
  update public.profiles set role = new_role where id = target;
  if not found then raise exception 'Person nicht gefunden.' using errcode = 'P0002'; end if;
end $$;

create or replace function public.set_mute(target uuid, until timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.app_role := private.my_role();
  target_role public.app_role;
begin
  if me is null or me < 'moderator' then
    raise exception 'Nur Moderation darf stummschalten.' using errcode = '42501';
  end if;
  select role into target_role from public.profiles where id = target;
  if target_role is null then raise exception 'Person nicht gefunden.' using errcode = 'P0002'; end if;
  if target_role >= me then
    raise exception 'Diese Person lässt sich nicht stummschalten.' using errcode = '42501';
  end if;
  if until is not null and (until <= now() or until > now() + interval '30 days') then
    raise exception 'Dauer muss zwischen jetzt und 30 Tagen liegen.' using errcode = '22023';
  end if;
  update public.profiles
     set muted_until = until, muted_by = case when until is null then null else (select auth.uid()) end
   where id = target;
end $$;

create or replace function public.delete_message(mid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  me public.app_role := private.my_role();
  m public.messages;
  author_role public.app_role;
begin
  if me is null then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  select * into m from public.messages where id = mid;
  if m.id is null or m.deleted_at is not null then return null; end if;
  if not private.can_read_channel(m.channel_id) then
    raise exception 'Kein Zugriff.' using errcode = '42501';
  end if;
  if m.author_id is distinct from uid then
    if me < 'moderator' then raise exception 'Nur eigene Nachrichten.' using errcode = '42501'; end if;
    if m.author_id is not null and me <> 'admin' then
      select role into author_role from public.profiles where id = m.author_id;
      if author_role >= me then raise exception 'Nicht erlaubt.' using errcode = '42501'; end if;
    end if;
  end if;
  update public.messages
     set deleted_at = now(), deleted_by = uid,
         body = null, payload = null, tally = '{}', waveform = null, sticker_id = null,
         attachment_path = null, attachment_name = null, attachment_mime = null,
         attachment_size = null, duration_ms = null
   where id = mid;
  return m.attachment_path;
end $$;

create or replace function public.mark_read(cid uuid, up_to timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  t timestamptz := least(coalesce(up_to, now()), now());
begin
  if not private.can_read_channel(cid) then
    raise exception 'Kein Zugriff.' using errcode = '42501';
  end if;
  insert into public.channel_reads (channel_id, user_id, last_read_at) values (cid, uid, t)
  on conflict (channel_id, user_id)
  do update set last_read_at = greatest(public.channel_reads.last_read_at, excluded.last_read_at);

  if exists (select 1 from public.channels where id = cid and is_announcement) then
    insert into public.message_reads (message_id, user_id)
    select m.id, uid from public.messages m
     where m.channel_id = cid and m.created_at <= t and m.deleted_at is null
       and m.author_id is distinct from uid
    on conflict do nothing;
  end if;
end $$;

create or replace function public.announcement_readers(mid uuid)
returns table (user_id uuid, display_name text, read_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (private.is_staff() or exists (
      select 1 from public.messages m where m.id = mid and m.author_id = (select auth.uid()))) then
    raise exception 'Nur Autor und Moderation sehen die Namen.' using errcode = '42501';
  end if;
  return query
    select r.user_id, p.display_name, r.read_at
      from public.message_reads r join public.profiles p on p.id = r.user_id
     where r.message_id = mid order by r.read_at;
end $$;

create or replace function public.announcement_stats(mid uuid)
returns table (read_count integer, total integer)
language plpgsql stable security definer set search_path = '' as $$
declare m public.messages; c public.channels;
begin
  select * into m from public.messages where id = mid;
  if m.id is null or not private.can_read_channel(m.channel_id) then
    raise exception 'Kein Zugriff.' using errcode = '42501';
  end if;
  select * into c from public.channels where id = m.channel_id;
  return query select
    (select count(*)::int from public.message_reads r where r.message_id = mid),
    (select count(*)::int from public.profiles p
      where p.role >= c.min_read_role and p.id is distinct from m.author_id);
end $$;

create or replace function public.vote(mid uuid, opt smallint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = mid and kind = 'poll' and deleted_at is null;
  if m.id is null or not private.can_read_channel(m.channel_id) then
    raise exception 'Umfrage nicht gefunden.' using errcode = 'P0002';
  end if;
  if opt is null then
    delete from public.poll_votes where message_id = mid and user_id = (select auth.uid());
    return;
  end if;
  if opt < 0 or opt >= jsonb_array_length(m.payload -> 'options') then
    raise exception 'Ungültige Antwort.' using errcode = '22023';
  end if;
  insert into public.poll_votes (message_id, user_id, option_index)
  values (mid, (select auth.uid()), opt)
  on conflict (message_id, user_id)
  do update set option_index = excluded.option_index, voted_at = now();
end $$;

-- Rechte der neu geschriebenen Funktionen (create or replace behält sie, hier zur Sicherheit)
revoke all on function public.set_role(uuid, public.app_role), public.set_mute(uuid, timestamptz),
  public.delete_message(uuid), public.mark_read(uuid, timestamptz), public.announcement_readers(uuid),
  public.announcement_stats(uuid), public.vote(uuid, smallint) from public, anon;
grant execute on function public.set_role(uuid, public.app_role), public.set_mute(uuid, timestamptz),
  public.delete_message(uuid), public.mark_read(uuid, timestamptz), public.announcement_readers(uuid),
  public.announcement_stats(uuid), public.vote(uuid, smallint) to authenticated;
