-- 0006: Profilbild und Freigabe der Spiel-Anzeige.
--
-- * profiles.avatar_path  – Datei im öffentlichen Bucket "avatars": <meine-id>/<uuid>.<webp|jpg|png>
--   (der Dateiname ist bei jedem Wechsel neu, die Datei selbst wird nie überschrieben → kein Cache-Problem)
-- * profiles.share_activity – darf die (spätere) Desktop-App anderen zeigen, welches Spiel ich gerade spiele?
--   Das Spiel selbst wird NIE gespeichert: es reist nur flüchtig mit der Presence (wie "online").
--
-- Nichts Destruktives: zwei neue Spalten, ein neuer Bucket, drei neue Storage-Regeln.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.profiles
  add column avatar_path text,
  add column share_activity boolean not null default true;

-- Der Pfad muss in meinem eigenen Ordner liegen und genau so aussehen – sonst könnte jemand auf fremde
-- Dateien oder beliebige Adressen zeigen.
alter table public.profiles
  add constraint profiles_avatar_path_form check (
    avatar_path is null
    or (avatar_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$'
        and split_part(avatar_path, '/', 1) = id::text));

comment on column public.profiles.avatar_path is 'Profilbild im Bucket "avatars" (<id>/<uuid>.<endung>); null = Anfangsbuchstabe.';
comment on column public.profiles.share_activity is 'Spiel-Anzeige erlaubt? Das Spiel selbst steht nirgends in der Datenbank (nur flüchtig in der Presence).';

-- Eigene Einstellungen: jetzt auch Bild und Freigabe (Rolle/Stumm gehen weiterhin nur über set_role/set_mute).
grant update (avatar_path, share_activity) on public.profiles to authenticated;

-- Bucket: öffentlich lesbar (Bilder sind in der App ohnehin für alle Mitglieder sichtbar und brauchen keine
-- signierten Links), klein (256 KB; die App verkleinert auf 256×256 Pixel), nur Bildformate.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('avatars', 'avatars', true, 262144, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Hochladen und Löschen nur im eigenen Ordner; lesen dürfen angemeldete Mitglieder (Auflisten beim Aufräumen).
create policy avatars_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and private.is_member());
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
