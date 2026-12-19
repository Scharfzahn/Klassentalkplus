-- 0037: Push-Benachrichtigungen (9d). Geräte-Abos, Einstellungen, VAPID-Konfiguration und ein Trigger, der die Edge Function `push`
-- bei jeder neuen Nachricht anstößt. Nichts Destruktives; die alten, nie benutzten Tabellen push_subscriptions/channel_prefs bleiben unberührt.
-- Die Edge Function entscheidet anhand von _shared/push-ziele.ts, wer eine Mitteilung bekommt.
-- SPDX-License-Identifier: AGPL-3.0-or-later

-- ---------------------------------------------------------------------------
-- 1) Geräte-Abos (je Browser/Gerät eine Zeile). Anlegen nur über push_abonnieren(), Lesen und Löschen nur die eigenen.
-- ---------------------------------------------------------------------------
create table public.push_abos (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  p256dh     text not null check (char_length(p256dh) between 1 and 200),
  auth       text not null check (char_length(auth) between 1 and 100),
  geraet     text check (geraet is null or char_length(geraet) <= 60), -- grobe Bezeichnung für die Liste („iPhone · Safari“), keine Kennung
  created_at timestamptz not null default now()
);
create index push_abos_user on public.push_abos (user_id);
alter table public.push_abos enable row level security;
create policy push_abos_select_own on public.push_abos for select to authenticated using (user_id = (select auth.uid()));
create policy push_abos_delete_own on public.push_abos for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.push_abos from public, anon, authenticated;
grant select, delete on public.push_abos to authenticated;

-- Gerät anmelden. Hat dasselbe Gerät (Endpunkt) schon einer anderen Person gehört (Kontowechsel), gehört es jetzt mir.
-- Höchstens 10 Geräte je Person, die ältesten fallen weg.
create function public.push_abonnieren(p_endpoint text, p_p256dh text, p_auth text, p_geraet text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare ich uuid := (select auth.uid());
begin
  if ich is null or not private.is_member() then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  insert into public.push_abos (user_id, endpoint, p256dh, auth, geraet, created_at)
  values (ich, p_endpoint, p_p256dh, p_auth, nullif(left(btrim(coalesce(p_geraet, '')), 60), ''), clock_timestamp())
  on conflict (endpoint) do update
    set user_id = ich, p256dh = excluded.p256dh, auth = excluded.auth, geraet = excluded.geraet, created_at = clock_timestamp();
  delete from public.push_abos
   where user_id = ich and id in (select id from public.push_abos where user_id = ich order by created_at desc offset 10);
end $$;
revoke all on function public.push_abonnieren(text, text, text, text) from public, anon;
grant execute on function public.push_abonnieren(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Einstellungen: Erwähnungen und Ankündigungen (Standard an), „alle Nachrichten“ je Kanal (Standard aus).
--    Shop-News steuert weiter profiles.shop_ping (0035).
-- ---------------------------------------------------------------------------
alter table public.profiles add column push_erwaehnungen boolean not null default true;
alter table public.profiles add column push_ankuendigungen boolean not null default true;
comment on column public.profiles.push_erwaehnungen is 'true = Push bei @Name und Gruppen-Erwähnungen (nur mit angemeldetem Gerät, siehe push_abos).';
comment on column public.profiles.push_ankuendigungen is 'true = Push bei neuen Ankündigungen (Kanäle mit is_announcement).';
grant update (push_erwaehnungen, push_ankuendigungen) on public.profiles to authenticated;

create table public.push_kanaele (
  user_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, channel_id)
);
comment on table public.push_kanaele is 'Kanäle, für die ich Push bei jeder neuen Nachricht will. Keine Zeile = nur Erwähnungen/Ankündigungen.';
alter table public.push_kanaele enable row level security;
create policy push_kanaele_select_own on public.push_kanaele for select to authenticated using (user_id = (select auth.uid()));
create policy push_kanaele_insert_own on public.push_kanaele for insert to authenticated
  with check (user_id = (select auth.uid()) and private.can_read_channel(channel_id));
create policy push_kanaele_delete_own on public.push_kanaele for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.push_kanaele from public, anon, authenticated;
grant select, delete on public.push_kanaele to authenticated;
grant insert (channel_id) on public.push_kanaele to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Konfiguration (Einzelzeile, nur service_role und der Trigger): VAPID-Schlüssel als JWK-Text und das gemeinsame Geheimnis,
--    mit dem sich der Trigger bei der Edge Function ausweist. Das Geheimnis erzeugt die Datenbank selbst; die VAPID-Schlüssel
--    erzeugt die Edge Function beim ersten Aufruf (Aktion „schluessel“). Niemand muss etwas eintragen.
-- ---------------------------------------------------------------------------
create table public.push_konfig (
  id           boolean primary key default true check (id), -- genau eine Zeile
  vapid_public text,
  vapid_private text,
  geheimnis    text not null,
  funktion_url text not null default 'https://cxqdcbdijcksawqydyrh.supabase.co/functions/v1/push',
  created_at   timestamptz not null default now()
);
alter table public.push_konfig enable row level security; -- ohne Policy: für Browser-Rollen gesperrt
revoke all on public.push_konfig from public, anon, authenticated;
grant select, insert, update on public.push_konfig to service_role;
insert into public.push_konfig (geheimnis) values (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));

-- ---------------------------------------------------------------------------
-- 4) Trigger: neue Nachricht → Edge Function `push` per pg_net (asynchron). Darf das Senden einer Nachricht NIE blockieren
--    oder scheitern lassen: jeder Fehler (pg_net fehlt, Netz, Konfiguration) wird abgefangen. Gesendet wird erst, wenn die
--    VAPID-Schlüssel existieren und mindestens ein Gerät angemeldet ist.
-- ---------------------------------------------------------------------------
do $$ begin
  begin
    create extension if not exists pg_net with schema extensions;
  exception when others then
    create extension if not exists pg_net;
  end;
exception when others then
  raise notice 'pg_net konnte nicht installiert werden (%): Push wird erst gesendet, wenn die Erweiterung da ist.', sqlerrm;
end $$;

create function private.push_ausloesen() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k public.push_konfig;
begin
  begin
    select * into k from public.push_konfig where vapid_public is not null;
    if found and exists (select 1 from public.push_abos) then
      perform net.http_post(
        url := k.funktion_url,
        body := jsonb_build_object('aktion', 'nachricht', 'id', new.id),
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-geheimnis', k.geheimnis),
        timeout_milliseconds := 5000);
    end if;
  exception when others then
    raise warning 'push_ausloesen: %', sqlerrm; -- Nachricht wird trotzdem gespeichert
  end;
  return new;
end $$;
revoke all on function private.push_ausloesen() from public, anon, authenticated;

create trigger messages_push_after_insert after insert on public.messages
  for each row when (new.deleted_at is null) execute function private.push_ausloesen();
