-- 0033: Mehr Wege zu Aura. Alle Belohnungen stehen in aura_belohnungen; (person, art, bezug) ist eindeutig → nichts doppelt.
--   taeglich: +1 beim ersten Öffnen am Tag (aura_taeglich), nach 7 Tagen am Stück +5 extra (art serie)
--   umfrage:  +1 für die erste Stimme in einer Umfrage (in vote)
--   event:    +3 fürs Eintragen bei „Wer macht was“ (Edge Function event, mit Service-Rolle)
--   admin:    Admins schenken Aura mit Begründung (aura_schenken)
-- Aura = Geschenke + Belohnungen + Korrektur. Hängt von 0024 ab. Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create table public.aura_belohnungen (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  art        text not null check (art in ('taeglich', 'serie', 'umfrage', 'event', 'admin')),
  bezug      text not null,
  menge      integer not null check (menge between 1 and 1000),
  grund      text check (char_length(grund) <= 120),
  von        uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (profile_id, art, bezug)
);
create index aura_belohnungen_person_idx on public.aura_belohnungen (profile_id, created_at desc);
comment on table public.aura_belohnungen is 'Aura-Belohnungen (täglich, Umfrage, Event, Admin). Schreiben nur über Funktionen.';
alter table public.aura_belohnungen enable row level security;
create policy aura_belohnungen_select on public.aura_belohnungen for select to authenticated
  using (profile_id = (select auth.uid()) or private.is_staff());
grant select on public.aura_belohnungen to authenticated;

-- Summe: Geschenke + Belohnungen + Korrektur (nie unter 0)
create or replace function private.aura_summe(ziel uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select greatest(0, (select count(*)::integer from public.aura_gifts where receiver_id = ziel)
    + coalesce((select sum(menge)::integer from public.aura_belohnungen where profile_id = ziel), 0)
    + coalesce((select delta from public.aura_korrektur where profile_id = ziel), 0))
$$;

-- Belohnung eintragen (intern); gibt die Menge zurück oder 0, wenn es sie schon gab
create function private.aura_belohnen(ziel uuid, p_art text, p_bezug text, p_menge integer, p_grund text default null, p_von uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.aura_belohnungen (profile_id, art, bezug, menge, grund, von) values (ziel, p_art, p_bezug, p_menge, p_grund, p_von)
    on conflict (profile_id, art, bezug) do nothing;
  get diagnostics n = row_count;
  if n = 0 then return 0; end if;
  perform private.aura_badges(ziel);
  return p_menge;
end $$;
grant execute on function private.aura_belohnen(uuid, text, text, integer, text, uuid) to service_role;

-- Täglicher Bonus (Tag nach deutscher Zeit). Ergebnis: { menge, serie }
create function public.aura_taeglich() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  heute date := (now() at time zone 'Europe/Berlin')::date;
  n integer; s integer := 0;
begin
  if me is null or not private.is_member() then return jsonb_build_object('menge', 0, 'serie', 0); end if;
  n := private.aura_belohnen(me, 'taeglich', heute::text, 1);
  if n > 0 and (select count(*) from public.aura_belohnungen
                where profile_id = me and art = 'taeglich' and bezug::date between heute - 6 and heute) = 7 then
    s := private.aura_belohnen(me, 'serie', heute::text, 5);
  end if;
  return jsonb_build_object('menge', n, 'serie', s);
end $$;
revoke all on function public.aura_taeglich() from public, anon;
grant execute on function public.aura_taeglich() to authenticated;

-- Umfrage: erste Stimme bringt +1 (zurücknehmen und neu stimmen bringt nichts mehr). Event-Karten laufen über die Edge Function.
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
  perform private.aura_belohnen((select auth.uid()), 'umfrage', mid::text, 1);
end $$;

-- Admins schenken Aura mit Begründung
create function public.aura_schenken(ziel uuid, menge integer, grund text) returns integer
language plpgsql security definer set search_path = '' as $$
begin
  if private.my_role() is distinct from 'admin' then raise exception 'Nur Admins dürfen Aura schenken.' using errcode = '42501'; end if;
  if menge is null or menge < 1 or menge > 1000 then raise exception 'Zwischen 1 und 1000 Aura.' using errcode = '22023'; end if;
  if grund is null or char_length(btrim(grund)) < 3 or char_length(grund) > 120 then raise exception 'Bitte eine Begründung (3 bis 120 Zeichen).' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles where id = ziel) then raise exception 'Person nicht gefunden.' using errcode = 'P0002'; end if;
  perform private.aura_belohnen(ziel, 'admin', gen_random_uuid()::text, menge, btrim(grund), (select auth.uid()));
  return private.aura_summe(ziel);
end $$;
revoke all on function public.aura_schenken(uuid, integer, text) from public, anon;
grant execute on function public.aura_schenken(uuid, integer, text) to authenticated;

-- Aura einstellen: Belohnungen zählen mit, damit genau „wert“ herauskommt
create or replace function public.aura_setzen(ziel uuid, wert integer) returns void
language plpgsql security definer set search_path = '' as $$
declare basis integer;
begin
  if private.my_role() is distinct from 'admin' then
    raise exception 'Nur Admins dürfen Aura einstellen.' using errcode = '42501';
  end if;
  if wert is null or wert < 0 or wert > 100000 then
    raise exception 'Aura muss zwischen 0 und 100000 liegen.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = ziel) then
    raise exception 'Person nicht gefunden.' using errcode = 'P0002';
  end if;
  select (select count(*)::integer from public.aura_gifts where receiver_id = ziel)
       + coalesce((select sum(menge)::integer from public.aura_belohnungen where profile_id = ziel), 0) into basis;
  insert into public.aura_korrektur (profile_id, delta, gesetzt_von, gesetzt_am) values (ziel, wert - basis, (select auth.uid()), now())
    on conflict (profile_id) do update set delta = excluded.delta, gesetzt_von = excluded.gesetzt_von, gesetzt_am = excluded.gesetzt_am;
  if wert < 50 then delete from public.profile_badges where profile_id = ziel and badge_key = 'aura_50'; end if;
  if wert < 10 then delete from public.profile_badges where profile_id = ziel and badge_key = 'aura_10'; end if;
  perform private.aura_badges(ziel);
end $$;

-- Summen für die Anzeige: auch Personen, die nur Belohnungen haben
create or replace function public.aura_totals() returns table (profile_id uuid, n bigint)
language sql stable security definer set search_path = '' as $$
  select id, private.aura_summe(id)::bigint from (
    select receiver_id as id from public.aura_gifts
    union select profile_id from public.aura_korrektur
    union select profile_id from public.aura_belohnungen
  ) x where private.is_member()
$$;
