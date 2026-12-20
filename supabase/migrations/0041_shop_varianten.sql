-- 0041: Shop-Varianten. Gibt es etwas in mehreren Farben, tragen die Artikel dieselbe "gruppe";
-- die App zeigt sie dann als EINE Karte mit Farbpunkten. Jede Variante ist ein eigener Artikel
-- (eigener Kauf, eigener Preis, eigene Datei), nur die Anzeige fasst zusammen. Nichts Destruktives.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.shop_artikel add column gruppe text
  check (gruppe is null or char_length(btrim(gruppe)) between 1 and 40);
alter table public.shop_artikel add column variante text
  check (variante is null or char_length(btrim(variante)) between 1 and 20);
alter table public.shop_artikel add column variante_farbe text
  check (variante_farbe is null or variante_farbe ~ '^#[0-9a-fA-F]{6}$');
comment on column public.shop_artikel.gruppe is 'Artikel mit gleicher Gruppe (und gleicher Art) zeigt die App als eine Karte mit Varianten. NULL = einzeln.';
comment on column public.shop_artikel.variante is 'Name der Variante, z. B. "Rot".';
comment on column public.shop_artikel.variante_farbe is 'Farbpunkt der Variante als #rrggbb.';
create index shop_artikel_gruppe_idx on public.shop_artikel (gruppe) where gruppe is not null;
