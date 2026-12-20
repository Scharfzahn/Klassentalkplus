-- 0038: Tags kosten Aura – einmal freischalten (20 Aura), danach beliebig oft ändern. Das gilt für alle, auch Admins.
-- Einzige Ausnahme: der feste Admin-Tag „ADMN“ (rot, mit Schild-Symbol). Ihn dürfen nur Admins nehmen, gratis und ohne
-- Freischalten; sein Aussehen ist fest. „MOD“ ist für Moderation und Admins reserviert (die Moderation zahlt wie alle).
-- Wer schon einen Tag hat, behält ihn und gilt als freigeschaltet. Hängt von 0027 (Tags) ab.
-- Nichts Destruktives: neue Spalte, neue Funktionen, neuer Trigger.
-- SPDX-License-Identifier: AGPL-3.0-or-later

alter table public.profiles add column tag_frei boolean not null default false;
comment on column public.profiles.tag_frei is 'true = Tags freigeschaltet (bezahlt oder schon vorhanden). Schreiben nur über tag_freischalten(). Der Admin-Tag ADMN braucht es nicht.';
update public.profiles set tag_frei = true where tag is not null;
-- Keine Update-Rechte auf tag_frei: die Spalte steht nicht in den Spalten-Rechten (grant update (…) aus 0027).

-- Preis (dieselbe Zahl steht zur Anzeige in app/js/chat.js, TAG_PREIS)
create function private.tag_preis() returns integer
language sql immutable set search_path = '' as $$ select 20 $$;

-- Tag freischalten: zieht den Preis ab (für alle gleich). Gibt die neue Aura zurück.
create function public.tag_freischalten() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  p public.profiles;
begin
  if me is null or not private.is_member() then raise exception 'Nicht angemeldet.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('tag:' || me::text)); -- zwei Aufrufe gleichzeitig dürfen nicht doppelt zahlen
  select * into p from public.profiles where id = me;
  if p.tag_frei then raise exception 'Tags sind schon freigeschaltet.' using errcode = '23505'; end if;
  if private.aura_summe(me) < private.tag_preis() then
    raise exception 'Dafür brauchst du % Aura.', private.tag_preis() using errcode = '42501';
  end if;
  insert into public.aura_korrektur (profile_id, delta, gesetzt_von, gesetzt_am) values (me, -private.tag_preis(), me, now())
    on conflict (profile_id) do update set delta = public.aura_korrektur.delta - private.tag_preis();
  update public.profiles set tag_frei = true where id = me;
  return private.aura_summe(me);
end $$;
revoke all on function public.tag_freischalten() from public, anon;
grant execute on function public.tag_freischalten() to authenticated;

-- Tag, Symbol oder Farbe setzen/ändern: nur freigeschaltet. Ausnahmen:
--   * Ablegen (tag = null) und tag_entfernen() (Moderation) gehen immer.
--   * „ADMN“: nur Admins, gratis; Symbol und Farbe werden fest auf Schild/Rot gesetzt.
--   * „MOD“: nur Moderation und Admins (die dafür wie alle freischalten müssen).
create function private.tag_pruefen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.tag = 'ADMN' then
    if new.role <> 'admin' then
      raise exception 'Der Tag ADMN ist für Admins reserviert.' using errcode = '42501';
    end if;
    new.tag_symbol := 'schild';
    new.tag_farbe := 'rot';
    return new;
  end if;
  if new.tag = 'MOD' and new.tag is distinct from old.tag and new.role not in ('admin', 'moderator') then
    raise exception 'Der Tag MOD ist für die Moderation reserviert.' using errcode = '42501';
  end if;
  if not new.tag_frei
     and ((new.tag is not null and new.tag is distinct from old.tag)
          or new.tag_symbol is distinct from old.tag_symbol or new.tag_farbe is distinct from old.tag_farbe) then
    raise exception 'Für Tags musst du sie erst für % Aura freischalten.', private.tag_preis() using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_tag_pruefen before update of tag, tag_symbol, tag_farbe on public.profiles
  for each row execute function private.tag_pruefen();
