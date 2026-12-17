-- 0026: Namensschilder – animierte Hintergründe hinter dem Namen in der Mitgliederliste.
-- Freischalten über Aura: jedes Schild hat eine Schwelle; wer weniger Aura hat, kann es nicht wählen.
-- Die Grafiken sind reine CSS-Animationen im Browser; gespeichert wird nur der Schlüssel.
-- Hängt von 0024 ab (private.aura_summe). Nichts Destruktives: neue Spalte, neue Funktionen, neuer Trigger.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.profiles add column namensschild text
  constraint profiles_namensschild_check check (namensschild in ('usa', 'stadt', 'schild'));
comment on column public.profiles.namensschild is 'Gewähltes Namensschild (usa, stadt, schild) oder null. Schwelle siehe private.namensschild_schwelle().';

grant update (namensschild) on public.profiles to authenticated;

-- Aura, die ein Schild braucht (dieselben Werte stehen zur Anzeige in app/js/namensschild.js)
create function private.namensschild_schwelle(schild text) returns integer
language sql immutable set search_path = '' as $$
  select case schild when 'usa' then 10 when 'stadt' then 25 when 'schild' then 50 end
$$;

create function private.namensschild_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.namensschild is not null and new.namensschild is distinct from old.namensschild
     and private.aura_summe(new.id) < private.namensschild_schwelle(new.namensschild) then
    raise exception 'Für dieses Namensschild brauchst du % Aura.', private.namensschild_schwelle(new.namensschild)
      using errcode = '42501';
  end if;
  return new;
end $$;

create trigger profiles_namensschild_pruefen before update of namensschild on public.profiles
  for each row execute function private.namensschild_pruefen();
