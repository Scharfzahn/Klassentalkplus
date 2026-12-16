-- 0016: Aura – „Danke“ für Hilfe. Wer eine Nachricht hilfreich findet, gibt der Autorin/dem Autor +1 Aura.
-- * aura_gifts   – wer wem für welche Nachricht gedankt hat (sehen: nur die beiden; geschrieben wird nur über give_aura())
-- * give_aura()  – Regeln: nicht an sich selbst, nicht an Bots, 1× je Nachricht, höchstens 5 Aura je 24 h, höchstens 2 je Person und 24 h
-- * aura_totals() – Summen je Person (für die Anzeige im Profil; keine Rangliste in der App)
-- * Badges „Hilfsbereit“ (10 Aura) und „Aura-Meister“ (50 Aura) werden automatisch vergeben.
-- Nichts Destruktives: neue Tabelle, zwei Funktionen, zwei Badges.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create table public.aura_gifts (
  id         uuid primary key default gen_random_uuid(),
  giver_id   uuid not null references public.profiles (id) on delete cascade,
  receiver_id uuid not null references public.profiles (id) on delete cascade,
  message_id uuid not null references public.messages (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (giver_id, message_id),
  check (giver_id <> receiver_id)
);
create index aura_gifts_receiver_idx on public.aura_gifts (receiver_id);
create index aura_gifts_giver_idx on public.aura_gifts (giver_id, created_at desc);
alter table public.aura_gifts enable row level security;

-- Sehen dürfen nur die beiden Beteiligten; Schreiben nur über give_aura().
create policy aura_gifts_select on public.aura_gifts for select to authenticated
  using (giver_id = (select auth.uid()) or receiver_id = (select auth.uid()));
grant select on public.aura_gifts to authenticated;

insert into public.badges (key, name, description, icon, color, position) values
  ('aura_10', 'Hilfsbereit', '10 Aura bekommen.', 'herz', 'gruen', 10),
  ('aura_50', 'Aura-Meister', '50 Aura bekommen.', 'stern', 'gelb', 11);

create function public.give_aura(msg uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  ziel uuid;
  k uuid;
  summe integer;
begin
  if me is null or not private.is_member() then
    raise exception 'Nicht erlaubt.' using errcode = '42501';
  end if;
  select author_id, channel_id into ziel, k from public.messages where id = msg and deleted_at is null;
  if ziel is null or not private.can_read_channel(k) then
    raise exception 'Nachricht nicht gefunden.' using errcode = 'P0002';
  end if;
  if ziel = me then
    raise exception 'Du kannst dir selbst keine Aura geben.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.aura_gifts where giver_id = me and message_id = msg) then
    raise exception 'Du hast dich für diese Nachricht schon bedankt.' using errcode = 'P0001';
  end if;
  if (select count(*) from public.aura_gifts where giver_id = me and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Heute hast du schon 5 Aura vergeben. Morgen wieder!' using errcode = 'P0001';
  end if;
  if (select count(*) from public.aura_gifts where giver_id = me and receiver_id = ziel and created_at > now() - interval '24 hours') >= 2 then
    raise exception 'Du hast dich bei dieser Person heute schon zweimal bedankt.' using errcode = 'P0001';
  end if;
  insert into public.aura_gifts (giver_id, receiver_id, message_id) values (me, ziel, msg);
  select count(*) into summe from public.aura_gifts where receiver_id = ziel;
  if summe >= 10 then insert into public.profile_badges (profile_id, badge_key) values (ziel, 'aura_10') on conflict do nothing; end if;
  if summe >= 50 then insert into public.profile_badges (profile_id, badge_key) values (ziel, 'aura_50') on conflict do nothing; end if;
end $$;
revoke all on function public.give_aura(uuid) from public, anon;
grant execute on function public.give_aura(uuid) to authenticated;

create function public.aura_totals() returns table (profile_id uuid, n bigint)
language sql stable security definer set search_path = '' as $$
  select receiver_id, count(*) from public.aura_gifts where private.is_member() group by receiver_id
$$;
revoke all on function public.aura_totals() from public, anon;
grant execute on function public.aura_totals() to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.aura_gifts;
  end if;
end $$;
