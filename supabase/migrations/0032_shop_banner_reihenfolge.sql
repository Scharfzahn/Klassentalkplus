-- 0032: Shop – Kategorie-Banner (eigenes Bild/Video, Untertitel) und Reihenfolge von Hand (Kategorien und Schilder).
-- Hängt von 0030/0031 ab. Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later

create table public.shop_kategorien (
  name        text primary key check (char_length(btrim(name)) between 1 and 30),
  untertitel  text check (char_length(untertitel) <= 80),
  banner_pfad text check (banner_pfad is null or banner_pfad ~ '^shop/[0-9a-f-]{36}\.(png|jpg|webp|gif|webm)$'),
  position    integer not null default 0
);
comment on table public.shop_kategorien is 'Einstellungen je Shop-Kategorie (Banner, Untertitel, Reihenfolge). Schreiben nur Admins.';
alter table public.shop_kategorien enable row level security;
create policy shop_kategorien_select on public.shop_kategorien for select to authenticated using (private.is_member());
create policy shop_kategorien_insert on public.shop_kategorien for insert to authenticated with check (private.my_role() = 'admin');
create policy shop_kategorien_update on public.shop_kategorien for update to authenticated using (private.my_role() = 'admin') with check (private.my_role() = 'admin');
create policy shop_kategorien_delete on public.shop_kategorien for delete to authenticated using (private.my_role() = 'admin');
grant select, insert, update, delete on public.shop_kategorien to authenticated;

alter table public.shop_artikel add column position integer not null default 0;
