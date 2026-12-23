-- 0049: Größere Bilder für Profilrahmen und Profildekos (animierte PNGs haben schnell 6 MB und mehr).
-- Der Bucket „namensschilder“ nimmt jetzt 10 statt 3 MB je Datei. Die Grenze gilt für den ganzen Bucket;
-- Namensschilder, Avatar-Dekos und Banner begrenzt weiterhin die App auf 3 MB.
-- Hängt von 0029 ab. Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later

update storage.buckets set file_size_limit = 10485760 where id = 'namensschilder';
