-- 0039: Avatar-Dekorationen – ein Rahmen/Effekt um das Profilbild (wie bei Discord). Sie liegen im Shop (wie die Namensschilder):
--   * shop_artikel.art: 'schild' (Namensschild, wie bisher) oder 'deko' (Avatar-Deko).
--   * Eine Deko ist entweder ein Bild/Video mit transparenter Mitte (Admins laden es hoch, Ordner shop/ im Bucket namensschilder)
--     oder eine eingebaute CSS-Deko (pfad = 'deko:<schlüssel>'); fünf eingebaute liegen gleich im Shop.
--   * profiles.avatar_deko_artikel: die getragene Deko. Tragen nur, was man besitzt (gekauft; Admins holen gratis, siehe 0038).
-- Hängt von 0030/0031/0032/0034 und 0038 ab. Nichts Destruktives: neue Spalten, ersetzte Prüfregeln/Funktionen, fünf neue Shop-Zeilen.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.shop_artikel add column art text not null default 'schild'
  constraint shop_artikel_art_check check (art in ('schild', 'deko'));
comment on column public.shop_artikel.art is 'schild = Namensschild, deko = Avatar-Deko (Rahmen/Effekt um das Profilbild).';

-- Pfad: Schilder wie bisher; Dekos ohne JPEG (keine Transparenz) oder als eingebauter Schlüssel „deko:gold“
alter table public.shop_artikel drop constraint shop_artikel_pfad_check;
alter table public.shop_artikel add constraint shop_artikel_pfad_check check (
  (art = 'schild' and pfad ~ '^shop/[0-9a-f-]{36}\.(png|jpg|webp|gif|webm)$')
  or (art = 'deko' and (pfad ~ '^shop/[0-9a-f-]{36}\.(png|webp|gif|webm)$' or pfad ~ '^deko:[a-z0-9-]{2,24}$')));

alter table public.profiles add column avatar_deko_artikel uuid references public.shop_artikel (id) on delete set null;
comment on column public.profiles.avatar_deko_artikel is 'Getragene Avatar-Deko (shop_artikel mit art = deko) oder null.';
grant update (avatar_deko_artikel) on public.profiles to authenticated;

-- Tragen: nur gekaufte Dekos (und ein Namensschild-Platz nimmt nur Schilder, eine Deko-Position nur Dekos)
create or replace function private.shop_schild_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.namensschild_artikel is not null and new.namensschild_artikel is distinct from old.namensschild_artikel then
    if not exists (select 1 from public.shop_kaeufe k join public.shop_artikel a on a.id = k.artikel_id
                   where k.user_id = new.id and k.artikel_id = new.namensschild_artikel and a.art = 'schild') then
      raise exception 'Dieses Schild hast du nicht gekauft.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

create function private.shop_deko_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.avatar_deko_artikel is not null and new.avatar_deko_artikel is distinct from old.avatar_deko_artikel
     and not exists (select 1 from public.shop_kaeufe k join public.shop_artikel a on a.id = k.artikel_id
                     where k.user_id = new.id and k.artikel_id = new.avatar_deko_artikel and a.art = 'deko') then
    raise exception 'Diese Deko hast du nicht gekauft.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_shop_deko_pruefen before update of avatar_deko_artikel on public.profiles
  for each row execute function private.shop_deko_pruefen();

-- Fünf eingebaute Dekos (reines CSS in app/css/style.css, kein Upload nötig). Admins können Preis, Name, Reihenfolge
-- ändern oder sie ausblenden/entfernen wie jeden anderen Artikel.
insert into public.shop_artikel (name, beschreibung, preis, pfad, art, kategorie, position) values
  ('Goldring',   'Ein schimmernder Ring aus Gold.',                  15, 'deko:gold',       'deko', 'Avatar-Deko', 1),
  ('Regenbogen', 'Alle Farben drehen sich um dein Bild.',            25, 'deko:regenbogen', 'deko', 'Avatar-Deko', 2),
  ('Neon',       'Ein pulsierendes Leuchten in Türkis und Pink.',    20, 'deko:neon',       'deko', 'Avatar-Deko', 3),
  ('Flammen',    'Ein glühender Ring aus Feuer.',                    30, 'deko:flammen',    'deko', 'Avatar-Deko', 4),
  ('Eiskristall','Kühles Blau mit funkelndem Glanz.',                20, 'deko:eis',        'deko', 'Avatar-Deko', 5);
