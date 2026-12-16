-- WerMachtWas – Update 22: Eintragliste aus KlassenTalk+ („/event Titel | Datum“ ohne Aufgaben)
-- Einmal im Supabase SQL-Editor von WerMachtWas ausführen (nach update-21-klassentalk-bruecke.sql).
--  * bridge_list_create: legt eine normale Liste (Art „normal“) auf dem Server an
--  * bridge_list_add / bridge_list_remove: Eintragen und Löschen eigener Einträge aus dem Chat (mit ✓, weil über den Schulplaner angemeldet)
--  * bridge_list_state: Stand der Listen (Einträge mit Namen und ✓) zum Anzeigen im Chat
-- Gleiche Absicherung wie Update 21 (gemeinsames Geheimnis, kein direkter Tabellenzugriff). Nichts Bestehendes wird geändert.

create or replace function public.bridge_list_create(p_key text, p_server text, p_title text, p_date text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare sv public.servers; lid uuid;
begin
  perform public._bridge_check(p_key);
  sv := public._resolve_server(p_server);
  if sv.id is null then raise exception 'Server nicht gefunden'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Titel fehlt'; end if;
  insert into public.lists(title, date, note, emoji, server_id, kind)
    values (left(trim(p_title), 100), left(coalesce(p_date, ''), 20), 'Aus dem Klassenchat angelegt', '📝', sv.id, 'normal')
    returning id into lid;
  return json_build_object('list_id', lid, 'slug', sv.slug);
end $$;

-- Eintrag für eine Person aus dem Chat (p_sub = Schulplaner-ID): höchstens 5 Einträge pro Person, 300 pro Liste
create or replace function public.bridge_list_add(p_key text, p_list uuid, p_sub text, p_name text, p_what text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare sv uuid; v_uid text := public._bridge_uid(p_sub); nm text; iid uuid;
begin
  perform public._bridge_check(p_key);
  if v_uid = 'sp:' then raise exception 'Ungültige Person'; end if;
  select server_id into sv from public.lists where id = p_list and deleted_at is null and kind = 'normal';
  if not found then raise exception 'Liste nicht gefunden'; end if;
  if coalesce(trim(p_what), '') = '' then raise exception 'Eintrag fehlt'; end if;
  if public._is_blocked(sv, v_uid) then raise exception 'Dieses Gerät wurde von einem Admin gesperrt'; end if;
  if (select count(*) from public.items where list_id = p_list and deleted_at is null) >= 300 then raise exception 'Liste ist voll'; end if;
  if (select count(*) from public.items where list_id = p_list and deleted_at is null and owner = v_uid) >= 5 then
    raise exception 'Zu viele Einträge von dir (höchstens 5)';
  end if;
  nm := public._bridge_profile(sv, v_uid, p_name);
  insert into public.items(list_id, what, who, owner)
    values (p_list, left(trim(p_what), 150), left(nm, 60), v_uid) returning id into iid;
  return json_build_object('id', iid);
end $$;

-- Eigenen Eintrag löschen (in den Papierkorb, wie in WerMachtWas selbst)
create or replace function public.bridge_list_remove(p_key text, p_item uuid, p_sub text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare v_uid text := public._bridge_uid(p_sub);
begin
  perform public._bridge_check(p_key);
  if v_uid = 'sp:' then raise exception 'Ungültige Person'; end if;
  update public.items i set deleted_at = now()
   where i.id = p_item and i.owner = v_uid and i.deleted_at is null
     and exists (select 1 from public.lists l where l.id = i.list_id and l.kind = 'normal' and l.deleted_at is null);
  if not found then raise exception 'Eintrag nicht gefunden'; end if;
  perform public._purge_trash();
  return json_build_object('removed', true);
end $$;

-- Stand lesen: Einträge mit Namen, ✓ (über Schulplaner angemeldet) und Kennung (damit der Chat „meine“ erkennt)
create or replace function public.bridge_list_state(p_key text, p_lists uuid[])
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public._bridge_check(p_key);
  return coalesce((
    select json_agg(json_build_object(
      'id', l.id, 'title', l.title, 'date', l.date, 'deleted', l.deleted_at is not null,
      'items', (select coalesce(json_agg(json_build_object(
          'id', i.id, 'what', i.what, 'name', i.who, 'uid', i.owner, 'verified', i.owner like 'sp:%'
        ) order by i.created_at, i.id), '[]'::json)
        from public.items i where i.list_id = l.id and i.deleted_at is null)))
    from public.lists l where l.id = any(p_lists) and l.kind = 'normal'), '[]'::json);
end $$;

revoke all on function public.bridge_list_create(text, text, text, text), public.bridge_list_add(text, uuid, text, text, text),
  public.bridge_list_remove(text, uuid, text), public.bridge_list_state(text, uuid[]) from public;
grant execute on function public.bridge_list_create(text, text, text, text), public.bridge_list_add(text, uuid, text, text, text),
  public.bridge_list_remove(text, uuid, text), public.bridge_list_state(text, uuid[]) to anon, authenticated;
