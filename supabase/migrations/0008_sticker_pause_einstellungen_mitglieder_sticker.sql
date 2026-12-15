-- 0008: Sticker-Pause, App-Einstellungen, Sticker von allen Mitgliedern (z. B. aus WhatsApp übernommen).
-- SPDX-License-Identifier: AGPL-3.0-or-later
--
-- 1) app_settings: wenige, feste Schalter, die Admins ändern (Sticker-Pause, Sticker-Upload für Mitglieder).
--    Lesen dürfen alle Mitglieder, ändern nur Admins und nur über set_app_setting() (prüft Schlüssel und Werte).
-- 2) Sticker-Pause: höchstens ein Sticker pro Person innerhalb von `sticker_pause_s` Sekunden (Standard 60; 0 = aus).
--    Zählt auch gelöschte Sticker-Nachrichten mit, sonst ließe sich die Pause durch Löschen umgehen.
-- 3) Sticker gehören der Person, die sie hinzufügt (z. B. aus WhatsApp). Es gibt KEINE gemeinsame Sammlung:
--    Jede Person sieht in ihrer Auswahl nur die eigenen. Schickt jemand einen Sticker in einen Kanal, sehen alle,
--    die den Kanal lesen dürfen, das Bild (die Zeile ist dann für sie lesbar) und können ihn als eigene Kopie
--    übernehmen. Hinzufügen: in den eigenen Ordner <ich>/<uuid>.<endung> im Bucket "stickers", solange
--    `sticker_upload_members` an ist (Admins immer). Höchstens 40 pro Mitglied (Admins ohne Grenze).
--    Löschen: eigene Sticker; die Moderation, was in lesbaren Nachrichten steckt.

-- ---------------------------------------------------------------------------
-- 1) Einstellungen
-- ---------------------------------------------------------------------------
create table public.app_settings (
  key        text primary key check (key in ('sticker_pause_s', 'sticker_upload_members')),
  value      jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
comment on table public.app_settings is 'Schalter für die ganze Klasse. Ändern nur über set_app_setting() (Admins).';
alter table public.app_settings enable row level security;
create policy app_settings_select on public.app_settings for select to authenticated
  using (private.is_member());
grant select on public.app_settings to authenticated;
grant all on public.app_settings to service_role;

insert into public.app_settings (key, value) values
  ('sticker_pause_s', '60'),
  ('sticker_upload_members', 'true');

create function public.set_app_setting(k text, v jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.my_role() is distinct from 'admin' then
    raise exception 'Nur Admins dürfen das ändern.' using errcode = '42501';
  end if;
  if k = 'sticker_pause_s' then
    if jsonb_typeof(v) <> 'number' then
      raise exception 'Die Pause muss eine ganze Zahl von 0 bis 3600 Sekunden sein.' using errcode = '22023';
    end if;
    if (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric) or (v #>> '{}')::numeric not between 0 and 3600 then
      raise exception 'Die Pause muss eine ganze Zahl von 0 bis 3600 Sekunden sein.' using errcode = '22023';
    end if;
  elsif k = 'sticker_upload_members' then
    if jsonb_typeof(v) <> 'boolean' then
      raise exception 'Ungültiger Wert.' using errcode = '22023';
    end if;
  else
    raise exception 'Unbekannte Einstellung.' using errcode = '22023';
  end if;
  insert into public.app_settings (key, value, updated_by) values (k, v, (select auth.uid()))
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke all on function public.set_app_setting(text, jsonb) from public, anon;
grant execute on function public.set_app_setting(text, jsonb) to authenticated, service_role;

-- Lesehelfer für Regeln und Trigger (laufen mit Rechten des Besitzers)
create function private.setting_int(k text, fallback integer) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::integer from public.app_settings where key = k and jsonb_typeof(value) = 'number'), fallback)
$$;
create function private.setting_bool(k text, fallback boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value #>> '{}')::boolean from public.app_settings where key = k and jsonb_typeof(value) = 'boolean'), fallback)
$$;
revoke all on function private.setting_int(text, integer), private.setting_bool(text, boolean) from public, anon;
grant execute on function private.setting_int(text, integer), private.setting_bool(text, boolean) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2) Sticker-Pause (im Einfüge-Trigger der Nachrichten)
-- ---------------------------------------------------------------------------
create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  reply_channel uuid;
  pause integer;
  rest integer;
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
    -- Sticker-Pause
    if new.kind = 'sticker' then
      pause := private.setting_int('sticker_pause_s', 0);
      if pause > 0 then
        select ceil(extract(epoch from (max(created_at) + make_interval(secs => pause) - now())))::integer into rest
        from public.messages
        where author_id = new.author_id and kind = 'sticker' and created_at > now() - make_interval(secs => pause);
        if coalesce(rest, 0) > 0 then
          raise exception 'Sticker-Pause: bitte noch % Sekunden warten.', rest using errcode = 'P0001';
        end if;
      end if;
    end if;
    -- Anhänge nur aus dem eigenen Ordner und dem richtigen Kanal
    if new.attachment_path is not null
       and new.attachment_path not like new.author_id::text || '/' || new.channel_id::text || '/%' then
      raise exception 'Ungültiger Dateipfad.' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 3) Sticker von allen
-- ---------------------------------------------------------------------------
-- Sehen: eigene Sticker + Sticker, die in einer Nachricht stecken, die ich lesen darf.
drop policy stickers_select on public.stickers;
create policy stickers_select on public.stickers for select to authenticated
  using (
    uploaded_by = (select auth.uid())
    or exists (select 1 from public.messages m
               where m.sticker_id = stickers.id and private.can_read_channel(m.channel_id)));
create index messages_sticker_idx on public.messages (sticker_id) where sticker_id is not null;

drop policy stickers_admin_insert on public.stickers;
create policy stickers_insert on public.stickers for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and path like (select auth.uid())::text || '/%'
    and (private.my_role() = 'admin' or (private.is_member() and private.setting_bool('sticker_upload_members', true))));

drop policy stickers_admin_delete on public.stickers;
create policy stickers_delete on public.stickers for delete to authenticated
  using (private.is_staff() or uploaded_by = (select auth.uid()));

create function public.stickers_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is not null and private.my_role() is distinct from 'admin'
     and (select count(*) from public.stickers where uploaded_by = new.uploaded_by) >= 40 then
    raise exception 'Du hast schon 40 Sticker. Lösche erst einen.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger stickers_before_insert before insert on public.stickers
  for each row execute function public.stickers_before_insert();

-- Auflisten nur im eigenen Ordner, sonst könnte jedes Mitglied die Dateien aller anderen finden.
-- (Das Bild selbst lädt jeder über die öffentliche Adresse, die nur kennt, wer die Nachricht sieht.)
drop policy stickers_files_select on storage.objects;
create policy stickers_files_select on storage.objects for select to authenticated
  using (bucket_id = 'stickers' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy stickers_files_insert on storage.objects;
create policy stickers_files_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'stickers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (private.my_role() = 'admin' or (private.is_member() and private.setting_bool('sticker_upload_members', true))));
drop policy stickers_files_delete on storage.objects;
create policy stickers_files_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'stickers'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or private.is_staff()));

-- ---------------------------------------------------------------------------
-- 4) Echtzeit: Einstellungen live (Sticker-Pause, Upload-Schalter)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.app_settings;
  end if;
end $$;
