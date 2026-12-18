-- 0029: Eigene Namensschilder auch als WebM-Video (stumm, in Schleife). Grenze 3 MB statt 1 MB.
-- Hängt von 0028 ab. Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.profiles drop constraint profiles_namensschild_bild_check;
alter table public.profiles add constraint profiles_namensschild_bild_check check (
  namensschild_bild is null
  or (split_part(namensschild_bild, '/', 1) = id::text
      and namensschild_bild ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp|gif|webm)$'));

update storage.buckets
  set file_size_limit = 3145728,
      allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/webm']
  where id = 'namensschilder';
