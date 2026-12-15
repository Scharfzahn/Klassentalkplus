-- 0015: Nachrichten anpinnen (Moderation und Admins). Pins liegen in einer eigenen Tabelle,
-- die Nachricht selbst bleibt unverändert. Nichts Destruktives: eine neue Tabelle und eine Funktion.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create table public.pins (
  message_id uuid primary key references public.messages (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  pinned_by  uuid references public.profiles (id) on delete set null,
  pinned_at  timestamptz not null default now()
);
create index pins_channel_idx on public.pins (channel_id, pinned_at desc);
alter table public.pins enable row level security;

-- Sehen darf die Pins, wer den Kanal lesen darf; angepinnt/gelöst wird nur über set_pin().
create policy pins_select on public.pins for select to authenticated using (private.can_read_channel(channel_id));
grant select on public.pins to authenticated;

create function public.set_pin(msg uuid, pin boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare k uuid;
begin
  if private.my_role() not in ('moderator', 'admin') then
    raise exception 'Nur Moderation und Admins dürfen anpinnen.' using errcode = '42501';
  end if;
  select channel_id into k from public.messages where id = msg and deleted_at is null;
  if k is null or not private.can_read_channel(k) then
    raise exception 'Nachricht nicht gefunden.' using errcode = 'P0002';
  end if;
  if pin then
    if (select count(*) from public.pins where channel_id = k) >= 10 and not exists (select 1 from public.pins where message_id = msg) then
      raise exception 'Höchstens 10 angepinnte Nachrichten pro Kanal.' using errcode = '54000';
    end if;
    insert into public.pins (message_id, channel_id, pinned_by) values (msg, k, (select auth.uid())) on conflict do nothing;
  else
    delete from public.pins where message_id = msg;
  end if;
end $$;
revoke all on function public.set_pin(uuid, boolean) from public, anon;
grant execute on function public.set_pin(uuid, boolean) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.pins;
  end if;
end $$;
