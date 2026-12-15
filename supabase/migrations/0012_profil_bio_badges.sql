-- 0012: Profile mit Bio (Markdown) und Badges.
--
-- * profiles.bio        – kurzer Text über mich (bis 300 Zeichen, Markdown; gerendert wird nur im Browser, nie als HTML gespeichert)
-- * badges              – feste Liste der Abzeichen (Schlüssel, Name, Beschreibung, Symbol, Farbe); Pflege nur über SQL/Admin später
-- * profile_badges      – wer welches Abzeichen trägt; vergeben/entziehen nur Admins über give_badge()/take_badge()
--
-- Nichts Destruktives: eine neue Spalte, zwei neue Tabellen, zwei Funktionen.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.profiles
  add column bio text check (bio is null or char_length(bio) <= 300);
comment on column public.profiles.bio is 'Kurzer Text über mich (Markdown, bis 300 Zeichen); null = leer.';

-- Eigenes Profil: jetzt auch die Bio (Rolle/Stumm gehen weiterhin nur über set_role/set_mute).
grant update (bio) on public.profiles to authenticated;

create table public.badges (
  key         text primary key check (key ~ '^[a-z0-9_]{2,30}$'),
  name        text not null check (char_length(name) between 1 and 30),
  description text not null default '' check (char_length(description) <= 120),
  icon        text not null check (icon ~ '^[a-z0-9]{2,20}$'),  -- Name eines Symbols in app/js/icons.js
  color       text not null default 'primaer' check (color in ('primaer', 'gruen', 'rot', 'gelb', 'blau', 'lila')),
  position    integer not null default 0
);
comment on table public.badges is 'Feste Liste der Abzeichen. Symbol = Name aus app/js/icons.js, Farbe = Schlüsselwort (kein CSS).';

create table public.profile_badges (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  badge_key  text not null references public.badges (key) on delete cascade,
  granted_by uuid references public.profiles (id) on delete set null,
  granted_at timestamptz not null default now(),
  primary key (profile_id, badge_key)
);
create index profile_badges_badge_idx on public.profile_badges (badge_key);

alter table public.badges         enable row level security;
alter table public.profile_badges enable row level security;

-- Lesen dürfen alle Mitglieder; schreiben nur über die Funktionen unten (kein Insert/Update/Delete-Recht).
create policy badges_select on public.badges for select to authenticated using (private.is_member());
create policy profile_badges_select on public.profile_badges for select to authenticated using (private.is_member());
grant select on public.badges, public.profile_badges to authenticated;

-- Admins vergeben und entziehen Abzeichen (auch an sich selbst).
create function public.give_badge(target uuid, badge text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.my_role() is distinct from 'admin' then
    raise exception 'Nur Admins dürfen Badges vergeben.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = target) then
    raise exception 'Person nicht gefunden.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.badges where key = badge) then
    raise exception 'Badge nicht gefunden.' using errcode = 'P0002';
  end if;
  insert into public.profile_badges (profile_id, badge_key, granted_by)
  values (target, badge, (select auth.uid()))
  on conflict do nothing;
end $$;

create function public.take_badge(target uuid, badge text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.my_role() is distinct from 'admin' then
    raise exception 'Nur Admins dürfen Badges entziehen.' using errcode = '42501';
  end if;
  delete from public.profile_badges where profile_id = target and badge_key = badge;
end $$;

revoke all on function public.give_badge(uuid, text), public.take_badge(uuid, text) from public, anon;
grant execute on function public.give_badge(uuid, text), public.take_badge(uuid, text) to authenticated;

-- Startliste (Vorschlag; Namen und Symbole lassen sich später per SQL ändern).
insert into public.badges (key, name, description, icon, color, position) values
  ('klassensprecher', 'Klassensprecher', 'Spricht für die Klasse.', 'megafon', 'primaer', 1),
  ('helfer', 'Helfer', 'Hilft anderen gern.', 'herz', 'rot', 2),
  ('event_held', 'Event-Held', 'Packt bei Terminen mit an.', 'funke', 'gelb', 3),
  ('neu_dabei', 'Neu dabei', 'Frisch in der Klasse.', 'stern', 'gruen', 4);

-- Echtzeit: Badge-Änderungen sofort sichtbar (enthält nur Kennungen).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.profile_badges;
  end if;
end $$;
