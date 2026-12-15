-- WerMachtWas – Update 21: Brücke zu KlassenTalk+ (Klassenchat)
-- Einmal im Supabase SQL-Editor von WerMachtWas ausführen (nach update-20).
--  * /event im Chat legt eine Mitmach-Liste („Unterlisten“) auf dem Server an
--  * Eintragen/Austragen im Chat landet als Anmeldung hier – mit ✓, weil die Person über den Schulplaner angemeldet ist
--  * Der Chat liest den Stand der Liste, Eintragungen von der Webseite erscheinen also dort
-- Geschützt durch ein gemeinsames Geheimnis: hier steht nur sein Prüfwert (SHA-256), das Geheimnis selbst
-- kennt nur die Edge Function "event" des Klassenchats. Kein direkter Tabellenzugriff.

create table if not exists public.bridge_config (
  id int primary key check (id = 1),
  key_hash text not null
);
alter table public.bridge_config enable row level security;
revoke all on public.bridge_config from anon, authenticated;
insert into public.bridge_config(id, key_hash) values (1, '92af0565db7d0cf3d49c464f8fcc91d005090cf5d068681f6ded099605c55b8f')
  on conflict (id) do update set key_hash = excluded.key_hash;

create or replace function public._bridge_check(p_key text)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if coalesce(p_key, '') = '' or not exists (
    select 1 from public.bridge_config
     where id = 1 and key_hash = encode(extensions.digest(convert_to(p_key, 'UTF8'), 'sha256'), 'hex')
  ) then
    perform pg_sleep(0.5);
    raise exception 'Brücke: Schlüssel falsch';
  end if;
end $$;
revoke all on function public._bridge_check(text) from public, anon, authenticated;

-- Kennung wie beim Schulplaner-Login: "sp:" + bereinigte Schulplaner-ID
create or replace function public._bridge_uid(p_sub text)
returns text language sql immutable set search_path = public as $$
  select 'sp:' || left(regexp_replace(coalesce(p_sub, ''), '[^A-Za-z0-9_-]', '', 'g'), 60);
$$;
revoke all on function public._bridge_uid(text) from public, anon, authenticated;

-- Profil (fester Name, verifiziert) anlegen oder bestätigen; gibt den Namen zurück
create or replace function public._bridge_profile(p_server uuid, p_uid text, p_name text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare nm text; frei text; n int := 1;
begin
  select name into nm from public.profiles where server_id = p_server and uid = p_uid;
  if found then
    update public.profiles set verified = true where server_id = p_server and uid = p_uid;
    return nm;
  end if;
  nm := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40);
  if length(nm) < 2 then nm := 'Schulplaner-Nutzer'; end if;
  frei := nm;
  while exists (select 1 from public.profiles where server_id = p_server and lower(name) = lower(frei)) loop
    n := n + 1; frei := nm || ' (' || n || ')';
  end loop;
  insert into public.profiles(server_id, uid, name, verified) values (p_server, p_uid, frei, true);
  return frei;
end $$;
revoke all on function public._bridge_profile(uuid, text, text) from public, anon, authenticated;

-- Termin anlegen: Mitmach-Liste (Art "groups") mit Unterlisten; p_tasks = [{"what": "Kuchen", "capacity": 3}, ...]
create or replace function public.bridge_event_create(p_key text, p_server text, p_title text, p_date text, p_tasks jsonb)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare sv public.servers; lid uuid; t jsonb; iid uuid; ids uuid[] := '{}'; cap int;
begin
  perform public._bridge_check(p_key);
  sv := public._resolve_server(p_server);
  if sv.id is null then raise exception 'Server nicht gefunden'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Titel fehlt'; end if;
  if jsonb_typeof(p_tasks) <> 'array' or jsonb_array_length(p_tasks) not between 1 and 10 then raise exception 'Ein bis zehn Aufgaben'; end if;
  insert into public.lists(title, date, note, emoji, server_id, kind)
    values (left(trim(p_title), 100), left(coalesce(p_date, ''), 20), 'Aus dem Klassenchat angelegt', '📅', sv.id, 'groups')
    returning id into lid;
  for t in select * from jsonb_array_elements(p_tasks) loop
    cap := nullif(t ->> 'capacity', '')::int;
    if cap is not null and (cap < 1 or cap > 200) then raise exception 'Anzahl zwischen 1 und 200'; end if;
    if coalesce(trim(t ->> 'what'), '') = '' then raise exception 'Aufgabe ohne Namen'; end if;
    insert into public.items(list_id, what, who, owner, capacity)
      values (lid, left(trim(t ->> 'what'), 150), '', 'klassentalk', cap) returning id into iid;
    ids := ids || iid;
  end loop;
  return json_build_object('list_id', lid, 'slug', sv.slug, 'items', to_json(ids));
end $$;

-- Stand lesen: Listen mit Unterlisten und Anmeldungen (Name, ✓ = über Schulplaner verifiziert)
create or replace function public.bridge_event_state(p_key text, p_lists uuid[])
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._bridge_check(p_key);
  return coalesce((
    select json_agg(json_build_object(
      'id', l.id, 'title', l.title, 'date', l.date, 'slug', s.slug, 'deleted', l.deleted_at is not null,
      'items', (select coalesce(json_agg(json_build_object(
          'id', i.id, 'what', i.what, 'capacity', i.capacity,
          'signups', (select coalesce(json_agg(json_build_object('uid', g.uid, 'name', g.name, 'verified', coalesce(p.verified, false)) order by g.created_at), '[]'::json)
                        from public.signups g left join public.profiles p on p.server_id = l.server_id and p.uid = g.uid
                       where g.item_id = i.id)
        ) order by i.created_at, i.id), '[]'::json)
        from public.items i where i.list_id = l.id and i.deleted_at is null)))
    from public.lists l join public.servers s on s.id = l.server_id
   where l.id = any(p_lists)), '[]'::json);
end $$;

-- Eintragen (p_join = true) bzw. Austragen für eine Person aus dem Chat (p_sub = Schulplaner-ID)
create or replace function public.bridge_event_set(p_key text, p_item uuid, p_sub text, p_name text, p_join boolean)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare sv uuid; k text; cap int; cnt int; v_uid text := public._bridge_uid(p_sub); nm text;
begin
  perform public._bridge_check(p_key);
  if v_uid = 'sp:' then raise exception 'Ungültige Person'; end if;
  select l.server_id, l.kind, i.capacity into sv, k, cap
    from public.items i join public.lists l on l.id = i.list_id
   where i.id = p_item and i.deleted_at is null and l.deleted_at is null
   for update of i;
  if not found or k <> 'groups' then raise exception 'Aufgabe nicht gefunden'; end if;
  if not p_join then
    delete from public.signups where item_id = p_item and uid = v_uid;
    return json_build_object('joined', false);
  end if;
  if public._is_blocked(sv, v_uid) then raise exception 'Dieses Gerät wurde von einem Admin gesperrt'; end if;
  if exists (select 1 from public.signups where item_id = p_item and uid = v_uid) then
    return json_build_object('joined', true);
  end if;
  select count(*) into cnt from public.signups where item_id = p_item;
  if cap is not null and cnt >= cap then raise exception 'Diese Aufgabe ist schon voll'; end if;
  nm := public._bridge_profile(sv, v_uid, p_name);
  insert into public.signups(item_id, uid, name) values (p_item, v_uid, nm);
  return json_build_object('joined', true);
end $$;

revoke all on function public.bridge_event_create(text, text, text, text, jsonb), public.bridge_event_state(text, uuid[]),
  public.bridge_event_set(text, uuid, text, text, boolean) from public;
grant execute on function public.bridge_event_create(text, text, text, text, jsonb), public.bridge_event_state(text, uuid[]),
  public.bridge_event_set(text, uuid, text, text, boolean) to anon, authenticated;
