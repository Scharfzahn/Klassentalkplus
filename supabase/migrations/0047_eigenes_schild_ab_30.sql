-- 0047: Eigenes Namensschild (Bild/GIF/WebM) schon ab 30 Aura statt 50.
-- Die Schwelle steht nur in private.namensschild_schwelle(); darf_eigenes_schild() (Storage-Regel) und der Profil-Trigger nutzen sie.
-- Nicht destruktiv: lockert nur die Regel (der Shop-Schild „schild“ bleibt bei 50).
create or replace function private.namensschild_schwelle(schild text) returns integer
language sql immutable set search_path = '' as $$
  select case schild when 'usa' then 10 when 'stadt' then 25 when 'schild' then 50 when 'eigen' then 30 end
$$;
