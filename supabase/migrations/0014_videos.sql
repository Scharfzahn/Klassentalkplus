-- 0014: Videos im Bucket "chat-files" erlauben (mp4, webm, mov) und die Größengrenze auf 25 MB anheben.
-- Videos sind in der Datenbank Nachrichten der Art "file" (Typ video/*); die App zeigt sie als Player. Die App selbst begrenzt
-- Bilder (werden vor dem Hochladen verkleinert) und Dateien weiterhin auf 10 MB, nur Videos dürfen bis 25 MB.
-- Nichts Destruktives: nur die Bucket-Einstellung wird erweitert.
-- SPDX-License-Identifier: AGPL-3.0-or-later

update storage.buckets
   set file_size_limit = 26214400,
       allowed_mime_types = array[
         'image/jpeg', 'image/png', 'image/webp', 'image/gif',
         'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac',
         'video/mp4', 'video/webm', 'video/quicktime',
         'application/pdf', 'text/plain',
         'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
         'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
         'application/vnd.openxmlformats-officedocument.presentationml.presentation']
 where id = 'chat-files';
