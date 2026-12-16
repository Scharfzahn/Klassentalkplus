-- 0020: Sprachkanäle (Schritt 10a). Kanäle bekommen eine Art ('text' oder 'voice'); wer einen Sprachkanal sehen und
-- beitreten darf, regelt die Datenbank – auch für das Echtzeit-Signal (private Realtime-Kanäle `voice:<kanal-id>`).
-- Nichts wird aufgenommen oder gespeichert: Audio läuft direkt zwischen den Geräten (WebRTC), wer im Raum ist, steht
-- nur flüchtig in der Presence. Gespeichert werden nur Sperren der Moderation (kurz, läuft von selbst ab).
-- Nichts Destruktives: neue Spalte mit Standardwert, neue Tabelle, neue Funktionen und Regeln.
-- SPDX-License-Identifier: AGPL-3.0-or-later

-- ---------------------------------------------------------------------------
-- 1) Kanalart
-- ---------------------------------------------------------------------------
alter table public.channels add column kind text not null default 'text' check (kind in ('text', 'voice'));
alter table public.channels add constraint channels_voice_keine_ankuendigung check (kind <> 'voice' or not is_announcement);
comment on column public.channels.kind is 'text = normaler Kanal, voice = Sprachkanal (Live, WebRTC). „Schreiben darf ab“ heißt bei Sprachkanälen „Sprechen/Beitreten ab“.';

-- Die Art lässt sich nach dem Anlegen nicht mehr ändern (sonst blieben Nachrichten in einem Sprachkanal zurück).
create function private.channels_kind_fest() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind is distinct from old.kind then
    raise exception 'Die Art eines Kanals lässt sich nicht ändern.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger channels_kind_fest before update on public.channels
  for each row execute function private.channels_kind_fest();

-- In Sprachkanälen gibt es keinen Text (auch nicht von Bots).
create function private.messages_kein_sprachkanal() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.channels where id = new.channel_id and kind = 'voice') then
    raise exception 'In Sprachkanälen gibt es keine Nachrichten.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger messages_kein_sprachkanal before insert on public.messages
  for each row execute function private.messages_kein_sprachkanal();

-- ---------------------------------------------------------------------------
-- 2) Sperren der Moderation (stumm / raus), kurzlebig
-- ---------------------------------------------------------------------------
create table public.voice_sperren (
  channel_id uuid not null references public.channels (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  art        text not null check (art in ('stumm', 'raus')),
  bis        timestamptz not null,
  von        uuid references public.profiles (id) on delete set null,
  primary key (channel_id, user_id, art)
);
comment on table public.voice_sperren is 'Kurzzeit-Sperren in Sprachkanälen: stumm = darf nicht gehört werden, raus = darf nicht beitreten. Nur über voice_moderieren().';
alter table public.voice_sperren enable row level security;
create policy voice_sperren_select on public.voice_sperren for select to authenticated
  using (private.can_read_channel(channel_id));
grant select on public.voice_sperren to authenticated;

create function public.voice_moderieren(kanal uuid, ziel uuid, sperre text, minuten integer) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me public.app_role := private.my_role();
  ziel_rolle public.app_role;
begin
  if me is null or me < 'moderator' then
    raise exception 'Nur Moderation darf im Sprachkanal stummschalten oder entfernen.' using errcode = '42501';
  end if;
  if sperre not in ('stumm', 'raus') then
    raise exception 'Unbekannte Sperre.' using errcode = '22023';
  end if;
  if minuten is null or minuten < 0 or minuten > 60 then
    raise exception 'Dauer muss zwischen 0 und 60 Minuten liegen (0 = aufheben).' using errcode = '22023';
  end if;
  if not exists (select 1 from public.channels where id = kanal and kind = 'voice') or not private.can_read_channel(kanal) then
    raise exception 'Sprachkanal nicht gefunden.' using errcode = 'P0002';
  end if;
  select role into ziel_rolle from public.profiles where id = ziel;
  if ziel_rolle is null then raise exception 'Person nicht gefunden.' using errcode = 'P0002'; end if;
  if ziel = (select auth.uid()) or ziel_rolle >= me then
    raise exception 'Diese Person lässt sich nicht stummschalten oder entfernen.' using errcode = '42501';
  end if;
  delete from public.voice_sperren where bis < now() - interval '1 day'; -- aufräumen
  if minuten = 0 then
    delete from public.voice_sperren where channel_id = kanal and user_id = ziel and art = sperre;
  else
    insert into public.voice_sperren (channel_id, user_id, art, bis, von)
    values (kanal, ziel, sperre, now() + make_interval(mins => minuten), (select auth.uid()))
    on conflict (channel_id, user_id, art) do update set bis = excluded.bis, von = excluded.von;
  end if;
end $$;
revoke all on function public.voice_moderieren(uuid, uuid, text, integer) from public, anon;
grant execute on function public.voice_moderieren(uuid, uuid, text, integer) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.voice_sperren;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3) Echtzeit-Zugriff auf `voice:<kanal-id>` (private Realtime-Kanäle, Tabelle realtime.messages)
--    Sehen, wer im Raum ist: wer den Kanal lesen darf. Beitreten/Signal senden: Sprechrolle, nicht stummgeschaltet
--    (Schritt 4) und nicht aus dem Raum entfernt.
-- ---------------------------------------------------------------------------
create function private.voice_kanal(rt_topic text) returns uuid
language sql immutable set search_path = '' as $$
  select case when rt_topic ~ '^voice:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then substr(rt_topic, 7)::uuid end
$$;

create function private.voice_darf_sehen(rt_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_read_channel(c.id) from public.channels c
                    where c.id = private.voice_kanal(rt_topic) and c.kind = 'voice'), false)
$$;

create function private.voice_darf_beitreten(rt_topic text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select private.can_write_channel(c.id)
                          and not exists (select 1 from public.voice_sperren s
                                           where s.channel_id = c.id and s.user_id = (select auth.uid()) and s.art = 'raus' and s.bis > now())
                     from public.channels c where c.id = private.voice_kanal(rt_topic) and c.kind = 'voice'), false)
$$;
grant execute on function private.voice_kanal(text), private.voice_darf_sehen(text), private.voice_darf_beitreten(text) to authenticated;

create policy voice_lesen on realtime.messages for select to authenticated
  using (extension in ('broadcast', 'presence') and private.voice_darf_sehen((select realtime.topic())));
create policy voice_senden on realtime.messages for insert to authenticated
  with check (extension in ('broadcast', 'presence') and private.voice_darf_beitreten((select realtime.topic())));
