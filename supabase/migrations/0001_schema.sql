-- KlassenTalk+ – Datenbankschema
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- Grundsätze
--   * Sicherheit liegt in der Datenbank (Row Level Security), nicht im Frontend.
--   * Alle Tabellen haben RLS an. Ohne passende Policy kommt niemand ran.
--   * Der Browser bekommt nur die Rechte, die er wirklich braucht (Spalten-Rechte,
--     "grant"), alles andere läuft über kleine, geprüfte Funktionen (RPC).
--   * Konten entstehen NUR über die Edge Function "login" (Service-Rolle).
--     Offene Registrierung ist in Supabase auszuschalten (siehe README).
--   * Datensparsam: Name + Kennung aus dem Schulplaner, kein Mail, kein Foto,
--     kein "zuletzt online", keine IP-Adressen.

-- ============================================================================
-- 1) Typen
-- ============================================================================

-- Reihenfolge zählt: member < moderator < admin (Vergleiche wie  role >= 'moderator').
create type public.app_role as enum ('member', 'moderator', 'admin');

create type public.message_kind as enum
  ('text', 'voice', 'image', 'file', 'sticker', 'poll', 'bot');

-- "online"/"offline" werden normalerweise automatisch erkannt (Realtime Presence).
-- Gespeichert wird nur, was die Person selbst gewählt hat.
create type public.user_status as enum
  ('online', 'offline', 'in_class', 'studying', 'gaming', 'dnd');

-- ============================================================================
-- 2) Tabellen
-- ============================================================================

-- Eine Zeile pro Person. id = Supabase-Auth-Konto (wird beim Login angelegt).
create table public.profiles (
  id                  uuid primary key references auth.users (id) on delete cascade,
  sp_id               text not null unique check (char_length(sp_id) between 1 and 100), -- Kennung aus dem Schulplaner ("sub")
  display_name        text not null check (char_length(btrim(display_name)) between 1 and 40),
  role                public.app_role not null default 'member',
  status_manual       public.user_status,            -- null = automatisch (online/offline)
  share_read_receipts boolean not null default true, -- false = andere sehen nicht, was ich gelesen habe (nur normale Chats)
  muted_until         timestamptz,                   -- stummgeschaltet bis …
  muted_by            uuid references public.profiles (id) on delete set null,
  created_at          timestamptz not null default now()
);
comment on table public.profiles is 'Personen. Rolle und Stummschaltung nur über set_role()/set_mute().';

create table public.channels (
  id              uuid primary key default gen_random_uuid(),
  name            text not null unique check (name ~ '^[a-z0-9äöüß_-]{1,30}$'),
  topic           text check (char_length(topic) <= 200),
  is_announcement boolean not null default false,    -- true = Lesebestätigung pro Nachricht
  min_read_role   public.app_role not null default 'member',
  min_write_role  public.app_role not null default 'member',
  position        integer not null default 0,
  created_by      uuid references public.profiles (id) on delete set null,
  created_at      timestamptz not null default now(),
  check (min_write_role >= min_read_role)
);
comment on column public.channels.min_read_role  is 'Wer den Kanal sehen darf (diese Rolle oder höher).';
comment on column public.channels.min_write_role is 'Wer schreiben darf (diese Rolle oder höher).';

create table public.stickers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 30),
  path        text not null unique,                  -- Datei im öffentlichen Bucket "stickers"
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  channel_id      uuid not null references public.channels (id) on delete cascade,
  author_id       uuid default auth.uid() references public.profiles (id) on delete cascade, -- null bei Bots
  bot_slug        text,                              -- gesetzt bei Bot-Nachrichten
  kind            public.message_kind not null default 'text',
  body            text check (char_length(body) <= 4000),
  reply_to        uuid references public.messages (id) on delete set null,
  attachment_path text,                              -- Bucket "chat-files": <autor>/<kanal>/<uuid>.<endung>
  attachment_name text check (char_length(attachment_name) <= 200),
  attachment_mime text check (char_length(attachment_mime) <= 100),
  attachment_size integer check (attachment_size >= 0),
  duration_ms     integer check (duration_ms between 1 and 600000),   -- Sprachnachricht
  waveform        smallint[] check (cardinality(waveform) <= 120),     -- Pegel 0–100 für die Wellenform
  sticker_id      uuid references public.stickers (id) on delete set null,
  payload         jsonb,                             -- Umfrage: {"question": "...", "options": ["...", "..."], "anonymous": false}
  tally           jsonb not null default '{}',       -- Umfrage-Zwischenstand {"0": 3, "1": 5}, pflegt ein Trigger (live per Realtime)
  created_at      timestamptz not null default now(),
  edited_at       timestamptz,
  deleted_at      timestamptz,                       -- gelöscht = Inhalt leer, Zeile bleibt (Antworten zeigen "gelöscht")
  deleted_by      uuid references public.profiles (id) on delete set null,
  -- entweder Person oder Bot, nie beides
  check ((author_id is not null) <> (bot_slug is not null)),
  -- Pflichtfelder je Art (bei gelöschten Nachrichten egal)
  check (deleted_at is not null or case kind
    when 'text'  then body is not null and btrim(body) <> ''
    when 'voice' then attachment_path is not null and duration_ms is not null
    when 'image' then attachment_path is not null
    when 'file'  then attachment_path is not null
    when 'poll'  then payload is not null
    else true end)
);
create index messages_channel_time_idx on public.messages (channel_id, created_at desc);
create index messages_author_time_idx  on public.messages (author_id, created_at desc);
create index messages_reply_idx        on public.messages (reply_to);

create table public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  emoji      text not null check (char_length(emoji) between 1 and 32),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

-- "Gelesen" in normalen Chats: ein Zeiger pro Person und Kanal (günstig, kein Zeilen-Berg).
create table public.channel_reads (
  channel_id   uuid not null references public.channels (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

-- Lesebestätigung bei Ankündigungen: genau eine Zeile pro Person und Nachricht.
create table public.message_reads (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  read_at    timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table public.poll_votes (
  message_id   uuid not null references public.messages (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  option_index smallint not null check (option_index >= 0),
  voted_at     timestamptz not null default now(),
  primary key (message_id, user_id)          -- eine Stimme pro Person, änderbar
);

-- Bots: jeder Slash-Befehl ist eine Zeile. function_name = null → eingebaut im
-- Verteiler ("bot"-Edge-Function), sonst Name einer eigenen Edge Function.
create table public.bots (
  slug          text primary key check (slug ~ '^[a-z0-9_-]{2,30}$'),
  display_name  text not null check (char_length(display_name) between 1 and 40),
  command       text not null unique check (command ~ '^[a-zäöüß0-9_-]{1,30}$'),
  aliases       text[] not null default '{}',
  description   text not null check (char_length(description) <= 200),
  usage         text check (char_length(usage) <= 100),
  function_name text check (function_name ~ '^[a-z0-9_-]{1,60}$'),
  min_role      public.app_role not null default 'member',
  enabled       boolean not null default true
);

create table public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  endpoint   text not null unique check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth_key   text not null check (char_length(auth_key) <= 100),
  created_at timestamptz not null default now()
);

-- Mitteilungen pro Kanal. Keine Zeile = Standard (an).
create table public.channel_prefs (
  user_id      uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  channel_id   uuid not null references public.channels (id) on delete cascade,
  push_enabled boolean not null default true,
  primary key (user_id, channel_id)
);

-- Einmal-Ausweise des Schulplaners (Wiedervorlage verhindern). Nur Service-Rolle.
create table public.used_login_tokens (
  nonce   text primary key,
  sp_id   text not null,
  used_at timestamptz not null default now()
);

alter table public.profiles           enable row level security;
alter table public.channels           enable row level security;
alter table public.stickers           enable row level security;
alter table public.messages           enable row level security;
alter table public.message_reactions  enable row level security;
alter table public.channel_reads      enable row level security;
alter table public.message_reads      enable row level security;
alter table public.poll_votes         enable row level security;
alter table public.bots               enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.channel_prefs      enable row level security;
alter table public.used_login_tokens  enable row level security; -- bewusst ohne Policy

-- ============================================================================
-- 3) Hilfsfunktionen für die Regeln (security definer, damit keine RLS-Schleifen)
-- ============================================================================

create function public.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()))
$$;

create function public.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.my_role() >= 'moderator', false)
$$;

create function public.can_read_channel(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.channels c
    join public.profiles p on p.id = (select auth.uid())
    where c.id = cid and p.role >= c.min_read_role)
$$;

create function public.can_write_channel(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.channels c
    join public.profiles p on p.id = (select auth.uid())
    where c.id = cid
      and p.role >= c.min_write_role
      and (p.muted_until is null or p.muted_until <= now()))
$$;

create function public.message_channel(mid uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select channel_id from public.messages where id = mid
$$;

create function public.shares_receipts(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select share_read_receipts from public.profiles where id = uid), false)
$$;

create function public.poll_is_anonymous(mid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((payload ->> 'anonymous')::boolean, false) from public.messages where id = mid
$$;

-- Für die Storage-Regeln: Kanal aus dem Dateipfad lesen, ohne bei Müll abzustürzen.
create function public.storage_channel(part text) returns uuid
language sql immutable set search_path = '' as $$
  select case when part ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then part::uuid end
$$;

-- ============================================================================
-- 4) Trigger
-- ============================================================================

create function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  reply_channel uuid;
begin
  -- Antwort nur auf Nachrichten im selben Kanal
  if new.reply_to is not null then
    select channel_id into reply_channel from public.messages where id = new.reply_to;
    if reply_channel is distinct from new.channel_id then
      raise exception 'Antwort muss im selben Kanal stehen.' using errcode = '23514';
    end if;
  end if;

  -- Das Bremsen und die Dateipfad-Prüfung gelten für Personen (Bots laufen mit Service-Rolle).
  if new.author_id is not null and (select auth.uid()) is not null then
    -- höchstens 15 Nachrichten in 10 Sekunden
    if (select count(*) from public.messages
        where author_id = new.author_id and created_at > now() - interval '10 seconds') >= 15 then
      raise exception 'Zu schnell – bitte kurz warten.' using errcode = 'P0001';
    end if;
    -- Anhänge nur aus dem eigenen Ordner und dem richtigen Kanal
    if new.attachment_path is not null
       and new.attachment_path not like new.author_id::text || '/' || new.channel_id::text || '/%' then
      raise exception 'Ungültiger Dateipfad.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger messages_before_insert before insert on public.messages
  for each row execute function public.messages_before_insert();

create function public.messages_before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.deleted_at is not null and new.deleted_at is not null and new.body is distinct from old.body then
    raise exception 'Gelöschte Nachrichten lassen sich nicht bearbeiten.' using errcode = '23514';
  end if;
  if new.deleted_at is null and new.body is distinct from old.body then
    new.edited_at := now();
  end if;
  return new;
end $$;
create trigger messages_before_update before update on public.messages
  for each row execute function public.messages_before_update();

-- Zwischenstand der Umfrage nachführen (läuft mit Rechten des Besitzers, Browser darf messages.tally nicht schreiben).
create function public.poll_votes_tally() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mid uuid := coalesce(new.message_id, old.message_id);
begin
  update public.messages m set tally = coalesce(
    (select jsonb_object_agg(option_index::text, n)
       from (select option_index, count(*) as n from public.poll_votes where message_id = mid group by option_index) t),
    '{}'::jsonb)
  where m.id = mid;
  return null;
end $$;
create trigger poll_votes_tally after insert or update or delete on public.poll_votes
  for each row execute function public.poll_votes_tally();

-- ============================================================================
-- 5) RLS-Regeln (Policies)
-- ============================================================================

-- profiles: alle Mitglieder sehen alle; ändern darf man nur Status und Lesebestätigung (Spalten-Rechte unten).
create policy profiles_select on public.profiles for select to authenticated
  using (public.is_member());
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- channels: sehen nach Rolle, verwalten nur Admins.
create policy channels_select on public.channels for select to authenticated
  using (public.can_read_channel(id));
create policy channels_admin_insert on public.channels for insert to authenticated
  with check (public.my_role() = 'admin');
create policy channels_admin_update on public.channels for update to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
create policy channels_admin_delete on public.channels for delete to authenticated
  using (public.my_role() = 'admin');

-- stickers: alle sehen, Admins verwalten.
create policy stickers_select on public.stickers for select to authenticated
  using (public.is_member());
create policy stickers_admin_insert on public.stickers for insert to authenticated
  with check (public.my_role() = 'admin');
create policy stickers_admin_update on public.stickers for update to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
create policy stickers_admin_delete on public.stickers for delete to authenticated
  using (public.my_role() = 'admin');

-- messages: lesen wer den Kanal sehen darf; schreiben wer schreiben darf und nicht stumm ist.
-- Löschen läuft über delete_message(); direktes DELETE gibt es nicht.
create policy messages_select on public.messages for select to authenticated
  using (public.can_read_channel(channel_id));
create policy messages_insert on public.messages for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and bot_slug is null
    and kind in ('text', 'voice', 'image', 'file', 'sticker')
    and public.can_write_channel(channel_id));
create policy messages_update_own on public.messages for update to authenticated
  using (author_id = (select auth.uid()) and deleted_at is null and kind in ('text', 'image', 'file', 'voice'))
  with check (author_id = (select auth.uid()) and deleted_at is null and public.can_write_channel(channel_id));

-- message_reactions: sehen wer die Nachricht sehen darf; eigene setzen/entfernen.
create policy reactions_select on public.message_reactions for select to authenticated
  using (public.can_read_channel(public.message_channel(message_id)));
create policy reactions_insert on public.message_reactions for insert to authenticated
  with check (user_id = (select auth.uid())
              and public.can_read_channel(public.message_channel(message_id)));
create policy reactions_delete_own on public.message_reactions for delete to authenticated
  using (user_id = (select auth.uid()));

-- channel_reads: eigene sehen; fremde nur, wenn die Person Lesebestätigungen teilt.
-- Schreiben nur über mark_read().
create policy channel_reads_select on public.channel_reads for select to authenticated
  using (user_id = (select auth.uid())
         or (public.can_read_channel(channel_id) and public.shares_receipts(user_id)));

-- message_reads (Ankündigungen): eigene, oder als Autor/Moderation. Schreiben nur über mark_read().
create policy message_reads_select on public.message_reads for select to authenticated
  using (user_id = (select auth.uid())
         or public.is_staff()
         or exists (select 1 from public.messages m
                    where m.id = message_id and m.author_id = (select auth.uid())));

-- poll_votes: offene Umfragen zeigen, wer wie gestimmt hat (wie bei WhatsApp); bei anonymen
-- Umfragen sieht man nur die eigene Stimme. Die Summen stehen in messages.tally (für alle).
-- Abstimmen nur über vote().
create policy poll_votes_select on public.poll_votes for select to authenticated
  using (user_id = (select auth.uid())
         or (public.can_read_channel(public.message_channel(message_id))
             and not public.poll_is_anonymous(message_id)));

-- bots: alle sehen die Befehle (für /hilfe und Vorschläge), Admins verwalten.
create policy bots_select on public.bots for select to authenticated
  using (public.is_member());
create policy bots_admin_insert on public.bots for insert to authenticated
  with check (public.my_role() = 'admin');
create policy bots_admin_update on public.bots for update to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');
create policy bots_admin_delete on public.bots for delete to authenticated
  using (public.my_role() = 'admin');

-- push_subscriptions und channel_prefs: nur die eigenen.
create policy push_select_own on public.push_subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
create policy push_insert_own on public.push_subscriptions for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member());
create policy push_delete_own on public.push_subscriptions for delete to authenticated
  using (user_id = (select auth.uid()));

create policy prefs_select_own on public.channel_prefs for select to authenticated
  using (user_id = (select auth.uid()));
create policy prefs_insert_own on public.channel_prefs for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_read_channel(channel_id));
create policy prefs_update_own on public.channel_prefs for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy prefs_delete_own on public.channel_prefs for delete to authenticated
  using (user_id = (select auth.uid()));

-- ============================================================================
-- 6) Funktionen für Aktionen (RPC) – jede prüft selbst, wer sie aufruft
-- ============================================================================

-- Admins verwalten Rollen. Die eigene Rolle lässt sich nicht ändern (so bleibt immer ein Admin).
create function public.set_role(target uuid, new_role public.app_role) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.my_role() is distinct from 'admin' then
    raise exception 'Nur Admins dürfen Rollen ändern.' using errcode = '42501';
  end if;
  if target = (select auth.uid()) then
    raise exception 'Die eigene Rolle lässt sich nicht ändern.' using errcode = '42501';
  end if;
  update public.profiles set role = new_role where id = target;
  if not found then raise exception 'Person nicht gefunden.' using errcode = 'P0002'; end if;
end $$;

-- Moderation schaltet stumm (bis zu 30 Tage) – nur Personen mit niedrigerer Rolle. until = null hebt auf.
create function public.set_mute(target uuid, until timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.app_role := public.my_role();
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

-- Nachricht löschen: eigene immer; fremde nur Moderation (nicht gleich- oder höherrangige, Admins alle).
-- Gibt den Dateipfad zurück, damit der Browser die Datei im Storage entfernen kann.
create function public.delete_message(mid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  me public.app_role := public.my_role();
  m public.messages;
  author_role public.app_role;
begin
  if me is null then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  select * into m from public.messages where id = mid;
  if m.id is null or m.deleted_at is not null then return null; end if;
  if not public.can_read_channel(m.channel_id) then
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

-- Als gelesen markieren (bis zu dem Zeitpunkt, den man wirklich gesehen hat).
-- In Ankündigungs-Kanälen zusätzlich pro Nachricht – das ist die Lesebestätigung.
create function public.mark_read(cid uuid, up_to timestamptz default now()) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := (select auth.uid());
  t timestamptz := least(coalesce(up_to, now()), now());
begin
  if not public.can_read_channel(cid) then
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

-- Wer hat die Ankündigung gelesen? Namen nur für Autor und Moderation.
create function public.announcement_readers(mid uuid)
returns table (user_id uuid, display_name text, read_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_staff() or exists (
      select 1 from public.messages m where m.id = mid and m.author_id = (select auth.uid()))) then
    raise exception 'Nur Autor und Moderation sehen die Namen.' using errcode = '42501';
  end if;
  return query
    select r.user_id, p.display_name, r.read_at
      from public.message_reads r join public.profiles p on p.id = r.user_id
     where r.message_id = mid order by r.read_at;
end $$;

-- Zahlen für alle: "12 von 25 gelesen".
create function public.announcement_stats(mid uuid)
returns table (read_count integer, total integer)
language plpgsql stable security definer set search_path = '' as $$
declare m public.messages; c public.channels;
begin
  select * into m from public.messages where id = mid;
  if m.id is null or not public.can_read_channel(m.channel_id) then
    raise exception 'Kein Zugriff.' using errcode = '42501';
  end if;
  select * into c from public.channels where id = m.channel_id;
  return query select
    (select count(*)::int from public.message_reads r where r.message_id = mid),
    (select count(*)::int from public.profiles p
      where p.role >= c.min_read_role and p.id is distinct from m.author_id);
end $$;

-- Ungelesene Nachrichten pro Kanal (nur fremde, nur seit Beitritt bzw. letztem Lesen).
create function public.unread_counts() returns table (channel_id uuid, unread bigint)
language sql stable security definer set search_path = '' as $$
  select c.id, count(m.id)
    from public.channels c
    join public.profiles p on p.id = (select auth.uid()) and p.role >= c.min_read_role
    left join public.channel_reads r on r.channel_id = c.id and r.user_id = p.id
    left join public.messages m on m.channel_id = c.id and m.deleted_at is null
         and m.author_id is distinct from p.id
         and m.created_at > coalesce(r.last_read_at, p.created_at)
   group by c.id
$$;

-- Abstimmen (option = null nimmt die Stimme zurück).
create function public.vote(mid uuid, opt smallint) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.messages;
begin
  select * into m from public.messages where id = mid and kind = 'poll' and deleted_at is null;
  if m.id is null or not public.can_read_channel(m.channel_id) then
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

-- Datenschutz (Auskunft): alles, was über mich gespeichert ist, als JSON.
create function public.export_my_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'exportiert_am', now(),
    'profil', (select to_jsonb(p) - 'muted_by' from public.profiles p where p.id = (select auth.uid())),
    'nachrichten', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at)
                    from public.messages m where m.author_id = (select auth.uid())), '[]'),
    'reaktionen', coalesce((select jsonb_agg(to_jsonb(r))
                    from public.message_reactions r where r.user_id = (select auth.uid())), '[]'),
    'gelesen_bis', coalesce((select jsonb_agg(to_jsonb(r))
                    from public.channel_reads r where r.user_id = (select auth.uid())), '[]'),
    'ankuendigungen_gelesen', coalesce((select jsonb_agg(to_jsonb(r))
                    from public.message_reads r where r.user_id = (select auth.uid())), '[]'),
    'umfrage_stimmen', coalesce((select jsonb_agg(to_jsonb(v))
                    from public.poll_votes v where v.user_id = (select auth.uid())), '[]'),
    'kanal_einstellungen', coalesce((select jsonb_agg(to_jsonb(c))
                    from public.channel_prefs c where c.user_id = (select auth.uid())), '[]'),
    'push_geraete', (select count(*) from public.push_subscriptions s where s.user_id = (select auth.uid()))
  )
$$;

-- ============================================================================
-- 7) Rechte (grant): Browser bekommt nur das Nötigste. service_role darf alles (Edge Functions).
-- ============================================================================

alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant usage on schema public to authenticated;

grant select on public.profiles, public.channels, public.stickers, public.messages,
                public.message_reactions, public.channel_reads, public.message_reads,
                public.poll_votes, public.bots, public.push_subscriptions,
                public.channel_prefs to authenticated;

-- Eigene Einstellungen: nur diese beiden Spalten (Rolle/Stumm gehen nur über set_role/set_mute).
grant update (status_manual, share_read_receipts) on public.profiles to authenticated;

-- Nachrichten: author_id/Zeitstempel setzt die Datenbank selbst.
grant insert (channel_id, kind, body, reply_to, attachment_path, attachment_name, attachment_mime,
              attachment_size, duration_ms, waveform, sticker_id) on public.messages to authenticated;
grant update (body) on public.messages to authenticated;

grant insert (message_id, emoji), delete on public.message_reactions to authenticated;
grant insert (endpoint, p256dh, auth_key), delete on public.push_subscriptions to authenticated;
grant insert (channel_id, push_enabled), update (push_enabled), delete on public.channel_prefs to authenticated;

-- Verwaltung (die Policies lassen nur Admins durch).
grant insert, update, delete on public.channels, public.stickers, public.bots to authenticated;

grant execute on function
  public.my_role(), public.is_member(), public.is_staff(),
  public.can_read_channel(uuid), public.can_write_channel(uuid),
  public.message_channel(uuid), public.shares_receipts(uuid), public.storage_channel(text),
  public.poll_is_anonymous(uuid),
  public.set_role(uuid, public.app_role), public.set_mute(uuid, timestamptz),
  public.delete_message(uuid), public.mark_read(uuid, timestamptz),
  public.announcement_readers(uuid), public.announcement_stats(uuid),
  public.unread_counts(), public.vote(uuid, smallint), public.export_my_data()
  to authenticated;

-- ============================================================================
-- 8) Storage (Dateien)
-- ============================================================================

-- Privat: Sprachnachrichten, Bilder, Dateien. Pfad: <autor-id>/<kanal-id>/<uuid>.<endung>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('chat-files', 'chat-files', false, 10485760, array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac',
    'application/pdf', 'text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation']),
  ('stickers', 'stickers', true, 524288, array['image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy chat_files_select on storage.objects for select to authenticated
  using (bucket_id = 'chat-files'
         and public.can_read_channel(public.storage_channel((storage.foldername(name))[2])));
create policy chat_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and public.can_write_channel(public.storage_channel((storage.foldername(name))[2])));
create policy chat_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_staff()));

-- Sticker: lesen kann jeder per Adresse (öffentlicher Bucket), hochladen/löschen nur Admins.
create policy stickers_files_select on storage.objects for select to authenticated
  using (bucket_id = 'stickers' and public.is_member());
create policy stickers_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'stickers' and public.my_role() = 'admin');
create policy stickers_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'stickers' and public.my_role() = 'admin');

-- ============================================================================
-- 9) Echtzeit
-- ============================================================================
-- Realtime prüft die RLS-Regeln pro Empfänger. Ausnahme: DELETE-Ereignisse
-- enthalten nur den Primärschlüssel und werden nicht gefiltert (bei Reaktionen:
-- Nachricht, Person, Emoji – nichts Inhaltliches).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.messages, public.message_reactions, public.profiles, public.channels,
      public.channel_reads, public.message_reads, public.poll_votes, public.stickers;
  end if;
end $$;

-- ============================================================================
-- 10) Startdaten
-- ============================================================================

insert into public.channels (name, topic, is_announcement, min_write_role, position) values
  ('ankündigungen', 'Wichtiges von den Admins', true,  'admin',  0),
  ('allgemein',     'Alles rund um die Klasse', false, 'member', 1),
  ('hausaufgaben',  'Fragen und Hilfe zu Hausaufgaben', false, 'member', 2),
  ('offtopic',      'Alles andere', false, 'member', 3);

insert into public.bots (slug, display_name, command, aliases, description, usage) values
  ('wuerfel', 'Würfel',  'würfel',  '{wuerfel}', 'Würfelt eine Zahl (Standard: 1–6).', '/würfel [Seiten]'),
  ('umfrage', 'Umfrage', 'umfrage', '{}',        'Startet eine Umfrage mit bis zu 6 Antworten. Mit "anonym" zeigt sie nicht, wer wie gestimmt hat.', '/umfrage [anonym] Frage? | Antwort 1 | Antwort 2'),
  ('hilfe',   'Hilfe',   'hilfe',   '{}',        'Zeigt alle Befehle.', '/hilfe');
