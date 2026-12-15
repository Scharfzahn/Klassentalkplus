-- 0011: /event – Termin mit Aufgaben („Wer macht was“). Eine Event-Karte ist eine Umfrage-Nachricht (kind 'poll')
-- mit payload.event = true; die Aufgaben stehen in payload.options, Höchstzahlen in payload.max (Zahl oder null).
-- Wer eine Aufgabe übernimmt, steht in event_signups (mehrere Aufgaben je Person erlaubt). Ändern nur über event_toggle().
-- SPDX-License-Identifier: AGPL-3.0-or-later

create table public.event_signups (
  message_id   uuid not null references public.messages (id) on delete cascade,
  option_index smallint not null check (option_index >= 0),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (message_id, option_index, user_id)
);
create index event_signups_user_idx on public.event_signups (user_id);
alter table public.event_signups enable row level security;
grant select on public.event_signups to authenticated;

-- sichtbar für alle, die den Kanal lesen dürfen (Namen sind der Sinn der Sache)
create policy event_signups_select on public.event_signups for select to authenticated
  using (private.can_read_channel(private.message_channel(message_id)));

-- Aufgabe übernehmen bzw. nochmal tippen = wieder abgeben; Höchstzahl wird hier geprüft
create function public.event_toggle(mid uuid, opt smallint) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  m public.messages;
  ich uuid := (select auth.uid());
  grenze int;
  belegt int;
begin
  select * into m from public.messages
   where id = mid and kind = 'poll' and deleted_at is null and (payload ->> 'event') = 'true';
  if m.id is null or not private.can_read_channel(m.channel_id) then
    raise exception 'Termin nicht gefunden.' using errcode = 'P0002';
  end if;
  if opt is null or opt < 0 or opt >= jsonb_array_length(m.payload -> 'options') then
    raise exception 'Ungültige Aufgabe.' using errcode = '22023';
  end if;
  if exists (select 1 from public.event_signups where message_id = mid and option_index = opt and user_id = ich) then
    delete from public.event_signups where message_id = mid and option_index = opt and user_id = ich;
    return false;
  end if;
  grenze := nullif(m.payload -> 'max' ->> opt::int, 'null')::int;
  select count(*) into belegt from public.event_signups where message_id = mid and option_index = opt;
  if grenze is not null and belegt >= grenze then
    raise exception 'Diese Aufgabe ist schon voll.' using errcode = '23514';
  end if;
  insert into public.event_signups (message_id, option_index, user_id) values (mid, opt, ich);
  return true;
end $$;
revoke all on function public.event_toggle(uuid, smallint) from public, anon;
grant execute on function public.event_toggle(uuid, smallint) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.event_signups;
  end if;
end $$;

-- Befehl für /hilfe, Vorschläge und den Verteiler
insert into public.bots (slug, display_name, command, aliases, description, usage, min_role) values
  ('event', 'Event', 'event', '{termin}', 'Legt einen Termin mit Aufgaben an; jede Person übernimmt per Knopf, was sie mitbringt oder macht.',
   '/event Titel | Datum | Aufgabe (Anzahl) | Aufgabe …', 'member')
on conflict (slug) do nothing;
