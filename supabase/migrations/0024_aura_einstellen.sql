-- 0024: Admins stellen die Aura einer Person direkt ein (z. B. Startwert oder Korrektur).
-- Die Danke-Geschenke (aura_gifts) bleiben unverändert; eine Korrektur je Person wird dazugezählt:
-- Aura = Anzahl Geschenke + Korrektur. aura_setzen(ziel, wert) rechnet die Korrektur so aus, dass genau „wert“ herauskommt.
-- Badges „Hilfsbereit“ (10) und „Aura-Meister“ (50) folgen der neuen Summe (auch nach unten).
-- Nichts Destruktives: neue Tabelle, neue Funktionen, bestehende Funktionen zählen die Korrektur mit.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create table public.aura_korrektur (
  profile_id  uuid primary key references public.profiles (id) on delete cascade,
  delta       integer not null,
  gesetzt_von uuid references public.profiles (id) on delete set null,
  gesetzt_am  timestamptz not null default now()
);
comment on table public.aura_korrektur is 'Von Admins eingestellte Aura: wird zu den Danke-Geschenken addiert. Schreiben nur über aura_setzen().';
alter table public.aura_korrektur enable row level security;
create policy aura_korrektur_select on public.aura_korrektur for select to authenticated using (private.is_member());
grant select on public.aura_korrektur to authenticated;

-- Summe einer Person (Geschenke + Korrektur, nie unter 0)
create function private.aura_summe(ziel uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select greatest(0, (select count(*)::integer from public.aura_gifts where receiver_id = ziel)
    + coalesce((select delta from public.aura_korrektur where profile_id = ziel), 0))
$$;

create function private.aura_badges(ziel uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare summe integer := private.aura_summe(ziel);
begin
  if summe >= 10 then insert into public.profile_badges (profile_id, badge_key) values (ziel, 'aura_10') on conflict do nothing; end if;
  if summe >= 50 then insert into public.profile_badges (profile_id, badge_key) values (ziel, 'aura_50') on conflict do nothing; end if;
end $$;

create function public.aura_setzen(ziel uuid, wert integer) returns void
language plpgsql security definer set search_path = '' as $$
declare geschenke integer;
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
  select count(*)::integer into geschenke from public.aura_gifts where receiver_id = ziel;
  insert into public.aura_korrektur (profile_id, delta, gesetzt_von, gesetzt_am) values (ziel, wert - geschenke, (select auth.uid()), now())
    on conflict (profile_id) do update set delta = excluded.delta, gesetzt_von = excluded.gesetzt_von, gesetzt_am = excluded.gesetzt_am;
  -- Badges folgen der Summe: dazu bei genug Aura, weg darunter
  if wert < 50 then delete from public.profile_badges where profile_id = ziel and badge_key = 'aura_50'; end if;
  if wert < 10 then delete from public.profile_badges where profile_id = ziel and badge_key = 'aura_10'; end if;
  perform private.aura_badges(ziel);
end $$;
revoke all on function public.aura_setzen(uuid, integer) from public, anon;
grant execute on function public.aura_setzen(uuid, integer) to authenticated;

-- Summen für die Anzeige: jetzt mit Korrektur (auch Personen, die nur eine Korrektur haben)
create or replace function public.aura_totals() returns table (profile_id uuid, n bigint)
language sql stable security definer set search_path = '' as $$
  select id, private.aura_summe(id)::bigint from (
    select receiver_id as id from public.aura_gifts union select profile_id from public.aura_korrektur
  ) x where private.is_member()
$$;

-- Automatische Badges beim Danke zählen die Korrektur mit
create or replace function private.aura_vergeben(geber uuid, ziel uuid, quelle uuid, danke uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if ziel is null or geber is null or ziel = geber then return false; end if;
  if not exists (select 1 from public.profiles where id = ziel) then return false; end if;
  if exists (select 1 from public.aura_gifts where giver_id = geber and message_id = quelle) then return false; end if;
  if (select count(*) from public.aura_gifts where giver_id = geber and created_at > now() - interval '24 hours') >= 5 then return false; end if;
  if (select count(*) from public.aura_gifts where giver_id = geber and receiver_id = ziel and created_at > now() - interval '24 hours') >= 2 then return false; end if;
  insert into public.aura_gifts (giver_id, receiver_id, message_id, thanks_id) values (geber, ziel, quelle, danke);
  perform private.aura_badges(ziel);
  return true;
end $$;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.aura_korrektur;
  end if;
end $$;
