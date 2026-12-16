-- „Danke“ ohne Antwort und ohne @Name: Aura geht an die Person der unmittelbar vorherigen Nachricht
-- im selben Kanal (höchstens 3 Minuten alt, von einer anderen Person, kein Bot). Sonst passiert nichts.
create or replace function private.aura_aus_text() returns trigger
language plpgsql security definer set search_path = '' as $$
declare ziel uuid; quelle uuid;
begin
  if new.kind <> 'text' or new.author_id is null or new.bot_slug is not null or new.body is null or char_length(new.body) > 120 then return new; end if;
  if new.body !~* '\m(danke(sch[oö]n)?|danke dir|vielen dank|dankee+|thx|thnx|thanks|thank you|tysm|ty|merci)\M' then return new; end if;
  if new.reply_to is not null then
    select author_id, id into ziel, quelle from public.messages where id = new.reply_to and deleted_at is null and channel_id = new.channel_id;
  else
    -- @Name im Text (längster Name zuerst, damit „@Anna Lena“ nicht „@Anna“ trifft)
    select p.id into ziel from public.profiles p
      where p.id <> new.author_id and p.display_name is not null
        and new.body ~* ('(^|[\s(])@' || regexp_replace(p.display_name, '([\\.*+?^$(){}|\[\]])', '\\\1', 'g') || '($|[^[:alnum:]_])')
      order by char_length(p.display_name) desc limit 1;
    quelle := new.id;
    if ziel is null then
      -- die Nachricht direkt davor (nur wenn sie von einer anderen Person stammt und frisch ist)
      select m.author_id, m.id into ziel, quelle from public.messages m
        where m.channel_id = new.channel_id and m.id <> new.id and m.deleted_at is null
          and m.created_at <= new.created_at and m.created_at > new.created_at - interval '3 minutes'
        order by m.created_at desc, m.id desc limit 1;
      if ziel is not null and (ziel = new.author_id) then ziel := null; end if;
    end if;
  end if;
  if ziel is null then return new; end if;
  perform private.aura_vergeben(new.author_id, ziel, quelle, new.id);
  return new;
exception when others then
  return new; -- Aura darf das Senden nie verhindern
end $$;

-- Badge-Farben: die vier ursprünglichen zurück, nur die Aura-Badges bleiben Türkis/Magenta.
update public.badges set color = 'primaer' where key = 'klassensprecher';
update public.badges set color = 'rot'     where key = 'helfer';
update public.badges set color = 'gelb'    where key = 'event_held';
update public.badges set color = 'gruen'   where key = 'neu_dabei';
update public.badges set color = 'tuerkis' where key = 'aura_10';
update public.badges set color = 'magenta' where key = 'aura_50';
