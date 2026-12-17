-- 0027: Tags – ein kurzes Kürzel neben dem Namen (wie die Server-Tags bei Discord), mit Symbol und Farbe.
-- Jede Person setzt ihren Tag selbst (2–4 Großbuchstaben/Ziffern); Moderation und Admins können unpassende Tags entfernen.
-- Nichts Destruktives: neue Spalten, neue Funktion.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.profiles
  add column tag text constraint profiles_tag_form check (tag ~ '^[A-Z0-9ÄÖÜ]{2,4}$'),
  add column tag_symbol text constraint profiles_tag_symbol_check
    check (tag_symbol in ('stern', 'herz', 'funke', 'schild', 'spiel', 'kopfhoerer', 'wuerfel', 'glocke')),
  add column tag_farbe text constraint profiles_tag_farbe_check
    check (tag_farbe in ('rot', 'orange', 'gelb', 'gruen', 'tuerkis', 'blau', 'violett', 'pink'));
comment on column public.profiles.tag is 'Kürzel neben dem Namen (2–4 Zeichen A–Z, 0–9, ÄÖÜ) oder null; Symbol und Farbe in tag_symbol/tag_farbe.';

grant update (tag, tag_symbol, tag_farbe) on public.profiles to authenticated;

-- Moderation und Admins entfernen einen unpassenden Tag (Symbol und Farbe bleiben für ein späteres neues Kürzel).
create function public.tag_entfernen(ziel uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_staff() then
    raise exception 'Nur Moderation und Admins dürfen Tags entfernen.' using errcode = '42501';
  end if;
  update public.profiles set tag = null where id = ziel;
  if not found then raise exception 'Person nicht gefunden.' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.tag_entfernen(uuid) from public, anon;
grant execute on function public.tag_entfernen(uuid) to authenticated;
