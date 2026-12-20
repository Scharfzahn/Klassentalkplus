-- 0043: Bundles bekommen wie Artikel eine Kategorie (0031). Der Shop zeigt ein Bundle dann in der Reihe seiner Kategorie, vor den Artikeln.
-- Hängt von 0042 ab. Nichts Destruktives: bestehende Bundles landen in "Allgemein".
-- SPDX-License-Identifier: AGPL-3.0-or-later
alter table public.shop_buendel add column kategorie text not null default 'Allgemein'
  constraint shop_buendel_kategorie_check check (char_length(btrim(kategorie)) between 1 and 30);
