-- 0013: Die Bio darf bis zu 600 Zeichen lang sein (vorher 300).
-- Nichts Destruktives: nur die Längenregel wird gelockert; bestehende Bios bleiben gültig.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.profiles drop constraint profiles_bio_check;
alter table public.profiles
  add constraint profiles_bio_check check (bio is null or char_length(bio) <= 600);
comment on column public.profiles.bio is 'Kurzer Text über mich (Markdown, bis 600 Zeichen); null = leer.';
