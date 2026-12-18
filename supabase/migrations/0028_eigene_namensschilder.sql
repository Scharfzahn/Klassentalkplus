-- 0028: Eigene Namensschilder – ab 50 Aura ein eigenes Bild (PNG, JPEG, WebP oder animiertes GIF, höchstens 1 MB) hochladen.
-- Gespeichert wird das Bild im öffentlichen Bucket „namensschilder“ im eigenen Ordner, im Profil steht der Pfad.
-- Hängt von 0024 (private.aura_summe) und 0026 (Namensschilder) ab. Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.profiles drop constraint profiles_namensschild_check;
alter table public.profiles add constraint profiles_namensschild_check
  check (namensschild in ('usa', 'stadt', 'schild', 'eigen'));

alter table public.profiles add column namensschild_bild text
  constraint profiles_namensschild_bild_check check (
    namensschild_bild is null
    or (split_part(namensschild_bild, '/', 1) = id::text
        and namensschild_bild ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp|gif)$'));
comment on column public.profiles.namensschild_bild is 'Pfad des eigenen Namensschild-Bilds im Bucket namensschilder (bei namensschild = eigen).';
grant update (namensschild_bild) on public.profiles to authenticated;

create or replace function private.namensschild_schwelle(schild text) returns integer
language sql immutable set search_path = '' as $$
  select case schild when 'usa' then 10 when 'stadt' then 25 when 'schild' then 50 when 'eigen' then 50 end
$$;

-- Darf ich ein eigenes Schild hochladen? (für die Storage-Regel; security definer, weil aura_summe Tabellen liest)
create function private.darf_eigenes_schild() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.aura_summe((select auth.uid())) >= private.namensschild_schwelle('eigen')
$$;
grant execute on function private.darf_eigenes_schild() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('namensschilder', 'namensschilder', true, 1048576, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy namensschilder_select on storage.objects for select to authenticated
  using (bucket_id = 'namensschilder' and private.is_member());
create policy namensschilder_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'namensschilder' and (storage.foldername(name))[1] = (select auth.uid())::text
              and private.darf_eigenes_schild());
-- Löschen: eigener Ordner, oder Admins/Moderatoren (unpassende Bilder entfernen)
create policy namensschilder_delete on storage.objects for delete to authenticated
  using (bucket_id = 'namensschilder' and ((storage.foldername(name))[1] = (select auth.uid())::text or private.is_staff()));
