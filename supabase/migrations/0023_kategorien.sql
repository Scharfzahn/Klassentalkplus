-- 0023: Kategorien für Kanäle (wie bei Discord). Admins legen eigene Kategorien an (z. B. „Lernen“, „Freizeit“),
-- benennen sie um, sortieren und löschen sie und ordnen Text- und Sprachkanäle zu.
-- Wird eine Kategorie gelöscht, bleiben ihre Kanäle erhalten und stehen danach wieder ohne Kategorie in der Liste.
-- Nichts Destruktives: neue Tabelle, neue Spalte (leer), neue Regeln.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create table public.kategorien (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 30 and name = btrim(name)),
  position   integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index kategorien_name_key on public.kategorien (lower(name));
comment on table public.kategorien is 'Kategorien der Kanalliste (Überschriften mit Kanälen darunter). Nur Admins verwalten sie.';

alter table public.kategorien enable row level security;
create policy kategorien_select on public.kategorien for select to authenticated using (true);
create policy kategorien_admin_insert on public.kategorien for insert to authenticated
  with check (private.my_role() = 'admin');
create policy kategorien_admin_update on public.kategorien for update to authenticated
  using (private.my_role() = 'admin') with check (private.my_role() = 'admin');
create policy kategorien_admin_delete on public.kategorien for delete to authenticated
  using (private.my_role() = 'admin');
grant select, insert, update, delete on public.kategorien to authenticated;

alter table public.channels add column kategorie_id uuid references public.kategorien (id) on delete set null;
create index channels_kategorie_idx on public.channels (kategorie_id);
comment on column public.channels.kategorie_id is 'Kategorie in der Kanalliste (leer = ohne Kategorie). Löschen der Kategorie lässt den Kanal stehen.';

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.kategorien;
  end if;
end $$;
