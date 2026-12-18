-- 0031: Kategorien im Shop (wie bei Discord: Reiter oben bzw. Leiste links). Admins legen die Kategorie beim Einstellen fest.
-- Hängt von 0030 ab. Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later
alter table public.shop_artikel add column kategorie text not null default 'Allgemein'
  constraint shop_artikel_kategorie_check check (char_length(btrim(kategorie)) between 1 and 30);
